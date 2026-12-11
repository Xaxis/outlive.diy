import { readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { createService } from './server/app.ts'
import { readConfig } from './server/env.ts'
import { folderMailer, resendMailer, siteName } from './server/mail.ts'
import { migrate } from './server/migrate.ts'
import { toNodeHandler } from './server/node.ts'
import { pgDb } from './server/pg.ts'
import { frontDoor, selfHostedRules, type HeaderRule } from './server/site.ts'

/**
 * A self-hosted copy of outlive.diy: the site and the account service from
 * one origin, over the operator's own Postgres (docs/self-hosting.md).
 * tools/selfhost-output.mjs builds the site for the operator's origin and
 * bundles this file beside it, with the build.json it reads here.
 *
 *   node server.mjs        (in the image selfhost/compose.yaml builds)
 *
 * It refuses to start rather than half work: a setting missing, a site built
 * for another address, or Resend without an address of the operator's own to
 * send from.
 */

const here = dirname(fileURLToPath(import.meta.url))

interface Build {
  origin: string
  operator: string
  servicePaths: string
  headers: HeaderRule[]
}

function stop(problems: string[]): never {
  console.error('outlive.diy cannot start:')
  for (const problem of problems) console.error(`  ${problem}`)
  process.exit(1)
}

const build = JSON.parse(readFileSync(join(here, 'build.json'), 'utf8')) as Build
const result = readConfig(process.env)
if (!result.ok) stop(result.problems)
const { config } = result
if (config.PUBLIC_ORIGIN !== build.origin)
  stop([
    `This copy was built for ${build.origin} and PUBLIC_ORIGIN is ${config.PUBLIC_ORIGIN}. Build it again for the address readers use: links, the policy and the sign-in cookie all depend on it.`,
  ])
if (config.RESEND_API_KEY && !process.env.MAIL_FROM)
  stop([
    'MAIL_FROM is not set. Resend sends only from a domain you have verified with it, such as "Plans <signin@plans.example.org>".',
  ])

const db = await pgDb(config.DATABASE_URL, config.DATABASE_CA)

// The database may still be starting beside this one; give it half a minute.
for (let attempt = 1; ; attempt += 1) {
  try {
    const applied = await migrate(db, join(here, 'migrations'))
    if (applied.length) console.log(`Migrations applied: ${applied.join(', ')}`)
    break
  } catch (error) {
    if (attempt === 15)
      stop([`The database could not be reached or migrated: ${(error as Error).message}`])
    await new Promise((resolve) => setTimeout(resolve, 2000))
  }
}

const site = siteName(config.PUBLIC_ORIGIN)
const service = createService({
  db,
  config,
  mailer: config.RESEND_API_KEY
    ? resendMailer(config.RESEND_API_KEY, config.MAIL_FROM, site)
    : folderMailer(config.MAIL_DIR!, site),
})

// No request is logged: the service keeps no record of who asked for what,
// and a log of addresses and paths would be one.
const server = createServer(
  frontDoor({
    dir: join(here, 'site'),
    rules: selfHostedRules(build.headers, config.PUBLIC_ORIGIN),
    servicePaths: new RegExp(build.servicePaths),
    origin: config.PUBLIC_ORIGIN,
    trustProxy: config.TRUST_PROXY === '1',
    service: toNodeHandler(async () => service),
  })
)
server.listen(config.PORT, () => {
  console.log(
    `outlive.diy for ${config.PUBLIC_ORIGIN}, run by ${build.operator}, listening on port ${config.PORT}.`
  )
})

// In a container this process is the first, which no signal stops unless it says how.
for (const signal of ['SIGTERM', 'SIGINT'] as const)
  process.on(signal, () => {
    server.close(() => process.exit(0))
    setTimeout(() => process.exit(0), 5000).unref()
  })
