# What this program assumes

This is the honest version of "is it safe to use". It is written so that a
reader can check each claim against the source rather than take it on trust.

## What the application can do

It runs entirely in the browser tab. It reads and writes one origin's local
storage, reads files the user picks, and writes files the user saves. That is
the complete list of its capabilities.

It can make two kinds of request that carry any of a plan, each only when the
reader asks, and the site loads one script that counts visits. The deployed
`Content-Security-Policy` sets
`connect-src https://outlive.diy/api/ https://api.anthropic.com https://overlook.technology/e`,
so every request to anywhere else is refused by the browser regardless of what
the code asks for.

The first is the reader's own account, if they make one. A plan they choose to
keep in it is sealed in the browser (AES-256-GCM under the account's data key)
before it is sent to this site's `/api/`, and the service cannot open it: the
data key is kept in the reader's browsers and inside the tokens of the
assistants they approve, never in the service's database. A browser that never
signed in never makes this request. `docs/accounts.md` says exactly what the
service keeps, what it can see while an assistant is working, and what a copy
of its database would and would not reveal.

The second request that carries a plan is asking Claude, which happens only after the
reader has entered their own Anthropic key and pressed a button that says
Claude; it carries the plan's structure and findings with every `notes` field
removed, and the whole payload goes through the key-material guard first, so a
refused string means nothing is sent.

The visit counter is Overlook, the site owner's own analytics, loaded from
`https://overlook.technology/s.js` by one tag in `apps/web/app/layout.tsx`. It
posts to `https://overlook.technology/e` and may load
`https://overlook.technology/v.js` to report Web Vitals. What it sends:

- the page's origin and path. Its query is cut to `utm_*`, `ref` and `source`,
  which the app never uses, and its fragment is dropped. Every view of the app
  and everything a view names lives in the fragment, so the path is `/`,
  `/app/` or `/terms/`, or whatever somebody typed into the address bar, and
  never any part of a plan;
- the referring page, which this site's own `Referrer-Policy: no-referrer`
  keeps from naming one of its own pages;
- whether the device has a touch screen, how long the page was in view and how
  far it was scrolled, and the Web Vitals of the load.

From the request itself, Overlook's server makes a daily anonymous visitor
hash out of a salt, the IP address and the user agent, and stores the hash but
never the address or the user agent; it reads the country, region and city
from its host's edge headers, and the browser, system and kind of device from
the user agent. The counter sets no cookie and stores nothing on the device except
an `ov_ignore` flag in local storage when somebody opts out with
`?ov_ignore=1`, which the file view lists and "Erase everything" removes. It
stays quiet under automation and on `localhost`.

It is told not to report links or downloads (`data-outbound="false"`), it is
not told that the app routes by hash, so the fragment never leaves, and the app
sends it no custom events. `tools/check-no-network.mjs` runs in CI and fails
the build if the Anthropic SDK is imported anywhere but
`apps/web/lib/ai/client.ts`, if any other source acquires a way to make a
request, if the counter's tag gains a way to be told more or a second one
appears, or if the deployed policy allows anything beyond `api.anthropic.com`
and the counter's three URLs.

The copy `make offline` builds has no counter. Opened from a disk, it makes no
request at all.

The key is held in memory, or in this origin's local storage if the reader ticks
"remember", and never in the plan store, the plan file or undo history. Erasing
local data erases it.

The page is a static export. The one back end beside it is the account
service, which a browser reaches only after signing in, which holds sealed
plans it cannot open, and whose every table and column `docs/accounts.md`
lists. The copy `make offline` builds has no account and makes no request.

Three honest caveats about the policy, because a claim nobody can check is not
worth making:

- `script-src` includes `'unsafe-inline'`. It has to: the framework inlines its
  own bootstrap data into the document, and a static export cannot carry a
  nonce. What that costs is real, and larger since Claude was added: the lines
  that prevent data leaving (`img-src 'self' data:`, `form-action 'none'`) hold
  regardless of what script runs, but `connect-src` now allows
  `api.anthropic.com`, and a script that got into the page could use that host
  to carry a plan out under an attacker's own key, for instance by uploading it
  to their account. Under the old policy even an injected script had no way
  out, and now it would have one. `connect-src` also allows
  `overlook.technology/e`, but what lands there is readable only by this site's
  owner, so an injected script could leak a plan to the owner that way and not
  to itself.
- The counter's script is code from a second origin running with this page's
  privileges, so it can read what the page can, local storage and the plan in
  it included, and the account's data key beside it. It does not: what it reads and sends is listed above, and its
  source is the owner's own. But it is served from `overlook.technology`, not
  from this repository, and a change there reaches this page without a change
  here. Trusting this site already means trusting its owner's code; the counter
  means trusting a second deployment of it. The policy names its two scripts by
  path, so nothing else from that host can run. If you would rather extend no
  trust beyond this repository, use the copy `make offline` builds, or block
  `overlook.technology` in your browser: the app works the same without it.
- Content-Security-Policy does not restrict ordinary navigation. It stops a
  request, a form post and a beacon; it does not stop a link. The protection
  here is that there is no code that would follow one, and the repository check
  fails if a link to an unlisted host appears in the source.

## Your account, and the assistants you connect

All of it is in `docs/accounts.md`; the short version:

- A copy of the service's database, alone or with every secret it is deployed
  with, opens no plan and names no address. The guarantee test in
  `packages/service/src/server/mcp.test.ts` dumps every row after a full
  session and fails if anything readable appears.
- The service opens a plan in memory while an assistant you connected is
  calling it with a token, and at no other time. Somebody who could change the
  code the service runs could record a key during such a call; the code is in
  this repository and the deployment is built from it.
- An assistant you connect, and the company that runs it, can read the plans in
  your account for as long as it stays connected, and sees what the tools
  return. It cannot see your email address. Disconnect it to end that.
- Your browser holds the data key beside the plans, so anybody who can read
  this origin's local storage can read both, as they already could the plans.
- The drawing an assistant's app shows beside an answer is a page from this
  repository running in that app's sandboxed frame. It is given the answer the
  tool already returned and sends nothing anywhere but back to that app.
- A passkey you add can open the data key on any device your passkey manager
  syncs it to. Somebody who can both unlock that passkey and sign in to your
  email can open your plans; either alone cannot. Remove a passkey on the
  account page and its sealed copy of the key is deleted.
- A self-hosted copy (`docs/self-hosting.md`) is run by whoever its pages name,
  on their server. Its database is held to the same guarantee, but its
  operator chooses the code it serves, so a copy is exactly as trustworthy as
  they are. Its site can be compared byte for byte with a build of the commit
  it claims (`tools/selfhost-compare.mjs`); its server cannot be seen from
  outside. It has no visit counter, and its policy allows its own `/api/` and
  Anthropic and nothing else.

## What it will not accept

The model has no field capable of holding a secret. `packages/core/src/model/types.ts`
is the whole vocabulary: keys, devices, locations, wallets, people, backups and
verifications, described by role and by shape.

`packages/core/src/guard/guard.ts` inspects every free-text value and refuses:

- runs of BIP-39 wordlist words (see the two thresholds documented in the file)
- extended keys, public or private, in any of the common prefixes
- WIF private keys, mainnet and testnet
- bech32 addresses
- output descriptors
- hexadecimal strings of 32 characters or more, which is the entropy behind a
  twelve word seed and not only the twenty four word one
- PEM private key blocks

It warns, without blocking, about email addresses, phone numbers, street
addresses, coordinates, URLs and derivation paths. Those are not key material,
but they are the kind of personal detail this model is designed not to hold.
The warnings are shown beside the field, because a note that is computed and
never displayed is not a note.

A plan file is inspected the same way at the moment it is opened, so a file
carrying key material is refused at the door rather than loaded and silently
written back to local storage. A file carrying personal detail is opened, and
what was in it is said then, which is the only moment the reader is looking at
that file.

## What it does not protect against

**The machine.** If the computer running the browser is compromised, everything
on the screen is compromised. This program cannot help with that, and the
memory-only storage mode exists so that a user on a machine they do not trust
can at least decline to leave anything behind.

**The browser profile.** In the default mode the plan is in local storage, and
anybody with that browser profile can read it. The plan holds no secrets, but it
does describe the shape of a custody setup, which is worth something to an
attacker who already knows who you are.

**Someone reading over your shoulder.** Site labels are roles, and the notes
fields are yours to fill in; nothing stops a user writing something they should
not, beyond the guard and the copy asking them not to.

**Being wrong.** The engine reasons about what it was told. It cannot see the
backups, cannot verify a claim, and only knows the failure modes it has rules
for. A plan with no findings is a plan this program could not find a problem
with.

## What it deliberately does not know

Fees, transaction construction, address reuse, network privacy and anything
on-chain. Device-specific facts, unless the user loads their own dated vendor
file. Law, beyond modelling probate as a delay and jurisdiction as a grouping.

## A browser's own agent

The app registers WebMCP tools, so an AI agent built into the reader's browser
can read the plan's structure and findings and make the same edits a person
can. The tools make no request and the policy is unchanged, but whatever the
agent reads, it may send to its own model provider. That is a decision the
reader makes by turning the agent on, and it is outside what this page can
constrain. The tools refuse key material in their inputs like any field, never
expose the Claude key, and never record that a check was done unless the
reader says so.

## Third parties

One at runtime for every visitor, and it is the site owner's own: the visit
counter at `overlook.technology`, described above, which never sees a plan.
Anthropic is reached only when the reader asks Claude with their own key. For
a reader who makes an account, three more: Vercel runs the service, Supabase
hosts its database (us-east-1) and holds only what `docs/accounts.md` lists,
and Resend delivers the sign-in code and keeps its own record of that
delivery, address included. An assistant the reader connects is run by
whoever runs it, under their terms. Two typefaces are
checked into the repository and served from this origin. At build time the project depends on npm packages, listed in
`yarn.lock` and pinned by `--frozen-lockfile`, and the BIP-39 wordlist is
generated from `@scure/bip39` and verified against the canonical hash before it
is written.
