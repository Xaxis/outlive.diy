import { createService, misconfigured } from './server/app.ts'
import { readConfig } from './server/env.ts'
import { folderMailer, resendMailer, siteName } from './server/mail.ts'
import { pgDb } from './server/pg.ts'
import { toNodeHandler } from './server/node.ts'

/**
 * The account service as one Vercel Function. tools/vercel-output.mjs
 * bundles this file and routes /api, /mcp, /oauth and the OAuth metadata to
 * it; everything else is the static site.
 */

let service: Promise<(request: Request) => Promise<Response>> | null = null

async function build() {
  const result = readConfig(process.env)
  if (!result.ok) return misconfigured(result.problems)
  const { config } = result
  return createService({
    db: await pgDb(config.DATABASE_URL),
    config,
    mailer: config.RESEND_API_KEY
      ? resendMailer(config.RESEND_API_KEY, config.MAIL_FROM, siteName(config.PUBLIC_ORIGIN))
      : folderMailer(config.MAIL_DIR!, siteName(config.PUBLIC_ORIGIN)),
  })
}

export default toNodeHandler(() => (service ??= build()))
