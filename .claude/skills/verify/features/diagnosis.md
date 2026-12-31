# Diagnosis

What breaks, what to do about it, and the map where things are taken away.

<!-- covers: view:#/findings, view:#/map, view:#/overview, view:#/checkin -->

## Sub-features

- next move: the overview names the single change that closes most without opening anything critical; "Apply this change" applies it; the toast's Undo (or Cmd-Z) undoes, and the toast reads "Closed N." or "Closed N, opened M.".
- overview: the answer first (`region "Where it stands"`): each wallet as it stands as its verdict glyph, name and word from `lib/verdict.ts`, then one sentence naming the worst situation "What breaks it" ranks first and what it does ("If you are compelled, for 8 hours of travel, they can spend Vault and Daily."), how many of the situations tried cost a wallet, and "See it in What if" opening `#/map/<scenario id>`; with none, it says none of the N costs a wallet and what that does not cover. Then the plan as a 3D world (anything pressed opens What if), then your next move, what to deal with first (severity counts and the worst four), "What breaks it" (alarming situations worst first, each wallet's verdict as its glyph, each line opening `#/map/<scenario id>`), where each wallet stands, Ask Claude; checks due and documents beside them.
- checks due: "Checks due" lists never-done checks (plain circle, "not done yet") and late ones (warning, "N days overdue"), each with "Done today". "Fix all in a draft" is hidden when the next-move search finds nothing.
- findings field: under the severity chips on `#/findings`, a ruled table of counts, a column per category and a row per severity, each count a numeral in its severity colour and a dot where there is none (no shaded cells); a cell ("Loss at Critical: 2") narrows to both, a column name to the category, and the line under it says "Showing N of M". On a phone the kinds run down the side.
- findings list: from 1280px wide the list (`list "Findings"`, a heading per severity with its count, each row its title and category) stands beside the open finding (a region named by its title: severity, category, rule id, the situation, then the body below), which stays in view while the list scrolls; the worst is open first, a click opens another, Up and Down move through the list, and `#/findings/<id>` opens that one. Narrower, each finding opens in place. On paper every finding prints open, once, whatever the width.
- fixes: an open finding lists changes found by trying them (`packages/core/src/fixes`), with Apply; records say "Record it".
- fix all in a draft: applies every structural fix to a draft and opens compare.
- finding picture: an open finding draws its world with its subjects tagged "this".
- what if (`#/map`, sidebar "What if"): the plan as a 3D world in WebGL (`components/world/`): each place a plinth, places sharing a disaster group on one base, what is kept there standing on it (signers with lit screens, steel plates, paper), each key floating above its forms and joined to them, the wallets as safes in front, people behind. Situations are a list on the left grouped as on the engine, "As it stands" first, each with every wallet's verdict as its glyph in its colour from `lib/verdict.ts` (no bare colour squares) under a header naming each wallet's column. Above the world, the situation ("n of N · group", the caption, Previous situation / Next situation stepping down the list as shown, Take away / Explain, full screen) and its story from `lib/story.ts` in three beats, side by side when the column is wide: what it took, what it does (`list "What happens to each wallet"`, verdict and why), and the worst finding the engine raised for that situation with "Open the finding" (a single thing taken away by hand uses the findings of the same loss the engine enumerated; where a situation that costs a wallet raised none, the nearest finding about what it took or put in their hands, of the same kind of question, prefaced "No finding of its own. The nearest, about what it took:"). Side by side, the three beats are weighted towards what to do. The world is no taller than 72% of its width on a wide screen (115% on a phone), so a wide plan is not lost in sky. On a phone, where the list and the toggles sit below the world, choosing one scrolls the story into view when it is off screen; "Take something away" lists every place, device, key and person as pressed toggles, the same as clicking the thing in the world; "Take away" / "Explain" sets what a click does; a click on a wallet explains it, and pointing at one lights its keys and their forms and fades every other line. A lost thing sinks and greys, a thing somebody else can reach glows red, a taken-away thing is a ghost, a wallet's light is its verdict and an exposed wallet's door swings open. Drag turns, right drag pans, Ctrl and scroll zooms (plain scroll in full screen); [ and ] step situations. Without WebGL, with the flat preference (the cube button in the top bar), and on paper, the flat diagram stands in. Names in the world never sit on each other (`Labels` in `World.tsx`): wallets crowded together keep their names and show their verdict as the glyph alone; a crowded place drops its second line, then steps down; any other name that lands on one is hidden until the camera moves it clear (pointing at the thing still names it). Check the overview's world at 390 wide: Vault and Daily each with a name and a glyph, no two names overlapping.
- severity in words: every dot that shows a finding's severity has the word beside it (`SeverityWord`, after the title): the overview's "What to deal with first", the next move's closes/opens, a fix's "opens:", the landing's proven fix, the workbench, the device shelf, the node detail, the compare view, the builder, how it reasons.

- check-in: `#/checkin` walks `checksDue` (scheduled checks that are late, plus every check a staleness rule says was never done) one at a time as one list: the check in hand is open with its three answers, answered ones say what was recorded, the rest wait below (no progress bar). Done today records it, Could not do it records nothing and is listed at the end, Later skips; focus moves to the next check's name. Landing plan cards show "N checks due" with Check in. A runbook gate is the same record: ticking it records its check, and a recorded check shows the gate done.

## How to reach it

- `/app/#/overview`, `/app/#/findings`, `/app/#/findings/<finding id>`, `/app/#/map`, `/app/#/map/<scenario id>`.

## How to check it

Static: `make test-web` ("the next move", "fixing a finding", "the map, as one instrument", "stepping through worlds", "a finding and its picture", "the findings on a wide screen"); `make test-core` (`fixes/fixes.test.ts`).

Runtime:

```sh
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/overview" --do "await p.getByRole('button',{name:/apply this change/i}).click()" --print "p.getByText(/^Closed \\d+\\.( |$)/).count()"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/findings" --do "await p.getByRole('button',{name:/Vault has only one copy/}).click(); await p.getByRole('button',{name:/^apply$/i}).first().click()" --print "p.getByText(/Vault has only one copy/).count()"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/map" --do "await p.getByRole('group',{name:'Take something away'}).getByRole('button',{name:'Site A'}).click()" --print "p.getByRole('list',{name:/what happens to each wallet/i}).innerText()"
```

Proves it when: the first prints `1` (the toast reads "Closed N." with an Undo button); the second prints `0`; the third shows Vault and Daily `unspendable` and the outside-requests line is `[]`.

Check-in, one recorded and one refused:

```sh
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/checkin" --do "await p.getByRole('button',{name:'Done today'}).click(); await p.getByRole('button',{name:'Could not do it'}).click(); while (await p.getByRole('button',{name:'Later'}).count()) await p.getByRole('button',{name:'Later'}).click()" --print "p.getByText(/recorded as done today/).innerText()"
```

Proves it when: it prints `1 recorded as done today, 1 could not be done, N left for later.` and outside requests are `[]`.

## Gotchas

- The next move and fix searches run hundreds of analyses; they start after a paint and show "Trying…" first. Wait for the button.
- The map composer's `onChange` runs from an effect; pass it something stable or every render clears the knockouts.
- The map's height is bounded by the drawing; the page reserves its scrollbar gutter, or height and width chase each other.
