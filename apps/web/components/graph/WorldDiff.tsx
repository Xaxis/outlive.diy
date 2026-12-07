'use client'

import { useMemo, useState } from 'react'
import type { ScenarioResult, Verdict, Wallet } from '@outlive/core'
import { Segmented } from '@/components/ui/Field.tsx'
import { Scene } from '@/components/scene/Scene.tsx'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { VERDICT, VERDICT_LIFT } from '@/lib/verdict.ts'
import { readingCamera } from '@/lib/scene.ts'
import { useNarrow } from '@/lib/narrow.ts'
import { cn } from '@/lib/cn.ts'

/**
 * What a change did to every world, cell by cell.
 *
 * The findings delta says which sentences a change closed and opened. It does
 * not say which events the plan now survives that it did not, and that is the
 * question somebody moving a key to another city is actually asking. So the
 * two runs are laid over each other: one row per world either plan has, one
 * column per wallet either plan has, and each cell the verdict before and after
 * as a pair of blocks on one floor. A change is one block of a pair standing
 * taller or shorter than the other, with the floor under it outlined green or
 * red, so what a change did reads before a label is.
 *
 * Worlds and wallets are matched by id, which a fork keeps. A world only one
 * side has is shown with nothing on the other side rather than guessed at.
 */

/** The floor's grid, in floor pixels: each cell is a pair, before and now. */
const LABEL_WIDTH = 280
const LABEL_NARROW = 150
const HALF = 28
const PAIR_GAP = 6
const CELL_WIDTH = HALF * 2 + PAIR_GAP
const CELL_DEPTH = 24
const GAP = 10
const HEADER = 24

const RANK: Record<Verdict, number> = { safe: 0, degraded: 1, lost: 2, exposed: 2 }

type Change = 'better' | 'worse' | 'same' | 'new' | 'gone'

export function WorldDiff({
  before,
  after,
  wallets,
}: {
  before: ScenarioResult[]
  after: ScenarioResult[]
  /** Both plans' wallets, deduplicated by id, in the order to draw them. */
  wallets: Wallet[]
}) {
  const [filter, setFilter] = useState<'changed' | 'all'>('changed')
  const narrow = useNarrow()

  const rows = useMemo(() => {
    const was = new Map(before.map((result) => [result.scenario.id, result]))
    const now = new Map(after.map((result) => [result.scenario.id, result]))
    const ids = [
      ...new Set([...after.map((r) => r.scenario.id), ...before.map((r) => r.scenario.id)]),
    ]
    return ids.map((id) => {
      const a = was.get(id) ?? null
      const b = now.get(id) ?? null
      const cells = wallets.map((wallet) => {
        const from = a?.wallets.find((entry) => entry.walletId === wallet.id)?.verdict ?? null
        const to = b?.wallets.find((entry) => entry.walletId === wallet.id)?.verdict ?? null
        let change: Change = 'same'
        if (from === null && to !== null) change = 'new'
        else if (from !== null && to === null) change = 'gone'
        else if (from !== null && to !== null && from !== to)
          change = RANK[to] < RANK[from] ? 'better' : RANK[to] > RANK[from] ? 'worse' : 'same'
        return { walletId: wallet.id, from, to, change }
      })
      return {
        id,
        label: (b ?? a)!.scenario.label,
        cells,
        changed: cells.some((cell) => cell.change !== 'same' || cell.from !== cell.to),
      }
    })
  }, [before, after, wallets])

  const visible = filter === 'all' ? rows : rows.filter((row) => row.changed)
  const label = narrow ? LABEL_NARROW : LABEL_WIDTH
  const width = label + wallets.length * (CELL_WIDTH + GAP)
  const cellX = (index: number) => label + index * (CELL_WIDTH + GAP)
  const better = rows.flatMap((row) => row.cells).filter((cell) => cell.change === 'better').length
  const worse = rows.flatMap((row) => row.cells).filter((cell) => cell.change === 'worse').length

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
        <Segmented
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'changed', label: `Changed ${rows.filter((row) => row.changed).length}` },
            { value: 'all', label: `All ${rows.length}` },
          ]}
        />
        <p className="text-xs text-muted">
          <span className="font-medium text-ok">{better} better</span>
          {' · '}
          <span className={cn('font-medium', worse > 0 ? 'text-critical' : 'text-muted')}>
            {worse} worse
          </span>
          <span className="text-faint"> (a cell is one wallet in one world)</span>
        </p>
      </div>

      {visible.length === 0 ? (
        <p className="text-sm leading-relaxed text-muted">
          No world gives a different answer for any wallet. Whatever changed, it did not change what
          survives what.
        </p>
      ) : (
        <Scene
          width={width}
          height={HEADER + visible.length * (CELL_DEPTH + GAP)}
          lift={VERDICT_LIFT}
          label="Each world's verdict for each wallet, before and after: the left block of each pair is the baseline and the right is this plan. A block stands when the wallet can be spent by whoever that world asks about."
          camera={readingCamera(HEADER + visible.length * (CELL_DEPTH + GAP))}
          maxScale={1.15}
        >
          <div
            role="table"
            aria-label="Each world's verdict for each wallet, in the baseline and in this plan."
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
                    className="absolute truncate text-center text-[0.6875rem] font-semibold text-muted"
                    style={{ left: cellX(index), top: 2, width: CELL_WIDTH }}
                  >
                    {wallet.label}
                  </span>
                ))}
              </div>
            </div>
            <div role="rowgroup" className="pass-3d">
              {visible.map((row, rowIndex) => {
                const y = HEADER + rowIndex * (CELL_DEPTH + GAP)
                return (
                  <div key={row.id} role="row" className="pass-3d">
                    <span
                      role="rowheader"
                      title={row.label}
                      className="absolute truncate px-2 text-[0.8125rem] text-body"
                      style={{
                        left: 0,
                        top: y - GAP / 2,
                        width: label - 10,
                        lineHeight: `${CELL_DEPTH + GAP}px`,
                      }}
                    >
                      {row.label}
                    </span>
                    {row.cells.map((cell, index) => (
                      <span key={cell.walletId} role="cell" className="pass-3d">
                        {/* What the change did, drawn on the floor around the
                            pair so it reads before either block does. */}
                        <span
                          aria-hidden
                          className={cn(
                            'cell-mark absolute rounded-[7px] border',
                            cell.change === 'better'
                              ? 'border-ok bg-ok/10'
                              : cell.change === 'worse'
                                ? 'border-critical bg-critical/10'
                                : 'border-transparent'
                          )}
                          style={{
                            left: cellX(index) - 3,
                            top: y - 3,
                            width: CELL_WIDTH + 6,
                            height: CELL_DEPTH + 6,
                          }}
                        />
                        <Block verdict={cell.from} left={cellX(index)} top={y} then />
                        <Block verdict={cell.to} left={cellX(index) + HALF + PAIR_GAP} top={y} />
                        <span className="sr-only">
                          {cell.from ? VERDICT[cell.from].label : 'not in the baseline'} before,{' '}
                          {cell.to ? VERDICT[cell.to].label : 'not in this plan'} now
                          {cell.change === 'better' || cell.change === 'worse'
                            ? `, ${cell.change}`
                            : ''}
                          .
                        </span>
                      </span>
                    ))}
                  </div>
                )
              })}
            </div>
          </div>
        </Scene>
      )}
    </div>
  )
}

/**
 * One side of a pair. The baseline's block is drawn paler, because it is the
 * plan being left; a verdict a plan does not have is an outline on the floor
 * rather than a guess.
 */
function Block({
  verdict,
  left,
  top,
  then = false,
}: {
  verdict: Verdict | null
  left: number
  top: number
  then?: boolean
}) {
  if (!verdict)
    return (
      <span
        aria-hidden
        className="absolute rounded-[5px] border border-dashed border-line-strong"
        style={{ left, top, width: HALF, height: CELL_DEPTH }}
      />
    )
  const entry = VERDICT[verdict]
  const Icon = entry.icon
  return (
    <span
      aria-hidden
      title={`${then ? 'Before' : 'Now'}: ${entry.label}`}
      className="cube"
      style={blockStyle({
        stand: entry.stand,
        colour: entry.side,
        dim: then ? 0.6 : 1,
        left,
        top,
        width: HALF,
        height: CELL_DEPTH,
      })}
    >
      <Faces className={cn('flex items-center justify-center rounded-[5px] border', entry.face)}>
        <Icon className="size-3" strokeWidth={2.5} />
      </Faces>
    </span>
  )
}
