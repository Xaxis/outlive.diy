import type { IncomingMessage, ServerResponse } from 'node:http'

type Handler = (request: Request) => Promise<Response>

const MAX_BODY = 2_500_000

async function body(request: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of request) {
    size += (chunk as Buffer).length
    if (size > MAX_BODY) throw new Error('too large')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

/**
 * A web-standard handler as a Node one, for Vercel's Node runtime and for
 * `make dev`. Vercel's routing sends every service path to one function and
 * says which path it was in `__path`, which is taken back out here.
 */
export function toNodeHandler(get: () => Promise<Handler>) {
  return async (request: IncomingMessage, response: ServerResponse) => {
    try {
      const host =
        (request.headers['x-forwarded-host'] as string | undefined) ??
        request.headers.host ??
        'localhost'
      const proto = (request.headers['x-forwarded-proto'] as string | undefined) ?? 'https'
      const url = new URL(request.url ?? '/', `${proto}://${host}`)
      const original = url.searchParams.get('__path')
      if (original) {
        url.pathname = original
        url.searchParams.delete('__path')
      }
      const headers = new Headers()
      for (const [name, value] of Object.entries(request.headers)) {
        if (value === undefined) continue
        for (const entry of Array.isArray(value) ? value : [value]) headers.append(name, entry)
      }
      const method = request.method ?? 'GET'
      const answer = await (
        await get()
      )(
        new Request(url, {
          method,
          headers,
          body:
            method === 'GET' || method === 'HEAD' ? undefined : new Uint8Array(await body(request)),
        })
      )
      response.statusCode = answer.status
      for (const [name, value] of answer.headers)
        if (name !== 'set-cookie') response.setHeader(name, value)
      const cookies = answer.headers.getSetCookie()
      if (cookies.length) response.setHeader('Set-Cookie', cookies)
      response.end(Buffer.from(await answer.arrayBuffer()))
    } catch (error) {
      response.statusCode = error instanceof Error && error.message === 'too large' ? 413 : 500
      response.setHeader('Content-Type', 'application/json')
      response.end(
        JSON.stringify({ error: 'server_error', message: 'The request could not be handled.' })
      )
    }
  }
}
