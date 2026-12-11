# Running your own copy

outlive.diy's planner needs no server at all (`make offline`). The account
does: it is what lets a plan follow its reader to another browser, and what an
assistant such as Claude or ChatGPT connects to. This kit runs the whole site,
account included, on a machine of yours, at an address of yours, for people
who would rather their account lived with somebody they chose: a collaborative
custody company and its clients, an estate lawyer, a family, a meetup, or one
person on their own.

It is the same code outlive.diy runs, built for your address. Three things
differ, and the build checks each of them:

- Every page that speaks for whoever runs the service (the terms, the landing
  page, the account and consent pages) says "This copy is run by" you, not by
  outlive.diy, and names how to reach you if you give a way.
- It has no visit counter. The count outlive.diy keeps is of visits to
  outlive.diy, and it is not told about yours.
- Its policy lets the page reach your own `/api/` and Anthropic (only when a
  reader asks Claude with their own key) and nothing else.

It also asks search engines not to index it, so a search for outlive.diy finds
outlive.diy and not your copy.

## What you need

- A machine with Docker and its compose plugin.
- An address readers will use, such as `https://plans.example.org`, with
  something in front that serves it over https. Passkeys and the sign-in cookie
  need a secure page; only `localhost` is secure without it.
- A way to send the sign-in code: a [Resend](https://resend.com) account with
  your domain verified there and a key for it, or, if you are the only reader,
  nothing, with codes written to a folder you read yourself.

## Running it

```sh
git clone https://github.com/Xaxis/outlive.diy && cd outlive.diy/selfhost
cp example.env .env
```

Fill in `.env`. Each setting is explained there; the secrets are made with the
commands beside them:

| Setting                       | What it is                                                                                                       |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_ORIGIN`               | The address readers type, with no path. The site is built for it.                                                |
| `OPERATOR_NAME`               | Who runs this copy, as readers should see it.                                                                    |
| `OPERATOR_CONTACT`            | Optional: an email address or an https address.                                                                  |
| `POSTGRES_PASSWORD`           | The database's password. Letters and digits, as it goes in a URL.                                                |
| `EMAIL_INDEX_KEY`             | Keys the hash each email address is kept as. Lose it and nobody can sign in to an existing account: keep a copy. |
| `CODE_SECRET`                 | Keys the hash a sign-in code is kept as, and signs the browser cookie.                                           |
| `RESEND_API_KEY`, `MAIL_FROM` | Your Resend key, and an address on the domain you verified there.                                                |
| `MAIL_DIR=/mail`              | Instead of Resend: codes are written to files in the container.                                                  |
| `TRUST_PROXY=1`               | Your https proxy adds the reader's address to `X-Forwarded-For`. Leave it `0` with nothing in front.             |
| `OUTLIVE_COMMIT`              | Optional: the commit you build from, so your build can be compared (below).                                      |

Then build and start it:

```sh
docker compose up -d --build
curl -s http://127.0.0.1:8080/api/health     # {"ok":true}
```

The copy listens on `127.0.0.1:8080`, for the proxy in front of it. With
[Caddy](https://caddyserver.com), which fetches the certificate itself, the
whole of its configuration is:

```
plans.example.org {
	reverse_proxy 127.0.0.1:8080
}
```

With `MAIL_DIR=/mail`, read a code with
`docker compose exec app sh -c 'tail -n 20 /mail/*'`.

Assistants connect to `https://plans.example.org/mcp`, exactly as they connect
to outlive.diy's, and send their reader to your consent page.

To update, `git pull` and `docker compose up -d --build` again. Changes to the
database are applied when the service starts. Back up the `db` volume as you
would any Postgres, and `.env` with it: a database without its
`EMAIL_INDEX_KEY` lets nobody sign in.

The copy refuses to start, and says why, rather than half work: a setting
missing, a site built for a different `PUBLIC_ORIGIN` than it is run with, or a
Resend key with no `MAIL_FROM`.

## What you can see, and what you are trusted with

Your database holds exactly what [`docs/accounts.md`](accounts.md) lists for
outlive.diy, and the same guarantee holds: the database, with every secret in
`.env`, opens no plan and names no address. The server logs no request.

That guarantee is about the code as it is in this repository. You run the
code, so you could change it: a page that sent a reader's key somewhere, or a
service that kept the plans it opens in memory while an assistant is working.
A reader cannot see the server's code from outside. **A self-hosted copy is
exactly as trustworthy as whoever runs it**, which is the same thing true of
outlive.diy and its owner. Say who you are, and why you run it, where your
readers will read it.

What you see in the ordinary course of things, beyond what the database holds:

- Each address a code is sent to passes through the service, and through
  Resend if you use it, which keeps its own record of the delivery.
- Your proxy may log addresses and paths. The paths are `/`, `/app/`,
  `/terms/` and the API's; a plan never appears in one.
- While an assistant your reader connected is working, the service holds that
  reader's plans in memory, as outlive.diy's does.

## Checking a copy

A reader, or you, can check that a copy serves the site its source builds.
The site is built deterministically, so the same commit with the same settings
gives the same bytes on any machine:

```sh
git checkout <commit>
yarn install --frozen-lockfile
OUTLIVE_COMMIT=<commit> PUBLIC_ORIGIN=https://plans.example.org \
  OPERATOR_NAME="Example Co" OPERATOR_CONTACT=help@example.org make selfhost
node tools/selfhost-compare.mjs --origin https://plans.example.org
```

The last line asks the copy for every file of that build and says which differ.
That covers the pages and every script the browser runs, which is where the
data key is made and plans are sealed. It cannot cover the server, which only
its operator can show you. CI builds the image on every push and runs exactly
this comparison against it, after `tools/selfhost-smoke.mjs` has signed in,
kept a sealed plan, connected an assistant and read the plan back through it.

## What this kit does not do

It does not fetch updates, report errors, or tell outlive.diy that it exists.
It does not give you an administration page: the accounts are your readers',
and there is nothing in them you could read. It is not reviewed by anybody but
this project yet (`SECURITY.md` says what has been).
