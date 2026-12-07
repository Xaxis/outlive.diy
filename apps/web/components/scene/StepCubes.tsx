'use client'

import { Faces, blockStyle } from '@/components/scene/Faces.tsx'
import { useDepth } from '@/components/scene/SceneControls.tsx'
import { cn } from '@/lib/cn.ts'

/**
 * How far a sequence has got: done, could not be done, the one in hand, a
 * gate still to pass, or not reached.
 */
export type StepState = 'done' | 'failed' | 'current' | 'gate' | 'open'

const FACE: Record<StepState, string> = {
  done: 'bg-ok',
  failed: 'bg-critical',
  current: 'bg-accent',
  gate: 'bg-[color-mix(in_oklab,var(--c-accent)_15%,var(--c-surface))] ring-1 ring-inset ring-accent/60',
  open: 'bg-[color-mix(in_oklab,var(--c-line-strong)_70%,var(--c-surface))] group-hover:bg-line-strong',
}

const SIDE: Record<StepState, string> = {
  done: 'var(--c-ok)',
  failed: 'var(--c-critical)',
  current: 'var(--c-accent)',
  gate: 'var(--c-line-strong)',
  open: 'var(--c-line-strong)',
}

/**
 * A strip of floor with a cube per step: a step that is done stands, and every
 * other lies flat, as everything with depth here stands when it holds. The
 * runbook's rail and the check-in both draw their progress with it, so a
 * finished step looks the same in both.
 *
 * It is a picture of a count the surrounding text also gives, so it is hidden
 * from assistive technology and needs no label of its own.
 */
export function StepCubes({
  steps,
  className,
}: {
  steps: { key: string; state: StepState }[]
  className?: string
}) {
  const [depth] = useDepth()
  const deep = depth === '3d'
  return (
    <span
      aria-hidden
      className={cn('scene block', className)}
      data-depth={depth}
      style={{ perspective: deep ? '420px' : undefined }}
    >
      <span
        className={cn('floor flex gap-[2px]', deep ? 'h-3' : 'h-2')}
        style={{ transform: deep ? 'rotateX(52deg)' : undefined }}
      >
        {steps.map(({ key, state }) => (
          <span
            key={key}
            className="cube"
            style={blockStyle({
              stand: state === 'done' ? 7 : 1,
              colour: SIDE[state],
              position: 'relative',
              flex: '1 1 0',
              minWidth: 3,
              height: '100%',
            })}
          >
            <Faces
              shadow={false}
              className={cn('rounded-[2px] transition-colors duration-300', FACE[state])}
            />
          </span>
        ))}
      </span>
    </span>
  )
}
