'use client'

import type { ScenarioResult, Wallet } from '@outlive/core'
import { ArrowRight } from 'lucide-react'
import { VERDICT } from '@/lib/verdict.ts'
import { cn } from '@/lib/cn.ts'

/**
 * The situations that cost a wallet, worst first, each one a way into the
 * world that shows it. It is an index into the What if page, not a second
 * answer: every line is a scenario the engine enumerated and every verdict is
 * the one that page draws.
 */
export function WhatBreaks({
  results,
  wallets,
  onPick,
  limit = 6,
}: {
  results: readonly ScenarioResult[]
  wallets: readonly Wallet[]
  /** Opens a situation; without it the list is only read. */
  onPick?: (scenarioId: string) => void
  limit?: number
}) {
  const rank = (result: ScenarioResult) =>
    result.wallets.reduce(
      (sum, outcome) =>
        sum + (outcome.verdict === 'exposed' ? 3 : outcome.verdict === 'lost' ? 2 : 0),
      0
    )
  const alarming = results.filter((result) => result.alarming).sort((a, b) => rank(b) - rank(a))
  const shown = alarming.slice(0, limit)
  const label = (id: string) => wallets.find((wallet) => wallet.id === id)?.label ?? 'A wallet'

  if (alarming.length === 0)
    return (
      <p className="text-sm leading-relaxed text-muted">
        No single situation the engine tries leaves a wallet unspendable or spendable by somebody
        else. That is a smaller claim than it sounds: it only knows the situations it has rules for.
      </p>
    )

  return (
    <div>
      <ul aria-label="What breaks it" className="divide-y divide-line">
        {shown.map((result) => {
          const hurt = result.wallets.filter(
            (outcome) => outcome.verdict === 'lost' || outcome.verdict === 'exposed'
          )
          return (
            <li key={result.scenario.id}>
              <Row onClick={onPick ? () => onPick(result.scenario.id) : undefined}>
                <span className="flex flex-none gap-[3px]" aria-hidden>
                  {result.wallets.slice(0, 5).map((outcome) => (
                    <span
                      key={outcome.walletId}
                      className={cn('size-2 rounded-[2px]', VERDICT[outcome.verdict].tone)}
                    />
                  ))}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm leading-snug text-body group-hover:text-strong">
                    {result.scenario.label}
                  </span>
                  <span className="block text-xs text-muted">
                    {hurt
                      .map(
                        (outcome) => `${label(outcome.walletId)}: ${VERDICT[outcome.verdict].label}`
                      )
                      .join(', ')}
                  </span>
                </span>
                {onPick ? (
                  <ArrowRight
                    className="size-3.5 flex-none text-faint transition-transform group-hover:translate-x-0.5 group-hover:text-strong"
                    aria-hidden
                  />
                ) : null}
              </Row>
            </li>
          )
        })}
      </ul>
      {alarming.length > shown.length ? (
        <p className="mt-2 text-xs text-faint">
          {alarming.length - shown.length} more on the What if page.
        </p>
      ) : null}
    </div>
  )
}

function Row({ onClick, children }: { onClick?: () => void; children: React.ReactNode }) {
  const className = 'group flex w-full items-center gap-3 py-2 text-left'
  return onClick ? (
    <button type="button" onClick={onClick} className={className}>
      {children}
    </button>
  ) : (
    <div className={className}>{children}</div>
  )
}
