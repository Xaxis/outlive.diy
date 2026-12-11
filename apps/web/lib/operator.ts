/**
 * Who runs this copy, when it is not outlive.diy itself.
 *
 * A self-hosted copy (docs/self-hosting.md) is built by
 * tools/selfhost-output.mjs with the operator's name and, if they give one, a
 * way to reach them, which the framework writes into the pages at build time.
 * The pages that speak for whoever runs the service, the terms, the landing
 * page, the account and consent pages and the list of what leaves the
 * browser, ask this module, so a copy never tells its readers that
 * outlive.diy runs it, and never describes a visit counter it does not have.
 * outlive.diy's own build has no operator, and reads exactly as before.
 */

export interface Operator {
  name: string
  contact: string | null
  /** The contact as a link, when it is an email address or a web address. */
  contactHref: string | null
}

export function readOperator(name?: string, contact?: string): Operator | null {
  const trimmed = name?.trim()
  if (!trimmed) return null
  const reach = contact?.trim() || null
  const contactHref = !reach
    ? null
    : /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(reach)
      ? `mailto:${reach}`
      : /^https:\/\/[^\s]+$/.test(reach)
        ? reach
        : null
  return { name: trimmed, contact: reach, contactHref }
}

/** Written in at build time; read nowhere at runtime. */
export const operator = readOperator(
  process.env.NEXT_PUBLIC_OPERATOR_NAME,
  process.env.NEXT_PUBLIC_OPERATOR_CONTACT
)

/** The origin this copy was built for: outlive.diy's own unless self-hosted. */
export const SITE_ORIGIN = (process.env.NEXT_PUBLIC_SITE_URL ?? 'https://outlive.diy').replace(
  /\/+$/,
  ''
)
