# Accounts, and connecting an assistant

An outlive.diy account is optional. Everything the planner does, it does in
your browser without one. An account exists for two things a single browser
cannot do:

- **Connect an assistant.** Claude, ChatGPT or any program that speaks the
  Model Context Protocol (MCP) can review your plan, answer "what if", find and
  make fixes, and draft the documents, using the same engine the page uses.
- **Use a plan from more than one browser.**

It holds only the plans you choose to keep in it, and it is built so that the
service running it cannot read them. This page says exactly how, and what it
does keep. `packages/service/src/protocol/holdings.ts` says the same thing in
the words the account page shows, and `schema.test.ts` fails if either falls
behind the database.

## The one idea: the database holds nothing it can open

Each account has a **data key**: 32 random bytes, made in the first browser
that signs in. Every plan in the account is sealed with it (AES-256-GCM, a
fresh nonce each time, and the account, the plan and the version bound in as
additional data, so a copy cannot be replayed under another account, plan or
version). The data key itself is never stored where the service can read it.
It exists in four places:

1. **Your browsers.** In local storage, beside the plans that are already
   there in the clear. A browser that holds it seals a plan before sending it
   and opens it after fetching it.
2. **Inside an assistant's tokens.** When you approve an assistant, your
   browser sends the data key with the approval. The service seals it under
   the one-use authorisation code (HKDF from the code), and when the assistant
   trades the code for tokens it seals the data key again under a fresh grant
   key and writes the grant key into the tokens. The database keeps the sealed
   key and the tokens' SHA-256 hashes, never the grant key.
3. **For ten minutes, sealed under a code you carry.** To add a browser, one
   that has the key seals it under a ten-character code (PBKDF2-SHA256,
   600,000 rounds) and you type the code into the other. The service never sees
   the code.
4. **Sealed under a passkey's secret.** A passkey you add (in iCloud
   Keychain, Google Password Manager, Windows Hello, 1Password, a security
   key) is asked, through WebAuthn's PRF extension, for a secret computed from
   its own private secret and a random salt. Only that authenticator can
   compute it, after you unlock it, and passkey managers sync it with the
   passkey. The data key is sealed under HKDF of that secret, with the account
   and the passkey's id bound in. A new browser that has signed in fetches the
   sealed copy, you unlock the passkey, and the browser opens the key itself,
   with no code from another browser. The service stores the passkey's public
   id, the salt and the sealed copy, and checks nothing about the passkey,
   because nothing it holds depends on it: without the authenticator the
   sealed copy is 32 bytes of AES-GCM nobody can open.

So the service can open your plans only while an assistant is calling it with
a token, for the length of that call, in memory. A copy of the database opens
nothing, and neither does a copy of the database together with every secret
the service is deployed with.

What that does not protect against, stated rather than glossed:

- **A compromised deployment.** Somebody able to change the code the service
  runs could record a data key the next time an assistant calls. This is true
  of any service that computes on what it holds, and it is why the code is
  open source and the deployment is built from the public repository.
- **The assistant's provider.** Anthropic or OpenAI holds the tokens it was
  given, and so can open your plans while the connection lasts, and sees what
  the tools return to it. Disconnect it on the account page to end that.
- **Your own browser.** The data key sits beside the plans in local storage,
  so anybody who can read one can read the other, as before.

## Signing in

A code mailed to an address, after the owner's other projects (Overhead's
`server/auth/codes.ts`):

- Eight digits, stored as `HMAC-SHA256(CODE_SECRET, emailIndex:code)`, never
  as the code. Ten minutes, five tries, single use.
- Tied to the browser that asked: the row is keyed by the SHA-256 of a cookie
  (`__Host-outlive_signin`) only that browser holds, so a code read over a
  shoulder does not work elsewhere, and a stranger asking for codes for your
  address cannot replace yours.
- Every address gets a code, with or without an account, and every answer
  takes at least 1.2 seconds, so the form says nothing about who has an
  account.
- Rate limits per browser and address (1 per 30 seconds, 5 an hour, 10 a day),
  per network (20 codes an hour, 50 guesses an hour), per address (5 codes an
  hour, 10 a day, and 10 wrong guesses an hour, 20 a day, checked before a
  guess is) and across all mail (`MAIL_PER_HOUR`). The shared count is
  reached only by a request every narrower rule let through, so one caller
  hammering cannot use it up for everyone. A browser that signed in to the
  address before carries a device cookie (`__Host-outlive_device`, signed,
  stored nowhere else) and is counted on its own, so strangers cannot lock the
  owner out.
- Requests that change anything must come from this site's own pages
  (`Origin`, `Sec-Fetch-Site`).

The address is used to send the code and then dropped. The account is found
by `HMAC-SHA256(EMAIL_INDEX_KEY, "email:" + address)`, which recognises an
address typed again and cannot be listed or reversed without the key. Losing
`EMAIL_INDEX_KEY` means no address can be recognised again; keep a copy
offline.

A session is `__Host-outlive_session` (HttpOnly, Secure, SameSite=Lax, 180
days at most, 30 days unused). The database has its SHA-256. Signing out
deletes the row and the cookie and nothing else: never `Clear-Site-Data`,
because the plans in local storage are yours. Deleting the account, and
starting its key over, need a sign-in from the last fifteen minutes and the
address typed again.

## Connecting an assistant

The MCP endpoint is `https://outlive.diy/mcp`. Add it to Claude as a custom
connector, to ChatGPT as a connector, or to any MCP client, and it will send
you to `https://outlive.diy/connect/` to sign in and approve it.

- OAuth 2.1 with PKCE (S256 only), dynamic client registration (RFC 7591),
  client metadata documents for claude.ai, Claude Code and ChatGPT pinned in
  code and never fetched, resource indicators (RFC 8707), `iss` on every
  redirect (RFC 9207) and revocation (RFC 7009). Metadata at
  `/.well-known/oauth-protected-resource/mcp` and
  `/.well-known/oauth-authorization-server`.
- A code may only be sent to Claude's or ChatGPT's callback, Visual Studio
  Code's, or a program on your own computer: a loopback address, a named
  program's scheme (`cursor:`, `vscode:` and a few more), or a reverse-domain
  scheme (`com.example.app:/callback`, RFC 8252). Any other scheme is refused,
  because some open a web page (`microsoft-edge:https://…`), and so is any
  address with another URL inside it. The consent page names the destination
  from that address, not from anything the client claims. Registration is
  limited to 60 programs an hour and 200 a day from one network.
- You choose on the consent page whether the assistant may change plans. A
  read-only connection is not offered the tools that change anything.
- In a host that supports MCP Apps (Claude, ChatGPT, Visual Studio Code and
  others), `review_plan` and `what_if` come with a drawing of the plan: the What
  if page's columns, each wallet's verdict, and a button for every place,
  device, key and person to take away, each press answered by `what_if`. The
  drawing runs inside the host's sandboxed frame, is given only the tool's
  answer, and makes no request of its own.
- Access tokens last an hour. Refresh tokens rotate on every use; one that
  comes back after it was replaced ends the connection, because somebody has a
  copy. Only a real one can: a token whose grant key does not open the
  connection's sealed key is refused before anything else is looked at. A
  connection unused for 90 days ends.
- Each connection may make 240 calls a minute and 20,000 a day.
- An account holds up to 50 plans and 25 MB in all, the versions kept for
  undo included, and a browser may write 600 times an hour.

The tools are in `packages/service/src/server/mcp/tools.ts`. Every one is the
engine's own answer: `review_plan`, `list_findings`, `explain_finding`,
`list_situations`, `what_if`, `recovery_routes`, `get_document`, `checks_due`,
`compare_plans`, `get_plan`, `list_plans`, and, if you allowed changes,
`create_plan`, `apply_fix`, `make_next_move`, `apply_template`,
`add_to_plan`, `move_to`, `set_threshold`, `set_purpose`, `remove_from_plan`,
`record_check`, `mark_done` and `undo_last_change`. Every text an assistant
passes goes through the same key-material guard as a field on the page, and a
plan it changes is checked whole, as an opened plan file is. A change records
the errands it creates, is saved as a new version, and shows up in your
browser as one step you can undo. Recording a check or ticking an errand
needs the assistant to say you told it you did it.

## What is stored

Every table, every column, and what it reveals. The schema is
`packages/service/migrations/`.

| Table               | Column                                                                      | What it is                                                                                                                           |
| ------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `accounts`          | `id`                                                                        | Random.                                                                                                                              |
|                     | `email_index`                                                               | HMAC of the address under `EMAIL_INDEX_KEY`.                                                                                         |
|                     | `key_check`                                                                 | HMAC of a fixed string under the data key, so a browser can tell whether it holds this account's key. Reveals nothing about the key. |
|                     | `created_at`                                                                | When.                                                                                                                                |
| `sign_in_codes`     | `email_index`                                                               | As above.                                                                                                                            |
|                     | `asker_hash`                                                                | SHA-256 of the cookie only the asking browser holds.                                                                                 |
|                     | `code_hash`                                                                 | HMAC of the code under `CODE_SECRET`.                                                                                                |
|                     | `attempts`, `sent_at`, `expires_at`                                         | Wrong guesses so far, and when.                                                                                                      |
| `sessions`          | `id`                                                                        | Random, to name a session on the account page.                                                                                       |
|                     | `token_hash`                                                                | SHA-256 of the cookie's token.                                                                                                       |
|                     | `account_id`                                                                | Whose.                                                                                                                               |
|                     | `label`                                                                     | "Firefox on Linux", worked out from the user agent once.                                                                             |
|                     | `created_at`, `last_used_at`, `expires_at`                                  | When.                                                                                                                                |
| `plans`             | `account_id`, `id`                                                          | Whose, and the plan's own random id.                                                                                                 |
|                     | `version`                                                                   | How many times it has been written.                                                                                                  |
|                     | `sealed`                                                                    | The plan, sealed. Its name is inside.                                                                                                |
|                     | `updated_at`, `updated_by`                                                  | When, and `browser` or the assistant's grant.                                                                                        |
| `plan_versions`     | `account_id`, `plan_id`, `version`, `sealed`, `updated_at`, `updated_by`    | The last twenty of the above, for undo.                                                                                              |
| `links`             | `account_id`                                                                | Whose.                                                                                                                               |
|                     | `sealed_key`                                                                | The data key sealed under a stretched code the service never sees. Ten minutes.                                                      |
|                     | `attempts`, `expires_at`                                                    | Five fetches at most.                                                                                                                |
| `passkeys`          | `id`, `account_id`                                                          | Random, and whose.                                                                                                                   |
|                     | `credential_id`                                                             | The passkey's public id, which a browser names to the authenticator.                                                                 |
|                     | `salt`                                                                      | 32 random bytes the passkey's secret is computed from. Not secret.                                                                   |
|                     | `sealed_key`                                                                | The data key sealed under HKDF of the passkey's PRF secret, which only the authenticator can compute.                                |
|                     | `provider`                                                                  | "iCloud Keychain" or another name from a fixed list, by the authenticator's AAGUID, or nothing.                                      |
|                     | `created_at`                                                                | When.                                                                                                                                |
| `oauth_clients`     | `id`, `name`, `redirect_uris`, `auth_method`, `secret_hash`, `created_at`   | A registered program, about itself.                                                                                                  |
| `oauth_codes`       | `code_hash`                                                                 | SHA-256 of the code. Five minutes.                                                                                                   |
|                     | `client_id`, `account_id`, `redirect_uri`, `challenge`, `scope`, `resource` | The request it answers.                                                                                                              |
|                     | `sealed_key`                                                                | The data key sealed under a key derived from the code.                                                                               |
|                     | `expires_at`                                                                | When.                                                                                                                                |
| `grants`            | `id`, `account_id`, `client_id`, `scope`                                    | A connected assistant and what it may do.                                                                                            |
|                     | `sealed_key`                                                                | The data key sealed under the grant key, which only the tokens contain.                                                              |
|                     | `refresh_hash`, `previous_refresh_hash`, `spent_refresh`                    | SHA-256 of the current, the just-replaced and the last ten spent refresh tokens.                                                     |
|                     | `refreshed_at`, `created_at`, `last_used_at`                                | When.                                                                                                                                |
| `access_tokens`     | `token_hash`, `grant_id`, `expires_at`                                      | SHA-256 of each live access token. An hour.                                                                                          |
| `activity`          | `id`, `account_id`, `grant_id`, `tool`, `changed`, `at`                     | Which tool an assistant used, whether it changed a plan, and when. The last 200.                                                     |
| `rate_limits`       | `key`, `window_start`, `count`                                              | HMAC of what is counted (an address, a network, a connection), a window, a count. Kept a day.                                        |
| `schema_migrations` | `name`, `applied_at`                                                        | Which migrations ran.                                                                                                                |

Expired codes, sessions, tokens and counters are swept as requests pass.
Deleting the account deletes every row that names it, at once; nothing is kept
and there are no backups of the database beyond what Supabase keeps for
disaster recovery, which ages out.

## Running it

The service is `packages/service`: one web-standard request handler, built
with esbuild into a single Vercel function by `tools/vercel-output.mjs`, next
to the static site, so `/api`, `/mcp`, `/oauth` and the OAuth metadata are
served from `outlive.diy` itself. If Vercel ever ignored that output, it would
serve the static site as before and the account would be missing, never the
other way round.

| Setting                                         | Where       | What                                                 |
| ----------------------------------------------- | ----------- | ---------------------------------------------------- |
| `PUBLIC_ORIGIN`                                 | Vercel      | `https://outlive.diy`.                               |
| `DATABASE_URL`                                  | Vercel      | `outlive_app` through Supabase's transaction pooler. |
| `EMAIL_INDEX_KEY`                               | Vercel      | 32 bytes, base64url. Keep an offline copy.           |
| `CODE_SECRET`                                   | Vercel      | At least 48 characters.                              |
| `RESEND_API_KEY`, `MAIL_FROM`                   | Vercel      | A sending key limited to outlive.diy.                |
| `DATABASE_URL_ADMIN`, `OUTLIVE_APP_DB_PASSWORD` | `.env` only | For `src/setup-db.ts`.                               |

`node --env-file=../../.env --experimental-strip-types src/setup-db.ts` in
`packages/service` makes the `outlive` schema (which Supabase's public API
does not expose), applies migrations, and gives `outlive_app` only what it
needs there. Under `make dev`, the service runs against PGlite in `.local/`
and writes mail to `.local/mail`, with no secrets.

Anybody can run their own: the service needs Node and Postgres, and nothing
in it is specific to outlive.diy's deployment but the settings above.
