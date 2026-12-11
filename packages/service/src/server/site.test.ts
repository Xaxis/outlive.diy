import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { createServer, type IncomingMessage } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { findFile, frontDoor, headersFor, selfHostedPolicy, selfHostedRules } from './site.ts'

const POLICY =
  "default-src 'self'; script-src 'self' 'unsafe-inline' https://overlook.technology/s.js https://overlook.technology/v.js; connect-src https://outlive.diy/api/ https://api.anthropic.com https://overlook.technology/e; frame-ancestors 'none'"
const RULES = [
  {
    source: '/(opengraph-image|apple-icon)',
    headers: [{ key: 'Content-Type', value: 'image/png' }],
  },
  {
    source: '/(.*)',
    headers: [
      { key: 'Content-Security-Policy', value: POLICY },
      { key: 'X-Frame-Options', value: 'DENY' },
      {
        key: 'Strict-Transport-Security',
        value: 'max-age=63072000; includeSubDomains; preload',
      },
    ],
  },
]

describe('a self-hosted copy’s policy', () => {
  it('reaches its own account and Anthropic, and no visit counter', () => {
    expect(selfHostedPolicy(POLICY, 'https://plans.example.org')).toBe(
      "default-src 'self'; script-src 'self' 'unsafe-inline'; connect-src https://plans.example.org/api/ https://api.anthropic.com; frame-ancestors 'none'"
    )
  })

  it('keeps strict transport for https only, and commits no other name to it', () => {
    const https = headersFor(selfHostedRules(RULES, 'https://plans.example.org'), '/')
    expect(https.get('Strict-Transport-Security')).toBe('max-age=63072000')
    const http = headersFor(selfHostedRules(RULES, 'http://localhost:8080'), '/')
    expect(http.has('Strict-Transport-Security')).toBe(false)
    expect(http.get('X-Frame-Options')).toBe('DENY')
  })
})

describe('the files it serves', () => {
  let dir: string
  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), 'outlive-site-'))
    mkdirSync(join(dir, 'app'))
    writeFileSync(join(dir, 'index.html'), '<html>home</html>')
    writeFileSync(join(dir, 'app', 'index.html'), '<html>app</html>')
    writeFileSync(join(dir, '404.html'), '<html>missing</html>')
    writeFileSync(join(dir, 'opengraph-image'), 'png')
  })

  it('finds a folder’s index, and sends a folder without its slash to it', async () => {
    expect(await findFile(dir, '/app/')).toMatchObject({ file: join(dir, 'app', 'index.html') })
    expect(await findFile(dir, '/app')).toEqual({ redirect: '/app/' })
    expect(await findFile(dir, '//app')).toEqual({ redirect: '/app/' })
    expect(await findFile(dir, '/nothing')).toBeNull()
  })

  it('never reaches outside its folder', async () => {
    for (const path of ['/../etc/passwd', '/%2e%2e/%2e%2e/etc/passwd', '/..%2fpasswd', '/a%00b'])
      expect(await findFile(join(dir, 'app'), path)).toBeNull()
  })

  describe('through the front door', () => {
    const seen: IncomingMessage['headers'][] = []
    let base = ''
    let proxied = ''
    const servers: ReturnType<typeof createServer>[] = []
    beforeAll(async () => {
      const start = async (trustProxy: boolean) => {
        const server = createServer(
          frontDoor({
            dir,
            rules: selfHostedRules(RULES, 'https://plans.example.org'),
            servicePaths: /^\/(mcp|api\/.*)\/?$/,
            origin: 'https://plans.example.org',
            trustProxy,
            service: async (request, response) => {
              seen.push({ ...request.headers })
              response.setHeader('Content-Type', 'application/json')
              response.end('{"service":true}')
            },
          })
        )
        servers.push(server)
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
        return `http://127.0.0.1:${(server.address() as AddressInfo).port}`
      }
      base = await start(false)
      proxied = await start(true)
    })
    afterAll(() => servers.forEach((server) => server.close()))

    it('gives the service its paths, with forwarding headers it sets itself', async () => {
      const response = await fetch(`${base}/api/health`, {
        headers: {
          'X-Real-IP': '198.51.100.1',
          'X-Forwarded-For': '198.51.100.1',
          'X-Forwarded-Host': 'evil.example',
        },
      })
      expect(await response.json()).toEqual({ service: true })
      expect(response.headers.get('content-security-policy')).toContain(
        'connect-src https://plans.example.org/api/ https://api.anthropic.com'
      )
      const headers = seen.at(-1)!
      expect(headers['x-real-ip']).toBe('127.0.0.1')
      expect(headers['x-forwarded-for']).toBeUndefined()
      expect(headers['x-forwarded-host']).toBe('plans.example.org')
      expect(headers['x-forwarded-proto']).toBe('https')
    })

    it('behind one proxy, takes the address that proxy saw', async () => {
      await fetch(`${proxied}/mcp`, {
        method: 'POST',
        headers: { 'X-Real-IP': '198.51.100.1', 'X-Forwarded-For': '198.51.100.1, 203.0.113.9' },
      })
      expect(seen.at(-1)!['x-real-ip']).toBe('203.0.113.9')
    })

    it('serves the site, a missing page as its 404, and nothing but reads', async () => {
      const home = await fetch(`${base}/`)
      expect(home.status).toBe(200)
      expect(home.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(home.headers.get('x-frame-options')).toBe('DENY')
      expect(await home.text()).toBe('<html>home</html>')
      const image = await fetch(`${base}/opengraph-image`)
      expect(image.headers.get('content-type')).toBe('image/png')
      const missing = await fetch(`${base}/nope/`)
      expect(missing.status).toBe(404)
      expect(await missing.text()).toBe('<html>missing</html>')
      const folder = await fetch(`${base}/app?x=1`, { redirect: 'manual' })
      expect(folder.status).toBe(308)
      expect(folder.headers.get('location')).toBe('/app/?x=1')
      expect((await fetch(`${base}/`, { method: 'POST' })).status).toBe(405)
    })
  })
})
