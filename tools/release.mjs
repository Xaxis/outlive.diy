#!/usr/bin/env node
/**
 * Packs the offline copy (`make offline`, in apps/web/out) into an archive
 * that is the same bytes every time it is built from the same commit, and
 * writes its SHA-256 beside it. Anybody can then build a release themselves
 * and compare (docs/releases.md).
 *
 * Every entry is sorted, owned by nobody and dated at the commit, and gzip is
 * told not to record a name or a time, because each of those would otherwise
 * differ between two machines building identical files.
 */

import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const root = new URL('..', import.meta.url).pathname
const out = join(root, 'apps/web/out')
const dist = join(root, 'dist/release')
const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()

const commit = git('rev-parse', '--short=12', 'HEAD')
const when = git('show', '-s', '--format=%cI', 'HEAD')
const tag = git('tag', '--points-at', 'HEAD')
  .split('\n')
  .find((name) => /^v\d/.test(name))
const name = `outlive-diy-offline-${tag ?? commit}`

mkdirSync(dist, { recursive: true })
const archive = join(dist, `${name}.tar.gz`)
const tar = execFileSync(
  'tar',
  [
    '--sort=name',
    `--mtime=${when}`,
    '--owner=0',
    '--group=0',
    '--numeric-owner',
    '--mode=u+rw,go+r,go-w',
    '--format=gnu',
    `--transform=s,^\\.,${name},`,
    '-C',
    out,
    '-cf',
    '-',
    '.',
  ],
  { maxBuffer: 1 << 30 }
)
writeFileSync(archive, execFileSync('gzip', ['-n', '-9'], { input: tar, maxBuffer: 1 << 30 }))
const sum = createHash('sha256').update(readFileSync(archive)).digest('hex')
writeFileSync(join(dist, 'SHA256SUMS'), `${sum}  ${name}.tar.gz\n`)
console.log(`${sum}  dist/release/${name}.tar.gz (commit ${commit})`)
