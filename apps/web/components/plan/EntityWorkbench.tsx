'use client'

import { describeDevice } from '@/lib/devices.ts'
import { useEffect } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import {
  daysBetween,
  findingsFor,
  today,
  type AnalysisReport,
  type Device,
  type Key,
  type Location,
  type Person,
  type Plan,
  type Severity,
  type Verification,
  type Wallet,
} from '@outlive/core'
import { Button } from '@/components/ui/Button.tsx'
import { cn } from '@/lib/cn.ts'
import { EmptyState } from '@/components/ui/Surface.tsx'
import { SeverityDot, SeverityWord } from '@/components/ui/Severity.tsx'
import { LocationInspector } from './LocationInspector.tsx'
import { PersonInspector } from './PersonInspector.tsx'
import { DeviceInspector } from './DeviceInspector.tsx'
import { KeyInspector } from './KeyInspector.tsx'
import { WalletInspector } from './WalletInspector.tsx'
import { VerificationInspector } from './VerificationInspector.tsx'
import { entitiesOf, useStore, type EntityKind } from '@/lib/store.ts'
import { useRoute } from '@/lib/router.ts'
import {
  BACKUP_MEDIUM,
  DEVICE_KIND,
  describePolicy,
  describeTravel,
  LOCATION_KIND,
  PERSON_ROLE,
  SKILL,
  STAKE,
  TIER,
  VERIFICATION_KIND,
} from '@/lib/describe.ts'

/**
 * The list of one kind of thing, and the form for whichever of them is open.
 *
 * One implementation for all six kinds, because a place and a key differ in
 * what they are made of and not at all in how they are chosen from a list.
 */
const FIRST_ONE: Record<EntityKind, string> = {
  location:
    'A place is anywhere a device, a backup or a descriptor copy is kept: home, a bank box, a relative\u2019s house.',
  person:
    'A person is a role: a successor, an executor, a co-signing service. Skip this if nobody else is involved.',
  device:
    'A device is anything that signs: a hardware wallet, a phone wallet, a service that co-signs.',
  key: 'A key is one seed. Add one for each seed you hold or mean to create.',
  wallet: 'A wallet holds the coins, and says how many of which keys it takes to spend them.',
  verification:
    'A check is something you test on a schedule, such as restoring a backup and seeing it match.',
}

export function EntityWorkbench({
  plan,
  report,
  kind,
  singular,
  plural,
  listed = true,
}: {
  plan: Plan
  report: AnalysisReport | null
  kind: EntityKind
  singular: string
  plural: string
  /** False where something above already lists them to pick from. */
  listed?: boolean
}) {
  const selection = useStore((state) => state.selection)
  const select = useStore((state) => state.select)
  const addEntity = useStore((state) => state.addEntity)
  const removeEntity = useStore((state) => state.removeEntity)

  const entities = entitiesOf(plan, kind)
  const selected = selection ? entities.find((entity) => entity.id === selection.id) : undefined

  useEffect(() => {
    if (selected || entities.length === 0) return
    select({ type: kind, id: entities[0].id })
  }, [kind, selected, entities, select])

  const add = () => {
    const id = addEntity(kind)
    if (id) select({ type: kind, id })
  }

  if (entities.length === 0) {
    return (
      <EmptyState
        title={`No ${plural.toLowerCase()} yet`}
        // What one of these is, in words a newcomer can act on, and then that
        // empty is not the same as fine.
        body={`${FIRST_ONE[kind]} Nothing recorded is not the same as nothing wrong.`}
        action={
          <Button variant="primary" icon={<Plus className="size-4" aria-hidden />} onClick={add}>
            Add the first one
          </Button>
        }
      />
    )
  }

  const worst = (id: string): Severity | null =>
    report ? (findingsFor(report, kind, id)[0]?.severity ?? null) : null

  return (
    // A text field one thousand pixels wide is a text field nobody can scan.
    // The inspector column stops at a readable measure and the row is left
    // aligned, rather than the form stretching to whatever the window is.
    // One surface with the list down its side and the form beside it, the
    // way a mail client is laid out: a stack of cards next to a separate box
    // read as two unrelated things, and the cards as a stack of equal boxes.
    // A text field one thousand pixels wide is a text field nobody can scan,
    // so the form stops at a readable measure.
    <div
      className={cn(
        'panel overflow-hidden',
        listed ? 'lg:grid lg:grid-cols-[minmax(13rem,17rem)_minmax(0,1fr)]' : 'max-w-[48rem]'
      )}
    >
      <div className={cn('border-b border-line lg:border-b-0 lg:border-r', !listed && 'hidden')}>
        {/* On a phone this list sits above the form, as one row that scrolls
            sideways: a stack of rows there pushed the form a screen down,
            and switching between keys meant scrolling back past all of them. */}
        <ul
          aria-label={plural}
          className="flex overflow-x-auto lg:block lg:divide-y lg:divide-line lg:overflow-visible"
        >
          {entities.map((entity) => {
            const severity = worst(entity.id)
            const on = selected?.id === entity.id
            return (
              <li
                key={entity.id}
                className="w-[12.5rem] flex-none border-r border-line lg:w-auto lg:border-r-0"
              >
                <button
                  type="button"
                  aria-current={on ? 'true' : undefined}
                  onClick={() => select({ type: kind, id: entity.id })}
                  className={cn(
                    'flex w-full items-start gap-2 px-4 py-3 text-left transition-colors',
                    on ? 'bg-accent/[0.08]' : 'hover:bg-[rgb(var(--tint)/0.035)]'
                  )}
                >
                  {severity ? <SeverityDot severity={severity} className="mt-[0.4rem]" /> : null}
                  <span className="min-w-0 flex-1">
                    <span
                      className={cn(
                        'block truncate text-sm',
                        on ? 'font-semibold text-strong' : 'font-medium text-strong'
                      )}
                    >
                      {labelOf(kind, entity)}
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-muted">
                      {severity ? (
                        <SeverityWord severity={severity} className="ml-0 mr-1.5" />
                      ) : null}
                      {summarise(plan, kind, entity)}
                    </span>
                  </span>
                </button>
              </li>
            )
          })}
          <li className="flex-none lg:border-t-0">
            <button
              type="button"
              onClick={add}
              className="flex h-full w-full items-center gap-1.5 whitespace-nowrap px-4 py-3 text-sm font-medium text-accent transition-colors hover:bg-[rgb(var(--tint)/0.035)]"
            >
              <Plus className="size-3.5" aria-hidden />
              Add another
            </button>
          </li>
        </ul>
      </div>

      <div className="min-w-0 p-5 sm:p-6">
        <div className="max-w-[42rem]">
          {selected ? (
            <>
              <div className="mb-5 flex items-start justify-between gap-3">
                <div>
                  <p className="text-xs text-muted">{singular}</p>
                  <h2 className="display text-[1.5rem] leading-tight">{labelOf(kind, selected)}</h2>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="size-3.5" aria-hidden />}
                  onClick={() => removeEntity(kind, selected.id)}
                >
                  Delete
                </Button>
              </div>
              <Inspector plan={plan} kind={kind} entity={selected} />
              <RelatedFindings report={report} kind={kind} id={selected.id} />
            </>
          ) : (
            <p className="text-sm text-muted">Choose something on the left.</p>
          )}
        </div>
      </div>
    </div>
  )
}

function Inspector({ plan, kind, entity }: { plan: Plan; kind: EntityKind; entity: unknown }) {
  switch (kind) {
    case 'location':
      return <LocationInspector plan={plan} location={entity as Location} />
    case 'person':
      return <PersonInspector person={entity as Person} />
    case 'device':
      return <DeviceInspector plan={plan} device={entity as Device} />
    case 'key':
      return <KeyInspector plan={plan} entity={entity as Key} />
    case 'wallet':
      return <WalletInspector plan={plan} wallet={entity as Wallet} />
    case 'verification':
      return <VerificationInspector plan={plan} verification={entity as Verification} />
  }
}

function RelatedFindings({
  report,
  kind,
  id,
}: {
  report: AnalysisReport | null
  kind: EntityKind
  id: string
}) {
  const [, navigate] = useRoute()
  if (!report) return null
  const found = findingsFor(report, kind, id)
  if (found.length === 0) return null

  return (
    <div className="mt-6 border-t border-line pt-4">
      <p className="eyebrow mb-2">What the analysis says about this</p>
      <ul className="space-y-1.5">
        {/* The worst few. Eleven lines under a form is a second findings page
            nobody asked for; the whole list is one click away. */}
        {found.slice(0, 4).map((finding) => (
          <li key={finding.id}>
            <button
              type="button"
              onClick={() => navigate({ view: 'findings', section: finding.id })}
              className="flex w-full items-start gap-2 text-left"
            >
              <SeverityDot severity={finding.severity} className="mt-[0.4rem]" />
              <span className="text-[0.8125rem] leading-snug text-muted hover:text-body">
                {finding.title}
                <SeverityWord severity={finding.severity} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {found.length > 4 ? (
        <button
          type="button"
          onClick={() => navigate({ view: 'findings', section: null })}
          className="mt-1.5 text-xs text-accent underline underline-offset-2"
        >
          and {found.length - 4} more
        </button>
      ) : null}
    </div>
  )
}

export function labelOf(kind: EntityKind, entity: unknown): string {
  if (kind === 'verification') return VERIFICATION_KIND[(entity as Verification).kind]
  return (entity as { label: string }).label
}

export function summarise(plan: Plan, kind: EntityKind, entity: unknown): string {
  switch (kind) {
    case 'location': {
      const location = entity as Location
      return [
        LOCATION_KIND[location.kind],
        describeTravel(location.travelMinutes),
        location.disasterGroup ?? 'no disaster group',
        location.access.length > 0
          ? `${location.access.length} with access`
          : 'nobody else can get in',
      ].join(' · ')
    }
    case 'person': {
      const person = entity as Person
      return `${PERSON_ROLE[person.role]} · ${SKILL[person.technicalSkill].toLowerCase()}`
    }
    case 'device': {
      const device = entity as Device
      const held = plan.keys.filter((key) => key.deviceId === device.id).map((key) => key.label)
      return [
        describeDevice(device) === device.label ? DEVICE_KIND[device.kind] : describeDevice(device),
        device.vendor ? null : 'maker not recorded',
        held.length > 0 ? held.join(', ') : 'holds no key',
        device.airGapped ? 'air-gapped' : null,
        device.pin.storage === 'none' ? 'no PIN' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    }
    case 'key': {
      const key = entity as Key
      const device = plan.devices.find((entry) => entry.id === key.deviceId)
      return [
        device ? device.label : 'no device',
        key.backups.length === 0
          ? 'no backup'
          : key.backups.map((backup) => BACKUP_MEDIUM[backup.medium].toLowerCase()).join(', '),
        key.passphrase.enabled ? 'passphrase' : null,
      ]
        .filter(Boolean)
        .join(' · ')
    }
    case 'wallet': {
      const wallet = entity as Wallet
      return `${TIER[wallet.tier]} · ${describePolicy(wallet)} · ${STAKE[wallet.stake].toLowerCase()}`
    }
    case 'verification': {
      const verification = entity as Verification
      if (verification.lastVerifiedAt === null) return 'never done'
      const age = daysBetween(verification.lastVerifiedAt, today())
      const overdue = age - verification.intervalDays
      return overdue > 0
        ? `${overdue} days overdue`
        : `done ${verification.lastVerifiedAt}, next in ${-overdue} days`
    }
  }
}
