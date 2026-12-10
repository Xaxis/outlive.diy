import { z } from 'zod'
import {
  LAYER_LABELS,
  PRESETS,
  VERDICT_WORD,
  analyze,
  baseWorld,
  buildGraph,
  buildRunbook,
  checksDue,
  createBackup,
  createConfigBackup,
  createContext,
  createDevice,
  createKey,
  createLocation,
  createPerson,
  createSpendPath,
  createVerification,
  createWallet,
  defaultShape,
  describeActions,
  describeKind,
  enumerateScenarios,
  evaluateWallet,
  fixesFor,
  improve,
  inspect,
  lettersFor,
  planFromShape,
  recoveryRoutes,
  runScenario,
  setStepDone,
  stepDone,
  today,
  toShape,
  verdictFor,
  without,
  type Finding,
  type Plan,
  type Ref,
  type ScenarioResult,
  type VerificationKind,
  type World,
} from '@outlive/core'
import type { Picture } from '../../protocol/picture.ts'
import type { Db } from '../db.ts'
import type { Grant } from '../oauth.ts'
import { Refused, choose, create, previous, save, type Held } from './vault.ts'
import { letterMarkdown, recoveryMarkdown, runbookMarkdown } from './documents.ts'

/**
 * What an assistant can do with an outlive.diy account, through MCP.
 *
 * Every answer is the engine's: the same findings, worlds, fixes and documents
 * the page shows, computed by the same functions on the same plan. Nothing
 * here reasons about custody on its own, because an assistant told one thing
 * and a page showing another is worse than either alone.
 *
 * Every change goes through the guard, is checked as a whole plan the way an
 * opened plan file is, is saved as a new version the reader can undo from the
 * page, and records the errands it creates. A change that states something
 * was done in the world (a backup restored today) is made only when the
 * assistant says the reader told it so.
 */

export interface Call {
  db: Db
  grant: Grant
  now: Date
  plans: () => Promise<Held[]>
}

export interface ToolDef {
  name: string
  title: string
  description: string
  input: z.ZodRawShape
  /** Needs a connection the reader allowed to change plans. */
  writes: boolean
  /** Removes something from a plan. */
  destructive?: boolean
  /** Shown to Claude without a tool search. */
  alwaysLoad?: boolean
  /** The host draws the answer (MCP Apps), from what is under PICTURE in the result. */
  picture?: boolean
  run: (call: Call, input: Record<string, unknown>) => Promise<Record<string, unknown>>
}

const planInput = z
  .string()
  .max(200)
  .optional()
  .describe('Which plan, by name or id. Leave it out for the most recently changed one.')

/** A label or a name an assistant passed: guarded like anything typed into a field. */
function text(value: unknown, field: string, max = 120): string {
  if (typeof value !== 'string' || value.trim() === '') throw new Refused(`${field} is required.`)
  const trimmed = value.trim()
  if (trimmed.length > max) throw new Refused(`${field} is longer than ${max} characters.`)
  const refusal = inspect(trimmed).hits.find((hit) => hit.strength === 'refuse')
  if (refusal)
    throw new Refused(
      `${field} was refused: it looks like ${refusal.found}. Never pass seed words, keys or addresses. Places and people are roles ("Home safe", "Sister"), not names.`
    )
  return trimmed
}

function find<T extends { id: string; label: string }>(
  items: T[],
  wanted: unknown,
  noun: string
): T {
  const value = text(wanted, noun)
  const key = value.toLowerCase()
  const found = items.find((item) => item.id === value || item.label.toLowerCase() === key)
  if (!found)
    throw new Refused(
      `No ${noun} called "${value}". There are: ${items.map((item) => `"${item.label}"`).join(', ') || 'none'}.`
    )
  return found
}

function labelOf(plan: Plan, ref: Ref): string {
  const lists: Record<string, { id: string; label: string }[]> = {
    location: plan.locations,
    person: plan.people,
    device: plan.devices,
    key: plan.keys,
    wallet: plan.wallets,
    backup: plan.keys.flatMap((key) =>
      key.backups.map((backup) => ({ id: backup.id, label: `${key.label}'s ${backup.label}` }))
    ),
  }
  return lists[ref.type]?.find((entry) => entry.id === ref.id)?.label ?? ref.type
}

const named = (held: Held) => ({ id: held.id, name: held.plan.name })

/**
 * The drawing's data rides under a symbol, which JSON leaves out: the server
 * moves it into the result's `_meta` for the host to draw, and the model's
 * context gets the answer without the coordinates.
 */
export const PICTURE = Symbol('picture')

function picture(
  held: Held,
  world: World,
  extra: { situation?: string | null; takenAway?: string[]; breaks?: Picture['breaks'] }
): Picture {
  const { plan } = held
  const perspective = world.actor === 'adversary' ? 'adversary' : 'availability'
  const graph = buildGraph(plan, world, { includePeople: true })
  const report = extra.breaks ? analyze(plan, { includeScenarios: false }) : null
  return {
    plan: named(held),
    world: world.label,
    situation: extra.situation ?? null,
    adversary: perspective === 'adversary',
    takenAway: extra.takenAway ?? [],
    wallets: plan.wallets.map((wallet) => {
      const availability = evaluateWallet(plan, wallet, world)
      const verdict = verdictFor(perspective, availability)
      return {
        label: wallet.label,
        verdict,
        word: VERDICT_WORD[verdict],
        waitDays: availability.waitDays || null,
      }
    }),
    graph: { nodes: graph.nodes, edges: graph.edges, layers: graph.layers },
    layerLabels: [...LAYER_LABELS],
    things: [
      ...plan.locations.map((entry) => ({ kind: 'place' as const, label: entry.label })),
      ...plan.devices.map((entry) => ({ kind: 'device' as const, label: entry.label })),
      ...plan.keys.map((entry) => ({ kind: 'key' as const, label: entry.label })),
      ...plan.people.map((entry) => ({ kind: 'person' as const, label: entry.label })),
    ],
    breaks: extra.breaks ?? [],
    counts: report?.counts ?? null,
  }
}

function findingOut(plan: Plan, finding: Finding) {
  return {
    id: finding.id,
    rule: finding.rule,
    severity: finding.severity,
    title: finding.title,
    detail: finding.detail,
    remediation: finding.remediation,
    about: finding.subjects.map((subject) => labelOf(plan, subject)),
  }
}

const EMPTY_NOTE =
  'An empty plan is not a clean bill of health: there is nothing here for the analysis to look at yet.'
const CLEAN_NOTE =
  'No findings means this program could not find a problem, which is a much smaller claim than it sounds like. Say so rather than congratulating the reader.'

function situations(plan: Plan): ScenarioResult[] {
  const ctx = createContext(plan)
  return enumerateScenarios(ctx).map((scenario) => runScenario(ctx, scenario))
}

function walletVerdicts(plan: Plan, result: ScenarioResult) {
  return result.wallets.map((outcome) => ({
    wallet:
      plan.wallets.find((wallet) => wallet.id === outcome.walletId)?.label ?? outcome.walletId,
    verdict: VERDICT_WORD[outcome.verdict],
  }))
}

/** Worst first: exposed counts above lost, more wallets above fewer. */
function severityOf(result: ScenarioResult): number {
  return result.wallets.reduce(
    (sum, outcome) =>
      sum + (outcome.verdict === 'exposed' ? 3 : outcome.verdict === 'lost' ? 2 : 0),
    0
  )
}

function standing(plan: Plan) {
  const world = baseWorld(plan)
  return plan.wallets.map((wallet) => {
    const availability = evaluateWallet(plan, wallet, world)
    return {
      wallet: wallet.label,
      today: VERDICT_WORD[verdictFor('availability', availability)],
      waitDays: availability.waitDays || undefined,
      blockers: availability.blockers.length ? availability.blockers : undefined,
    }
  })
}

function describePlan(plan: Plan) {
  const label = (id: string | null, list: { id: string; label: string }[]) =>
    list.find((entry) => entry.id === id)?.label ?? null
  return {
    name: plan.name,
    kind: plan.kind,
    purpose: plan.profile,
    places: plan.locations.map((place) => ({
      label: place.label,
      kind: place.kind,
      travelMinutes: place.travelMinutes,
      failsWith: place.disasterGroup,
      access: place.access.map((entry) => ({
        person: label(entry.personId, plan.people),
        when: entry.condition,
        delayDays: entry.delayDays || undefined,
      })),
    })),
    people: plan.people.map((person) => ({
      label: person.label,
      role: person.role,
      skill: person.technicalSkill,
      knowsPlanExists: person.knowsPlanExists,
      availability: person.availability,
    })),
    devices: plan.devices.map((device) => ({
      label: device.label,
      kind: device.kind,
      maker: device.vendor,
      model: device.model,
    })),
    keys: plan.keys.map((key) => ({
      label: key.label,
      heldBy: label(key.heldBy, plan.people),
      device: label(key.deviceId, plan.devices),
      deviceKeptAt: label(key.deviceLocationId, plan.locations),
      passphrase: key.passphrase.enabled ? key.passphrase.storage : null,
      backups: key.backups.map((backup) => ({
        label: backup.label,
        medium: backup.medium,
        keptAt: label(backup.locationId, plan.locations),
      })),
    })),
    wallets: plan.wallets.map((wallet) => ({
      label: wallet.label,
      tier: wallet.tier,
      stake: wallet.stake,
      paths: wallet.paths.map((path) => ({
        label: path.label,
        kind: path.kind,
        needs: `${path.threshold} of ${path.keyIds.length}`,
        keys: path.keyIds.map((id) => label(id, plan.keys)),
        timelockDays: path.timelockDays || undefined,
      })),
      descriptorCopiesAt: wallet.configBackups.map((copy) =>
        label(copy.locationId, plan.locations)
      ),
    })),
    checks: plan.verifications.map((check) => ({
      check: describeKind(check.kind),
      of: labelOf(plan, check.subject),
      lastDone: check.lastVerifiedAt,
      everyDays: check.intervalDays,
    })),
    errandsOpen: plan.changes
      .filter((entry) => entry.doneAt === null)
      .map((entry) => ({ id: entry.id, errand: entry.text })),
  }
}

/**
 * A change made: what it was, what it asks somebody to go and do, and what the
 * analysis says now. `idle` says why the findings did not move, when the
 * change added something nothing depends on yet, so an assistant does not have
 * to guess.
 */
async function change(call: Call, held: Held, next: Plan, did: string, idle?: string) {
  const before = analyze(held.plan, { includeScenarios: false }).counts
  const { errands } = await save(call.db, call.grant, held, next, call.now)
  const after = analyze(held.plan, { includeScenarios: false }).counts
  // An info note about the new thing itself ("nothing is kept here") is not a change in standing.
  const same = (['critical', 'high', 'medium', 'low'] as const).every(
    (severity) => before[severity] === after[severity]
  )
  return {
    plan: named(held),
    did,
    errands,
    findings: { before, after },
    whyTheFindingsDidNotChange: same && idle ? idle : undefined,
    note: 'Saved as a new version. The reader sees it in outlive.diy and can undo it there, or ask you to undo it.',
  }
}

function draftOf(held: Held): Plan {
  return structuredClone(held.plan)
}

const LOCATION_KINDS = [
  'home',
  'second-home',
  'workplace',
  'bank-vault',
  'private-vault',
  'trusted-person',
  'concealed',
  'on-person',
  'other',
] as const
const DEVICE_KINDS = [
  'hardware-signer',
  'air-gapped-signer',
  'mobile-wallet',
  'desktop-wallet',
  'paper-only',
  'service-cosigner',
  'other',
] as const
const MEDIA = ['steel', 'paper', 'encrypted-digital', 'plain-digital', 'memorized'] as const
const ROLES = ['cosigner', 'successor', 'executor', 'key-agent', 'aware', 'professional'] as const
const CHECK_KINDS = [
  'backup-restore',
  'config-backup-restore',
  'spend-test',
  'recovery-drill',
  'successor-dry-run',
  'location-access',
  'device-firmware',
  'passphrase-recall',
  'inventory-check',
] as const
const CONCERNS = [
  'loss',
  'theft',
  'coercion',
  'fire-flood',
  'death',
  'incapacity',
  'legal-seizure',
  'insider',
  'supply-chain',
] as const

export const TOOLS: ToolDef[] = [
  // --- reading -------------------------------------------------------------
  {
    name: 'list_plans',
    title: 'List the plans in this account',
    description:
      'List the Bitcoin custody plans kept in the reader’s outlive.diy account: each one’s id and name, its wallets, how many findings of each severity it has, the checks that are due and the errands waiting. A plan is structure only (places, people, devices, keys, wallets, who can reach what); outlive.diy never holds seed words, keys, addresses or balances.',
    input: {},
    writes: false,
    alwaysLoad: true,
    run: async (call) => {
      const held = await call.plans()
      return {
        plans: held.map((entry) => ({
          id: entry.id,
          name: entry.plan.name,
          kind: entry.plan.kind,
          updated: entry.updatedAt.toISOString(),
          wallets: entry.plan.wallets.map((wallet) => wallet.label),
          findings: analyze(entry.plan, { includeScenarios: false }).counts,
          checksDue: checksDue(createContext(entry.plan, { today: today(call.now) })).length,
          errandsOpen: entry.plan.changes.filter((change) => change.doneAt === null).length,
        })),
        note: held.length === 0 ? 'No plans yet. Offer to build one with create_plan.' : undefined,
      }
    },
  },
  {
    name: 'review_plan',
    title: 'Review a plan',
    description:
      'Start here. The whole picture of one plan, as the outlive.diy overview shows it: where each wallet stands today, the findings worst first, what breaks it (the situations in which a wallet becomes unspendable or somebody else can spend it), the single best next change, the checks that are due, and errands from earlier changes that have not been done in the world yet.',
    input: { plan: planInput },
    writes: false,
    alwaysLoad: true,
    picture: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const { plan } = held
      const report = analyze(plan, { includeScenarios: false })
      const breaks = situations(plan)
        .filter((result) => result.alarming)
        .sort((a, b) => severityOf(b) - severityOf(a))
      const move = improve(plan, { maxSteps: 1 })
      const due = checksDue(createContext(plan, { today: today(call.now) }))
      return {
        plan: named(held),
        note:
          plan.wallets.length === 0
            ? EMPTY_NOTE
            : report.findings.length === 0
              ? CLEAN_NOTE
              : undefined,
        walletsToday: standing(plan),
        findings: report.counts,
        worstFirst: report.findings.slice(0, 6).map((finding) => findingOut(plan, finding)),
        whatBreaksIt: breaks.slice(0, 8).map((result) => ({
          situation: result.scenario.id,
          what: result.scenario.label,
          wallets: walletVerdicts(plan, result).filter(
            (entry) => entry.verdict !== VERDICT_WORD.safe
          ),
        })),
        moreThatBreakIt: Math.max(0, breaks.length - 8) || undefined,
        nextMove: move.steps[0]
          ? {
              change: move.steps[0].fix.label,
              closes: move.steps[0].closes.map((finding) => finding.title),
              opens: move.steps[0].opens.map((finding) => finding.title),
              howToMake: 'make_next_move',
            }
          : null,
        checksDue: due.map((entry) => ({
          check: describeKind(entry.verification.kind),
          of: labelOf(plan, entry.verification.subject),
          lastDone: entry.lastVerifiedAt,
        })),
        errandsOpen: plan.changes
          .filter((entry) => entry.doneAt === null)
          .map((entry) => ({ id: entry.id, errand: entry.text })),
        [PICTURE]: picture(held, baseWorld(plan), {
          breaks: breaks.map((result) => ({ id: result.scenario.id, what: result.scenario.label })),
        }),
      }
    },
  },
  {
    name: 'get_plan',
    title: 'Read a plan in full',
    description:
      'Every place, person, signing device, key (with where its device and each backup are kept), wallet (with its spend paths, thresholds and timelocks, and where copies of its descriptor are), the purpose answers (concerns, recovery tolerance, horizon) and the checks on record. Use the labels it returns when calling the tools that change a plan.',
    input: { plan: planInput },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      return { plan: named(held), ...describePlan(held.plan) }
    },
  },
  {
    name: 'list_findings',
    title: 'List what is wrong',
    description:
      'The analysis findings for a plan, worst first, each with its id, rule, severity, what is wrong, the recommended change and what it is about. Severity is one of critical, high, medium, low, info. Pass a finding id to explain_finding or find_fixes.',
    input: {
      plan: planInput,
      atLeast: z
        .enum(['critical', 'high', 'medium', 'low', 'info'])
        .optional()
        .describe('Only findings at least this severe.'),
      limit: z.number().int().min(1).max(100).optional().describe('At most this many. Default 30.'),
    },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const order = ['critical', 'high', 'medium', 'low', 'info']
      const floor = order.indexOf((input.atLeast as string) ?? 'info')
      const report = analyze(held.plan, { includeScenarios: false })
      const findings = report.findings.filter((finding) => order.indexOf(finding.severity) <= floor)
      return {
        plan: named(held),
        counts: report.counts,
        findings: findings
          .slice(0, (input.limit as number) ?? 30)
          .map((finding) => findingOut(held.plan, finding)),
        note:
          report.findings.length === 0
            ? held.plan.wallets.length
              ? CLEAN_NOTE
              : EMPTY_NOTE
            : undefined,
      }
    },
  },
  {
    name: 'explain_finding',
    title: 'Explain one finding and how to close it',
    description:
      'One finding in full, with every change the engine found that closes it without opening anything as severe. The engine tries each change against the whole analysis, so "closes 3" is a fact, not an estimate. Nothing is changed; apply one with apply_fix.',
    input: {
      plan: planInput,
      finding: z.string().max(200).describe('A finding id from list_findings or review_plan.'),
    },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const id = text(input.finding, 'finding', 200)
      const finding = analyze(held.plan, { includeScenarios: false }).findings.find(
        (entry) => entry.id === id
      )
      if (!finding)
        throw new Refused(
          'No finding with that id in this plan. It may have closed; list them again.'
        )
      return {
        plan: named(held),
        finding: findingOut(held.plan, finding),
        fixes: fixesFor(held.plan, id, { limit: 6 }).map((result) => ({
          fix: result.fix.id,
          change: result.fix.label,
          kind: result.fix.kind,
          recordsSomethingDone: result.fix.kind === 'record',
          closes: result.closes.map((entry) => entry.title),
          opens: result.opens.map((entry) => entry.title),
          eases: result.shifts.map(
            (shift) => `${shift.before.title} (${shift.before.severity} to ${shift.after.severity})`
          ),
        })),
      }
    },
  },
  {
    name: 'list_situations',
    title: 'List what could go wrong',
    description:
      'Every situation the engine builds for a plan (a place destroyed, a device or key lost, a person gone, somebody breaking in or holding the owner at a door, the owner dying) and what each one does to each wallet: survives, no spare, unspendable, or they can spend it. Pass a situation id to what_if or recovery_routes.',
    input: {
      plan: planInput,
      onlyBreaking: z
        .boolean()
        .optional()
        .describe(
          'Only situations in which a wallet is unspendable or somebody else can spend it.'
        ),
    },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const results = situations(held.plan).filter(
        (result) => !input.onlyBreaking || result.alarming
      )
      return {
        plan: named(held),
        situations: results.map((result) => ({
          id: result.scenario.id,
          what: result.scenario.label,
          question: result.scenario.question,
          asking:
            result.scenario.perspective === 'adversary'
              ? 'what somebody else can take'
              : 'whether the owner or successor can still spend',
          breaks: result.alarming,
          wallets: walletVerdicts(held.plan, result),
        })),
      }
    },
  },
  {
    name: 'what_if',
    title: 'Take things away and see what survives',
    description:
      'Take away any places, signing devices, keys or people, by label, as if destroyed, lost or gone, optionally on top of one situation from list_situations, and get each wallet’s answer: survives, no spare, unspendable or they can spend it, with what blocks it and how long any timelock makes the wait. Several at once is the point: "the house burns down while the sister is abroad". Changes nothing in the plan.',
    input: {
      plan: planInput,
      takeAway: z
        .array(z.string().max(120))
        .max(30)
        .optional()
        .describe('Labels of places, devices, keys or people to take away.'),
      situation: z
        .string()
        .max(200)
        .optional()
        .describe('A situation id to start from. Leave out to start from today.'),
    },
    writes: false,
    picture: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const { plan } = held
      const ctx = createContext(plan)
      let start = baseWorld(plan)
      if (typeof input.situation === 'string' && input.situation) {
        const scenario = enumerateScenarios(ctx).find((entry) => entry.id === input.situation)
        if (!scenario) throw new Refused('No such situation. List them with list_situations.')
        start = scenario.world
      }
      const removed = ((input.takeAway as string[] | undefined) ?? []).map((wanted) => {
        const value = text(wanted, 'takeAway')
        const key = value.toLowerCase()
        const place = plan.locations.find((entry) => entry.label.toLowerCase() === key)
        if (place) return { kind: 'locations' as const, id: place.id, label: place.label }
        const person = plan.people.find((entry) => entry.label.toLowerCase() === key)
        if (person) return { kind: 'people' as const, id: person.id, label: person.label }
        const thing = [...plan.devices, ...plan.keys].find(
          (entry) => entry.label.toLowerCase() === key
        )
        if (thing) return { kind: 'objects' as const, id: thing.id, label: thing.label }
        throw new Refused(
          `Nothing called "${value}" to take away. Places: ${plan.locations.map((entry) => entry.label).join(', ') || 'none'}. Devices and keys: ${[...plan.devices, ...plan.keys].map((entry) => entry.label).join(', ') || 'none'}. People: ${plan.people.map((entry) => entry.label).join(', ') || 'none'}.`
        )
      })
      if (removed.length && start.actor === 'adversary')
        throw new Refused(
          'Taking things away answers whether you can still spend; in a situation about somebody else, it does not apply. Leave out the situation, or the things.'
        )
      const world = without(start, {
        locations: removed.filter((entry) => entry.kind === 'locations').map((entry) => entry.id),
        objects: removed.filter((entry) => entry.kind === 'objects').map((entry) => entry.id),
        people: removed.filter((entry) => entry.kind === 'people').map((entry) => entry.id),
      })
      const perspective = world.actor === 'adversary' ? 'adversary' : 'availability'
      return {
        plan: named(held),
        startingFrom:
          typeof input.situation === 'string' && input.situation ? start.label : 'today',
        takenAway: removed.map((entry) => entry.label),
        wallets: plan.wallets.map((wallet) => {
          const availability = evaluateWallet(plan, wallet, world)
          return {
            wallet: wallet.label,
            verdict: VERDICT_WORD[verdictFor(perspective, availability)],
            waitDays: availability.waitDays || undefined,
            blockedBy: availability.blockers.length ? availability.blockers : undefined,
          }
        }),
        note: 'Nothing in the plan changed. The reader can draw the same thing on the What if page.',
        [PICTURE]: picture(held, world, {
          situation:
            typeof input.situation === 'string' && input.situation ? input.situation : null,
          takenAway: removed.map((entry) => entry.label),
        }),
      }
    },
  },
  {
    name: 'recovery_routes',
    title: 'How each recovery goes, and how long it takes',
    description:
      'For each situation the owner or successor recovers from: what has happened, the first move, the steps in order with where each happens, why it cannot be done if it cannot, and how long it takes against the recovery tolerance the reader stated. Travel and waiting come only from what the plan records, so a time is a floor and the unknowns are listed.',
    input: {
      plan: planInput,
      situation: z
        .string()
        .max(200)
        .optional()
        .describe('One situation id. Leave out for every route.'),
    },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const ctx = createContext(held.plan)
      const routes = recoveryRoutes(ctx).filter(
        (route) => !input.situation || route.scenarioId === input.situation
      )
      const place = (id: string | null) =>
        held.plan.locations.find((entry) => entry.id === id)?.label ?? null
      return {
        plan: named(held),
        toleranceDays: held.plan.profile.recoveryToleranceDays,
        routes: routes.map((route) => ({
          situation: route.scenarioId,
          title: route.title,
          whatHappened: route.situation,
          firstMove: route.firstMove,
          possible: route.possible,
          blockers: route.blockers.length ? route.blockers : undefined,
          takesDays: route.timing?.days,
          withinTolerance: route.timing
            ? route.timing.days <= held.plan.profile.recoveryToleranceDays
            : undefined,
          unknowns: route.timing?.unknowns.map((unknown) => unknown.note) ?? undefined,
          steps: route.steps.map((step) => ({
            step: step.title,
            detail: step.detail,
            at: place(step.locationId),
          })),
        })),
      }
    },
  },
  {
    name: 'get_document',
    title: 'Get a printable document',
    description:
      'One of the documents outlive.diy prints to keep with the backups, as Markdown: the build runbook (every step from nothing to the plan as designed, with the ones done ticked), the recovery routes, or the letter to a successor. They contain no secrets by construction. Offer to show it or to help the reader adapt the wording; tell them the page prints it properly.',
    input: {
      plan: planInput,
      document: z.enum(['runbook', 'recovery', 'letter']),
      successor: z
        .string()
        .max(120)
        .optional()
        .describe('For a letter: which successor, by label. Leave out for the first.'),
    },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const { plan } = held
      if (input.document === 'runbook')
        return { plan: named(held), markdown: runbookMarkdown(plan, today(call.now)) }
      const ctx = createContext(plan)
      if (input.document === 'recovery')
        return { plan: named(held), markdown: recoveryMarkdown(plan, recoveryRoutes(ctx)) }
      const letters = lettersFor(ctx)
      if (letters.length === 0)
        throw new Refused(
          'This plan names no successor, so there is no letter. Add a person with the role successor first.'
        )
      const letter =
        typeof input.successor === 'string'
          ? letters.find(
              (entry) => entry.to.toLowerCase() === input.successor!.toString().toLowerCase()
            )
          : letters[0]
      if (!letter)
        throw new Refused(
          `No letter to "${input.successor}". There are letters to: ${letters.map((entry) => entry.to).join(', ')}.`
        )
      return { plan: named(held), markdown: letterMarkdown(letter) }
    },
  },
  {
    name: 'checks_due',
    title: 'List the checks that are due',
    description:
      'The checks that are late or have never been done: restoring a backup onto a spare device, a small test spend, a successor’s dry run, confirming access to a place. An untested backup is a belief, and these are how the plan stays true. Record one with record_check once the reader says they did it.',
    input: { plan: planInput },
    writes: false,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const due = checksDue(createContext(held.plan, { today: today(call.now) }))
      return {
        plan: named(held),
        checks: due.map((entry) => ({
          check: entry.verification.kind,
          what: describeKind(entry.verification.kind),
          of: labelOf(held.plan, entry.verification.subject),
          lastDone: entry.lastVerifiedAt,
          overdueDays: Number.isFinite(entry.overdueDays) ? entry.overdueDays : 'never done',
        })),
      }
    },
  },
  {
    name: 'compare_plans',
    title: 'Compare two plans as errands',
    description:
      'What somebody would go and do to turn one plan into another (take this there, copy that, tell somebody), and how the findings differ. Use it to weigh a draft against the current plan.',
    input: {
      from: z.string().max(200).describe('The plan you have, by name or id.'),
      to: z.string().max(200).describe('The plan you are considering, by name or id.'),
    },
    writes: false,
    run: async (call, input) => {
      const all = await call.plans()
      const from = choose(all, input.from)
      const to = choose(all, input.to)
      if (from.id === to.id) throw new Refused('Those are the same plan.')
      return {
        from: named(from),
        to: named(to),
        errands: describeActions(from.plan, to.plan).map((action) => action.text),
        findings: {
          from: analyze(from.plan, { includeScenarios: false }).counts,
          to: analyze(to.plan, { includeScenarios: false }).counts,
        },
      }
    },
  },

  // --- changing --------------------------------------------------------------
  {
    name: 'create_plan',
    title: 'Build a new plan from its shape',
    description:
      'Create a new plan in the account from its shape: how many keys and how many are needed, whether one key is held by a collaborative custody service, whether there is a small everyday wallet too, the places (kind, travel minutes, whether in another region), where each key’s device and backup sit (as indexes into places, -1 for none), which places hold a copy of the wallet descriptor, and which places a successor can open after a death. Nothing existing changes. Places get role labels (Site A, Site B); ask the reader what each is, never for an address.',
    input: {
      name: z
        .string()
        .max(80)
        .optional()
        .describe('What to call it, such as "Family vault". No personal names.'),
      threshold: z.number().int().min(1).max(9),
      keys: z.number().int().min(1).max(9),
      collaborative: z.boolean().optional(),
      hotWallet: z.boolean().optional(),
      places: z
        .array(
          z.object({
            kind: z.enum(LOCATION_KINDS),
            travelMinutes: z.number().int().min(0).max(10080).optional(),
            far: z
              .boolean()
              .optional()
              .describe('In another region, so one disaster does not reach both.'),
          })
        )
        .max(8)
        .optional(),
      placement: z
        .array(z.object({ device: z.number().int(), backup: z.number().int() }))
        .max(9)
        .optional(),
      configPlaces: z.array(z.number().int()).max(8).optional(),
      successorPlaces: z.array(z.number().int()).max(8).optional(),
    },
    writes: true,
    run: async (call, input) => {
      const { shape } = toShape(input, defaultShape())
      const plan = planFromShape(shape)
      if (typeof input.name === 'string' && input.name.trim())
        plan.name = text(input.name, 'name', 80)
      const held = await create(call.db, call.grant, plan, call.now)
      return {
        plan: named(held),
        built: `${shape.threshold} of ${shape.keys} across ${shape.places.length} places`,
        findings: analyze(held.plan, { includeScenarios: false }).counts,
        next: 'Call review_plan to see what it gets wrong.',
      }
    },
  },
  {
    name: 'apply_fix',
    title: 'Apply a fix',
    description:
      'Apply one fix from explain_finding. A structural fix moves, adds or copies something in the plan, and the errands it creates are returned for the reader to do in the world. A fix whose kind is record states the reader did something (restored a backup today): apply it only when the reader has told you they did, and pass didIt true.',
    input: {
      plan: planInput,
      finding: z.string().max(200),
      fix: z.string().max(200),
      didIt: z
        .boolean()
        .optional()
        .describe('For a record fix: the reader told you they did this in the world.'),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const found = fixesFor(held.plan, text(input.finding, 'finding', 200), { limit: 20 }).find(
        (result) => result.fix.id === input.fix
      )
      if (!found)
        throw new Refused(
          'That fix is not on offer for that finding any more. Ask again with explain_finding.'
        )
      if (found.fix.kind === 'record' && input.didIt !== true)
        throw new Refused(
          `"${found.fix.label}" records something done in the world. Ask the reader whether they did it, and call again with didIt true only if they say yes.`
        )
      return change(call, held, found.plan, found.fix.label)
    },
  },
  {
    name: 'make_next_move',
    title: 'Make the single best change',
    description:
      'Find and make the one structural change that closes the most findings without opening anything critical, the same move the overview offers. Returns what it did and the errands it created.',
    input: { plan: planInput },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const move = improve(held.plan, { maxSteps: 1 })
      if (!move.steps.length)
        return {
          plan: named(held),
          did: null,
          note: 'No structural change closes more than it opens.',
        }
      return change(call, held, move.plan, move.steps.map((step) => step.fix.label).join(', then '))
    },
  },
  {
    name: 'apply_template',
    title: 'Add a template',
    description: `Add one of outlive.diy’s templates to a plan. Templates only add and never replace. Ids: ${PRESETS.map((preset) => `${preset.id} (${preset.label})`).join('; ')}.`,
    input: {
      plan: planInput,
      template: z.enum(PRESETS.map((preset) => preset.id) as [string, ...string[]]),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const preset = PRESETS.find((entry) => entry.id === input.template)
      if (!preset) throw new Refused('Unknown template.')
      const blocked = preset.blocked(held.plan)
      if (blocked) throw new Refused(blocked)
      const next = draftOf(held)
      preset.apply(next)
      return change(call, held, next, preset.label)
    },
  },
  {
    name: 'add_to_plan',
    title: 'Add a place, person, device, key, backup, wallet or descriptor copy',
    description:
      'Add one thing to a plan. Labels are roles, never names or addresses: "Home safe", "Bank box", "Sister", "Lawyer". A key needs its device; a backup needs its key; a wallet starts with one spend path over the keys you name; a descriptor copy needs its wallet. Say where things are kept with keptAt (a place label).',
    input: {
      plan: planInput,
      what: z.enum(['place', 'person', 'device', 'key', 'backup', 'wallet', 'descriptor-copy']),
      label: z.string().max(80).describe('Its label: a role, never a name.'),
      placeKind: z.enum(LOCATION_KINDS).optional().describe('For a place.'),
      travelMinutes: z
        .number()
        .int()
        .min(0)
        .max(10080)
        .optional()
        .describe('For a place: how long it takes to get there.'),
      failsWith: z
        .string()
        .max(80)
        .optional()
        .describe('For a place: a label shared by places one fire or flood would reach together.'),
      role: z.enum(ROLES).optional().describe('For a person.'),
      deviceKind: z.enum(DEVICE_KINDS).optional().describe('For a device.'),
      maker: z.string().max(60).optional().describe('For a device, if the reader says.'),
      device: z.string().max(120).optional().describe('For a key: its signing device, by label.'),
      heldBy: z
        .string()
        .max(120)
        .optional()
        .describe(
          'For a key held by somebody else (a cosigning service, a person): who, by label.'
        ),
      key: z.string().max(120).optional().describe('For a backup: whose key, by label.'),
      medium: z.enum(MEDIA).optional().describe('For a backup or descriptor copy.'),
      keptAt: z
        .string()
        .max(120)
        .optional()
        .describe('For a device, key, backup or descriptor copy: the place it is kept, by label.'),
      keys: z
        .array(z.string().max(120))
        .max(15)
        .optional()
        .describe('For a wallet: its keys, by label.'),
      threshold: z
        .number()
        .int()
        .min(1)
        .max(15)
        .optional()
        .describe('For a wallet: how many of its keys it needs.'),
      wallet: z.string().max(120).optional().describe('For a descriptor copy: whose wallet.'),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      const label = text(input.label, 'label', 80)
      const place = (value: unknown) =>
        value === undefined ? null : find(next.locations, value, 'place').id
      const taken = (list: { label: string }[]) => {
        if (list.some((entry) => entry.label.toLowerCase() === label.toLowerCase()))
          throw new Refused(`There is already something called "${label}". Use another label.`)
      }
      let did = ''
      switch (input.what) {
        case 'place': {
          taken(next.locations)
          next.locations.push(
            createLocation({
              label,
              kind: (input.placeKind as (typeof LOCATION_KINDS)[number]) ?? 'other',
              travelMinutes: (input.travelMinutes as number | undefined) ?? null,
              disasterGroup:
                typeof input.failsWith === 'string' ? text(input.failsWith, 'failsWith', 80) : null,
            })
          )
          did = `added the place ${label}`
          break
        }
        case 'person': {
          taken(next.people)
          next.people.push(
            createPerson({ label, role: (input.role as (typeof ROLES)[number]) ?? 'aware' })
          )
          did = `added ${label}`
          break
        }
        case 'device': {
          taken(next.devices)
          next.devices.push(
            createDevice({
              label,
              kind: (input.deviceKind as (typeof DEVICE_KINDS)[number]) ?? 'hardware-signer',
              vendor: typeof input.maker === 'string' ? text(input.maker, 'maker', 60) : null,
            })
          )
          did = `added the device ${label}`
          break
        }
        case 'key': {
          taken(next.keys)
          const heldBy =
            input.heldBy === undefined ? null : find(next.people, input.heldBy, 'person').id
          const device =
            input.device === undefined ? null : find(next.devices, input.device, 'device').id
          if (!heldBy && !device)
            throw new Refused(
              'A key needs the device it lives on (device), or who holds it (heldBy).'
            )
          next.keys.push(
            createKey({
              label,
              heldBy,
              deviceId: device,
              deviceLocationId: place(input.keptAt),
              backups: [],
            })
          )
          did = `added ${label}`
          break
        }
        case 'backup': {
          const key = find(next.keys, input.key, 'key')
          key.backups.push(
            createBackup({
              label,
              medium: (input.medium as (typeof MEDIA)[number]) ?? 'steel',
              locationId: place(input.keptAt),
            })
          )
          did = `added ${key.label}'s backup ${label}`
          break
        }
        case 'wallet': {
          taken(next.wallets)
          const keyIds = ((input.keys as string[] | undefined) ?? []).map(
            (wanted) => find(next.keys, wanted, 'key').id
          )
          if (keyIds.length === 0) throw new Refused('A wallet needs its keys, by label.')
          const threshold = (input.threshold as number | undefined) ?? keyIds.length
          if (threshold > keyIds.length)
            throw new Refused(`It cannot need ${threshold} of ${keyIds.length} keys.`)
          next.wallets.push(
            createWallet({
              label,
              paths: [createSpendPath({ label: 'Primary', threshold, keyIds })],
            })
          )
          did = `added the wallet ${label}, ${threshold} of ${keyIds.length}`
          break
        }
        case 'descriptor-copy': {
          const wallet = find(next.wallets, input.wallet, 'wallet')
          wallet.configBackups.push(
            createConfigBackup({
              label,
              locationId: place(input.keptAt),
              medium: (input.medium as (typeof MEDIA)[number]) ?? 'paper',
            })
          )
          did = `added a copy of ${wallet.label}'s descriptor`
          break
        }
        default:
          throw new Refused(
            'what is one of place, person, device, key, backup, wallet, descriptor-copy.'
          )
      }
      const idle: Partial<Record<string, string>> = {
        place: `Nothing is kept at ${label} yet, so no finding depends on it. Keep something there with move_to: a key's device, one of its backups, or a copy of a wallet's descriptor.`,
        person: `${label} has no part in the plan yet. They count once they hold a key, can get into a place, or are named as a successor.`,
        device: `No key is on ${label} yet. Add one with add_to_plan (what: key) naming this device.`,
        key: `${label} is in no wallet's spend path yet, so nothing can spend with it. It counts once a wallet uses it.`,
      }
      return change(call, held, next, did, idle[input.what as string])
    },
  },
  {
    name: 'move_to',
    title: 'Change where something is kept',
    description:
      'Say where a key’s device, one of its backups, or a copy of a wallet’s descriptor is kept, by labels. The errand to carry it there is returned.',
    input: {
      plan: planInput,
      what: z.enum(['device', 'backup', 'descriptor-copy']),
      key: z.string().max(120).optional().describe('For a device or backup: whose key.'),
      backup: z
        .string()
        .max(120)
        .optional()
        .describe('For a backup: which one, by label. The first otherwise.'),
      wallet: z.string().max(120).optional().describe('For a descriptor copy: whose wallet.'),
      copy: z
        .string()
        .max(120)
        .optional()
        .describe('For a descriptor copy: which one, by label. The first otherwise.'),
      place: z.string().max(120).describe('Where it goes, by label.'),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      const place = find(next.locations, input.place, 'place')
      let did = ''
      if (input.what === 'descriptor-copy') {
        const wallet = find(next.wallets, input.wallet, 'wallet')
        const copy =
          input.copy === undefined
            ? wallet.configBackups[0]
            : find(wallet.configBackups, input.copy, 'descriptor copy')
        if (!copy)
          throw new Refused(`${wallet.label} has no descriptor copy yet. Add one with add_to_plan.`)
        copy.locationId = place.id
        did = `${wallet.label}'s descriptor copy is now kept at ${place.label}`
      } else {
        const key = find(next.keys, input.key, 'key')
        if (key.heldBy)
          throw new Refused(
            `${key.label} is held by somebody else; nothing of it is kept by the reader.`
          )
        if (input.what === 'device') {
          key.deviceLocationId = place.id
          did = `${key.label}'s device is now kept at ${place.label}`
        } else {
          const backup =
            input.backup === undefined ? key.backups[0] : find(key.backups, input.backup, 'backup')
          if (!backup)
            throw new Refused(`${key.label} has no backup yet. Add one with add_to_plan.`)
          backup.locationId = place.id
          did = `${key.label}'s ${backup.label} is now kept at ${place.label}`
        }
      }
      return change(call, held, next, did)
    },
  },
  {
    name: 'set_threshold',
    title: 'Change how many keys a wallet needs',
    description:
      'Set how many keys one of a wallet’s spend paths needs, by labels. The first path if none is named.',
    input: {
      plan: planInput,
      wallet: z.string().max(120),
      path: z.string().max(120).optional(),
      threshold: z.number().int().min(1).max(15),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      const wallet = find(next.wallets, input.wallet, 'wallet')
      const path =
        input.path === undefined ? wallet.paths[0] : find(wallet.paths, input.path, 'spend path')
      if (!path) throw new Refused(`${wallet.label} has no way to spend.`)
      const threshold = input.threshold as number
      if (threshold > path.keyIds.length)
        throw new Refused(`It has ${path.keyIds.length} keys; it cannot need ${threshold}.`)
      path.threshold = threshold
      return change(
        call,
        held,
        next,
        `${wallet.label} now needs ${threshold} of ${path.keyIds.length}`
      )
    },
  },
  {
    name: 'set_purpose',
    title: 'Set what the plan is for',
    description:
      'The purpose answers every finding is measured against: which events the reader worries about (their order sets which findings come first), how many days a recovery may take, and how many years the plan must last. Only what is passed changes.',
    input: {
      plan: planInput,
      concerns: z.array(z.enum(CONCERNS)).max(9).optional().describe('Most worrying first.'),
      recoveryToleranceDays: z.number().int().min(0).max(3650).optional(),
      horizonYears: z.number().int().min(0).max(200).optional(),
      travelsFrequently: z.boolean().optional(),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      if (input.concerns) next.profile.concerns = input.concerns as Plan['profile']['concerns']
      if (input.recoveryToleranceDays !== undefined)
        next.profile.recoveryToleranceDays = input.recoveryToleranceDays as number
      if (input.horizonYears !== undefined) next.profile.horizonYears = input.horizonYears as number
      if (input.travelsFrequently !== undefined)
        next.profile.travelsFrequently = input.travelsFrequently as boolean
      return change(call, held, next, 'updated what the plan is for')
    },
  },
  {
    name: 'remove_from_plan',
    title: 'Remove something from a plan',
    description:
      'Remove a place, person, device, key, wallet, or one backup of a key, by label. Anything that pointed at it is unhooked rather than left dangling. Confirm with the reader first: this is undoable from the page, but it is still their plan.',
    input: {
      plan: planInput,
      what: z.enum(['place', 'person', 'device', 'key', 'backup', 'wallet']),
      label: z.string().max(120),
      key: z.string().max(120).optional().describe('For a backup: whose key.'),
    },
    writes: true,
    destructive: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      let did = ''
      switch (input.what) {
        case 'place': {
          const place = find(next.locations, input.label, 'place')
          next.locations = next.locations.filter((entry) => entry.id !== place.id)
          for (const key of next.keys) {
            if (key.deviceLocationId === place.id) key.deviceLocationId = null
            for (const backup of key.backups)
              if (backup.locationId === place.id) backup.locationId = null
            key.passphrase.locationIds = key.passphrase.locationIds.filter((id) => id !== place.id)
          }
          for (const wallet of next.wallets)
            for (const copy of wallet.configBackups)
              if (copy.locationId === place.id) copy.locationId = null
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'location' && entry.subject.id === place.id)
          )
          did = `removed the place ${place.label}`
          break
        }
        case 'person': {
          const person = find(next.people, input.label, 'person')
          next.people = next.people.filter((entry) => entry.id !== person.id)
          for (const place of next.locations) {
            place.access = place.access.filter((entry) => entry.personId !== person.id)
            if (place.custodianId === person.id) place.custodianId = null
          }
          for (const key of next.keys) {
            if (key.heldBy === person.id) key.heldBy = null
            key.passphrase.knownBy = key.passphrase.knownBy.filter((id) => id !== person.id)
          }
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'person' && entry.subject.id === person.id)
          )
          did = `removed ${person.label}`
          break
        }
        case 'device': {
          const device = find(next.devices, input.label, 'device')
          next.devices = next.devices.filter((entry) => entry.id !== device.id)
          for (const key of next.keys) if (key.deviceId === device.id) key.deviceId = null
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'device' && entry.subject.id === device.id)
          )
          did = `removed the device ${device.label}`
          break
        }
        case 'key': {
          const key = find(next.keys, input.label, 'key')
          next.keys = next.keys.filter((entry) => entry.id !== key.id)
          for (const wallet of next.wallets)
            for (const path of wallet.paths) {
              path.keyIds = path.keyIds.filter((id) => id !== key.id)
              path.threshold = Math.min(path.threshold, Math.max(1, path.keyIds.length))
            }
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'key' && entry.subject.id === key.id)
          )
          did = `removed ${key.label}`
          break
        }
        case 'backup': {
          const key = find(next.keys, input.key, 'key')
          const backup = find(key.backups, input.label, 'backup')
          key.backups = key.backups.filter((entry) => entry.id !== backup.id)
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'backup' && entry.subject.id === backup.id)
          )
          did = `removed ${key.label}'s ${backup.label}`
          break
        }
        case 'wallet': {
          const wallet = find(next.wallets, input.label, 'wallet')
          next.wallets = next.wallets.filter((entry) => entry.id !== wallet.id)
          next.verifications = next.verifications.filter(
            (entry) => !(entry.subject.type === 'wallet' && entry.subject.id === wallet.id)
          )
          did = `removed the wallet ${wallet.label}`
          break
        }
        default:
          throw new Refused('what is one of place, person, device, key, backup, wallet.')
      }
      return change(call, held, next, did)
    },
  },
  {
    name: 'record_check',
    title: 'Record a check the reader did',
    description:
      'Record that the reader did a check in the world, today or on a date they give: restored a backup onto a spare device, made a test spend, walked a successor through a dry run, confirmed they can get into a place. Only when the reader has told you they did it; never on their behalf. The subject is a label (a backup is "Key A" plus backup).',
    input: {
      plan: planInput,
      check: z.enum(CHECK_KINDS),
      of: z
        .string()
        .max(120)
        .describe('What was checked: a key, wallet, place, person or device, by label.'),
      backup: z
        .string()
        .max(120)
        .optional()
        .describe('For a backup restore: which backup of that key.'),
      on: z
        .string()
        .regex(/^\d{4}-\d{2}-\d{2}$/)
        .optional()
        .describe('The date it was done, YYYY-MM-DD. Today otherwise.'),
      readerSaidSo: z.literal(true).describe('The reader told you they did this.'),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      const on = (input.on as string | undefined) ?? today(call.now)
      if (on > today(call.now))
        throw new Refused('A check cannot be recorded for a day that has not happened.')
      const wanted = text(input.of, 'of')
      const key = wanted.toLowerCase()
      const pick = <T extends { id: string; label: string }>(list: T[]) =>
        list.find((entry) => entry.label.toLowerCase() === key || entry.id === wanted)
      let subject: Ref | null = null
      const keyMatch = pick(next.keys)
      if (keyMatch && typeof input.backup === 'string')
        subject = { type: 'backup', id: find(keyMatch.backups, input.backup, 'backup').id }
      else if (keyMatch && input.check === 'backup-restore' && keyMatch.backups[0])
        subject = { type: 'backup', id: keyMatch.backups[0].id }
      else if (keyMatch) subject = { type: 'key', id: keyMatch.id }
      const others: [Ref['type'], { id: string; label: string }[]][] = [
        ['wallet', next.wallets],
        ['location', next.locations],
        ['person', next.people],
        ['device', next.devices],
      ]
      for (const [type, list] of others) {
        if (subject) break
        const match = pick(list)
        if (match) subject = { type, id: match.id } as Ref
      }
      if (!subject) throw new Refused(`Nothing called "${wanted}" to have checked.`)
      const existing = next.verifications.find(
        (entry) =>
          entry.kind === input.check &&
          entry.subject.type === subject.type &&
          entry.subject.id === subject.id
      )
      if (existing) existing.lastVerifiedAt = on
      else
        next.verifications.push(
          createVerification({ kind: input.check as VerificationKind, subject, lastVerifiedAt: on })
        )
      return change(
        call,
        held,
        next,
        `recorded ${describeKind(input.check as VerificationKind)} of ${labelOf(next, subject)} on ${on}`
      )
    },
  },
  {
    name: 'mark_done',
    title: 'Tick off an errand or a runbook step',
    description:
      'Mark an errand (from review_plan’s errandsOpen) or a step of the build runbook (its id from get_document runbook) as done, when the reader says they did it.',
    input: {
      plan: planInput,
      errand: z.string().max(200).optional().describe('An errand id.'),
      step: z.string().max(200).optional().describe('A runbook step id.'),
      readerSaidSo: z.literal(true),
    },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      const next = draftOf(held)
      const day = today(call.now)
      if (typeof input.errand === 'string') {
        const errand = next.changes.find((entry) => entry.id === input.errand)
        if (!errand) throw new Refused('No errand with that id. review_plan lists the open ones.')
        errand.doneAt = day
        return change(call, held, next, `ticked off: ${errand.text}`)
      }
      if (typeof input.step === 'string') {
        const step = buildRunbook(next).steps.find((entry) => entry.id === input.step)
        if (!step)
          throw new Refused('No runbook step with that id. get_document runbook lists them.')
        if (stepDone(next, step, day))
          return { plan: named(held), did: null, note: 'That step is already done.' }
        setStepDone(next, step, true, day)
        return change(call, held, next, `done: ${step.title}`)
      }
      throw new Refused('Pass an errand id or a step id.')
    },
  },
  {
    name: 'undo_last_change',
    title: 'Undo this assistant’s last change',
    description:
      'Put a plan back to the version before the newest, when the newest is a change this connection made. A change made in the browser is the reader’s to undo there.',
    input: { plan: planInput },
    writes: true,
    run: async (call, input) => {
      const held = choose(await call.plans(), input.plan)
      if (held.updatedBy !== call.grant.id)
        throw new Refused(
          'The newest version of this plan was not made by this assistant, so it is not this assistant’s to undo.'
        )
      const before = await previous(call.db, call.grant, held)
      if (!before) throw new Refused('There is no earlier version to go back to.')
      await save(call.db, call.grant, held, before.plan, call.now, { errands: false })
      return {
        plan: named(held),
        did: 'put the plan back to the version before',
        findings: analyze(held.plan, { includeScenarios: false }).counts,
      }
    },
  },
]

export const TOOL_NAMES = TOOLS.map((tool) => tool.name)
