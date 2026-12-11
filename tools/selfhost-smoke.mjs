#!/usr/bin/env node
// Drives a running self-hosted copy of outlive.diy the way a reader and an
// assistant would, and fails on the first thing that is not as
// docs/self-hosting.md says. CI runs it against the image selfhost/compose.yaml
// builds; anybody can run it against their own copy.
//
//   node tools/selfhost-smoke.mjs --origin http://localhost:8080 \
//     --operator "Example Co" --mail-dir ./mail [--base http://127.0.0.1:8080]
//
// --origin is the copy's PUBLIC_ORIGIN, --base where to reach it from here if
// that differs, --mail-dir the folder its MAIL_DIR is mounted at, because the
// sign-in is real: a code is asked for, read from the mail, and typed in.
// It needs nothing installed: the sealing is the browser's own code
// (packages/service/src/protocol/crypto.ts), which Node runs as it is.

import { readdirSync, readFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { request as httpRequest } from 'node:http'
import { join } from 'node:path'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]])
    return pairs
  }, [])
)
const origin = new URL(args.origin ?? '').origin
const base = (args.base ?? origin).replace(/\/$/, '')
const operator = args.operator
const mailDir = args['mail-dir']
if (!operator || !mailDir) {
  console.error('Usage: --origin <PUBLIC_ORIGIN> --operator <OPERATOR_NAME> --mail-dir <dir>')
  process.exit(2)
}
const crypto = await import(new URL('../packages/service/src/protocol/crypto.ts', import.meta.url))

let failures = 0
function check(what, ok, detail = '') {
  console.log(`${ok ? 'ok  ' : 'FAIL'}  ${what}${!ok && detail ? `\n      ${detail}` : ''}`)
  if (!ok) failures += 1
  return ok
}
function must(what, ok, detail) {
  if (!check(what, ok, detail)) {
    console.log(`\n${failures} failed; stopping, as what follows depends on it.`)
    process.exit(1)
  }
}

const jar = new Map()
async function call(method, path, { body, form, headers = {}, browser = true } = {}) {
  const response = await fetch(`${base}${path}`, {
    method,
    redirect: 'manual',
    headers: {
      ...(browser
        ? {
            Origin: origin,
            'Sec-Fetch-Site': 'same-origin',
            Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
          }
        : {}),
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : form ? new URLSearchParams(form) : undefined,
  })
  if (browser)
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';')
      const [name, ...rest] = pair.split('=')
      if (/Max-Age=0/.test(line)) jar.delete(name)
      else jar.set(name, rest.join('='))
    }
  const text = await response.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {}
  return { status: response.status, headers: response.headers, text, json }
}

/** A path sent exactly as written, which fetch would tidy first. */
function raw(path) {
  return new Promise((resolve, reject) => {
    const url = new URL(base)
    const req = httpRequest(
      { host: url.hostname, port: url.port, path, method: 'GET' },
      (response) => {
        let text = ''
        response.on('data', (chunk) => (text += chunk))
        response.on('end', () => resolve({ status: response.statusCode, text }))
      }
    )
    req.on('error', reject)
    req.end()
  })
}

// --- the site and its headers --------------------------------------------
const home = await call('GET', '/', { browser: false })
must('the landing page is served', home.status === 200, `status ${home.status}`)
const policy = home.headers.get('content-security-policy') ?? ''
const directives = new Map(
  policy
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name)
    .map(([name, ...values]) => [name, values])
)
check(
  'connect-src is exactly its own /api/ and Anthropic',
  (directives.get('connect-src') ?? []).toSorted().join(' ') ===
    [`${origin}/api/`, 'https://api.anthropic.com'].toSorted().join(' '),
  policy
)
check(
  'scripts come from this copy alone',
  (directives.get('script-src') ?? []).every((source) => source.startsWith("'")),
  policy
)
check('the policy names no visit counter', !policy.includes('overlook'), policy)
for (const [name, value] of [
  ['x-content-type-options', 'nosniff'],
  ['x-frame-options', 'DENY'],
  ['referrer-policy', 'no-referrer'],
  ['cross-origin-opener-policy', 'same-origin'],
])
  check(`${name}: ${value}`, home.headers.get(name) === value, String(home.headers.get(name)))
const hsts = home.headers.get('strict-transport-security')
check(
  origin.startsWith('https:')
    ? 'strict transport, without preload'
    : 'no strict transport on plain http',
  origin.startsWith('https:') ? hsts === 'max-age=63072000' : hsts === null,
  String(hsts)
)

for (const path of ['/', '/app/', '/terms/', '/connect/']) {
  const page = path === '/' ? home : await call('GET', path, { browser: false })
  check(`${path} is served`, page.status === 200, `status ${page.status}`)
  check(`${path} loads no visit counter`, !page.text.includes('overlook.technology'))
}
const terms = await call('GET', '/terms/', { browser: false })
check(
  'the terms say who runs this copy',
  terms.text.includes(`This copy is run by <!-- -->${operator}`) ||
    terms.text.includes(`This copy is run by ${operator}`)
)
check('the landing page says who runs this copy', home.text.includes('This copy is run by'))
const robots = await call('GET', '/robots.txt', { browser: false })
check('robots.txt asks not to be indexed', /Disallow: \/\s*$/m.test(robots.text), robots.text)

const folder = await call('GET', '/app', { browser: false })
check(
  'a folder without its slash is sent to it',
  folder.status === 308 && folder.headers.get('location') === '/app/',
  `${folder.status} ${folder.headers.get('location')}`
)
const missing = await call('GET', '/no-such-page/', { browser: false })
check('a missing page is a 404 page', missing.status === 404 && missing.text.includes('<html'))
for (const path of ['/../../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/..%2f..%2fetc%2fpasswd']) {
  const escaped = await raw(path)
  check(
    `${path} reaches nothing outside the site`,
    escaped.status !== 200 || !escaped.text.includes('root:'),
    String(escaped.status)
  )
}
const chunk = home.text.match(/src="(\/_next\/static\/[^"]+\.js)"/)?.[1]
if (check('the landing page names its scripts', Boolean(chunk))) {
  const script = await call('GET', chunk, { browser: false })
  check(
    'a script is served as JavaScript and kept for a year',
    script.status === 200 &&
      script.headers.get('content-type')?.startsWith('text/javascript') &&
      script.headers.get('cache-control')?.includes('immutable'),
    `${script.status} ${script.headers.get('content-type')} ${script.headers.get('cache-control')}`
  )
}

// --- the account ---------------------------------------------------------
const health = await call('GET', '/api/health', { browser: false })
must('the service and its database answer', health.json?.ok === true, health.text)

const email = `smoke-${Date.now()}@example.org`
const asked = await call('POST', '/api/auth/code', {
  body: { email },
  // A client naming its own address, which the copy must not believe.
  headers: { 'X-Forwarded-For': '198.51.100.1', 'X-Real-IP': '198.51.100.1' },
})
must('a sign-in code is asked for', asked.status === 200, asked.text)
let mail = null
for (let tries = 0; tries < 20 && !mail; tries += 1) {
  const file = readdirSync(mailDir)
    .filter((name) => name.endsWith(`-${email}.txt`))
    .sort()
    .at(-1)
  if (file) mail = readFileSync(join(mailDir, file), 'utf8')
  else await new Promise((resolve) => setTimeout(resolve, 500))
}
must('the code arrives in MAIL_DIR', Boolean(mail))
check(
  'the mail names this copy, not outlive.diy',
  mail.includes(`is your ${new URL(origin).host} code`),
  mail.split('\n')[1]
)
const [, first, second] = mail.match(/^ {4}(\S+) (\S+)\s*$/m) ?? []
const verified = await call('POST', '/api/auth/verify', { body: { email, code: first + second } })
must(
  'the code signs in and makes an account',
  verified.json?.account?.created === true,
  verified.text
)
const accountId = verified.json.account.id

const dataKey = crypto.randomKey()
const adopted = await call('POST', '/api/account/key', {
  body: { keyCheck: await crypto.keyCheck(dataKey) },
})
must('the account adopts a key made here', adopted.status === 200, adopted.text)

// --- an assistant, connected the way Claude connects --------------------
const metadata = await call('GET', '/.well-known/oauth-authorization-server', { browser: false })
check(
  'OAuth metadata names this copy',
  metadata.json?.issuer === origin && metadata.json?.token_endpoint === `${origin}/oauth/token`,
  metadata.text
)
const resource = await call('GET', '/.well-known/oauth-protected-resource/mcp', { browser: false })
check('the MCP resource is this copy’s', resource.json?.resource === `${origin}/mcp`, resource.text)
const anonymous = await call('POST', '/mcp', {
  browser: false,
  body: { jsonrpc: '2.0', id: 1, method: 'initialize', params: {} },
})
check(
  'MCP without a token is told where to sign in',
  anonymous.status === 401 &&
    (anonymous.headers.get('www-authenticate') ?? '').includes(
      `${origin}/.well-known/oauth-protected-resource/mcp`
    ),
  `${anonymous.status} ${anonymous.headers.get('www-authenticate')}`
)

const redirect = 'https://claude.ai/api/mcp/auth_callback'
const registered = await call('POST', '/oauth/register', {
  browser: false,
  body: {
    client_name: 'Claude',
    redirect_uris: [redirect],
    token_endpoint_auth_method: 'none',
  },
})
must('an assistant registers', Boolean(registered.json?.client_id), registered.text)
const verifier =
  crypto.toBase64Url(crypto.randomKey()) + crypto.toBase64Url(crypto.randomKey()).slice(0, 10)
const params = {
  response_type: 'code',
  client_id: registered.json.client_id,
  redirect_uri: redirect,
  state: 'smoke',
  code_challenge: createHash('sha256').update(verifier).digest('base64url'),
  code_challenge_method: 'S256',
  scope: 'read write',
  resource: `${origin}/mcp`,
}
const approved = await call('POST', '/api/oauth/approve', {
  body: { ...params, allowChanges: true, dataKey: crypto.toBase64Url(dataKey) },
})
must('the reader approves it', Boolean(approved.json?.redirect), approved.text)
const token = await call('POST', '/oauth/token', {
  browser: false,
  form: {
    grant_type: 'authorization_code',
    code: new URL(approved.json.redirect).searchParams.get('code'),
    code_verifier: verifier,
    redirect_uri: redirect,
    client_id: registered.json.client_id,
    resource: `${origin}/mcp`,
  },
})
must('the assistant gets a token', Boolean(token.json?.access_token), token.text)

let session = null
let rpcId = 0
async function rpc(method, params = {}) {
  const id = (rpcId += 1)
  const response = await call('POST', '/mcp', {
    browser: false,
    body: { jsonrpc: '2.0', id, method, params },
    headers: {
      Authorization: `Bearer ${token.json.access_token}`,
      Accept: 'application/json, text/event-stream',
      ...(session ? { 'Mcp-Session-Id': session } : {}),
    },
  })
  session = response.headers.get('mcp-session-id') ?? session
  const messages = response.headers.get('content-type')?.includes('text/event-stream')
    ? response.text
        .split('\n')
        .filter((line) => line.startsWith('data:'))
        .map((line) => JSON.parse(line.slice(5)))
    : [response.json]
  return messages.find((message) => message?.id === id) ?? { error: response.text }
}
const initialized = await rpc('initialize', {
  protocolVersion: '2025-06-18',
  capabilities: {},
  clientInfo: { name: 'selfhost-smoke', version: '1' },
})
must(
  'MCP initializes',
  initialized.result?.serverInfo?.name === 'outlive',
  JSON.stringify(initialized)
)
const tools = await rpc('tools/list')
check(
  'the assistant is offered the tools',
  ['review_plan', 'what_if', 'create_plan'].every((name) =>
    tools.result?.tools?.some((tool) => tool.name === name)
  ),
  JSON.stringify(tools).slice(0, 300)
)
const created = await rpc('tools/call', {
  name: 'create_plan',
  arguments: { name: 'Smoke test', threshold: 2, keys: 3 },
})
must(
  'the assistant makes a plan',
  !created.result?.isError && created.result,
  JSON.stringify(created)
)

// --- the sealed plan, read and changed by the browser --------------------
const listed = await call('GET', '/api/plans')
const stored = listed.json?.plans?.[0]
must('the browser sees the plan', Boolean(stored), listed.text)
const opened = JSON.parse(
  await crypto.openPlan(dataKey, accountId, stored.id, stored.version, stored.sealed)
)
const named = opened.plan ?? opened
check('it opens with the key, and only that is how', named.name === 'Smoke test', named.name)
let wrong = false
try {
  await crypto.openPlan(crypto.randomKey(), accountId, stored.id, stored.version, stored.sealed)
} catch {
  wrong = true
}
check('another key opens nothing', wrong)
named.name = 'Smoke test, renamed'
const put = await call('PUT', `/api/plans/${stored.id}`, {
  body: {
    baseVersion: stored.version,
    sealed: await crypto.sealPlan(
      dataKey,
      accountId,
      stored.id,
      stored.version + 1,
      JSON.stringify(opened)
    ),
  },
})
must('the browser stores a new sealed version', put.json?.version === stored.version + 1, put.text)
const relisted = await rpc('tools/call', { name: 'list_plans', arguments: {} })
check(
  'the assistant reads the browser’s version',
  JSON.stringify(relisted.result ?? {}).includes('Smoke test, renamed'),
  JSON.stringify(relisted).slice(0, 300)
)
const view = await rpc('resources/read', { uri: 'ui://outlive/picture.html' })
const viewText = view.result?.contents?.[0]?.text ?? ''
check(
  'the drawing opens this copy, not outlive.diy',
  viewText.includes(`${origin}/app/#/map`) && !viewText.includes('https://outlive.diy/app/'),
  viewText.slice(0, 120)
)

const deleted = await call('DELETE', '/api/account', { body: { confirm: email } })
check('the account deletes itself', deleted.json?.deleted === true, deleted.text)

console.log(failures ? `\n${failures} failed.` : '\nEvery check passed.')
process.exit(failures ? 1 : 0)
