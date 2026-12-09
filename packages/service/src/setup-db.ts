import pg from 'pg'
import type { Db, Row } from './server/db.ts'
import { migrate } from './server/migrate.ts'
import { SUPABASE_ROOT_CA } from './server/pg.ts'

/**
 * Prepares the production database, and is safe to run again while the
 * service is serving.
 *
 * Connects as `postgres` through the session pooler, keeps everything in an
 * `outlive` schema that Supabase's public API does not expose, applies any
 * migration not yet applied, and gives the service's own role, `outlive_app`,
 * only what it needs on that schema and nothing anywhere else. The role's
 * password is set once, when the role is made: setting it again gives it a
 * new salt, and the pooler then refuses the app's cached logins (Overhead,
 * 2026-11-18). To rotate it, drop the role here by hand first.
 *
 *   node --env-file=../../.env --experimental-strip-types src/setup-db.ts
 */

const admin = process.env.DATABASE_URL_ADMIN
const appPassword = process.env.OUTLIVE_APP_DB_PASSWORD
if (!admin || !appPassword) {
  console.error('needs DATABASE_URL_ADMIN and OUTLIVE_APP_DB_PASSWORD')
  process.exit(2)
}

const client = new pg.Client({
  connectionString: admin,
  ssl: { rejectUnauthorized: true, ca: SUPABASE_ROOT_CA },
})
await client.connect()
const db: Db = {
  query: async <T extends Row>(text: string, params?: unknown[]) =>
    (await client.query(text, params)).rows as T[],
  transaction: async (work) => {
    await client.query('begin')
    try {
      const result = await work(db)
      await client.query('commit')
      return result
    } catch (error) {
      await client.query('rollback')
      throw error
    }
  },
}

await db.query('create schema if not exists outlive')
await db.query('revoke all on schema outlive from public')
await db.query('set search_path to outlive')
const applied = await migrate(db)
console.log(applied.length ? `applied: ${applied.join(', ')}` : 'no migrations to apply')

const exists = await db.query(`select 1 from pg_roles where rolname = 'outlive_app'`)
if (!exists.length) {
  await db.query(
    `create role outlive_app login password '${appPassword.replace(/'/g, "''")}' nosuperuser nocreatedb nocreaterole`
  )
  console.log('made the role outlive_app')
}
await db.query('alter role outlive_app set search_path = outlive')
await db.query('grant usage on schema outlive to outlive_app')
await db.query(
  'grant select, insert, update, delete on all tables in schema outlive to outlive_app'
)
await db.query('grant usage, select on all sequences in schema outlive to outlive_app')
// The migration ledger is the migrator's, not the service's.
await db.query('revoke insert, update, delete on outlive.schema_migrations from outlive_app')
await client.end()
console.log('outlive_app has what it needs on the outlive schema and nothing else.')
