# Deploying

The site is a static export, and beside it one Vercel function: the optional
account service (`packages/service`, `docs/accounts.md`). The build writes
Vercel's Build Output itself (`tools/vercel-output.mjs`): the static site, the
service bundled by esbuild as `functions/api/service.func`, and routes that send
`/api`, `/mcp`, `/oauth` and the OAuth metadata to it. If Vercel ever ignored that
output it would serve `apps/web/out` as before: the site would stand and the
account would answer nothing.

## Vercel

Project `outlive-diy` under the `xaxis-projects` team, configured entirely by
`vercel.json` at the repository root:

```
buildCommand      yarn workspace @outlive/web build && node tools/vercel-output.mjs
installCommand    yarn install --frozen-lockfile
outputDirectory   apps/web/out
framework         null   (it is a static directory, not a Next.js server)
```

The GitHub repository is connected, with `main` as the production branch. A
push to `main` deploys production and a pull request gets its own preview, so
in normal use nobody runs a deploy command at all.

The deploy does not wait for the `check` workflow, because the two run against
the same commit at the same time. A red check on a green deploy means the
commit is live and wrong, and the fix is to push the correction, which is the
same fix as everywhere else on a project with one branch.

From a checkout with `VERCEL_TOKEN` in `.env`, for the times when the
integration is not the right tool:

```bash
make preview   # a preview deployment
make deploy    # production
```

The token stays in `.env` and out of GitHub Actions secrets. Actions has no
reason to deploy now that Vercel does it, and a second copy of a credential is
a second thing to leak.

## DNS

`outlive.diy` is registered at Namecheap and both it and `www` are attached to
the project. The nameservers stay at Namecheap, so the records are set by hand
under **Domain, Advanced DNS**, and these are the ones in place:

| Type  | Host  | Value                                  |
| ----- | ----- | -------------------------------------- |
| A     | `@`   | `216.150.1.1`                          |
| A     | `@`   | `216.150.16.1`                         |
| CNAME | `www` | `99818ac90fed2397.vercel-dns-016.com.` |

Mail for the sign-in code goes through Resend (the owner's third team) from
`signin@outlive.diy`, and needs these, set by `tools/dns/namecheap.mjs`, which
reads what is there and keeps the records above:

| Type  | Host                | Value                                         |
| ----- | ------------------- | --------------------------------------------- |
| TXT   | `resend._domainkey` | the DKIM key Resend gives for the domain      |
| MX    | `send`              | `feedback-smtp.us-east-1.amazonses.com.` (10) |
| TXT   | `send`              | `v=spf1 include:amazonses.com ~all`           |
| CNAME | `rsend`             | `send.forge.rmta.net.`                        |
| TXT   | `@`                 | `v=spf1 -all`                                 |
| TXT   | `_dmarc`            | `v=DMARC1; p=quarantine; adkim=s; aspf=r`     |

Mail for the domain is set to Custom MX with no MX at the apex: outlive.diy
receives no mail, and there were no forwarding rules to lose when Namecheap's
forwarding was switched off (2026-12-09).

## The account service

Production settings are in the Vercel project's production environment
(`PUBLIC_ORIGIN`, `DATABASE_URL`, `EMAIL_INDEX_KEY`, `CODE_SECRET`,
`RESEND_API_KEY`, `MAIL_FROM`), and copies are in `.env`. Preview deployments
have none, so their service answers 503 naming what is missing, which is the
intent: previews never touch the production database.

The database is the Supabase project `outlive` (`vtumucrhpkrahxojhvmw`,
us-east-1). Run `make setup-db` before deploying a change to
`packages/service/migrations/`: it applies migrations as `postgres` through the
session pooler, keeps everything in the `outlive` schema, and gives the
service's `outlive_app` role only what it needs there. The service connects as
`outlive_app` through the transaction pooler, with Supabase's root
certificate pinned in `packages/service/src/server/pg.ts` (valid to
2031-04-26).

Check a deploy of the service with `curl https://outlive.diy/api/health`,
which reads the database, and
`curl https://outlive.diy/.well-known/oauth-authorization-server`.

The parking-page `CNAME www` and the `A @` pointing at `162.255.119.192` have
to go first, or they conflict with these.

`www` is configured in Vercel to redirect to the apex with a 308, so the site
has one address.

## Response headers

Set in `vercel.json`, and the reason the central claim is enforceable rather
than promised:

```
Content-Security-Policy: default-src 'self';
  script-src 'self' 'unsafe-inline' https://overlook.technology/s.js https://overlook.technology/v.js;
  style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self';
  connect-src https://outlive.diy/api/ https://api.anthropic.com https://overlook.technology/e;
  form-action 'none';
  frame-ancestors 'none'; base-uri 'none'; object-src 'none'; manifest-src 'self'
```

`connect-src` is the line that matters: the browser refuses every request the
page could make to anywhere else, whatever the code asks for. It allows three:
the reader's own account, by path, on this site; the reader asking Claude with
their own key; and the visit counter's endpoint. The account's path is
narrower than `'self'`, so the app still cannot request its own pages.
`script-src` names the counter's two scripts by path, so nothing else from
that host can run. What the counter sends, and the caveats, are in
`threat-model.md`, stated rather than glossed.

The generated share card and touch icon are emitted without a file extension by
the framework, so both are given `Content-Type: image/png` explicitly.

## Checking a deploy

```bash
curl -sI https://outlive.diy/ | grep -i content-security-policy
curl -s https://outlive.diy/ | grep -o 'ws_y77tp7lzb4' | head -1
```

Then open the page with the network tab visible and use it. After the initial
load nothing should appear but the counter's `s.js`, its `v.js`, and its short
reports to `overlook.technology/e`, all without the part of the address after
the `#`. That check takes ten seconds and is worth more than this document.
