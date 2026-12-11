# Roadmap

What outlive.diy is for: helping somebody holding their own bitcoin find out,
before it matters, whether their plan survives losing a key, a house, a
person, or themselves, and leaving documents a successor can follow. Every
item here serves that, and none of them weakens either of the two rules in
`CONTRIBUTING.md`.

## What exists (December 2026)

- **The engine** (`packages/core`): a custody model with no field for key
  material; 67 rules across loss, compromise, coercion, succession, structure
  and staleness; every failure situation enumerated and evaluated by one
  function; recovery timing measured only from what the plan records; fixes
  found by trying them against the whole analysis. About 330 tests of its
  own, including ten thousand generated mnemonics the guard must refuse, and
  about 290 more across the account service and the interface.
- **The planner** (`apps/web`): a guided description of a plan; a 3D world of
  it in which anything can be taken away to see what survives; findings worst
  first; a build runbook, recovery routes and a successor letter that print
  properly. It runs entirely in the browser, and as a single file from a disk.
- **Assistants.** Ask Claude about a plan with your own key; tools for an AI
  agent built into the browser (WebMCP); and, through an optional account, a
  remote MCP connector for Claude, ChatGPT and any MCP client, whose every
  answer is the engine's. In apps that support MCP Apps the review and every
  what if come with the What if drawing, and pressing a box in it takes that
  thing away.
- **The account** (`packages/service`): sign-in by mailed code with the address
  kept only as a keyed hash, plans sealed in the browser under a key the
  service never holds, and a published list of every stored column with a test
  that keeps it true (`docs/accounts.md`). A passkey (iCloud Keychain, Google
  Password Manager, Windows Hello, a security key) opens the account in a new
  browser through WebAuthn's PRF extension, and the service still never holds
  the key.
- **Releases you can check.** The offline copy is published as an archive
  that rebuilds to the same SHA-256 from its tag on any machine
  (`docs/releases.md`).
- **A self-hosting kit** (`docs/self-hosting.md`): one image that serves the
  site and the account service from the operator's own address, with
  Postgres beside it in a compose file, their name on every page that speaks
  for whoever runs it, and no visit counter. Every push builds the image,
  signs in, keeps a sealed plan, connects an assistant to it, and compares
  the site the image serves with a build of the same commit made outside it.

## Next, in order

1. **Wallet policies in, keys out.** Read a wallet's shape (thresholds,
   timelocks, which keys are in which path) from a miniscript policy or a
   coordinator's export with every key stripped, refusing anything that still
   carries key material, so describing a Liana, Nunchuk, Sparrow or Keeper
   setup takes a paste rather than seven steps.
2. **A successor's reading.** A version of the plan for the person who
   inherits it: what exists, what to do first, what never to do, in order and
   on paper, with no account and nothing to install.
3. **Translations,** starting with Spanish and Portuguese, with every finding's
   wording still from one source.
4. **An independent review** of the input guard, the sealing format and the
   account service, published with the fixes it leads to.
5. **Signed releases.** Releases already rebuild byte for byte from their tag
   (`docs/releases.md`); a signature would let somebody who does not build
   check that a release came from this repository's owner. The same
   signature would cover the self-hosting image.

## How it is paid for

The planner, the offline copy and all source code are free software under the
MIT license. The hosted account is free today. Grants, donations and sponsors
would pay for the items above, an independent review first among them, and for
the time to keep the engine's rules current as wallets and devices change.
