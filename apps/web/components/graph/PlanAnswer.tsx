'use client'

import type { ReactNode } from 'react'
import { ArrowRight } from 'lucide-react'
import type { ScenarioResult, Verdict, Wallet } from '@outlive/core'
import { VERDICT } from '@/lib/verdict.ts'
import { alarmingWorstFirst } from '@/components/graph/WhatBreaks.tsx'
import { cn } from '@/lib/cn.ts'

/**
 * The overview's first words: where each wallet stands, and the worst thing
 * the engine found, as a sentence.
 *
 * The page used to open on the drawing and leave the reader to find the
 * answer in the fifth section down. Every word here is one the engine already
 * said: today's verdicts are the ones What if paints with nothing taken away,
 * and the sentence is the first line of "What breaks it", the same ranking.
 */
export function PlanAnswer({
  wallets,
  today,
  results,
  onOpen,
}: {
  wallets: readonly Wallet[]
  /** Each wallet's verdict with nothing wrong. */
  today: ReadonlyMap<string, Verdict>
  results: readonly ScenarioResult[]
  /** Opens a situation in What if. */
  onOpen: (scenarioId: string) => void
}) {
  const label = (id: string) => wallets.find((wallet) => wallet.id === id)?.label ?? 'a wallet'
  const alarming = alarmingWorstFirst(results)
  const worst = alarming[0]

  return (
    <section aria-label="Where it stands" className="mb-8">
      <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1.5">
        <p className="text-[0.8125rem] text-muted">As it stands</p>
        <ul aria-label="Each wallet as it stands" className="flex flex-wrap gap-x-5 gap-y-1.5">
          {wallets.map((wallet) => {
            const verdict = today.get(wallet.id)
            if (!verdict) return null
            const style = VERDICT[verdict]
            const Icon = style.icon
            return (
              <li key={wallet.id} className="flex items-center gap-1.5 text-[0.9375rem]">
                <Icon className={cn('size-4', style.ink)} strokeWidth={2.5} aria-hidden />
                <span className="font-medium text-strong">{wallet.label}</span>
                <span className={style.ink}>{style.label}</span>
              </li>
            )
          })}
        </ul>
      </div>

      {worst ? (
        <>
          <p className="display mt-4 max-w-[46rem] text-[1.625rem] leading-[1.25] text-strong sm:text-[1.875rem]">
            If {sentenceStart(worst.scenario.label)}, {consequence(worst, label)}.
          </p>
          <p className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted">
            <span>
              The worst of {alarming.length}{' '}
              {alarming.length === 1 ? 'situation that costs' : 'situations that cost'} a wallet,
              out of {results.length} it tries.
            </span>
            <button
              type="button"
              onClick={() => onOpen(worst.scenario.id)}
              className="inline-flex items-center gap-1 font-medium text-accent hover:underline"
            >
              See it in What if
              <ArrowRight className="size-3.5" aria-hidden />
            </button>
          </p>
        </>
      ) : (
        <>
          <p className="display mt-4 max-w-[46rem] text-[1.625rem] leading-[1.25] text-strong sm:text-[1.875rem]">
            None of the {results.length} situations it tries costs a wallet.
          </p>
          <p className="mt-3 max-w-[46rem] text-sm text-muted">
            That covers only the situations it has rules for, and it cannot check anything you told
            it.
          </p>
        </>
      )}
    </section>
  )
}

/**
 * A situation's name as the middle of a sentence. Names begin with a label
 * from the plan ("Site A is destroyed") or a plain word ("You die"); only the
 * plain words lose their capital.
 */
function sentenceStart(text: string): string {
  const first = text.split(/\s/)[0] ?? ''
  return PLAIN.has(first) ? text.charAt(0).toLowerCase() + text.slice(1) : text
}

const PLAIN = new Set([
  'You',
  'Your',
  'Everything',
  'Everyone',
  'Nobody',
  'Somebody',
  'Someone',
  'All',
  'Both',
  'Every',
  'The',
])

/** What the situation does, in the verdict table's words, wallets grouped by what happens to them. */
function consequence(result: ScenarioResult, label: (id: string) => string): ReactNode {
  const named = (verdict: Verdict) =>
    result.wallets.filter((outcome) => outcome.verdict === verdict).map((o) => label(o.walletId))
  const lost = named('lost')
  const exposed = named('exposed')
  const parts: ReactNode[] = []
  if (exposed.length > 0)
    parts.push(
      <span key="exposed">
        {/* The table's words with their object moved to the end of the sentence. */}
        <Said verdict="exposed">{VERDICT.exposed.label.replace(/ it$/, '')}</Said> {list(exposed)}
      </span>
    )
  if (lost.length > 0)
    parts.push(
      <span key="lost">
        {list(lost)} {lost.length === 1 ? 'is' : 'are'}{' '}
        <Said verdict="lost">{VERDICT.lost.label}</Said>
      </span>
    )
  return parts.length === 2 ? (
    <>
      {parts[0]}, and {parts[1]}
    </>
  ) : (
    parts[0]
  )
}

/** A verdict's words in its colour after its glyph, the way every other view paints one. */
function Said({ verdict, children }: { verdict: Verdict; children: ReactNode }) {
  const style = VERDICT[verdict]
  const Icon = style.icon
  return (
    <span className={cn('whitespace-nowrap', style.ink)}>
      <Icon className="mb-[0.12em] mr-[0.15em] inline size-[0.7em]" strokeWidth={3} aria-hidden />
      {children}
    </span>
  )
}

function list(names: string[]): string {
  if (names.length <= 1) return names[0] ?? ''
  return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
