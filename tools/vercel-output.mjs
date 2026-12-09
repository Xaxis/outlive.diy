// Turns the static export and the account service into Vercel's Build Output
// (https://vercel.com/docs/build-output-api/v3): the site as static files, and
// the service as one Node function that /api, /mcp, /oauth and the OAuth
// metadata are routed to.
//
// The response headers stay in vercel.json, the one place `make no-network`
// reads the security policy from, and are turned into routes here exactly as
// Vercel's own build turns them. If Vercel ever stopped reading this output it
// would serve apps/web/out as before: the site would stand and the account
// service would be missing, never the other way round.
//
//   node tools/vercel-output.mjs      (after the site is built)

import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, '.vercel', 'output')
const site = join(root, 'apps', 'web', 'out')
const vercel = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8'))

/** Every path the service answers. Anything else is the static site. */
export const SERVICE_PATHS =
  '^/(mcp|oauth/(?:register|token|revoke)|\\.well-known/(?:oauth-protected-resource(?:/mcp)?|oauth-authorization-server|openid-configuration)|api/.*)/?$'

export function routes(headers) {
  return [
    // vercel.json's headers, as Vercel's build writes them.
    ...headers.map((rule) => ({
      src: `^(?:${rule.source})$`,
      headers: Object.fromEntries(rule.headers.map((header) => [header.key, header.value])),
      continue: true,
    })),
    { src: SERVICE_PATHS, dest: '/api/service?__path=/$1' },
    { handle: 'filesystem' },
    { src: '^/api(/.*)?$', status: 404 },
    { handle: 'error' },
    { status: 404, src: '^(?!/api).*$', dest: '/404.html' },
  ]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  rmSync(out, { recursive: true, force: true })
  mkdirSync(join(out, 'static'), { recursive: true })
  cpSync(site, join(out, 'static'), { recursive: true })

  const fn = join(out, 'functions', 'api', 'service.func')
  mkdirSync(fn, { recursive: true })
  const result = await build({
    entryPoints: [join(root, 'packages', 'service', 'src', 'vercel.ts')],
    outfile: join(fn, 'index.mjs'),
    bundle: true,
    platform: 'node',
    format: 'esm',
    target: 'node22',
    // pg reaches for a native binding it never needs here.
    external: ['pg-native'],
    // A bundled CommonJS module still calls require for Node's own modules.
    banner: {
      js: "import { createRequire as __outliveRequire } from 'node:module'; const require = __outliveRequire(import.meta.url);",
    },
    legalComments: 'none',
    metafile: true,
    logLevel: 'warning',
  })
  const inputs = Object.keys(result.metafile.inputs)
  if (inputs.some((path) => path.includes('pglite')))
    throw new Error('The production bundle took in PGlite, which is for tests and make dev only.')
  writeFileSync(join(fn, 'package.json'), JSON.stringify({ type: 'module' }))
  writeFileSync(
    join(fn, '.vc-config.json'),
    JSON.stringify(
      {
        handler: 'index.mjs',
        runtime: 'nodejs24.x',
        architecture: 'x86_64',
        launcherType: 'Nodejs',
        shouldAddHelpers: false,
        maxDuration: 30,
      },
      null,
      2
    )
  )
  writeFileSync(
    join(out, 'config.json'),
    JSON.stringify({ version: 3, routes: routes(vercel.headers) }, null, 2)
  )
  const kb = Math.round(readFileSync(join(fn, 'index.mjs')).length / 1024)
  console.log(`Build output written: static site and the account service (${kb} KB).`)
}
