# outlive.diy

A local-only tool for designing and stress-testing a Bitcoin self-custody and
recovery plan.

You describe the _shape_ of a setup: how many keys, what threshold, which
backups sit where, who can reach them. It tells you where that breaks, then
produces the runbook to build it and the recovery route for each way it can
fail.

The name is the requirement. A custody plan has to work when the person who made
it is not available.

**https://outlive.diy**

## It never touches key material

The app reasons about shapes, never about secrets. There is no field anywhere in
it for a seed word, a mnemonic, an extended key, a descriptor, a private key, a
PIN, a passphrase, an address, a balance, or a transaction. Locations and people
are roles: "Site B", "Successor 1".

Every free-text field runs through an input guard that refuses seed words,
extended keys, WIF keys, addresses, descriptors and long hex strings, and tells
you exactly what it recognised and why. The guard is a feature, not a nuisance.

It sends your plan nowhere of its own accord. No fonts from a CDN, no
telemetry, no update check, no error reporting. The two ways your plan can
leave are optional and yours. Enter your own Anthropic API key and you can ask
Claude about your plan: then, and only when you press a button that says
Claude, the plan's structure and findings, with every note removed and checked
by the input guard, go from your browser to `api.anthropic.com`. Or make an
account and keep a plan in it: the plan is sealed in your browser before it
leaves, under a key the service never holds, so outlive.diy stores it without
being able to read it (below, and `docs/accounts.md`).

The site does count visits, with its owner's own privacy-friendly analytics,
[Overlook](https://overlook.technology). Each page loads one script from
`overlook.technology`, which reports the page's address without the part after
the `#`, where the app keeps every view, so it sees which page you opened,
such as `/app/`, and never your plan. It also reports the site you came from, how long the page
was open, how far it was scrolled and how fast it loaded. It sets no cookies
and stores nothing on your device; your IP address is used only to make a daily
anonymous count and is never stored. It is told not to report links you follow
or files you save. To opt out on this site, open any page with `?ov_ignore=1`.
The copy `make offline` builds has no counter at all.

The Content-Security-Policy allows this site's own `/api/` (the account),
`api.anthropic.com`, the counter's two scripts and its one endpoint, and nothing
else, and `make no-network` fails the build if the policy widens, the counter
is told anything more, or any other file gains a way out. A browser that never
signs in to an account never calls it.

If your browser has an AI agent that speaks WebMCP, the app offers it tools:
read the plan, list what is wrong, take things away on the map while you
watch, apply a template or a fix, move a key, change a threshold, undo. They
run in the page on the plan in your browser and make no request. What your
browser's agent does with the answers is between you and whoever makes it.

Your plan lives in your browser, and in files you save yourself.

## What the analysis does

Given a plan, it enumerates and reports:

- **Loss.** Remove any key, device, backup, location or person. Is the threshold
  still reachable, and which wallets survive?
- **Compromise.** The same enumeration from the attacker's side. A written
  backup is a key in their hands; a PIN-locked device is not, until they also
  have you.
- **Correlation.** Keys sharing a vendor, devices sharing an architecture,
  locations in one disaster group, backups one person can reach. Independent
  looking failures that are not.
- **Coercion.** What is reachable in a single session with you cooperating,
  which is what compulsion means.
- **Succession.** Whether the people who outlive you can reach the coins, and
  the other failure nobody talks about: whether they can reach them today.
- **Staleness.** What is believed rather than tested.
- **Time.** How long a recovery that still works actually takes, from the travel
  times, the probate delays and the timelocks already in the plan, measured
  against how long you said you could wait.

Findings are ranked by severity with one concrete remediation each. There is no
score, no grade and no progress bar, because a custody plan that gets a B is not
a thing.

## How you use it

**Build a plan in one screen.** Pick a shape (one key, 2 of 3, 3 of 5, or 2 of 3
with a cosigning service), the places, and click what sits where. The drawing,
the findings and every way it can fail are the real analysis, rerun on every
click. Say whether it is already built, so the runbook starts at proving it
works, and who inherits. Or describe the setup in a sentence and let Claude fill
the builder in.
Every step of describing a plan by hand also starts from a template: a home, a
relative and a second home; three signers from three makers; a key on every
signer with a steel backup; a two of three vault; the standard check schedule.

**Let it find the fixes.** For every finding the engine tries every small change
it knows how to make, runs the whole analysis on each, and offers the ones that
close the finding without opening anything as bad, with a button that makes the
change. The overview leads with the single best next move, or, where no change
wins outright, the trades on offer with what each costs. "Fix all in a draft"
applies them in order to a draft and shows the before and after, with the
change written as errands: take this there, copy that, tell somebody.

**Take things away on the map.** A drawing of the whole plan: wallets, the keys
each threshold needs, every object those keys exist as, the places those
objects sit in, and the people who can open the doors. Click a place, device,
backup or person to take it away and watch every wallet's verdict change;
click again to put it back; take several at once. Every world the engine
enumerates is a strip above it, and a table of every world against every
wallet is on the overview. On a phone, each place, device and person is also a
chip that takes it away.

**Come back and check in.** The plan's card says how many checks are due, and
the check-in takes them one at a time: how to do each in a sentence, then done,
could not, or later. Ticking a gate in the runbook records the same check.

**See it as time.** Each recovery route is a bar on one scale, against the time
you said you could wait. Checks sit on the year ahead, late ones in red.

Then a build runbook with the verification gates called out, a recovery route
for each way it fails with how long each one takes, and a successor letter
containing no secrets. All of it prints properly, because these documents get
stored on paper next to the backups.

## Use it from Claude or ChatGPT

Make an account at **https://outlive.diy/app/#/account** (an email and a code;
the address itself is not kept), keep a plan in it, and add
`https://outlive.diy/mcp` as a connector in Claude, ChatGPT or any MCP client.
The assistant can then review the plan, answer "what if the house burns down
while my sister is abroad", find and apply the fixes the engine has tested,
record checks you tell it you did, and draft the runbook, the recovery routes
and the successor letter, all with the same engine the page uses. Every change
it makes lands in your browser as one step you can undo. Where the assistant's
app supports MCP Apps, the review and every what if come with the drawing the
What if page shows, and pressing a place, a key or a person in it takes it
away.

The account cannot read your plans. They are sealed in your browser under a
key that lives in your browsers and inside the tokens of the assistants you
approve, never in the database. `docs/accounts.md` lists every column the
service stores and what a copy of its database would reveal, and a test fails
if the two ever disagree. The account is optional: everything else works
without it, and the offline copy has none.

## Honest about what it is

It models structure. It does not know your real threat, cannot verify anything
you tell it, and is not advice. A plan that produces no findings here is a plan
this program could not find a problem with, which is a much smaller claim than
it sounds like.

## Layout

```
packages/core/     The model, the analysis engine, the guard, the documents.
                   No React, no DOM, no network. This is the product.
packages/service/  The optional account: sign-in, sealed plans, OAuth and the
                   MCP server, one function beside the static site.
apps/web/          One static page that renders it.
tools/             Repository self-checks.
docs/              The threat model, the plan file format, the rule catalogue.
```

The engine is separate from the interface because the engine is the thing that
has to be right. Everything in `packages/core` is pure and tested;
`make test` is the suite that matters.

## Working on it

```bash
make install
make dev        # the app, with the account service over a local Postgres
make check      # everything CI runs
make test       # both suites: the engine, and the interface driven end to end
make offline    # a copy that opens straight from disk, with no server at all
```

Node 24 or newer, Yarn 1.

## Running it with no server

Each release on GitHub carries the offline copy as an archive, with its
SHA-256. The archive rebuilds to the same bytes from its tag on any machine,
so you can build it yourself and compare before opening it: `make release`,
then `docs/releases.md` says what to compare.

`make offline` builds `apps/web/out` with relative asset paths, so
`apps/web/out/index.html` opens directly in a browser from the filesystem, with
no server of any kind. The planner needs no back end: it is one document, some
JavaScript, and two font files. Only the optional account needs the service.

It is the same app, not a degraded one, less the visit counter and the account. Opened from a
disk it makes no request of any kind and loads with no console errors, which is
checked the same way everything else here is: by opening it and watching.

## Running your own copy

`selfhost/` runs the whole site, account and assistant connector included, at
an address of yours: one image built from this repository with Postgres beside
it, your name on every page that speaks for whoever runs it, and no visit
counter. `cd selfhost && cp example.env .env`, fill it in, then
`docker compose up -d --build`. [`docs/self-hosting.md`](docs/self-hosting.md)
says what you need, what you are trusted with, and how a reader can check that
your copy serves the site its source builds.

## Deploying

A static export and one function on Vercel, configured by `vercel.json` and
`tools/vercel-output.mjs`. A push to `main` deploys production and a pull
request gets a preview; `make deploy` and `make preview` do the same from a
checkout. The DNS records the domain needs, and the response
headers that make the no-network claim enforceable, are in
`docs/deploying.md`.

## Status, and who runs it

outlive.diy is free software, MIT licensed, built and run by Wil Neeley
([@Xaxis](https://github.com/Xaxis)). It is young: started in September 2026,
one maintainer, no outside contributors yet, and no independent review yet.
The planner does everything described above; the account, passkeys and the
assistant connector are new (December 2026). The hosted service is free. What is planned, and what funding would pay for, is in
[`docs/roadmap.md`](docs/roadmap.md).

- Found a way to get key material past the guard, to read a sealed plan, or to
  make the app send something it says it does not? See
  [`SECURITY.md`](SECURITY.md).
- Want to help? [`CONTRIBUTING.md`](CONTRIBUTING.md) says how the project is
  worked on and the two rules every change has to keep.

## Licence

MIT. See `LICENSE`.
