#!/usr/bin/env node
/**
 * Builds the drawing an assistant's host shows beside review_plan and
 * what_if (apps/web/mcp-view/) into one self-contained page, and writes it
 * where the MCP server serves it from. A host shows the page in a sandboxed
 * frame with no network, so everything it needs is inside it.
 *
 *   node tools/mcp-view.mjs          write it
 *   node tools/mcp-view.mjs --check  fail if what is checked in is stale
 */

import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build, transform } from 'esbuild'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const target = join(root, 'packages/service/src/server/mcp/view.generated.ts')

const bundled = await build({
  entryPoints: [join(root, 'apps/web/mcp-view/view.ts')],
  bundle: true,
  write: false,
  format: 'iife',
  platform: 'browser',
  target: 'es2022',
  minify: true,
  legalComments: 'none',
  define: {
    __VIEW_CSS__: JSON.stringify(
      (
        await transform(readFileSync(join(root, 'apps/web/mcp-view/view.css'), 'utf8'), {
          loader: 'css',
          minify: true,
        })
      ).code
    ),
  },
  logLevel: 'error',
})
const script = bundled.outputFiles[0].text.replaceAll('</script', '<\\/script')
const html =
  '<!doctype html><html lang="en"><head><meta charset="utf-8">' +
  '<meta name="viewport" content="width=device-width, initial-scale=1">' +
  '<title>outlive.diy</title></head><body><div id="root"></div>' +
  `<script>${script}</script></body></html>`

const source = `// Written by tools/mcp-view.mjs from apps/web/mcp-view/. Do not edit: run
// \`make mcp-view\`, and \`make mcp-view-check\` fails when this is stale.
export const VIEW_HTML = ${JSON.stringify(html)}
`

if (process.argv.includes('--check')) {
  let current = ''
  try {
    current = readFileSync(target, 'utf8')
  } catch {}
  if (current !== source) {
    console.error('mcp-view: view.generated.ts is stale. Run `make mcp-view`.')
    process.exit(1)
  }
  console.log(`mcp-view: the drawing is current (${(html.length / 1024).toFixed(1)} KB)`)
} else {
  writeFileSync(target, source)
  console.log(`mcp-view: wrote ${(html.length / 1024).toFixed(1)} KB`)
}
