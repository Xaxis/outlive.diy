'use client'

import { useMemo, useState } from 'react'
import type { ScenarioResult, Verdict, Wallet } from '@outlive/core'
import { Segmented } from '@/components/ui/Field.tsx'
import { WORLD_GROUPS } from '@/components/graph/Lens.tsx'
import { Scene } from '@/components/scene/Scene.tsx'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { VERDICT, VERDICT_LIFT, VERDICT_ORDER } from '@/lib/verdict.ts'
import { cn } from '@/lib/cn.ts'
import { readingCamera } from '@/lib/scene.ts'

/** The floor's grid, in floor pixels. */
const LABEL_WIDTH = 300
const CELL_WIDTH = 64
const CELL_DEPTH = 26
const GAP = 6
const HEADER = 24
const GROUP = 26

/**
 * Every world against every wallet, on one floor.
 *
 * The map answers one world at a time, which is the right resolution for
 * understanding a failure and the wrong one for seeing the shape of all of
 * them. A trench down one wallet, or one row that flattens everything, is a
 * fact about the plan that no single drawing shows. So this is the index into
 * the map rather than a second answer: every block is a verdict the rail beside
 * the drawing also gives, and clicking one draws that world.
 *
 * Each block stands as tall as the map's boxes do and for the same reason,
 * taken from the one verdict table: a wallet that can be spent stands, one
 * that cannot lies flat, and one somebody else can spend stands tallest and
 * red. Each also carries its glyph and, for a screen reader, its word.
 *
 * It is a table in everything but its tags. Rows, row headers and cells are
 * named as such, so a screen reader walks it by row and column and hears the
 * wallet, the world and the verdict for each cell; the tags are divs only
 * because a table's own boxes cannot stand up off a floor.
 */
export function FailureMatrix({
  results,
  wallets,
  onPick,
  className,
}: {
  results: ScenarioResult[]
  wallets: Wallet[]
  /** A scenario id. Absent where there is no map to draw it on yet. */
  onPick?: (id: string) => void
  className?: string
}) {
  const [filter, setFilter] = useState<'bad' | 'all'>('bad')
  const [hover, setHover] = useState<{ row: string; col: string | null } | null>(null)

  const groups = useMemo(
    () =>
      WORLD_GROUPS.map((group) => ({
        label: group.label,
        rows: results.filter(
          (result) =>
            group.kinds.includes(result.scenario.kind) && (filter === 'all' || result.alarming)
        ),
      })).filter((group) => group.rows.length > 0),
    [results, filter]
  )

  const used = useMemo(() => {
    const seen = new Set<Verdict>()
    for (const group of groups)
      for (const row of group.rows) for (const outcome of row.wallets) seen.add(outcome.verdict)
    return VERDICT_ORDER.filter((verdict) => seen.has(verdict))
  }, [groups])

  // Where everything goes on the floor, worked out once: a header of wallet
  // names, then each group's heading and its rows.
  const placed = useMemo(() => {
    const out: { label: string; top: number; rows: { result: ScenarioResult; y: number }[] }[] = []
    let y = HEADER
    for (const group of groups) {
      const placedGroup = {
        label: group.label,
        top: y,
        rows: [] as { result: ScenarioResult; y: number }[],
      }
      y += GROUP
      for (const result of group.rows) {
        placedGroup.rows.push({ result, y })
        y += CELL_DEPTH + GAP
      }
      out.push(placedGroup)
    }
    return { groups: out, height: y }
  }, [groups])
  const width = LABEL_WIDTH + wallets.length * (CELL_WIDTH + GAP)
  const cellX = (index: number) => LABEL_WIDTH + index * (CELL_WIDTH + GAP)

  const alarming = results.filter((result) => result.alarming).length
  const walletLabel = (id: string) => wallets.find((wallet) => wallet.id === id)?.label ?? id

  const readout = (() => {
    if (!hover) return null
    const result = results.find((entry) => entry.scenario.id === hover.row)
    if (!result) return null
    const click = onPick ? ' Click to draw it.' : ''
    if (hover.col === null) return `${result.scenario.label}.${click}`
    const outcome = result.wallets.find((entry) => entry.walletId === hover.col)
    if (!outcome) return null
    return `${result.scenario.label}: ${walletLabel(outcome.walletId)} ${VERDICT[outcome.verdict].label}.${click}`
  })()

  return (
    <div className={className}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'bad', label: `What breaks ${alarming}` },
            { value: 'all', label: `All ${results.length}` },
          ]}
        />
        <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[0.6875rem] text-muted">
          {used.map((verdict) => {
            const Icon = VERDICT[verdict].icon
            return (
              <li key={verdict} className="flex items-center gap-1.5">
                <span
                  className={cn(
                    'flex size-4 items-center justify-center rounded-[4px] border',
                    VERDICT[verdict].cell
                  )}
                >
                  <Icon className="size-2.5" strokeWidth={3} aria-hidden />
                </span>
                {VERDICT[verdict].label}
              </li>
            )
          })}
        </ul>
      </div>

      {groups.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted">
          No single thing going wrong leaves a wallet unspendable or spendable by somebody else.
          That is a smaller claim than it sounds: show all {results.length} to see the working.
        </p>
      ) : (
        <div onMouseLeave={() => setHover(null)}>
          <Scene
            width={width}
            height={placed.height}
            lift={VERDICT_LIFT}
            label="Every world against every wallet. A block stands when the wallet can be spent by whoever that world asks about, and lies flat when it cannot."
            // Square on: a turned floor tilts every row, and across the width
            // between a label and its blocks the tilt is a whole row. Tipped
            // less when all of the worlds are shown, or the far ones shrink.
            camera={readingCamera(placed.height)}
            maxScale={1.15}
          >
            <div
              role="table"
              aria-label="What each world does to each wallet. Click a cell to draw that world on the map."
              className="pass-3d absolute inset-0"
            >
              <div role="rowgroup" className="pass-3d">
                <div role="row" className="pass-3d">
                  <span role="columnheader" className="sr-only">
                    World
                  </span>
                  {wallets.map((wallet, index) => (
                    <span
                      key={wallet.id}
                      role="columnheader"
                      title={wallet.label}
                      className={cn(
                        'absolute truncate text-center text-[0.6875rem] font-semibold transition-colors',
                        hover?.col === wallet.id ? 'text-strong' : 'text-muted'
                      )}
                      style={{ left: cellX(index), top: 2, width: CELL_WIDTH }}
                    >
                      {wallet.label}
                    </span>
                  ))}
                </div>
              </div>
              {placed.groups.map((group) => (
                <div key={group.label} role="rowgroup" aria-label={group.label} className="pass-3d">
                  <p
                    aria-hidden
                    className="eyebrow absolute"
                    style={{ left: 4, top: group.top + 8, width: LABEL_WIDTH }}
                  >
                    {group.label}
                  </p>
                  {group.rows.map(({ result, y }) => {
                    const rowLit = hover?.row === result.scenario.id
                    return (
                      <div key={result.scenario.id} role="row" className="pass-3d">
                        <span
                          role="rowheader"
                          className={cn(
                            'absolute rounded-[6px] transition-colors',
                            rowLit && 'bg-[rgb(var(--tint)/0.06)]'
                          )}
                          style={{
                            left: 0,
                            top: y - GAP / 2,
                            width: width,
                            height: CELL_DEPTH + GAP,
                          }}
                        >
                          <button
                            type="button"
                            onClick={() => onPick?.(result.scenario.id)}
                            onMouseEnter={() => setHover({ row: result.scenario.id, col: null })}
                            onFocus={() => setHover({ row: result.scenario.id, col: null })}
                            className={cn(
                              'block h-full truncate rounded-[6px] px-2 text-left text-[0.8125rem] transition-colors',
                              rowLit ? 'text-strong' : 'text-body'
                            )}
                            style={{ width: LABEL_WIDTH - 10, lineHeight: `${CELL_DEPTH + GAP}px` }}
                            title={result.scenario.label}
                          >
                            {result.scenario.label}
                          </button>
                        </span>
                        {wallets.map((wallet, index) => {
                          const outcome = result.wallets.find(
                            (entry) => entry.walletId === wallet.id
                          )
                          if (!outcome) return <span key={wallet.id} role="cell" />
                          const verdict = VERDICT[outcome.verdict]
                          const Icon = verdict.icon
                          const lit = rowLit || hover?.col === wallet.id
                          const pointed = rowLit && hover?.col === wallet.id
                          return (
                            <span key={wallet.id} role="cell" className="pass-3d">
                              <button
                                type="button"
                                onClick={() => onPick?.(result.scenario.id)}
                                onMouseEnter={() =>
                                  setHover({ row: result.scenario.id, col: wallet.id })
                                }
                                onFocus={() =>
                                  setHover({ row: result.scenario.id, col: wallet.id })
                                }
                                title={`${result.scenario.label}: ${wallet.label} ${verdict.label}`}
                                className="cube"
                                style={blockStyle({
                                  stand: verdict.stand + (pointed ? 6 : 0),
                                  colour: verdict.side,
                                  dim: hover && !lit ? 0.45 : 1,
                                  left: cellX(index),
                                  top: y,
                                  width: CELL_WIDTH,
                                  height: CELL_DEPTH,
                                })}
                              >
                                <Faces
                                  className={cn(
                                    'flex items-center justify-center rounded-[5px] border',
                                    verdict.face,
                                    pointed && 'ring-2 ring-[currentColor]'
                                  )}
                                >
                                  <Icon className="size-3.5" strokeWidth={2.5} aria-hidden />
                                </Faces>
                                <span className="sr-only">
                                  {wallet.label}: {verdict.label}
                                </span>
                              </button>
                            </span>
                          )
                        })}
                      </div>
                    )
                  })}
                </div>
              ))}
            </div>
          </Scene>
        </div>
      )}

      <p className="mt-2 min-h-[1.25rem] text-xs text-faint" aria-live="polite">
        {readout ?? (onPick ? 'Click a block to draw that world. Drag to turn the floor.' : ' ')}
      </p>
    </div>
  )
}
