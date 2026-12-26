'use client'

import {
  BookOpenCheck,
  Box,
  CalendarCheck,
  FileJson,
  GitCompareArrows,
  LayoutGrid,
  LifeBuoy,
  ListChecks,
  Mail,
  PlugZap,
  Scale,
  ScrollText,
  SlidersHorizontal,
} from 'lucide-react'
import type { AnalysisReport } from '@outlive/core'
import { href, type Route, type ViewId } from '@/lib/router.ts'
import { cn } from '@/lib/cn.ts'

interface Item {
  view: ViewId
  label: string
  icon: typeof LayoutGrid
  /** Shown as a small count on the right. */
  badge?: number
  badgeTone?: 'critical' | 'muted'
}

interface Group {
  title: string
  items: Item[]
}

/**
 * The sections, in the order somebody needs them: say what the plan is, find
 * out what could go wrong with it, then put it to work. Each group is a
 * question the reader has, not a kind of screen the program happens to have.
 */
export function navigation(
  report: AnalysisReport | null,
  letterCount: number,
  checkCount = 0
): Group[] {
  const critical = report ? report.counts.critical + report.counts.high : 0
  return [
    {
      title: 'Your plan',
      items: [
        { view: 'overview', label: 'Overview', icon: LayoutGrid },
        { view: 'design', label: 'Describe', icon: SlidersHorizontal },
      ],
    },
    {
      title: 'What could go wrong',
      items: [
        { view: 'map', label: 'What if', icon: Box },
        {
          view: 'findings',
          label: 'Findings',
          icon: ListChecks,
          badge: report?.findings.length,
          badgeTone: critical > 0 ? 'critical' : 'muted',
        },
        { view: 'compare', label: 'Compare plans', icon: GitCompareArrows },
      ],
    },
    {
      title: 'Put it to work',
      items: [
        { view: 'runbook', label: 'Build runbook', icon: BookOpenCheck },
        {
          view: 'checkin',
          label: 'Do the checks',
          icon: CalendarCheck,
          badge: checkCount || undefined,
          badgeTone: 'muted',
        },
        { view: 'recovery', label: 'Recovery routes', icon: LifeBuoy },
        { view: 'letter', label: 'Successor letter', icon: Mail, badge: letterCount || undefined },
      ],
    },
    {
      title: 'Connect',
      items: [{ view: 'account', label: 'Assistants and account', icon: PlugZap }],
    },
  ]
}

export function Sidebar({
  route,
  report,
  letterCount,
  checkCount = 0,
  onNavigate,
}: {
  route: Route
  report: AnalysisReport | null
  letterCount: number
  checkCount?: number
  onNavigate?: () => void
}) {
  return (
    <nav
      aria-label="Sections"
      className="flex min-h-[calc(100dvh-var(--header-h))] flex-col gap-6 px-3 py-5 lg:min-h-0 lg:flex-1"
    >
      {navigation(report, letterCount, checkCount).map((group) => (
        <div key={group.title}>
          <p className="px-2.5 pb-1.5 text-xs font-medium text-faint">{group.title}</p>
          <ul className="space-y-0.5">
            {group.items.map((item) => {
              const active = route.view === item.view
              const Icon = item.icon
              return (
                <li key={item.view}>
                  <a
                    href={href(item.view)}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-[var(--radius-control)] px-2.5 py-[0.4375rem] text-[0.875rem] no-underline transition-colors',
                      active
                        ? 'bg-accent/10 font-medium text-strong'
                        : 'text-body hover:bg-[rgb(var(--tint)/0.05)] hover:text-strong'
                    )}
                  >
                    <Icon
                      className={cn('size-4 flex-none', active ? 'text-accent' : 'text-faint')}
                      aria-hidden
                    />
                    <span className="flex-1 truncate">{item.label}</span>
                    {/* A count, set as a number. Tinted pills made every
                        count read as a notification to clear. */}
                    {item.badge ? (
                      <span
                        className={cn(
                          'text-xs tabular-nums',
                          item.badgeTone === 'critical'
                            ? 'font-semibold text-critical'
                            : 'text-faint'
                        )}
                      >
                        {item.badge}
                      </span>
                    ) : null}
                  </a>
                </li>
              )
            })}
          </ul>
        </div>
      ))}

      {/* Reference, not work: what the program assumes, the file the plan
          lives in, and the terms. Quiet, at the foot, where they are found
          when wanted and not walked past every day. */}
      <div className="mt-auto space-y-2 border-t border-line px-2.5 pt-4">
        {(
          [
            ['reasoning', 'How it reasons', Scale],
            ['file', 'Your plan file', FileJson],
            ['terms', 'Terms and disclaimer', ScrollText],
          ] as const
        ).map(([view, label, Icon]) => (
          <a
            key={view}
            href={href(view)}
            onClick={onNavigate}
            aria-current={route.view === view ? 'page' : undefined}
            className={cn(
              'flex items-center gap-2 text-[0.8125rem] no-underline transition-colors',
              route.view === view ? 'text-strong' : 'text-faint hover:text-muted'
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {label}
          </a>
        ))}
      </div>
    </nav>
  )
}
