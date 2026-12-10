import { createHash, timingSafeEqual } from 'node:crypto'
import type { Ctx, Session } from './auth.ts'
import { bytes, one } from './db.ts'
import { HttpError, clientAddress, oauthError } from './http.ts'
import { HOUR, DAY, network, spend } from './limits.ts'
import {
  deriveKey,
  equalBytes,
  fromBase64Url,
  keyCheck,
  open,
  randomBytes,
  randomCode,
  randomKey,
  seal,
  sha256,
  toBase64Url,
  utf8,
} from '../protocol/crypto.ts'

/**
 * OAuth 2.1 for assistants, after Overhead's and Overlook's: dynamic client
 * registration and pinned client metadata documents, PKCE with S256 only,
 * RFC 8707 resource indicators, RFC 9207 `iss` on every redirect, rotating
 * refresh tokens whose reuse ends the grant, and RFC 7009 revocation.
 *
 * What is outlive's own is where the key goes. Approving an assistant is done
 * in a browser that holds the account's data key, and the key travels with
 * the approval: sealed under the authorisation code, then, when the assistant
 * trades the code for tokens, sealed under a fresh grant key that is written
 * into the tokens and nowhere else. The database keeps only the sealed key and
 * the tokens' hashes, so it cannot open a plan on an assistant's behalf until
 * the assistant calls with a token.
 */

export const SCOPES = ['read', 'write'] as const
export const ACCESS_SECONDS = HOUR
/** A grant whose refresh token goes unused this long has to be approved again. */
export const REFRESH_IDLE_SECONDS = 90 * DAY
const CODE_SECONDS = 5 * 60
/** A client that retries a refresh within this many seconds gets an answer, not a sign-out. */
const REFRESH_GRACE_SECONDS = 60
const SPENT_KEPT = 10

export interface Client {
  id: string
  /** Who the code really reaches, named from its return address. */
  name: string
  redirectUris: string[]
  authMethod: 'none' | 'client_secret_post' | 'client_secret_basic'
  secretHash: Uint8Array | null
}

/**
 * The web callbacks a code may be sent to, each with the name the consent page
 * shows. Anything else must be this computer: a loopback address or an app's
 * own scheme. A link somebody sends you can only ever deliver access to one of
 * these or to a program running where you clicked it.
 */
export const CALLBACKS: Record<string, string> = {
  'https://claude.ai/api/mcp/auth_callback': 'Claude',
  'https://claude.com/api/mcp/auth_callback': 'Claude',
  'https://chatgpt.com/connector_platform_oauth_redirect': 'ChatGPT',
  'https://vscode.dev/redirect': 'Visual Studio Code',
  'https://insiders.vscode.dev/redirect': 'Visual Studio Code',
}

/** Client metadata documents accepted by URL, pinned here and never fetched. */
export const PINNED_CLIENTS: Record<string, { redirectUris: string[] }> = {
  'https://claude.ai/oauth/mcp-oauth-client-metadata': {
    redirectUris: ['https://claude.ai/api/mcp/auth_callback'],
  },
  'https://claude.ai/oauth/claude-code-client-metadata': {
    redirectUris: ['http://localhost/callback', 'http://127.0.0.1/callback'],
  },
  'https://chatgpt.com/oauth/client.json': {
    redirectUris: ['https://chatgpt.com/connector_platform_oauth_redirect'],
  },
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])
/**
 * Programs that answer their own scheme, named. A scheme is otherwise only
 * accepted in the reverse-domain form RFC 8252 §7.1 asks native apps to use
 * (com.example.app:/callback). Anything else is refused, because some
 * schemes are browsers in disguise: microsoft-edge:https://… on Windows and
 * x-safari-https://… on iOS open a web page, and a code sent there is a code
 * sent to whoever runs that page.
 */
const NAMED_SCHEMES = new Set([
  'cursor:',
  'vscode:',
  'vscode-insiders:',
  'windsurf:',
  'zed:',
  'raycast:',
])
const REVERSE_DOMAIN = /^[a-z][a-z0-9-]*(\.[a-z0-9-]+)+:$/
/** A URL inside the address, which a launcher scheme would open. */
const EMBEDDED_URL = /[a-z][a-z0-9+.-]*:\/\//i

function parse(uri: string): URL | null {
  try {
    return new URL(uri)
  } catch {
    return null
  }
}

export function isLoopback(uri: string): boolean {
  const url = parse(uri)
  return (
    !!url &&
    url.protocol === 'http:' &&
    LOOPBACK.has(url.hostname) &&
    !url.username &&
    !url.password &&
    !url.hash
  )
}

/** An app's own scheme (cursor://, com.example.app:/), which only an installed program answers. */
export function isAppScheme(uri: string): boolean {
  const url = parse(uri)
  if (!url || url.hash || url.username || url.password) return false
  if (!NAMED_SCHEMES.has(url.protocol) && !REVERSE_DOMAIN.test(url.protocol)) return false
  return !EMBEDDED_URL.test(uri.slice(url.protocol.length))
}

export function redirectAllowed(uri: string): boolean {
  return uri in CALLBACKS || isLoopback(uri) || isAppScheme(uri)
}

export function destinationName(uri: string): string {
  return CALLBACKS[uri] ?? 'a program on this computer'
}

/** Exact, or on loopback the same but for the port, which a native app picks per run (RFC 8252 §7.3). */
export function sameRedirect(registered: string, presented: string): boolean {
  if (registered === presented) return true
  if (!isLoopback(registered) || !isLoopback(presented)) return false
  const a = new URL(registered)
  const b = new URL(presented)
  return a.hostname === b.hostname && a.pathname === b.pathname && a.search === b.search
}

export async function clientById(ctx: Ctx, id: string): Promise<Client | null> {
  const pinned = PINNED_CLIENTS[id]
  if (pinned) {
    const name = destinationName(pinned.redirectUris[0]!)
    // A row of its own, so codes and grants name it like any other client.
    await ctx.db.query(
      `insert into oauth_clients (id, name, redirect_uris, auth_method, created_at)
       values ($1, $2, $3, 'none', $4) on conflict (id) do nothing`,
      [id, name, pinned.redirectUris, ctx.now()]
    )
    return { id, name, redirectUris: pinned.redirectUris, authMethod: 'none', secretHash: null }
  }
  if (!/^oc_[0-9a-z]{24}$/.test(id)) return null
  const row = await one<{
    id: string
    name: string
    redirect_uris: string[]
    auth_method: string
    secret_hash: Uint8Array | null
  }>(
    ctx.db,
    `select id, name, redirect_uris, auth_method, secret_hash from oauth_clients where id = $1`,
    [id]
  )
  if (!row) return null
  return {
    id: row.id,
    name: row.name,
    redirectUris: row.redirect_uris,
    authMethod: row.auth_method as Client['authMethod'],
    secretHash: row.secret_hash ? bytes(row.secret_hash) : null,
  }
}

export function protectedResource(ctx: Ctx) {
  const origin = ctx.config.PUBLIC_ORIGIN
  return {
    resource: `${origin}/mcp`,
    authorization_servers: [origin],
    scopes_supported: [...SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'outlive.diy',
    resource_documentation: `${origin}/app/#/account`,
  }
}

export function authorizationServer(ctx: Ctx) {
  const origin = ctx.config.PUBLIC_ORIGIN
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/connect/`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    scopes_supported: [...SCOPES],
    response_types_supported: ['code'],
    response_modes_supported: ['query'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none', 'client_secret_post', 'client_secret_basic'],
    revocation_endpoint_auth_methods_supported: [
      'none',
      'client_secret_post',
      'client_secret_basic',
    ],
    client_id_metadata_document_supported: true,
    authorization_response_iss_parameter_supported: true,
    service_documentation: `${origin}/app/#/account`,
  }
}

/** RFC 7591 dynamic registration. Public facts about a program; nothing about a person. */
export async function register(
  ctx: Ctx,
  request: Request,
  body: Record<string, unknown>
): Promise<Response> {
  const net = network(clientAddress(request))
  await spend(ctx.db, ctx.config.emailIndexKey, ctx.now(), [
    { rule: { name: 'register-network', limit: 60, windowSeconds: HOUR }, who: net },
    { rule: { name: 'register-network-day', limit: 200, windowSeconds: DAY }, who: net },
    { rule: { name: 'register-all', limit: 20_000, windowSeconds: DAY }, who: 'all' },
  ])
  const uris = body.redirect_uris
  if (
    !Array.isArray(uris) ||
    uris.length === 0 ||
    uris.length > 10 ||
    !uris.every((uri) => typeof uri === 'string' && uri.length <= 500)
  )
    return oauthError(
      400,
      'invalid_redirect_uri',
      'redirect_uris is a list of up to ten addresses.'
    )
  const refused = (uris as string[]).find((uri) => !redirectAllowed(uri))
  if (refused)
    return oauthError(
      400,
      'invalid_redirect_uri',
      `outlive.diy sends access only to Claude, ChatGPT, Visual Studio Code or a program on this computer, and ${refused} is none of those. Ask for another at https://github.com/Xaxis/outlive.diy/issues.`
    )
  const requested =
    typeof body.token_endpoint_auth_method === 'string' ? body.token_endpoint_auth_method : 'none'
  // A client that asks to sign its requests with a private key is treated as a
  // public one with PKCE, which it also does; its assertion is not needed.
  const authMethod: Client['authMethod'] =
    requested === 'client_secret_post' || requested === 'client_secret_basic' ? requested : 'none'
  const grantTypes = Array.isArray(body.grant_types)
    ? body.grant_types
    : ['authorization_code', 'refresh_token']
  if (!grantTypes.includes('authorization_code'))
    return oauthError(
      400,
      'invalid_client_metadata',
      'This server issues authorization codes only.'
    )
  const rawName = typeof body.client_name === 'string' ? body.client_name.trim().slice(0, 80) : ''
  const name = rawName || destinationName(uris[0] as string)
  const id = `oc_${randomCode(24).toLowerCase()}`
  const secret = authMethod === 'none' ? null : `ocs_${toBase64Url(randomBytes(32))}`
  await ctx.db.query(
    `insert into oauth_clients (id, name, redirect_uris, auth_method, secret_hash, created_at)
     values ($1, $2, $3, $4, $5, $6)`,
    [id, name, uris, authMethod, secret ? await sha256(utf8(secret)) : null, ctx.now()]
  )
  return new Response(
    JSON.stringify({
      client_id: id,
      client_id_issued_at: Math.floor(ctx.now().getTime() / 1000),
      client_name: name,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: authMethod,
      ...(secret ? { client_secret: secret, client_secret_expires_at: 0 } : {}),
    }),
    { status: 201, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } }
  )
}

export interface AuthorizationRequest {
  clientId: string
  redirectUri: string
  state: string | null
  codeChallenge: string
  scope: string
  resource: string
}

function scopeOf(value: unknown): string {
  const asked = typeof value === 'string' ? value.split(/\s+/).filter(Boolean) : []
  // An assistant that asks for nothing in particular is offered what the
  // reader chooses on the consent page; write always brings read with it.
  return asked.includes('write') ? 'read write' : 'read'
}

/**
 * Check an authorisation request the consent page was opened with. A bad
 * client or return address is shown on the page and never redirected to,
 * because sending an error to an unverified address is how codes get stolen.
 */
export async function checkRequest(ctx: Ctx, params: Record<string, unknown>) {
  const str = (name: string) => (typeof params[name] === 'string' ? (params[name] as string) : '')
  const clientId = str('client_id')
  const redirectUri = str('redirect_uri')
  const client = clientId ? await clientById(ctx, clientId) : null
  if (!client)
    throw new HttpError(
      400,
      'unknown_client',
      'The assistant that sent you here is not one outlive.diy knows. Start connecting again from the assistant.'
    )
  const registered = client.redirectUris.find((uri) => sameRedirect(uri, redirectUri))
  if (!registered || !redirectAllowed(redirectUri))
    throw new HttpError(
      400,
      'bad_redirect',
      'The return address in this request is not the one the assistant registered. Start again from the assistant.'
    )
  if (str('response_type') !== 'code')
    throw new HttpError(400, 'bad_response_type', 'This only issues authorization codes.')
  const challenge = str('code_challenge')
  if (str('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(challenge))
    throw new HttpError(400, 'pkce_required', 'The assistant must use PKCE with S256.')
  const resource = str('resource') || `${ctx.config.PUBLIC_ORIGIN}/mcp`
  if (resource !== `${ctx.config.PUBLIC_ORIGIN}/mcp` && resource !== ctx.config.PUBLIC_ORIGIN)
    throw new HttpError(400, 'bad_resource', 'That resource is not this one.')
  const state = str('state')
  return {
    request: {
      clientId: client.id,
      redirectUri,
      state: state || null,
      codeChallenge: challenge,
      scope: scopeOf(params.scope),
      resource: `${ctx.config.PUBLIC_ORIGIN}/mcp`,
    } satisfies AuthorizationRequest,
    client: {
      name: client.name,
      registeredName: client.name,
      destination: destinationName(redirectUri),
      host: new URL(redirectUri).host || new URL(redirectUri).protocol,
    },
  }
}

function withParams(uri: string, params: Record<string, string | null>): string {
  const url = new URL(uri)
  for (const [key, value] of Object.entries(params))
    if (value !== null) url.searchParams.set(key, value)
  return url.toString()
}

/**
 * The reader said yes in a browser that holds the data key. The key is
 * checked against the account, sealed under the one-use code, and the code
 * goes back to the assistant through the browser.
 */
export async function approve(
  ctx: Ctx,
  session: Session,
  body: Record<string, unknown>
): Promise<{ redirect: string }> {
  const { request } = await checkRequest(ctx, body)
  const scope = body.allowChanges === true ? 'read write' : 'read'
  const dataKey = typeof body.dataKey === 'string' ? fromBase64Url(body.dataKey) : null
  if (!dataKey || dataKey.length !== 32)
    throw new HttpError(400, 'no_key', 'This browser has no key for the account.')
  const account = await one<{ key_check: string | null }>(
    ctx.db,
    `select key_check from accounts where id = $1`,
    [session.accountId]
  )
  if (!account?.key_check || account.key_check !== (await keyCheck(dataKey)))
    throw new HttpError(409, 'other_key', 'The key in this browser is not this account’s.')
  const codeBytes = randomBytes(32)
  const code = `olc_${toBase64Url(codeBytes)}`
  const codeHash = await sha256(utf8(code))
  const sealedKey = await seal(
    await deriveKey(codeBytes, 'oauth code'),
    dataKey,
    `code:${toBase64Url(codeHash)}`
  )
  await ctx.db.query(
    `insert into oauth_codes (code_hash, client_id, account_id, redirect_uri, challenge, scope, resource, sealed_key, expires_at)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [
      codeHash,
      request.clientId,
      session.accountId,
      request.redirectUri,
      request.codeChallenge,
      scope,
      request.resource,
      toBase64Url(sealedKey),
      new Date(ctx.now().getTime() + CODE_SECONDS * 1000),
    ]
  )
  return {
    redirect: withParams(request.redirectUri, {
      code,
      state: request.state,
      iss: ctx.config.PUBLIC_ORIGIN,
    }),
  }
}

export async function deny(ctx: Ctx, body: Record<string, unknown>): Promise<{ redirect: string }> {
  const { request } = await checkRequest(ctx, body)
  return {
    redirect: withParams(request.redirectUri, {
      error: 'access_denied',
      error_description: 'The reader did not connect this assistant.',
      state: request.state,
      iss: ctx.config.PUBLIC_ORIGIN,
    }),
  }
}

// ---------------------------------------------------------------------------
// Tokens.

interface ParsedToken {
  kind: 'access' | 'refresh'
  grantId: string
  grantKey: Uint8Array<ArrayBuffer>
}

const TOKEN = /^ol([ar])_(g[A-Za-z0-9_-]{22})\.[A-Za-z0-9_-]{43}\.([A-Za-z0-9_-]{43})$/

export function parseToken(token: string): ParsedToken | null {
  const match = TOKEN.exec(token)
  if (!match) return null
  return {
    kind: match[1] === 'a' ? 'access' : 'refresh',
    grantId: match[2]!,
    grantKey: fromBase64Url(match[3]!),
  }
}

function makeToken(kind: 'a' | 'r', grantId: string, grantKey: Uint8Array): string {
  return `ol${kind}_${grantId}.${toBase64Url(randomBytes(32))}.${toBase64Url(grantKey)}`
}

const grantContext = (grantId: string) => `grant:${grantId}`

/** A fresh pair of tokens for a grant. The access token is recorded by hash here; the refresh token's hash is the caller's to store. */
async function issue(ctx: Ctx, grantId: string, grantKey: Uint8Array, scope: string) {
  const access = makeToken('a', grantId, grantKey)
  const refresh = makeToken('r', grantId, grantKey)
  return {
    tokens: {
      access_token: access,
      token_type: 'Bearer',
      expires_in: ACCESS_SECONDS,
      refresh_token: refresh,
      scope,
    },
    refreshHash: await sha256(utf8(refresh)),
    record: async (db: Ctx['db']) =>
      db.query(`insert into access_tokens (token_hash, grant_id, expires_at) values ($1, $2, $3)`, [
        await sha256(utf8(access)),
        grantId,
        new Date(ctx.now().getTime() + ACCESS_SECONDS * 1000),
      ]),
  }
}

function clientCredentials(
  request: Request,
  form: Record<string, string>
): { id: string | null; secret: string | null } {
  const header = request.headers.get('authorization')
  if (header?.startsWith('Basic ')) {
    const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8')
    const at = decoded.indexOf(':')
    if (at > 0)
      return {
        id: decodeURIComponent(decoded.slice(0, at)),
        secret: decodeURIComponent(decoded.slice(at + 1)),
      }
  }
  let id: string | null = form.client_id ?? null
  // A client authenticating with a signed assertion names itself in its subject.
  if (!id && form.client_assertion) {
    try {
      const payload = JSON.parse(
        Buffer.from(form.client_assertion.split('.')[1] ?? '', 'base64url').toString('utf8')
      )
      if (typeof payload.sub === 'string') id = payload.sub
    } catch {
      id = null
    }
  }
  return { id, secret: form.client_secret ?? null }
}

async function authenticateClient(
  ctx: Ctx,
  request: Request,
  form: Record<string, string>
): Promise<Client | Response> {
  const { id, secret } = clientCredentials(request, form)
  const client = id ? await clientById(ctx, id) : null
  if (!client) return oauthError(401, 'invalid_client', 'That client is not registered here.')
  if (client.authMethod !== 'none') {
    if (!secret || !client.secretHash || !equalBytes(await sha256(utf8(secret)), client.secretHash))
      return oauthError(401, 'invalid_client', 'The client secret is wrong.')
  }
  return client
}

function pkce(verifier: string): string {
  return createHash('sha256').update(verifier).digest('base64url')
}

export async function token(
  ctx: Ctx,
  request: Request,
  form: Record<string, string>
): Promise<Response> {
  const client = await authenticateClient(ctx, request, form)
  if (client instanceof Response) return client
  if (form.grant_type === 'authorization_code') return exchangeCode(ctx, client, form)
  if (form.grant_type === 'refresh_token') return refresh(ctx, client, form)
  return oauthError(400, 'unsupported_grant_type', 'Use authorization_code or refresh_token.')
}

async function exchangeCode(
  ctx: Ctx,
  client: Client,
  form: Record<string, string>
): Promise<Response> {
  const code = form.code ?? ''
  const verifier = form.code_verifier ?? ''
  if (!code.startsWith('olc_') || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier))
    return oauthError(400, 'invalid_grant', 'A code and its PKCE verifier are needed.')
  const codeHash = await sha256(utf8(code))
  // Deleting it as it is read makes it single-use even when two requests race.
  const row = (
    await ctx.db.query<{
      client_id: string
      account_id: string
      redirect_uri: string
      challenge: string
      scope: string
      resource: string
      sealed_key: string
      expires_at: Date
    }>(`delete from oauth_codes where code_hash = $1 returning *`, [codeHash])
  )[0]
  if (!row || new Date(row.expires_at) <= ctx.now())
    return oauthError(400, 'invalid_grant', 'That code has been used or has expired.')
  if (row.client_id !== client.id)
    return oauthError(400, 'invalid_grant', 'That code was issued to another client.')
  if (form.redirect_uri && !sameRedirect(row.redirect_uri, form.redirect_uri))
    return oauthError(
      400,
      'invalid_grant',
      'The return address does not match the one the code was issued for.'
    )
  const expected = Buffer.from(row.challenge)
  const given = Buffer.from(pkce(verifier))
  if (expected.length !== given.length || !timingSafeEqual(expected, given))
    return oauthError(400, 'invalid_grant', 'The PKCE verifier does not match.')
  if (form.resource && form.resource !== row.resource && form.resource !== ctx.config.PUBLIC_ORIGIN)
    return oauthError(400, 'invalid_target', 'That resource is not this one.')

  const codeBytes = fromBase64Url(code.slice(4))
  const dataKey = await open(
    await deriveKey(codeBytes, 'oauth code'),
    fromBase64Url(row.sealed_key),
    `code:${toBase64Url(codeHash)}`
  )
  const grantId = `g${toBase64Url(randomBytes(16))}`
  const grantKey = randomKey()
  const { tokens, refreshHash, record } = await issue(ctx, grantId, grantKey, row.scope)
  await ctx.db.transaction(async (db) => {
    await db.query(
      `insert into grants (id, account_id, client_id, scope, sealed_key, refresh_hash, refreshed_at, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $7)`,
      [
        grantId,
        row.account_id,
        client.id,
        row.scope,
        toBase64Url(await seal(grantKey, dataKey, grantContext(grantId))),
        refreshHash,
        ctx.now(),
      ]
    )
    await record(db)
  })
  return new Response(JSON.stringify(tokens), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    },
  })
}

async function refresh(ctx: Ctx, client: Client, form: Record<string, string>): Promise<Response> {
  const parsed = parseToken(form.refresh_token ?? '')
  if (!parsed || parsed.kind !== 'refresh')
    return oauthError(400, 'invalid_grant', 'That is not a refresh token from here.')
  const presented = await sha256(utf8(form.refresh_token!))
  const now = ctx.now()
  const result = await ctx.db.transaction(async (db) => {
    const grant = await one<{
      client_id: string
      scope: string
      sealed_key: string
      refresh_hash: Uint8Array
      previous_refresh_hash: Uint8Array | null
      spent_refresh: Uint8Array[]
      refreshed_at: Date
    }>(
      db,
      `select client_id, scope, sealed_key, refresh_hash, previous_refresh_hash, spent_refresh, refreshed_at from grants where id = $1 for update`,
      [parsed.grantId]
    )
    if (!grant) return { error: 'That connection has ended. Connect again.' }
    if (grant.client_id !== client.id)
      return { error: 'That refresh token belongs to another client.' }
    // The key inside the token must open the grant's sealed key, or the token
    // was forged. This comes before the reuse check, so that ending a
    // connection takes one of its real tokens and not just its id.
    try {
      await open(parsed.grantKey, fromBase64Url(grant.sealed_key), grantContext(parsed.grantId))
    } catch {
      return { error: 'That refresh token is not this connection’s.' }
    }
    const current = equalBytes(bytes(grant.refresh_hash), presented)
    const retried =
      !current &&
      grant.previous_refresh_hash !== null &&
      equalBytes(bytes(grant.previous_refresh_hash), presented) &&
      now.getTime() - new Date(grant.refreshed_at).getTime() < REFRESH_GRACE_SECONDS * 1000
    if (!current && !retried) {
      const reused = (grant.spent_refresh ?? []).some((hash) => equalBytes(bytes(hash), presented))
      if (reused || grant.previous_refresh_hash) {
        // A spent refresh token came back: somebody has a copy. End the grant.
        await db.query(`delete from grants where id = $1`, [parsed.grantId])
        return {
          error:
            'That refresh token was already used, so the connection has been ended. Connect again.',
        }
      }
      return { error: 'That refresh token is not this connection’s.' }
    }
    if (now.getTime() - new Date(grant.refreshed_at).getTime() > REFRESH_IDLE_SECONDS * 1000) {
      await db.query(`delete from grants where id = $1`, [parsed.grantId])
      return { error: 'That connection went unused too long. Connect again.' }
    }
    const { tokens, refreshHash, record } = await issue(
      ctx,
      parsed.grantId,
      parsed.grantKey,
      grant.scope
    )
    await record(db)
    const spent = [bytes(grant.refresh_hash), ...(grant.spent_refresh ?? []).map(bytes)].slice(
      0,
      SPENT_KEPT
    )
    await db.query(
      `update grants set refresh_hash = $2, previous_refresh_hash = $3, spent_refresh = $4, refreshed_at = $5 where id = $1`,
      [parsed.grantId, refreshHash, presented, spent, now]
    )
    await db.query(`delete from access_tokens where grant_id = $1 and expires_at < $2`, [
      parsed.grantId,
      now,
    ])
    return { tokens }
  })
  if ('error' in result) return oauthError(400, 'invalid_grant', result.error!)
  return new Response(JSON.stringify(result.tokens), {
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      Pragma: 'no-cache',
    },
  })
}

/** RFC 7009: revoking either token ends the whole connection. Always 200. */
export async function revoke(
  ctx: Ctx,
  request: Request,
  form: Record<string, string>
): Promise<Response> {
  const client = await authenticateClient(ctx, request, form)
  if (client instanceof Response) return client
  const parsed = parseToken(form.token ?? '')
  if (parsed) {
    const hash = await sha256(utf8(form.token!))
    const grant = await one<{ id: string; client_id: string; refresh_hash: Uint8Array }>(
      ctx.db,
      `select id, client_id, refresh_hash from grants where id = $1`,
      [parsed.grantId]
    )
    const access = await one(
      ctx.db,
      `select 1 from access_tokens where token_hash = $1 and grant_id = $2`,
      [hash, parsed.grantId]
    )
    if (
      grant &&
      grant.client_id === client.id &&
      (access || equalBytes(bytes(grant.refresh_hash), hash))
    )
      await ctx.db.query(`delete from grants where id = $1`, [grant.id])
  }
  return new Response(null, { status: 200, headers: { 'Cache-Control': 'no-store' } })
}

export interface Grant {
  id: string
  accountId: string
  clientName: string
  canChange: boolean
  dataKey: Uint8Array<ArrayBuffer>
}

/**
 * The grant an MCP request's bearer token names, with the data key opened
 * from it. Null for anything that is not a live access token; the caller
 * answers 401 with where to sign in.
 */
export async function grantFor(ctx: Ctx, request: Request): Promise<Grant | null> {
  const header = request.headers.get('authorization') ?? ''
  if (!header.startsWith('Bearer ')) return null
  const value = header.slice(7).trim()
  const parsed = parseToken(value)
  if (!parsed || parsed.kind !== 'access') return null
  const row = await one<{
    grant_id: string
    account_id: string
    scope: string
    sealed_key: string
    name: string
    last_used_at: Date | null
  }>(
    ctx.db,
    `select t.grant_id, g.account_id, g.scope, g.sealed_key, c.name, g.last_used_at
     from access_tokens t join grants g on g.id = t.grant_id join oauth_clients c on c.id = g.client_id
     where t.token_hash = $1 and t.expires_at > $2`,
    [await sha256(utf8(value)), ctx.now()]
  )
  if (!row || row.grant_id !== parsed.grantId) return null
  let dataKey: Uint8Array<ArrayBuffer>
  try {
    dataKey = await open(
      parsed.grantKey,
      fromBase64Url(row.sealed_key),
      grantContext(parsed.grantId)
    )
  } catch {
    return null
  }
  const now = ctx.now()
  if (!row.last_used_at || now.getTime() - new Date(row.last_used_at).getTime() > 5 * 60 * 1000)
    await ctx.db.query(`update grants set last_used_at = $2 where id = $1`, [parsed.grantId, now])
  return {
    id: parsed.grantId,
    accountId: row.account_id,
    clientName: row.name,
    canChange: row.scope.split(' ').includes('write'),
    dataKey,
  }
}
