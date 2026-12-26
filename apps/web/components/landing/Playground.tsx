'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowRight,
  CloudLightning,
  DoorOpen,
  FileUp,
  Flame,
  Flower2,
  Hand,
  KeyRound,
  Pause,
  PenLine,
  Play,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react'
import {
  analyze,
  baseWorld,
  buildGraph,
  createContext,
  enumerateScenarios,
  evaluateWallet,
  keyLabel,
  PLACE_DEFAULTS,
  planFromShape,
  runScenario,
  verdictFor,
  type LocationKind,
  type Plan,
  type ScenarioKind,
  type ScenarioResult,
  type Severity,
  type Shape,
  type Verdict,
} from '@outlive/core'
import { PlanWorld } from '@/components/world/PlanWorld.tsx'
import { PlanDiagram } from '@/components/graph/PlanDiagram.tsx'
import { Button } from '@/components/ui/Button.tsx'
import { OpenFileButton } from '@/components/file/OpenFileButton.tsx'
import { SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { VERDICT } from '@/lib/verdict.ts'
import { useStore } from '@/lib/store.ts'
import { href, navigateTo } from '@/lib/router.ts'
import { cn } from '@/lib/cn.ts'

/**
 * The landing page's first screen: a plan you shape on the left, drawn as the
 * world on the right, and the things that go wrong in life as buttons over it.
 *
 * Every answer on it is the engine's: the plan is `planFromShape`, the same
 * call the builder makes, each situation is one `enumerateScenarios` found for
 * that plan, and each wallet's word, glyph and colour comes from
 * `lib/verdict.ts`. Until the reader touches it, it steps through the
 * situations by itself, because a picture that waits to be clicked reads as a
 * picture; it stops for good on the first touch, has a pause button, and does
 * not move at all for a reader who asked for less motion.
 */

/** The places a key can be kept, as columns. Roles, never addresses. */
const PLACES: { kind: LocationKind; label: string }[] = [
  { kind: 'home', label: 'Home' },
  { kind: 'trusted-person', label: "Relative's house" },
  { kind: 'bank-vault', label: 'Bank box' },
  { kind: 'second-home', label: 'Second home' },
]

const SETUPS = [
  { threshold: 1, keys: 1, label: 'One key', where: [0] },
  { threshold: 2, keys: 3, label: '2 of 3', where: [0, 1, 2] },
  { threshold: 3, keys: 5, label: '3 of 5', where: [0, 1, 2, 3, 1] },
] as const

interface Setup {
  threshold: number
  keys: number
  /** For each key, the column its device and its backup are kept in. */
  where: number[]
  heir: boolean
}

const START: Setup = { threshold: 2, keys: 3, where: [0, 1, 2], heir: true }

function planOf(setup: Setup): Plan {
  const used = [...new Set(setup.where)]
  const shape: Shape = {
    name: 'My plan',
    threshold: setup.threshold,
    keys: setup.keys,
    collaborative: false,
    places: PLACES.map((place) => ({ kind: place.kind, ...PLACE_DEFAULTS[place.kind] })),
    placement: setup.where.map((at) => ({ device: at, backup: at })),
    configPlaces: setup.keys > 1 ? used : [],
    // Whoever inherits can open every place with a key in it but the one
    // you live in; with every key at home, that is nowhere, which is the point.
    successorPlaces: setup.heir ? used.filter((at) => at !== 0) : [],
    hotWallet: false,
  }
  const plan = planFromShape(shape)
  // Named for what they are, so a situation reads "Home gone" and not "Site A gone".
  plan.locations.forEach((location, index) => {
    location.label = PLACES[index]?.label ?? location.label
  })
  return plan
}

const ICON: Partial<Record<ScenarioKind, LucideIcon>> = {
  'location-lost': Flame,
  'disaster-group-lost': CloudLightning,
  'location-compromised': DoorOpen,
  'user-death': Flower2,
  coercion: Hand,
}

interface Situation {
  /** Stable across edits to the setup, whose ids are new on every change. */
  slot: string
  result: ScenarioResult | null
  icon: LucideIcon
  label: string
}

function situationsOf(plan: Plan, setup: Setup): Situation[] {
  const ctx = createContext(plan)
  const results = enumerateScenarios(ctx).map((scenario) => runScenario(ctx, scenario))
  const placeOf = (result: ScenarioResult) =>
    plan.locations.findIndex((location) => result.scenario.id.endsWith(`:${location.id}`))
  const used = new Set(setup.where)
  const picked: ScenarioResult[] = [
    // A fire at each place that holds something, then a whole area at once,
    // a break-in at home, your death and somebody making you.
    ...results.filter((r) => r.scenario.kind === 'location-lost' && used.has(placeOf(r))),
    ...results.filter((r) => r.scenario.kind === 'disaster-group-lost').slice(0, 1),
    ...results.filter((r) => r.scenario.kind === 'location-compromised' && placeOf(r) === 0),
    ...results.filter((r) => r.scenario.kind === 'user-death').slice(0, 1),
    ...results.filter((r) => r.scenario.kind === 'coercion').slice(0, 1),
  ]
  return [
    { slot: 'today', result: null, icon: ShieldCheck, label: 'Nothing wrong' },
    ...picked.map((result) => ({
      slot: `${result.scenario.kind}:${placeOf(result)}`,
      result,
      icon: ICON[result.scenario.kind] ?? Flame,
      label: result.scenario.world.label,
    })),
  ]
}

const subscribeNone = () => () => {}
/** Whether to keep still: asked for, or nothing to ask (the server, a test). */
function useStill(): boolean {
  return useSyncExternalStore(
    subscribeNone,
    () =>
      typeof window.matchMedia !== 'function' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    () => true
  )
}

export function Playground({ promises }: { promises: React.ReactNode }) {
  const addPlan = useStore((state) => state.addPlan)
  const startPlan = useStore((state) => state.startPlan)
  const [setup, setSetup] = useState<Setup>(START)
  const [slot, setSlot] = useState('today')
  const still = useStill()
  const [playing, setPlaying] = useState(true)
  const stage = useRef<HTMLDivElement>(null)
  const visible = useRef(true)

  const plan = useMemo(() => planOf(setup), [setup])
  const situations = useMemo(() => situationsOf(plan, setup), [plan, setup])
  const counts = useMemo(() => analyze(plan, { includeScenarios: false }).counts, [plan])
  const current = situations.find((entry) => entry.slot === slot) ?? situations[0]!
  const today = useMemo(() => {
    const world = baseWorld(plan)
    return plan.wallets.map((wallet) => ({
      walletId: wallet.id,
      verdict: verdictFor('availability', evaluateWallet(plan, wallet, world)) as Verdict,
    }))
  }, [plan])
  const outcomes = current.result?.wallets ?? today
  const graph = useMemo(
    () =>
      buildGraph(plan, current.result?.scenario.world ?? baseWorld(plan), {
        includePeople: true,
      }),
    [plan, current]
  )

  // Stepping through the situations, while nobody has touched anything, the
  // stage is on screen and motion is welcome.
  const auto = playing && !still
  useEffect(() => {
    if (!auto) return
    const timer = window.setInterval(() => {
      if (!visible.current) return
      setSlot((at) => {
        const index = situations.findIndex((entry) => entry.slot === at)
        return situations[(index + 1) % situations.length]!.slot
      })
    }, 3200)
    return () => window.clearInterval(timer)
  }, [auto, situations])
  useEffect(() => {
    const node = stage.current
    if (!node || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(([entry]) => {
      visible.current = entry?.isIntersecting ?? true
    })
    observer.observe(node)
    return () => observer.disconnect()
  }, [])

  const touch = () => setPlaying(false)
  const change = (next: Partial<Setup>) => {
    touch()
    setSetup((value) => ({ ...value, ...next }))
  }
  const walletName = (id: string) =>
    plan.wallets.find((wallet) => wallet.id === id)?.label ?? 'A wallet'

  return (
    <section
      aria-labelledby="hero"
      className="grid border-b border-line lg:min-h-[calc(100dvh-var(--header-h))] lg:grid-rows-[auto_1fr] lg:grid-cols-[minmax(0,31rem)_minmax(0,1fr)] xl:grid-cols-[minmax(0,36rem)_minmax(0,1fr)]"
    >
      {/* The reader's half: what it is, and the plan to try it on. */}
      <div className="order-1 min-w-0 px-5 pb-6 pt-8 sm:px-8 lg:order-none lg:col-start-1 lg:row-start-1 lg:pb-0 lg:pt-12 xl:px-12">
        <h1
          id="hero"
          className="display text-[2.25rem] leading-[1.04] sm:text-[2.625rem] xl:text-[2.875rem]"
        >
          Design a Bitcoin custody plan, then find out where it breaks.
        </h1>
        <p className="mt-4 text-[1.0625rem] leading-relaxed text-muted">
          Shape a setup below. The world beside it is the real analysis: press a fire, a break-in or
          your own death and watch what each wallet can still do.
        </p>
      </div>

      {/* The plan to try it on. Under the world on a phone, so the world is
          on the first screen; under the words beside it on a wide one. */}
      <div className="order-3 min-w-0 px-5 pb-10 pt-8 sm:px-8 lg:order-none lg:col-start-1 lg:row-start-2 lg:pb-12 lg:pt-0 xl:px-12">
        <div className="space-y-6 lg:mt-8">
          <fieldset>
            <legend className="text-[0.8125rem] font-medium text-strong">Your keys</legend>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {SETUPS.map((option) => {
                const active = option.keys === setup.keys && option.threshold === setup.threshold
                return (
                  <button
                    key={option.label}
                    type="button"
                    aria-pressed={active}
                    onClick={() =>
                      change({
                        threshold: option.threshold,
                        keys: option.keys,
                        where: [...option.where],
                      })
                    }
                    className={cn(
                      'flex flex-col items-start gap-1.5 rounded-[var(--radius-control)] border px-3 py-2.5 text-left transition-colors',
                      active
                        ? 'border-accent bg-accent/[0.08] text-strong'
                        : 'border-line bg-surface text-body hover:border-line-strong'
                    )}
                  >
                    <span className="flex gap-0.5" aria-hidden>
                      {Array.from({ length: option.keys }, (_, index) => (
                        <KeyRound
                          key={index}
                          className={cn(
                            'size-3.5',
                            index < option.threshold ? 'text-accent' : 'text-faint'
                          )}
                        />
                      ))}
                    </span>
                    <span className="text-[0.875rem] font-medium">{option.label}</span>
                  </button>
                )
              })}
            </div>
          </fieldset>

          <fieldset>
            <legend className="text-[0.8125rem] font-medium text-strong">
              Where each key and its backup live
            </legend>
            <table className="mt-2 w-full table-fixed border-collapse text-[0.8125rem]">
              <thead>
                <tr>
                  <th className="w-[3.75rem]" />
                  {PLACES.map((place) => (
                    <th
                      key={place.kind}
                      scope="col"
                      className="px-0.5 pb-1.5 text-center align-bottom text-[0.75rem] font-normal leading-tight text-muted"
                    >
                      {place.label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {setup.where.map((at, key) => (
                  <tr key={key} className="border-t border-line">
                    <th scope="row" className="py-1 text-left font-medium text-strong">
                      {keyLabel(key)}
                    </th>
                    {PLACES.map((place, column) => {
                      const here = at === column
                      return (
                        <td key={place.kind} className="p-0.5">
                          <button
                            type="button"
                            aria-pressed={here}
                            aria-label={`${keyLabel(key)} at ${place.label}`}
                            onClick={() =>
                              change({
                                where: setup.where.map((value, index) =>
                                  index === key ? column : value
                                ),
                              })
                            }
                            className={cn(
                              'flex h-8 w-full items-center justify-center rounded-[var(--radius-control)] transition-colors',
                              here
                                ? 'bg-accent text-[var(--c-accent-ink)]'
                                : 'text-faint hover:bg-[rgb(var(--tint)/0.06)] hover:text-muted'
                            )}
                          >
                            {here ? (
                              <KeyRound className="size-4" aria-hidden />
                            ) : (
                              <span className="size-1.5 rounded-full bg-current" aria-hidden />
                            )}
                          </button>
                        </td>
                      )
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </fieldset>

          <fieldset>
            <legend className="text-[0.8125rem] font-medium text-strong">After you</legend>
            <div className="mt-2 grid grid-cols-2 gap-1.5">
              {(
                [
                  [false, 'Nobody is told'],
                  [true, 'Someone inherits'],
                ] as const
              ).map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  aria-pressed={setup.heir === value}
                  onClick={() => change({ heir: value })}
                  className={cn(
                    'flex items-center gap-2 rounded-[var(--radius-control)] border px-3 py-2 text-[0.875rem] transition-colors',
                    setup.heir === value
                      ? 'border-accent bg-accent/[0.08] font-medium text-strong'
                      : 'border-line bg-surface text-body hover:border-line-strong'
                  )}
                >
                  <span
                    aria-hidden
                    className={cn(
                      'flex size-3.5 flex-none items-center justify-center rounded-full border',
                      setup.heir === value ? 'border-accent' : 'border-line-strong'
                    )}
                  >
                    {setup.heir === value ? (
                      <span className="size-1.5 rounded-full bg-accent" />
                    ) : null}
                  </span>
                  {label}
                </button>
              ))}
            </div>
          </fieldset>
        </div>

        {/* The playground is four columns and three shapes; the builder has
            the rest, and its own describe-it-in-words box. */}
        <p className="mt-4 text-[0.8125rem] text-muted">
          A hot wallet, a company holding a key, more places, any threshold:{' '}
          <a href={href('build')} className="link">
            every option in the builder
          </a>
          .
        </p>

        <div className="mt-8 flex flex-wrap items-center gap-3">
          <Button
            variant="primary"
            className="min-h-11 px-5 text-[0.9375rem]"
            icon={<ArrowRight className="size-4" aria-hidden />}
            onClick={() => {
              addPlan(plan)
              navigateTo('overview')
            }}
          >
            Open this plan
          </Button>
          <Button
            className="min-h-11 px-4"
            icon={<PenLine className="size-4" aria-hidden />}
            onClick={() => {
              startPlan()
              navigateTo('design')
            }}
          >
            Describe one by hand
          </Button>
          <OpenFileButton
            className="min-h-11 px-4"
            icon={<FileUp className="size-4" aria-hidden />}
          >
            Open a plan file
          </OpenFileButton>
        </div>

        <div className="mt-8 border-t border-line pt-6">{promises}</div>
      </div>

      {/* The world's half: as tall as the screen on a wide one, and held in
          view while the reader works down the other half. */}
      <div
        ref={stage}
        onPointerDown={touch}
        className="order-2 min-w-0 border-y border-line lg:order-none lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:border-y-0 lg:border-l"
      >
        <div className="relative lg:sticky lg:top-[var(--header-h)] lg:h-[calc(100dvh-var(--header-h))]">
          <PlanWorld
            plan={plan}
            graph={graph}
            verdicts={new Map(outcomes.map((outcome) => [outcome.walletId, outcome.verdict]))}
            height="var(--stage-h)"
            className="rounded-none border-0 [--stage-h:min(60vh,26rem)] sm:[--stage-h:min(70vh,34rem)] lg:[--stage-h:100%]"
            label={`Your plan as a world${current.result ? `: ${current.result.scenario.label}` : ', with nothing wrong'}.`}
            fallback={
              <div className="h-[min(60vh,26rem)] sm:h-[min(70vh,34rem)] lg:h-full">
                <PlanDiagram graph={graph} height="100%" />
              </div>
            }
          />

          {/* What happened, and what each wallet can still do. */}
          <div className="pointer-events-none absolute inset-x-0 top-0 flex flex-wrap items-start justify-between gap-3 p-3 sm:p-5">
            <div className="max-w-[30rem] rounded-[var(--radius-card)] border border-line bg-surface/90 px-4 py-3 shadow-[var(--elev-2)] backdrop-blur">
              <p className="text-[0.8125rem] leading-snug text-muted" aria-live="polite">
                {current.result ? (
                  <>
                    <span className="font-medium text-strong">
                      {current.result.scenario.label}.
                    </span>{' '}
                    {current.result.scenario.question}
                  </>
                ) : (
                  <span className="font-medium text-strong">With nothing wrong.</span>
                )}
              </p>
              <ul aria-label="Each wallet" className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
                {outcomes.map((outcome) => {
                  const style = VERDICT[outcome.verdict]
                  const Icon = style.icon
                  return (
                    <li
                      key={outcome.walletId}
                      className="flex items-center gap-1.5 text-[1.0625rem]"
                    >
                      <Icon
                        className={cn('size-[1.1rem]', style.ink)}
                        strokeWidth={2.5}
                        aria-hidden
                      />
                      <span className="font-semibold text-strong">
                        {walletName(outcome.walletId)}
                      </span>
                      <span className={cn('font-semibold', style.ink)}>{style.label}</span>
                    </li>
                  )
                })}
              </ul>
            </div>
            <div className="pointer-events-auto flex items-start gap-2">
              <Counts counts={counts} />
              {still ? null : (
                <button
                  type="button"
                  onClick={() => setPlaying((value) => !value)}
                  aria-label={
                    playing ? 'Stop stepping through the situations' : 'Step through the situations'
                  }
                  className="flex size-9 items-center justify-center rounded-full border border-line bg-surface/90 text-muted shadow-[var(--elev-2)] backdrop-blur transition-colors hover:text-strong"
                >
                  {playing ? (
                    <Pause className="size-4" aria-hidden />
                  ) : (
                    <Play className="size-4" aria-hidden />
                  )}
                </button>
              )}
            </div>
          </div>

          {/* Things that happen in a life, as buttons. Under the world on a
              phone, where over it they would cover it. */}
          <div className="border-t border-line p-2 sm:pointer-events-none sm:absolute sm:inset-x-0 sm:bottom-0 sm:flex sm:justify-center sm:border-0 sm:p-5">
            <div className="flex items-stretch gap-1 overflow-x-auto sm:pointer-events-auto sm:flex-wrap sm:justify-center sm:overflow-visible sm:max-w-full sm:rounded-[var(--radius-card)] sm:border sm:border-line sm:bg-surface/92 sm:p-1.5 sm:shadow-[var(--elev-3)] sm:backdrop-blur">
              <div
                role="group"
                aria-label="What if"
                className="flex items-stretch gap-1 sm:flex-wrap sm:justify-center"
              >
                {situations.map((entry) => {
                  const active = entry.slot === current.slot
                  const Icon = entry.icon
                  return (
                    <button
                      key={entry.slot}
                      type="button"
                      aria-pressed={active}
                      onClick={() => {
                        touch()
                        setSlot(entry.slot)
                      }}
                      className={cn(
                        'flex min-w-[4.75rem] max-w-[6.75rem] flex-none flex-col items-center gap-1 rounded-[var(--radius-control)] px-2 py-2 text-[0.75rem] font-medium leading-tight transition-colors lg:max-xl:min-w-[4rem] lg:max-xl:py-1.5 lg:max-xl:text-[0.6875rem]',
                        active
                          ? 'bg-strong text-canvas'
                          : 'text-body hover:bg-[rgb(var(--tint)/0.06)] hover:text-strong'
                      )}
                    >
                      <Icon className="size-5 lg:max-xl:size-4" aria-hidden />
                      <span className="text-center">{entry.label}</span>
                      {/* What it does to each wallet, as each verdict's glyph. */}
                      <span aria-hidden className="flex gap-0.5">
                        {(entry.result?.wallets ?? today).map((outcome) => {
                          const Glyph = VERDICT[outcome.verdict].icon
                          return (
                            <Glyph
                              key={outcome.walletId}
                              className={cn(
                                'size-3',
                                active ? 'text-canvas' : VERDICT[outcome.verdict].ink
                              )}
                              strokeWidth={3}
                            />
                          )
                        })}
                      </span>
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
}

/** How many findings of the worst two kinds the plan has, as counts. Never a score. */
function Counts({ counts }: { counts: Record<Severity, number> }) {
  const shown = (['critical', 'high'] as const).filter((severity) => counts[severity] > 0)
  return (
    <div className="hidden rounded-[var(--radius-card)] border border-line bg-surface/90 px-4 py-3 text-right shadow-[var(--elev-2)] backdrop-blur sm:block">
      <p className="text-[0.75rem] text-muted">Findings in this plan</p>
      {shown.length === 0 ? (
        <p className="mt-1 text-[0.875rem] text-body">No critical or high</p>
      ) : (
        <p className="mt-0.5 flex justify-end gap-3">
          {shown.map((severity) => (
            <span key={severity} data-sev={severity} className="flex items-baseline gap-1">
              <span className="sev-text text-[1.375rem] font-semibold tabular-nums">
                {counts[severity]}
              </span>
              <span className="text-[0.8125rem] text-body">
                {SEVERITY_LABEL[severity].toLowerCase()}
              </span>
            </span>
          ))}
        </p>
      )}
    </div>
  )
}
