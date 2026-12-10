# Releases you can check

The offline copy is the whole planner as files that open from a disk with no
server and make no request (`make offline`). A release is that copy as one
archive, with its SHA-256. The archive is the same bytes every time it is
built from the same commit, on any machine, so you do not have to trust the
one attached to a release: build it yourself and compare.

## Check a release

```bash
git clone https://github.com/Xaxis/outlive.diy && cd outlive.diy
git checkout v0.1.0            # the release's tag
nvm use                        # Node 24.3.0, from .nvmrc
yarn install --frozen-lockfile
make release
cat dist/release/SHA256SUMS
```

The line `make release` prints must match the `SHA256SUMS` attached to the
release on GitHub. If it does not, the archive on GitHub is not what this
repository builds, and you should not open it.

Then open `index.html` from the unpacked folder. It runs with no network at
all: unplug the cable first if you want to be sure.

## What makes it reproducible

- The build id Next writes into every page is the commit
  (`apps/web/next.config.ts`), not a random one.
- The archive is sorted, owned by nobody, dated at the commit, and gzipped
  without a name or a time (`tools/release.mjs`).
- Dependencies are pinned by `yarn.lock`, and Node by `.nvmrc`. A different
  Node major or a lockfile that was not frozen can change the output.

Two builds of one commit, one in this checkout and one in a fresh worktree at
another path, gave the same SHA-256 when this was set up. If you find a pair
that does not, that is a bug: report it as an issue with both checksums.

## What is not here yet

The archive is not signed. A checksum you computed yourself from the source
is a stronger check than a signature on somebody else's build, but a signed
release would let people who do not build check that a release came from this
repository's owner. That is on the roadmap (`docs/roadmap.md`).
