# Documents

The build runbook, recovery routes and successor letter, on screen and on paper.

<!-- covers: view:#/letter, view:#/recovery, view:#/runbook -->

## Sub-features

- runbook: a one-line count of steps and gates, "The gates" as a tinted block whose rows jump to their steps, a sticky phase rail naming the next step (its segments named in full but "Tell people" and "Upkeep", which wrap rather than cut off), each phase one divided list with gates marked "gate", "Mark phase done".
- recovery: a chart of every route against the stated tolerance, bars against a dashed line at the stated tolerance that runs up to its name ("you: about a month"), the names column as wide as the longest name needs up to 18rem, the summary saying how many take longer than the tolerance, the hint saying "Press a route" on a touch screen; on a phone each route's verdict sits under its name; click a bar to open the route; step rail; "Draw this world in What if"; "Walk me through it" asks Claude. From 1280px wide the routes are a list (`list "Recovery routes"`, headed "No route" then "Recoverable", each with its count) beside the open one (a region named by its title), which stays in view; a bar in the chart opens its route there and scrolls it into view, and Up and Down move through the list. Narrower, each route opens in place.
- letter: one per successor, containing nothing worth stealing, set as a letter in the serif with plain numbered steps; what it leaves out sits below a rule in the interface face. The last letter prints no blank sheet after it.
- print: every one prints whole, with interactive panels hidden.

- changes to make: the runbook opens with "Changes to make" when an applied fix or adopted draft left errands in `plan.changes`; each ticks off with a date, "Clear the done ones" removes them, and they print.

## How to reach it

- `/app/#/runbook`, `/app/#/recovery`, `/app/#/letter`; each has a Print button.

## How to check it

Static: `make test-web` ("says, by phase, how far the build has got", "opens a route from its bar on the chart", "records a whole runbook phase").

Runtime:

```sh
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/runbook" --do "await p.getByRole('button',{name:/mark phase done/i}).first().click()" --print "p.getByRole('navigation',{name:'Phases'}).getByRole('button').first().getAttribute('aria-label')"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/recovery" --do "await p.getByRole('list',{name:'Recovery routes'}).getByRole('button',{name:/^Signer B is lost/}).click()" --print "p.locator('section[aria-label]').first().getAttribute('aria-label')"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path "/app/#/letter" --do "await p.emulateMedia({media:'print'}); await p.pdf({path:'/tmp/outlive-letter.pdf'})" --print "'pdf written'"
```

Proves it when: the rail reads `Phase 1, Prepare: 3 of 3 done`; the opened route is Signer B's; the PDF opens and reads as a letter with no buttons, drawings or Claude panels on it. Read every printed page.

## Gotchas

- Print is a first-class target: render to PDF and read it after any layout change.
- A recovery route's chart row and list row share a name; tests pick the list row by `aria-expanded`.
