import { createServer } from 'node:http'
import { mkdirSync } from 'node:fs'
import { createService } from './server/app.ts'
import { readConfig } from './server/env.ts'
import { folderMailer, siteName } from './server/mail.ts'
import { migrate } from './server/migrate.ts'
import { pgliteDb } from './server/pglite.ts'
import { toNodeHandler } from './server/node.ts'
import { toBase64Url } from './protocol/crypto.ts'

/**
 * The service on this machine, over a Postgres kept in .local/pglite and mail
 * written to .local/mail, so the account pages work under `make dev` with no
 * database, no mail provider and no secrets. Its keys are fixed and public:
 * they protect nothing but a developer's own test accounts.
 *
 *   make dev                       (this and the app together)
 *   PORT=4762 PUBLIC_ORIGIN=http://localhost:3000 node --experimental-strip-types src/dev.ts
 */

const root = new URL('../../../.local/', import.meta.url).pathname
mkdirSync(`${root}pglite`, { recursive: true })
const port = Number(process.env.PORT ?? 4762)
const result = readConfig({
  PUBLIC_ORIGIN: process.env.PUBLIC_ORIGIN ?? 'http://localhost:3000',
  DATABASE_URL: 'pglite',
  EMAIL_INDEX_KEY: toBase64Url(new Uint8Array(32).fill(7)),
  CODE_SECRET: 'development only, not a secret, '.repeat(2),
  MAIL_DIR: `${root}mail`,
})
if (!result.ok) throw new Error(result.problems.join(' '))
const db = await pgliteDb(`${root}pglite`)
await migrate(db)
const handle = createService({
  db,
  config: result.config,
  mailer: folderMailer(`${root}mail`, siteName(result.config.PUBLIC_ORIGIN)),
})
createServer(toNodeHandler(async () => handle)).listen(port, '127.0.0.1', () => {
  console.log(`account service on http://127.0.0.1:${port}, mail in ${root}mail`)
})
