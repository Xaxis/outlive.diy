import { createHash } from 'node:crypto'
import { createService } from './app.ts'
import { pgliteDb } from './pglite.ts'
import { migrate } from './migrate.ts'
import { readConfig } from './env.ts'
import { memoryMailer } from './mail.ts'
import { keyCheck, randomKey, toBase64Url } from '../protocol/crypto.ts'

/**
 * A whole service over a real (WebAssembly) Postgres, a mailbox the tests
 * read codes out of, a clock they move, and a browser that keeps cookies.
 */

export const ORIGIN = 'https://outlive.test'

export async function kit() {
  const db = await pgliteDb()
  await migrate(db)
  const result = readConfig({
    PUBLIC_ORIGIN: ORIGIN,
    DATABASE_URL: 'pglite',
    EMAIL_INDEX_KEY: toBase64Url(randomKey()),
    CODE_SECRET: 'x'.repeat(48),
    MAIL_DIR: '/nonexistent',
  })
  if (!result.ok) throw new Error(result.problems.join(' '))
  const mailer = memoryMailer()
  let now = new Date('2026-12-01T12:00:00Z')
  const handle = createService({
    db,
    config: result.config,
    mailer,
    now: () => now,
    pause: async () => undefined,
  })
  return {
    db,
    mailer,
    handle,
    advance: (seconds: number) => {
      now = new Date(now.getTime() + seconds * 1000)
    },
    now: () => now,
    close: () => db.close(),
  }
}

export type Kit = Awaited<ReturnType<typeof kit>>

/** A browser: same-origin requests that carry and keep their cookies. */
export function browser(k: Kit, options: { ip?: string; agent?: string } = {}) {
  const jar = new Map<string, string>()
  async function send(
    method: string,
    path: string,
    body?: unknown,
    headers: Record<string, string> = {}
  ) {
    const response = await k.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: {
          Origin: ORIGIN,
          'Sec-Fetch-Site': 'same-origin',
          'Content-Type': 'application/json',
          'User-Agent': options.agent ?? 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0',
          'X-Real-IP': options.ip ?? '203.0.113.7',
          Cookie: [...jar].map(([name, value]) => `${name}=${value}`).join('; '),
          ...headers,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
    )
    for (const line of response.headers.getSetCookie()) {
      const [pair] = line.split(';')
      const [name, ...rest] = pair!.split('=')
      const value = rest.join('=')
      if (/Max-Age=0/.test(line)) jar.delete(name!)
      else jar.set(name!, value)
    }
    const text = await response.text()
    return {
      status: response.status,
      body: text ? JSON.parse(text) : null,
      headers: response.headers,
    }
  }
  return {
    jar,
    get: (path: string) => send('GET', path),
    post: (path: string, body?: unknown, headers?: Record<string, string>) =>
      send('POST', path, body ?? {}, headers),
    put: (path: string, body: unknown) => send('PUT', path, body),
    del: (path: string, body?: unknown) => send('DELETE', path, body),
    /** Ask for a code and type it in, as a person would. */
    async signIn(email: string) {
      const asked = await this.post('/api/auth/code', { email })
      if (asked.status !== 200) throw new Error(`code: ${JSON.stringify(asked.body)}`)
      const code = k.mailer.sent.at(-1)!.code
      const verified = await this.post('/api/auth/verify', { email, code })
      if (verified.status !== 200) throw new Error(`verify: ${JSON.stringify(verified.body)}`)
      return verified.body.account as { id: string; created: boolean; keyCheck: string | null }
    },
  }
}

export type Browser = ReturnType<typeof browser>

/** A signed-in browser holding a fresh data key the account has adopted. */
export async function keyedBrowser(k: Kit, email = 'owner@example.com') {
  const b = browser(k)
  const account = await b.signIn(email)
  const dataKey = randomKey()
  const adopted = await b.post('/api/account/key', { keyCheck: await keyCheck(dataKey) })
  if (adopted.status !== 200) throw new Error(JSON.stringify(adopted.body))
  return { b, account, dataKey }
}

export function pkcePair() {
  const verifier = toBase64Url(randomKey()) + toBase64Url(randomKey()).slice(0, 10)
  const challenge = createHash('sha256').update(verifier).digest('base64url')
  return { verifier, challenge }
}

/** Run the whole OAuth dance an assistant runs, and return its tokens. */
export async function connect(
  k: Kit,
  b: Browser,
  dataKey: Uint8Array<ArrayBuffer>,
  options: { allowChanges?: boolean; redirect?: string } = {}
) {
  const redirect = options.redirect ?? 'https://claude.ai/api/mcp/auth_callback'
  const registered = await k.handle(
    new Request(`${ORIGIN}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_name: 'Claude',
        redirect_uris: [redirect],
        token_endpoint_auth_method: 'none',
      }),
    })
  )
  const client = (await registered.json()) as { client_id: string }
  const { verifier, challenge } = pkcePair()
  const params = {
    response_type: 'code',
    client_id: client.client_id,
    redirect_uri: redirect,
    state: 'state-123',
    code_challenge: challenge,
    code_challenge_method: 'S256',
    scope: 'read write',
    resource: `${ORIGIN}/mcp`,
  }
  const approved = await b.post('/api/oauth/approve', {
    ...params,
    allowChanges: options.allowChanges ?? true,
    dataKey: toBase64Url(dataKey),
  })
  if (approved.status !== 200) throw new Error(JSON.stringify(approved.body))
  const back = new URL(approved.body.redirect)
  const exchanged = await k.handle(
    new Request(`${ORIGIN}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code: back.searchParams.get('code')!,
        code_verifier: verifier,
        redirect_uri: redirect,
        client_id: client.client_id,
        resource: `${ORIGIN}/mcp`,
      }),
    })
  )
  const tokens = (await exchanged.json()) as {
    access_token: string
    refresh_token: string
    scope: string
  }
  return { clientId: client.client_id, tokens, back }
}
