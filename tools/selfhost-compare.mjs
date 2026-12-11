#!/usr/bin/env node
// Is a self-hosted copy serving the site its source builds? Build the same
// commit with the same settings (tools/selfhost-output.mjs), then ask the copy
// for every file of that build and compare the bytes.
//
//   OUTLIVE_COMMIT=<commit> PUBLIC_ORIGIN=<copy> OPERATOR_NAME=<name> \
//     [OPERATOR_CONTACT=<contact>] node tools/selfhost-output.mjs
//   node tools/selfhost-compare.mjs --origin <copy> [--dir dist/selfhost/site]
//
// It says which files differ or are missing. It checks the pages and the code
// the browser runs, which is what holds the sealing; it cannot see the server's
// own code, which only its operator can show you (docs/self-hosting.md).

import { createHash } from 'node:crypto'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const args = Object.fromEntries(
  process.argv.slice(2).reduce((pairs, value, index, all) => {
    if (value.startsWith('--')) pairs.push([value.slice(2), all[index + 1]])
    return pairs
  }, [])
)
const origin = new URL(args.origin ?? '').origin
const base = (args.base ?? origin).replace(/\/$/, '')
const dir = args.dir ?? new URL('../dist/selfhost/site', import.meta.url).pathname

function files(folder, out = []) {
  for (const entry of readdirSync(folder)) {
    const full = join(folder, entry)
    if (statSync(full).isDirectory()) files(full, out)
    else out.push(full)
  }
  return out
}

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex')
let same = 0
const differ = []
for (const file of files(dir).sort()) {
  const path = `/${relative(dir, file).split('\\').join('/')}`
  const response = await fetch(`${base}${path}`)
  const served = Buffer.from(await response.arrayBuffer())
  if (response.ok && sha(served) === sha(readFileSync(file))) same += 1
  else differ.push(`${response.ok ? 'differs' : `missing (${response.status})`}  ${path}`)
}
for (const line of differ) console.log(line)
console.log(
  differ.length
    ? `${differ.length} of ${same + differ.length} files are not what this source builds.`
    : `All ${same} files ${origin} serves are the bytes this source builds.`
)
process.exit(differ.length ? 1 : 0)
