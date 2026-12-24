'use client'

import { CheckCircle2, Circle, Printer, ShieldCheck } from 'lucide-react'
import {
  PHASE_PURPOSE,
  PHASE_TITLE,
  setStepDone,
  stepDone,
  today,
  type PendingChange,
  type RunbookStep,
} from '@outlive/core'
import { Button } from '@/components/ui/Button.tsx'
import { PrintHeader } from '@/components/shell/PrintHeader.tsx'
import { MEASURE, ViewHeader } from '@/components/ui/Surface.tsx'
import { useActivePlan, useStore } from '@/lib/store.ts'
import { useRunbook } from '@/lib/analysis.ts'
import { planIsStarted } from '@/lib/describe.ts'
import { NothingYet } from '@/components/shell/NothingYet.tsx'
import { cn } from '@/lib/cn.ts'
import { PhaseRail, phaseAnchor, stepAnchor } from '@/components/documents/PhaseRail.tsx'

/**
 * Consecutive steps that say exactly the same thing, grouped so that the thing
 * is said once. The engine writes each step to stand on its own, which is right
 * for a document you tick over three weeks and wrong for three of them in a
 * row: a paragraph repeated is a paragraph skipped, and the next one that is
 * not a repeat gets skipped with it.
 */
function runsOf(steps: RunbookStep[]): RunbookStep[][] {
  const runs: RunbookStep[][] = []
  for (const step of steps) {
    const last = runs[runs.length - 1]
    if (last && last[0].detail === step.detail) last.push(step)
    else runs.push([step])
  }
  return runs
}

/**
 * The build runbook, with the state of it.
 *
 * Progress is stored in the plan rather than in the browser, because building
 * one of these takes weeks and involves travel, and "half done, and here is
 * which half" is a thing worth being able to save, print and hand over.
 */
export function RunbookView() {
  const plan = useActivePlan()
  const runbook = useRunbook(plan)
  const edit = useStore((state) => state.edit)

  if (!plan || !runbook) return null

  // A gate is done when its check is recorded, wherever it was recorded, and
  // ticking one records the check the analysis reads.
  const done = (step: RunbookStep) => stepDone(plan, step)
  const toggle = (step: RunbookStep) =>
    edit((draft) => setStepDone(draft, step, !stepDone(draft, step), today()))

  const completed = runbook.steps.filter(done).length
  const gatesDone = runbook.gates.filter(done).length

  if (!planIsStarted(plan) || runbook.steps.length === 0) {
    return (
      <div className={MEASURE.read}>
        <ViewHeader
          eyebrow="Put it to work"
          title="Build runbook"
          question="Ordered steps from nothing to the plan you designed."
        />
        <NothingYet what="there are no steps to order." />
      </div>
    )
  }

  return (
    <div className={MEASURE.read}>
      <PrintHeader />

      <ViewHeader
        eyebrow="Put it to work"
        title="Build runbook"
        question="Ordered steps from nothing to the plan you designed. The gates are the ones everybody skips."
        actions={
          <Button
            variant="default"
            onClick={() => window.print()}
            icon={<Printer className="size-3.5" aria-hidden />}
          >
            Print
          </Button>
        }
      />

      {/* Where the build stands, as a sentence. It was a box of its own,
          which gave two numbers the weight of a section. */}
      <p className="mb-6 text-sm text-muted print-block">
        <span className="font-medium text-strong">
          {completed} of {runbook.steps.length} steps done
        </span>
        , {gatesDone} of {runbook.gates.length} verification gates passed.
        <span className="hidden print:inline"> {plan.name}.</span>
      </p>

      {plan.changes.length > 0 ? (
        <PendingChanges
          changes={plan.changes}
          onToggle={(id) =>
            edit((draft) => {
              const target = draft.changes.find((entry) => entry.id === id)
              if (target) target.doneAt = target.doneAt ? null : today()
            })
          }
          onClear={() =>
            edit((draft) => {
              draft.changes = draft.changes.filter((entry) => entry.doneAt === null)
            })
          }
        />
      ) : null}

      {runbook.gates.length > 0 ? (
        <section className="mb-8 rounded-[var(--radius-card)] bg-accent/[0.06] p-5 print-block sm:p-6">
          <div className="mb-1.5 flex items-center gap-2">
            <ShieldCheck className="size-4 text-accent" aria-hidden />
            <h2 className="display text-[1.3rem] leading-tight">The gates</h2>
          </div>
          <p className="mb-4 max-w-[62ch] text-sm leading-relaxed text-muted">
            These produce evidence rather than progress. Nothing after them is safe until they pass,
            and each one converts the largest assumption in the plan into a fact.
          </p>
          {/* On screen, each gate jumps to its step below, where it is
              done; the full list again here was a screen of repetition on a
              phone. On paper nothing jumps, so the list is written out. */}
          <ul className="grid gap-x-6 gap-y-0.5 sm:grid-cols-2 print:hidden">
            {runbook.gates.map((gate) => (
              <li key={gate.id} className="min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    document
                      .getElementById(stepAnchor(gate))
                      ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
                  }}
                  className={cn(
                    '-mx-2 flex w-[calc(100%+1rem)] items-start gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-left text-[0.8125rem] transition-colors hover:bg-surface',
                    done(gate) ? 'text-muted' : 'text-body'
                  )}
                >
                  {done(gate) ? (
                    <CheckCircle2 className="mt-0.5 size-3.5 flex-none text-ok" aria-hidden />
                  ) : (
                    <Circle className="mt-0.5 size-3.5 flex-none text-muted" aria-hidden />
                  )}
                  <span>{gate.title}</span>
                  <span className="sr-only">{done(gate) ? ', done' : ', not done'}</span>
                </button>
              </li>
            ))}
          </ul>
          <ul className="hidden space-y-1.5 print:block">
            {runbook.gates.map((gate) => (
              <li key={gate.id} className="flex items-start gap-2 text-[0.8125rem]">
                {done(gate) ? (
                  <CheckCircle2 className="mt-0.5 size-3.5 flex-none text-ok" aria-hidden />
                ) : (
                  <Circle className="mt-0.5 size-3.5 flex-none text-faint" aria-hidden />
                )}
                <span className={cn(done(gate) ? 'text-faint line-through' : 'text-body')}>
                  {gate.title}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <PhaseRail runbook={runbook} done={done} />

      <div className="mt-8 space-y-10">
        {runbook.phases.map((group, phaseIndex) => (
          <section key={group.phase} id={phaseAnchor(group.phase)} className="scroll-mt-52">
            <header className="mb-4 flex break-inside-avoid break-after-avoid items-end justify-between gap-3">
              <div>
                <p className="eyebrow">Phase {phaseIndex + 1}</p>
                <h2 className="display text-[1.5rem] leading-tight">{PHASE_TITLE[group.phase]}</h2>
                <p className="mt-0.5 text-sm text-muted">{PHASE_PURPOSE[group.phase]}</p>
              </div>
              {/* A phase is often done in one sitting, and ticking eight
                  boxes after it is the kind of chore that stops people
                  recording progress at all. */}
              <Button
                size="sm"
                className="no-print"
                onClick={() => {
                  const all = group.steps.every(done)
                  edit((draft) => {
                    for (const step of group.steps) {
                      if (all) setStepDone(draft, step, false, today())
                      else if (!stepDone(draft, step)) setStepDone(draft, step, true, today())
                    }
                  })
                }}
              >
                {group.steps.every(done) ? 'Clear phase' : 'Mark phase done'}
              </Button>
            </header>
            {/* One list per phase, divided by hairlines. Every step used to be
                a card of its own, twenty-five boxes down one page. */}
            <ol className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface print-unframed">
              {runsOf(group.steps).map((run) => (
                <li key={run[0].id}>
                  {/* One instruction, then the things to do it to. Three keys
                      generated the same way produced three copies of the same
                      paragraph, and ten keys produce ten, which is how a reader
                      learns that the paragraphs are worth skipping. */}
                  {run.length > 1 ? (
                    // Not print-block: that rule zeroes padding on paper, and
                    // flush against the list's clipped edge the first letter
                    // was cut off. On paper it lines up with the step titles.
                    <p className="max-w-[62ch] break-inside-avoid break-after-avoid px-4 pb-1 pl-11 pt-3.5 text-[0.8125rem] leading-relaxed text-muted print:pl-[1.625rem] print:pr-0">
                      {run[0].detail}
                    </p>
                  ) : null}
                  <ol className="divide-y divide-line">
                    {run.map((step) => (
                      <li key={step.id} id={stepAnchor(step)} className="scroll-mt-52">
                        <div
                          className={cn(
                            'flex gap-3 px-4 py-3.5 print-block',
                            // Marked done by colour and a quieter title, not by
                            // fading the whole row: faded, the gate label fell
                            // under 4.5:1.
                            done(step) && 'bg-ok/[0.04]'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => toggle(step)}
                            aria-pressed={done(step)}
                            aria-label={done(step) ? 'Mark not done' : 'Mark done'}
                            className="no-print mt-[0.15rem] flex-none self-start"
                          >
                            {done(step) ? (
                              <CheckCircle2 className="size-4 text-ok" aria-hidden />
                            ) : (
                              <Circle
                                className="size-4 text-faint transition-colors hover:text-accent"
                                aria-hidden
                              />
                            )}
                          </button>
                          <span className="print-only mt-0.5 flex-none self-start">
                            {done(step) ? '☑' : '☐'}
                          </span>
                          <div className="min-w-0">
                            <p
                              className={cn(
                                'flex flex-wrap items-baseline gap-2 text-[0.875rem] font-medium',
                                done(step) ? 'text-muted' : 'text-strong'
                              )}
                            >
                              {step.title}
                              {step.gate ? (
                                <span className="inline-flex items-center gap-1 text-xs font-medium text-accent">
                                  <ShieldCheck className="size-3" aria-hidden />
                                  gate
                                </span>
                              ) : null}
                              {done(step) ? (
                                <span className="text-xs font-normal tabular-nums text-muted">
                                  {plan.progress[step.id] ?? 'recorded as a check'}
                                </span>
                              ) : null}
                            </p>
                            {run.length > 1 ? null : (
                              <p className="mt-1 max-w-[62ch] text-[0.8125rem] leading-relaxed text-muted">
                                {step.detail}
                              </p>
                            )}
                          </div>
                        </div>
                      </li>
                    ))}
                  </ol>
                </li>
              ))}
            </ol>
          </section>
        ))}
      </div>
    </div>
  )
}

/**
 * What the changes made to the plan ask somebody to go and do, and which of
 * it is done. Above the gates, because a fix applied in the app is the plan
 * running ahead of the world, and this is the list that catches it up.
 */
function PendingChanges({
  changes,
  onToggle,
  onClear,
}: {
  changes: PendingChange[]
  onToggle: (id: string) => void
  onClear: () => void
}) {
  const open = changes.filter((entry) => entry.doneAt === null)
  const done = changes.filter((entry) => entry.doneAt !== null)
  return (
    <section className="mb-8 rounded-[var(--radius-card)] bg-medium/[0.09] p-5 print-block sm:p-6">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="display text-[1.2rem] leading-tight">
          Changes to make{' '}
          <span className="font-normal text-muted">
            {open.length} open{done.length > 0 ? `, ${done.length} done` : ''}
          </span>
        </h2>
        {done.length > 0 ? (
          <Button size="sm" variant="ghost" className="no-print" onClick={onClear}>
            Clear the done ones
          </Button>
        ) : null}
      </div>
      <p className="mb-3 text-sm leading-relaxed text-muted">
        The plan already says these are done. Until they are done in the world, the analysis is
        describing a setup you do not have yet.
      </p>
      <ul className="space-y-1.5">
        {[...open, ...done].map((entry) => (
          <li key={entry.id}>
            <button
              type="button"
              aria-pressed={entry.doneAt !== null}
              onClick={() => onToggle(entry.id)}
              className="flex w-full items-start gap-2 text-left text-[0.875rem]"
            >
              {entry.doneAt ? (
                <CheckCircle2 className="mt-0.5 size-4 flex-none text-ok" aria-hidden />
              ) : (
                <Circle className="mt-0.5 size-4 flex-none text-muted" aria-hidden />
              )}
              <span className={cn(entry.doneAt ? 'text-muted line-through' : 'text-body')}>
                {entry.text}
                <span className="ml-1.5 text-xs text-muted no-underline">
                  {entry.doneAt ? `done ${entry.doneAt}` : `added ${entry.addedAt}`}
                </span>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}
