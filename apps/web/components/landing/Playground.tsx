'use client'

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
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
import { PlanWorld, useWorldAvailable } from '@/components/world/PlanWorld.tsx'
import { useCovered } from '@/components/world/useCovered.ts'
import { PlanDiagram } from '@/components/graph/PlanDiagram.tsx'
import { StoryBeats } from '@/components/scenarios/Story.tsx'
import { Button, IconButton } from '@/components/ui/Button.tsx'
import { OpenFileButton } from '@/components/file/OpenFileButton.tsx'
import { SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { VERDICT, VERDICT_ORDER } from '@/lib/verdict.ts'
import { storyOf } from '@/lib/story.ts'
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
const PLACES: { kind: LocationKind; label: string; short: string }[] = [
  { kind: 'home', label: 'Home', short: 'Home' },
  { kind: 'trusted-person', label: "Relative's house", short: 'Relative' },
  { kind: 'bank-vault', label: 'Bank box', short: 'Bank' },
  { kind: 'second-home', label: 'Second home', short: '2nd home' },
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
  /** The world's own name for it, which is also the button's. */
  label: string
  /** What the grid's column says under its group: the place, or the event. */
  short: string
  /** The kind of thing that happens, as the grid groups them. */
  group: string | null
}

const GROUP: Partial<Record<ScenarioKind, string>> = {
  'location-lost': 'Lost',
  'disaster-group-lost': 'Lost',
  'location-compromised': 'Broken into',
  'user-death': 'After you',
  coercion: 'Forced',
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
  const shortOf = (result: ScenarioResult) => {
    const kind = result.scenario.kind
    if (kind === 'location-lost' || kind === 'location-compromised')
      return PLACES[placeOf(result)]?.short ?? 'A place'
    if (kind === 'disaster-group-lost') return 'Whole area'
    if (kind === 'user-death') return 'Your death'
    // The engine's own figure: "Under compulsion, within 8h".
    const within = /within (\S+)$/i.exec(result.scenario.world.label)
    return within ? `Within ${within[1]}` : 'Compelled'
  }
  return [
    {
      slot: 'today',
      result: null,
      icon: ShieldCheck,
      label: 'Nothing wrong',
      short: 'Now',
      group: null,
    },
    ...picked.map((result) => ({
      slot: `${result.scenario.kind}:${placeOf(result)}`,
      result,
      icon: ICON[result.scenario.kind] ?? Flame,
      label: result.scenario.world.label,
      short: shortOf(result),
      group: GROUP[result.scenario.kind] ?? null,
    })),
  ]
}

/** How long each situation stays before the next, while it plays: three beats and a read. */
const DWELL = 6500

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
  const report = useMemo(() => analyze(plan, { includeScenarios: false }), [plan])
  const index = Math.max(
    0,
    situations.findIndex((entry) => entry.slot === slot)
  )
  const current = situations[index]!
  const today = useMemo(() => {
    const world = baseWorld(plan)
    return plan.wallets.map((wallet) => ({
      walletId: wallet.id,
      verdict: verdictFor('availability', evaluateWallet(plan, wallet, world)) as Verdict,
    }))
  }, [plan])
  const outcomes = current.result?.wallets ?? today
  const world = useMemo(() => current.result?.scenario.world ?? baseWorld(plan), [plan, current])
  const graph = useMemo(() => buildGraph(plan, world, { includePeople: true }), [plan, world])
  const story = useMemo(
    () => storyOf(plan, world, report.findings, current.result?.scenario.id ?? null),
    [plan, world, report, current]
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
    }, DWELL)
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

  // What the story card and the grid cover of the world, from the width
  // where they are laid over it.
  const { covered, world: stageRef, over: cardRef, under: dockRef } = useCovered()
  // The flat drawing has no camera to frame it below a card, so in its place
  // the card, the drawing and the grid stand one under another.
  const flat = !useWorldAvailable()

  const touch = () => setPlaying(false)
  const change = (next: Partial<Setup>) => {
    touch()
    setSetup((value) => ({ ...value, ...next }))
  }
  const step = (by: number) => {
    touch()
    setSlot(situations[(index + by + situations.length) % situations.length]!.slot)
  }
  const Icon = current.icon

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
        </div>
        {/* How somebody comes back, so quieter than the two ways to start: as
            a third bordered button it wrapped onto a row of its own. */}
        <div className="mt-3 flex flex-wrap items-center gap-x-1.5 text-[0.8125rem] text-muted">
          Kept one before?
          <OpenFileButton
            variant="ghost"
            className="min-h-0 gap-1 p-0 text-[0.8125rem] text-accent underline decoration-accent/40 underline-offset-2 hover:bg-transparent hover:text-accent hover:decoration-accent"
            icon={<FileUp className="size-3.5" aria-hidden />}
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
        <div
          ref={stageRef}
          className={cn(
            'relative flex flex-col lg:sticky lg:top-[var(--header-h)] lg:h-[calc(100dvh-var(--header-h))]',
            !flat && 'lg:block'
          )}
        >
          <PlanWorld
            plan={plan}
            graph={graph}
            verdicts={new Map(outcomes.map((outcome) => [outcome.walletId, outcome.verdict]))}
            height="var(--stage-h)"
            inset={covered}
            className="rounded-none border-0 [--stage-h:min(60vh,26rem)] sm:[--stage-h:min(70vh,34rem)] lg:[--stage-h:100%]"
            label={`Your plan as a world${current.result ? `: ${current.result.scenario.label}` : ', with nothing wrong'}.`}
            fallback={
              <div className="h-[min(60vh,26rem)] sm:h-[min(70vh,34rem)] lg:h-auto lg:min-h-0 lg:flex-1">
                <PlanDiagram graph={graph} height="100%" minHeight="100%" />
              </div>
            }
          />

          {/* What happened, what it did, and what to do about it, told in
              that order. Over the sky of the world on a wide screen; under
              the outcomes on a narrow one, where over it would cover it. */}
          <div
            ref={cardRef}
            className={cn(
              'order-3 border-t border-line bg-surface p-4 sm:px-6 lg:absolute lg:left-5 lg:top-5 lg:w-[min(27rem,calc(100%-2.5rem))] lg:rounded-[var(--radius-card)] lg:border lg:bg-surface/92 lg:p-4 lg:shadow-[var(--elev-3)] lg:backdrop-blur xl:w-[29rem] short:w-[min(35rem,calc(100%-2.5rem))]',
              flat && 'lg:static lg:order-first lg:m-5 lg:mb-3 lg:flex-none'
            )}
          >
            <div className="flex items-start gap-3">
              <span
                aria-hidden
                className="flex size-9 flex-none items-center justify-center rounded-full bg-accent/10 text-accent"
              >
                <Icon className="size-[1.125rem]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="text-[0.75rem] text-muted">
                  {current.result ? (
                    <>
                      {index} of {situations.length - 1}
                      {current.group ? ` · ${current.group}` : null}
                    </>
                  ) : (
                    'Before anything happens'
                  )}
                </p>
                <p
                  className="text-[1rem] font-semibold leading-snug text-strong"
                  aria-live="polite"
                >
                  {current.result ? `${current.result.scenario.label}.` : 'With nothing wrong.'}
                </p>
                {current.result ? (
                  <p className="text-[0.8125rem] text-muted short:hidden lg:max-xl:hidden">
                    {current.result.scenario.question}
                  </p>
                ) : null}
              </div>
              <div className="flex flex-none items-center gap-0.5">
                <IconButton label="Previous situation" onClick={() => step(-1)}>
                  <ChevronLeft className="size-4" aria-hidden />
                </IconButton>
                <IconButton label="Next situation" onClick={() => step(1)}>
                  <ChevronRight className="size-4" aria-hidden />
                </IconButton>
                {still ? null : (
                  <IconButton
                    label={
                      playing
                        ? 'Stop stepping through the situations'
                        : 'Step through the situations'
                    }
                    onClick={() => setPlaying((value) => !value)}
                    // The stage stops playing on any touch, which would stop
                    // it before this could start it again.
                    onPointerDown={(event) => event.stopPropagation()}
                  >
                    {playing ? (
                      <Pause className="size-4" aria-hidden />
                    ) : (
                      <Play className="size-4" aria-hidden />
                    )}
                  </IconButton>
                )}
              </div>
            </div>
            <StoryBeats
              key={`${current.slot}:${situations.length}:${setup.where.join('')}:${setup.heir}`}
              story={story}
              listLabel="Each wallet"
              // Over a world only 528 pixels wide the card would hide most
              // of it, so there the remedy is left to the finding it opens.
              // On a short screen the card widens and names each beat beside
              // it, which is the same words in fewer lines.
              className="story-dense mt-3 border-t border-line pt-3 lg:max-xl:[&_.story-remedy]:hidden"
              idle={
                current.result
                  ? undefined
                  : still
                    ? 'Choose something that could happen, below, and watch what it does.'
                    : 'Watch it work through what could happen, or choose one below.'
              }
              todoAction={(finding) => (
                <button
                  type="button"
                  onClick={() => {
                    addPlan(plan)
                    navigateTo('findings', finding.id)
                  }}
                  className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent hover:underline"
                >
                  Open this plan at this finding
                  <ArrowRight className="size-3.5" aria-hidden />
                </button>
              )}
            />
          </div>

          <div className="pointer-events-none absolute right-5 top-5 hidden xl:block">
            <Counts counts={report.counts} />
          </div>

          {/* Everything that can happen against every wallet, at once: the
              outcomes in one grid, and the way to choose one. */}
          <div
            ref={dockRef}
            className={cn(
              'order-2 border-t border-line p-3 sm:px-6 lg:absolute lg:inset-x-3 lg:bottom-5 lg:flex lg:justify-center lg:border-0 lg:p-0 xl:inset-x-5',
              flat && 'lg:static lg:order-last lg:mx-3 lg:mb-5 lg:mt-3 lg:flex-none xl:mx-5'
            )}
          >
            <OutcomeGrid
              situations={situations}
              wallets={plan.wallets.map((wallet) => ({ id: wallet.id, name: wallet.label }))}
              today={today}
              current={current.slot}
              dwell={auto ? DWELL : null}
              onPick={(slot) => {
                touch()
                setSlot(slot)
              }}
            />
          </div>
        </div>
      </div>
    </section>
  )
}

/**
 * Every situation against every wallet, as one grid: a column per situation,
 * grouped by what kind of thing happens, and a row per wallet. Each column is
 * the button that draws it, so choosing a situation and reading what it does
 * are the same glance. Each cell is the verdict's glyph on the verdict's tint,
 * never the colour alone, and the words are in the key underneath.
 */
function OutcomeGrid({
  situations,
  wallets,
  today,
  current,
  dwell,
  onPick,
}: {
  situations: Situation[]
  wallets: { id: string; name: string }[]
  today: { walletId: string; verdict: Verdict }[]
  current: string
  /** How long the chosen column stays, while it plays; null while it does not. */
  dwell: number | null
  onPick: (slot: string) => void
}) {
  const groups: { label: string | null; items: Situation[] }[] = []
  for (const entry of situations) {
    const last = groups[groups.length - 1]
    if (last && last.label === entry.group) last.items.push(entry)
    else groups.push({ label: entry.group, items: [entry] })
  }
  const seen = new Set(
    situations.flatMap((entry) =>
      (entry.result?.wallets ?? today).map((outcome) => outcome.verdict)
    )
  )

  return (
    <div className="min-w-0 max-w-full overflow-x-auto lg:rounded-[var(--radius-card)] lg:border lg:border-line lg:bg-surface lg:px-2.5 lg:pb-2.5 lg:pt-2 lg:shadow-[var(--elev-3)]">
      {/* Shrinks to the stage before it scrolls, so a label takes two lines
          rather than pushing a column out of sight. */}
      <div role="group" aria-label="What if" className="flex min-w-full items-stretch">
        {/* The wallets, as row names, level with their cells. */}
        <div aria-hidden className="sticky left-0 z-10 flex flex-none flex-col bg-surface pr-2">
          <span className="h-5" />
          <span className="h-12" />
          {wallets.map((wallet) => (
            <span
              key={wallet.id}
              className="flex h-7 max-w-[5.5rem] items-center truncate text-[0.75rem] font-medium text-strong"
            >
              {wallet.name}
            </span>
          ))}
        </div>
        {groups.map((group, at) => (
          <div
            key={group.label ?? 'now'}
            className={cn('flex flex-col xl:px-1', at > 0 && 'border-l border-line')}
            style={{ flexGrow: group.items.length }}
          >
            <span className="flex h-5 items-center justify-center whitespace-nowrap px-1 text-[0.6875rem] font-medium text-muted">
              {group.label ?? ''}
            </span>
            <div className="flex">
              {group.items.map((entry) => {
                const active = entry.slot === current
                const Icon = entry.icon
                return (
                  <button
                    key={entry.slot}
                    type="button"
                    aria-pressed={active}
                    aria-label={entry.label}
                    // What it does to each wallet, in words, for a pointer
                    // resting on it and for a screen reader, which hears the
                    // glyphs as nothing.
                    title={`${entry.result?.scenario.label ?? 'The plan as it stands'}. ${(
                      entry.result?.wallets ?? today
                    )
                      .map(
                        (outcome) =>
                          `${wallets.find((wallet) => wallet.id === outcome.walletId)?.name ?? 'A wallet'} ${VERDICT[outcome.verdict].label}`
                      )
                      .join(', ')}.`}
                    onClick={() => onPick(entry.slot)}
                    className={cn(
                      'group/col relative flex min-w-[2.75rem] flex-1 flex-col items-stretch rounded-[var(--radius-control)] px-0.5 pb-1 transition-colors xl:min-w-[3.25rem] xl:px-1',
                      active
                        ? 'bg-accent/10 ring-1 ring-inset ring-accent/60'
                        : 'hover:bg-[rgb(var(--tint)/0.05)]'
                    )}
                  >
                    <span
                      className={cn(
                        'relative flex h-12 flex-col items-center gap-0.5 pt-1',
                        active ? 'text-accent' : 'text-muted group-hover/col:text-strong'
                      )}
                    >
                      <Icon className="size-4" aria-hidden />
                      <span
                        className={cn(
                          // Two words may take two lines where the stage is narrow.
                          'text-center text-[0.6875rem] leading-[1.1] xl:whitespace-nowrap',
                          active ? 'font-semibold text-strong' : 'font-medium'
                        )}
                      >
                        {entry.short}
                      </span>
                      {active && dwell ? (
                        <span
                          aria-hidden
                          key={entry.slot}
                          className="dwell absolute inset-x-1 bottom-0 h-0.5 rounded-full bg-accent"
                          style={{ animationDuration: `${dwell}ms` }}
                        />
                      ) : null}
                    </span>
                    {(entry.result?.wallets ?? today).map((outcome) => {
                      const style = VERDICT[outcome.verdict]
                      const Glyph = style.icon
                      return (
                        <span
                          key={outcome.walletId}
                          className="flex h-7 items-center justify-center"
                        >
                          <span
                            className={cn(
                              'flex h-6 w-full max-w-[2.75rem] items-center justify-center rounded-[5px] border',
                              style.cell
                            )}
                          >
                            <Glyph className="size-3.5" strokeWidth={3} aria-hidden />
                          </span>
                        </span>
                      )
                    })}
                  </button>
                )
              })}
            </div>
          </div>
        ))}
      </div>
      {/* The words for the glyphs, only those the grid uses. */}
      <p
        aria-hidden
        className="mt-1.5 flex flex-wrap justify-center gap-x-3.5 gap-y-1 text-[0.6875rem] text-muted"
      >
        {VERDICT_ORDER.filter((verdict) => seen.has(verdict)).map((verdict) => {
          const Glyph = VERDICT[verdict].icon
          return (
            <span key={verdict} className="inline-flex items-center gap-1">
              <Glyph className={cn('size-3', VERDICT[verdict].ink)} strokeWidth={3} aria-hidden />
              {VERDICT[verdict].label}
            </span>
          )
        })}
      </p>
    </div>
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
