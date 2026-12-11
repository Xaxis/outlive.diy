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
  // A self-hosted copy only (docs/self-hosting.md). The certificate its
  // database's TLS is checked against, in place of Supabase's; a database on
  // the same private network says `sslmode=disable` in DATABASE_URL instead.
  DATABASE_CA: z.string().optional(),
  // The port the self-hosted server listens on.
  PORT: z.coerce.number().int().positive().default(8080),
  // 1 when one reverse proxy stands in front of the self-hosted server and
  // appends the client's address to X-Forwarded-For. Otherwise the address
  // is the connection's own, and any forwarding header a client sends is
  // ignored, so nobody can pick their own rate-limit bucket.
  TRUST_PROXY: z.enum(['0', '1'], { error: 'TRUST_PROXY must be 0 or 1.' }).default('0'),
})

export type Config = z.infer<typeof schema> & {
  emailIndexKey: Uint8Array<ArrayBuffer>
}

export type ConfigResult = { ok: true; config: Config } | { ok: false; problems: string[] }

export function readConfig(env: Record<string, string | undefined>): ConfigResult {
  // The self-hosted server's own settings mean nothing to a Vercel function,
  // and whatever the platform puts in them must not stop the service there.
  const parsed = schema.safeParse(
    env.VERCEL ? { ...env, PORT: undefined, TRUST_PROXY: undefined } : env
  )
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
