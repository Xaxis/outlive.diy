'use client'

import { useMemo } from 'react'
import {
  CATEGORY_LABEL,
  CATEGORY_ORDER,
  CATEGORY_QUESTION,
  type Finding,
  type FindingCategory,
  type Severity,
} from '@outlive/core'
import { Scene } from '@/components/scene/Scene.tsx'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { SEVERITY_LABEL } from '@/components/ui/Severity.tsx'
import { SQUARE_CAMERA } from '@/lib/scene.ts'
import { cn } from '@/lib/cn.ts'

const ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

/** The floor, in floor pixels. */
const LABEL = 78
const CELL = 76
const GAP = 6
const HEADER = 26
const ROW = 28
const CUBE_WIDTH = 56
const CUBE_DEPTH = 16
/** One finding's height in a pile. */
const CUBE = 5
/** The tallest pile drawn; past it the number on top says the rest. */
const MOST = 8

/**
 * Where the findings are, as piles on a floor: a column for each kind of
 * question the rules ask, a row for each severity, and one cube for each
 * finding. A tall pile in one column says where the plan is weakest before a
 * title is read.
 *
 * It counts and it does not score. There is no total, no percentage and no
 * axis to climb: a pile is how many findings say one kind of thing at one
 * severity, the number on it says the same, and the list below is the answer.
 * Pressing a pile narrows that list to it; pressing a column's name, to the
 * column.
 */
export function FindingsField({
  findings,
  severity,
  category,
  onNarrow,
}: {
  findings: readonly Finding[]
  severity: Severity | null
  category: FindingCategory | null
  onNarrow: (severity: Severity | null, category: FindingCategory | null) => void
}) {
  const categories = useMemo(
    () => CATEGORY_ORDER.filter((entry) => findings.some((finding) => finding.category === entry)),
    [findings]
  )
  const severities = useMemo(
    () => ORDER.filter((entry) => findings.some((finding) => finding.severity === entry)),
    [findings]
  )
  const count = (sev: Severity, cat: FindingCategory) =>
    findings.filter((finding) => finding.severity === sev && finding.category === cat).length

  if (categories.length === 0) return null

  // Room for the tallest pile there is, not the tallest there could be.
  const tallest = Math.min(
    MOST,
    Math.max(...severities.flatMap((sev) => categories.map((cat) => count(sev, cat))))
  )
  const width = LABEL + categories.length * (CELL + GAP)
  const height = HEADER + severities.length * ROW
  const x = (index: number) => LABEL + index * (CELL + GAP)

  return (
    <Scene
      width={width}
      height={height}
      lift={tallest * CUBE + 2}
      label="Findings as piles: a column for each kind of question, a row for each severity, a cube for each finding. Press a pile to narrow the list to it."
      camera={{ ...SQUARE_CAMERA, tilt: 42 }}
      maxScale={1.15}
    >
      {categories.map((cat, index) => {
        const on = category === cat && severity === null
        const total = findings.filter((finding) => finding.category === cat).length
        return (
          <button
            key={cat}
            type="button"
            aria-pressed={on}
            onClick={() => onNarrow(null, on ? null : cat)}
            title={CATEGORY_QUESTION[cat]}
            aria-label={`${CATEGORY_LABEL[cat]}: ${total}`}
            className={cn(
              'absolute truncate rounded-[5px] text-center text-[0.6875rem] font-semibold transition-colors',
              category === cat ? 'bg-accent/15 text-strong' : 'text-muted hover:text-strong'
            )}
            style={{ left: x(index), top: 2, width: CELL, lineHeight: '20px' }}
          >
            {CATEGORY_LABEL[cat]}
          </button>
        )
      })}

      {severities.map((sev, row) => {
        const top = HEADER + row * ROW
        return (
          <div key={sev} className="pass-3d">
            <span
              aria-hidden
              data-sev={sev}
              className="sev-text absolute text-right text-[0.6875rem] font-semibold"
              style={{ left: 0, top, width: LABEL - 10, lineHeight: `${ROW}px` }}
            >
              {SEVERITY_LABEL[sev]}
            </span>
            {categories.map((cat, index) => {
              const n = count(sev, cat)
              const on = severity === sev && category === cat
              if (n === 0)
                return (
                  <span
                    key={cat}
                    aria-hidden
                    className="absolute rounded-[4px] border border-dashed border-line"
                    style={{
                      left: x(index) + (CELL - CUBE_WIDTH) / 2,
                      top: top + (ROW - CUBE_DEPTH) / 2,
                      width: CUBE_WIDTH,
                      height: CUBE_DEPTH,
                    }}
                  />
                )
              const pile = Math.min(n, MOST)
              return (
                <button
                  key={cat}
                  type="button"
                  aria-pressed={on}
                  onClick={() => onNarrow(on ? null : sev, on ? null : cat)}
                  aria-label={`${CATEGORY_LABEL[cat]} at ${SEVERITY_LABEL[sev]}: ${n}`}
                  title={`${n} ${SEVERITY_LABEL[sev].toLowerCase()}, ${CATEGORY_LABEL[cat].toLowerCase()}`}
                  data-sev={sev}
                  className="pass-3d absolute rounded-[6px]"
                  style={{ left: x(index), top, width: CELL, height: ROW }}
                >
                  {on ? (
                    <span
                      aria-hidden
                      className="absolute inset-0.5 rounded-[6px] border border-accent bg-accent/10"
                    />
                  ) : null}
                  <span
                    className="cube"
                    style={blockStyle({
                      stand: pile * CUBE,
                      colour: 'var(--sev)',
                      left: (CELL - CUBE_WIDTH) / 2,
                      top: (ROW - CUBE_DEPTH) / 2,
                      width: CUBE_WIDTH,
                      height: CUBE_DEPTH,
                      dim: severity !== null || category !== null ? (on ? 1 : 0.55) : 1,
                    })}
                  >
                    <Faces
                      className="flex items-center justify-center rounded-[3px] border border-[color-mix(in_oklab,var(--sev)_50%,transparent)] bg-[color-mix(in_oklab,var(--sev)_16%,var(--c-raised))] text-[0.6875rem] font-semibold"
                      frontClassName="pile-lines"
                    >
                      <span className="sev-text mono">{n}</span>
                    </Faces>
                  </span>
                </button>
              )
            })}
          </div>
        )
      })}
    </Scene>
  )
}
