/**
 * What an outlive.diy account holds, in words, for the account page, the
 * consent page and docs/accounts.md. schema.test.ts fails if a table in the
 * migrations is missing from here, so this cannot quietly fall behind what is
 * actually stored.
 */

export interface Holding {
  what: string
  kept: string
  /** The tables this sentence accounts for. */
  tables: string[]
}

export const HOLDINGS: Holding[] = [
  {
    what: 'Your email address',
    kept: 'Not kept. A keyed hash of it (HMAC-SHA256) lets the service recognise it when you type it again, and cannot be turned back into the address. It is used once, to send the code, and then dropped.',
    tables: ['accounts'],
  },
  {
    what: 'Sign-in codes',
    kept: 'A keyed hash of each code, for ten minutes, tied to the browser that asked for it. Deleted when used, after five wrong guesses, or when it expires.',
    tables: ['sign_in_codes'],
  },
  {
    what: 'Where you are signed in',
    kept: 'A hash of each session’s token, the browser’s name (“Firefox on Linux”) and when it was last used. The token itself is only in your browser’s cookie. A session ends after thirty days unused.',
    tables: ['sessions'],
  },
  {
    what: 'Your plans',
    kept: 'Only the ones you choose to keep in your account, sealed with AES-256-GCM under your account’s key before they leave your browser, with the last twenty versions of each so a change can be undone.',
    tables: ['plans', 'plan_versions'],
  },
  {
    what: 'Your account’s key',
    kept: 'Not kept where it can be read. It lives in your browsers and inside the tokens of the assistants you connect. The service holds it only sealed: under keys that live there, under the passkeys you add, and, for ten minutes while you add a browser, under a code you carry between them.',
    tables: ['links', 'oauth_codes'],
  },
  {
    what: 'Passkeys you added',
    kept: 'For each, its public id, which passkey manager made it (“iCloud Keychain”), when, and your account’s key sealed under a secret only that passkey can produce after you unlock it. The passkey itself stays in your passkey manager.',
    tables: ['passkeys'],
  },
  {
    what: 'Assistants you connected',
    kept: 'Which assistant, whether it may change plans, when you connected it and last used it, and hashes of its tokens. Disconnecting deletes all of it.',
    tables: ['grants', 'access_tokens', 'oauth_clients'],
  },
  {
    what: 'What assistants did',
    kept: 'The name of each tool an assistant used and when, the last two hundred. Not what it asked or what it was told.',
    tables: ['activity'],
  },
  {
    what: 'Counts against abuse',
    kept: 'How many codes and guesses came from an address or a network in the last hour or day, under keyed hashes, kept for a day.',
    tables: ['rate_limits'],
  },
]

export const WHILE_WORKING =
  'While an assistant you connected is working, the service opens your plans in memory to answer it, and lets them go when the answer is sent. It cannot open them at any other time, and neither can anybody holding a copy of its database, even with every secret the service runs with.'

export const WHO_HANDLES =
  'Vercel runs the service, Supabase hosts its database in the United States (us-east-1), and Resend delivers the sign-in code. Resend keeps its own record of the delivery, which includes your address.'

/** The same, on a copy somebody else runs (docs/self-hosting.md), where none of those hosts take part. */
export const whoHandlesSelfHosted = (operator: string): string =>
  `${operator} runs this copy’s service and its database, and chooses who delivers the sign-in code, which may keep its own record of the delivery. outlive.diy’s own hosts have no part in it.`
