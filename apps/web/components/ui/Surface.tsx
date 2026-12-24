'use client'

import { useState, type ReactNode } from 'react'
import { Info as InfoIcon } from 'lucide-react'
import { cn } from '@/lib/cn.ts'

/** Below this many characters a text is shown whole rather than split. */
const SHORT = 120

/**
 * The first sentence of a piece of copy, and whatever is left over.
 *
 * Every screen used to open with a paragraph, and every panel with another.
 * The reasoning in them is real and some readers want it, but most want the
 * screen. So the first sentence stays and the rest is one click away.
 */
export function splitSentence(text: string): [string, string] {
  // A short text is read whole. Splitting "No score. The worst, first." left
  // two words and a "More" that opened three.
  if (text.trim().length <= SHORT) return [text.trim(), '']
  const match = /^(.+?[.?!])\s+(.+)$/s.exec(text.trim())
  return match ? [match[1], match[2]] : [text, '']
}

/**
 * A small "why" that opens in place. Text on demand, not on the page.
 *
 * Beside a heading or a lede it is the word "More", set like the sentence it
 * finishes. A circled i after every heading on a page was the commonest tell
 * that nobody had decided what a reader needs to see; beside a form field,
 * where the label is short and the reason is long, the icon still earns its
 * place.
 */
export function Info({
  children,
  label = 'Why',
  variant = 'icon',
}: {
  children: ReactNode
  label?: string
  variant?: 'icon' | 'text'
}) {
  const [open, setOpen] = useState(false)
  return (
    <span className="no-print">
      {variant === 'text' ? (
        <button
          type="button"
          aria-expanded={open}
          title={label}
          onClick={() => setOpen((value) => !value)}
          className="ml-1.5 text-faint underline decoration-dotted decoration-1 underline-offset-[3px] transition-colors hover:text-muted"
        >
          {open ? 'Less' : 'More'}
        </button>
      ) : (
        <button
          type="button"
          aria-expanded={open}
          aria-label={label}
          title={label}
          onClick={() => setOpen((value) => !value)}
          className={cn(
            'ml-1.5 inline-flex size-4 translate-y-[-1px] items-center justify-center rounded-full align-middle transition-colors',
            open ? 'text-accent' : 'text-faint hover:text-muted'
          )}
        >
          <InfoIcon className="size-3.5" aria-hidden />
        </button>
      )}
      {open ? (
        <span
          role="note"
          className="mt-1.5 block max-w-2xl text-[0.8125rem] font-normal leading-relaxed text-muted"
        >
          {children}
        </span>
      ) : null}
    </span>
  )
}

/**
 * How wide a view is allowed to be.
 *
 * Every view used to centre itself at whatever width suited it, so clicking
 * down the sidebar moved the heading left and right by up to two hundred
 * pixels a step. The shell now owns the column and the left edge, and a view
 * chooses one of two measures inside it. Only the right edge ever moves, and
 * only between something read and something scanned.
 */
export const MEASURE = {
  /** Tables, grids and side-by-side panels. The whole column. */
  wide: 'w-full',
  /**
   * Anything read a line at a time rather than scanned. The body keeps a
   * reading measure and the header does not, so a view's actions sit at the
   * same right edge on every view instead of jumping in as you move between
   * them.
   */
  read: 'w-full [&>*:not(header)]:max-w-[52rem]',
} as const

export function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <section className={cn('panel', className)}>{children}</section>
}

/**
 * A part of a page, set off by a rule above it rather than a box around it.
 *
 * Every part of every view used to be a bordered panel, so a page read as a
 * stack of equal boxes and nothing on it looked more important than anything
 * else. A panel is for a piece of work you act inside (a form, a drawing); a
 * section is for something you read.
 */
export function Section({
  children,
  className,
  label,
}: {
  children: ReactNode
  className?: string
  label?: string
}) {
  return (
    <section aria-label={label} className={cn('border-t border-line pt-5', className)}>
      {children}
    </section>
  )
}

export function Card({
  children,
  className,
  onClick,
  selected,
  severity,
}: {
  children: ReactNode
  className?: string
  onClick?: () => void
  selected?: boolean
  severity?: string | null
}) {
  const interactive = typeof onClick === 'function'
  return (
    <div
      className={cn(
        'card relative overflow-hidden transition-colors',
        interactive && 'cursor-pointer hover:border-line-strong',
        selected && 'border-accent ring-1 ring-accent/40',
        className
      )}
      data-sev={severity ?? undefined}
      onClick={onClick}
      onKeyDown={
        interactive
          ? (event) => {
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault()
                onClick?.()
              }
            }
          : undefined
      }
      role={interactive ? 'button' : undefined}
      tabIndex={interactive ? 0 : undefined}
    >
      {children}
    </div>
  )
}

/**
 * The heading every view shares: what this is, and the question it answers.
 * The question is not decoration; a category name alone reads as jargon and
 * "Remove one thing. Can the coins still be moved?" does not.
 */
export function ViewHeader({
  eyebrow,
  title,
  question,
  actions,
}: {
  eyebrow?: string
  title: string
  question?: string
  actions?: ReactNode
}) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
      <div className="min-w-0">
        {eyebrow ? <p className="eyebrow no-print mb-2">{eyebrow}</p> : null}
        <h1 className="display text-[2.125rem] leading-[1.08] sm:text-[2.5rem]">{title}</h1>
        {question ? <Lede text={question} /> : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 no-print">{actions}</div> : null}
    </header>
  )
}

function Lede({ text }: { text: string }) {
  const [first, rest] = splitSentence(text)
  return (
    <div className="no-print mt-2.5 max-w-2xl text-[0.9375rem] leading-relaxed text-muted">
      {first}
      {rest ? <Info variant="text">{rest}</Info> : null}
    </div>
  )
}

/**
 * A section's name and, under it, the one sentence that says why it is there.
 * The sentence used to hide behind an icon; read in place it is what tells a
 * reader which part of the page to look at, so the first sentence is shown
 * and only the rest waits for a click.
 */
export function SectionHeading({
  title,
  hint,
  actions,
}: {
  title: string
  hint?: string
  actions?: ReactNode
}) {
  const [first, rest] = hint ? splitSentence(hint) : ['', '']
  return (
    <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
      <div className="min-w-0">
        <h2 className="display text-[1.3rem] leading-tight">{title}</h2>
        {first ? (
          <p className="mt-1 max-w-2xl text-[0.8125rem] leading-relaxed text-muted">
            {first}
            {rest ? (
              <Info variant="text" label={`About ${title.toLowerCase()}`}>
                {rest}
              </Info>
            ) : null}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex items-center gap-2 no-print">{actions}</div> : null}
    </div>
  )
}

export function EmptyState({
  title,
  body,
  action,
  icon,
}: {
  title: string
  body: string
  action?: ReactNode
  icon?: ReactNode
}) {
  return (
    <div className="flex max-w-2xl flex-col items-start gap-3 rounded-[var(--radius-card)] bg-sunken p-7">
      {icon ? <div className="text-faint">{icon}</div> : null}
      <div>
        <h3 className="display text-[1.25rem]">{title}</h3>
        <p className="mt-1 max-w-prose text-sm text-muted">{body}</p>
      </div>
      {action}
    </div>
  )
}

export function Callout({
  tone = 'neutral',
  title,
  children,
}: {
  tone?: 'neutral' | 'accent' | 'warn' | 'danger'
  title?: string
  children: ReactNode
}) {
  const tones = {
    neutral: 'border-transparent bg-sunken',
    accent: 'border-transparent bg-accent/[0.08]',
    warn: 'border-transparent bg-medium/[0.1]',
    danger: 'border-transparent bg-critical/[0.08]',
  }
  return (
    <div className={cn('rounded-[var(--radius-card)] border p-4 text-sm', tones[tone])}>
      {title ? <p className="mb-1 font-semibold text-strong">{title}</p> : null}
      <div className="text-muted prose-tight">{children}</div>
    </div>
  )
}
