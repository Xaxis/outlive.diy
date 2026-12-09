'use client'

import { cn } from '@/lib/cn.ts'

/**
 * How far a sequence has got: done, could not be done, the one in hand, a
 * gate still to pass, or not reached.
 */
export type StepState = 'done' | 'failed' | 'current' | 'gate' | 'open'

const SEGMENT: Record<StepState, string> = {
  done: 'bg-ok',
  failed: 'bg-critical',
  current: 'bg-accent',
  gate: 'bg-accent/15 ring-1 ring-inset ring-accent/60',
  open: 'bg-line-strong/70 group-hover:bg-line-strong',
}

/**
 * A segment per step. The runbook's rail and the check-in both draw their
 * progress with it, so a finished step looks the same in both. It pictures a
 * count the text beside it also gives, so it is hidden from assistive
 * technology.
 */
export function StepStrip({
  steps,
  className,
}: {
  steps: { key: string; state: StepState }[]
  className?: string
}) {
  return (
    <span aria-hidden className={cn('flex h-2 gap-[2px]', className)}>
      {steps.map(({ key, state }) => (
        <span
          key={key}
          className={cn(
            'min-w-[3px] flex-1 rounded-[2px] transition-colors duration-300',
            SEGMENT[state]
          )}
        />
      ))}
    </span>
  )
}
