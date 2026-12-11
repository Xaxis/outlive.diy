#!/usr/bin/env node
// Builds a self-hosted copy of outlive.diy into dist/selfhost: the site,
// exported for the operator's origin with their name on it and no visit
// counter, and the account service with the server in front of both
// (packages/service/src/selfhost.ts), bundled into one file that needs
// nothing but Node. The Dockerfile runs this; so can anybody, to look.
//
//   PUBLIC_ORIGIN=https://plans.example.org OPERATOR_NAME="Example Co" \
//     [OPERATOR_CONTACT=help@example.org] [OUTLIVE_COMMIT=abc123] node tools/selfhost-output.mjs
//
// Then: cd dist/selfhost && node server.mjs, with the settings in
// selfhost/example.env. docs/self-hosting.md says the rest.

import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { SERVICE_PATHS } from './vercel-output.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const site = join(root, 'apps', 'web', 'out')
const out = join(root, 'dist', 'selfhost')

function stop(message) {
  console.error(`selfhost: ${message}`)
  process.exit(1)
}

let origin
try {
  origin = new URL(process.env.PUBLIC_ORIGIN ?? '').origin
} catch {
  stop('PUBLIC_ORIGIN must be the address readers will use, such as https://plans.example.org.')
}
if (origin === 'null' || origin !== process.env.PUBLIC_ORIGIN.replace(/\/+$/, ''))
  stop(`PUBLIC_ORIGIN must be an origin alone, with no path: ${process.env.PUBLIC_ORIGIN}`)
if (/^https:\/\/(www\.)?outlive\.diy$/.test(origin))
  stop('A self-hosted copy cannot be built for outlive.diy, which is not yours to run.')
const operator = (process.env.OPERATOR_NAME ?? '').trim()
if (!operator || operator.length > 80)
  stop('OPERATOR_NAME must say who runs this copy, in at most 80 characters.')
const contact = (process.env.OPERATOR_CONTACT ?? '').trim()

const built = spawnSync('yarn', ['workspace', '@outlive/web', 'build'], {
  cwd: root,
  stdio: 'inherit',
  env: {
    ...process.env,
    NEXT_PUBLIC_SITE_URL: origin,
    NEXT_PUBLIC_OPERATOR_NAME: operator,
    NEXT_PUBLIC_OPERATOR_CONTACT: contact,
    // The framework's own usage report, which `next build` otherwise sends.
    NEXT_TELEMETRY_DISABLED: '1',
  },
})
if (built.status !== 0) stop('the site did not build.')

// What makes this copy itself, checked in what was built rather than assumed.
const page = (path) => readFileSync(join(site, path, 'index.html'), 'utf8')
for (const path of ['', 'app', 'terms', 'connect'])
  if (page(path).includes('overlook.technology'))
    stop(`/${path} still loads the visit counter; a self-hosted copy must not.`)
if (!page('terms').includes('This copy is run by')) stop('the terms do not say who runs this copy.')

rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })
cpSync(site, join(out, 'site'), { recursive: true })
cpSync(join(root, 'packages', 'service', 'migrations'), join(out, 'migrations'), {
  recursive: true,
})

const result = await build({
  entryPoints: [join(root, 'packages', 'service', 'src', 'selfhost.ts')],
  outfile: join(out, 'server.mjs'),
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  external: ['pg-native'],
  banner: {
    js: "import { createRequire as __outliveRequire } from 'node:module'; const require = __outliveRequire(import.meta.url);",
  },
  legalComments: 'none',
  metafile: true,
  logLevel: 'warning',
})
if (Object.keys(result.metafile.inputs).some((path) => path.includes('pglite')))
  stop('the server took in PGlite, which is for tests and make dev only.')

const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))
writeFileSync(join(out, 'package.json'), JSON.stringify({ type: 'module' }))
writeFileSync(
  join(out, 'build.json'),
  JSON.stringify(
    { origin, operator, servicePaths: SERVICE_PATHS, headers: vercel.headers },
    null,
    2
  )
)
if (!existsSync(join(out, 'site', 'index.html'))) stop('the site is missing from the output.')
const kb = Math.round(readFileSync(join(out, 'server.mjs')).length / 1024)
console.log(
  `Self-hosted copy for ${origin}, run by ${operator}, in dist/selfhost (${kb} KB server).`
)
