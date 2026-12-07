'use client'

import { useMemo, type CSSProperties } from 'react'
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
import { useNarrow } from '@/lib/narrow.ts'

const ORDER: Severity[] = ['critical', 'high', 'medium', 'low', 'info']

/** The floor, in floor pixels. */
const LABEL = 78
const CELL = 76
const LABEL_NARROW = 96
const CELL_NARROW = 50
const GAP = 6
const HEADER = 26
const ROW = 28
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
  const narrow = useNarrow()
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

  // Seven kinds across is wider than a phone can show at a readable size, so
  // there the kinds run down the side and the five severities across. Which
  // way round says nothing; each pile is still one kind at one severity.
  const across = !narrow
  const cell = across ? CELL : CELL_NARROW
  const label = across ? LABEL : LABEL_NARROW
  const columns = across ? categories.length : severities.length
  const rows = across ? severities.length : categories.length

  // Room for the tallest pile there is, not the tallest there could be.
  const tallest = Math.min(
    MOST,
    Math.max(...severities.flatMap((sev) => categories.map((cat) => count(sev, cat))))
  )
  const width = label + columns * (cell + GAP)
  const height = HEADER + rows * ROW
  const x = (index: number) => label + index * (cell + GAP)
  const y = (index: number) => HEADER + index * ROW
  const cubeWidth = cell - 20
  const narrowed = severity !== null || category !== null

  const kindButton = (cat: FindingCategory, style: CSSProperties, align: string) => {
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
          'absolute truncate rounded-[5px] text-[0.6875rem] font-semibold transition-colors',
          align,
          category === cat ? 'bg-accent/15 text-strong' : 'text-muted hover:text-strong'
        )}
        style={style}
      >
        {CATEGORY_LABEL[cat]}
      </button>
    )
  }

  const severityLabel = (sev: Severity, style: CSSProperties, align: string) => (
    <span
      key={sev}
      aria-hidden
      data-sev={sev}
      className={cn('sev-text absolute truncate text-[0.6875rem] font-semibold', align)}
      style={style}
    >
      {SEVERITY_LABEL[sev]}
    </span>
  )

  const pile = (sev: Severity, cat: FindingCategory, left: number, top: number) => {
    const n = count(sev, cat)
    const on = severity === sev && category === cat
    if (n === 0)
      return (
        <span
          key={`${sev}:${cat}`}
          aria-hidden
          className="absolute rounded-[4px] border border-dashed border-line"
          style={{
            left: left + (cell - cubeWidth) / 2,
            top: top + (ROW - CUBE_DEPTH) / 2,
            width: cubeWidth,
            height: CUBE_DEPTH,
          }}
        />
      )
    return (
      <button
        key={`${sev}:${cat}`}
        type="button"
        aria-pressed={on}
        onClick={() => onNarrow(on ? null : sev, on ? null : cat)}
        aria-label={`${CATEGORY_LABEL[cat]} at ${SEVERITY_LABEL[sev]}: ${n}`}
        title={`${n} ${SEVERITY_LABEL[sev].toLowerCase()}, ${CATEGORY_LABEL[cat].toLowerCase()}`}
        data-sev={sev}
        className="pass-3d absolute rounded-[6px]"
        style={{ left, top, width: cell, height: ROW }}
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
            stand: Math.min(n, MOST) * CUBE,
            colour: 'var(--sev)',
            left: (cell - cubeWidth) / 2,
            top: (ROW - CUBE_DEPTH) / 2,
            width: cubeWidth,
            height: CUBE_DEPTH,
            dim: narrowed ? (on ? 1 : 0.55) : 1,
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
  }

  const header: CSSProperties = { top: 2, width: cell, lineHeight: '20px' }
  const side: CSSProperties = { left: 0, width: label - 8, lineHeight: `${ROW}px` }

  return (
    <Scene
      width={width}
      height={height}
      lift={tallest * CUBE + 2}
      label={`Findings as piles: ${across ? 'a column' : 'a row'} for each kind of question, ${across ? 'a row' : 'a column'} for each severity, a cube for each finding. Press a pile to narrow the list to it.`}
      camera={{ ...SQUARE_CAMERA, tilt: 42 }}
      maxScale={1.15}
    >
      {across
        ? categories.map((cat, index) =>
            kindButton(cat, { ...header, left: x(index) }, 'text-center')
          )
        : severities.map((sev, index) =>
            severityLabel(sev, { ...header, left: x(index) }, 'text-center')
          )}

      {(across ? severities : categories).map((key, row) => (
        <div key={key} className="pass-3d">
          {across
            ? severityLabel(key as Severity, { ...side, top: y(row) }, 'text-right')
            : kindButton(
                key as FindingCategory,
                { ...side, top: y(row) + (ROW - 22) / 2, lineHeight: '22px' },
                'px-1.5 text-right'
              )}
          {across
            ? categories.map((cat, index) => pile(key as Severity, cat, x(index), y(row)))
            : severities.map((sev, index) => pile(sev, key as FindingCategory, x(index), y(row)))}
        </div>
      ))}
    </Scene>
  )
}
