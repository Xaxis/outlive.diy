# Account and assistants

The optional account: mailed-code sign-in, plans kept sealed under a data key the service never holds, OAuth for assistants, and the MCP server they call. Design and every stored column: `docs/accounts.md`.

<!-- covers: view:#/account, page:/connect, export:@outlive/service, export:@outlive/service/protocol, api:service: /api account API, api:service: /mcp, api:service: OAuth endpoints, command:make setup-db, command:tools/vercel-output.mjs -->

## Sub-features

- sign-in (`packages/service/src/server/auth.ts`): eight-digit code, HMAC'd, bound to the asking browser's cookie, five tries, ten minutes, 1.2 s floor, same answer for any address; device cookie gives a known browser its own allowance; session cookie `__Host-outlive_session`.
- account API (`server/account.ts`): key adoption by `key_check`, sealed plans with optimistic versions and the last twenty kept (25 MB and 600 writes an hour per account), adding a browser by a stretched code, passkeys (the data key sealed under a WebAuthn PRF secret; `protocol/passkey.ts`), sessions, disconnecting assistants, start the key over, delete.
- OAuth (`server/oauth.ts`): metadata, DCR and pinned client documents, consent at `/connect/` (approve carries the data key, sealed under the code, then under a grant key only the tokens contain), token exchange with PKCE, rotating refresh with reuse detection, revoke.
- MCP (`server/mcp/`): about 22 tools over the engine, plan resources, four prompts; read-only connections see no writing tools. `review_plan` and `what_if` carry an MCP Apps drawing (`ui://outlive/picture.html`, source `apps/web/mcp-view/view.ts`, built by `tools/mcp-view.mjs` into `server/mcp/view.generated.ts`; data in the result's `_meta['outlive/picture']`).
- browser (`apps/web/lib/account/`): `client.ts` is the only file that calls `/api`; `account.ts` seals, syncs both ways, keeps a conflicting local edit as "(edited here)", refuses an older copy than it has seen, and announces an assistant's change as one undoable step; `passkey.ts` makes a passkey and asks it for its PRF secret. No request at all until a browser has signed in.
- pages: `#/account` (sign in: "Send me a code" is always pressable, and with no address it says "Type the address the code should go to." and asks nothing; connect, plans kept, assistants and their activity, browsers and passkeys, what is kept, sign out, delete; "Open with a passkey" on a browser without the key) and `/connect/` (consent).
- deploy: `tools/vercel-output.mjs` writes Vercel's Build Output (static site plus `api/service.func`); `make setup-db` migrates Supabase as `postgres` and limits `outlive_app`.

## How to reach it

- `make dev` runs the app and the service (PGlite in `.local/pglite`, mail written to `.local/mail`). Or by hand: `PORT=4762 PUBLIC_ORIGIN=http://localhost:4761 node --experimental-strip-types packages/service/src/dev.ts` and `ACCOUNT_PORT=4762 npx next dev -p 4761` in `apps/web`.
- `/app/#/account`; `/connect/?response_type=code&client_id=…` (an assistant sends you there); `/mcp`; `/.well-known/oauth-authorization-server`.

## How to check it

Static: `make test-service` (sign-in, account, passkeys, OAuth, every MCP tool through the SDK client, the database-reveals-nothing guarantee, schema against `docs/accounts.md`, and `abuse.test.ts`: browser-launcher redirects refused, one caller cannot use up shared limits, wrong guesses refused before they are checked, a forged refresh token ends nothing, the account quota); `make test-web` (`AccountView.test.tsx`: no request without an account; `lib/account/account.test.ts`: an older copy is not opened); `make no-network`.

Passkeys, runtime: Chromium's virtual authenticator over CDP (`WebAuthn.enable`, then `WebAuthn.addVirtualAuthenticator` with `protocol: 'ctap2'`, `ctap2Version: 'ctap2_1'`, `transport: 'internal'`, `hasResidentKey`, `hasUserVerification`, `isUserVerified`, `hasPrf: true`, `automaticPresenceSimulation`). Sign in, Keep in account, press Add a passkey ("Added…" status); then clear cookies and local storage, reload, sign in again (wait out "Try again in N seconds" if the same network asked a code under thirty seconds ago), press Open with a passkey: the account turns ready and the kept plan arrives with "came from your account". Remove it (`exact: true` on the Remove button) and the list empties.

The drawing, runtime: build a host from the reference bridge (`npm i @modelcontextprotocol/ext-apps@2 @modelcontextprotocol/client@2 zod@4` in scratch; `AppBridge` + `PostMessageTransport`, `new AppBridge(client, info, { openLinks: {}, serverTools: {}, logging: {} }, { hostContext: { theme } })`, set `onsizechange`, `onopenlink`, and on `oninitialized` call `review_plan` and `sendToolResult`), bundle it with esbuild into a page, and give it a token from the flow below with the MCP URL of the service itself (`http://127.0.0.1:4762/mcp`; `next dev` answers `/mcp` with a redirect a cross-origin fetch will not follow). Put the resource's HTML in an `iframe sandbox="allow-scripts"` via `srcdoc` after `bridge.connect`. Proves it when: the frame shows "Today, nothing wrong" with each wallet's verdict, boxes in six columns, a button per place, device, key and person, and the situations; pressing a box redraws "Without <it>" with the box marked "taken away"; a situation sets `aria-current`; Put everything back returns to today; Open in outlive.diy reaches `onopenlink` with `https://outlive.diy/app/#/map`; axe inside the frame is clean. CI covers the message conversation in `apps/web/mcp-view/view.test.ts`, and `make mcp-view-check` that the served page is built from the source.

Runtime, the whole flow in Chromium against `make dev` style servers: open an example, `#/account`, type an address, read the code from the newest file in `.local/mail`, sign in, Keep in account; register a client (`POST /oauth/register` with a loopback redirect), open `/connect/?…` and press Connect; trade the code at `/oauth/token`; call `review_plan` and `add_to_plan` with the MCP SDK client; focus the page.

Proves it when: the consent page names the destination from the return address; the redirect carries `code`, the same `state` and `iss`; `review_plan` answers with the plan's real counts; after focus a toast reads "<assistant> changed <plan>" with the errand and Undo, the new place is in `#/design/locations`, and the assistant is listed on `#/account`; no console errors.

Deployed: `curl https://outlive.diy/api/health` is `{"ok":true}` (it reads the database), the metadata answers, and `POST /mcp` without a token is 401 with `resource_metadata` in `WWW-Authenticate`.
