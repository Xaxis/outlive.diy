import type { Db } from './db.ts'
import { hmac, utf8 } from '../protocol/crypto.ts'
import { HttpError } from './http.ts'

/**
 * Fixed-window counters, one upsert per rule. The key is an HMAC of whatever
 * is being counted (an address, a network, a grant), so the table that
 * protects the sign-in form does not also become a list of who used it.
 */

export interface Rule {
  name: string
  limit: number
  windowSeconds: number
}

export const MINUTE = 60
export const HOUR = 60 * MINUTE
export const DAY = 24 * HOUR

async function bucket(indexKey: Uint8Array<ArrayBuffer>, rule: Rule, who: string) {
  return hmac(indexKey, utf8(`limit:${rule.name}:${who}`))
}

function windowStart(now: Date, rule: Rule): Date {
  const span = rule.windowSeconds * 1000
  return new Date(Math.floor(now.getTime() / span) * span)
}

/**
 * Count one against each rule, in order, and refuse with 429 at the first
 * that is over. Counting before refusing means a client that keeps hammering
 * stays refused, rather than getting through each time a window turns.
 * Stopping there means a refused request never reaches the rules after it, so
 * list the caller's own rules first and shared ones last: otherwise one caller
 * hammering could fill a counter every other caller shares.
 */
export async function spend(
  db: Db,
  indexKey: Uint8Array<ArrayBuffer>,
  now: Date,
  checks: { rule: Rule; who: string }[]
): Promise<void> {
  for (const { rule, who } of checks) {
    const start = windowStart(now, rule)
    const rows = await db.query<{ count: number }>(
      `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
       on conflict (key, window_start) do update set count = rate_limits.count + 1
       returning count`,
      [await bucket(indexKey, rule, who), start]
    )
    if ((rows[0]?.count ?? 0) > rule.limit) slowDown(now, rule)
  }
}

function slowDown(now: Date, rule: Rule): never {
  const wait = Math.ceil(
    (windowStart(now, rule).getTime() + rule.windowSeconds * 1000 - now.getTime()) / 1000
  )
  throw new HttpError(
    429,
    'slow_down',
    `Too many tries. Try again in ${wait < 120 ? `${wait} seconds` : `${Math.ceil(wait / 60)} minutes`}.`,
    { 'Retry-After': String(wait) }
  )
}

/** Refuse if any rule is already at its limit, without counting this one. */
export async function refuse(
  db: Db,
  indexKey: Uint8Array<ArrayBuffer>,
  now: Date,
  checks: { rule: Rule; who: string }[]
): Promise<void> {
  for (const { rule, who } of checks)
    if ((await count(db, indexKey, now, rule, who)) >= rule.limit) slowDown(now, rule)
}

/** Count one against each rule without refusing. */
export async function tally(
  db: Db,
  indexKey: Uint8Array<ArrayBuffer>,
  now: Date,
  checks: { rule: Rule; who: string }[]
): Promise<void> {
  for (const { rule, who } of checks)
    await db.query(
      `insert into rate_limits (key, window_start, count) values ($1, $2, 1)
       on conflict (key, window_start) do update set count = rate_limits.count + 1`,
      [await bucket(indexKey, rule, who), windowStart(now, rule)]
    )
}

/** Count without refusing, for failures that should only matter in bulk. */
export async function count(
  db: Db,
  indexKey: Uint8Array<ArrayBuffer>,
  now: Date,
  rule: Rule,
  who: string
): Promise<number> {
  const rows = await db.query<{ count: number }>(
    `select count from rate_limits where key = $1 and window_start = $2`,
    [await bucket(indexKey, rule, who), windowStart(now, rule)]
  )
  return rows[0]?.count ?? 0
}

/** An IPv4 /24 or an IPv6 /48: one household or one office, not one device. */
export function network(address: string): string {
  if (address.includes(':')) {
    // Expand "::" so 2001:db8::1 and 2001:db8:0:1::5 land in the same /48.
    const [head = '', tail] = address.split('::')
    const left = head ? head.split(':') : []
    const right = tail ? tail.split(':') : []
    const groups =
      tail === undefined
        ? left
        : [...left, ...Array(8 - left.length - right.length).fill('0'), ...right]
    const prefix = groups.slice(0, 3).map((group) => (parseInt(group, 16) || 0).toString(16))
    return `${prefix.join(':')}::/48`
  }
  const parts = address.split('.')
  return parts.length === 4 ? `${parts.slice(0, 3).join('.')}.0/24` : address
}
