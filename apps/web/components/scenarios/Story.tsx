'use client'

import type { ReactNode } from 'react'
import type { Finding } from '@outlive/core'
import { SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { VERDICT } from '@/lib/verdict.ts'
import { listed, type Story } from '@/lib/story.ts'
import { cn } from '@/lib/cn.ts'

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * A situation in three beats down one rail: what it took, what that did to
 * each wallet, and what to do about it.
 *
 * Keyed by the situation, so each one arrives as news: the beats come in one
 * after another, in the order cause comes before effect and effect before
 * remedy. Under reduced motion they are simply there. Every word is from
 * `storyOf`, which reads the engine and decides nothing.
 */
export function StoryBeats({
  story,
  listLabel,
  todoAction,
  idle,
  layout = 'column',
  className,
}: {
  story: Story
  /** The accessible name of the list of wallets, which the page's tests and readers find it by. */
  listLabel: string
  /** What a reader can press beside the finding: open it, or open the plan at it. */
  todoAction?: (finding: Finding) => ReactNode
  /**
   * Said instead of the first and last beats when there is no situation, only
   * the plan as it stands: nothing was taken, and there is nothing yet to do.
   */
  idle?: ReactNode
  /**
   * Down one rail, or across one where there is room for three columns: the
   * What if page keeps the world high by laying the beats side by side.
   */
  layout?: 'column' | 'row'
  className?: string
}) {
  const adversary = story.actor === 'adversary'
  // This situation's own finding, or failing that the nearest about what it
  // took, said as the nearest so it is never read as this one's own.
  const worst = story.todo[0] ?? story.related[0]
  const near = !story.todo[0] && worst !== undefined
  const costs = story.wallets.filter((wallet) => wallet.verdict !== 'safe')
  const thin = story.wallets.filter((wallet) => wallet.verdict === 'degraded')

  return (
    <ol className={cn('story', layout === 'row' && 'story-row', className)}>
      {idle ? null : (
        <li className="beat" style={{ animationDelay: '0ms' }}>
          <p className="beat-head">{adversary ? 'What they can reach' : 'What it took'}</p>
          <p className="text-[0.875rem] leading-snug text-body">{story.took}</p>
        </li>
      )}

      <li className="beat" style={{ animationDelay: '380ms' }}>
        <p className="beat-head">{idle ? 'As it stands' : 'What it does'}</p>
        <ul aria-label={listLabel} className="space-y-1">
          {story.wallets.map((wallet) => {
            const style = VERDICT[wallet.verdict]
            const Icon = style.icon
            return (
              <li key={wallet.id} className="flex flex-wrap items-baseline gap-x-1.5 leading-snug">
                <Icon
                  className={cn('size-[1.05rem] flex-none self-center', style.ink)}
                  strokeWidth={2.5}
                  aria-hidden
                />
                <span className="text-[1rem] font-semibold text-strong">{wallet.name}</span>
                <span className={cn('text-[1rem] font-semibold', style.ink)}>{style.label}</span>
                <span className="text-[0.8125rem] text-muted">{capital(wallet.why)}</span>
              </li>
            )
          })}
        </ul>
      </li>

      <li className="beat" style={{ animationDelay: '760ms' }}>
        <p className="beat-head">What to do</p>
        {worst ? (
          <div data-sev={worst.severity}>
            {near ? (
              <p className="mb-1 text-[0.8125rem] leading-snug text-muted">
                No finding comes from this situation alone. The nearest, about what{' '}
                {adversary ? 'they can reach' : 'it took'}:
              </p>
            ) : null}
            <p className="flex flex-wrap items-baseline gap-x-2 text-[0.875rem] leading-snug">
              <span className="sev-text text-[0.75rem] font-semibold">
                {SEVERITY_LABEL[worst.severity]}
              </span>
              <span className="font-medium text-strong">{worst.title}</span>
            </p>
            <p className="mt-0.5 line-clamp-2 text-[0.8125rem] leading-snug text-muted">
              {worst.remediation}
            </p>
            {todoAction || story.todo.length > 1 ? (
              <div className="mt-2 flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {todoAction?.(worst)}
                {story.todo.length > 1 ? (
                  <span className="text-[0.75rem] text-muted">
                    {story.todo.length === 2
                      ? 'One more finding comes from this.'
                      : `${story.todo.length - 1} more findings come from this.`}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : idle ? (
          <p className="text-[0.875rem] leading-snug text-body">{idle}</p>
        ) : (
          <p className="text-[0.875rem] leading-snug text-body">
            {costs.length === 0
              ? 'Nothing to change for this one.'
              : thin.length === costs.length
                ? `Nothing to change for this one alone, but one more loss would cost ${listed(thin.map((wallet) => wallet.name))}.`
                : 'No finding is tied to this situation alone. The findings list everything the engine raised.'}
          </p>
        )}
      </li>
    </ol>
  )
}
