'use client'

/**
 * Application state.
 *
 * One store holds every plan open in the session: the one the user runs, and
 * any drafts beside it. Drafts are first-class rather than a mode, because
 * comparing candidates is the main thing a planner is for and a tool that makes
 * you overwrite the current plan to try an idea is a tool you stop trying ideas
 * in.
 *
 * Undo is a stack of whole-plan snapshots. Plans are small and structurally
 * shared, so the simple thing is also the cheap thing, and it means undo can
 * never disagree with what an edit actually did.
 */

import { create } from 'zustand'
import { immer } from 'zustand/middleware/immer'
import { original } from 'immer'
import {
  createDevice,
  createKey,
  createLocation,
  createPerson,
  createPlan,
  createSpendPath,
  createVerification,
  createWallet,
  exampleById,
  inspectDeep,
  letterLabel,
  numberLabel,
  parsePlanFile,
  parseVendorData,
  pendingChanges,
  today,
  type Device,
  type Id,
  type Key,
  type Location,
  type Person,
  type Plan,
  type Ref,
  type Verification,
  type VendorData,
  type Wallet,
} from '@outlive/core'
import {
  clearStoredFile,
  defaultPreferences,
  eraseEverything,
  makeFile,
  readPreferences,
  readStoredFile,
  readVendorData,
  UNREADABLE_KEY,
  saveToDisk,
  suggestedFilename,
  writePreferences,
  writeStoredFile,
  writeVendorData,
  type Persistence,
  type Preferences,
  readUnsaved,
  writeUnsaved,
} from './storage.ts'

export type EntityKind = 'location' | 'person' | 'device' | 'key' | 'wallet' | 'verification'

export interface Toast {
  id: number
  tone: 'ok' | 'warn' | 'error'
  message: string
  detail?: string
  /**
   * The change this reports is the last undo step, so the toast offers Undo.
   * A button and not a shortcut in the text: a phone has no Cmd-Z, and hides
   * the top bar's undo button for room.
   */
  undoable?: boolean
}

interface Snapshot {
  plans: Plan[]
  activeId: Id
}

interface StoreState {
  /** False until local storage has been read, which cannot happen during render. */
  ready: boolean
  plans: Plan[]
  activeId: Id
  /** The plan the current one is being compared against, if any. */
  compareId: Id | null
  selection: Ref | null
  preferences: Preferences
  vendorData: VendorData | null
  past: Snapshot[]
  future: Snapshot[]
  toast: Toast | null
  /**
   * Whether anything has changed since the last save to a file. Set by every
   * action that changes what is open, not only by field edits: renaming,
   * forking and removing a plan are all things somebody would be unhappy to
   * lose.
   */
  dirty: boolean
  /** When the last edit landed, for coalescing a burst of typing into one step. */
  lastEditAt: number

  hydrate: () => void
  edit: (recipe: (plan: Plan) => void, options?: { silent?: boolean }) => void
  undo: () => void
  redo: () => void

  setActive: (id: Id) => void
  setCompare: (id: Id | null) => void
  select: (ref: Ref | null) => void

  startPlan: (name?: string) => void
  /** A whole plan built elsewhere, such as from a shape, opened as current. */
  addPlan: (plan: Plan) => void
  /**
   * Put a fix's plan in place of the active one, keeping its identity. One
   * undo step, because "that made it worse" is the likeliest next thought.
   */
  applyPlan: (next: Plan) => void
  /**
   * A plan as the account has it, changed by an assistant or another browser:
   * it replaces this browser's copy, or arrives as a new one, as one undo
   * step, and the toast says who changed it. Undo puts it back here, and the
   * next sync puts it back in the account.
   */
  receivePlan: (plan: Plan, toast?: { message: string; detail?: string }) => void
  /**
   * Make a draft the plan: its content replaces the baseline's, which keeps
   * its name and identity, and the draft goes. One undo step.
   */
  adoptDraft: (draftId: Id, baselineId: Id) => void
  openExample: (id: string) => void
  forkAsDraft: (id: Id) => void
  renamePlan: (id: Id, name: string) => void
  removePlan: (id: Id) => void

  addEntity: (kind: EntityKind) => Id | null
  removeEntity: (kind: EntityKind, id: Id) => void

  importFile: (text: string) => void
  save: () => Promise<void>
  setPersistence: (mode: Persistence) => void
  setTheme: (theme: Preferences['theme']) => void
  setDepth: (depth: Preferences['depth']) => void
  acknowledgeScope: () => void
  eraseLocal: () => void
  setVendorData: (data: VendorData | null) => void
  notify: (toast: Omit<Toast, 'id'>) => void
  dismissToast: () => void
}

const HISTORY_LIMIT = 60

/** A plan's name without what drafting added to it, so drafts of drafts do
 * not grow a tail of suffixes. */
export function baseName(name: string): string {
  return name.replace(/(?:, fixed| \(draft\))+$/, '')
}

/**
 * Edits closer together than this are one undo step.
 *
 * Every field commits on each keystroke, so without this, undo walks back one
 * character at a time and the sixty-step history covers about one sentence.
 * Bursts are what people actually mean by "the last thing I did".
 */
const COALESCE_MS = 500

/**
 * Push the state as it was *before* this change.
 *
 * The subtlety worth a comment: inside an immer producer, `state.plans` is a
 * draft. Storing that draft and then mutating it would store the result of the
 * change rather than what preceded it, and undo would silently do nothing.
 * `original` reaches past the draft to the value the producer started with.
 */
function remember(state: StoreState): void {
  state.past.push({
    plans: original(state.plans) ?? state.plans,
    activeId: state.activeId,
  })
  if (state.past.length > HISTORY_LIMIT) state.past.shift()
  state.future = []
}

function persist(state: StoreState): void {
  if (state.preferences.persistence !== 'local') return
  writeStoredFile(makeFile(state.plans, state.activeId))
  if (state.dirty) writeUnsaved(true)
}

/**
 * Paint the chosen theme now. The script in the document's head paints it
 * before first paint and follows the system while the choice is "system";
 * this is the same decision for a choice made while the page is open, so
 * every place that changes the theme changes what is on the screen.
 */
/** The theme painted now: light or dark, whatever was chosen to get there. */
export function shownTheme(): 'light' | 'dark' {
  if (typeof document === 'undefined') return 'light'
  return document.documentElement.getAttribute('data-theme') === 'dark' ? 'dark' : 'light'
}

export function applyTheme(theme: Preferences['theme']): void {
  if (typeof document === 'undefined') return
  const resolved =
    theme === 'system'
      ? typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-color-scheme: dark)').matches
        ? 'dark'
        : 'light'
      : theme
  document.documentElement.setAttribute('data-theme', resolved)
}

export const useStore = create<StoreState>()(
  immer((set, get) => ({
    ready: false,
    plans: [],
    activeId: '',
    compareId: null,
    selection: null,
    preferences: defaultPreferences,
    vendorData: null,
    past: [],
    future: [],
    toast: null,
    dirty: false,
    lastEditAt: 0,

    hydrate: () => {
      const preferences = readPreferences()
      const stored =
        preferences.persistence === 'local' ? readStoredFile() : ({ kind: 'empty' } as const)
      const vendors = readVendorData()
      const parsedVendors = vendors === null ? null : parseVendorData(vendors)
      set((state) => {
        state.preferences = preferences
        state.ready = true
        if (stored.kind === 'ok' && stored.file.plans.length > 0) {
          state.plans = stored.file.plans
          state.activeId = stored.file.activePlanId ?? stored.file.plans[0].id
          state.dirty = readUnsaved()
        }
        if (parsedVendors?.ok) state.vendorData = parsedVendors.value
      })
      if (stored.kind === 'unreadable') {
        get().notify({
          tone: 'error',
          message: 'Something was stored here that this build cannot read',
          detail: `${stored.problems[0]} It has been set aside rather than overwritten, and it is listed on the plan file page under ${UNREADABLE_KEY}.`,
        })
      }
    },

    edit: (recipe, options = {}) => {
      set((state) => {
        const plan = state.plans.find((entry) => entry.id === state.activeId)
        if (!plan) return
        const now = Date.now()
        if (!options.silent && now - state.lastEditAt > COALESCE_MS) {
          remember(state as StoreState)
        }
        state.lastEditAt = now
        recipe(plan)
        plan.updatedAt = today()
        state.dirty = true
      })
      persist(get())
    },

    undo: () => {
      set((state) => {
        state.lastEditAt = 0
        // A toast offering to undo a change is about the state it announced;
        // once history has moved, its button would undo something else.
        if (state.toast?.undoable) state.toast = null
        const previous = state.past.pop()
        if (!previous) return
        state.future.push({
          plans: original(state.plans) ?? state.plans,
          activeId: state.activeId,
        })
        state.plans = previous.plans
        state.activeId = previous.activeId
        state.dirty = true
      })
      persist(get())
    },

    redo: () => {
      set((state) => {
        if (state.toast?.undoable) state.toast = null
        state.lastEditAt = 0
        const next = state.future.pop()
        if (!next) return
        state.past.push({
          plans: original(state.plans) ?? state.plans,
          activeId: state.activeId,
        })
        state.plans = next.plans
        state.activeId = next.activeId
        state.dirty = true
      })
      persist(get())
    },

    setActive: (id) => {
      set((state) => {
        state.activeId = id
        state.selection = null
        if (state.compareId === id) state.compareId = null
      })
      // Remembered, so the app reopens on the plan you had open, and so the
      // landing page can hand a choice of plan to the app document.
      persist(get())
    },

    setCompare: (id) =>
      set((state) => {
        state.compareId = id
      }),

    select: (ref) =>
      set((state) => {
        state.selection = ref
      }),

    startPlan: (name) => {
      // Never write over what is stored without reading it first. The
      // landing page can start a plan before anything has hydrated.
      if (!get().ready) get().hydrate()
      const plan = createPlan({ name: name ?? 'My plan' })
      set((state) => {
        remember(state as StoreState)
        state.plans.push(plan)
        state.activeId = plan.id
        state.selection = null
        state.dirty = true
      })
      persist(get())
    },

    addPlan: (plan) => {
      // Never write over what is stored without reading it first. The
      // landing page can start a plan before anything has hydrated.
      if (!get().ready) get().hydrate()
      set((state) => {
        remember(state as StoreState)
        state.plans.push(plan)
        state.activeId = plan.id
        state.selection = null
        state.dirty = true
      })
      persist(get())
    },

    receivePlan: (plan, toast) => {
      if (!get().ready) get().hydrate()
      set((state) => {
        state.lastEditAt = 0
        remember(state as StoreState)
        const index = state.plans.findIndex((entry) => entry.id === plan.id)
        if (index >= 0) state.plans[index] = plan
        else state.plans.push(plan)
        if (!state.plans.some((entry) => entry.id === state.activeId)) state.activeId = plan.id
        state.dirty = true
      })
      persist(get())
      if (toast) get().notify({ tone: 'ok', ...toast, undoable: true })
    },

    applyPlan: (next) => {
      // Its own undo step, never folded into whatever was typed just before.
      set((state) => {
        state.lastEditAt = 0
      })
      get().edit((draft) => {
        const { id, name, kind, createdAt } = draft
        const before = structuredClone(original(draft) ?? draft) as Plan
        // The plan changes in one click and the world does not: what the
        // change asks somebody to go and do is kept, to be ticked off.
        const changes = [...before.changes, ...pendingChanges(before, next, today())]
        Object.assign(draft, structuredClone(next), { id, name, kind, createdAt, changes })
      })
    },

    adoptDraft: (draftId, baselineId) => {
      set((state) => {
        const draft = state.plans.find((plan) => plan.id === draftId)
        const baseline = state.plans.find((plan) => plan.id === baselineId)
        if (!draft || !baseline) return
        remember(state as StoreState)
        const { id, name, kind, createdAt } = baseline
        const from = structuredClone(original(baseline) ?? baseline) as Plan
        const to = structuredClone(original(draft) ?? draft) as Plan
        Object.assign(baseline, to, {
          id,
          name,
          kind,
          createdAt,
          updatedAt: today(),
          // Measured from the plan being replaced, so errands the draft
          // collected on the way are not counted twice.
          changes: [...from.changes, ...pendingChanges(from, to, today())],
        })
        state.plans = state.plans.filter((plan) => plan.id !== draftId)
        state.activeId = baselineId
        state.compareId = null
        state.selection = null
        state.dirty = true
      })
      persist(get())
    },

    openExample: (exampleId) => {
      // Never write over what is stored without reading it first. The
      // landing page can start a plan before anything has hydrated.
      if (!get().ready) get().hydrate()
      const example = exampleById(exampleId)
      if (!example) return
      // A fresh id every time, so opening the same example twice gives two
      // plans rather than silently replacing the first.
      const plan = { ...example, id: `${example.id}-${Math.random().toString(36).slice(2, 8)}` }
      set((state) => {
        remember(state as StoreState)
        state.plans.push(plan)
        state.activeId = plan.id
        state.selection = null
        state.dirty = true
      })
      persist(get())
    },

    forkAsDraft: (id) => {
      const source = get().plans.find((plan) => plan.id === id)
      if (!source) return
      const draft: Plan = {
        ...structuredClone(source),
        id: `${source.id}-draft-${Math.random().toString(36).slice(2, 8)}`,
        // The top bar and the plan menu already say draft; the name stays.
        name: baseName(source.name),
        kind: 'draft',
        createdAt: today(),
        updatedAt: today(),
      }
      set((state) => {
        remember(state as StoreState)
        state.plans.push(draft)
        state.compareId = source.id
        state.activeId = draft.id
        state.dirty = true
      })
      persist(get())
      get().notify({
        tone: 'ok',
        message: 'Draft created',
        detail:
          'Change it freely. The comparison view shows which findings your changes close and which they open.',
      })
    },

    renamePlan: (id, name) => {
      set((state) => {
        const plan = state.plans.find((entry) => entry.id === id)
        if (plan) plan.name = name
        state.dirty = true
      })
      persist(get())
    },

    removePlan: (id) => {
      set((state) => {
        remember(state as StoreState)
        state.plans = state.plans.filter((plan) => plan.id !== id)
        if (state.activeId === id) state.activeId = state.plans[0]?.id ?? ''
        if (state.compareId === id) state.compareId = null
        state.dirty = true
      })
      persist(get())
    },

    addEntity: (kind) => {
      const plan = get().plans.find((entry) => entry.id === get().activeId)
      if (!plan) return null
      let created: Id | null = null
      get().edit((draft) => {
        switch (kind) {
          case 'location': {
            const location = createLocation({
              label: letterLabel(
                'Site',
                draft.locations.map((entry) => entry.label)
              ),
              kind: draft.locations.length === 0 ? 'home' : 'other',
              travelMinutes: draft.locations.length === 0 ? 0 : null,
            })
            draft.locations.push(location)
            created = location.id
            break
          }
          case 'person': {
            const person = createPerson({
              label: numberLabel(
                'Successor',
                draft.people.map((entry) => entry.label)
              ),
            })
            draft.people.push(person)
            created = person.id
            break
          }
          case 'device': {
            const device = createDevice({
              label: letterLabel(
                'Signer',
                draft.devices.map((entry) => entry.label)
              ),
            })
            draft.devices.push(device)
            created = device.id
            break
          }
          case 'key': {
            // On the first device nothing signs with yet. Walking the steps in
            // order means the device was described one step ago, and a key
            // that ignored it read as "no device, no backup" and failed.
            const used = new Set(draft.keys.map((entry) => entry.deviceId))
            const free = draft.devices.find((device) => !used.has(device.id))
            const key = createKey({
              label: letterLabel(
                'Key',
                draft.keys.map((entry) => entry.label)
              ),
              deviceId: free?.id ?? null,
            })
            draft.keys.push(key)
            created = key.id
            break
          }
          case 'wallet': {
            // Spent with the keys already described, a majority of them, rather
            // than with none: a wallet of one-of-nothing is three critical
            // findings for having followed the steps in order.
            const keyIds = draft.keys.map((entry) => entry.id)
            const wallet = createWallet({
              label: draft.wallets.length === 0 ? 'Vault' : `Wallet ${draft.wallets.length + 1}`,
              paths: [
                createSpendPath({
                  threshold: keyIds.length <= 1 ? 1 : Math.floor(keyIds.length / 2) + 1,
                  keyIds,
                }),
              ],
            })
            draft.wallets.push(wallet)
            created = wallet.id
            break
          }
          case 'verification': {
            const verification = createVerification({ subject: { type: 'plan', id: draft.id } })
            draft.verifications.push(verification)
            created = verification.id
            break
          }
        }
      })
      return created
    },

    removeEntity: (kind, id) => {
      get().edit((draft) => {
        switch (kind) {
          case 'location':
            draft.locations = draft.locations.filter((entry) => entry.id !== id)
            for (const location of draft.locations) {
              if (location.custodianId === id) location.custodianId = null
            }
            for (const device of draft.devices) {
              if (device.pin.locationId === id) device.pin.locationId = null
            }
            for (const key of draft.keys) {
              if (key.deviceLocationId === id) key.deviceLocationId = null
              for (const backup of key.backups) {
                if (backup.locationId === id) backup.locationId = null
              }
              key.passphrase.locationIds = key.passphrase.locationIds.filter(
                (entry) => entry !== id
              )
            }
            for (const wallet of draft.wallets) {
              for (const backup of wallet.configBackups) {
                if (backup.locationId === id) backup.locationId = null
              }
            }
            break
          case 'person':
            draft.people = draft.people.filter((entry) => entry.id !== id)
            for (const location of draft.locations) {
              location.access = location.access.filter((entry) => entry.personId !== id)
              if (location.custodianId === id) location.custodianId = null
            }
            for (const device of draft.devices) {
              device.pin.knownBy = device.pin.knownBy.filter((entry) => entry !== id)
            }
            for (const key of draft.keys) {
              if (key.heldBy === id) key.heldBy = null
              key.passphrase.knownBy = key.passphrase.knownBy.filter((entry) => entry !== id)
            }
            break
          case 'device':
            draft.devices = draft.devices.filter((entry) => entry.id !== id)
            for (const key of draft.keys) {
              if (key.deviceId === id) key.deviceId = null
            }
            break
          case 'key':
            draft.keys = draft.keys.filter((entry) => entry.id !== id)
            for (const wallet of draft.wallets) {
              for (const path of wallet.paths) {
                path.keyIds = path.keyIds.filter((entry) => entry !== id)
              }
            }
            break
          case 'wallet':
            draft.wallets = draft.wallets.filter((entry) => entry.id !== id)
            break
          case 'verification':
            draft.verifications = draft.verifications.filter((entry) => entry.id !== id)
            break
        }
        draft.verifications = draft.verifications.filter(
          (verification) => verification.subject.id !== id
        )
      })
      set((state) => {
        if (state.selection?.id === id) state.selection = null
      })
    },

    importFile: (text) => {
      let parsed: unknown
      try {
        parsed = JSON.parse(text)
      } catch {
        get().notify({
          tone: 'error',
          message: 'That file is not readable',
          detail: 'It is not valid JSON. If you edited it by hand, something is unbalanced.',
        })
        return
      }

      // A file carrying secrets is refused at the door rather than loaded and
      // then quietly written back to local storage.
      const found = inspectDeep(parsed)
      const hits = found.filter((hit) => hit.strength === 'refuse')
      if (hits.length > 0) {
        get().notify({
          tone: 'error',
          message: 'That file contains key material',
          detail: `${hits[0].field}: ${hits[0].found}. This app will not hold it, not even long enough to show it to you. Remove it from the file and try again.`,
        })
        return
      }

      const result = parsePlanFile(parsed)
      if (!result.ok) {
        get().notify({
          tone: 'error',
          message: 'That file is not a plan this build can read',
          detail: result.problems.slice(0, 3).join(' · '),
        })
        return
      }

      set((state) => {
        remember(state as StoreState)
        state.plans = result.value.plans
        state.activeId = result.value.activePlanId ?? result.value.plans[0].id
        state.compareId = null
        state.selection = null
        state.dirty = false
      })
      persist(get())
      // A warning is not a reason to refuse a file, and it is a reason to say
      // something. A plan that has been edited by hand, written by an older
      // build, or handed over by somebody else is exactly where an address or
      // a real name accumulates, and "Opened the plan" is the moment the
      // reader is looking.
      const warnings = found.filter((hit) => hit.strength === 'warn')
      get().notify(
        warnings.length > 0
          ? {
              tone: 'warn',
              message: `Opened, with ${warnings.length === 1 ? 'something' : `${warnings.length} things`} worth looking at`,
              detail: `${warnings[0].field}: ${warnings[0].reason} ${
                warnings.length > 1 ? `And ${warnings.length - 1} more like it. ` : ''
              }Nothing was refused, so it is all in the file as it stands.`,
            }
          : {
              tone: 'ok',
              message: `Opened ${result.value.plans.length === 1 ? 'the plan' : `${result.value.plans.length} plans`}`,
              detail: `Saved ${result.value.savedAt} by ${result.value.generator}.`,
            }
      )
    },

    save: async () => {
      const state = get()
      const active = state.plans.find((plan) => plan.id === state.activeId)
      const outcome = await saveToDisk(
        makeFile(state.plans, state.activeId),
        suggestedFilename(active?.name ?? 'plan')
      )
      if (outcome !== 'cancelled') {
        set((state) => {
          state.dirty = false
        })
        writeUnsaved(false)
        get().notify(
          outcome === 'saved'
            ? {
                tone: 'ok',
                message: 'Saved',
                detail: 'The file is yours. Nothing left this browser.',
              }
            : {
                tone: 'ok',
                message: 'Downloaded',
                detail:
                  'Check it is in your downloads, then keep a copy somewhere other than this machine. Nothing left this browser.',
              }
        )
      }
    },

    setPersistence: (mode) => {
      set((state) => {
        state.preferences.persistence = mode
      })
      const preferences = get().preferences
      writePreferences(preferences)
      if (mode === 'memory') {
        clearStoredFile()
        get().notify({
          tone: 'ok',
          message: 'Nothing is being written to this browser',
          detail: 'Save to a file before you close the tab, or the plan is gone.',
        })
      } else {
        persist(get())
      }
    },

    setTheme: (theme) => {
      set((state) => {
        state.preferences.theme = theme
      })
      writePreferences(get().preferences)
      applyTheme(theme)
    },

    setDepth: (depth) => {
      set((state) => {
        state.preferences.depth = depth
      })
      writePreferences(get().preferences)
    },

    acknowledgeScope: () => {
      set((state) => {
        state.preferences.scopeAcknowledged = true
      })
      writePreferences(get().preferences)
    },

    eraseLocal: () => {
      eraseEverything()
      set((state) => {
        state.plans = []
        state.activeId = ''
        state.compareId = null
        state.selection = null
        state.past = []
        state.future = []
        state.preferences = defaultPreferences
        state.vendorData = null
        state.dirty = false
      })
    },

    setVendorData: (data) => {
      set((state) => {
        state.vendorData = data
      })
      writeVendorData(data)
    },

    notify: (toast) =>
      set((state) => {
        state.toast = { ...toast, id: Date.now() }
      }),

    dismissToast: () =>
      set((state) => {
        state.toast = null
      }),
  }))
)

// --- selectors --------------------------------------------------------------

export function useActivePlan(): Plan | null {
  return useStore((state) => state.plans.find((plan) => plan.id === state.activeId) ?? null)
}

export function useComparePlan(): Plan | null {
  return useStore((state) =>
    state.compareId ? (state.plans.find((plan) => plan.id === state.compareId) ?? null) : null
  )
}

export type Entity = Location | Person | Device | Key | Wallet | Verification

export function entitiesOf(plan: Plan, kind: EntityKind): Entity[] {
  switch (kind) {
    case 'location':
      return plan.locations
    case 'person':
      return plan.people
    case 'device':
      return plan.devices
    case 'key':
      return plan.keys
    case 'wallet':
      return plan.wallets
    case 'verification':
      return plan.verifications
  }
}
