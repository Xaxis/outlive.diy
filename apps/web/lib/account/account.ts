'use client'

import { create } from 'zustand'
import { SCHEMA_VERSION, inspectDeep, newId, planSchema, type Plan } from '@outlive/core'
import {
  fromBase64Url,
  keyCheck,
  open,
  openPlan,
  openWithPasskey,
  randomCode,
  randomKey,
  seal,
  sealForPasskey,
  sealPlan,
  sha256,
  stretchCode,
  toBase64Url,
  utf8,
} from '@outlive/service/protocol'
import { AccountError, accountApi, type AccountSummary, type RemotePlan } from './client.ts'
import { createPasskey, forgetPasskey, PasskeyError, passkeySecret } from './passkey.ts'
import { readAccount, writeAccount, type StoredAccount } from '@/lib/storage.ts'
import { useStore } from '@/lib/store.ts'

/**
 * An outlive.diy account, from this browser's side.
 *
 * The account holds sealed copies of the plans the reader chooses to keep in
 * it, so an assistant they connect can work on them and another browser can
 * open them. This browser seals a plan before sending it and opens it after
 * fetching it, with a data key that lives here and in the tokens of the
 * assistants the reader approved, and never in the service's database.
 *
 * Syncing is a plain rule. A plan this browser kept is pushed when it changes
 * here and pulled when it changes there. When it changed in both places, the
 * account's version is opened under the plan's own name and this browser's
 * edits are kept beside it as a copy, so nothing anybody did is lost.
 */

export type AccountStatus =
  /** This browser has never signed in, and makes no request. */
  | 'none'
  | 'loading'
  | 'signed-out'
  /** Signed in, but this browser does not hold the account's key yet. */
  | 'needs-key'
  | 'ready'
  | 'offline'

interface AccountState {
  status: AccountStatus
  summary: AccountSummary | null
  /** What the account holds, with each plan's name once opened here. */
  remote: (RemotePlan & { name: string | null })[]
  syncing: boolean
  lastSyncAt: number | null
  problem: string | null

  start: () => Promise<void>
  refresh: () => Promise<void>
  /** After a code is accepted: remember the account, and make or check its key. */
  signedIn: (accountId: string, keyCheck: string | null) => Promise<void>
  signOut: () => Promise<void>
  /** Forget the account on this browser: the key and what was synced, not the plans. */
  forget: () => void
  sync: () => Promise<void>
  keep: (planId: string) => Promise<void>
  release: (planId: string) => Promise<void>
  /** Offer the key to another browser under a code; returns the code to show. */
  offerKey: () => Promise<{ code: string; expiresAt: string }>
  cancelOffer: () => Promise<void>
  /** Take the key another browser offered, opening it with the code it shows. */
  redeem: (code: string) => Promise<void>
  /** Make a passkey that can open the account's key in a new browser. */
  addPasskey: () => Promise<{ provider: string | null }>
  /** Open the account's key in this browser by unlocking a passkey. */
  unlockWithPasskey: () => Promise<void>
  removePasskey: (id: string) => Promise<void>
  /** Start the key over, dropping what the account held under the old one. */
  resetKey: (confirmEmail: string) => Promise<void>
  deleteAccount: (confirmEmail: string) => Promise<void>
  endSession: (id: string) => Promise<void>
  disconnect: (id: string) => Promise<void>
  /** The data key, for an approval on the consent page. */
  dataKey: () => string | null
}

async function digest(plan: Plan): Promise<string> {
  return toBase64Url(await sha256(utf8(JSON.stringify(plan))))
}

/** A plan opened from the account is checked the way an opened plan file is. */
async function openRemote(stored: StoredAccount, remote: RemotePlan): Promise<Plan | null> {
  try {
    const json = await openPlan(
      fromBase64Url(stored.key!),
      stored.id,
      remote.id,
      remote.version,
      remote.sealed
    )
    const parsed = planSchema.safeParse(JSON.parse(json))
    if (!parsed.success || parsed.data.schemaVersion > SCHEMA_VERSION) return null
    if (inspectDeep(parsed.data).some((hit) => hit.strength === 'refuse')) return null
    return parsed.data
  } catch {
    return null
  }
}

function changedBy(summary: AccountSummary | null, updatedBy: string): string {
  if (updatedBy === 'browser') return 'Another browser'
  return summary?.assistants.find((entry) => entry.id === updatedBy)?.name ?? 'An assistant'
}

let running: Promise<void> | null = null
let watching = false

export const useAccount = create<AccountState>()((set, get) => {
  /** Write the stored record and keep the summary's view of it in step. */
  const save = (next: StoredAccount | null) => writeAccount(next)

  async function load() {
    const stored = readAccount()
    if (!stored) {
      set({ status: 'none', summary: null, remote: [] })
      return
    }
    try {
      const summary = await accountApi.summary()
      if (summary.id !== stored.id) {
        // Signed in to a different account in another tab: start this one's record fresh.
        save({ id: summary.id, key: null, sync: {} })
        return get().signedIn(summary.id, summary.keyCheck)
      }
      const held = stored.key ? await keyCheck(fromBase64Url(stored.key)) : null
      if (summary.keyCheck === null) {
        // A new account: this browser makes its key.
        const key = randomKey()
        await accountApi.adoptKey(await keyCheck(key))
        save({ ...stored, key: toBase64Url(key) })
        set({
          summary: { ...summary, keyCheck: await keyCheck(key) },
          status: 'ready',
          problem: null,
        })
      } else if (held !== summary.keyCheck) {
        if (stored.key) save({ ...stored, key: null, sync: {} })
        set({ summary, status: 'needs-key', problem: null })
      } else set({ summary, status: 'ready', problem: null })
    } catch (error) {
      if (error instanceof AccountError && error.status === 401)
        set({ status: 'signed-out', summary: null })
      else
        set({ status: 'offline', problem: error instanceof Error ? error.message : String(error) })
    }
  }

  async function runSync() {
    const stored = readAccount()
    if (!stored?.key || get().status !== 'ready') return
    set({ syncing: true })
    try {
      const { plans: remote } = await accountApi.plans()
      const sync = { ...stored.sync }
      const store = useStore.getState()
      const older: string[] = []
      for (const entry of remote) {
        const known = sync[entry.id]
        const here = useStore.getState().plans.find((plan) => plan.id === entry.id)
        if (known && entry.version < known.version) {
          // A sealed copy cannot be forged, but an old one can be offered
          // again: keep what this browser has, and say so.
          older.push(here?.name ?? entry.id)
          continue
        }
        if (known && entry.version === known.version) {
          if (!here) {
            // Removed from this browser after it was kept: remove it from the account too.
            await accountApi.deletePlan(entry.id)
            delete sync[entry.id]
            continue
          }
          const now = await digest(here)
          if (now !== known.digest) {
            const version = known.version + 1
            try {
              await accountApi.putPlan(
                entry.id,
                known.version,
                await sealPlan(
                  fromBase64Url(stored.key),
                  stored.id,
                  entry.id,
                  version,
                  JSON.stringify(here)
                )
              )
              sync[entry.id] = { version, digest: now }
            } catch (error) {
              // Somebody else wrote first; the next pass opens theirs.
              if (!(error instanceof AccountError && error.status === 409)) throw error
            }
          }
          continue
        }
        const plan = await openRemote(stored, entry)
        if (!plan) continue
        const who = changedBy(get().summary, entry.updatedBy)
        const theirs = await digest(plan)
        const mine = here ? await digest(here) : null
        const editedHere = here !== undefined && mine !== (known ? known.digest : theirs)
        if (here && editedHere) {
          // Changed in both places. Keep this browser's edits as a copy of their own.
          const copy = {
            ...structuredClone(here),
            id: newId('plan'),
            name: `${here.name} (edited here)`,
          } as Plan
          store.addPlan(copy)
          useStore.getState().receivePlan(plan, {
            message: `${plan.name} changed in your account while you edited it here`,
            detail: `${who} changed it. The account's version is open; your edits are kept as "${copy.name}".`,
          })
        } else if (mine !== theirs) {
          const added = plan.changes.length - (here?.changes.length ?? 0)
          const errands =
            added > 0 ? plan.changes.slice(-added).filter((change) => change.doneAt === null) : []
          useStore.getState().receivePlan(plan, {
            message: here ? `${who} changed ${plan.name}` : `${plan.name} came from your account`,
            detail: errands.length
              ? `Things to do now: ${errands.map((change) => change.text).join('; ')}`
              : here
                ? 'Undo puts it back, here and in your account.'
                : undefined,
          })
        }
        sync[entry.id] = { version: entry.version, digest: theirs }
      }
      // Kept plans the account no longer holds were removed there; they stay here, unkept.
      for (const planId of Object.keys(sync))
        if (!remote.some((entry) => entry.id === planId)) delete sync[planId]
      save({ ...stored, sync })
      const plans = useStore.getState().plans
      set({
        remote: remote
          .filter((entry) => sync[entry.id])
          .map((entry) => ({
            ...entry,
            version: sync[entry.id]!.version,
            name: plans.find((plan) => plan.id === entry.id)?.name ?? null,
          })),
        lastSyncAt: Date.now(),
        problem: older.length
          ? `Your account offered an older copy of ${older.join(', ')} than this browser has already seen, so it was not opened. The copy here is unchanged.`
          : null,
      })
    } catch (error) {
      if (error instanceof AccountError && error.status === 401) set({ status: 'signed-out' })
      else set({ problem: error instanceof Error ? error.message : String(error) })
    } finally {
      set({ syncing: false })
    }
  }

  function watch() {
    if (watching || typeof window === 'undefined') return
    watching = true
    let timer: ReturnType<typeof setTimeout> | null = null
    const soon = (delay: number) => {
      if (timer) clearTimeout(timer)
      timer = setTimeout(() => void get().sync(), delay)
    }
    // A change here goes up a moment after the typing stops.
    useStore.subscribe((state, previous) => {
      if (state.plans !== previous.plans && Object.keys(readAccount()?.sync ?? {}).length)
        soon(1500)
    })
    // A change there comes down when the reader looks back at the page, and
    // every so often while they are looking at it.
    window.addEventListener('focus', () => soon(200))
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') soon(200)
    })
    setInterval(() => {
      if (document.visibilityState === 'visible') void get().sync()
    }, 45_000)
  }

  return {
    status: 'none',
    summary: null,
    remote: [],
    syncing: false,
    lastSyncAt: null,
    problem: null,

    start: async () => {
      if (!readAccount()) return
      set({ status: 'loading' })
      await load()
      watch()
      await get().sync()
    },

    refresh: async () => {
      await load()
      await get().sync()
    },

    signedIn: async (accountId, check) => {
      const stored = readAccount()
      save(stored?.id === accountId ? stored : { id: accountId, key: null, sync: {} })
      void check
      set({ status: 'loading' })
      await load()
      watch()
      await get().sync()
    },

    signOut: async () => {
      await accountApi.signOut().catch(() => undefined)
      set({ status: 'signed-out', summary: null, remote: [] })
    },

    forget: () => {
      save(null)
      set({ status: 'none', summary: null, remote: [] })
    },

    sync: async () => {
      running ??= runSync().finally(() => {
        running = null
      })
      return running
    },

    keep: async (planId) => {
      const stored = readAccount()
      const plan = useStore.getState().plans.find((entry) => entry.id === planId)
      if (!stored?.key || !plan) return
      try {
        await accountApi.putPlan(
          planId,
          0,
          await sealPlan(fromBase64Url(stored.key), stored.id, planId, 1, JSON.stringify(plan))
        )
        save({
          ...stored,
          sync: { ...stored.sync, [planId]: { version: 1, digest: await digest(plan) } },
        })
      } catch (error) {
        if (!(error instanceof AccountError && error.status === 409)) throw error
      }
      await get().sync()
    },

    release: async (planId) => {
      const stored = readAccount()
      if (!stored) return
      await accountApi.deletePlan(planId)
      const sync = { ...stored.sync }
      delete sync[planId]
      save({ ...stored, sync })
      await get().sync()
    },

    offerKey: async () => {
      const stored = readAccount()
      if (!stored?.key) throw new Error('This browser does not hold the key.')
      const code = randomCode(10)
      const sealed = await seal(
        await stretchCode(code, `link ${stored.id}`),
        fromBase64Url(stored.key),
        `link ${stored.id}`
      )
      const { expiresAt } = await accountApi.offerKey(toBase64Url(sealed))
      await load()
      return { code: `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`, expiresAt }
    },

    cancelOffer: async () => {
      await accountApi.cancelOffer()
      await load()
    },

    redeem: async (code) => {
      const stored = readAccount()
      if (!stored) throw new Error('Sign in first.')
      const { sealedKey, triesLeft } = await accountApi.fetchOffer()
      let key: Uint8Array<ArrayBuffer>
      try {
        key = await open(
          await stretchCode(code, `link ${stored.id}`),
          fromBase64Url(sealedKey),
          `link ${stored.id}`
        )
      } catch {
        throw new Error(
          triesLeft > 0
            ? `That code does not open it. ${triesLeft} ${triesLeft === 1 ? 'try' : 'tries'} left.`
            : 'That code does not open it, and the offer is used up. Show a new code on the other browser.'
        )
      }
      await accountApi.finishOffer(await keyCheck(key))
      save({ ...stored, key: toBase64Url(key), sync: {} })
      await get().refresh()
    },

    addPasskey: async () => {
      const stored = readAccount()
      if (!stored?.key) throw new PasskeyError('This browser does not hold the key.')
      const { passkeys } = await accountApi.passkeys()
      const made = await createPasskey(
        stored.id,
        passkeys.map((entry) => entry.credentialId)
      )
      const key = fromBase64Url(stored.key)
      const sealed = await sealForPasskey(made.secret, key, stored.id, made.credentialId)
      try {
        const added = await accountApi.addPasskey({
          credentialId: made.credentialId,
          salt: made.salt,
          sealedKey: toBase64Url(sealed),
          provider: made.provider,
          keyCheck: await keyCheck(key),
        })
        await load()
        return { provider: added.provider }
      } catch (error) {
        await forgetPasskey(made.credentialId)
        throw error
      }
    },

    unlockWithPasskey: async () => {
      const stored = readAccount()
      if (!stored) throw new PasskeyError('Sign in first.')
      const { passkeys } = await accountApi.passkeys()
      if (!passkeys.length) throw new PasskeyError('This account has no passkeys yet.')
      const { credentialId, secret } = await passkeySecret(passkeys)
      const entry = passkeys.find((passkey) => passkey.credentialId === credentialId)
      if (!entry) throw new PasskeyError('That passkey does not open this account.')
      let key: Uint8Array<ArrayBuffer>
      try {
        key = await openWithPasskey(secret, fromBase64Url(entry.sealedKey), stored.id, credentialId)
      } catch {
        throw new PasskeyError('That passkey does not open this account’s key.')
      }
      if ((await keyCheck(key)) !== get().summary?.keyCheck)
        throw new PasskeyError(
          'That passkey holds a key this account has since replaced. Remove it and add a new one.'
        )
      save({ ...stored, key: toBase64Url(key), sync: {} })
      await get().refresh()
    },

    removePasskey: async (id) => {
      const { credentialId } = await accountApi.removePasskey(id)
      if (credentialId) await forgetPasskey(credentialId)
      await load()
    },

    resetKey: async (confirmEmail) => {
      const stored = readAccount()
      if (!stored) return
      const key = randomKey()
      const { passkeys } = await accountApi.passkeys().catch(() => ({ passkeys: [] }))
      await accountApi.resetKey(confirmEmail, await keyCheck(key))
      save({ id: stored.id, key: toBase64Url(key), sync: {} })
      // The passkeys held the old key, and the account has dropped them.
      for (const passkey of passkeys) await forgetPasskey(passkey.credentialId)
      await get().refresh()
    },

    deleteAccount: async (confirmEmail) => {
      await accountApi.deleteAccount(confirmEmail)
      save(null)
      set({ status: 'none', summary: null, remote: [] })
    },

    endSession: async (id) => {
      await accountApi.endSession(id)
      await load()
    },

    disconnect: async (id) => {
      await accountApi.disconnect(id)
      await load()
    },

    dataKey: () => readAccount()?.key ?? null,
  }
})

/** Which of this browser's plans are kept in the account. */
export function keptPlanIds(): Set<string> {
  return new Set(Object.keys(readAccount()?.sync ?? {}))
}
