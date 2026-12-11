import { execFileSync } from 'node:child_process'
import type { NextConfig } from 'next'

/**
 * The commit a build is made from names it, so two builds of one commit are
 * the same bytes and anybody can rebuild a release and compare
 * (docs/releases.md). Next would otherwise pick a random id each time and
 * write it into every page.
 */
function commit(): string | null {
  // A container build has no .git to ask, so the Dockerfile is told instead.
  if (process.env.OUTLIVE_COMMIT) return process.env.OUTLIVE_COMMIT.slice(0, 12)
  if (process.env.VERCEL_GIT_COMMIT_SHA) return process.env.VERCEL_GIT_COMMIT_SHA.slice(0, 12)
  try {
    return execFileSync('git', ['rev-parse', '--short=12', 'HEAD'], { encoding: 'utf8' }).trim()
  } catch {
    return null
  }
}

const nextConfig: NextConfig = {
  /**
   * A static export, not a server.
   *
   * The whole application is one HTML document with no back end, no API routes
   * and nothing to render on demand. That is not a deployment convenience: it
   * is what makes "this app sends your plan nowhere you did not ask" a
   * checkable claim rather than a promise: there is no server of its own to
   * send it to, and the only other places the policy allows are Anthropic and
   * the visit counter's endpoint, which hears the page's path and no more.
   */
  output: 'export',
  generateBuildId: async () => commit(),
  // Each document is a folder with an index, so `/app/` and `/terms/` are
  // served as themselves by any static host and open from a disk as folders.
  trailingSlash: true,
  reactStrictMode: true,
  // The engine is consumed as TypeScript source rather than a build artefact,
  // so that a change to it is one edit rather than an edit and a rebuild.
  transpilePackages: ['@outlive/core', '@outlive/service'],
  outputFileTracingRoot: new URL('../../', import.meta.url).pathname,
  // `next dev` and `next build` share a directory by default, and a dev server
  // left running rewrites a production build's manifests underneath it.
  distDir: process.env.NODE_ENV === 'development' ? '.next-dev' : '.next',
  /**
   * `make offline` builds a copy whose asset paths are relative, so that
   * `out/index.html` opens straight from a disk with no server at all. That is
   * worth having: the strongest possible demonstration that this program needs
   * nothing but a browser. It is not the default, because a relative prefix
   * resolves wrongly for the 404 document, which is served from paths that do
   * not exist.
   */
  assetPrefix: process.env.OUTLIVE_RELATIVE_ASSETS === '1' ? './' : undefined,
  images: { unoptimized: true },
  // `next dev` otherwise writes its own AGENTS.md and CLAUDE.md into this
  // workspace on every start. The instructions that matter are at the
  // repository root and are written by hand.
  agentRules: false,
  /**
   * Under `next dev` only, the account service's paths go to its own dev
   * server (packages/service/src/dev.ts, over PGlite). In the deployed site
   * they are routed by tools/vercel-output.mjs; an export has no rewrites.
   */
  ...(process.env.NODE_ENV === 'development'
    ? {
        rewrites: async () =>
          ['/api/:path*', '/mcp', '/oauth/:path*', '/.well-known/:path*'].map((source) => ({
            source,
            destination: `http://127.0.0.1:${process.env.ACCOUNT_PORT ?? 4762}${source}`,
          })),
      }
    : {}),
}

export default nextConfig
