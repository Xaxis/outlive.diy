import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Db } from './db.ts'

export const MIGRATIONS_DIR = new URL('../../migrations/', import.meta.url)

/** Apply every migration not yet applied, in order, each in its own transaction. */
export async function migrate(db: Db, dir: string = MIGRATIONS_DIR.pathname): Promise<string[]> {
  await db.query(
    `create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`
  )
  const done = new Set(
    (await db.query<{ name: string }>(`select name from schema_migrations`)).map((row) => row.name)
  )
  const applied: string[] = []
  for (const name of readdirSync(dir)
    .filter((file) => file.endsWith('.sql'))
    .sort()) {
    if (done.has(name)) continue
    const sql = readFileSync(join(dir, name), 'utf8')
    await db.transaction(async (tx) => {
      for (const statement of splitStatements(sql)) await tx.query(statement)
      await tx.query(`insert into schema_migrations (name) values ($1)`, [name])
    })
    applied.push(name)
  }
  return applied
}

/** Statements in a migration, split on semicolons at the ends of lines; comments dropped. */
export function splitStatements(sql: string): string[] {
  return sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n')
    .split(/;\s*$/m)
    .map((statement) => statement.trim())
    .filter(Boolean)
}
