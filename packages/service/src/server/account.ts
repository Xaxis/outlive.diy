import type { Ctx, Session } from './auth.ts'
import { emailIndex, normaliseEmail, requireFresh } from './auth.ts'
import { bytes, one, type Db } from './db.ts'
import { HttpError } from './http.ts'
import { HOUR, spend } from './limits.ts'
import { equalBytes, randomCode } from '../protocol/crypto.ts'
import { MAX_PASSKEYS, PASSKEY_PROVIDER_NAMES } from '../protocol/passkey.ts'

/**
 * Everything a signed-in browser can do to its own account. None of it sees a
 * plan: a browser seals a plan before it sends it and opens it after it
 * fetches it, and what passes through here is the sealed text, a version
 * number and who wrote it.
 */

export const KEEP_VERSIONS = 20
export const MAX_PLANS = 50
/** A sealed plan is base64 of a JSON file; a megabyte is far past any real plan. */
const MAX_SEALED = 1_400_000
/**
 * What one account may hold in all, current copies and the versions kept for
 * undo together. A real plan seals to tens of kilobytes, so this is room for
 * fifty large plans and their history, and it stops one mailbox from filling
 * the database.
 */
export const MAX_ACCOUNT_BYTES = 25_000_000
const WRITES_PER_HOUR = 600
const LINK_LIFE_SECONDS = 10 * 60
const LINK_TRIES = 5

const PLAN_ID = /^[A-Za-z0-9_-]{1,80}$/
const SEALED = /^[A-Za-z0-9_-]+$/
const KEY_CHECK = /^[A-Za-z0-9_-]{43}$/

function planId(value: unknown): string {
  if (typeof value !== 'string' || !PLAN_ID.test(value))
    throw new HttpError(400, 'bad_plan_id', 'That is not a plan id.')
  return value
}

function sealedText(value: unknown): string {
  if (typeof value !== 'string' || !SEALED.test(value) || value.length > MAX_SEALED)
    throw new HttpError(400, 'bad_sealed', 'A plan arrives sealed, as base64url, under a megabyte.')
  return value
}

function keyCheck(value: unknown): string {
  if (typeof value !== 'string' || !KEY_CHECK.test(value))
    throw new HttpError(400, 'bad_key_check', 'That is not a key check.')
  return value
}

export async function summary(ctx: Ctx, session: Session) {
  const { db } = ctx
  const account = await one<{ id: string; key_check: string | null; created_at: Date }>(
    db,
    `select id, key_check, created_at from accounts where id = $1`,
    [session.accountId]
  )
  if (!account) throw new HttpError(401, 'signed_out', 'Sign in first.')
  const [sessions, grants, activity, link, passkeys] = await Promise.all([
    db.query<{ id: string; label: string; created_at: Date; last_used_at: Date }>(
      `select id, label, created_at, last_used_at from sessions where account_id = $1 order by last_used_at desc`,
      [account.id]
    ),
    db.query<{
      id: string
      name: string
      scope: string
      created_at: Date
      last_used_at: Date | null
    }>(
      `select g.id, c.name, g.scope, g.created_at, g.last_used_at
       from grants g join oauth_clients c on c.id = g.client_id
       where g.account_id = $1 order by g.created_at desc`,
      [account.id]
    ),
    db.query<{ grant_id: string | null; tool: string; changed: boolean; at: Date }>(
      `select grant_id, tool, changed, at from activity where account_id = $1 order by at desc limit 50`,
      [account.id]
    ),
    one<{ expires_at: Date }>(db, `select expires_at from links where account_id = $1`, [
      account.id,
    ]),
    db.query<{ id: string; provider: string | null; created_at: Date }>(
      `select id, provider, created_at from passkeys where account_id = $1 order by created_at`,
      [account.id]
    ),
  ])
  return {
    id: account.id,
    createdAt: account.created_at,
    keyCheck: account.key_check,
    fresh: ctx.now().getTime() - session.createdAt.getTime() < 15 * 60 * 1000,
    sessions: sessions.map((row) => ({
      id: row.id,
      label: row.label,
      createdAt: row.created_at,
      lastUsedAt: row.last_used_at,
      current: row.id === session.id,
    })),
    assistants: grants.map((row) => ({
      id: row.id,
      name: row.name,
      canChange: row.scope.split(' ').includes('write'),
      connectedAt: row.created_at,
      lastUsedAt: row.last_used_at,
    })),
    activity: activity.map((row) => ({
      assistant: row.grant_id,
      tool: row.tool,
      changed: row.changed,
      at: row.at,
    })),
    linkWaitingUntil: link && new Date(link.expires_at) > ctx.now() ? link.expires_at : null,
    passkeys: passkeys.map((row) => ({
      id: row.id,
      provider: row.provider,
      createdAt: row.created_at,
    })),
  }
}

/**
 * The first browser to hold a data key for this account says so, by its
 * check. A second key is refused: two keys would make two accounts' worth of
 * plans that cannot read each other.
 */
export async function adoptKey(ctx: Ctx, session: Session, body: { keyCheck?: unknown }) {
  const check = keyCheck(body.keyCheck)
  const rows = await ctx.db.query<{ key_check: string }>(
    `update accounts set key_check = $2 where id = $1 and key_check is null returning key_check`,
    [session.accountId, check]
  )
  if (rows.length) return { keyCheck: check }
  const current = await one<{ key_check: string | null }>(
    ctx.db,
    `select key_check from accounts where id = $1`,
    [session.accountId]
  )
  if (current?.key_check === check) return { keyCheck: check }
  throw new HttpError(
    409,
    'other_key',
    'This account already has a key, and it is not the one in this browser.'
  )
}

export async function listPlans(ctx: Ctx, session: Session) {
  const rows = await ctx.db.query<{
    id: string
    version: number
    sealed: string
    updated_at: Date
    updated_by: string
  }>(
    `select id, version, sealed, updated_at, updated_by from plans where account_id = $1 order by updated_at desc`,
    [session.accountId]
  )
  return rows.map((row) => ({
    id: row.id,
    version: row.version,
    sealed: row.sealed,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }))
}

export interface StoredPlan {
  id: string
  version: number
  sealed: string
  updatedAt: Date
  updatedBy: string
}

/**
 * Write a plan as `baseVersion + 1`, only if `baseVersion` is still the
 * newest; zero means a plan the account does not hold yet. A conflict answers
 * with what is there now, so the writer can open it and decide.
 */
export async function writePlan(
  db: Db,
  accountId: string,
  id: string,
  baseVersion: number,
  sealed: string,
  updatedBy: string,
  now: Date
): Promise<{ ok: true; version: number } | { ok: false; current: StoredPlan | null }> {
  return db.transaction(async (tx) => {
    const current = await one<{
      version: number
      sealed: string
      updated_at: Date
      updated_by: string
    }>(
      tx,
      `select version, sealed, updated_at, updated_by from plans where account_id = $1 and id = $2 for update`,
      [accountId, id]
    )
    if ((current?.version ?? 0) !== baseVersion)
      return {
        ok: false as const,
        current: current
          ? {
              id,
              version: current.version,
              sealed: current.sealed,
              updatedAt: current.updated_at,
              updatedBy: current.updated_by,
            }
          : null,
      }
    if (!current) {
      const held = await one<{ count: number }>(
        tx,
        `select count(*)::int as count from plans where account_id = $1`,
        [accountId]
      )
      if ((held?.count ?? 0) >= MAX_PLANS)
        throw new HttpError(409, 'too_many_plans', `An account holds up to ${MAX_PLANS} plans.`)
    }
    const used = await one<{ bytes: number }>(
      tx,
      `select (coalesce((select sum(octet_length(sealed)) from plans where account_id = $1), 0)
             + coalesce((select sum(octet_length(sealed)) from plan_versions where account_id = $1), 0))::bigint as bytes`,
      [accountId]
    )
    if (Number(used?.bytes ?? 0) + 2 * sealed.length > MAX_ACCOUNT_BYTES)
      throw new HttpError(
        413,
        'account_full',
        'The account is full. Remove a plan from it, or keep fewer versions of very large ones.'
      )
    const version = baseVersion + 1
    await tx.query(
      `insert into plans (account_id, id, version, sealed, updated_at, updated_by)
       values ($1, $2, $3, $4, $5, $6)
       on conflict (account_id, id) do update
       set version = excluded.version, sealed = excluded.sealed,
           updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
      [accountId, id, version, sealed, now, updatedBy]
    )
    await tx.query(
      `insert into plan_versions (account_id, plan_id, version, sealed, updated_at, updated_by)
       values ($1, $2, $3, $4, $5, $6)`,
      [accountId, id, version, sealed, now, updatedBy]
    )
    await tx.query(
      `delete from plan_versions where account_id = $1 and plan_id = $2 and version <= $3`,
      [accountId, id, version - KEEP_VERSIONS]
    )
    return { ok: true as const, version }
  })
}

export async function putPlan(
  ctx: Ctx,
  session: Session,
  idValue: string,
  body: { baseVersion?: unknown; sealed?: unknown }
) {
  const id = planId(idValue)
  await spend(ctx.db, ctx.config.emailIndexKey, ctx.now(), [
    {
      rule: { name: 'plan-writes', limit: WRITES_PER_HOUR, windowSeconds: HOUR },
      who: session.accountId,
    },
  ])
  const base = body.baseVersion
  if (typeof base !== 'number' || !Number.isInteger(base) || base < 0)
    throw new HttpError(400, 'bad_version', 'baseVersion is the version this was made from, or 0.')
  const result = await writePlan(
    ctx.db,
    session.accountId,
    id,
    base,
    sealedText(body.sealed),
    'browser',
    ctx.now()
  )
  if (!result.ok)
    throw Object.assign(
      new HttpError(409, 'conflict', 'The account has a newer version of this plan.'),
      {
        body: { current: result.current },
      }
    )
  return { id, version: result.version }
}

export async function deletePlan(ctx: Ctx, session: Session, idValue: string) {
  const id = planId(idValue)
  await ctx.db.query(`delete from plans where account_id = $1 and id = $2`, [session.accountId, id])
  return { deleted: id }
}

export async function planVersions(ctx: Ctx, session: Session, idValue: string) {
  const id = planId(idValue)
  const rows = await ctx.db.query<{
    version: number
    sealed: string
    updated_at: Date
    updated_by: string
  }>(
    `select version, sealed, updated_at, updated_by from plan_versions
     where account_id = $1 and plan_id = $2 order by version desc`,
    [session.accountId, id]
  )
  return rows.map((row) => ({
    version: row.version,
    sealed: row.sealed,
    updatedAt: row.updated_at,
    updatedBy: row.updated_by,
  }))
}

/**
 * A browser with the key offers it to another: it seals the key under a code
 * stretched from what the reader will type, and this keeps the sealed key for
 * ten minutes. The service never has the code.
 */
export async function offerKey(ctx: Ctx, session: Session, body: { sealedKey?: unknown }) {
  const sealed = sealedText(body.sealedKey)
  if (sealed.length > 200) throw new HttpError(400, 'bad_sealed', 'That is not a sealed key.')
  const expires = new Date(ctx.now().getTime() + LINK_LIFE_SECONDS * 1000)
  await ctx.db.query(
    `insert into links (account_id, sealed_key, attempts, expires_at) values ($1, $2, 0, $3)
     on conflict (account_id) do update set sealed_key = excluded.sealed_key, attempts = 0, expires_at = excluded.expires_at`,
    [session.accountId, sealed, expires]
  )
  return { expiresAt: expires }
}

/** The new browser fetches the sealed key; it opens it, if it was told the right code. */
export async function fetchOffer(ctx: Ctx, session: Session) {
  const rows = await ctx.db.query<{ sealed_key: string; attempts: number; expires_at: Date }>(
    `update links set attempts = attempts + 1 where account_id = $1 returning sealed_key, attempts, expires_at`,
    [session.accountId]
  )
  const link = rows[0]
  if (!link || new Date(link.expires_at) <= ctx.now() || link.attempts > LINK_TRIES) {
    await ctx.db.query(`delete from links where account_id = $1`, [session.accountId])
    throw new HttpError(
      410,
      'no_link',
      'There is no key waiting. Show a new code on the browser that has it.'
    )
  }
  return { sealedKey: link.sealed_key, triesLeft: LINK_TRIES - link.attempts }
}

/** The new browser proves it opened the key, and the offer is gone. */
export async function finishOffer(ctx: Ctx, session: Session, body: { keyCheck?: unknown }) {
  const check = keyCheck(body.keyCheck)
  const account = await one<{ key_check: string | null }>(
    ctx.db,
    `select key_check from accounts where id = $1`,
    [session.accountId]
  )
  if (account?.key_check !== check)
    throw new HttpError(409, 'other_key', 'That is not this account’s key.')
  await ctx.db.query(`delete from links where account_id = $1`, [session.accountId])
  return { linked: true }
}

export async function cancelOffer(ctx: Ctx, session: Session) {
  await ctx.db.query(`delete from links where account_id = $1`, [session.accountId])
  return { cancelled: true }
}

const CREDENTIAL_ID = /^[A-Za-z0-9_-]{16,1366}$/
const SALT = /^[A-Za-z0-9_-]{43}$/

/**
 * The passkeys that can open this account's key, with what a browser needs
 * to ask one for its secret. Useless without the authenticator, which is the
 * point: a browser that has only signed in fetches these, the reader unlocks
 * a passkey, and the browser opens the key itself.
 */
export async function listPasskeys(ctx: Ctx, session: Session) {
  const rows = await ctx.db.query<{
    id: string
    credential_id: string
    salt: string
    sealed_key: string
    provider: string | null
    created_at: Date
  }>(
    `select id, credential_id, salt, sealed_key, provider, created_at from passkeys
     where account_id = $1 order by created_at`,
    [session.accountId]
  )
  return rows.map((row) => ({
    id: row.id,
    credentialId: row.credential_id,
    salt: row.salt,
    sealedKey: row.sealed_key,
    provider: row.provider,
    createdAt: row.created_at,
  }))
}

/**
 * Keep a passkey's sealed copy of the key. The browser says which key it
 * sealed, by its check, so one that holds a key the account has since
 * replaced cannot leave a passkey that opens nothing.
 */
export async function addPasskey(
  ctx: Ctx,
  session: Session,
  body: {
    credentialId?: unknown
    salt?: unknown
    sealedKey?: unknown
    provider?: unknown
    keyCheck?: unknown
  }
) {
  const { credentialId, salt, provider } = body
  if (typeof credentialId !== 'string' || !CREDENTIAL_ID.test(credentialId))
    throw new HttpError(400, 'bad_credential', 'That is not a passkey id.')
  if (typeof salt !== 'string' || !SALT.test(salt))
    throw new HttpError(400, 'bad_salt', 'A salt is 32 bytes, base64url.')
  const sealed = sealedText(body.sealedKey)
  if (sealed.length > 200) throw new HttpError(400, 'bad_sealed', 'That is not a sealed key.')
  const named =
    typeof provider === 'string' && PASSKEY_PROVIDER_NAMES.has(provider) ? provider : null
  const check = keyCheck(body.keyCheck)
  return ctx.db.transaction(async (tx) => {
    const account = await one<{ key_check: string | null }>(
      tx,
      `select key_check from accounts where id = $1 for update`,
      [session.accountId]
    )
    if (account?.key_check !== check)
      throw new HttpError(409, 'other_key', 'That is not this account’s key.')
    const held = await one<{ count: number }>(
      tx,
      `select count(*)::int as count from passkeys where account_id = $1`,
      [session.accountId]
    )
    if ((held?.count ?? 0) >= MAX_PASSKEYS)
      throw new HttpError(
        409,
        'too_many_passkeys',
        `An account holds up to ${MAX_PASSKEYS} passkeys.`
      )
    const id = `pk_${randomCode(16).toLowerCase()}`
    const rows = await tx.query<{ id: string }>(
      `insert into passkeys (id, account_id, credential_id, salt, sealed_key, provider, created_at)
       values ($1, $2, $3, $4, $5, $6, $7)
       on conflict (account_id, credential_id) do nothing returning id`,
      [id, session.accountId, credentialId, salt, sealed, named, ctx.now()]
    )
    if (!rows.length)
      throw new HttpError(409, 'passkey_exists', 'That passkey already opens this account.')
    return { id, provider: named }
  })
}

export async function removePasskey(ctx: Ctx, session: Session, id: string) {
  const rows = await ctx.db.query<{ credential_id: string }>(
    `delete from passkeys where account_id = $1 and id = $2 returning credential_id`,
    [session.accountId, id]
  )
  return { removed: id, credentialId: rows[0]?.credential_id ?? null }
}

export async function endSession(ctx: Ctx, session: Session, id: string) {
  await ctx.db.query(`delete from sessions where account_id = $1 and id = $2`, [
    session.accountId,
    id,
  ])
  return { ended: id }
}

export async function disconnect(ctx: Ctx, session: Session, id: string) {
  await ctx.db.query(`delete from grants where account_id = $1 and id = $2`, [
    session.accountId,
    id,
  ])
  return { disconnected: id }
}

async function confirmAddress(ctx: Ctx, session: Session, value: unknown) {
  requireFresh(ctx, session)
  const index = await emailIndex(ctx.config, normaliseEmail(value))
  const account = await one<{ email_index: Uint8Array }>(
    ctx.db,
    `select email_index from accounts where id = $1`,
    [session.accountId]
  )
  if (!account || !equalBytes(bytes(account.email_index), index))
    throw new HttpError(400, 'wrong_address', 'Type the address this account signs in with.')
}

/**
 * Start the key over, for an account whose every browser has lost it. The
 * plans sealed under the old key and the assistants holding it are deleted,
 * because nothing can open them any more; the account itself stays.
 */
export async function resetKey(
  ctx: Ctx,
  session: Session,
  body: { confirm?: unknown; keyCheck?: unknown }
) {
  await confirmAddress(ctx, session, body.confirm)
  const check = keyCheck(body.keyCheck)
  await ctx.db.transaction(async (tx) => {
    await tx.query(`delete from plans where account_id = $1`, [session.accountId])
    await tx.query(`delete from grants where account_id = $1`, [session.accountId])
    await tx.query(`delete from links where account_id = $1`, [session.accountId])
    await tx.query(`delete from passkeys where account_id = $1`, [session.accountId])
    await tx.query(`update accounts set key_check = $2 where id = $1`, [session.accountId, check])
  })
  return { keyCheck: check }
}

/** Delete the account and everything in it. Nothing of it is kept. */
export async function deleteAccount(ctx: Ctx, session: Session, body: { confirm?: unknown }) {
  await confirmAddress(ctx, session, body.confirm)
  await ctx.db.query(`delete from accounts where id = $1`, [session.accountId])
  return { deleted: true }
}
