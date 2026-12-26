'use client'

import { useMemo, useRef, useState, type KeyboardEvent } from 'react'
import {
  CATEGORY_LABEL,
  CATEGORY_QUESTION,
  indexPlan,
  type Finding,
  type FindingCategory,
  type Plan,
  type Ref,
  type Severity,
} from '@outlive/core'
import { Printer } from 'lucide-react'
import { MEASURE, ViewHeader } from '@/components/ui/Surface.tsx'
import { Button } from '@/components/ui/Button.tsx'
import { PrintHeader } from '@/components/shell/PrintHeader.tsx'
import { SEVERITY_LABEL, SeverityBar } from '@/components/ui/Severity.tsx'
import { FindingBody, FindingCard, FindingSummary } from '@/components/findings/FindingCard.tsx'
import { FindingsField } from '@/components/findings/FindingsField.tsx'
import { ImproveButton } from '@/components/findings/ImproveButton.tsx'
import { useActivePlan, useStore } from '@/lib/store.ts'
import { useReport } from '@/lib/analysis.ts'
import { useRoute } from '@/lib/router.ts'
import { SECTION_FOR } from '@/lib/sections.ts'
import { planIsStarted } from '@/lib/describe.ts'
import { NothingYet } from '@/components/shell/NothingYet.tsx'
import { useWide } from '@/lib/narrow.ts'
import { cn } from '@/lib/cn.ts'

export function FindingsView() {
  const plan = useActivePlan()
  const report = useReport(plan)
  const select = useStore((state) => state.select)
  const [route, navigate] = useRoute()
  const [severity, setSeverity] = useState<Severity | null>(null)
  const [category, setCategory] = useState<FindingCategory | null>(null)
  const wide = useWide()

  const index = useMemo(() => (plan ? indexPlan(plan) : null), [plan])
  if (!plan || !report || !index) return null

  const labelOf = (ref: Ref): string | null => {
    switch (ref.type) {
      case 'location':
        return index.locations.get(ref.id)?.label ?? null
      case 'person':
        return index.people.get(ref.id)?.label ?? null
      case 'device':
        return index.devices.get(ref.id)?.label ?? null
      case 'key':
        return index.keys.get(ref.id)?.label ?? null
      case 'wallet':
        return index.wallets.get(ref.id)?.label ?? null
      case 'backup': {
        const found = index.backups.get(ref.id)
        return found ? `${found.key.label} / ${found.backup.label}` : null
      }
      case 'plan':
        return 'The plan overall'
      default:
        return null
    }
  }

  const openSubject = (ref: Ref) => {
    select(ref)
    navigate({ view: 'design', section: SECTION_FOR[ref.type] })
  }

  const visible = report.findings.filter(
    (finding) =>
      (severity === null || finding.severity === severity) &&
      (category === null || finding.category === category)
  )

  return (
    <div className={wide ? MEASURE.wide : MEASURE.read}>
      <PrintHeader />

      <ViewHeader
        eyebrow="What could go wrong"
        title="Findings"
        question="Ranked worst first, each with one thing to do about it. There is no score, because a custody plan that gets a B is not a thing."
        actions={
          <>
            <Button
              variant="default"
              onClick={() => window.print()}
              icon={<Printer className="size-3.5" aria-hidden />}
            >
              Print
            </Button>
            {report.findings.length > 0 ? <ImproveButton plan={plan} /> : null}
          </>
        }
      />

      {report.brokenReferences.length > 0 ? (
        <div className="mb-5 rounded-[var(--radius-card)] border border-critical/40 bg-critical/[0.07] p-4 text-sm">
          <p className="font-semibold text-strong">
            This plan file has references that point at nothing
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-5 text-muted">
            {report.brokenReferences.slice(0, 6).map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {!planIsStarted(plan) ? (
        <NothingYet what="the silence below means nothing." />
      ) : (
        <>
          {/* Two rows of counts that were also the controls, and looked
              exactly like the counts on the overview that are not. The label
              says which of the two this is; on paper it goes and the severity
              row is left as the summary it reads as there. */}
          <div className="mb-5 max-w-[52rem]">
            <p className="eyebrow mb-1.5 no-print">Narrow the list</p>
            <div role="group" aria-label="By severity">
              <SeverityBar counts={report.counts} onSelect={setSeverity} selected={severity} />
            </div>
            {/* The same counts, as piles: by severity and by the kind of
                question at once, so where the plan is weakest is a shape
                rather than two rows of numbers to cross-reference. */}
            {report.findings.length > 0 ? (
              <div className="mt-3 no-print">
                <FindingsField
                  findings={report.findings}
                  severity={severity}
                  category={category}
                  onNarrow={(nextSeverity, nextCategory) => {
                    setSeverity(nextSeverity)
                    setCategory(nextCategory)
                  }}
                />
              </div>
            ) : null}
          </div>

          {/* A filtered list that does not say it is filtered is a list that
              has quietly stopped being the whole list. */}
          {severity || category ? (
            <div className="mb-4 border-l-2 border-accent/50 pl-3 no-print">
              {category ? (
                <p className="text-sm italic text-muted">{CATEGORY_QUESTION[category]}</p>
              ) : null}
              <p className="mt-0.5 text-xs text-muted">
                Showing {visible.length} of {report.findings.length}.{' '}
                <button
                  type="button"
                  onClick={() => {
                    setSeverity(null)
                    setCategory(null)
                  }}
                  className="link"
                >
                  Show all of them
                </button>
              </p>
            </div>
          ) : null}

          {visible.length === 0 ? (
            <div className="card max-w-2xl border-dashed p-6">
              <h2 className="display text-[1.2rem] leading-tight">
                {report.findings.length === 0 ? 'Nothing found' : 'Nothing in that filter'}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-muted">
                {report.findings.length === 0
                  ? 'This program could not find a problem with the plan as described. That is a smaller claim than it sounds like: it has not seen your keys, cannot verify anything you told it, and only knows the failures it has rules for. Read the checks next, because a plan nobody has tested is a plan nobody has tested.'
                  : 'Clear the filters to see the rest.'}
              </p>
            </div>
          ) : (
            <>
              {wide ? (
                <FindingsBeside
                  findings={visible}
                  plan={plan}
                  labelOf={labelOf}
                  onOpenSubject={openSubject}
                  linked={route.section}
                />
              ) : null}
              {/* On paper every finding is open, one after another, whatever
                  the width of the screen it was printed from. */}
              <div
                className={cn(
                  'divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface print-unframed',
                  wide && 'hidden print:block'
                )}
              >
                {visible.map((finding) => (
                  <FindingCard
                    key={finding.id}
                    finding={finding}
                    labelOf={labelOf}
                    onOpenSubject={openSubject}
                    defaultOpen={!wide && finding.id === route.section}
                    plan={plan}
                  />
                ))}
              </div>
            </>
          )}
        </>
      )}
    </div>
  )
}

/**
 * The list and the open finding side by side, on a screen wide enough for
 * both. Opening each finding in place made a column of twenty-four that grew
 * and shrank under the pointer, with the reader's place lost every time and
 * the right third of the page empty.
 */
function FindingsBeside({
  findings,
  plan,
  labelOf,
  onOpenSubject,
  linked,
}: {
  findings: Finding[]
  plan: Plan
  labelOf: (ref: Ref) => string | null
  onOpenSubject: (ref: Ref) => void
  /** A finding named in the address, by a link from another view. */
  linked: string | null
}) {
  const [picked, setPicked] = useState<string | null>(linked)
  // A link that names a finding while this is already open picks it.
  const [seen, setSeen] = useState(linked)
  if (seen !== linked) {
    setSeen(linked)
    if (linked) setPicked(linked)
  }
  const list = useRef<HTMLUListElement>(null)
  const selected = findings.find((finding) => finding.id === picked) ?? findings[0]
  if (!selected) return null

  // Up and down move through the list, the way every list of mail does.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const at = findings.indexOf(selected)
    const next =
      findings[
        Math.min(findings.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))
      ]
    if (!next) return
    setPicked(next.id)
    // Compared, not selected by attribute: an id carries a label, and a label
    // can carry a quote.
    Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-finding]') ?? [])
      .find((button) => button.dataset.finding === next.id)
      ?.focus()
  }

  return (
    <div className="panel no-print grid grid-cols-[minmax(0,22rem)_minmax(0,1fr)] overflow-clip 2xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <ul ref={list} aria-label="Findings" onKeyDown={onKeyDown} className="border-r border-line">
        {findings.map((finding, at) => {
          const current = finding.id === selected.id
          // Ranked worst first, so a severity's findings are always together:
          // each run gets its name once, at its head.
          const heads = at === 0 || findings[at - 1]?.severity !== finding.severity
          return (
            <li key={finding.id}>
              {heads ? (
                <p
                  data-sev={finding.severity}
                  className={cn(
                    'flex items-baseline gap-2 bg-sunken/60 px-4 pb-1.5 pt-2.5 text-xs',
                    at > 0 && 'border-t border-line'
                  )}
                >
                  <span className="sev-text font-semibold">{SEVERITY_LABEL[finding.severity]}</span>
                  <span className="tabular-nums text-faint">
                    {findings.filter((other) => other.severity === finding.severity).length}
                  </span>
                </p>
              ) : null}
              <button
                type="button"
                data-finding={finding.id}
                aria-current={current ? 'true' : undefined}
                onClick={() => setPicked(finding.id)}
                className={cn(
                  'relative flex w-full items-start gap-3 border-t border-line px-4 py-3 text-left transition-colors',
                  current
                    ? 'bg-accent/[0.07] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent'
                    : 'hover:bg-[rgb(var(--tint)/0.03)]'
                )}
              >
                <FindingSummary finding={finding} compact />
              </button>
            </li>
          )
        })}
      </ul>

      <section aria-label={selected.title} className="min-w-0">
        <div className="sticky top-[var(--header-h)] max-h-[calc(100dvh-var(--header-h))] overflow-y-auto px-7 py-7 text-sm leading-relaxed 2xl:px-9">
          <p className="flex flex-wrap items-center gap-x-2 text-xs text-faint">
            <span data-sev={selected.severity} className="sev-text font-semibold">
              {SEVERITY_LABEL[selected.severity]}
            </span>
            <span aria-hidden>·</span>
            <span>{CATEGORY_LABEL[selected.category]}</span>
            <span aria-hidden>·</span>
            <span className="mono">{selected.rule}</span>
          </p>
          <h2 className="display mt-2 max-w-[36rem] text-[1.625rem] leading-[1.15] text-strong">
            {selected.title}
          </h2>
          {selected.world ? (
            <p className="mt-1.5 text-sm text-muted">In the situation: {selected.world}</p>
          ) : null}
          <div className="mt-5 max-w-[40rem]">
            {/* Keyed, so a fix found for one finding is never shown under the next. */}
            <FindingBody
              key={selected.id}
              finding={selected}
              plan={plan}
              labelOf={labelOf}
              onOpenSubject={onOpenSubject}
              open
            />
          </div>
        </div>
      </section>
    </div>
  )
}
