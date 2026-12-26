'use client'

import { useMemo, useState } from 'react'
import { ArrowRight, FileUp, Lock, PenLine, ShieldCheck } from 'lucide-react'
import {
  analyze,
  baseWorld,
  buildGraph,
  buildRunbook,
  checksDue,
  createContext,
  enumerateScenarios,
  evaluateWallet,
  EXAMPLES,
  exampleById,
  lettersFor,
  recoveryRoutes,
  runScenario,
  verdictFor,
} from '@outlive/core'
import { Wordmark } from '@/components/brand/Logo.tsx'
import { VERDICT } from '@/lib/verdict.ts'
import { cn } from '@/lib/cn.ts'
import { Button } from '@/components/ui/Button.tsx'
import { PlanDiagram } from '@/components/graph/PlanDiagram.tsx'
import { PlanWorld } from '@/components/world/PlanWorld.tsx'
import { useStore } from '@/lib/store.ts'
import { href, navigateTo } from '@/lib/router.ts'
import { OpenFileButton } from '@/components/file/OpenFileButton.tsx'
import { OperatorNote } from '@/components/shell/OperatorNote.tsx'
import { ProvenFix } from '@/components/landing/ProvenFix.tsx'
import type { ProvenFixData } from '@/lib/proven-fix.ts'
import { operator } from '@/lib/operator.ts'

/**
 * The landing page, and the prerendered document.
 *
 * Somebody deciding whether to describe their custody setup to a website needs
 * three things before anything else: what this does, what it refuses to hold,
 * and a way in. Those come first, beside the picture of a plan that can be
 * asked a question. Below them is only what the program produces, generated
 * here from a worked example by the same functions a plan of your own goes
 * through, so nothing on this page is a claim the program does not make.
 */
export function Welcome({ proof = null }: { proof?: ProvenFixData | null } = {}) {
  const startPlan = useStore((state) => state.startPlan)
  const plans = useStore((state) => state.plans)
  const activeId = useStore((state) => state.activeId)
  // Counted once per plan list, not per render of each card.
  const dueCounts = useMemo(
    () => new Map(plans.map((entry) => [entry.id, checksDue(createContext(entry)).length])),
    [plans]
  )
  const due = (entry: { id: string }) => dueCounts.get(entry.id) ?? 0
  const waiting = (entry: { changes: { doneAt: string | null }[] }) =>
    entry.changes.filter((change) => change.doneAt === null).length
  const setActive = useStore((state) => state.setActive)
  const openExample = useStore((state) => state.openExample)

  // One worked example, drawn. A page about a tool whose main output is a
  // picture should show the picture, and this is the only place on the site
  // where there is no plan of the reader's own to draw instead.
  //
  // And a few things to take away from it. The caption used to say "take any
  // of them away and the picture answers" beside a picture that could not be
  // touched; now it can, which demonstrates what this is faster than any
  // sentence about it. Each is a world the engine enumerates, not one made up
  // for the landing page.
  const example = useMemo(() => exampleById('two-of-three'), [])
  const worlds = useMemo(() => {
    if (!example) return []
    const ctx = createContext(example)
    const all = enumerateScenarios(ctx)
    // Every place, one device and one break-in: the three kinds of news the
    // drawing can give, which are a place gone, a thing gone, and a room
    // somebody else is standing in.
    const picked = [
      ...all.filter((scenario) => scenario.kind === 'location-lost'),
      ...all.filter((scenario) => scenario.kind === 'device-lost').slice(0, 1),
      ...all.filter((scenario) => scenario.kind === 'location-compromised').slice(0, 1),
    ]
    return picked.map((scenario) => runScenario(ctx, scenario))
  }, [example])
  const tried = useMemo(
    () => (example ? enumerateScenarios(createContext(example)).length : 0),
    [example]
  )
  // What the program hands back, written from the same example: the first
  // steps of its runbook, its first recovery route and the start of its
  // letter. Real output in small type says more than a description of it.
  const documents = useMemo(() => {
    if (!example) return null
    const ctx = createContext(example)
    const runbook = buildRunbook(example)
    const route = recoveryRoutes(ctx).find((entry) => entry.possible) ?? null
    const letter = lettersFor(ctx)[0] ?? null
    return { runbook, route, letter }
  }, [example])
  // How each worked example fares, from the engine. A count, never a score.
  const verdicts = useMemo(
    () =>
      new Map(
        EXAMPLES.map((entry) => {
          const plan = entry.build()
          const report = analyze(plan)
          return [
            entry.id,
            {
              keys: plan.keys.length,
              places: plan.locations.length,
              critical: report.counts.critical,
              high: report.counts.high,
            },
          ] as const
        })
      ),
    []
  )
  // Each wallet with nothing wrong, in the shape a situation's outcomes come in.
  const today = useMemo(() => {
    if (!example) return []
    const world = baseWorld(example)
    return example.wallets.map((wallet) => ({
      walletId: wallet.id,
      verdict: verdictFor('availability', evaluateWallet(example, wallet, world)),
    }))
  }, [example])
  const [worldId, setWorldId] = useState<string | null>(null)
  const current = worlds.find((result) => result.scenario.id === worldId) ?? null
  const preview = useMemo(
    () =>
      example
        ? buildGraph(example, current?.scenario.world ?? baseWorld(example), {
            includePeople: true,
          })
        : null,
    [example, current]
  )

  return (
    <main id="main" className="overflow-x-clip">
      <section className="mx-auto w-full max-w-[80rem] px-5 pb-16 pt-12 sm:px-8 lg:pb-20 lg:pt-16">
        <h1 className="display max-w-[62rem] text-[2.5rem] leading-[1.03] sm:text-[3.5rem] lg:text-[4.25rem]">
          Design a Bitcoin custody plan, then find out where it breaks.
        </h1>

        <div className="mt-8 grid gap-x-16 gap-y-8 lg:grid-cols-[minmax(0,1fr)_minmax(0,30rem)]">
          <div className="min-w-0">
            <p className="max-w-xl text-[1.125rem] leading-relaxed text-muted">
              Pick the shape of your setup. See what a fire, a burglary or your death does to it,
              and fix what breaks in a click.
            </p>

            <div className="mt-7 flex flex-wrap items-center gap-3">
              <Button
                variant="primary"
                className="min-h-11 px-5 text-[0.9375rem]"
                onClick={() => {
                  navigateTo('build')
                }}
                icon={<ArrowRight className="size-4" aria-hidden />}
              >
                Build a plan
              </Button>
              {/* The second way in, and it has to look like one: as a ghost
                  button it read as a line of text beside two buttons. */}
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
          </div>

          {/* The two promises, before anything is typed. They are the reason
              to trust the page, and a reason nobody reads protects nobody. */}
          <ul className="space-y-4 text-sm leading-relaxed text-muted lg:pt-1">
            <li className="flex gap-3">
              <ShieldCheck className="mt-0.5 size-[1.125rem] flex-none text-accent" aria-hidden />
              <span>
                <span className="font-semibold text-strong">It refuses key material.</span> Every
                field refuses a pasted seed, key or address.
              </span>
            </li>
            <li className="flex gap-3">
              <Lock className="mt-0.5 size-[1.125rem] flex-none text-accent" aria-hidden />
              <span>
                <span className="font-semibold text-strong">It sends your plan nowhere</span> unless
                you ask Claude with your own key or keep it in your account, sealed so only you can
                open it{operator ? '.' : ', and counts visits without cookies.'}{' '}
                <a href={href('file')} className="link">
                  What leaves this browser
                </a>
              </span>
            </li>
          </ul>
        </div>

        {plans.length > 0 ? (
          <section className="mt-10 max-w-3xl">
            <h2 className="text-sm font-semibold text-strong">Your plans</h2>
            <ul className="mt-2 divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface">
              {plans.map((entry) => (
                <li
                  key={entry.id}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3"
                >
                  <span className="min-w-[12rem] flex-1">
                    <span className="block truncate text-[0.9375rem] font-medium text-strong">
                      {entry.name}
                    </span>
                    <span className="text-xs text-faint">
                      {entry.kind === 'draft' ? 'Draft' : 'Current'} · changed {entry.updatedAt} ·{' '}
                      {entry.keys.length} {entry.keys.length === 1 ? 'key' : 'keys'},{' '}
                      {entry.locations.length} {entry.locations.length === 1 ? 'place' : 'places'}
                      {/* What somebody back after months came to do, on
                            the card they arrive at. */}
                      {due(entry) > 0 ? (
                        <span className="text-muted">
                          {' '}
                          · {due(entry)} {due(entry) === 1 ? 'check' : 'checks'} due
                        </span>
                      ) : null}
                      {waiting(entry) > 0 ? (
                        <span className="text-muted">
                          {' '}
                          · {waiting(entry)} {waiting(entry) === 1 ? 'change' : 'changes'} to make
                        </span>
                      ) : null}
                    </span>
                  </span>
                  {due(entry) + waiting(entry) > 0 ? (
                    <Button
                      size="sm"
                      onClick={() => {
                        setActive(entry.id)
                        navigateTo('checkin')
                      }}
                    >
                      Check in
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant={entry.id === activeId ? 'primary' : 'default'}
                    icon={<ArrowRight className="size-3.5" aria-hidden />}
                    onClick={() => {
                      setActive(entry.id)
                      navigateTo('overview')
                    }}
                  >
                    Continue
                  </Button>
                </li>
              ))}
            </ul>
          </section>
        ) : null}

        {preview && example ? (
          <figure className="mt-14 min-w-0">
            {/* An instrument rather than a picture with buttons under it: the
                situations down the side, each with what it does to every
                wallet, and the answer over the drawing it changes. */}
            <div className="panel overflow-clip lg:grid lg:grid-cols-[17rem_minmax(0,1fr)]">
              <div className="border-b border-line p-3 lg:border-b-0 lg:border-r">
                <p className="px-2 pb-2 pt-1 text-[0.8125rem] font-medium text-strong">
                  What if
                  <span className="font-normal text-muted"> · take something away</span>
                </p>
                <div
                  role="group"
                  aria-label="What if"
                  className="flex flex-wrap gap-1.5 lg:flex-col lg:gap-0.5"
                >
                  {[null, ...worlds].map((result) => {
                    const id = result?.scenario.id ?? null
                    const active = worldId === id
                    return (
                      <button
                        key={id ?? 'nothing'}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setWorldId(id)}
                        className={cn(
                          'flex items-center gap-2.5 rounded-[var(--radius-control)] border px-2.5 py-1.5 text-left text-[0.875rem] transition-colors lg:w-full lg:border-transparent lg:py-2',
                          active
                            ? 'border-accent/40 bg-accent/[0.08] text-strong'
                            : 'border-line text-body hover:bg-[rgb(var(--tint)/0.04)] hover:text-strong'
                        )}
                      >
                        <span
                          aria-hidden
                          className={cn(
                            'flex size-3.5 flex-none items-center justify-center rounded-full border',
                            active ? 'border-accent' : 'border-line-strong'
                          )}
                        >
                          {active ? <span className="size-1.5 rounded-full bg-accent" /> : null}
                        </span>
                        <span className="min-w-0 flex-1">
                          {result ? result.scenario.world.label : 'Nothing wrong'}
                        </span>
                        {/* What it does to each wallet, as the verdict's glyph. */}
                        <span aria-hidden className="hidden flex-none gap-0.5 lg:flex">
                          {(result?.wallets ?? today).map((outcome) => {
                            const Icon = VERDICT[outcome.verdict].icon
                            return (
                              <Icon
                                key={outcome.walletId}
                                className={cn('size-3.5', VERDICT[outcome.verdict].ink)}
                                strokeWidth={2.5}
                              />
                            )
                          })}
                        </span>
                      </button>
                    )
                  })}
                </div>
                <p className="hidden px-2 pb-1 pt-4 text-xs leading-relaxed text-faint lg:block">
                  {worlds.length} of the {tried} situations it tries on this plan. On yours it tries
                  every one, and you can take away anything in it.
                </p>
              </div>

              <div className="min-w-0">
                <ul
                  aria-label="Each wallet"
                  aria-live="polite"
                  className="flex flex-wrap items-center gap-x-6 gap-y-1.5 border-b border-line px-5 py-3"
                >
                  {(current?.wallets ?? today).map((outcome) => {
                    const wallet = example.wallets.find((entry) => entry.id === outcome.walletId)
                    const style = VERDICT[outcome.verdict]
                    const Icon = style.icon
                    return (
                      <li
                        key={outcome.walletId}
                        className="flex items-center gap-1.5 text-[0.9375rem]"
                      >
                        <Icon className={cn('size-4', style.ink)} strokeWidth={2.5} aria-hidden />
                        <span className="font-medium text-strong">
                          {wallet?.label ?? 'A wallet'}
                        </span>
                        <span className={cn('font-medium', style.ink)}>{style.label}</span>
                      </li>
                    )
                  })}
                </ul>
                <PlanWorld
                  plan={example}
                  graph={preview}
                  verdicts={
                    current
                      ? new Map(
                          current.wallets.map((outcome) => [outcome.walletId, outcome.verdict])
                        )
                      : undefined
                  }
                  height="min(64vh, 38rem, 80vw)"
                  label={`A worked example, two of three keys across three sites${current ? `: ${current.scenario.label}` : ', with nothing wrong'}.`}
                  fallback={<PlanDiagram graph={preview} />}
                />
              </div>
            </div>
            <figcaption
              className="mt-3 text-[0.8125rem] leading-relaxed text-muted"
              aria-live="polite"
            >
              {current ? (
                <>
                  <span className="text-strong">{current.scenario.label}.</span>{' '}
                  {current.scenario.question}
                </>
              ) : (
                'Two of three keys, each a device and a steel plate, each in a place. Pick something to take away.'
              )}
            </figcaption>
          </figure>
        ) : null}
      </section>

      {proof ? <ProvenFix proof={proof} /> : null}

      {documents ? (
        <section className="bg-[var(--c-band)] text-[var(--c-band-muted)]">
          <div className="mx-auto w-full max-w-[80rem] px-5 py-16 sm:px-8 lg:py-24">
            <div className="max-w-2xl">
              <h2 className="display text-[2rem] leading-[1.1] !text-[var(--c-band-ink)] sm:text-[2.5rem]">
                Then it writes what you keep beside the backups.
              </h2>
              <p className="mt-4 text-[1.0625rem] leading-relaxed">
                A runbook to build it, a route out of every way it can fail, and a letter for the
                person who comes after you. These are the first lines of each, written from the
                example above.
              </p>
            </div>
            <div className="mt-12 grid gap-5 md:grid-cols-3">
              <Sheet
                head={example?.name}
                title="Build runbook"
                note={`${documents.runbook.steps.length} steps, ${documents.runbook.gates.length} of them checks that prove it works.`}
              >
                <ol className="space-y-2.5">
                  {documents.runbook.steps.slice(0, 6).map((step) => (
                    <li key={step.id} className="flex gap-2.5">
                      <span
                        aria-hidden
                        className="mt-[0.2rem] size-3.5 flex-none rounded-[2px] border border-line-strong"
                      />
                      <span className="text-strong">
                        {step.title}
                        {step.gate ? (
                          <span className="ml-1.5 inline-flex items-center gap-1 text-xs font-medium text-accent">
                            <ShieldCheck className="size-3" aria-hidden />
                            check
                          </span>
                        ) : null}
                      </span>
                    </li>
                  ))}
                </ol>
              </Sheet>
              {documents.route ? (
                <Sheet head={example?.name} title="Recovery routes" note={documents.route.title}>
                  <p className="text-strong">{documents.route.firstMove}</p>
                  <ol className="mt-3 space-y-2">
                    {documents.route.steps.slice(0, 3).map((step, index) => (
                      <li key={step.order} className="flex gap-2.5">
                        <span className="w-4 flex-none tabular-nums text-faint">{index + 1}.</span>
                        <span>{step.title}</span>
                      </li>
                    ))}
                  </ol>
                </Sheet>
              ) : null}
              {documents.letter ? (
                <Sheet
                  head={example?.name}
                  title="Successor letter"
                  note={`To ${documents.letter.to}. It names no secret and no place.`}
                >
                  {/* Set as the letter itself is, in the serif. */}
                  <div className="font-display text-[0.9375rem] leading-[1.6] [font-optical-sizing:auto]">
                    {documents.letter.sections.slice(0, 2).map((section) => (
                      <div key={section.heading} className="mb-3">
                        <p className="font-semibold text-strong">{section.heading}</p>
                        <p className="mt-1">{section.paragraphs[0]}</p>
                      </div>
                    ))}
                  </div>
                </Sheet>
              ) : null}
            </div>
          </div>
        </section>
      ) : null}

      <section className="mx-auto w-full max-w-[80rem] px-5 py-16 sm:px-8 lg:py-24">
        <h2 className="display max-w-2xl text-[2rem] leading-[1.1] sm:text-[2.5rem]">
          Or start from a worked example.
        </h2>
        <ul className="mt-10 grid gap-4 md:grid-cols-3">
          {EXAMPLES.map((entry) => {
            const fared = verdicts.get(entry.id)
            return (
              <li key={entry.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    openExample(entry.id)
                    navigateTo('findings')
                  }}
                  className="group flex h-full w-full flex-col rounded-[var(--radius-card)] border border-line bg-surface p-6 text-left transition-colors hover:border-line-strong"
                >
                  <span className="display block text-[1.375rem] leading-snug">{entry.name}</span>
                  <span className="mt-2 block flex-1 text-sm leading-relaxed text-muted">
                    {entry.summary}
                  </span>
                  {fared ? (
                    <span className="mt-5 flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-line pt-4 text-[0.8125rem] text-muted">
                      <span>
                        {fared.keys} {fared.keys === 1 ? 'key' : 'keys'}, {fared.places}{' '}
                        {fared.places === 1 ? 'place' : 'places'}
                      </span>
                      <span
                        data-sev={fared.critical > 0 ? 'critical' : fared.high > 0 ? 'high' : 'ok'}
                        className="inline-flex items-center gap-1.5"
                      >
                        <span className="sev-dot" aria-hidden />
                        {fared.critical > 0
                          ? `${fared.critical} critical`
                          : fared.high > 0
                            ? `${fared.high} high`
                            : 'no critical or high'}
                      </span>
                      <ArrowRight
                        className="ml-auto size-4 text-faint transition-colors group-hover:text-accent"
                        aria-hidden
                      />
                    </span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ul>
      </section>

      <footer className="border-t border-line">
        <div className="mx-auto flex w-full max-w-[80rem] flex-wrap items-start justify-between gap-x-10 gap-y-6 px-5 py-10 text-[0.8125rem] leading-relaxed text-muted sm:px-8">
          <div className="max-w-md">
            <Wordmark />
            <p className="mt-3">
              Structure, not advice. No findings means nothing this program has a rule for, not that
              a plan is safe.
            </p>
            <OperatorNote className="mt-3" />
          </div>
          <nav aria-label="About this site" className="flex flex-wrap gap-x-6 gap-y-2">
            <a href={href('terms')} className="link">
              Terms and disclaimer
            </a>
            <a href={href('reasoning')} className="link">
              Every rule it applies
            </a>
            <a href="https://github.com/Xaxis/outlive.diy" className="link" rel="noreferrer">
              Source
            </a>
          </nav>
        </div>
      </footer>
    </main>
  )
}

/**
 * One of the documents, as the top of the page it prints on: the running
 * head every printed page carries, what it is called, then its first lines.
 * Paper has square corners and no border; the fade says the page goes on
 * instead of a "read more".
 */
function Sheet({
  head,
  title,
  note,
  children,
}: {
  head?: string
  title: string
  note: string
  children: React.ReactNode
}) {
  return (
    <article className="relative flex max-h-[22rem] flex-col overflow-hidden rounded-[3px] bg-surface px-7 pb-6 pt-5 shadow-[var(--elev-2)] md:h-[25rem] md:max-h-none">
      {head ? (
        <p className="flex justify-between gap-3 border-b border-line pb-2 text-[0.6875rem] text-muted">
          <span className="truncate">{head}</span>
          <span className="flex-none">outlive.diy</span>
        </p>
      ) : null}
      <h3 className="display mt-5 text-[1.5rem] leading-snug">{title}</h3>
      <p className="mt-1 text-[0.8125rem] text-muted">{note}</p>
      <div className="mt-5 text-[0.8125rem] leading-relaxed text-body">{children}</div>
      <div
        aria-hidden
        className="pointer-events-none absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[var(--c-surface)] to-transparent"
      />
    </article>
  )
}
