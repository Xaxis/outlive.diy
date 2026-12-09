/** Small, dependency-free helpers for a web-standard request handler. */

export class HttpError extends Error {
  // Plain fields, not parameter properties: Node runs this file with its
  // types stripped under `make dev`, and stripping cannot rewrite those.
  readonly status: number
  readonly code: string
  readonly headers: Record<string, string>
  constructor(status: number, code: string, message: string, headers: Record<string, string> = {}) {
    super(message)
    this.status = status
    this.code = code
    this.headers = headers
  }
}

const NO_STORE = { 'Cache-Control': 'no-store', Pragma: 'no-cache' }

export function json(body: unknown, status = 200, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...NO_STORE, ...headers },
  })
}

export function errorResponse(error: HttpError): Response {
  return json({ error: error.code, message: error.message }, error.status, error.headers)
}

/** OAuth's own error shape, which clients parse by field name. */
export function oauthError(status: number, error: string, description: string): Response {
  return json({ error, error_description: description }, status)
}

export async function readJson(request: Request, limit = 512 * 1024): Promise<unknown> {
  const length = Number(request.headers.get('content-length') ?? 0)
  if (length > limit) throw new HttpError(413, 'too_large', 'That is larger than this accepts.')
  const text = await request.text()
  if (text.length > limit)
    throw new HttpError(413, 'too_large', 'That is larger than this accepts.')
  try {
    return JSON.parse(text)
  } catch {
    throw new HttpError(400, 'bad_json', 'The body is not JSON.')
  }
}

/** A form body or a JSON one: OAuth's token endpoint is sent both ways in the wild. */
export async function readForm(request: Request): Promise<Record<string, string>> {
  const type = request.headers.get('content-type') ?? ''
  if (type.includes('application/json')) {
    const body = await readJson(request, 16 * 1024)
    if (!body || typeof body !== 'object') return {}
    return Object.fromEntries(
      Object.entries(body).filter(
        (entry): entry is [string, string] => typeof entry[1] === 'string'
      )
    )
  }
  const text = await request.text()
  if (text.length > 16 * 1024)
    throw new HttpError(413, 'too_large', 'That is larger than this accepts.')
  return Object.fromEntries(new URLSearchParams(text))
}

export function cookie(request: Request, name: string): string | null {
  const header = request.headers.get('cookie')
  if (!header) return null
  for (const part of header.split(';')) {
    const [key, ...rest] = part.trim().split('=')
    if (key === name) return rest.join('=')
  }
  return null
}

/**
 * The address the request came from, for rate limits only. Behind Vercel the
 * platform sets `x-real-ip` and puts the client first in `x-forwarded-for`;
 * a request with neither shares one bucket, which errs towards limiting.
 */
export function clientAddress(request: Request): string {
  return (
    request.headers.get('x-real-ip') ??
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    'unknown'
  )
}

/** "Firefox on Linux", from a user agent, for the list of places an account is signed in. */
export function deviceLabel(userAgent: string | null): string {
  const agent = userAgent ?? ''
  const browser = /Edg\//.test(agent)
    ? 'Edge'
    : /OPR\//.test(agent)
      ? 'Opera'
      : /Firefox\//.test(agent)
        ? 'Firefox'
        : /Chrome\//.test(agent)
          ? 'Chrome'
          : /Safari\//.test(agent)
            ? 'Safari'
            : 'A browser'
  const system = /iPhone|iPad/.test(agent)
    ? 'iOS'
    : /Android/.test(agent)
      ? 'Android'
      : /Mac OS X/.test(agent)
        ? 'macOS'
        : /Windows/.test(agent)
          ? 'Windows'
          : /Linux|X11/.test(agent)
            ? 'Linux'
            : null
  return system ? `${browser} on ${system}` : browser
}
