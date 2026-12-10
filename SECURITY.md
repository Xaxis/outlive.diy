# Security

outlive.diy is used to describe how somebody's bitcoin is held and who could
recover it. A mistake here can cost a person their savings or hand a map of
them to somebody else, so reports are taken seriously and answered in person.

## How to report

Use GitHub's private vulnerability reporting: the **Security** tab of
[Xaxis/outlive.diy](https://github.com/Xaxis/outlive.diy/security), then
**Report a vulnerability**. It reaches the maintainer only. Please do not open
a public issue for anything below.

You will get an answer within a week, usually sooner. This is a one-maintainer
project, so there is no bounty programme; reporters are credited in the fix's
commit and release notes unless they ask not to be.

## What counts

Anything that breaks one of the claims the project makes about itself:

- **Key material gets in.** A seed phrase, extended key, private key or address
  that a field, a plan file, or an assistant's tool call accepts in a form the
  guard is documented to refuse (`packages/core/src/guard`). The guard's known
  limits are listed in `docs/threat-model.md`; a new way round them is still
  worth reporting.
- **A plan leaves when it should not.** Any request the browser app makes that
  is not one of the three in `docs/threat-model.md` (the reader's own account,
  asking Claude, the visit counter), or any of those carrying more than it says.
- **The account reads what it should not.** A way for the service, its
  database, or anybody with a copy of it, to open a plan, link an account to an
  email address, or replay a code or token; a flaw in the sealing format
  (`packages/service/src/protocol/crypto.ts`), the OAuth flow or the MCP
  endpoint; a way for one account to reach another's plans.
- **The analysis is wrong in a way that would hurt somebody.** A plan the
  engine says survives an event that would in fact leave it unspendable, or
  exposed. These are bugs rather than vulnerabilities, but they are the bugs
  that matter most, and a private report is welcome if a public one would
  point at a common setup.

## What does not

- The visit counter seeing which page of the site was opened; that is stated.
- Somebody with access to your unlocked browser profile reading your plan and
  your account's key from local storage; that is stated too.
- An assistant you connected, or the company running it, reading the plans you
  gave it access to.
- Missing security headers on `*.vercel.app` preview deployments, which hold
  no accounts.

## Reviews so far

- **December 2026, adversarial review of the account service.** Done by a
  separate AI agent briefed only with the code and these documents, not an
  independent human review; that is still the first item on the roadmap. It
  found one high-severity hole (a sign-in code could be sent to a web page
  through a scheme that opens a browser, such as `microsoft-edge:https://…`),
  two of medium severity (one network could use up the sign-in mail every
  browser shares; one account could fill the database) and three low (wrong
  guesses at an address were counted only after they were checked; a forged
  refresh token could end a connection; a browser would open an older copy
  of a plan the service offered again). All six are fixed, and each has a test
  that proves it in `packages/service/src/server/abuse.test.ts` and
  `apps/web/lib/account/account.test.ts`.

## Supported versions

Only what is deployed at https://outlive.diy and the `main` branch. The copy
`make offline` builds is the same code at the commit it was built from.
