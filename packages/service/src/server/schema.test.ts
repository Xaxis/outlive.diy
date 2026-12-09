import { readFileSync, readdirSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { HOLDINGS } from '../protocol/holdings.ts'

const migrations = new URL('../../migrations/', import.meta.url)
const sql = readdirSync(migrations)
  .filter((file) => file.endsWith('.sql'))
  .map((file) => readFileSync(new URL(file, migrations), 'utf8'))
  .join('\n')
const tables = [...sql.matchAll(/create table (?:if not exists )?(\w+)/g)].map((match) => match[1]!)
const doc = readFileSync(new URL('../../../../docs/accounts.md', import.meta.url), 'utf8')

describe('what the account says it holds', () => {
  it('accounts for every table the migrations make', () => {
    const said = new Set(HOLDINGS.flatMap((holding) => holding.tables))
    for (const table of tables) expect(said.has(table), table).toBe(true)
    for (const table of said) expect(tables, table).toContain(table)
  })

  it('names every table and every column in docs/accounts.md', () => {
    for (const table of tables) {
      expect(doc, `docs/accounts.md is missing the table ${table}`).toContain(`\`${table}\``)
      const body = sql.slice(sql.indexOf(`create table ${table}`)).split(');')[0]!
      const columns = [
        ...body.matchAll(
          /^\s{2}(\w+)\s+(?:text|bytea|integer|boolean|timestamptz|bigserial|text\[\]|bytea\[\])/gm
        ),
      ].map((match) => match[1]!)
      for (const column of columns)
        expect(doc, `docs/accounts.md is missing ${table}.${column}`).toContain(`\`${column}\``)
    }
  })

  it('stores no address, plan or key column in the clear', () => {
    const columns = sql
      .split('\n')
      .filter((line) => !line.trim().startsWith('--'))
      .map((line) => /^\s{2}(\w+)\s/.exec(line)?.[1])
      .filter((name): name is string => Boolean(name))
    for (const forbidden of [
      'email',
      'address',
      'plan_name',
      'data_key',
      'grant_key',
      'token',
      'code',
      'seed',
      'mnemonic',
      'xpub',
      'user_agent',
      'ip',
    ])
      expect(columns, forbidden).not.toContain(forbidden)
  })
})
