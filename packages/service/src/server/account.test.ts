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
import { MAX_PASSKEYS, openWithPasskey, sealForPasskey } from '../protocol/passkey.ts'
import { randomBytes } from '../protocol/crypto.ts'

/** What a passkey's authenticator would give for one salt: here, just random bytes per passkey. */
async function passkeyFor(dataKey: Uint8Array<ArrayBuffer>, accountId: string) {
  const credentialId = toBase64Url(randomBytes(32))
  const secret = randomBytes(32)
  const salt = toBase64Url(randomBytes(32))
  const sealedKey = toBase64Url(await sealForPasskey(secret, dataKey, accountId, credentialId))
  return { credentialId, secret, salt, sealedKey }
}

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

describe('passkeys', () => {
  it('open the key in a browser that has only signed in, and nothing else can', async () => {
    const { b: first, account, dataKey } = await keyedBrowser(k)
    const made = await passkeyFor(dataKey, account.id)
    const added = await first.post('/api/passkeys', {
      credentialId: made.credentialId,
      salt: made.salt,
      sealedKey: made.sealedKey,
      provider: 'iCloud Keychain',
      keyCheck: await keyCheck(dataKey),
    })
    expect(added.status).toBe(200)
    expect(added.body.provider).toBe('iCloud Keychain')
    expect((await first.get('/api/account')).body.passkeys).toMatchObject([
      { id: added.body.id, provider: 'iCloud Keychain' },
    ])

    const second = browser(k, { ip: '198.51.100.30' })
    await second.signIn('owner@example.com')
    const [stored] = (await second.get('/api/passkeys')).body.passkeys
    expect(stored).toMatchObject({ credentialId: made.credentialId, salt: made.salt })
    const opened = await openWithPasskey(
      made.secret,
      fromBase64Url(stored.sealedKey),
      account.id,
      made.credentialId
    )
    expect(toBase64Url(opened)).toBe(toBase64Url(dataKey))
    // Another passkey's secret, or the same copy moved to another account, opens nothing.
    await expect(
      openWithPasskey(
        randomBytes(32),
        fromBase64Url(stored.sealedKey),
        account.id,
        made.credentialId
      )
    ).rejects.toThrow()
    await expect(
      openWithPasskey(made.secret, fromBase64Url(stored.sealedKey), 'acc_other', made.credentialId)
    ).rejects.toThrow()

    const stranger = browser(k, { ip: '198.51.100.31' })
    await stranger.signIn('stranger@example.com')
    expect((await stranger.get('/api/passkeys')).body.passkeys).toEqual([])
    expect((await stranger.del(`/api/passkeys/${added.body.id}`)).status).toBe(200)
    expect((await first.get('/api/passkeys')).body.passkeys).toHaveLength(1)
  })

  it('are refused for a key the account has replaced, twice for one passkey, and past the limit', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const made = await passkeyFor(dataKey, account.id)
    const body = { ...made, secret: undefined, provider: 'Something I typed' }
    expect(
      (await b.post('/api/passkeys', { ...body, keyCheck: await keyCheck(randomKey()) })).status
    ).toBe(409)
    const first = await b.post('/api/passkeys', { ...body, keyCheck: await keyCheck(dataKey) })
    expect(first.status).toBe(200)
    // A name that is not on the list is not kept.
    expect(first.body.provider).toBeNull()
    expect(
      (await b.post('/api/passkeys', { ...body, keyCheck: await keyCheck(dataKey) })).status
    ).toBe(409)
    for (let index = 1; index < MAX_PASSKEYS; index++) {
      const another = await passkeyFor(dataKey, account.id)
      expect(
        (await b.post('/api/passkeys', { ...another, keyCheck: await keyCheck(dataKey) })).status
      ).toBe(200)
    }
    const extra = await passkeyFor(dataKey, account.id)
    expect(
      (await b.post('/api/passkeys', { ...extra, keyCheck: await keyCheck(dataKey) })).status
    ).toBe(409)
    expect(
      (
        await b.post('/api/passkeys', {
          ...extra,
          salt: 'short',
          keyCheck: await keyCheck(dataKey),
        })
      ).status
    ).toBe(400)
  })

  it('are removed one at a time, and all at once when the key starts over', async () => {
    const { b, account, dataKey } = await keyedBrowser(k)
    const ids: string[] = []
    for (let index = 0; index < 2; index++) {
      const made = await passkeyFor(dataKey, account.id)
      ids.push(
        (await b.post('/api/passkeys', { ...made, keyCheck: await keyCheck(dataKey) })).body.id
      )
    }
    const removed = await b.del(`/api/passkeys/${ids[0]}`)
    expect(removed.body.credentialId).toEqual(expect.any(String))
    expect((await b.get('/api/passkeys')).body.passkeys).toHaveLength(1)
    await b.post('/api/account/reset-key', {
      confirm: 'owner@example.com',
      keyCheck: await keyCheck(randomKey()),
    })
    expect((await b.get('/api/passkeys')).body.passkeys).toEqual([])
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
    const made = await passkeyFor(dataKey, account.id)
    await b.post('/api/passkeys', { ...made, keyCheck: await keyCheck(dataKey) })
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
      'passkeys',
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
