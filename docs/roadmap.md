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
  found by trying them against the whole analysis. About 330 tests, including
  ten thousand generated mnemonics the guard must refuse.
- **The planner** (`apps/web`): a guided description of a plan; a 3D world of
  it in which anything can be taken away to see what survives; findings worst
  first; a build runbook, recovery routes and a successor letter that print
  properly. It runs entirely in the browser, and as a single file from a disk.
- **Assistants.** Ask Claude about a plan with your own key; tools for an AI
  agent built into the browser (WebMCP); and, through an optional account, a
  remote MCP connector for Claude, ChatGPT and any MCP client, whose every
  answer is the engine's.
- **The account** (`packages/service`): sign-in by mailed code with the address
  kept only as a keyed hash, plans sealed in the browser under a key the
  service never holds, and a published list of every stored column with a test
  that keeps it true (`docs/accounts.md`).

## Next, in order

1. **Opening the account without a code.** A passkey with the PRF extension
   can give a browser the account's key from the device's own authenticator,
   so a new browser opens the account without a code typed from another. The
   code stays as the fallback, and the service still never holds the key.
2. **The picture inside the conversation.** The what-if world and the verdicts
   rendered inside Claude and ChatGPT (MCP Apps), so "what if the house burns
   down" is answered with the same drawing the page shows.
3. **Wallet policies in, keys out.** Read a wallet's shape (thresholds,
   timelocks, which keys are in which path) from a miniscript policy or a
   coordinator's export with every key stripped, refusing anything that still
   carries key material, so describing a Liana, Nunchuk, Sparrow or Keeper
   setup takes a paste rather than seven steps.
4. **A successor's reading.** A version of the plan for the person who
   inherits it: what exists, what to do first, what never to do, in order and
   on paper, with no account and nothing to install.
5. **Translations,** starting with Spanish and Portuguese, with every finding's
   wording still from one source.
6. **An independent review** of the input guard, the sealing format and the
   account service, published with the fixes it leads to.
7. **Reproducible releases** of the offline copy, signed, so anybody can check
   that the file they open is built from this repository.
8. **A self-hosting kit** for the account service (a container with Postgres
   and the setup script), for collaborative custody companies, estate lawyers
   and others who would rather run their own.

## How it is paid for

The planner, the offline copy and all source code are free software under the
MIT license. The hosted account is free today. Grants, donations and sponsors
would pay for the items above, an independent review first among them, and for
the time to keep the engine's rules current as wallets and devices change.
