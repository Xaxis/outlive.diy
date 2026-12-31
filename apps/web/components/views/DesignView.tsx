'use client'

import { useDeferredValue } from 'react'
import type { PresetStep } from '@outlive/core'
import { ArrowLeft, ArrowRight, Check, Circle } from 'lucide-react'
import { MEASURE, ViewHeader } from '@/components/ui/Surface.tsx'
import { ProfileEditor } from '@/components/plan/ProfileEditor.tsx'
import { EntityWorkbench } from '@/components/plan/EntityWorkbench.tsx'
import { StepEffect } from '@/components/plan/StepEffect.tsx'
import { StepVisual } from '@/components/plan/StepVisual.tsx'
import { CheckCalendar } from '@/components/plan/CheckCalendar.tsx'
import { DeviceShelf } from '@/components/plan/DeviceShelf.tsx'
import { StepPresets } from '@/components/plan/StepPresets.tsx'
import { entitiesOf, useActivePlan, useStore } from '@/lib/store.ts'
import { useReport } from '@/lib/analysis.ts'
import { useRoute } from '@/lib/router.ts'
import { SECTIONS } from '@/lib/sections.ts'
import { cn } from '@/lib/cn.ts'

/**
 * Where a plan is described, in the order that makes the answers mean
 * something.
 *
 * This was two screens. One was a tabbed editor and the other was a guided
 * route through the same seven editors in the same order, each with a reason
 * written before the fields and the consequence written after them. Two doors
 * onto one room, two sets of section blurbs that had already drifted apart, and
 * a reader whose first decision was which of them to use.
 *
 * The guidance is the part worth keeping, so it is not a mode any more. Every
 * section says why it exists before you fill it in and what your answers just
 * did to the analysis afterwards, and the steps across the top are both a
 * position in an order and a way out of it. A route that only collects answers
 * teaches nothing, and the person walking it has no way to tell a good answer
 * from a careless one until the very end.
 */
/** Which presets belong to which step. */
const STEP_OF: Record<string, PresetStep> = {
  profile: 'profile',
  locations: 'locations',
  people: 'people',
  devices: 'devices',
  keys: 'keys',
  wallets: 'wallets',
  checks: 'checks',
}

export function DesignView() {
  const plan = useActivePlan()
  const report = useReport(plan)
  // The pictures follow the typing rather than holding it up. A field commits
  // on every keystroke, and redrawing the whole plan before the next letter
  // can land is a field that lags on a slow phone.
  const settled = useDeferredValue(plan)
  const settledReport = useReport(settled)
  const select = useStore((state) => state.select)
  const [route, navigate] = useRoute()

  const index = Math.max(
    0,
    SECTIONS.findIndex((entry) => entry.id === route.section)
  )
  const section = SECTIONS[index]

  if (!plan || !report) return null

  const go = (next: number) => {
    // Leaving a step with one thing open would land on the next one with an
    // inspector already showing something that is not on it.
    select(null)
    navigate({
      view: 'design',
      section: SECTIONS[Math.min(SECTIONS.length - 1, Math.max(0, next))].id,
    })
  }

  return (
    <div className={MEASURE.wide}>
      <ViewHeader
        eyebrow={`Step ${index + 1} of ${SECTIONS.length}`}
        title={section.label}
        question={section.purpose}
      />

      {/* One line that scrolls on a phone, rather than three rows with a
          connector dangling from the end of each. Adding lives under the list
          it adds to, once, rather than here as well. */}
      {/* A row of tabs on a rule, the current one underlined. They were seven
          pills joined by little dashes, which read as a progress widget
          rather than as the seven parts of one form. */}
      <nav
        aria-label="Steps"
        className="-mx-4 mb-6 overflow-x-auto border-b border-line px-4 no-print sm:mx-0 sm:px-0"
      >
        <ol className="flex w-max items-end gap-1 sm:w-auto sm:flex-wrap">
          {SECTIONS.map((entry, position) => {
            const done = entry.done(plan)
            const current = position === index
            const count = entry.kind ? entitiesOf(plan, entry.kind).length : 0
            return (
              <li key={entry.id} className="flex items-center">
                <button
                  type="button"
                  onClick={() => go(position)}
                  ref={
                    current
                      ? (node) => node?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
                      : undefined
                  }
                  aria-current={current ? 'step' : undefined}
                  title={entry.optional ? 'Optional' : undefined}
                  className={cn(
                    '-mb-px flex items-center gap-1.5 border-b-2 px-2.5 pb-2.5 pt-1.5 text-[0.8125rem] transition-colors',
                    current
                      ? 'border-accent font-medium text-strong'
                      : done
                        ? 'border-transparent text-muted hover:text-strong'
                        : 'border-transparent text-faint hover:text-muted'
                  )}
                >
                  {/* Answered or not, rather than a position. The order is the
                      row itself and the heading above it already says which of
                      the seven this is; a number here as well sat beside the
                      count and made "2 Places 3" of it. */}
                  {done ? (
                    <Check className="size-3 flex-none text-ok" aria-hidden />
                  ) : (
                    <Circle className="size-3 flex-none text-faint" aria-hidden />
                  )}
                  {entry.label}
                  {count > 0 ? (
                    // The faint step of the ramp does not clear 4.5:1 against
                    // the tint a current step sits on.
                    <span className="text-xs tabular-nums text-faint">{count}</span>
                  ) : null}
                </button>
              </li>
            )
          })}
        </ol>
      </nav>

      <StepPresets plan={plan} step={STEP_OF[section.id]} />

      {section.kind === null ? (
        <ProfileEditor plan={plan} />
      ) : (
        <>
          {/* Where things are, as a grid you click, beside the picture it
              changes. Side by side where there is room, so a click and its
              consequence are in view together. */}
          {section.kind === 'verification' ? (
            // Checks are about when, not where: the year ahead, not the plan
            // drawn.
            <div className="mb-4">
              <CheckCalendar plan={settled ?? plan} />
            </div>
          ) : section.kind === 'device' ? (
            // Devices are about who made them more than where they are, so
            // this step gets the maker count instead of the grid.
            <DeviceShelf plan={settled ?? plan} report={settledReport ?? report} />
          ) : (
            <StepVisual plan={settled ?? plan} preferDrawing={section.kind === 'wallet'} />
          )}
          <EntityWorkbench
            plan={plan}
            report={report}
            kind={section.kind}
            singular={section.singular}
            plural={section.label}
          />
          <StepEffect plan={settled ?? plan} report={settledReport ?? report} kind={section.kind} />
        </>
      )}

      {/* Where you came from and where you go next, as two cards: the next
          one says what it will ask, so moving on is a choice about the plan
          and not only a button. */}
      <nav
        aria-label="Previous and next step"
        className="mt-8 grid gap-3 border-t border-line pt-5 no-print sm:grid-cols-2"
      >
        {index > 0 ? (
          <button
            type="button"
            onClick={() => go(index - 1)}
            aria-label={`Back: ${SECTIONS[index - 1].label}`}
            className="group flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-surface px-4 py-3 text-left transition-colors hover:border-line-strong"
          >
            <ArrowLeft
              className="size-4 flex-none text-muted group-hover:text-strong"
              aria-hidden
            />
            <span className="min-w-0">
              <span className="block text-[0.75rem] text-muted">Step {index}</span>
              <span className="block text-[0.9375rem] font-medium text-strong">
                {SECTIONS[index - 1].label}
              </span>
            </span>
          </button>
        ) : (
          <span aria-hidden className="max-sm:hidden" />
        )}
        <StepCard
          {...(index < SECTIONS.length - 1
            ? {
                label: `Next: ${SECTIONS[index + 1].label}`,
                kicker: `Next, step ${index + 2}${SECTIONS[index + 1].optional ? ' · optional' : ''}`,
                title: SECTIONS[index + 1].label,
                // The first sentence of what that step is for, so where the
                // button goes is said before it is pressed.
                about: SECTIONS[index + 1].purpose.split(/(?<=\.)\s/)[0]!,
                onClick: () => go(index + 1),
              }
            : {
                label: 'Read the findings',
                kicker: 'Then',
                title: 'Read the findings',
                about:
                  'Everything the engine found in this plan, in the order your purpose puts them.',
                onClick: () => navigate({ view: 'findings', section: null }),
              })}
        />
        <p className="text-center text-xs text-faint sm:col-span-2">
          Saved as you type. Take the steps in any order.
        </p>
      </nav>
    </div>
  )
}

function StepCard({
  label,
  kicker,
  title,
  about,
  onClick,
}: {
  label: string
  kicker: string
  title: string
  about: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="group flex items-center gap-3 rounded-[var(--radius-card)] border border-accent/60 bg-accent/[0.06] px-4 py-3 text-left transition-colors hover:border-accent hover:bg-accent/10"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-[0.75rem] text-muted">{kicker}</span>
        <span className="block text-[0.9375rem] font-semibold text-strong">{title}</span>
        <span className="mt-0.5 block text-[0.8125rem] leading-snug text-muted">{about}</span>
      </span>
      <ArrowRight className="size-4 flex-none text-accent" aria-hidden />
    </button>
  )
}
