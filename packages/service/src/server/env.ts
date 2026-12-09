import { z } from 'zod'
import { fromBase64Url } from '../protocol/crypto.ts'

/**
 * Every setting the service reads, read once. A missing or malformed one makes
 * every request answer 503 naming it, rather than half the service working.
 */

const secret = (name: string, min: number) =>
  z.string({ error: `${name} is not set.` }).min(min, `${name} must be at least ${min} characters.`)

const key32 = (name: string) =>
  z.string({ error: `${name} is not set.` }).refine((value) => {
    try {
      return fromBase64Url(value.replace(/=+$/, '')).length === 32
    } catch {
      return false
    }
  }, `${name} must be 32 bytes in base64url.`)

const schema = z.object({
  PUBLIC_ORIGIN: z
    .url({ error: 'PUBLIC_ORIGIN is not a URL.' })
    .transform((value) => new URL(value).origin),
  DATABASE_URL: z.string({ error: 'DATABASE_URL is not set.' }).min(1),
  // Keys the HMAC that recognises an email address without storing it, and
  // the ones that count requests per address and per network.
  EMAIL_INDEX_KEY: key32('EMAIL_INDEX_KEY'),
  // Keys the HMAC a sign-in code is stored as, and signs the device cookie.
  CODE_SECRET: secret('CODE_SECRET', 48),
  RESEND_API_KEY: z.string().optional(),
  MAIL_FROM: z.string().default('outlive.diy <signin@outlive.diy>'),
  // Where mail goes instead of Resend when running locally. Refused on Vercel.
  MAIL_DIR: z.string().optional(),
  // Codes mailed in one hour across every address, against a mail bill or a
  // script asking for ten thousand.
  MAIL_PER_HOUR: z.coerce.number().int().positive().default(300),
})

export type Config = z.infer<typeof schema> & {
  emailIndexKey: Uint8Array<ArrayBuffer>
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] }

export function readConfig(env: Record<string, string | undefined>): ConfigResult {
  const parsed = schema.safeParse(env)
  if (!parsed.success)
    return { ok: false, problems: parsed.error.issues.map((issue) => issue.message) }
  const config = parsed.data
  if (!config.RESEND_API_KEY && !config.MAIL_DIR)
    return { ok: false, problems: ['RESEND_API_KEY is not set, and neither is MAIL_DIR.'] }
  if (config.MAIL_DIR && env.VERCEL)
    return { ok: false, problems: ['MAIL_DIR is for running locally and is refused on Vercel.'] }
  return {
    ok: true,
    config: { ...config, emailIndexKey: fromBase64Url(config.EMAIL_INDEX_KEY.replace(/=+$/, '')) },
  }
}
