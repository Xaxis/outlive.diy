# Shell

Three documents joined by page loads: the landing page, the app, the terms; plus the palette, the offline copy, the visit counter and the network check.

<!-- covers: command:make no-network, command:make offline, page:/, page:/app, page:/terms, shortcut:Cmd-K palette -->

## Sub-features

- landing: `/` is always the landing page; with plans stored it lists them under "Your plans" with a Continue button each.
- landing playground (`components/landing/Playground.tsx`): the first screen. On a wide screen, the reader's half on the left (the heading, "Your keys" as One key / 2 of 3 / 3 of 5, "Where each key and its backup live" as a table of keys against Home, Relative's house, Bank box and Second home whose cells are buttons named "Key B at Home", "After you" as Nobody is told / Someone inherits, then a link to "every option in the builder" (`#/build`), "Open this plan" and "Describe one by hand", then "Kept one before? Open a plan file" as a quiet line, and the two promises) and the plan as a WebGL world filling the right half, held in view. Over the world: a story card (situation "n of N · group", its name and question, Previous situation / Next situation / play-pause buttons, then three beats from `lib/story.ts` revealed one after another: "What it took" (or "What they can reach"), "What it does" (`list "Each wallet"`, each wallet's verdict and why), "What to do" (the worst finding the engine raised for that scenario with "Open this plan at this finding"; where it raised none and a wallet pays, the nearest finding about what it took, said as the nearest; otherwise what one more loss would cost)); the critical and high counts (xl only); and an outcome grid (`group "What if"`): a column per situation the engine enumerates for that plan (Now, then Lost: each place with a key and the whole area; Broken into: Home; After you; Forced: within the engine's hours), a row per wallet, each cell the verdict glyph on its tint, a key of the verdicts used under it. Each column is a button named by the world ("Home gone"). It steps every 6.5s with a bar under the column showing the wait, stops on any touch, and keeps still under reduced motion. The camera frames the plan in the band the card and the grid leave uncovered (`components/world/useCovered.ts`, the world's `inset`), so nothing of the plan sits behind either; on a laptop-height screen (the `short` variant: 64rem wide and at most 60rem tall) the card widens and puts each beat's name beside it, and between 1024 and 1279 wide it leaves the remedy and the question to the finding. Check at 1024x768, 1366x768 and 1440x900 with "3 of 5": every place, key and wallet visible below the card. With the flat preference (the cube in the top bar) the card, the flat drawing (filling the height between) and the grid stand one under another, so nothing covers the drawing. "Open this plan" adds exactly that plan (places named Home, Bank box...) and opens the overview. On a phone: heading, the world, the grid (wallet names held at its left as it scrolls), the story card, then the controls.
- landing guard demo (`components/landing/GuardDemo.tsx`): "Try to give it a seed phrase.": a field checked by `inspect` as you type, with buttons that make up a seed phrase or an extended key on the spot and one that writes a description; refused shows "Refused." with the guard's reason and what to write instead, a description shows "Accepted.".
- landing proof: "It says what to change, and proves it first": the example's worst finding (severity, category, title, each wallet in its situation), its best structural fix from `fixesFor` with what it closes and opens, and each wallet in the same situation afterwards. Found by `lib/proven-fix.ts` when the page is built (`app/page.tsx` passes it to `Landing`), never in the browser.
- landing below the picture: the first lines of the worked example's runbook, recovery route and successor letter, written by `buildRunbook`, `recoveryRoutes` and `lettersFor` on the page and set as the tops of printed sheets (square corners, the plan's name as a running head, the letter in the serif, the runbook's steps as tick boxes), then the three worked examples as cards with their key, place and critical counts from `analyze`.
- look: paper by day and green-black by night, following the system until the sun or moon button in the top bar picks one; that button and the command palette's "Switch to the dark theme" both repaint at once through `applyTheme` in `lib/store.ts`. Headings in Newsreader, the rest in Inter, both self-hosted (`make fonts-check`). Inside the app a part of a page is a `Section` (a rule above it, `components/ui/Surface.tsx`) rather than a bordered panel, its heading carries its first sentence of explanation as a line under it with the rest behind "More", and repeated things (findings, runbook steps per phase, recovery routes, `ItemList`) are one framed list divided by hairlines. Severity counts are a line of text, not pills; no sparkle or wand icons. Proves it when: a screenshot in each theme shows the serif headings, the overview has no box around "What to deal with first" or "What breaks it", each runbook phase is one list, and pressing the button flips `data-theme` on `<html>` without a reload.
- worked examples: opening one from `/` loads `/app/#/findings` with that plan.
- legacy links: `/#/view` forwards to `/app/#/view`, on load and on a later hash change.
- app: `/app/` draws nothing until storage is read; with no plan it shows the start screen.
- home: the logo loads `/`.
- sidebar: three groups, Your plan (Overview, Describe), What could go wrong (What if, Findings with a count, Compare plans), Put it to work (Build runbook, Do the checks with the number due, Recovery routes, Successor letter); How it reasons, Your plan file and the terms at its foot.
- terms: `/terms/`, linked from the landing footer, the sidebar and the scope notice.
- palette: Cmd-K or Ctrl-K opens "Go to" and "Do" (build a new plan, save, print, undo, switch theme); words must begin words; equal matches rank findings by severity; Enter goes.
- phones: no page is wider than a 360px screen (`document.documentElement.scrollWidth` at most the viewport, the scrollbar gutter aside): the plan switcher stops at 7.5rem and Save drops its word below 380px; a grid that is one column on a phone names it (`grid-cols-[minmax(0,1fr)]`), because an implicit column grows to its widest line.
- toasts: a change that is one undo step shows Undo in its toast; a toast clears when the view changes; the phone drawer closes on Escape and on any route change.
- no-overwrite: any store action that writes reads storage first, so the landing page cannot replace saved plans.
- offline: `make offline` output opens from disk and works end to end. `make release` packs it into `dist/release/outlive-diy-offline-<tag or commit>.tar.gz` with `SHA256SUMS` (`tools/release.mjs`); the build id is the commit (`next.config.ts`), so two builds of one commit, even from a worktree at another path with its own `yarn install --frozen-lockfile`, print the same SHA-256. Proves it when: both builds print the same line, and the unpacked archive opens from `file://` with no request off the disk.
- visit counter: every hosted document loads Overlook's `https://overlook.technology/s.js` (`data-site="ws_y77tp7lzb4"`, `data-outbound="false"`, no `data-hash`) from `app/layout.tsx` after hydration; it reports the path and never the fragment, so `/app/` and never a view. Quiet under automation and on localhost, so a driver sees only `GET overlook.technology/s.js`. Left out of `make offline`.
- no-network: `make no-network` allows the SDK in one file, the counter's one tag in `app/layout.tsx` with its attributes pinned, no `data-ov-*` or `window.ov` anywhere, and in the policy only `api.anthropic.com` and the counter's `s.js`, `v.js` and `/e`.

## How to reach it

- `http://localhost:$PORT/`, `/app/`, `/terms/`; logo; Cmd-K inside `/app/`.
- `make offline` then `apps/web/out/index.html` from disk.

## How to check it

Static: `make test-web` (`components/shell/App.test.tsx`: "the way home", "the terms", "going anywhere by name"; `ViewBoundary.test.tsx`); `make no-network`.

Runtime:

```sh
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "Two of three, three sites" --path / --print "(await p.getByText('Your plans').count()) + ' ' + (await p.getByRole('link',{name:'Open your plan'}).count())"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --path "/#/map" --print "p.url()"
PW=/tmp/outlive-pw node .claude/skills/verify/scripts/drive.mjs --base http://localhost:$PORT --example "One signer, one backup" --path "/app/#/overview" --do "await p.keyboard.press('Control+k'); await p.keyboard.type('site a opened'); await p.keyboard.press('Enter')" --print "p.url()"
curl -sI https://outlive.diy/ | grep -io "connect-src[^;]*"
curl -s https://outlive.diy/ | grep -o 'ws_y77tp7lzb4' | head -1
make offline && grep -rl 'overlook.technology/s.js' apps/web/out | wc -l
make offline && PW=/tmp/outlive-pw node -e "const {chromium}=require('/tmp/outlive-pw/node_modules/playwright');(async()=>{const b=await chromium.launch();const p=await b.newPage();const bad=[];p.on('requestfailed',r=>bad.push(r.url()));await p.goto('file://'+process.cwd()+'/apps/web/out/index.html');await p.locator('main ul button').nth(1).click();await p.waitForTimeout(2000);console.log(p.url().split('/out/')[1],bad);await b.close()})()"
```

Proves it when: the first prints `1 1`; the second prints a URL ending `/app/#/map`; the third ends `/app/#/map/location-compromised%3Aloc_home`; the first curl prints `connect-src https://api.anthropic.com https://overlook.technology/e` and the second `ws_y77tp7lzb4`; the offline grep prints `0`; the offline run prints `app/index.html#/findings []`. Every driver line shows `outside requests: []`, and against a built or deployed site `counter:` lists `GET overlook.technology/s.js` once per document load and nothing else.

The counter's reports themselves, against production without sending one (each is answered in the browser, so Overlook's numbers stay clean), and with the plan nowhere in them: drive `https://outlive.diy/app/` with `--disable-blink-features=AutomationControlled`, `page.route('https://overlook.technology/e', r => r.fulfill({status: 202}))`, open an example, move between views and save to a file, then check every posted body's `u` is `https://outlive.diy/` or `https://outlive.diy/app/` and that none carries `#`, a plan id or a label. To see a real report land, run Overlook's own `site-check.mjs outlive` from the Overlook checkout.

## Gotchas

- The counter is not in the dev server's way: on localhost it loads and sends nothing.
- Headless Chromium can be served Vercel's bot challenge for `s.js`, which the browser then refuses (`net::ERR_BLOCKED_BY_ORB`) and the counter never runs. To see its reports, run the browser headed under `xvfb-run -a`.
- Navigation between documents is a real page load; the framework's client-side navigation would fetch and the policy forbids it. Use `lib/site.ts` and plain anchors.
- Hosted links are absolute and offline ones relative; `tools/relative-assets.mjs` rewrites them and copies `_next` into `app/` and `terms/`.
- In jsdom tests the page lives at `/app/` (see `test/setup.ts`); cross-document navigation is asserted by `href` or a stubbed `location.assign`, because jsdom cannot load pages.
