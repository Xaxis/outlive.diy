# Account and assistants

The optional account: mailed-code sign-in, plans kept sealed under a data key the service never holds, OAuth for assistants, and the MCP server they call. Design and every stored column: `docs/accounts.md`.

<!-- covers: view:#/account, page:/connect, export:@outlive/service, export:@outlive/service/protocol, api:service: /api account API, api:service: /mcp, api:service: OAuth endpoints, command:make setup-db, command:tools/vercel-output.mjs -->

## Sub-features

- sign-in (`packages/service/src/server/auth.ts`): eight-digit code, HMAC'd, bound to the asking browser's cookie, five tries, ten minutes, 1.2 s floor, same answer for any address; device cookie gives a known browser its own allowance; session cookie `__Host-outlive_session`.
- account API (`server/account.ts`): key adoption by `key_check`, sealed plans with optimistic versions and the last twenty kept, adding a browser by a stretched code, sessions, disconnecting assistants, start the key over, delete.
- OAuth (`server/oauth.ts`): metadata, DCR and pinned client documents, consent at `/connect/` (approve carries the data key, sealed under the code, then under a grant key only the tokens contain), token exchange with PKCE, rotating refresh with reuse detection, revoke.
- MCP (`server/mcp/`): about 22 tools over the engine, plan resources, four prompts; read-only connections see no writing tools.
- browser (`apps/web/lib/account/`): `client.ts` is the only file that calls `/api`; `account.ts` seals, syncs both ways, keeps a conflicting local edit as "(edited here)", and announces an assistant's change as one undoable step. No request at all until a browser has signed in.
- pages: `#/account` (connect, plans kept, assistants and their activity, browsers, what is kept, sign out, delete) and `/connect/` (consent).
- deploy: `tools/vercel-output.mjs` writes Vercel's Build Output (static site plus `api/service.func`); `make setup-db` migrates Supabase as `postgres` and limits `outlive_app`.

## How to reach it

- `make dev` runs the app and the service (PGlite in `.local/pglite`, mail written to `.local/mail`). Or by hand: `PORT=4762 PUBLIC_ORIGIN=http://localhost:4761 node --experimental-strip-types packages/service/src/dev.ts` and `ACCOUNT_PORT=4762 npx next dev -p 4761` in `apps/web`.
- `/app/#/account`; `/connect/?response_type=code&client_id=…` (an assistant sends you there); `/mcp`; `/.well-known/oauth-authorization-server`.

## How to check it

Static: `make test-service` (sign-in, account, OAuth, every MCP tool through the SDK client, the database-reveals-nothing guarantee, schema against `docs/accounts.md`); `make test-web` (`AccountView.test.tsx`: no request without an account); `make no-network`.

Runtime, the whole flow in Chromium against `make dev` style servers: open an example, `#/account`, type an address, read the code from the newest file in `.local/mail`, sign in, Keep in account; register a client (`POST /oauth/register` with a loopback redirect), open `/connect/?…` and press Connect; trade the code at `/oauth/token`; call `review_plan` and `add_to_plan` with the MCP SDK client; focus the page.

Proves it when: the consent page names the destination from the return address; the redirect carries `code`, the same `state` and `iss`; `review_plan` answers with the plan's real counts; after focus a toast reads "<assistant> changed <plan>" with the errand and Undo, the new place is in `#/design/locations`, and the assistant is listed on `#/account`; no console errors.

Deployed: `curl https://outlive.diy/api/health` is `{"ok":true}` (it reads the database), the metadata answers, and `POST /mcp` without a token is 401 with `resource_metadata` in `WWW-Authenticate`.
