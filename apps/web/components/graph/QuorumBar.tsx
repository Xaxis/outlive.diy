'use client'

import type { PathAvailability } from '@outlive/core'
import { cn } from '@/lib/cn.ts'
import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { useDepth } from '@/components/scene/SceneControls.tsx'

/** One key's cube, and the room between two, in pixels. */
const CELL = 12
const CELL_GAP = 4

/**
 * A spend path as a row of cells: one per key, filled when that key can be
 * used, with a rule drawn where the threshold falls.
 *
 * The point is the gap between the rule and the last filled cell. That gap is
 * the margin, and it is the single number that decides whether the next thing
 * to go wrong is survivable. It reads at a glance in a way that "2 of 3" never
 * does, because "2 of 3" says what the policy is and not where you are in it.
 *
 * Fill is a shape, not a colour: the state survives being printed in grey and
 * being read by somebody who cannot tell the two colours apart, and the text
 * beside it says the same thing again.
 */
export function QuorumBar({
  path,
  keyLabels,
  className,
}: {
  path: PathAvailability
  keyLabels: { id: string; label: string }[]
  className?: string
}) {
  const margin = path.availableKeyIds.length - path.threshold
  const [depth] = useDepth()
  const deep = depth === '3d'
  const step = CELL + CELL_GAP
  return (
    <div className={cn('flex items-center gap-2', className)}>
      {/* A tiny floor of its own: each key a cube that stands when it can be
          used and lies flat when it cannot, and the threshold standing after
          the last cube that is needed, the same limit the recovery chart's
          wall is. Fixed at one angle: it is a glyph, not something to turn. */}
      <span
        className="scene relative inline-flex flex-none items-center"
        data-depth={depth}
        style={{
          perspective: deep ? '320px' : undefined,
          width: keyLabels.length * step + 4,
          height: deep ? 22 : 16,
        }}
        aria-hidden
      >
        <span
          className="floor relative"
          style={{
            width: keyLabels.length * step,
            height: deep ? CELL : 16,
            transform: deep ? 'rotateX(50deg) rotateZ(-18deg)' : undefined,
          }}
        >
          {keyLabels.map((key, index) => {
            const have = path.availableKeyIds.includes(key.id)
            return (
              <span
                key={key.id}
                title={`${key.label}: ${have ? 'available' : 'not available'}`}
                className="cube"
                style={blockStyle({
                  stand: have ? CELL : 1,
                  colour: have ? 'var(--c-ok)' : 'var(--c-line-strong)',
                  left: index * step,
                  top: 0,
                  width: CELL,
                  height: deep ? CELL : 16,
                })}
              >
                <Faces
                  shadow={false}
                  className={cn(
                    'rounded-[2px] border',
                    have ? 'border-transparent bg-ok' : 'border-line-strong bg-transparent'
                  )}
                />
              </span>
            )
          })}
          {keyLabels.length > path.threshold ? (
            <span
              className="limit-wall absolute"
              style={{
                // The rule sits after the last cell that is required.
                left: path.threshold * step - CELL_GAP / 2,
                top: deep ? -3 : -3,
                width: deep ? 18 : 0,
                height: deep ? CELL + 6 : 22,
              }}
            />
          ) : null}
        </span>
      </span>
      <span className="mono text-[0.6875rem] text-muted">
        {path.threshold} needed
        {!path.open
          ? ', locked'
          : margin > 0
            ? `, ${margin} spare`
            : margin === 0
              ? ', no spare'
              : `, ${-margin} short`}
      </span>
    </div>
  )
}
