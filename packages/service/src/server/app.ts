import type { Db } from './db.ts'
import type { Config } from './env.ts'
import type { Mailer } from './mail.ts'
import { HttpError, errorResponse, json, oauthError, readForm, readJson } from './http.ts'
import {
  askForCode,
  checkCode,
  requireSession,
  sameOrigin,
  sessionOf,
  signOut,
  type Ctx,
} from './auth.ts'
import * as account from './account.ts'
import * as oauth from './oauth.ts'
import { handleMcp } from './mcp/server.ts'

/**
 * One web-standard handler for every path the service answers: the browser's
 * account API under /api, OAuth's endpoints, and /mcp. The same function runs
 * as a Vercel Function, under `make dev`, and in the tests.
 */

export interface Deps {
  db: Db
  config: Config
  mailer: Mailer
  now?: () => Date
  pause?: (ms: number) => Promise<void>
}

/** OAuth's machine endpoints are called by programs, some of them in browsers, with no cookies. */
const OPEN_CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type, Mcp-Protocol-Version',
}

function withHeaders(response: Response, headers: Record<string, string>): Response {
  const merged = new Headers(response.headers)
  for (const [key, value] of Object.entries(headers)) merged.set(key, value)
  return new Response(response.body, { status: response.status, headers: merged })
}

function withCookies(response: Response, cookies: string[]): Response {
  const headers = new Headers(response.headers)
  for (const value of cookies) headers.append('Set-Cookie', value)
  return new Response(response.body, { status: response.status, headers })
}

const object = (value: unknown): Record<string, unknown> =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}

/** Expired codes, sessions, tokens and counters, cleared now and then as requests pass. */
async function sweep(db: Db, now: Date) {
  const day = new Date(now.getTime() - 24 * 3600 * 1000)
  await db.query(`delete from sign_in_codes where expires_at < $1`, [now])
  await db.query(`delete from oauth_codes where expires_at < $1`, [now])
  await db.query(`delete from access_tokens where expires_at < $1`, [now])
  await db.query(`delete from sessions where expires_at < $1`, [now])
  await db.query(`delete from links where expires_at < $1`, [now])
  await db.query(`delete from rate_limits where window_start < $1`, [day])
}

export function createService(deps: Deps): (request: Request) => Promise<Response> {
  const ctx: Ctx = {
    db: deps.db,
    config: deps.config,
    mailer: deps.mailer,
    now: deps.now ?? (() => new Date()),
    pause: deps.pause ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms))),
  }

  async function route(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const path = url.pathname.replace(/\/+$/, '') || '/'
    const method = request.method

    // --- assistants ---------------------------------------------------------
    if (path === '/mcp') return handleMcp(ctx, request)
    if (path.startsWith('/.well-known/') || path.startsWith('/oauth/')) {
      if (method === 'OPTIONS') return new Response(null, { status: 204, headers: OPEN_CORS })
      const answer = await (async () => {
        if (
          path === '/.well-known/oauth-protected-resource' ||
          path === '/.well-known/oauth-protected-resource/mcp'
        )
          return json(oauth.protectedResource(ctx), 200, {
            'Cache-Control': 'public, max-age=3600',
          })
        if (
          path === '/.well-known/oauth-authorization-server' ||
          path === '/.well-known/openid-configuration'
        )
          return json(oauth.authorizationServer(ctx), 200, {
            'Cache-Control': 'public, max-age=3600',
          })
        if (method !== 'POST') return oauthError(405, 'invalid_request', 'Use POST.')
        if (path === '/oauth/register')
          return oauth.register(ctx, request, object(await readJson(request, 16 * 1024)))
        if (path === '/oauth/token') return oauth.token(ctx, request, await readForm(request))
        if (path === '/oauth/revoke') return oauth.revoke(ctx, request, await readForm(request))
        return oauthError(404, 'invalid_request', 'No such endpoint.')
      })()
      return withHeaders(answer, OPEN_CORS)
    }

    if (!path.startsWith('/api/')) throw new HttpError(404, 'not_found', 'Nothing here.')

    // --- the browser's account API ------------------------------------------
    if (path === '/api/health') {
      await ctx.db.query('select 1')
      return json({ ok: true })
    }
    if (method !== 'GET') sameOrigin(ctx, request)

    if (path === '/api/auth/code' && method === 'POST') {
      const { setCookies } = await askForCode(ctx, request, object(await readJson(request, 4096)))
      return withCookies(json({ sent: true }), setCookies)
    }
    if (path === '/api/auth/verify' && method === 'POST') {
      const signed = await checkCode(ctx, request, object(await readJson(request, 4096)))
      return withCookies(
        json({
          account: { id: signed.accountId, created: signed.created, keyCheck: signed.keyCheck },
        }),
        signed.setCookies
      )
    }
    if (path === '/api/auth/signout' && method === 'POST')
      return withCookies(json({ signedOut: true }), await signOut(ctx, request))

    if (path === '/api/oauth/request' && method === 'GET') {
      const params = Object.fromEntries(url.searchParams)
      const { request: checked, client } = await oauth.checkRequest(ctx, params)
      const session = await sessionOf(ctx, request)
      return json({ client, scope: checked.scope, signedIn: Boolean(session) })
    }
    if (path === '/api/oauth/deny' && method === 'POST')
      return json(await oauth.deny(ctx, object(await readJson(request))))

    const session = await requireSession(ctx, request)
    if (path === '/api/oauth/approve' && method === 'POST')
      return json(await oauth.approve(ctx, session, object(await readJson(request))))
    if (path === '/api/account' && method === 'GET')
      return json(await account.summary(ctx, session))
    if (path === '/api/account' && method === 'DELETE') {
      const result = await account.deleteAccount(
        ctx,
        session,
        object(await readJson(request, 4096))
      )
      return withCookies(json(result), await signOut(ctx, request))
    }
    if (path === '/api/account/key' && method === 'POST')
      return json(await account.adoptKey(ctx, session, object(await readJson(request, 4096))))
    if (path === '/api/account/reset-key' && method === 'POST')
      return json(await account.resetKey(ctx, session, object(await readJson(request, 4096))))
    if (path === '/api/plans' && method === 'GET')
      return json({ plans: await account.listPlans(ctx, session) })
    const plan = /^\/api\/plans\/([^/]+)(\/versions)?$/.exec(path)
    if (plan && !plan[2] && method === 'PUT')
      return json(
        await account.putPlan(ctx, session, plan[1]!, object(await readJson(request, 2_000_000)))
      )
    if (plan && !plan[2] && method === 'DELETE')
      return json(await account.deletePlan(ctx, session, plan[1]!))
    if (plan && plan[2] && method === 'GET')
      return json({ versions: await account.planVersions(ctx, session, plan[1]!) })
    if (path === '/api/link' && method === 'POST')
      return json(await account.offerKey(ctx, session, object(await readJson(request, 4096))))
    if (path === '/api/link' && method === 'DELETE')
      return json(await account.cancelOffer(ctx, session))
    if (path === '/api/link/fetch' && method === 'POST')
      return json(await account.fetchOffer(ctx, session))
    if (path === '/api/link/done' && method === 'POST')
      return json(await account.finishOffer(ctx, session, object(await readJson(request, 4096))))
    if (path === '/api/passkeys' && method === 'GET')
      return json({ passkeys: await account.listPasskeys(ctx, session) })
    if (path === '/api/passkeys' && method === 'POST')
      return json(await account.addPasskey(ctx, session, object(await readJson(request, 8192))))
    const passkey = /^\/api\/passkeys\/([a-z0-9_]+)$/.exec(path)
    if (passkey && method === 'DELETE')
      return json(await account.removePasskey(ctx, session, passkey[1]!))
    const sessionPath = /^\/api\/sessions\/([a-z0-9_]+)$/.exec(path)
    if (sessionPath && method === 'DELETE')
      return json(await account.endSession(ctx, session, sessionPath[1]!))
    const assistant = /^\/api\/assistants\/([A-Za-z0-9_-]+)$/.exec(path)
    if (assistant && method === 'DELETE')
      return json(await account.disconnect(ctx, session, assistant[1]!))

    throw new HttpError(404, 'not_found', 'Nothing here.')
  }

  return async (request) => {
    try {
      if (Math.random() < 0.02) await sweep(ctx.db, ctx.now()).catch(() => undefined)
      return await route(request)
    } catch (error) {
      if (error instanceof HttpError) {
        const extra = (error as HttpError & { body?: Record<string, unknown> }).body
        if (extra)
          return json(
            { error: error.code, message: error.message, ...extra },
            error.status,
            error.headers
          )
        return errorResponse(error)
      }
      console.error('outlive service error', error instanceof Error ? error.message : 'unknown')
      return json(
        {
          error: 'server_error',
          message: 'Something went wrong on our side. Try again in a minute.',
        },
        500
      )
    }
  }
}

/** For when the configuration is incomplete: every request says what is missing. */
export function misconfigured(problems: string[]): (request: Request) => Promise<Response> {
  return async () =>
    json({ error: 'not_configured', message: 'The account service is not set up.', problems }, 503)
}
