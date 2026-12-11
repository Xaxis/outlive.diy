#!/usr/bin/env node
/**
 * The headline claim, enforced.
 *
 * outlive.diy sends a plan nowhere unless the reader asks Claude. That is the
 * whole basis on which somebody would type their custody structure into it,
 * and a claim like that is worth nothing unless something checks it. This
 * walks the application source and fails if it finds any way to reach the
 * network, or any reference to a host that is not this one, beyond the two
 * ways out below: asking Claude, and the visit counter, which is told nothing
 * about a plan.
 *
 * It is a lint, not a proof. The Content-Security-Policy in the app's own
 * document is the enforcement; this exists so that a change that would need the
 * policy loosened is caught in review rather than after it ships.
 */

import { readdirSync, readFileSync, statSync } from 'node:fs'
import { extname, join, relative } from 'node:path'

const ROOT = new URL('..', import.meta.url).pathname
const SCANNED = [join(ROOT, 'apps/web'), join(ROOT, 'packages/core/src')]
// What the browser bundle takes from the service package: the sealing format
// and the sentences about what an account holds. The server is checked below.
const SCANNED_SHARED = [join(ROOT, 'packages/service/src/protocol')]
const SKIP = new Set(['node_modules', '.next', '.next-dev', 'out', 'dist', 'coverage'])
// Written by the framework on every build, and it says at the top not to edit it.
const SKIP_FILES = new Set(['next-env.d.ts'])
const EXTENSIONS = new Set(['.ts', '.tsx', '.js', '.jsx', '.mjs', '.css', '.html'])

/**
 * Each rule names the thing it forbids and the reason, so a failure explains
 * itself without anybody having to read this file.
 */
const FORBIDDEN = [
  {
    pattern: /\bfetch\s*\(/g,
    what: 'fetch()',
    why: 'the app must not request anything, from anywhere',
  },
  { pattern: /\bXMLHttpRequest\b/g, what: 'XMLHttpRequest', why: 'same reason as fetch' },
  { pattern: /\bnew\s+WebSocket\b/g, what: 'WebSocket', why: 'same reason as fetch' },
  { pattern: /\bnew\s+EventSource\b/g, what: 'EventSource', why: 'same reason as fetch' },
  {
    pattern: /\bnavigator\.sendBeacon\b/g,
    what: 'sendBeacon',
    why: 'that is telemetry by another name',
  },
  {
    pattern: /\bimport\s*\(\s*['"]https?:/g,
    what: 'a remote dynamic import',
    why: 'nothing is loaded at runtime',
  },
  {
    pattern: /url\(\s*['"]?https?:\/\//g,
    what: 'a remote URL in CSS',
    why: 'fonts and images are bundled, never fetched',
  },
  {
    // Either case, so the framework's `<Script>` is held to it as well.
    pattern: /<(?:script|link|img|iframe)[^>]+(?:src|href)\s*=\s*['"]https?:\/\//gi,
    what: 'a remote asset tag',
    why: 'nothing is loaded from another origin but the visit counter, in its one file',
  },
  {
    pattern: /\bdata-ov-|\bwindow\.ov\b|\.ov\s*\(/g,
    what: 'a custom event for the visit counter',
    why: 'an event is a way to hand the counter something, and it is told nothing',
  },
]

/**
 * Hosts that may appear in source. Anything else is either a resource the app
 * would load, or a link that sends the user somewhere; both are worth a
 * deliberate decision, so both fail until listed here.
 */
const ALLOWED_HOSTS = new Set([
  'outlive.diy',
  'www.outlive.diy',
  'github.com',
  'www.w3.org', // SVG and XHTML namespaces, which are identifiers rather than addresses
  'openapi.vercel.sh', // JSON schema reference in config, never fetched by the app
  // The one host asking Claude reaches, named where the app says so. Allowing
  // it here only lets the source mention it; the SDK rule and the policy
  // check below are what keep any other file from reaching it.
  'api.anthropic.com',
])

const problems = []

/**
 * The third way out, and the only one that is the reader's own: their
 * outlive.diy account, which they sign in to. It is this site's own /api, from
 * one file, with relative paths only, so it cannot name another host; the
 * plans it carries are sealed before they reach it (lib/account/account.ts),
 * and a browser that never signed in never calls it.
 */
const THE_ACCOUNT = 'apps/web/lib/account/client.ts'
const ACCOUNT_API = 'https://outlive.diy/api/'

/**
 * The one way out that carries a plan, and the only place it may be.
 *
 * Asking Claude sends a request to Anthropic, from the reader's browser, with
 * the reader's own key, when they press a button that says so. That goes
 * through the Anthropic SDK, whose request is inside node_modules where the
 * patterns above cannot see it. So the SDK itself is the thing checked: it may
 * be imported by exactly one file, and the deployed policy may allow exactly
 * one host for it. Anything wider fails here rather than in review.
 */
const THE_WAY_OUT = 'apps/web/lib/ai/client.ts'
const CLAUDE_HOST = 'https://api.anthropic.com'
const SDK_IMPORT =
  /from\s+['"]@anthropic-ai\/sdk(?:\/[^'"]*)?['"]|import\(\s*['"]@anthropic-ai\/sdk/g
const BROWSER_OPT_IN = /dangerouslyAllowBrowser/g

/**
 * The other way out: Overlook, the site owner's own visit counter.
 *
 * One tag in one file loads one script, which may load a second for Web
 * Vitals and posts to one endpoint. What it sends is the page's origin and
 * path, which here is `/`, `/app/` or `/terms/`, because every view lives in
 * the fragment and the counter drops the fragment unless told the site routes
 * by hash. So the tag must not say so (`data-hash`), must not move where the
 * reports go (`data-api`), and must turn off link and download reporting
 * (`data-outbound="false"`), and the custom-event rule above keeps the app
 * from handing it anything. These three URLs are the only ones on that host
 * the source may name and the policy may allow.
 */
const THE_COUNTER = 'apps/web/app/layout.tsx'
const COUNTER_HOST = 'overlook.technology'
const COUNTER_SCRIPTS = ['https://overlook.technology/s.js', 'https://overlook.technology/v.js']
const COUNTER_ENDPOINT = 'https://overlook.technology/e'
const COUNTER_URLS = new Set([...COUNTER_SCRIPTS, COUNTER_ENDPOINT])
const COUNTER_TAG = /<Script\b[^>]*?\bsrc="https:\/\/overlook\.technology\/s\.js"[^>]*?\/>/g

function walk(dir) {
  for (const entry of readdirSync(dir)) {
    if (SKIP.has(entry)) continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full)
    else if (EXTENSIONS.has(extname(full)) && !SKIP_FILES.has(entry)) inspect(full)
  }
}

function inspect(file) {
  const source = readFileSync(file, 'utf8')
  const where = relative(ROOT, file)

  // Where the counter's tag starts, if this is its file and it has one. That
  // tag alone may load a remote script, and it is inspected in full below.
  const counterTags = where === THE_COUNTER ? [...source.matchAll(COUNTER_TAG)] : []
  const isCounterTag = (index) => counterTags.some((tag) => tag.index === index)

  for (const rule of FORBIDDEN) {
    rule.pattern.lastIndex = 0
    let match
    while ((match = rule.pattern.exec(source)) !== null) {
      if (isCounterTag(match.index)) continue
      // An allow comment must say why, on the line above.
      const before = source.slice(0, match.index)
      const line = before.split('\n').length
      if (/no-network-allow:/.test(source.split('\n')[line - 2] ?? '')) continue
      if (where === THE_ACCOUNT && rule.what === 'fetch()') continue
      problems.push(`${where}:${line}  ${rule.what}: ${rule.why}`)
    }
  }

  if (where === THE_COUNTER) {
    if (counterTags.length !== 1)
      problems.push(
        `${where}  has ${counterTags.length} visit counter tags; it must have exactly one`
      )
    for (const [tag] of counterTags) {
      if (!/\sdata-outbound="false"/.test(tag))
        problems.push(
          `${where}  the visit counter must carry data-outbound="false": a link or download it reported could name something from the plan`
        )
      for (const [attribute, why] of [
        ['data-hash', 'it would send the fragment, where every view lives'],
        ['data-api', 'it would send the reports somewhere the policy does not name'],
      ])
        if (new RegExp(`\\s${attribute}\\b`).test(tag))
          problems.push(`${where}  the visit counter must not carry ${attribute}: ${why}`)
    }
  }

  if (where !== THE_WAY_OUT) {
    for (const [pattern, what] of [
      [SDK_IMPORT, 'the Anthropic SDK'],
      [BROWSER_OPT_IN, 'dangerouslyAllowBrowser'],
    ]) {
      pattern.lastIndex = 0
      const match = pattern.exec(source)
      if (match) {
        const line = source.slice(0, match.index).split('\n').length
        problems.push(
          `${where}:${line}  ${what} outside ${THE_WAY_OUT}, the one file allowed to reach Anthropic`
        )
      }
    }
  }

  if (where === THE_ACCOUNT && /https?:\/\//.test(source))
    problems.push(
      `${where}  names a full address; the account client may only call this site's own /api by a relative path`
    )
  if (where === THE_ACCOUNT && /fetch\(\s*(?!path\b)/.test(source))
    problems.push(`${where}  calls fetch with something other than its typed /api/ path`)

  const urls = source.match(/https?:\/\/[^\s'"`)<>]+/g) ?? []
  for (const url of urls) {
    let host
    try {
      host = new URL(url).host
    } catch {
      continue
    }
    if (ALLOWED_HOSTS.has(host)) continue
    const line = source.slice(0, source.indexOf(url)).split('\n').length
    if (host === COUNTER_HOST) {
      if (!COUNTER_URLS.has(url))
        problems.push(
          `${where}:${line}  ${url} is not one of the visit counter's ${[...COUNTER_URLS].join(', ')}`
        )
      continue
    }
    problems.push(`${where}:${line}  reference to ${host}, which is not an allowed host`)
  }
}

for (const dir of [...SCANNED, ...SCANNED_SHARED]) {
  try {
    walk(dir)
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
}

// The policy that enforces all of this, read from the file that deploys it.
// Every source it names that is not a keyword in quotes is listed here against
// its directive, and anything else, a host, a scheme or a wildcard, fails.
const ALLOWED_SOURCES = {
  'connect-src': [ACCOUNT_API, CLAUDE_HOST, COUNTER_ENDPOINT],
  'script-src': COUNTER_SCRIPTS,
  'img-src': ['data:'],
}
const deployed = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'))
const policy = deployed.headers
  .flatMap((rule) => rule.headers)
  .find((header) => header.key === 'Content-Security-Policy')?.value
const directives = new Map(
  (policy ?? '')
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name)
    .map(([name, ...values]) => [name, values])
)
for (const [name, values] of directives) {
  for (const source of values) {
    if (source.startsWith("'")) continue
    if (!(ALLOWED_SOURCES[name] ?? []).includes(source))
      problems.push(`vercel.json  ${name} allows ${source}, which nothing in this app needs`)
  }
}
const connect = (directives.get('connect-src') ?? []).toSorted().join(' ')
const expected = ALLOWED_SOURCES['connect-src'].toSorted().join(' ')
if (connect !== expected)
  problems.push(
    `vercel.json  connect-src is "${connect || 'missing'}"; it must be exactly ${expected}: the reader's own account, asking Claude, and the visit counter's endpoint`
  )

/**
 * A self-hosted copy serves this same policy with its own /api/ in place of
 * outlive.diy's and the visit counter taken out, which
 * packages/service/src/server/site.ts does. That function is run here on a
 * sample origin, and what it gives may name the copy's own account and
 * Anthropic and nothing else: two ways out, where outlive.diy has three.
 */
const THE_FRONT_DOOR = 'packages/service/src/server/site.ts'
const { selfHostedPolicy } = await import(new URL(`../${THE_FRONT_DOOR}`, import.meta.url).href)
const SAMPLE_ORIGIN = 'https://plans.example.org'
const selfHosted = new Map(
  selfHostedPolicy(policy ?? '', SAMPLE_ORIGIN)
    .split(';')
    .map((part) => part.trim().split(/\s+/))
    .filter(([name]) => name)
    .map(([name, ...values]) => [name, values])
)
const SELF_HOSTED_SOURCES = {
  'connect-src': [`${SAMPLE_ORIGIN}/api/`, CLAUDE_HOST],
  'img-src': ['data:'],
}
for (const [name, values] of selfHosted)
  for (const source of values) {
    if (source.startsWith("'")) continue
    if (!(SELF_HOSTED_SOURCES[name] ?? []).includes(source))
      problems.push(
        `${THE_FRONT_DOOR}  gives a self-hosted copy ${name} ${source}, which it does not need`
      )
  }
if (
  (selfHosted.get('connect-src') ?? []).toSorted().join(' ') !==
  SELF_HOSTED_SOURCES['connect-src'].toSorted().join(' ')
)
  problems.push(
    `${THE_FRONT_DOOR}  a self-hosted copy's connect-src must be exactly its own /api/ and ${CLAUDE_HOST}`
  )

/**
 * The account service runs on the server and sends exactly one thing out:
 * the sign-in code, to Resend, from one file. Everything else it does is
 * answer requests. It never imports the Anthropic SDK and never fetches a
 * client's metadata: the ones it accepts by address are pinned in code.
 * The entry points beside it are held to the same, the self-hosted server
 * (src/selfhost.ts and the front door it serves the site through) included.
 */
const SERVICE = join(ROOT, 'packages/service/src')
const THE_MAIL = 'packages/service/src/server/mail.ts'
function walkService(dir) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walkService(full)
    else if (entry.endsWith('.ts') && !entry.endsWith('.test.ts') && entry !== 'test-kit.ts') {
      const source = readFileSync(full, 'utf8')
      const where = relative(ROOT, full)
      const fetches = [...source.matchAll(/\bfetch\s*\(\s*(['"`][^'"`]*)?/g)]
      for (const match of fetches) {
        const line = source.slice(0, match.index).split('\n').length
        if (where !== THE_MAIL || match[1] !== "'https://api.resend.com/emails")
          problems.push(
            `${where}:${line}  fetch(): the service sends nothing out but the sign-in code to Resend, from ${THE_MAIL}`
          )
      }
      SDK_IMPORT.lastIndex = 0
      if (SDK_IMPORT.test(source))
        problems.push(`${where}  the Anthropic SDK has no place in the account service`)
    }
  }
}
walkService(SERVICE)

if (problems.length > 0) {
  console.error('no-network: the application must not be able to reach the network.\n')
  for (const problem of problems) console.error(`  ${problem}`)
  console.error(
    '\nIf a match is deliberate and genuinely local, put a `no-network-allow: <reason>` comment on the line above it.'
  )
  process.exit(1)
}

console.log(
  `no-network: three ways out and no other in apps/web or packages/core/src: ${THE_ACCOUNT} to ${ACCOUNT_API}, ${THE_WAY_OUT} to ${CLAUDE_HOST}, and the visit counter in ${THE_COUNTER} to ${COUNTER_ENDPOINT}; two in a self-hosted copy, its own /api/ and ${CLAUDE_HOST}; and one out of the service, ${THE_MAIL} to Resend`
)
