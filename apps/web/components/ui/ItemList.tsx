'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { ChevronRight, Trash2 } from 'lucide-react'
import { Button } from '@/components/ui/Button.tsx'
import { cn } from '@/lib/cn.ts'

/**
 * A list of repeated things inside an inspector: the backups of a key, the
 * ways to spend a wallet, the copies of its configuration, the people who can
 * open a door.
 *
 * Every one of these used to be a stack of fully expanded forms, in four
 * separate implementations that had drifted apart. Three backups on a key meant
 * fifteen fields down the panel and no way to see, at a glance, what the key
 * actually had. That is the wrong shape: the list is the thing you read, and
 * one item at a time is the thing you edit.
 *
 * So each row collapses to its own summary and expands to its fields. The
 * summary is the point of the pattern rather than a decoration on it. "Steel,
 * Site A" answers the question the panel is there to answer; a collapsed row
 * saying only "Backup 2" would have made the list shorter and no more useful.
 *
 * A row that has just been added opens itself, because you added it in order to
 * fill it in. Everything already there stays shut. The list works out which is
 * which from the ids it has seen, so no caller has to track it.
 *
 * This is for the repeated parts *inside* one entity. The list of keys or
 * places down the side of the workbench is a different thing, and stays one.
 */

export interface Item {
  /** Stable across renders. A new id is what makes a row open itself. */
  id: string
  /** The row's name, shown in the header. */
  title: string
  /**
   * What this row says when it is shut, in the plan's own terms. Facts only:
   * the medium and the place, the threshold and the timelock. Judgement about
   * them belongs in the findings, which have room to explain themselves.
   */
  summary: string
  body: ReactNode
  onRemove?: () => void
  /** Named for a screen reader, because every row's button says the same thing. */
  removeLabel?: string
  /** A verdict, a count, anything the row is worth carrying on its right. */
  badge?: ReactNode
}

export function ItemList({
  items,
  className,
  autoOpenNew = true,
  printOpen = false,
  reveal = null,
}: {
  items: Item[]
  className?: string
  /**
   * Whether a row the list has not seen before opens itself. True where rows
   * appear because somebody added one; false where the set changes for other
   * reasons, such as a filter, and opening everything would be a surprise.
   */
  autoOpenNew?: boolean
  /**
   * Whether every row is open on paper. A printed document with its content
   * folded away is a list of headlines, and the part worth carrying to a desk
   * is the part inside.
   */
  printOpen?: boolean
  /**
   * A row to open and scroll to, for a caller whose picture of the list sits
   * somewhere else on the page. A new object each time, so asking for the same
   * row twice still brings it back into view.
   */
  reveal?: { id: string } | null
}) {
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  // Ids this list has already rendered. Anything not in here is new, and a
  // thing you just added is a thing you want open.
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set(items.map((i) => i.id)))

  const ids = items.map((item) => item.id)
  const fresh = autoOpenNew ? ids.filter((id) => !seen.has(id)) : []
  if (fresh.length > 0) {
    setSeen(new Set(ids))
    setOpen(new Set([...open, ...fresh]))
  }

  // Opened during render, the same way a new row is, and scrolled to after.
  const [revealed, setRevealed] = useState(reveal)
  if (reveal !== revealed) {
    setRevealed(reveal)
    if (reveal) setOpen(new Set([...open, reveal.id]))
  }
  useEffect(() => {
    if (!reveal) return
    // After the row has opened, so the scroll lands on its final position.
    requestAnimationFrame(() =>
      document
        .getElementById(`item-${reveal.id}`)
        ?.scrollIntoView?.({ behavior: 'smooth', block: 'start' })
    )
  }, [reveal])

  const toggle = (id: string) => {
    const next = new Set(open)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    setOpen(next)
  }

  return (
    // One frame with hairlines between the rows. Each row used to be a card
    // of its own, so fourteen recovery routes were fourteen boxes.
    <ul
      className={cn(
        'divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface',
        // On paper a frame that runs over a page break has its top on one
        // page and its bottom on the next; the hairlines between rows stay.
        printOpen && 'print-unframed',
        className
      )}
    >
      {items.map((item) => {
        const expanded = open.has(item.id)
        return (
          <li
            key={item.id}
            id={`item-${item.id}`}
            // A row that prints open has to stay whole on the page. Without
            // this the header lands at the foot of one page and the body, which
            // avoids breaking on its own, jumps to the next and leaves the rest
            // of the first inside an empty box.
            className={cn('scroll-mt-20', printOpen && 'print-block')}
          >
            <div className="flex items-center gap-1 pr-2.5">
              <button
                type="button"
                onClick={() => toggle(item.id)}
                aria-expanded={expanded}
                // On a phone the badge goes under the words rather than beside
                // them, where it took the width the title needed.
                className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2.5 py-3 pl-3.5 pr-1 text-left transition-colors hover:bg-[rgb(var(--tint)/0.03)] sm:grid-cols-[auto_minmax(0,1fr)_auto]"
              >
                <ChevronRight
                  className={cn(
                    'size-3.5 flex-none text-faint transition-transform no-print',
                    expanded && 'rotate-90'
                  )}
                  aria-hidden
                />
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.875rem] font-medium text-strong sm:truncate">
                    {item.title}
                  </span>
                  {/* Prose rather than code, and two lines on a phone rather
                      than one cut off where the reason starts. */}
                  <span className="line-clamp-2 block text-xs text-faint sm:line-clamp-1">
                    {item.summary}
                  </span>
                </span>
                {item.badge ? (
                  <span className="col-start-2 mt-1 sm:col-start-3 sm:mt-0 sm:pr-2.5">
                    {item.badge}
                  </span>
                ) : null}
              </button>
              {item.onRemove ? (
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label={item.removeLabel ?? `Remove ${item.title}`}
                  onClick={item.onRemove}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </Button>
              ) : null}
            </div>

            {/* Kept mounted and hidden rather than unmounted, so that closing a
                row never throws away something half typed into it. Hidden by
                class rather than by the attribute where the list prints, so
                that `print:block` has something to override. */}
            <div
              className={cn(
                'space-y-3 pb-4 pl-[2.375rem] pr-4 pt-0.5',
                !expanded && (printOpen ? 'hidden print:block' : 'hidden')
              )}
            >
              {item.body}
            </div>
          </li>
        )
      })}
    </ul>
  )
}
