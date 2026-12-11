import { createReadStream } from 'node:fs'
import { stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'

/**
 * A self-hosted copy's front door (docs/self-hosting.md): the static site
 * and the account service from one origin, as outlive.diy serves them from
 * Vercel. Every response carries the headers vercel.json deploys with, the
 * policy rewritten for the copy's own origin and without the visit counter.
 * It reads files from one folder, hands the service its paths, and requests
 * nothing from anywhere.
 */

export interface HeaderRule {
  source: string
  headers: { key: string; value: string }[]
}

/** The account API outlive.diy's own policy names, which a copy replaces with its own. */
export const OUTLIVE_ACCOUNT_API = 'https://outlive.diy/api/'
const COUNTER = /^https:\/\/overlook\.technology\//

/**
 * outlive.diy's Content-Security-Policy for a copy at `origin`: the copy's own
 * /api/ where outlive.diy's is, and none of the visit counter's addresses, so
 * the page may reach its own account and Anthropic and nothing else.
 */
export function selfHostedPolicy(policy: string, origin: string): string {
  return policy
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const [name, ...values] = part.split(/\s+/)
      const kept = values
        .filter((value) => !COUNTER.test(value))
        .map((value) => (value === OUTLIVE_ACCOUNT_API ? `${origin}/api/` : value))
      return [name, ...kept].join(' ')
    })
    .join('; ')
}

/**
 * vercel.json's header rules for a copy at `origin`. Strict transport is kept
 * only for https, and without `includeSubDomains; preload`: those commit every
 * name under the operator's domain to https, which is theirs to decide.
 */
export function selfHostedRules(rules: HeaderRule[], origin: string): HeaderRule[] {
  const https = origin.startsWith('https://')
  return rules.map((rule) => ({
    source: rule.source,
    headers: rule.headers.flatMap((header) => {
      if (header.key === 'Content-Security-Policy')
        return [{ key: header.key, value: selfHostedPolicy(header.value, origin) }]
      if (header.key === 'Strict-Transport-Security')
        return https ? [{ key: header.key, value: 'max-age=63072000' }] : []
      return [header]
    }),
  }))
}

/** Every header the rules give one path, later rules winning, as Vercel applies them. */
export function headersFor(rules: HeaderRule[], path: string): Map<string, string> {
  const headers = new Map<string, string>()
  for (const rule of rules)
    if (new RegExp(`^(?:${rule.source})$`).test(path))
      for (const header of rule.headers) headers.set(header.key, header.value)
  return headers
}

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
  '.xml': 'application/xml',
}

type Found = { file: string; size: number } | { redirect: string } | null

/**
 * The file a path names inside `dir`, as a static host finds it: a folder is
 * its index.html, and a folder asked for without its slash is sent to it.
 * Nothing outside `dir` is ever reached, whatever the path says.
 */
export async function findFile(dir: string, pathname: string): Promise<Found> {
  let path: string
  try {
    path = decodeURIComponent(pathname)
  } catch {
    return null
  }
  if (path.includes('\0')) return null
  const root = resolve(dir)
  const target = resolve(root, `.${path}`)
  if (target !== root && !target.startsWith(root + sep)) return null
  const file = async (candidate: string) => {
    const found = await stat(candidate).catch(() => null)
    return found?.isFile() ? { file: candidate, size: found.size } : null
  }
  if (path.endsWith('/')) return file(join(target, 'index.html'))
  const exact = await file(target)
  if (exact) return exact
  // One leading slash, or `//app` would send the browser to a host named app.
  if (await file(join(target, 'index.html')))
    return { redirect: `/${pathname.replace(/^\/+/, '')}/` }
  return null
}

export interface Front {
  /** The exported site, apps/web/out as built for this copy. */
  dir: string
  rules: HeaderRule[]
  /** Which paths are the service's: tools/vercel-output.mjs's SERVICE_PATHS. */
  servicePaths: RegExp
  origin: string
  /** Whether one reverse proxy in front appends the client to X-Forwarded-For. */
  trustProxy: boolean
  service: (request: IncomingMessage, response: ServerResponse) => Promise<void>
}

/**
 * The service learns where a request came from, for its rate limits, and
 * which origin it was made to, from forwarding headers. Here those are set
 * from the connection and the configured origin, never taken from the
 * client, so nobody can choose their own limit bucket by sending one.
 */
function forwarded(request: IncomingMessage, front: Front): void {
  const origin = new URL(front.origin)
  const proxied = front.trustProxy
    ? String(request.headers['x-forwarded-for'] ?? '')
        .split(',')
        .map((part) => part.trim())
        .filter(Boolean)
        .at(-1)
    : undefined
  request.headers['x-real-ip'] = proxied ?? request.socket.remoteAddress ?? 'unknown'
  delete request.headers['x-forwarded-for']
  request.headers['x-forwarded-host'] = origin.host
  request.headers['x-forwarded-proto'] = origin.protocol.replace(':', '')
}

export function frontDoor(front: Front) {
  return async (request: IncomingMessage, response: ServerResponse): Promise<void> => {
    const url = new URL(request.url ?? '/', front.origin)
    for (const [name, value] of headersFor(front.rules, url.pathname))
      response.setHeader(name, value)

    if (front.servicePaths.test(url.pathname)) {
      forwarded(request, front)
      return front.service(request, response)
    }

    const method = request.method ?? 'GET'
    if (method !== 'GET' && method !== 'HEAD') {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end()
      return
    }
    const found = await findFile(front.dir, url.pathname)
    if (found && 'redirect' in found) {
      response.writeHead(308, { Location: found.redirect + url.search }).end()
      return
    }
    const served = found ?? (await findFile(front.dir, '/404.html'))
    if (!served || 'redirect' in served) {
      response.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }).end('Not found.')
      return
    }
    response.statusCode = found ? 200 : 404
    if (!response.hasHeader('Content-Type'))
      response.setHeader('Content-Type', TYPES[extname(served.file)] ?? 'application/octet-stream')
    if (!response.hasHeader('Cache-Control'))
      response.setHeader(
        'Cache-Control',
        url.pathname.startsWith('/_next/static/')
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=0, must-revalidate'
      )
    response.setHeader('Content-Length', served.size)
    if (method === 'HEAD') {
      response.end()
      return
    }
    createReadStream(served.file)
      .on('error', () => response.destroy())
      .pipe(response)
  }
}
