import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { browser, connect, keyedBrowser, kit, ORIGIN, type Kit } from './test-kit.ts'
import { randomBytes, toBase64Url } from '../protocol/crypto.ts'
import { isAppScheme } from './oauth.ts'
import { MAX_ACCOUNT_BYTES } from './account.ts'

/**
 * Each of these was found by an adversarial review and proved against the
 * running service before it was fixed. They stay as the proof that it is.
 */

let k: Kit
beforeEach(async () => {
  k = await kit()
})
afterEach(async () => {
  await k.close()
})

const register = (redirect: string) =>
  k.handle(
    new Request(`${ORIGIN}/oauth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ client_name: 'Claude', redirect_uris: [redirect] }),
    })
  )

const token = (form: Record<string, string>) =>
  k.handle(
    new Request(`${ORIGIN}/oauth/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(form),
    })
  )

describe('a code is delivered only to a program, never to a web page', () => {
  it('refuses schemes that open a browser at an address inside them', async () => {
    for (const launcher of [
      'microsoft-edge:https://evil.example/cb',
      'x-safari-https://evil.example/cb',
      'googlechromes://evil.example/cb',
      'web+outlive:cb',
      'com.evil.app:https://evil.example/cb',
      'intent://evil.example/#Intent;scheme=https;end',
    ]) {
      expect(isAppScheme(launcher), launcher).toBe(false)
      expect((await register(launcher)).status, launcher).toBe(400)
    }
  })

  it('accepts the programs that answer their own scheme', async () => {
    for (const app of [
      'cursor://anysphere.cursor-mcp/oauth/callback',
      'vscode://vscode.github-authentication/did-authenticate',
      'com.example.app:/oauth2redirect',
      'http://127.0.0.1:43123/callback',
    ])
      expect((await register(app)).status, app).toBe(201)
  })
})

describe('one caller cannot lock everybody else out', () => {
  it('refused requests for codes do not count against the mail every browser shares', async () => {
    const attacker = browser(k, { ip: '198.51.100.9' })
    for (let index = 0; index < 320; index++)
      await attacker.post('/api/auth/code', { email: 'attacker@example.net' })
    expect(k.mailer.sent.length).toBe(1)
    const stranger = browser(k, { ip: '192.0.2.44' })
    expect((await stranger.post('/api/auth/code', { email: 'someone@example.org' })).status).toBe(
      200
    )
  })

  it('stops guessing at an address after ten wrong guesses in an hour, across codes', async () => {
    const attacker = browser(k, { ip: '198.51.100.9' })
    const victim = 'victim@example.com'
    let wrong = 0
    let refused = 0
    for (let round = 0; round < 4; round++) {
      await attacker.post('/api/auth/code', { email: victim })
      const real = k.mailer.sent.at(-1)!.code
      for (let guess = 0; guess < 4; guess++) {
        const answer = await attacker.post('/api/auth/verify', {
          email: victim,
          code: String((Number(real) + 1 + guess) % 1e8).padStart(8, '0'),
        })
        if (answer.status === 400) wrong++
        if (answer.status === 429) refused++
      }
      k.advance(31)
    }
    expect(wrong).toBe(10)
    expect(refused).toBe(6)
    // Even the right code is refused until the hour turns.
    await attacker.post('/api/auth/code', { email: victim })
    const right = await attacker.post('/api/auth/verify', {
      email: victim,
      code: k.mailer.sent.at(-1)!.code,
    })
    expect(right.status).toBe(429)
  })

  it('a forged refresh token cannot end somebody’s connection', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    const { tokens } = await connect(k, b, dataKey)
    const [{ client_id: clientId }] = await k.db.query<{ client_id: string }>(
      `select client_id from grants`
    )
    const first = await token({
      grant_type: 'refresh_token',
      refresh_token: tokens.refresh_token,
      client_id: clientId!,
    })
    expect(first.status).toBe(200)
    k.advance(120)
    const grantId = tokens.refresh_token.slice(4).split('.')[0]!
    const forged = `olr_${grantId}.${toBase64Url(randomBytes(32))}.${toBase64Url(randomBytes(32))}`
    const hit = await token({
      grant_type: 'refresh_token',
      refresh_token: forged,
      client_id: clientId!,
    })
    expect(hit.status).toBe(400)
    expect(await k.db.query(`select id from grants`)).toHaveLength(1)
  })
})

describe('one account cannot fill the database', () => {
  it('refuses writes past what an account may hold', async () => {
    const { b } = await keyedBrowser(k, 'filler@example.net')
    const blob = 'A'.repeat(1_399_000)
    const statuses: number[] = []
    for (let index = 0; index < 12; index++)
      statuses.push((await b.put(`/api/plans/p${index}`, { baseVersion: 0, sealed: blob })).status)
    expect(statuses).toContain(413)
    const [{ bytes }] = await k.db.query<{ bytes: string }>(
      `select (select coalesce(sum(octet_length(sealed)), 0) from plans)
            + (select coalesce(sum(octet_length(sealed)), 0) from plan_versions) as bytes`
    )
    expect(Number(bytes)).toBeLessThanOrEqual(MAX_ACCOUNT_BYTES)
  })

  it('refuses more than six hundred writes an hour', async () => {
    const { b } = await keyedBrowser(k, 'busy@example.net')
    let version = 0
    let refused = 0
    for (let index = 0; index < 605; index++) {
      const answer = await b.put('/api/plans/busy', { baseVersion: version, sealed: 'AAAA' })
      if (answer.status === 200) version++
      if (answer.status === 429) refused++
    }
    expect(version).toBe(600)
    expect(refused).toBe(5)
  })
})
