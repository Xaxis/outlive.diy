import {
  SCHEMA_VERSION,
  inspectDeep,
  pendingChanges,
  planSchema,
  referentialProblems,
  today,
  type Plan,
} from '@outlive/core'
import type { Db } from '../db.ts'
import { writePlan } from '../account.ts'
import { openPlan, sealPlan } from '../../protocol/crypto.ts'
import type { Grant } from '../oauth.ts'

/**
 * The plans an assistant's grant can open, opened in memory for the length of
 * one call. Nothing here writes a plan anywhere but back into its sealed row.
 */

export class Refused extends Error {}

export interface Held {
  id: string
  version: number
  updatedAt: Date
  updatedBy: string
  plan: Plan
}

export async function openAll(db: Db, grant: Grant): Promise<Held[]> {
  const rows = await db.query<{
    id: string
    version: number
    sealed: string
    updated_at: Date
    updated_by: string
  }>(
    `select id, version, sealed, updated_at, updated_by from plans where account_id = $1 order by updated_at desc`,
    [grant.accountId]
  )
  const held: Held[] = []
  for (const row of rows) {
    try {
      const json = await openPlan(grant.dataKey, grant.accountId, row.id, row.version, row.sealed)
      const parsed = planSchema.safeParse(JSON.parse(json))
      if (!parsed.success || parsed.data.schemaVersion > SCHEMA_VERSION) continue
      held.push({
        id: row.id,
        version: row.version,
        updatedAt: new Date(row.updated_at),
        updatedBy: row.updated_by,
        plan: parsed.data,
      })
    } catch {
      // A plan sealed under a key this grant does not hold, which a key reset
      // leaves behind for a moment; it is not this assistant's to see.
    }
  }
  return held
}

/**
 * The plan a call means: by id, by name, or, when there is only one or none
 * was named, the most recently changed. Every answer says which one it used.
 */
export function choose(held: Held[], wanted: unknown): Held {
  if (held.length === 0)
    throw new Refused(
      'This account holds no plans yet. Create one with create_plan, or ask the reader to keep a plan in their account from outlive.diy (Account, then "Keep in account").'
    )
  if (typeof wanted !== 'string' || wanted.trim() === '') return held[0]!
  const key = wanted.trim().toLowerCase()
  const found =
    held.find((entry) => entry.id === wanted) ??
    held.find((entry) => entry.plan.name.toLowerCase() === key) ??
    held.find((entry) => entry.plan.name.toLowerCase().includes(key))
  if (!found)
    throw new Refused(
      `No plan called "${wanted}". This account holds: ${held.map((entry) => `"${entry.plan.name}"`).join(', ')}.`
    )
  return found
}

/** A whole plan an assistant made, checked the way a plan file is checked when it is opened. */
export function checkPlan(plan: Plan): Plan {
  const parsed = planSchema.safeParse(plan)
  if (!parsed.success)
    throw new Refused(
      `That would leave the plan malformed: ${parsed.error.issues[0]?.message ?? 'unknown problem'}.`
    )
  const problems = referentialProblems(parsed.data)
  if (problems.length) throw new Refused(`That would leave the plan inconsistent: ${problems[0]}`)
  const refusal = inspectDeep(parsed.data).find((hit) => hit.strength === 'refuse')
  if (refusal)
    throw new Refused(
      `Refused: ${refusal.field} looks like ${refusal.found}. outlive.diy never stores key material, and an assistant must never pass it.`
    )
  return parsed.data
}

/**
 * Save a change. What the change asks somebody to go and do in the world is
 * appended to the plan's errands, as the page does when a fix is applied, so
 * the reader finds "take Key B's plate to Site C" waiting to be ticked off.
 */
export async function save(
  db: Db,
  grant: Grant,
  held: Held,
  next: Plan,
  now: Date,
  options: { errands?: boolean } = {}
): Promise<{ version: number; errands: string[] }> {
  if (!grant.canChange)
    throw new Refused(
      'This connection can read plans but not change them. The reader can reconnect and allow changes on the consent page.'
    )
  // Putting a plan back is not an errand: the version restored carries its own list.
  const errands = options.errands === false ? [] : pendingChanges(held.plan, next, today(now))
  const plan = checkPlan({
    ...next,
    id: held.plan.id,
    updatedAt: today(now),
    changes:
      options.errands === false ? next.changes : [...held.plan.changes, ...errands].slice(-500),
  })
  const sealed = await sealPlan(
    grant.dataKey,
    grant.accountId,
    held.id,
    held.version + 1,
    JSON.stringify(plan)
  )
  const result = await writePlan(db, grant.accountId, held.id, held.version, sealed, grant.id, now)
  if (!result.ok)
    throw new Refused(
      'The plan changed while this was being worked out (probably in the browser). Read it again and retry.'
    )
  held.plan = plan
  held.version = result.version
  return { version: result.version, errands: errands.map((entry) => entry.text) }
}

/** A brand-new plan in the account. */
export async function create(db: Db, grant: Grant, plan: Plan, now: Date): Promise<Held> {
  if (!grant.canChange) throw new Refused('This connection can read plans but not change them.')
  const checked = checkPlan(plan)
  const sealed = await sealPlan(
    grant.dataKey,
    grant.accountId,
    checked.id,
    1,
    JSON.stringify(checked)
  )
  const result = await writePlan(db, grant.accountId, checked.id, 0, sealed, grant.id, now)
  if (!result.ok) throw new Refused('A plan with that id already exists.')
  return {
    id: checked.id,
    version: result.version,
    updatedAt: now,
    updatedBy: grant.id,
    plan: checked,
  }
}

/** The version before the newest, opened, for undoing an assistant's last change. */
export async function previous(
  db: Db,
  grant: Grant,
  held: Held
): Promise<{ plan: Plan; updatedBy: string } | null> {
  const rows = await db.query<{ version: number; sealed: string; updated_by: string }>(
    `select version, sealed, updated_by from plan_versions
     where account_id = $1 and plan_id = $2 and version < $3 order by version desc limit 1`,
    [grant.accountId, held.id, held.version]
  )
  const row = rows[0]
  if (!row) return null
  const json = await openPlan(grant.dataKey, grant.accountId, held.id, row.version, row.sealed)
  const parsed = planSchema.safeParse(JSON.parse(json))
  return parsed.success ? { plan: parsed.data, updatedBy: row.updated_by } : null
}
