import { createHmac, randomInt, timingSafeEqual } from 'node:crypto'
import type { Db } from './db.ts'
import { bytes, one } from './db.ts'
import type { Config } from './env.ts'
import type { Mailer } from './mail.ts'
import { MailFailed } from './mail.ts'
import { DAY, HOUR, MINUTE, network, refuse, spend, tally, type Rule } from './limits.ts'
import { HttpError, clientAddress, cookie, deviceLabel } from './http.ts'
import { hmac, randomBytes, sha256, toBase64Url, utf8, randomCode } from '../protocol/crypto.ts'

/**
 * Signing in with a code mailed to an address, after Overhead's: the code is
 * stored as a keyed hash, belongs to the browser that asked for it, and is
 * spent by being used, by expiring or by five wrong guesses. What is new here
 * is that the address is never stored at all. An account is found by an HMAC
 * of it, so the service can recognise an address typed again and cannot list
 * the addresses it knows.
 */

export interface Ctx {
  db: Db
  config: Config
  mailer: Mailer
  now: () => Date
  /** Waits out the timing floor; the tests make it instant. */
  pause: (ms: number) => Promise<void>
}

export const CODE_DIGITS = 8
export const CODE_LIFE_SECONDS = 10 * MINUTE
export const CODE_TRIES = 5
/** Every answer to "send me a code" takes at least this long, sent or refused. */
export const CODE_FLOOR_MS = 1200

export const SESSION_COOKIE = '__Host-outlive_session'
export const ASKER_COOKIE = '__Host-outlive_signin'
export const DEVICE_COOKIE = '__Host-outlive_device'
export const SESSION_IDLE_SECONDS = 30 * DAY
export const SESSION_MAX_SECONDS = 180 * DAY
const DEVICE_SECONDS = 400 * DAY
const TOUCH_EVERY_MS = 5 * 60 * 1000
/** Deleting the account, or starting its key over, needs a sign-in this recent. */
export const FRESH_SECONDS = 15 * MINUTE

const RULES = {
  askerShort: { name: 'asker-30s', limit: 1, windowSeconds: 30 },
  askerHour: { name: 'asker-hour', limit: 5, windowSeconds: HOUR },
  askerDay: { name: 'asker-day', limit: 10, windowSeconds: DAY },
  networkCodes: { name: 'network-codes', limit: 20, windowSeconds: HOUR },
  addressHour: { name: 'address-hour', limit: 5, windowSeconds: HOUR },
  addressDay: { name: 'address-day', limit: 10, windowSeconds: DAY },
  networkGuesses: { name: 'network-guesses', limit: 50, windowSeconds: HOUR },
  wrongHour: { name: 'wrong-hour', limit: 10, windowSeconds: HOUR },
  wrongDay: { name: 'wrong-day', limit: 20, windowSeconds: DAY },
} satisfies Record<string, Rule>

const EMAIL = /^[^\s@]{1,64}@[^\s@]+\.[^\s@]{2,}$/

export function normaliseEmail(value: unknown): string {
  if (typeof value !== 'string') throw new HttpError(400, 'bad_email', 'Type an email address.')
  const email = value.trim().toLowerCase()
  if (email.length > 254 || !EMAIL.test(email))
    throw new HttpError(400, 'bad_email', 'That does not look like an email address.')
  return email
}

export async function emailIndex(config: Config, email: string): Promise<Uint8Array<ArrayBuffer>> {
  return hmac(config.emailIndexKey, utf8(`email:${email}`))
}

function codeMac(config: Config, index: Uint8Array, code: string): Buffer {
  return createHmac('sha256', config.CODE_SECRET)
    .update(`${toBase64Url(index)}:${code}`)
    .digest()
}

/** "1234 5678" or "1234-5678" as typed, as eight digits. */
export function cleanCode(value: unknown): string {
  const code = typeof value === 'string' ? value.replace(/[\s-]/g, '') : ''
  if (!new RegExp(`^\\d{${CODE_DIGITS}}$`).test(code))
    throw new HttpError(400, 'bad_code', `A code is ${CODE_DIGITS} digits.`)
  return code
}

function cookieHeader(name: string, value: string, maxAge: number, sameSite = 'Lax'): string {
  return `${name}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=${sameSite}`
}

export const clearCookie = (name: string) => cookieHeader(name, '', 0)

/**
 * The device cookie: proof that this browser signed in to this address
 * before, stored nowhere but the browser. It gives a known browser its own
 * allowance, so a stranger exhausting an address's limits cannot lock its
 * owner out.
 */
function deviceValue(config: Config, index: Uint8Array, issued: number): string {
  const mac = createHmac('sha256', config.CODE_SECRET)
    .update(`device:${toBase64Url(index)}:${issued}`)
    .digest()
  return `${issued}.${toBase64Url(mac)}`
}

function knownDevice(ctx: Ctx, request: Request, index: Uint8Array): string | null {
  const value = cookie(request, DEVICE_COOKIE)
  if (!value) return null
  const issued = Number(value.split('.')[0])
  if (!Number.isFinite(issued) || ctx.now().getTime() / 1000 - issued > DEVICE_SECONDS) return null
  const expected = deviceValue(ctx.config, index, issued)
  const a = Buffer.from(value)
  const b = Buffer.from(expected)
  return a.length === b.length && timingSafeEqual(a, b) ? value : null
}

/** Only this site's own pages may sign in, sign out or change anything. */
export function sameOrigin(ctx: Ctx, request: Request): void {
  const origin = request.headers.get('origin')
  const site = request.headers.get('sec-fetch-site')
  if (origin !== ctx.config.PUBLIC_ORIGIN || site === 'cross-site')
    throw new HttpError(403, 'cross_site', 'Only outlive.diy itself can do that.')
}

async function floor<T>(ctx: Ctx, started: number, work: Promise<T>): Promise<T> {
  try {
    return await work
  } finally {
    const spent = Date.now() - started
    if (spent < CODE_FLOOR_MS) await ctx.pause(CODE_FLOOR_MS - spent)
  }
}

/**
 * Send a code. Every address gets one, new or known, so the answer, its timing
 * and whether a mail goes out are the same for an address with an account and
 * one without: the form says nothing about who uses this.
 */
export async function askForCode(
  ctx: Ctx,
  request: Request,
  body: { email?: unknown }
): Promise<{ setCookies: string[] }> {
  const started = Date.now()
  return floor(
    ctx,
    started,
    (async () => {
      const email = normaliseEmail(body.email)
      const index = await emailIndex(ctx.config, email)
      const now = ctx.now()
      const device = knownDevice(ctx, request, index)
      const net = network(clientAddress(request))
      const asker = `${toBase64Url(index)}:${device ?? net}`

      const checks = [
        { rule: RULES.askerShort, who: asker },
        { rule: RULES.askerHour, who: asker },
        { rule: RULES.askerDay, who: asker },
      ]
      if (!device)
        checks.push(
          { rule: RULES.networkCodes, who: net },
          { rule: RULES.addressHour, who: toBase64Url(index) },
          { rule: RULES.addressDay, who: toBase64Url(index) },
          {
            rule: { name: 'all-mail', limit: ctx.config.MAIL_PER_HOUR, windowSeconds: HOUR },
            who: 'all',
          }
        )
      await spend(ctx.db, ctx.config.emailIndexKey, now, checks)

      const askerToken = toBase64Url(randomBytes(32))
      const askerHash = await sha256(utf8(askerToken))
      const code = String(randomInt(0, 10 ** CODE_DIGITS)).padStart(CODE_DIGITS, '0')
      const expires = new Date(now.getTime() + CODE_LIFE_SECONDS * 1000)
      // Replace only this browser's earlier code; somebody else's stays good.
      const previous = cookie(request, ASKER_COOKIE)
      if (previous)
        await ctx.db.query(`delete from sign_in_codes where email_index = $1 and asker_hash = $2`, [
          index,
          await sha256(utf8(previous)),
        ])
      await ctx.db.query(
        `insert into sign_in_codes (email_index, asker_hash, code_hash, attempts, sent_at, expires_at)
         values ($1, $2, $3, 0, $4, $5)`,
        [index, askerHash, codeMac(ctx.config, index, code), now, expires]
      )
      const known = await one(ctx.db, `select 1 from accounts where email_index = $1`, [index])
      try {
        await ctx.mailer.sendCode({ to: email, code, isNew: !known })
      } catch (error) {
        await ctx.db.query(`delete from sign_in_codes where email_index = $1 and asker_hash = $2`, [
          index,
          askerHash,
        ])
        if (error instanceof MailFailed)
          throw new HttpError(
            502,
            'mail_failed',
            'The code could not be sent. Try again in a minute.'
          )
        throw error
      }
      return {
        setCookies: [cookieHeader(ASKER_COOKIE, askerToken, CODE_LIFE_SECONDS, 'Strict')],
      }
    })()
  )
}

export interface SignedIn {
  accountId: string
  created: boolean
  keyCheck: string | null
  setCookies: string[]
}

export async function checkCode(
  ctx: Ctx,
  request: Request,
  body: { email?: unknown; code?: unknown }
): Promise<SignedIn> {
  const email = normaliseEmail(body.email)
  const code = cleanCode(body.code)
  const index = await emailIndex(ctx.config, email)
  const now = ctx.now()
  const device = knownDevice(ctx, request, index)
  const net = network(clientAddress(request))
  const askerToken = cookie(request, ASKER_COOKIE)
  if (!askerToken)
    throw new HttpError(
      410,
      'no_code',
      'Ask for a code in this browser first. A code only works where it was asked for.'
    )
  if (!device) {
    await spend(ctx.db, ctx.config.emailIndexKey, now, [{ rule: RULES.networkGuesses, who: net }])
    // Wrong guesses at this address, however many codes they were spread over.
    await refuse(ctx.db, ctx.config.emailIndexKey, now, [
      { rule: RULES.wrongHour, who: toBase64Url(index) },
      { rule: RULES.wrongDay, who: toBase64Url(index) },
    ])
  }

  const askerHash = await sha256(utf8(askerToken))
  const outcome = await ctx.db.transaction(async (db) => {
    const row = await one<{ code_hash: Uint8Array; attempts: number; expires_at: Date }>(
      db,
      `select code_hash, attempts, expires_at from sign_in_codes
       where email_index = $1 and asker_hash = $2 for update`,
      [index, askerHash]
    )
    if (!row) return { kind: 'none' as const }
    if (new Date(row.expires_at) <= now) {
      await db.query(`delete from sign_in_codes where email_index = $1 and asker_hash = $2`, [
        index,
        askerHash,
      ])
      return { kind: 'none' as const }
    }
    const expected = bytes(row.code_hash)
    const given = codeMac(ctx.config, index, code)
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      const attempts = row.attempts + 1
      if (attempts >= CODE_TRIES) {
        await db.query(`delete from sign_in_codes where email_index = $1 and asker_hash = $2`, [
          index,
          askerHash,
        ])
        return { kind: 'used_up' as const }
      }
      await db.query(
        `update sign_in_codes set attempts = $3 where email_index = $1 and asker_hash = $2`,
        [index, askerHash, attempts]
      )
      return { kind: 'wrong' as const, left: CODE_TRIES - attempts }
    }
    await db.query(`delete from sign_in_codes where email_index = $1 and asker_hash = $2`, [
      index,
      askerHash,
    ])
    return { kind: 'right' as const }
  })

  if (outcome.kind === 'none')
    throw new HttpError(
      410,
      'no_code',
      'That code has expired or was never sent here. Ask for a new one.'
    )
  if (outcome.kind === 'used_up')
    throw new HttpError(410, 'used_up', 'Too many wrong guesses for that code. Ask for a new one.')
  if (outcome.kind === 'wrong') {
    // A wrong guess at a code that exists counts against the address too, so
    // nobody spreads guesses across fresh codes.
    if (!device)
      await tally(ctx.db, ctx.config.emailIndexKey, now, [
        { rule: RULES.wrongHour, who: toBase64Url(index) },
        { rule: RULES.wrongDay, who: toBase64Url(index) },
      ])
    throw new HttpError(
      400,
      'wrong_code',
      `That is not the code. ${outcome.left} ${outcome.left === 1 ? 'try' : 'tries'} left.`,
      {
        'X-Tries-Left': String(outcome.left),
      }
    )
  }

  let account = await one<{ id: string; key_check: string | null }>(
    ctx.db,
    `select id, key_check from accounts where email_index = $1`,
    [index]
  )
  let created = false
  if (!account) {
    account = await one<{ id: string; key_check: string | null }>(
      ctx.db,
      `insert into accounts (id, email_index, created_at) values ($1, $2, $3)
       on conflict (email_index) do nothing returning id, key_check`,
      [`acc_${randomCode(20).toLowerCase()}`, index, now]
    )
    created = Boolean(account)
    // Two browsers finishing at once for a new address: the other one won.
    account ??= await one(ctx.db, `select id, key_check from accounts where email_index = $1`, [
      index,
    ])
  }
  if (!account) throw new Error('The account could not be made.')

  const token = await startSession(ctx, account.id, request.headers.get('user-agent'))
  const issued = Math.floor(now.getTime() / 1000)
  return {
    accountId: account.id,
    created,
    keyCheck: account.key_check,
    setCookies: [
      cookieHeader(SESSION_COOKIE, token, SESSION_MAX_SECONDS),
      cookieHeader(DEVICE_COOKIE, deviceValue(ctx.config, index, issued), DEVICE_SECONDS),
      clearCookie(ASKER_COOKIE),
    ],
  }
}

async function startSession(
  ctx: Ctx,
  accountId: string,
  userAgent: string | null
): Promise<string> {
  const token = `ols_${toBase64Url(randomBytes(32))}`
  const now = ctx.now()
  await ctx.db.query(
    `insert into sessions (id, token_hash, account_id, label, created_at, last_used_at, expires_at)
     values ($1, $2, $3, $4, $5, $5, $6)`,
    [
      `ses_${randomCode(16).toLowerCase()}`,
      await sha256(utf8(token)),
      accountId,
      deviceLabel(userAgent),
      now,
      new Date(now.getTime() + SESSION_MAX_SECONDS * 1000),
    ]
  )
  return token
}

export interface Session {
  id: string
  accountId: string
  createdAt: Date
}

/** The session this request carries, or null. Touches it at most every five minutes. */
export async function sessionOf(ctx: Ctx, request: Request): Promise<Session | null> {
  const token = cookie(request, SESSION_COOKIE)
  if (!token || !token.startsWith('ols_')) return null
  const row = await one<{
    id: string
    account_id: string
    created_at: Date
    last_used_at: Date
    expires_at: Date
  }>(
    ctx.db,
    `select id, account_id, created_at, last_used_at, expires_at from sessions where token_hash = $1`,
    [await sha256(utf8(token))]
  )
  if (!row) return null
  const now = ctx.now().getTime()
  const lastUsed = new Date(row.last_used_at).getTime()
  if (new Date(row.expires_at).getTime() <= now || now - lastUsed > SESSION_IDLE_SECONDS * 1000) {
    await ctx.db.query(`delete from sessions where id = $1`, [row.id])
    return null
  }
  if (now - lastUsed > TOUCH_EVERY_MS)
    await ctx.db.query(`update sessions set last_used_at = $2 where id = $1`, [
      row.id,
      new Date(now),
    ])
  return { id: row.id, accountId: row.account_id, createdAt: new Date(row.created_at) }
}

export async function requireSession(ctx: Ctx, request: Request): Promise<Session> {
  const session = await sessionOf(ctx, request)
  if (!session) throw new HttpError(401, 'signed_out', 'Sign in first.')
  return session
}

export function requireFresh(ctx: Ctx, session: Session): void {
  if (ctx.now().getTime() - session.createdAt.getTime() > FRESH_SECONDS * 1000)
    throw new HttpError(
      403,
      'not_fresh',
      'Sign in again first: this needs a code from the last fifteen minutes.'
    )
}

export async function signOut(ctx: Ctx, request: Request): Promise<string[]> {
  const token = cookie(request, SESSION_COOKIE)
  if (token)
    await ctx.db.query(`delete from sessions where token_hash = $1`, [await sha256(utf8(token))])
  // No Clear-Site-Data: the plans in this browser's storage are the reader's,
  // and signing out of the account must never take them.
  return [clearCookie(SESSION_COOKIE)]
}
