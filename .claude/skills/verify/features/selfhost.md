# Selfhost

A self-hosted copy: the site built for an operator's origin with their name on it and no visit counter, and one Node server serving it and the account service from that origin.

<!-- covers: command:make selfhost -->

## Sub-features

- build: `make selfhost` (`tools/selfhost-output.mjs`) needs `PUBLIC_ORIGIN` and `OPERATOR_NAME` (`OPERATOR_CONTACT`, `OUTLIVE_COMMIT` optional), refuses `https://outlive.diy`, builds the site with `NEXT_PUBLIC_OPERATOR_*` and `NEXT_TELEMETRY_DISABLED=1`, fails if any page names `overlook.technology` or the terms lack "This copy is run by", and writes `dist/selfhost/{server.mjs,build.json,site,migrations}`.
- server: `packages/service/src/selfhost.ts` refuses to start on a missing setting, a `PUBLIC_ORIGIN` other than the one built for, or `RESEND_API_KEY` without `MAIL_FROM`; migrates (retrying 30s), then serves through `server/site.ts`: vercel.json's headers with the policy's connect-src rewritten to `<origin>/api/ https://api.anthropic.com`, HSTS only on https and without preload, folders redirected to their slash, `404.html` for anything missing, nothing outside `site/`, and forwarding headers set from the socket (or the last `X-Forwarded-For` hop with `TRUST_PROXY=1`), never from the client. No request is logged.
- operator wording: `apps/web/lib/operator.ts` and `components/shell/OperatorNote.tsx` on the terms, landing footer, account page and consent page; the terms swap "Counting visits" for "Who runs this copy"; the file view and the account's host sentence drop the counter and outlive.diy's hosts; robots disallow everything. With no operator the pages read exactly as outlive.diy's.
- mail: names the copy's host (`siteName`), by Resend or into `MAIL_DIR`.
- image: `Dockerfile` (multi-stage, Node from `.nvmrc`, non-root, healthcheck on `/api/health`) and `selfhost/compose.yaml` with Postgres 17 and `selfhost/example.env`.
- CI: the `selfhost` job in `.github/workflows/check.yml` builds the image with compose, runs `tools/selfhost-smoke.mjs`, then builds the same commit outside the image and runs `tools/selfhost-compare.mjs` against it.

## How to reach it

- `PUBLIC_ORIGIN=http://localhost:8091 OPERATOR_NAME='Example Co' OPERATOR_CONTACT=help@example.org make selfhost`
- A Postgres: no container runtime here, so a scratch one outside the checkout: `npm i embedded-postgres@17.12.0-beta.19` in the scratchpad, run its `scripts/hydrate-symlinks.js`, `initdb -D data -U outlive --pwfile=pw.txt -A scram-sha-256`, `pg_ctl -D data -o "-p 54329 -k <dir> -c listen_addresses=127.0.0.1" start`.
- `cd dist/selfhost && PUBLIC_ORIGIN=http://localhost:8091 PORT=8091 DATABASE_URL=postgres://outlive:<pw>@127.0.0.1:54329/postgres EMAIL_INDEX_KEY=<32 bytes base64url> CODE_SECRET=<48+ chars> MAIL_DIR=<dir> node server.mjs`

## How to check it

- `node tools/selfhost-smoke.mjs --origin http://localhost:8091 --base http://127.0.0.1:8091 --operator 'Example Co' --mail-dir <dir>`. Proves it when: it ends "Every check passed." (49 checks: headers and policy, no counter on any page, operator wording, robots, redirects, 404, path traversal, script caching, sign-in by mailed code, a key adopted, OAuth metadata, a 401 that names the metadata, a full OAuth dance, MCP initialize and tools, create_plan, the plan opened and resealed by the browser and read back by the assistant, the drawing's link, account deletion). With `--operator` wrong it must fail the terms check.
- `node tools/selfhost-compare.mjs --origin http://localhost:8091 --base http://127.0.0.1:8091 --dir <a separate build>`. Proves it when: "All N files ... are the bytes this source builds"; a changed file in `--dir` is named as differing.
- Drive `/`, `/terms/`, `/app/#/file` (after opening a worked example) and `/app/#/account` in a browser: each says "This copy is run by Example Co, not by outlive.diy" (the file view instead shows `connect-src http://localhost:8091/api/ https://api.anthropic.com`), none mentions a visit counter, Vercel or Supabase, and the outside-requests line is `[]`.
- `make no-network` runs `selfHostedPolicy` on a sample origin; break the counter filter in `server/site.ts` and it must fail.
- The image itself only in CI (no container runtime on this machine): the `selfhost` job's run must be green.

## Gotchas

- `apps/web/out` is the self-hosted variant after `make selfhost`; run `make build` before anything that expects outlive.diy's own site.
- Postgres on a compose network needs `sslmode=disable` in `DATABASE_URL`; anything else that is not localhost is verified against `DATABASE_CA` or Supabase's root.
- A node_modules-free run of the smoke and compare tools needs Node 23.6 or newer: they import the browser's own sealing code as TypeScript.
