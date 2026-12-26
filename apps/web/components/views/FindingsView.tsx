'use client'

import { useMemo, useState } from 'react'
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
import { Beside } from '@/components/ui/Beside.tsx'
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

/** The findings as a list beside the open one, a heading per severity. */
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
  linked: string | null
}) {
  return (
    <Beside
      label="Findings"
      linked={linked}
      items={findings.map((finding) => ({
        id: finding.id,
        title: finding.title,
        // Ranked worst first, so a severity's findings are always together.
        group: finding.severity,
        groupLabel: (
          <span data-sev={finding.severity} className="sev-text font-semibold">
            {SEVERITY_LABEL[finding.severity]}
          </span>
        ),
        row: <FindingSummary finding={finding} compact />,
        kicker: (
          <>
            <span data-sev={finding.severity} className="sev-text font-semibold">
              {SEVERITY_LABEL[finding.severity]}
            </span>
            <span aria-hidden>·</span>
            <span>{CATEGORY_LABEL[finding.category]}</span>
            <span aria-hidden>·</span>
            <span className="mono">{finding.rule}</span>
          </>
        ),
        sub: finding.world ? `In the situation: ${finding.world}` : undefined,
        body: (
          <FindingBody
            finding={finding}
            plan={plan}
            labelOf={labelOf}
            onOpenSubject={onOpenSubject}
            open
          />
        ),
      }))}
    />
  )
}
