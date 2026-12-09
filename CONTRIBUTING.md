# Contributing

Thank you for looking. This is a small project with a narrow purpose: help
somebody find out, before it matters, whether their Bitcoin custody plan
survives the things that happen to people, and leave them documents a
successor can follow. Contributions that make that more true are welcome.

## The two rules

Every change keeps both, and a change that weakens either is wrong even if the
feature is good. `CLAUDE.md` explains them in full.

1. **It never touches key material.** No field, in the model, the account or
   an assistant's tools, may hold a seed word, key, descriptor, address,
   balance, PIN or passphrase. Places and people are roles.
2. **It sends a plan nowhere the reader did not ask, nowhere it can be read by
   anyone they did not choose, and nothing else leaves but an anonymous visit
   count.** `make no-network` enforces the first half and the account's
   sealing enforces the second.

## Working on it

```bash
make install
make dev      # the app and the account service, over a local Postgres
make check    # everything CI runs; it must pass before a pull request
```

Node 24 or newer, Yarn 1. The engine (`packages/core`) is where correctness
lives and has the suite that matters most; `make test-core` runs it alone.
`docs/checking-the-interface.md` says how to drive the interface in a browser,
which is how most real defects have been found.

## What helps most

- **A plan shape that the engine gets wrong.** If outlive.diy says a setup
  survives something it does not, open an issue with the shape (counts,
  thresholds, which kinds of place), never your real labels. A new rule comes
  with a shape in `packages/core/src/shapes.fixture.ts` that makes it speak;
  the self-check test will tell you if you forgot.
- **Printing.** The runbook, recovery routes and successor letter are meant for
  paper. Render them to PDF and read them; layout fixes are welcome.
- **Accessibility.** Everything is meant to work by keyboard and screen reader,
  and nothing is encoded in colour alone.
- **Translations** are planned (`docs/roadmap.md`); talk first, so the wording
  of findings stays one source.

## Style

Second person, imperative in procedures, sentence case headings, no em dashes
and no emoji (`make prose` checks the last two). The interface never
congratulates: a plan with no findings is a plan this program could not find a
problem with. Comments say why, not what. Commit messages lead with why, in
short sentences.

Security issues go to [`SECURITY.md`](SECURITY.md), not to a pull request.
