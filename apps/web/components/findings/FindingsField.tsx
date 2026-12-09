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
 * each severity. A dark cell in one column says where the plan is weakest
 * before a title is read.
 *
 * It counts and it does not score. There is no total and no percentage: a
 * cell is how many, the number in it says so, and the list below is the
 * answer. Pressing a cell narrows the list to it; pressing a column's name, to
 * the column. On a phone the kinds run down the side and the five severities
 * across, which fits; which way round says nothing.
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
  const most = Math.max(...severities.flatMap((sev) => categories.map((cat) => count(sev, cat))))
  const narrowed = severity !== null || category !== null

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
          'truncate rounded-[5px] px-1 py-1 text-[0.6875rem] font-semibold transition-colors',
          narrow ? 'text-right' : 'text-center',
          category === cat ? 'bg-accent/15 text-strong' : 'text-muted hover:text-strong'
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
        'sev-text truncate px-1 py-1 text-[0.6875rem] font-semibold',
        narrow ? 'text-center' : 'text-right'
      )}
    >
      {SEVERITY_LABEL[sev]}
    </span>
  )

  const cell = (sev: Severity, cat: FindingCategory) => {
    const n = count(sev, cat)
    if (n === 0)
      return <span key={`${sev}:${cat}`} aria-hidden className="h-8 rounded-[6px] bg-sunken" />
    const on = severity === sev && category === cat
    // Shaded by how many, in the severity's own colour, from a fifth to most
    // of it, so one finding is visible and the worst cell is unmistakable.
    const weight = 18 + Math.round((n / Math.max(1, most)) * 52)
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
          'mono flex h-8 items-center justify-center rounded-[6px] border text-xs font-semibold text-strong transition-[opacity,box-shadow]',
          on && 'ring-2 ring-accent ring-offset-1 ring-offset-[var(--c-surface)]',
          narrowed && !on && 'opacity-55'
        )}
        style={{
          background: `color-mix(in oklab, var(--sev) ${weight}%, var(--c-surface))`,
          borderColor: `color-mix(in oklab, var(--sev) ${Math.min(90, weight + 25)}%, transparent)`,
        }}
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
      className="grid gap-1"
      style={{
        gridTemplateColumns: `${narrow ? '6.5rem' : '5rem'} repeat(${columns}, minmax(0, 1fr))`,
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
