'use client'

import { useMemo } from 'react'
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  CATEGORY_QUESTION,
  type Finding,
  type FindingCategory,
  type Severity,
} from '@outlive/core'
import { SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { cn } from '@/lib/cn.ts'
import { useNarrow } from '@/lib/narrow.ts'

const ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

/**
 * Where the findings are: a column for each kind of question the rules ask,
 * a row for each severity, and how many findings say each kind of thing at
 * each severity. Set as a ruled table of numerals in the severity's colour,
 * with a dot where there is none, so a column of numbers says where the plan
 * is weakest before a title is read. Shaded cells were tried and read as a
 * dashboard's heat map, which is a score by another name.
 *
 * It counts and it does not score. There is no total and no percentage: a
 * cell is how many, and the list below is the answer. Pressing a cell narrows
 * the list to it; pressing a column's name, to the column. On a phone the
 * kinds run down the side and the five severities across, which fits; which
 * way round says nothing.
 */
export function FindingsField({
  findings,
  severity,
  category,
  onNarrow,
}: {
  findings: readonly Finding[]
  severity: Severity | null
  category: FindingCategory | null
  onNarrow: (severity: Severity | null, category: FindingCategory | null) => void
}) {
  const narrow = useNarrow()
  const categories = useMemo(
    () => CATEGORY_ORDER.filter((entry) => findings.some((finding) => finding.category === entry)),
    [findings]
  )
  const severities = useMemo(
    () => ORDER.filter((entry) => findings.some((finding) => finding.severity === entry)),
    [findings]
  )
  if (categories.length === 0) return null

  const count = (sev: Severity, cat: FindingCategory) =>
    findings.filter((finding) => finding.severity === sev && finding.category === cat).length

  const kind = (cat: FindingCategory) => {
    const on = category === cat && severity === null
    const total = findings.filter((finding) => finding.category === cat).length
    return (
      <button
        key={cat}
        type="button"
        aria-pressed={on}
        onClick={() => onNarrow(null, on ? null : cat)}
        title={CATEGORY_QUESTION[cat]}
        aria-label={`${CATEGORY_LABEL[cat]}: ${total}`}
        className={cn(
          'truncate px-1.5 text-xs transition-colors',
          narrow ? 'h-9 border-t border-line text-left' : 'pb-2 text-center',
          category === cat
            ? 'font-semibold text-strong underline decoration-accent decoration-2 underline-offset-[5px]'
            : 'font-medium text-muted hover:text-strong'
        )}
      >
        {CATEGORY_LABEL[cat]}
      </button>
    )
  }

  const level = (sev: Severity) => (
    <span
      key={sev}
      data-sev={sev}
      aria-hidden
      className={cn(
        'sev-text font-semibold',
        narrow
          ? 'pb-2 text-center text-[0.6875rem]'
          : 'flex h-9 items-center truncate border-t border-line px-1.5 text-xs'
      )}
    >
      {SEVERITY_LABEL[sev]}
    </span>
  )

  const cell = (sev: Severity, cat: FindingCategory) => {
    const n = count(sev, cat)
    if (n === 0)
      return (
        <span
          key={`${sev}:${cat}`}
          aria-hidden
          className="flex h-9 items-center justify-center border-t border-line text-faint"
        >
          ·
        </span>
      )
    const on = severity === sev && category === cat
    return (
      <button
        key={`${sev}:${cat}`}
        type="button"
        aria-pressed={on}
        data-sev={sev}
        onClick={() => onNarrow(on ? null : sev, on ? null : cat)}
        aria-label={`${CATEGORY_LABEL[cat]} at ${SEVERITY_LABEL[sev]}: ${n}`}
        title={`${n} ${SEVERITY_LABEL[sev].toLowerCase()}, ${CATEGORY_LABEL[cat].toLowerCase()}`}
        className={cn(
          'sev-text flex h-9 items-center justify-center border-t border-line text-[0.9375rem] font-semibold tabular-nums transition-colors',
          on
            ? 'bg-surface shadow-[inset_0_0_0_1.5px_var(--c-accent)]'
            : 'hover:bg-[rgb(var(--tint)/0.05)]'
        )}
      >
        {n}
      </button>
    )
  }

  const columns = narrow ? severities.length : categories.length
  return (
    <div
      role="group"
      aria-label="Findings by kind and severity. Press a cell to narrow the list to it."
      className="grid border-b border-line"
      style={{
        gridTemplateColumns: `${narrow ? '5.75rem' : '5rem'} repeat(${columns}, minmax(0, 1fr))`,
      }}
    >
      <span aria-hidden />
      {narrow ? severities.map(level) : categories.map(kind)}
      {narrow
        ? categories.flatMap((cat) => [kind(cat), ...severities.map((sev) => cell(sev, cat))])
        : severities.flatMap((sev) => [level(sev), ...categories.map((cat) => cell(sev, cat))])}
    </div>
  )
}
