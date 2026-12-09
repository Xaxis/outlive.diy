import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createPlan } from '@outlive/core'
import { browser, keyedBrowser, kit, type Kit } from './test-kit.ts'
import {
  fromBase64Url,
  keyCheck,
  open,
  openPlan,
  randomKey,
  seal,
  sealPlan,
  stretchCode,
  toBase64Url,
  utf8,
} from '../protocol/crypto.ts'
import { KEEP_VERSIONS } from './account.ts'

let k: Kit
beforeEach(async () => {
  k = await kit()
})
afterEach(async () => {
  await k.close()
})

describe('an account’s key', () => {
  it('is adopted from the first browser and refused from a second with another', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    expect((await b.get('/api/account')).body.keyCheck).toBe(await keyCheck(dataKey))
    expect((await b.post('/api/account/key', { keyCheck: await keyCheck(dataKey) })).status).toBe(
      200
    )
    expect(
      (await b.post('/api/account/key', { keyCheck: await keyCheck(randomKey()) })).status
    ).toBe(409)
  })

  it('passes to another browser under a code the service never sees', async () => {
    const { b: first, dataKey } = await keyedBrowser(k)
    const code = 'K7QM-4TZP-WX'
    const sealed = await seal(await stretchCode(code, 'link'), dataKey, 'link')
    expect((await first.post('/api/link', { sealedKey: toBase64Url(sealed) })).status).toBe(200)

    const second = browser(k, { ip: '198.51.100.20' })
    await second.signIn('owner@example.com')
    const offered = await second.post('/api/link/fetch')
    expect(offered.status).toBe(200)
    const opened = await open(
      await stretchCode('k7qm 4tzp wx', 'link'),
      fromBase64Url(offered.body.sealedKey),
      'link'
    )
    expect(toBase64Url(opened)).toBe(toBase64Url(dataKey))
    expect((await second.post('/api/link/done', { keyCheck: await keyCheck(opened) })).status).toBe(
      200
    )
    expect((await second.post('/api/link/fetch')).status).toBe(410)
  })

  it('stops offering a key after five fetches or ten minutes', async () => {
    const { b, dataKey } = await keyedBrowser(k)
    await b.post('/api/link', { sealedKey: toBase64Url(await seal(randomKey(), dataKey, 'link')) })
    for (let index = 0; index < 5; index++)
      expect((await b.post('/api/link/fetch')).status).toBe(200)
    expect((await b.post('/api/link/fetch')).status).toBe(410)
    await b.post('/api/link', { sealedKey: toBase64Url(await seal(randomKey(), dataKey, 'link')) })
    k.advance(601)
    expect((await b.post('/api/link/fetch')).status).toBe(410)
  })
})

describe('plans kept in an account', () => {
  it('stores what a browser sealed and hands it back, versioned', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan({ name: 'Family vault' })
    const sealed = await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan))
    expect((await b.put(`/api/plans/${plan.id}`, { baseVersion: 0, sealed })).body).toEqual({
      id: plan.id,
      version: 1,
    })
    const listed = (await b.get('/api/plans')).body.plans
    expect(listed).toHaveLength(1)
    const back = JSON.parse(
      await openPlan(dataKey, account.id, plan.id, listed[0].version, listed[0].sealed)
    )
    expect(back.name).toBe('Family vault')
  })

  it('refuses a write made from a version that is no longer the newest, and says what is', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan()
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 1,
      sealed: await sealPlan(dataKey, account.id, plan.id, 2, JSON.stringify(plan)),
    })
    const stale = await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 1,
      sealed: await sealPlan(dataKey, account.id, plan.id, 2, JSON.stringify(plan)),
    })
    expect(stale.status).toBe(409)
    expect(stale.body.current.version).toBe(2)
  })

  it('keeps the last twenty versions', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan()
    for (let version = 1; version <= KEEP_VERSIONS + 5; version++)
      await b.put(`/api/plans/${plan.id}`, {
        baseVersion: version - 1,
        sealed: await sealPlan(dataKey, account.id, plan.id, version, JSON.stringify(plan)),
      })
    const versions = (await b.get(`/api/plans/${plan.id}/versions`)).body.versions
    expect(versions).toHaveLength(KEEP_VERSIONS)
    expect(versions[0].version).toBe(KEEP_VERSIONS + 5)
  })

  it('cannot be read or written by another account', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan()
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    const { b: other } = await keyedBrowser(k, 'other@example.com')
    expect((await other.get('/api/plans')).body.plans).toEqual([])
    expect((await other.get(`/api/plans/${plan.id}/versions`)).body.versions).toEqual([])
    await other.del(`/api/plans/${plan.id}`)
    expect((await b.get('/api/plans')).body.plans).toHaveLength(1)
  })
})

describe('deleting', () => {
  it('needs the address typed and a recent sign-in, then leaves nothing of the account', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan()
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    expect((await b.del('/api/account', { confirm: 'someone@else.com' })).status).toBe(400)
    k.advance(16 * 60)
    expect((await b.del('/api/account', { confirm: 'owner@example.com' })).status).toBe(403)
    await b.signIn('owner@example.com')
    expect((await b.del('/api/account', { confirm: 'owner@example.com' })).status).toBe(200)
    for (const table of [
      'accounts',
      'sessions',
      'plans',
      'plan_versions',
      'grants',
      'links',
      'activity',
    ]) {
      const rows = await k.db.query<{ count: number }>(
        `select count(*)::int as count from ${table}`
      )
      expect(rows[0]!.count, table).toBe(0)
    }
    expect((await b.get('/api/account')).status).toBe(401)
  })

  it('starts the key over, dropping what the old key sealed but keeping the account', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan()
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    const fresh = randomKey()
    const reset = await b.post('/api/account/reset-key', {
      confirm: 'owner@example.com',
      keyCheck: await keyCheck(fresh),
    })
    expect(reset.status).toBe(200)
    expect((await b.get('/api/plans')).body.plans).toEqual([])
    expect((await b.get('/api/account')).body).toMatchObject({
      id: account.id,
      keyCheck: await keyCheck(fresh),
    })
  })
})

describe('what the service could read, if it tried', () => {
  it('a plan as stored is sealed: no name, label or structure in the clear', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const plan = createPlan({ name: 'Grandmother bequest' })
    await b.put(`/api/plans/${plan.id}`, {
      baseVersion: 0,
      sealed: await sealPlan(dataKey, account.id, plan.id, 1, JSON.stringify(plan)),
    })
    const rows = await k.db.query<{ sealed: string }>(`select sealed from plans`)
    expect(rows[0]!.sealed).not.toMatch(/Grandmother/)
    expect(Buffer.from(fromBase64Url(rows[0]!.sealed)).toString('latin1')).not.toMatch(
      /Grandmother|schemaVersion/
    )
    void utf8
  })
})
