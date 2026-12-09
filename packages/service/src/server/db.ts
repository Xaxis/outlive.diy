/**
 * The one way the service talks to Postgres: text and numbered parameters.
 *
 * Two drivers sit behind it, postgres.js in production and PGlite (Postgres
 * compiled to WebAssembly) in the tests and in `make dev`, so every query the
 * tests run is real SQL against a real Postgres and nothing has to be mocked.
 */

export type Row = Record<string, unknown>

export interface Db {
  query<T extends Row = Row>(text: string, params?: unknown[]): Promise<T[]>
  /** Run `work` in one transaction; anything it throws rolls the whole thing back. */
  transaction<T>(work: (db: Db) => Promise<T>): Promise<T>
}

export async function one<T extends Row>(
  db: Db,
  text: string,
  params?: unknown[]
): Promise<T | null> {
  const rows = await db.query<T>(text, params)
  return rows[0] ?? null
}

/** Postgres returns bytea as a Buffer from one driver and a Uint8Array from the other. */
export function bytes(value: unknown): Uint8Array<ArrayBuffer> {
  if (value instanceof Uint8Array) return new Uint8Array(value)
  throw new Error('Expected bytes from the database.')
}
