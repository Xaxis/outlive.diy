'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowRight,
  ChevronLeft,
  ChevronRight,
  Eraser,
  Maximize2,
  Minimize2,
  MousePointerClick,
  RotateCcw,
} from 'lucide-react'
import {
  baseWorld,
  buildGraph,
  evaluateWallet,
  verdictFor,
  without,
  type GraphNode,
  type Ref,
  type World,
} from '@outlive/core'
import { MEASURE, Panel, ViewHeader } from '@/components/ui/Surface.tsx'
import { Disclosure } from '@/components/ui/Disclosure.tsx'
import { Segmented } from '@/components/ui/Field.tsx'
import {
  DiagramLegend,
  DiagramOmissions,
  DiagramSummary,
  PlanDiagram,
} from '@/components/graph/PlanDiagram.tsx'
import { TODAY, useLens } from '@/components/graph/Lens.tsx'
import { PlanWorld } from '@/components/world/PlanWorld.tsx'
import { NodeDetail } from '@/components/graph/NodeDetail.tsx'
import { WalletStanding } from '@/components/graph/WalletStanding.tsx'
import { CustomScenario } from '@/components/scenarios/CustomScenario.tsx'
import { QuorumTable } from '@/components/map/QuorumTable.tsx'
import { StoryBeats } from '@/components/scenarios/Story.tsx'
import { IconButton } from '@/components/ui/Button.tsx'
import { useActivePlan, useStore } from '@/lib/store.ts'
import { useReport, useScenarioResults } from '@/lib/analysis.ts'
import { NothingYet } from '@/components/shell/NothingYet.tsx'
import { navigateTo, useRoute } from '@/lib/router.ts'
import { SECTION_FOR } from '@/lib/sections.ts'
import { VERDICT } from '@/lib/verdict.ts'
import { storyOf } from '@/lib/story.ts'
import { cn } from '@/lib/cn.ts'
import { AGENT_KNOCKOUT, takeAgentKnockouts } from '@/lib/agent/tools.ts'

/**
 * The map, as an instrument.
 *
 * It said "take one thing away and watch what stops working", and taking a
 * thing away meant finding its world in a list of twenty, or selecting its box
 * and then finding a button under the drawing. Now a click on a box takes it
 * away, a second click puts it back, and several can be gone at once. The
 * verdict for every wallet sits on the drawing itself, so the answer to a
 * click is where the click was, on a phone as much as on a desk.
 *
 * The enumerated worlds are a strip above the drawing rather than a column
 * beside it, which gives the drawing the whole width: beside a column it was
 * shrunk to three quarters and unreadable. Knockouts compose on top of the
 * world chosen in the strip through the same `without` every scenario uses, so
 * nothing here is a second evaluator. In a world where somebody else is
 * inside, a knockout starts again from today, because "they broke in, and
 * also the flat burned down" is not a question one set of colours can answer.
 */

const CANVAS = 'clamp(22rem, calc(100dvh - 19rem), 44rem)'

type Removal = { kind: 'locations' | 'objects' | 'people'; id: string }
type Knockout = Removal & { label: string }

/** What a click on a box removes, or null for a box that is not a thing. */
function removal(node: GraphNode): Removal | null {
  if (node.kind === 'place' && node.ref) return { kind: 'locations', id: node.ref.id }
  if (node.kind === 'person' && node.ref) return { kind: 'people', id: node.ref.id }
  if ((node.kind === 'device' || node.kind === 'backup' || node.kind === 'key') && node.ref)
    return { kind: 'objects', id: node.ref.id }
  if (node.kind === 'config') {
    const id = node.id.slice(node.id.indexOf(':') + 1)
    return id.endsWith('-none') ? null : { kind: 'objects', id }
  }
  return null
}

export function MapView() {
  const plan = useActivePlan()
  const report = useReport(plan)
  const results = useScenarioResults(plan)
  const select = useStore((state) => state.select)
  const [route] = useRoute()
  const lens = useLens(plan, route.section)
  const [composed, setComposed] = useState<World | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [mode, setMode] = useState<'remove' | 'inspect'>('remove')
  const [knocked, setKnocked] = useState<Knockout[]>([])
  const [full, setFull] = useState(false)
  const [filter, setFilter] = useState<'bad' | 'all'>('bad')

  // Stable, because the composer reports from an effect that depends on it,
  // and it only clears the knockouts when there were some. An inline arrow
  // here re-ran that effect on every render and wiped every click.
  // A null report means nothing is composed, which invalidates no knockout;
  // clearing on it wiped a set made while the composer was still mounting.
  const onComposed = useCallback((next: World | null) => {
    if (next) setKnocked((current) => (current.length === 0 ? current : []))
    setComposed(next)
  }, [])

  const start = composed ?? lens.world
  const world = useMemo(() => {
    if (!start || knocked.length === 0 || start.actor === 'adversary') return start
    const of = (kind: Removal['kind']) =>
      knocked.filter((entry) => entry.kind === kind).map((entry) => entry.id)
    return {
      ...without(start, {
        locations: of('locations'),
        objects: of('objects'),
        people: of('people'),
      }),
      label: `Without ${knocked.map((entry) => entry.label).join(', ')}`,
    }
  }, [start, knocked])

  const graph = useMemo(() => (plan && world ? buildGraph(plan, world) : null), [plan, world])
  // The world shows who can open what as well, so it asks for the people.
  const worldGraph = useMemo(
    () => (plan && world ? buildGraph(plan, world, { includePeople: true }) : null),
    [plan, world]
  )
  const selected = graph?.nodes.find((node) => node.id === selectedId) ?? null
  const byScenario = useMemo(
    () => new Map(results.map((result) => [result.scenario.id, result])),
    [results]
  )
  const { id: lensId, set: setLens } = lens
  // The list as the reader sees it: what breaks, or everything, and always
  // the situation on screen. Stepping walks down this list, so Next is the
  // line under the one that is lit.
  const groups = useMemo(
    () =>
      lens.groups
        .map((group) => ({
          ...group,
          scenarios: group.scenarios.filter(
            (scenario) =>
              filter === 'all' ||
              scenario.id === lensId ||
              byScenario.get(scenario.id)?.alarming === true
          ),
        }))
        .filter((group) => group.scenarios.length > 0),
    [lens.groups, filter, lensId, byScenario]
  )
  const order = useMemo(
    () => [TODAY, ...groups.flatMap((group) => group.scenarios.map((entry) => entry.id))],
    [groups]
  )
  const total = lens.groups.reduce((sum, group) => sum + group.scenarios.length, 0)
  // On a narrow screen the list and the toggles sit below the world, a
  // scroll away from what they change, and a choice made there changed
  // nothing the reader could see. When none of the answer is on screen, it
  // is brought there.
  const answer = useRef<HTMLDivElement>(null)
  const showAnswer = () =>
    requestAnimationFrame(() => {
      const card = answer.current
      if (!card || window.matchMedia?.('(min-width: 64rem)').matches) return
      const top = card.getBoundingClientRect().top
      if (top >= 56 && top < window.innerHeight - 160) return
      const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
      card.scrollIntoView?.({ block: 'start', behavior: still ? 'auto' : 'smooth' })
    })

  const pickWorld = (id: string) => {
    setComposed(null)
    setKnocked([])
    setLens(id)
    showAnswer()
  }

  const step = useCallback(
    (by: number) => {
      const at = composed ? 0 : Math.max(0, order.indexOf(lensId))
      setComposed(null)
      setKnocked([])
      setLens(order[(at + by + order.length) % order.length]!)
    },
    [order, lensId, setLens, composed]
  )

  // [ and ] step through the worlds, as the buttons over the world do. Escape
  // leaves full screen.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFull(false)
      if (event.key !== '[' && event.key !== ']') return
      if (event.metaKey || event.ctrlKey || event.altKey) return
      const target = event.target as HTMLElement | null
      if (target && /^(input|textarea|select)$/i.test(target.tagName)) return
      event.preventDefault()
      step(event.key === ']' ? 1 : -1)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [step])

  // An assistant driving the page through WebMCP takes things away here the
  // way a reader would, one at a time, so the verdicts visibly change.
  useEffect(() => {
    let timers: number[] = []
    const stage = () => {
      const items = takeAgentKnockouts()
      if (!items) return
      setComposed(null)
      setMode('remove')
      setKnocked([])
      setLens(TODAY)
      timers = items.map((item, index) =>
        window.setTimeout(
          () =>
            setKnocked((current) =>
              current.some((entry) => entry.id === item.id) ? current : [...current, item]
            ),
          350 * (index + 1)
        )
      )
    }
    // Taken in a timer rather than now, so that a mount that is immediately
    // undone, as development mode does to every component, leaves the request
    // for the mount that stays.
    const play = () => {
      timers.forEach((timer) => window.clearTimeout(timer))
      timers = [window.setTimeout(stage, 0)]
    }
    play()
    window.addEventListener(AGENT_KNOCKOUT, play)
    return () => {
      window.removeEventListener(AGENT_KNOCKOUT, play)
      timers.forEach((timer) => window.clearTimeout(timer))
    }
  }, [setLens])

  // Full screen owns the page: nothing behind it should scroll.
  useEffect(() => {
    if (!full) return
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = previous
    }
  }, [full])

  // The chosen world's chip stays in view as the strip scrolls sideways,
  // without scrolling the page.
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = strip.current
    const chip = element?.querySelector<HTMLElement>('[aria-pressed="true"]')
    if (!element || !chip) return
    const left = chip.offsetLeft - element.offsetLeft
    if (
      left < element.scrollLeft ||
      left + chip.offsetWidth > element.scrollLeft + element.clientWidth
    )
      element.scrollLeft = left - 24
  }, [lensId])

  if (!plan || !report) return null

  if (plan.locations.length === 0 || plan.keys.length === 0) {
    return (
      <div className={MEASURE.wide}>
        <ViewHeader
          eyebrow="What could go wrong"
          title="What if"
          question="What this plan rests on, and what happens when part of it is gone."
        />
        <NothingYet what="there is nothing to draw: the map needs at least one place and one key." />
      </div>
    )
  }

  const edit = (ref: Ref) => {
    if (ref.type !== 'backup' && ref.type !== 'path') select(ref)
    navigateTo('design', SECTION_FOR[ref.type])
  }

  const onNode = (id: string) => {
    const node = graph?.nodes.find((entry) => entry.id === id)
    if (!node) return
    const gone = removal(node)
    // A wallet or a path explains itself in either mode: there is nothing to
    // take away, and asking why is what a click on one means.
    if (mode === 'inspect' || !gone) {
      setSelectedId(id === selectedId ? null : id)
      return
    }
    if (start?.actor === 'adversary') {
      setComposed(null)
      setLens(TODAY)
    }
    setSelectedId(null)
    setKnocked((current) =>
      current.some((entry) => entry.id === gone.id)
        ? current.filter((entry) => entry.id !== gone.id)
        : [
            ...current,
            // Every descriptor box says "Descriptor"; the chip says which.
            { ...gone, label: node.kind === 'config' ? `Descriptor, ${node.detail}` : node.label },
          ]
    )
  }

  // The same knockout as a click on the box, for a thing named rather than
  // pointed at: on a phone most of the boxes are off to the right.
  const toggleThing = (thing: Knockout) => {
    if (start?.actor === 'adversary') {
      setComposed(null)
      setLens(TODAY)
    }
    setSelectedId(null)
    setKnocked((current) =>
      current.some((entry) => entry.id === thing.id)
        ? current.filter((entry) => entry.id !== thing.id)
        : [...current, thing]
    )
    showAnswer()
  }
  const things: Knockout[] = [
    ...plan.locations.map((entry) => ({
      kind: 'locations' as const,
      id: entry.id,
      label: entry.label,
    })),
    ...plan.devices.map((entry) => ({
      kind: 'objects' as const,
      id: entry.id,
      label: entry.label,
    })),
    ...plan.keys.map((entry) => ({ kind: 'objects' as const, id: entry.id, label: entry.label })),
    ...plan.people.map((entry) => ({ kind: 'people' as const, id: entry.id, label: entry.label })),
  ]

  const adversary = world?.actor === 'adversary'
  const verdicts = world
    ? plan.wallets.map((wallet) => {
        const availability = evaluateWallet(plan, wallet, world)
        return {
          wallet,
          availability,
          verdict: verdictFor(adversary ? 'adversary' : 'availability', availability),
        }
      })
    : []
  const caption = composed
    ? 'A situation you composed by hand.'
    : knocked.length > 0
      ? `${lens.scenario ? `${lens.scenario.label}, and without ` : 'Without '}${knocked
          .map((entry) => entry.label)
          .join(', ')}.`
      : lens.caption

  const asItStands = !composed && knocked.length === 0 && lensId === TODAY
  const today = baseWorld(plan)
  const standing = plan.wallets.map((wallet) => ({
    verdict: verdictFor('availability', evaluateWallet(plan, wallet, today)),
    wallet: wallet.label,
  }))

  // What to do comes from the findings the engine raised for this world. A
  // single thing taken away by hand is a world the engine also enumerated, so
  // it is told with that world's findings; several at once are not, and say so.
  const single = !composed && lensId === TODAY && knocked.length === 1 ? knocked[0]! : null
  const scenarioId = composed
    ? null
    : knocked.length === 0
      ? (lens.scenario?.id ?? null)
      : single
        ? (results.find(
            (result) =>
              result.scenario.world.actor === 'user' &&
              result.scenario.kind.endsWith('-lost') &&
              result.scenario.id.endsWith(`:${single.id}`)
          )?.scenario.id ?? null)
        : null
  const story = world && graph ? storyOf(plan, world, report.findings, scenarioId, graph) : null
  const groupOf = lens.groups.find((group) =>
    group.scenarios.some((scenario) => scenario.id === lensId)
  )
  const kicker = composed
    ? 'Composed by hand'
    : knocked.length > 0
      ? 'Taken away by hand'
      : lensId === TODAY
        ? 'Before anything happens'
        : `${Math.max(1, order.indexOf(lensId))} of ${order.length - 1}${groupOf ? ` · ${groupOf.label}` : ''}`

  return (
    <div className={MEASURE.wide}>
      <ViewHeader
        eyebrow="What could go wrong"
        title="What if"
        question="Choose something that could happen, or take anything away yourself, and see which wallets can still be opened."
      />

      <div className="grid gap-5 lg:grid-cols-[17.5rem_minmax(0,1fr)]">
        {/* What to try: the situations the engine enumerates, then anything
            in the plan to take away by hand. One column, so choosing is
            reading down a list rather than scrolling a strip sideways. */}
        <aside className="order-2 min-w-0 space-y-5 no-print lg:order-1 lg:sticky lg:top-[calc(var(--header-h)+1rem)] lg:max-h-[calc(100dvh-var(--header-h)-2rem)] lg:self-start lg:overflow-y-auto lg:pr-1">
          <section aria-labelledby="situations">
            <div className="mb-2 flex items-center justify-between gap-2">
              <h2 id="situations" className="display text-[1.2rem] leading-tight">
                Situations
              </h2>
              <Segmented
                value={filter}
                onChange={setFilter}
                options={[
                  { value: 'bad', label: 'What breaks' },
                  { value: 'all', label: `All ${total}` },
                ]}
              />
            </div>
            {/* Which glyph is which wallet: the list is a grid of every
                situation against every wallet, and this is its header. */}
            <div
              aria-hidden
              className="sticky top-0 z-10 flex justify-end bg-canvas px-2 pb-1 pt-0.5"
            >
              {plan.wallets.slice(0, 5).map((wallet) => (
                <span
                  key={wallet.id}
                  title={wallet.label}
                  className="w-8 truncate text-center text-[0.6875rem] font-medium text-muted"
                >
                  {wallet.label}
                </span>
              ))}
            </div>
            <div
              ref={strip}
              role="group"
              aria-label="Worlds"
              className="space-y-0.5 max-lg:max-h-56 max-lg:overflow-y-auto"
            >
              <WorldChip
                label="As it stands"
                active={asItStands}
                verdicts={standing}
                onClick={() => pickWorld(TODAY)}
              />
              {groups.map((group) => (
                <div key={group.label} className="pt-2">
                  <p className="eyebrow px-2 pb-1">{group.label}</p>
                  {group.scenarios.map((scenario) => (
                    <WorldChip
                      key={scenario.id}
                      label={scenario.label}
                      active={!composed && lensId === scenario.id}
                      verdicts={byScenario.get(scenario.id)?.wallets.map((outcome) => ({
                        verdict: outcome.verdict,
                        wallet:
                          plan.wallets.find((wallet) => wallet.id === outcome.walletId)?.label ??
                          'A wallet',
                      }))}
                      onClick={() => pickWorld(scenario.id)}
                    />
                  ))}
                </div>
              ))}
            </div>
          </section>

          <section aria-labelledby="take-away">
            {/* Wraps rather than squeezes: the heading stays on one line and
                the way back drops under it. */}
            <div className="mb-2 flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
              <h2 id="take-away" className="display text-[1.2rem] leading-tight">
                Take something away
              </h2>
              {knocked.length > 0 ? (
                <button
                  type="button"
                  onClick={() => setKnocked([])}
                  className="flex items-center gap-1 text-xs text-muted hover:text-strong"
                >
                  <RotateCcw className="size-3" aria-hidden />
                  Put everything back
                </button>
              ) : null}
            </div>
            {/* Every place, device, key and person, pressed while it is gone:
                the same as clicking it in the picture, for a keyboard and for
                a thing that is hard to point at. */}
            <div role="group" aria-label="Take something away" className="flex flex-wrap gap-1.5">
              {things.map((thing) => {
                const gone = knocked.some((entry) => entry.id === thing.id)
                return (
                  <button
                    key={thing.id}
                    type="button"
                    aria-pressed={gone}
                    onClick={() => toggleThing(thing)}
                    className={cn(
                      'chip transition-colors',
                      gone
                        ? 'border-critical/60 bg-critical/10 text-strong line-through'
                        : 'hover:border-line-strong hover:text-strong'
                    )}
                  >
                    {thing.label}
                  </button>
                )
              })}
            </div>
          </section>

          <Disclosure size="aside" title="Compose a situation by hand">
            <CustomScenario plan={plan} onChange={onComposed} />
          </Disclosure>
        </aside>

        <section className="order-1 min-w-0 lg:order-2" aria-label="The world">
          <div
            className={cn(
              full ? 'fixed inset-0 z-50 flex flex-col overflow-hidden bg-canvas p-3' : 'relative'
            )}
          >
            {/* The answer, above the picture: which situation this is, then
                what it took, what it does to each wallet and what to do,
                told in that order each time the situation changes. */}
            <div
              ref={answer}
              className="story-frame mb-3 scroll-mt-[calc(var(--header-h)+0.75rem)] rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 shadow-[var(--elev-1)]"
            >
              <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
                <div className="min-w-[12rem] flex-1">
                  <p className="text-[0.75rem] text-muted">{kicker}</p>
                  <p
                    className="text-[0.9375rem] font-semibold leading-snug text-strong"
                    aria-live="polite"
                  >
                    {caption}
                  </p>
                </div>
                <div className="flex items-center gap-1 no-print">
                  <IconButton
                    label="Previous situation"
                    title="Previous situation ([)"
                    onClick={() => step(-1)}
                  >
                    <ChevronLeft className="size-4" aria-hidden />
                  </IconButton>
                  <IconButton
                    label="Next situation"
                    title="Next situation (])"
                    onClick={() => step(1)}
                  >
                    <ChevronRight className="size-4" aria-hidden />
                  </IconButton>
                  <span aria-hidden className="mx-1 h-5 w-px bg-line" />
                  <Segmented
                    value={mode}
                    onChange={setMode}
                    options={[
                      { value: 'remove', label: 'Take away' },
                      { value: 'inspect', label: 'Explain' },
                    ]}
                  />
                  <IconButton
                    label={full ? 'Leave full screen' : 'Full screen'}
                    title={full ? 'Leave full screen (Esc)' : 'Full screen'}
                    onClick={() => setFull((value) => !value)}
                  >
                    {full ? (
                      <Minimize2 className="size-4" aria-hidden />
                    ) : (
                      <Maximize2 className="size-4" aria-hidden />
                    )}
                  </IconButton>
                </div>
              </div>
              {story ? (
                <StoryBeats
                  // A new situation is news and is told beat by beat; a thing
                  // taken away changes the words in place, since the world
                  // under it already moves to show what went.
                  key={`${lensId}:${composed ? 'composed' : ''}`}
                  story={story}
                  layout="row"
                  listLabel="What happens to each wallet"
                  className="mt-3 border-t border-line pt-3"
                  idle={
                    asItStands
                      ? 'Choose a situation, or click anything in the world to take it away, and it is told here.'
                      : undefined
                  }
                  todoAction={(finding) => (
                    <button
                      type="button"
                      onClick={() => navigateTo('findings', finding.id)}
                      className="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-accent hover:underline no-print"
                    >
                      Open the finding
                      <ArrowRight className="size-3.5" aria-hidden />
                    </button>
                  )}
                />
              ) : null}
            </div>

            {graph ? (
              <div
                className={cn(
                  // A frame no taller than a plan is deep for its width: a
                  // plan is wide, and a taller frame is sky above and below
                  // it that pushes the bottom of it off the screen.
                  '[container-type:inline-size] [--world-h:min(70vh,46rem,115cqw)] lg:[--world-h:min(70vh,46rem,72cqw)]',
                  full && 'min-h-0 flex-1'
                )}
              >
                <PlanWorld
                  plan={plan}
                  graph={worldGraph ?? graph}
                  verdicts={new Map(verdicts.map((entry) => [entry.wallet.id, entry.verdict]))}
                  marked={new Set(knocked.map((entry) => entry.id))}
                  selectedId={mode === 'inspect' ? selectedId : null}
                  onSelectNode={onNode}
                  wheel={full ? 'zoom' : 'page'}
                  height={full ? 'calc(100dvh - 8rem)' : 'var(--world-h)'}
                  label={`The plan as a world: ${caption}`}
                  fallback={
                    <PlanDiagram
                      graph={graph}
                      // Never taller than the drawing needs, so a phone is not
                      // a screen of empty grey. Safe because the page reserves
                      // its scrollbar gutter: a height that follows the width,
                      // beside a scrollbar that came and went with the height,
                      // was a loop.
                      height={full ? 'calc(100dvh - 8rem)' : CANVAS}
                      minHeight={full ? 'calc(100dvh - 8rem)' : '16rem'}
                      selectedId={mode === 'inspect' ? selectedId : null}
                      onSelectNode={onNode}
                      marked={{ ids: new Set(knocked.map((entry) => entry.id)), label: 'removed' }}
                      className="print-block"
                    />
                  }
                />
              </div>
            ) : null}

            <p className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-faint no-print">
              <span className="flex items-center gap-1">
                {mode === 'remove' ? (
                  <Eraser className="size-3" aria-hidden />
                ) : (
                  <MousePointerClick className="size-3" aria-hidden />
                )}
                {mode === 'remove'
                  ? 'Click a place, a thing, a key or a person to take it away; click it again to put it back. Click a wallet to see why.'
                  : 'Click anything to see what it needs and what this situation does to it.'}
              </span>
              <span>Drag to turn, right drag to move, Ctrl and scroll to zoom.</span>
              <span className="max-md:hidden">[ and ] step through situations.</span>
            </p>
          </div>

          <Panel className="mt-4 p-4">
            {selected && graph ? (
              <NodeDetail
                plan={plan}
                graph={graph}
                report={report}
                node={selected}
                lens={lens}
                onEdit={edit}
                onClear={() => setSelectedId(null)}
              />
            ) : world ? (
              <WalletStanding
                plan={plan}
                world={world}
                onSelect={(id) => setSelectedId(`wallet:${id}`)}
              />
            ) : null}
            {graph ? (
              <div className="mt-3 space-y-2 border-t border-line pt-3">
                <DiagramSummary graph={graph} />
                <DiagramOmissions graph={graph} narrowed={false} />
                <Disclosure size="aside" title="What the picture means">
                  <DiagramLegend graph={graph} />
                </Disclosure>
              </div>
            ) : null}
          </Panel>
        </section>
      </div>

      <Disclosure
        className="mt-6"
        title="The same thing, as numbers"
        hint="How much of each wallet is inside one container, exactly."
      >
        <QuorumTable plan={plan} />
      </Disclosure>
    </div>
  )
}

/** One situation in the list: its name, and a dot per wallet for what it does. */
function WorldChip({
  label,
  active,
  verdicts,
  onClick,
}: {
  label: string
  active: boolean
  verdicts?: { verdict: keyof typeof VERDICT; wallet: string }[]
  onClick: () => void
}) {
  const lost = verdicts?.filter((entry) => entry.verdict === 'lost').length ?? 0
  const taken = verdicts?.filter((entry) => entry.verdict === 'exposed').length ?? 0
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      title={verdicts
        ?.map((entry) => `${entry.wallet}: ${VERDICT[entry.verdict].label}`)
        .join(', ')}
      className={cn(
        'flex w-full items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[0.8125rem] leading-snug transition-colors',
        active
          ? 'bg-accent/10 font-medium text-strong ring-1 ring-inset ring-accent/60'
          : 'text-body hover:bg-[rgb(var(--tint)/0.05)] hover:text-strong'
      )}
    >
      <span className="min-w-0 flex-1">{label}</span>
      {/* Each wallet's answer as its glyph in its colour, from the one
          verdict table: squares of colour alone said nothing to a reader
          who had not learned the key. */}
      {verdicts ? (
        <span className="flex flex-none items-center" aria-hidden>
          {verdicts.slice(0, 5).map((entry, index) => {
            const Glyph = VERDICT[entry.verdict].icon
            return (
              <span key={index} className="flex w-8 justify-center">
                <Glyph className={cn('size-3.5', VERDICT[entry.verdict].ink)} strokeWidth={2.5} />
              </span>
            )
          })}
        </span>
      ) : null}
      {/* The glyphs in words, for a reader who cannot see them. */}
      {verdicts ? (
        <span className="sr-only">
          {lost > 0 ? ` ${lost} unspendable.` : ''}
          {taken > 0 ? ` ${taken} theirs to spend.` : ''}
          {verdicts.map((entry) => ` ${entry.wallet}: ${VERDICT[entry.verdict].label}.`).join('')}
        </span>
      ) : null}
    </button>
  )
}
