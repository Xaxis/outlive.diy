'use client'

import type { Severity } from '@outlive/core'
import { cn } from '@/lib/cn.ts'

export const SEVERITY_LABEL: Record<Severity, string> = {
  critical: 'Critical',
  high: 'High',
  medium: 'Medium',
  low: 'Low',
  info: 'Note',
}

/** A dot in the severity's colour. Never on its own: a SeverityWord says what it means. */
export function SeverityDot({ severity, className }: { severity: Severity; className?: string }) {
  return <span data-sev={severity} className={cn('sev-dot', className)} aria-hidden />
}

/**
 * The severity in words, set after a finding's title as a tag, so that a list
 * of dots is never a list of colours a reader has to decode.
 */
export function SeverityWord({ severity, className }: { severity: Severity; className?: string }) {
  return (
    <span
      data-sev={severity}
      className={cn('sev-text ml-1.5 whitespace-nowrap text-xs font-medium', className)}
    >
      {SEVERITY_LABEL[severity]}
    </span>
  )
}

/**
 * The counts, as a bar.
 *
 * Deliberately not a score. The bar shows how many findings there are at each
 * level and nothing else: there is no total, no percentage and no target,
 * because a custody plan that scores 87 is not a thing, and a number invites
 * the user to optimise it rather than read the list.
 */
export function SeverityBar({
  counts,
  onSelect,
  selected,
}: {
  counts: Record<Severity, number>
  onSelect?: (severity: Severity | null) => void
  selected?: Severity | null
}) {
  const order: Severity[] = ['critical', 'high', 'medium', 'low', 'info']
  const total = order.reduce((sum, severity) => sum + counts[severity], 0)
  if (total === 0) {
    return (
      <p className="text-sm text-muted">
        No findings. That means this program could not find a problem, which is a smaller claim than
        it sounds like.
      </p>
    )
  }
  // A line of counts, set as text. These were five tinted pills, which is the
  // look of a generated dashboard and made a count read like a tag.
  return (
    <div className="-mx-2 flex flex-wrap items-center gap-x-1 gap-y-1 text-sm">
      {order.map((severity) => {
        const count = counts[severity]
        if (count === 0) return null
        const active = selected === severity
        const body = (
          <>
            <span className="sev-dot" aria-hidden />
            <span className="sev-text font-semibold tabular-nums">{count}</span>
            <span className="text-body">{SEVERITY_LABEL[severity].toLowerCase()}</span>
          </>
        )
        // The same row is the filter on the findings page and the count on the
        // overview. A count is not a control, so where there is nothing to
        // press it is not a button: a disabled one would be announced as
        // unavailable, which is a different and wrong claim.
        if (!onSelect) {
          return (
            <span
              key={severity}
              data-sev={severity}
              className="inline-flex items-center gap-1.5 px-2 py-1"
            >
              {body}
            </span>
          )
        }
        return (
          <button
            key={severity}
            type="button"
            data-sev={severity}
            aria-pressed={active}
            onClick={() => onSelect(active ? null : severity)}
            // Marked rather than dimmed. Fading the other four to two fifths
            // showed which one was on by making the rest unreadable, and the
            // line under the row says a filter is on in words anyway.
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] px-2 py-1 transition-colors',
              active
                ? 'bg-surface shadow-[inset_0_0_0_1px_var(--c-line-strong)]'
                : 'hover:bg-[rgb(var(--tint)/0.05)]'
            )}
          >
            {body}
          </button>
        )
      })}
    </div>
  )
}
