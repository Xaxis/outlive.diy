import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { browser, kit, ORIGIN, type Kit } from './test-kit.ts'

let k: Kit
beforeEach(async () => {
  k = await kit()
})
afterEach(async () => {
  await k.close()
})

describe('signing in with a mailed code', () => {
  it('makes an account for a new address and signs in to it again later', async () => {
    const first = browser(k)
    const made = await first.signIn('Owner@Example.com ')
    expect(made.created).toBe(true)
    expect(k.mailer.sent[0]).toMatchObject({ to: 'owner@example.com', isNew: true })
    expect(k.mailer.sent[0]!.code).toMatch(/^\d{8}$/)

    const second = browser(k, { ip: '198.51.100.9' })
    const again = await second.signIn('owner@example.com')
    expect(again).toMatchObject({ id: made.id, created: false })
    expect(k.mailer.sent[1]!.isNew).toBe(false)
  })

  it('answers an address with and without an account the same way', async () => {
    await browser(k).signIn('known@example.com')
    k.advance(60)
    const known = await browser(k, { ip: '198.51.100.1' }).post('/api/auth/code', {
      email: 'known@example.com',
    })
    const unknown = await browser(k, { ip: '198.51.100.2' }).post('/api/auth/code', {
      email: 'nobody@example.com',
    })
    expect(known.status).toBe(unknown.status)
    expect(known.body).toEqual(unknown.body)
    expect([...known.headers.keys()].sort()).toEqual([...unknown.headers.keys()].sort())
  })

  it('accepts a code only in the browser that asked for it', async () => {
    const asker = browser(k)
    await asker.post('/api/auth/code', { email: 'owner@example.com' })
    const code = k.mailer.sent[0]!.code
    const stranger = browser(k, { ip: '192.0.2.50' })
    const stolen = await stranger.post('/api/auth/verify', { email: 'owner@example.com', code })
    expect(stolen.status).toBe(410)
    const own = await asker.post('/api/auth/verify', { email: 'owner@example.com', code })
    expect(own.status).toBe(200)
  })

  it('does not let a stranger asking for codes replace yours', async () => {
    const owner = browser(k)
    await owner.post('/api/auth/code', { email: 'owner@example.com' })
    const code = k.mailer.sent[0]!.code
    await browser(k, { ip: '192.0.2.60' }).post('/api/auth/code', { email: 'owner@example.com' })
    expect(
      (await owner.post('/api/auth/verify', { email: 'owner@example.com', code })).status
    ).toBe(200)
  })

  it('counts down wrong guesses and spends the code on the fifth', async () => {
    const b = browser(k)
    await b.post('/api/auth/code', { email: 'owner@example.com' })
    const right = k.mailer.sent[0]!.code
    const wrong = right === '00000000' ? '11111111' : '00000000'
    for (let left = 4; left >= 1; left--) {
      const answer = await b.post('/api/auth/verify', { email: 'owner@example.com', code: wrong })
      expect(answer.status).toBe(400)
      expect(answer.headers.get('X-Tries-Left')).toBe(String(left))
    }
    expect(
      (await b.post('/api/auth/verify', { email: 'owner@example.com', code: wrong })).status
    ).toBe(410)
    expect(
      (await b.post('/api/auth/verify', { email: 'owner@example.com', code: right })).status
    ).toBe(410)
  })

  it('lets a code expire after ten minutes', async () => {
    const b = browser(k)
    await b.post('/api/auth/code', { email: 'owner@example.com' })
    k.advance(601)
    const late = await b.post('/api/auth/verify', {
      email: 'owner@example.com',
      code: k.mailer.sent[0]!.code,
    })
    expect(late.status).toBe(410)
  })

  it('takes a code typed with a space or a dash', async () => {
    const b = browser(k)
    await b.post('/api/auth/code', { email: 'owner@example.com' })
    const code = k.mailer.sent[0]!.code
    const typed = `${code.slice(0, 4)} ${code.slice(4)}`
    expect(
      (await b.post('/api/auth/verify', { email: 'owner@example.com', code: typed })).status
    ).toBe(200)
  })

  it('makes a browser wait thirty seconds between codes', async () => {
    const b = browser(k)
    expect((await b.post('/api/auth/code', { email: 'owner@example.com' })).status).toBe(200)
    const again = await b.post('/api/auth/code', { email: 'owner@example.com' })
    expect(again.status).toBe(429)
    expect(Number(again.headers.get('Retry-After'))).toBeGreaterThan(0)
    k.advance(31)
    expect((await b.post('/api/auth/code', { email: 'owner@example.com' })).status).toBe(200)
  })

  it('gives a browser that signed in before its own allowance, so strangers cannot lock the owner out', async () => {
    const owner = browser(k)
    await owner.signIn('owner@example.com')
    // Strangers on many networks use up the address's hourly allowance.
    for (let index = 0; index < 6; index++) {
      k.advance(31)
      await browser(k, { ip: `192.0.${index}.1` }).post('/api/auth/code', {
        email: 'owner@example.com',
      })
    }
    k.advance(31)
    expect(
      (
        await browser(k, { ip: '192.0.99.1' }).post('/api/auth/code', {
          email: 'owner@example.com',
        })
      ).status
    ).toBe(429)
    expect((await owner.post('/api/auth/code', { email: 'owner@example.com' })).status).toBe(200)
  })

  it('refuses a request from another site', async () => {
    const response = await k.handle(
      new Request(`${ORIGIN}/api/auth/code`, {
        method: 'POST',
        headers: { Origin: 'https://evil.example', 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'owner@example.com' }),
      })
    )
    expect(response.status).toBe(403)
    expect(k.mailer.sent).toHaveLength(0)
  })

  it('sets the session cookie HttpOnly, Secure and host-only, and signs out by deleting it', async () => {
    const b = browser(k)
    await b.post('/api/auth/code', { email: 'owner@example.com' })
    const verified = await b.post('/api/auth/verify', {
      email: 'owner@example.com',
      code: k.mailer.sent[0]!.code,
    })
    const session = verified.headers
      .getSetCookie()
      .find((line) => line.startsWith('__Host-outlive_session='))!
    expect(session).toMatch(/HttpOnly/)
    expect(session).toMatch(/Secure/)
    expect(session).toMatch(/Path=\//)
    expect(session).not.toMatch(/Domain=/)
    expect((await b.get('/api/account')).status).toBe(200)
    const out = await b.post('/api/auth/signout')
    expect(out.headers.get('Clear-Site-Data')).toBeNull()
    expect((await b.get('/api/account')).status).toBe(401)
  })

  it('ends a session unused for thirty days', async () => {
    const b = browser(k)
    await b.signIn('owner@example.com')
    k.advance(31 * 24 * 3600)
    expect((await b.get('/api/account')).status).toBe(401)
  })
})
