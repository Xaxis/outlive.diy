# outlive.diy

A local-only planner for Bitcoin self-custody and recovery. Site at
**outlive.diy**, deployed on Vercel as a static export. The GitHub repo is
`Xaxis/outlive.diy` and the local checkout is `~/Projects/outlive.diy`.

Stack: Yarn 1 workspaces monorepo, Next.js 16 App Router, React 19, Tailwind v4,
TypeScript 5.9, Vitest. Everything runs through `make`.

## The two rules everything else follows from

**1. It never touches key material.** There is no field in the model for a seed
word, mnemonic, extended key, descriptor, private key, PIN, passphrase, address,
balance or transaction, and there must never be one. Locations and people are
roles, never names. Every free-text field goes through `packages/core/src/guard`,
and so does every plan file at the moment it is opened.

**2. It sends a plan nowhere the reader did not ask, nowhere it can be read
by anyone they did not choose, and nothing else leaves but an anonymous visit
count.** No fonts from a content network, no telemetry, no error reporting, no
update check, and no analytics but that count. There are exactly three ways
out and each is fenced:

- The reader's own account, which they sign in to with a mailed code
  (`docs/accounts.md`). A plan they choose to keep in it is sealed in their
  browser under the account's data key before it leaves, and the service
  stores it without being able to open it: the data key lives in their
  browsers and inside the tokens of the assistants they approve, and is kept
  only sealed under secrets the service never sees (a passkey's PRF output, a
  code carried between browsers), never readable in the database. That request lives in `apps/web/lib/account/client.ts`, to this
  site's own `/api/` by relative path, and a browser that never signed in never
  makes it. The service keeps an email only as a keyed hash, and sends one
  thing out, the sign-in code, through Resend, from
  `packages/service/src/server/mail.ts`.

- Asking Claude, which the reader turns on with their own Anthropic key. It
  sends the plan's structure and findings, notes removed and guarded, from their
  browser to `api.anthropic.com` and nowhere else, only when they press a button
  that says Claude. That request lives in `apps/web/lib/ai/client.ts` and
  nowhere else. The key is never part of the plan store, the plan file or undo
  history.
- The visit counter: Overlook, the owner's own analytics, at
  `overlook.technology`. The owner chose to count visits and to say so
  everywhere the site used to promise no analytics. It is one `<Script>` in
  `apps/web/app/layout.tsx` loading `https://overlook.technology/s.js`, which
  may load `/v.js` for Web Vitals and posts to `/e`, and that is all it may ever
  be. It sends the page's origin and path, the referrer, engaged time, scroll
  depth and Web Vitals; it sets no cookie and stores nothing but an `ov_ignore`
  flag when a visitor opts out with `?ov_ignore=1`. It must never be told
  anything about a plan, so: keep `data-outbound="false"` (a link or download it
  reported could carry plan content), never add `data-hash` (it would send the
  fragment, where every view and what it names lives) or `data-api`, never add a
  `data-ov-event` attribute or a `window.ov` call (an event is a way to hand it
  content), and never put any part of a plan in a path, which it sends as it is,
  or in a `utm_*`, `ref` or `source` query parameter, the ones it keeps. Its
  script runs with the page's privileges, so it could read local storage if it
  were ever changed to; `docs/threat-model.md` says so, and it is one reason the
  `make offline` copy leaves it out and makes no request at all. The privacy
  wording on the landing page, the file view, the terms, the README and the
  threat model says exactly this, and changes with it.

`make no-network` fails the build if the SDK is imported by any other file, if
any other source gains a way to reach the network, if the account client names
a host or calls anything but its typed `/api/` path, if the service fetches
anything but Resend from its mail file, if the counter's tag changes any of the
above or a second one appears, or if the deployed `Content-Security-Policy`
allows anything beyond `https://outlive.diy/api/`, `api.anthropic.com` and the
counter's three URLs. This is also why each document is one route with fragment
routing: navigation between prerendered pages would need `connect-src 'self'`,
and a view in the path would be a view the counter hears.

If a change would weaken either of these, it is wrong even if the feature is
good.

## Layout

```
packages/core/     The model, the analysis engine, the guard, the documents.
                   No React, no DOM, no I/O, no network. This is the product.
packages/service/  The optional account: mailed-code sign-in, sealed plans,
                   OAuth and the MCP server assistants connect to. Its
                   protocol/ folder is the sealing format the browser shares.
apps/web/          One static page that renders it.
tools/             Repository self-checks and generated data.
docs/              Threat model, plan file format, vendor data format.
```

Inside the engine, `analysis/availability.ts` answers the one question, and
`graph.ts`, `timing.ts` and `implications.ts` ask it in different shapes: what
depends on what, how long getting there takes, and whether the answers on the
purpose page match what was actually built.

The engine is a separate package because the part that has to be right is the
part that reasons, and it is only testable if nothing else is bolted to it.
`make test` is the suite that matters.

## Commands

```bash
make check       # everything CI runs
make check-fast  # the same without the site build
make dev         # the app, locally
make test        # both suites
make test-core   # the engine's alone
```

Neither suite can see the interface. `docs/checking-the-interface.md` says how
to point a browser at it, which is how the defects that mattered were found.

## Things that will bite you

**Four documents, joined by page loads.** `/` is always the landing page,
listing whatever plans this browser holds; `/app/` is the application, every
view a fragment of it; `/terms/` is the terms; `/connect/` is the consent page
an assistant sends the reader to, which is OAuth's authorisation endpoint and
a page of this site because approving needs the data key in this browser. Links between them are plain
anchors and `lib/site.ts`, never the framework's client-side navigation, which
would fetch. Hosted links are absolute so server and browser render the same
thing; `make offline` rewrites them relative and gives each nested document its
own `_next`, because chunks loaded later resolve against the document's own
folder. The landing page can start a plan, so every store action that writes
hydrates first: writing before reading would save a file holding only the new
plan. Old `/#/view` links forward to `/app/#/view`.

**A fix is found by trying it, never by reasoning about it.**
`packages/core/src/fixes` proposes every small concrete change, runs `analyze`
on each, and offers only those that close the finding without opening anything
as severe. That is what makes "this closes three findings" a fact rather than a
claim. Structural changes can be applied in bulk to a draft; a record of
something done in the world ("I restored this backup today") is offered one at
a time and never made on the reader's behalf.

**A change is shown as errands.** `diff/actions.ts` turns the difference
between two plans into what somebody would go and do: take this there, copy
that, tell somebody. The comparison and the next move both use it. It invents
nothing: every sentence is a field that differs, in words, and a record of a
check is marked as a record rather than an errand. Applying a change or
adopting a draft appends its errands to `plan.changes`, measured from the plan
being replaced so a draft's own history is not counted twice; the runbook,
the overview, the landing card and the check-in show the open ones, because a
fix applied in one click is the plan running ahead of the world.

**A fix that eases counts, and a wallet that waits is still a wallet.** A
change can leave a finding standing at a lower severity: keeping most of the
balance in a deep vault that opens after 90 days leaves "this can be emptied
in a session" true of the small wallet that is left. `tryFix` reports these as
`shifts` and counts them in its gain, and raising anything to critical counts
as opening one. Adding that fix exposed that the loss rules asked only whether
a wallet could be spent today, which a wallet whose every route is timelocked
never can, so a fire behind one went unreported and the deep vault looked as
if it survived what the vault did not, and every other view painted it as
lost today. `evaluateWallet` now answers such a wallet after its wait when you
or your successor are asking, with `waitDays` saying how long, and asks
somebody else about now, because an owner who can move the coins while the
lock runs is the point of one. A deliberate wait is S020's to state; L009 does
not count it again against the tolerance. And a chain of changes is applied as the plan it produced, never
by replaying each: a change that creates keys gives them new ids on replay,
and the next change then names keys that do not exist.

**The account holds nothing it can open, and says exactly what it holds.**
Each account's data key is made in a browser and kept there and, sealed under
a grant key written only into an assistant's tokens, in the grant row, and
sealed under a passkey's PRF secret in the passkey row; the database alone, or
with every deployed secret, opens nothing. The service verifies nothing a
passkey says, because nothing it holds depends on it. A plan is sealed
with the account, plan and version bound in, so the service cannot replay an
old copy as new. `protocol/holdings.ts` is the list of what is kept, in the
words the account and consent pages show, and `schema.test.ts` fails if a
table or column exists that it and `docs/accounts.md` do not name. The
`mcp.test.ts` guarantee test dumps every row after a full sign-in, sync and
assistant session and fails if the address, a plan's name, a label, the code,
a token or a key appears anywhere in it. Sign-in follows Overhead's codes
(hashed, bound to the asking browser, five tries, ten minutes, the same answer
for known and unknown addresses) and OAuth and MCP follow Overlook's; change
them there first, or say here why outlive differs. Signing out never sends
`Clear-Site-Data`: the plans in local storage are the reader's.

**Assistants get the engine's answers, and change plans the way the page
does.** `packages/service/src/server/mcp/tools.ts` reasons about nothing:
every tool calls the same core functions a view calls. Every text an assistant
passes goes through the guard; a changed plan is checked whole as an opened
file is, records its errands, is saved as a new version, and arrives in the
browser as one undoable step whose toast names the assistant. A record of
something done in the world (a check, a ticked errand, a record fix) needs the
assistant to say the reader told it so. A read-only connection is not offered
the tools that write. All four tool hints are always set: ChatGPT treats a
missing `readOnlyHint` as a write.

**The picture inside a conversation is the What if page's.** `review_plan`
and `what_if` carry `_meta.ui.resourceUri` (MCP Apps), and a host that
supports it shows `ui://outlive/picture.html` beside the answer: the flat
diagram from the same `buildGraph` and the same `layoutGraph`, each wallet's
verdict, and a button for everything that can be taken away. Pressing one asks
the host to call `what_if`, so every answer drawn is the engine's. The drawing's
data rides in the result's `_meta` under `outlive/picture`, which hosts give the
page and not the model. The page is `apps/web/mcp-view/view.ts`, built by
`tools/mcp-view.mjs` into `packages/service/src/server/mcp/view.generated.ts`;
run `make mcp-view` after changing it, and `make mcp-view-check` fails when the
checked-in page is stale. It makes no request: it posts only to its host.

**A self-hosted copy is the same code with its operator's name on it.**
`docs/self-hosting.md`: `tools/selfhost-output.mjs` builds the site for the
operator's origin with `OPERATOR_NAME` written in (`lib/operator.ts`, which
every page that speaks for whoever runs the service asks, so a copy never says
outlive.diy runs it and never describes a counter it does not have) and no
visit counter, and bundles `packages/service/src/selfhost.ts`, which serves the
site and the service from one origin through `server/site.ts` with
vercel.json's headers, the policy rewritten to the copy's own `/api/`. `make
no-network` runs that rewrite and fails if it allows anything but the copy's
`/api/` and Anthropic. The Dockerfile and `selfhost/compose.yaml` run it; CI
builds the image, drives it with `tools/selfhost-smoke.mjs`, and compares what
it serves with an outside build (`tools/selfhost-compare.mjs`). Keep outlive.diy's
own build reading exactly as it did: with no operator, nothing changes.

**The service is one function beside the static site.** `tools/vercel-output.mjs`
writes Vercel's Build Output: `apps/web/out` as static files and the service,
bundled by esbuild, as `api/service.func`, with `/api`, `/mcp`, `/oauth` and
the OAuth metadata routed to it and vercel.json's headers turned into routes
exactly as Vercel's own build turns them. If that output were ever ignored,
Vercel would serve `apps/web/out` as before: the site stands and the account
is missing, never the reverse. PGlite must never reach the bundle (the script
fails if it does), and `next dev` reaches the service's own dev server through
rewrites that exist only in development.

**Templates only add.** `model/presets.ts` and the builder's `planFromShape`
never replace or delete what a plan holds, use roles for every name, and are
tested to leave a whole, guard-clean plan. A preset that needs something first
says what instead of doing half of it.

**A short choice is a row of buttons.** `Select` renders up to five short
options as buttons, with "not recorded" as a button of its own, and a longer
list as a dropdown. Do not wrap it back into a dropdown for one field: seeing
every option is the point.

**Every analysis is one question in a different world.** `analysis/availability.ts`
answers "given who can reach what, can this wallet be spent". Loss, compromise,
succession and coercion are all that function with a different `World`. Do not
add a second evaluator: a planner that says a setup survives a fire and also that
it does not is worse than one that says nothing.

**Unknowns resolve in the direction of the question.** A location that is not
recorded counts as reachable when asking whether _you_ can recover, and not
reachable when asking whether somebody standing in one specific room can spend.
That asymmetry is deliberate and lives in `World.unknownPlacementReachable`.

**A multisig wallet needs its descriptor, not just its threshold.** `configAvailable`
gates every multisig spend. This is the most common way a well-built setup turns
out to be unrecoverable, and removing that gate would make the tool cheerful and
wrong.

**A key somebody else holds signs because they cooperate.** Collaborative
custody is a company holding one key of a quorum: they sign with their own key,
on their own device, behind their own door, and none of that is in the plan or
should be. `heldBy` with no recorded device or backup is a third route,
`'holder'`, and not a key with nothing behind it. Treating it as the latter made
a working 2-of-3 read as unspendable today. The rules about what a key exists as
stay quiet for a held key too: "write Key C down on a durable medium" is advice
the customer cannot follow and that would defeat the arrangement if they could.
`S025` says the thing that is true instead, which is that the redundancy behind
it is invisible from here.

**A passphrase gates both routes, device and backup.** Memorised, it does not
survive the user. Written beside the seed, it changes nothing. Both are rules.

**The guard's seed-word rule has two thresholds and both matter.** Eight or more
consecutive BIP-39 words is refused whatever they are; three to seven is refused
unless every word is in `AMBIENT_VOCABULARY`. BIP-39 is drawn from common
English, so the literal three-word rule refuses "steel plate, safe" and trains
users to work around the guard. The test suite proves ten thousand generated
mnemonics are still refused, and that the program's own prose passes.

**A seed has three other written forms and the guard knows all of them.** Four
letters to a word, which is how a metal plate is stamped and is unambiguous
because BIP-39 guarantees it; wordlist positions as numbers; and the raw
entropy in hexadecimal, where the threshold is 32 characters and not 64 because
128 bits is the commonest seed there is. The four-letter pass is deliberately
separate from the whole-word pass and fires only at the hard length: a prefix is
a far weaker signal, and "week", "plan" and "read" are all of them.

**The guard stops a careless paste, not a determined author.** Words run
together, a filler word between each one, three-letter abbreviations and base64
all get past it, and no pattern rule closes that. Say so when describing it. The
claim it earns is that key material cannot be stored here by accident.

**A field that saves as you type commits the longest thing the guard allowed.**
So part of a seed lands while the rest is still being typed. Two things keep
that window small and both are load-bearing: the four-letter rule fires after
four pieces of nonsense rather than after twelve words, and `GuardedInput` puts
the stored value back to where the typing started when a refused field is left.
Do not make a threshold laxer without checking what a field would then hold
half way through.

**Do not populate `vendors/`.** Device facts rot. The shipped vendor data is
empty on purpose, the engine runs identically without it, and anything it does
say is rendered as a dated claim from a file the user loaded rather than as a
conclusion.

**The picture and the list are the same answer.** `analysis/graph.ts` turns the
plan into nodes and edges and evaluates every one of them with the predicates
exported from `availability.ts`, never with its own. A diagram that says a
backup is in reach while the finding beside it says the opposite is worse than
no diagram. The layout arithmetic lives in `apps/web/lib/graph-layout.ts`
instead, because where a box goes on a screen is not a question about custody.

**The diagram's colours invert with the actor.** Asked whether you can recover,
an unreachable box is the failure. Asked what somebody standing in one room can
take, a reachable box is the failure, and painting their empty hands red tells
the reader that good news is bad. Same rule as `World.unknownPlacementReachable`,
applied to paint.

**What if is the diagnosis, not a picture of it.** A click on a thing takes it
away and a second click puts it back; several can be gone at once, and every
wallet's verdict sits above the world so the answer is where the click was.
The situations the engine enumerates are a list beside the world, grouped as
the engine groups them, and the same list of things to take away is a row of
toggles under it, so a keyboard has every action a pointer has. Knockouts
compose on top of the chosen situation through `without`, never through a
second evaluator. There used to be a stress test page listing every world
without drawing any of them, then a strip of chips over a drawing with two
click modes, a wallet picker and rows of buttons that came and went above
it. The composer's `onChange` runs from an
effect: pass it something stable, or every render wipes the knockouts.

**A box moves up and down its column and never out of it.** The column a box
sits in is information: wallets, what they need, keys, the material a key exists
as, places, people. Across that boundary a box would state something false, and
a drawing that can be rearranged into a lie is worse than one that cannot be
rearranged at all. Within a column it says nothing false, and it is how a reader
untangles one corner of a plan with forty keys in it, so dragging and alt with
an arrow key both do it. The arrangement lives in the component and not in the
plan file: where a box sits on a screen is not a fact about custody, and a plan
handed to somebody else should arrive in the order the layout argues for.

**A verdict is painted from one table.** The world's safes, the verdicts
above it, the situation list, the overview's "What breaks it", the wallet
standing, the compare diff and the landing page all show survives, no spare,
unspendable or theirs to spend, and all of them take the word, the glyph and
the colour from `apps/web/lib/verdict.ts`. "What breaks it" is an index into
What if and not a second answer: every line is a scenario the engine
enumerated, and clicking one draws it. A summary that computed its own
verdicts would be the second evaluator the engine exists to prevent.

**The plan is a world, and it says only what the engine says.** The What if
page draws the plan in WebGL (`components/world/`, three.js through React Three
Fiber): each place a plinth, places that fail together on one base, what is kept
there standing on it in a shape that says what it is, each key floating above
its forms, the wallets as safes in front and the people behind.
`lib/world-layout.ts` decides every position from `buildGraph` and is tested;
every state is a node's own `available` and every wallet's light is its verdict
from `lib/verdict.ts`, so the world cannot disagree with the findings. A lost
thing sinks and greys, a thing somebody else can reach glows red, and an exposed
safe's door swings open, the same inversion as the colours. The canvas is a
picture: every action in it has a button beside it ("Take something away"),
which is what keyboards, screen readers, the browser's agent and the tests use,
and without WebGL, with the flat preference, and on paper the flat diagram
stands in. The renderer is its own chunk, loaded only where a world is shown,
and nothing it uses may fetch: the lighting is `RoomEnvironment`, built in code,
and the names are page text laid over the canvas, not fonts loaded into it.

**Depth is real or it is not there.** The world is WebGL with a camera, light
and shadow; every other picture is flat and says so. Tipping flat cards back
with CSS transforms was tried for every picture and read as skewed rather than
solid, and it was removed. Anything that differs between the world and the
diagram is chosen by one preference (`lib/depth.ts`), never per picture.

**Motion is news, not decoration.** A box pulses once when a new world flips
its answer, a thing in the world sinks or lights when its answer changes, and
light flows towards a wallet only along dependencies that hold. Nothing else
moves. Reduced motion removes the
movement and leaves the colour and dashes, which carry the same news.

**Every recovery is measured against what the purpose page was told.** The
chart on the recovery page draws each route on one scale with the stated
tolerance through all of them. A route with no recovery gets no bar, because a
bar of any length says it ends, and a floor is marked as one.

**There is one place a plan is described, and it is guided.** `lib/sections.ts`
holds the seven steps with one purpose sentence and one done rule each, and
`views/DesignView.tsx` is the only screen that renders them. There used to be a
tabbed editor and a guided route over the same seven editors, with two sets of
section blurbs that had drifted apart, and a reader whose first decision was
which door to use. Guidance is not a mode: every section says why it is being
asked before the fields and what the answer did to the analysis after them.

**Every answer on the purpose page has to change something visible.**
`analysis/implications.ts` pairs each one with the thing in the plan it governs
and measures: the horizon against the media the keys are written on, the
tolerance against how long the slowest surviving recovery really takes. Those
four questions were number fields with help text, answered with round numbers
nobody meant, and the rest of the analysis was then measured against them. An
option that states what it commits you to is answered on purpose.

**`analysis/timing.ts` invents nothing.** Travel, probate and timelocks all come
from fields the user filled in. Anything not recorded is reported in `unknowns`
and contributes zero, so the figure is a floor and says so. A recovery estimate
that quietly fills in its own blanks is worse than no estimate. Each unknown
carries the `Ref` whose own record would answer it, so the interface offers the
field rather than only naming the gap; a `null` subject means the model has no
field for it and the wording says so instead of promising one.

**A rule that is right in its headline can be wrong in a subset.** S012 said a
device holding two keys made the path "really 1-of-1", which is true when the
device holds the whole threshold and false when it holds part of it: two of five
on one device is 2-of-4, not 1-of-1. The severity now depends on which it is.
When adding a rule, ask what it says about the case just inside its condition.

**And a remediation can create another rule's finding.** X001 advised a
timelocked path as "the only route to the balance", which is exactly what S020
warns against. The examples exercise 26 of the 65 rules, so most remediations
had never been read beside each other.

**Every rule has to have had its sentence read.** `shapes.fixture.ts` keeps the
plan shapes, each the smallest mutation that makes a family of rules speak, and
`self-check.test.ts` asserts that between them and the examples every rule
fires. Every sentence they produce goes through the guard and through a
pluralisation check, one shape at a time and then in all seven hundred pairs,
because nothing goes wrong one thing at a time. That found five sentences this
program's own guard refused and three that disagreed with their own number, all
in rules no example exercises. Add a rule, add a shape: the assertion will tell
you. A mutation must be a no-op when the thing it changes is absent, or the
pairs cannot compose.

**Findings never carry a score.** No grade, no percentage, no progress bar to
secure. A number is read as a target and gets optimised. What the user's stated
concerns change is the _order_ findings are read in, never whether they appear.

**Print is a first-class target.** The runbook, the recovery routes and the
successor letter get stored on paper next to the backups, because a recovery
document that only exists on the machine you have lost is not one. Render them
to PDF and read them before changing their layout.

**Nothing is encoded in colour alone.** Severity is named as well as coloured,
in-text links are underlined, and every step of the text ramp clears 4.5:1
against every ground it sits on. `apps/web/lib/palette.test.ts` enforces the
last of those; the other two need a person.

**An empty plan is not a clean bill of health.** Every derived view says so
explicitly, in the same words, because silence from a program that has been
given nothing reads as reassurance on a tool whose job is to be unflattering.

**Nor is a half-built one.** The drawing starts at the wallets and walks down,
so a key no spend path uses is not in it, and nor is the device or place or
person behind that key. That is correct and it is also how five described
things produce a two-box picture, which reads as lost data. `buildGraph`
returns `omitted` and the drawing says what it left out. `S024` says the same
thing as a finding, because a key nothing can spend with is the one case every
other structure rule is silent about.

**Move between views by assigning the fragment, never `history.pushState`.**
Next patches pushState and replays each call as a transition of its own
router; two in quick succession left the app drawing the first view with the
second in the address bar. `setFragment` in `lib/router.ts` is the one way.

**A browser's own agent drives the page with the reader's hands.**
`lib/agent/tools.ts` registers WebMCP tools (`document.modelContext`, or
`navigator.modelContext` in older builds) so an AI agent built into the
reader's browser can read the plan, list findings and worlds, take things away
on the map, and apply templates, fixes, placements and thresholds. They run in
the page and send nothing anywhere, so the policy does not change. Every string
an agent passes goes through the guard; every change is one undo step and a
toast that begins "Assistant:"; a fix that records something done in the world
is applied only when the reader says they did it. No tool reaches the Claude
key or the Claude request. What the agent does with an answer is the browser's
business, and the terms say so.

**A check is one record.** `checksDue` lists the scheduled checks that are
late and every check a staleness rule says was never done, whether or not
anybody scheduled it; the overview, the landing cards and the check-in all read
it. A runbook gate names the check it is (`RunbookStep.records`): ticking it
records that check, and a check recorded anywhere shows the gate as passed.
The runbook and the checks used to be two stores, and a restored backup ticked
in one read as never restored in the other.

**Runbook progress lives in the plan file,** not in browser storage. Building one
of these takes weeks; "half done, and here is which half" is state worth saving
and handing over.

## Style

Second person, imperative in procedures. Direct and unhyped. Sentence case
headings. No em dashes, no emoji. Comments explain _why_, especially where a
non-obvious constraint drove the design; the code already says what.

The interface never congratulates the user. A plan with no findings means this
program could not find a problem, which is a much smaller claim than it sounds
like, and the copy says so.

## Environment

`.env` at the repository root, never committed, documented by `.env.example`. It
holds the site URL, a Vercel CLI token, and the account service's database
connection, secrets and mail key, which are also set in Vercel's production
environment. The browser application reads no environment variables at
runtime; the service reads only the ones `packages/service/src/server/env.ts`
lists, and answers 503 naming any that is missing.
