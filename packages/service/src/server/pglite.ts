import type { Db, Row } from './db.ts'

/** PGlite: Postgres compiled to WebAssembly, for the tests and `make dev`. */
export async function pgliteDb(dataDir?: string): Promise<Db & { close: () => Promise<void> }> {
  const { PGlite } = await import('@electric-sql/pglite')
  const lite = new PGlite(dataDir)
  const wrap = (runner: {
    query: <T>(text: string, params?: unknown[]) => Promise<{ rows: T[] }>
  }): Db => ({
    query: async <T extends Row>(text: string, params?: unknown[]) =>
      (await runner.query<T>(text, params)).rows,
    transaction: async () => {
      throw new Error('Nested transactions are not used.')
    },
  })
  return {
    ...wrap(lite),
    transaction: (work) => lite.transaction((tx) => work(wrap(tx))),
    close: () => lite.close(),
  }
}
