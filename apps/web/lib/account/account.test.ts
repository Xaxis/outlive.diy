import { afterEach, describe, expect, it, vi } from 'vitest'
import { exampleById, type Plan } from '@outlive/core'
import { keyCheck, randomKey, sealPlan, sha256, toBase64Url, utf8 } from '@outlive/service/protocol'
import { useAccount } from './account.ts'
import { useStore } from '@/lib/store.ts'
import { ACCOUNT_KEY, STORAGE_KEY } from '@/lib/storage.ts'

afterEach(() => {
  vi.restoreAllMocks()
  window.localStorage.clear()
})

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 })

describe('syncing with the account', () => {
  it('will not open an older copy of a plan than this browser has already seen', async () => {
    const key = randomKey()
    const accountId = 'acc_test'
    const plan = exampleById('two-of-three')!
    const digest = toBase64Url(await sha256(utf8(JSON.stringify(plan))))
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        schemaVersion: plan.schemaVersion,
        generator: 'test',
        savedAt: '2026-12-01',
        plans: [plan],
        activePlanId: plan.id,
      })
    )
    window.localStorage.setItem(
      ACCOUNT_KEY,
      JSON.stringify({
        id: accountId,
        key: toBase64Url(key),
        sync: { [plan.id]: { version: 5, digest } },
      })
    )
    useStore.setState({ ready: false, plans: [], activeId: '' })
    useStore.getState().hydrate()

    // The service hands back version 3, a real copy sealed by this account.
    const older = { ...structuredClone(plan), name: 'Before the fixes' } as Plan
    const sealed = await sealPlan(key, accountId, plan.id, 3, JSON.stringify(older))
    const check = await keyCheck(key)
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const path = String(input)
      if (path === '/api/account')
        return json({
          id: accountId,
          createdAt: '2026-12-01',
          keyCheck: check,
          fresh: false,
          sessions: [],
          assistants: [],
          activity: [],
          linkWaitingUntil: null,
          passkeys: [],
        })
      if (path === '/api/plans')
        return json({
          plans: [
            { id: plan.id, version: 3, sealed, updatedAt: '2026-12-01', updatedBy: 'browser' },
          ],
        })
      throw new Error(`unexpected request ${path}`)
    })

    await useAccount.getState().refresh()
    expect(useStore.getState().plans.find((entry) => entry.id === plan.id)?.name).toBe(plan.name)
    expect(useAccount.getState().problem).toMatch(/older copy/)
  })
})
