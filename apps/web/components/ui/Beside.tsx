'use client'

import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

export interface BesideItem {
  /** Stable, and what a link to this one names. */
  id: string
  /** The open one's heading, and the name of the region it stands in. */
  title: string
  /** Items are given in order, and each run of one group gets its heading once. */
  group: string
  /** The heading over a group's run. */
  groupLabel: ReactNode
  /** What the item says in the list. */
  row: ReactNode
  /** A line over the heading when open: what kind of thing it is. */
  kicker?: ReactNode
  /** A line under the heading when open. */
  sub?: ReactNode
  /** Rendered only for the open one, so anything costly in it runs once. */
  body: ReactNode
}

/**
 * A list and the one open from it, side by side, on a screen wide enough for
 * both.
 *
 * Opening each item in place made a column that grew and shrank under the
 * pointer, with the reader's place lost every time and a third of the page
 * empty. The caller decides when there is room and keeps its own list for
 * narrower screens and for paper.
 */
export function Beside({
  label,
  items,
  linked,
  reveal = null,
}: {
  /** The list's name. */
  label: string
  items: BesideItem[]
  /** An item named in the address, by a link from another view. */
  linked?: string | null
  /**
   * An item to open, for a caller whose picture of the list sits elsewhere on
   * the page. A new object each time, so asking twice still brings it into view.
   */
  reveal?: { id: string } | null
}) {
  const [picked, setPicked] = useState<string | null>(linked ?? null)
  const [seenLink, setSeenLink] = useState(linked)
  if (seenLink !== linked) {
    setSeenLink(linked)
    if (linked) setPicked(linked)
  }
  const [seenReveal, setSeenReveal] = useState(reveal)
  if (seenReveal !== reveal) {
    setSeenReveal(reveal)
    if (reveal) setPicked(reveal.id)
  }
  // And brought into view, once the pane holds it. Optional call: failing to
  // scroll is never worth throwing over.
  const pane = useRef<HTMLElement>(null)
  useEffect(() => {
    if (reveal) pane.current?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' })
  }, [reveal])
  const list = useRef<HTMLUListElement>(null)
  const selected = items.find((item) => item.id === picked) ?? items[0]
  if (!selected) return null

  // Up and down move through the list, the way every list of mail does.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
    event.preventDefault()
    const at = items.indexOf(selected)
    const next =
      items[Math.min(items.length - 1, Math.max(0, at + (event.key === 'ArrowDown' ? 1 : -1)))]
    if (!next) return
    setPicked(next.id)
    // Compared, not selected by attribute: an id can carry a label, and a
    // label can carry a quote.
    Array.from(list.current?.querySelectorAll<HTMLButtonElement>('[data-item]') ?? [])
      .find((button) => button.dataset.item === next.id)
      ?.focus()
  }

  return (
    <div className="panel no-print grid grid-cols-[minmax(0,22rem)_minmax(0,1fr)] overflow-clip 2xl:grid-cols-[minmax(0,26rem)_minmax(0,1fr)]">
      <ul ref={list} aria-label={label} onKeyDown={onKeyDown} className="border-r border-line">
        {items.map((item, at) => {
          const current = item.id === selected.id
          const heads = at === 0 || items[at - 1]?.group !== item.group
          return (
            <li key={item.id}>
              {heads ? (
                <p
                  className={cn(
                    'flex items-baseline gap-2 bg-sunken/60 px-4 pb-1.5 pt-2.5 text-xs',
                    at > 0 && 'border-t border-line'
                  )}
                >
                  {item.groupLabel}
                  <span className="tabular-nums text-faint">
                    {items.filter((other) => other.group === item.group).length}
                  </span>
                </p>
              ) : null}
              <button
                type="button"
                data-item={item.id}
                aria-current={current ? 'true' : undefined}
                onClick={() => setPicked(item.id)}
                className={cn(
                  'relative flex w-full items-start gap-3 border-t border-line px-4 py-3 text-left transition-colors',
                  current
                    ? 'bg-accent/[0.07] before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent'
                    : 'hover:bg-[rgb(var(--tint)/0.03)]'
                )}
              >
                {item.row}
              </button>
            </li>
          )
        })}
      </ul>

      <section
        ref={pane}
        aria-label={selected.title}
        className="min-w-0 scroll-mt-[var(--header-h)]"
      >
        <div className="sticky top-[var(--header-h)] max-h-[calc(100dvh-var(--header-h))] overflow-y-auto px-7 py-7 text-sm leading-relaxed 2xl:px-9">
          {selected.kicker ? (
            <p className="flex flex-wrap items-center gap-x-2 text-xs text-faint">
              {selected.kicker}
            </p>
          ) : null}
          <h2 className="display mt-2 max-w-[36rem] text-[1.625rem] leading-[1.15] text-strong">
            {selected.title}
          </h2>
          {selected.sub ? <div className="mt-1.5 text-sm text-muted">{selected.sub}</div> : null}
          {/* Keyed, so whatever the body found for one item is never shown under the next. */}
          <div key={selected.id} className="mt-5 max-w-[40rem]">
            {selected.body}
          </div>
        </div>
      </section>
    </div>
  )
}
