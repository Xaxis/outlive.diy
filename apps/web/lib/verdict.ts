import { Check, LockOpen, Minus, X } from 'lucide-react'
import type { Verdict } from '@outlive/core'

/**
 * How a verdict is shown, in one place.
 *
 * The rail beside the map and the matrix on the overview both paint a verdict
 * per wallet per world, and two tables of what red means is how two screens
 * start disagreeing about the same scenario. Every verdict carries a word and
 * a glyph as well as a colour, because colour alone is not an encoding.
 */
export const VERDICT: Record<
  Verdict,
  {
    label: string
    tone: string
    cell: string
    ink: string
    icon: typeof Check
    /** The top of a block standing for this verdict: the cell, made opaque. */
    face: string
    /** What its sides are shaded from. */
    side: string
    /**
     * How tall it stands, which on every picture with depth means the one
     * thing the map's boxes mean by it: whether whoever the world asks about
     * can spend. Yours with a spare stands; yours with none stands lower;
     * unspendable lies flat; somebody else able to spend it stands tallest,
     * in red, as what a thief holds stands on the map.
     */
    stand: number
  }
> = {
  safe: {
    ink: 'text-ok',
    label: 'survives',
    tone: 'bg-ok',
    cell: 'border-ok/30 bg-ok/10 text-ok',
    face: 'border-ok/45 bg-[color-mix(in_oklab,var(--c-ok)_16%,var(--c-raised))] text-ok',
    side: 'color-mix(in oklab, var(--c-ok) 70%, var(--c-surface))',
    stand: 14,
    icon: Check,
  },
  degraded: {
    ink: 'text-medium',
    label: 'no spare',
    tone: 'bg-medium',
    cell: 'border-medium/40 bg-medium/12 text-medium',
    face: 'border-medium/55 bg-[color-mix(in_oklab,var(--c-medium)_18%,var(--c-raised))] text-medium',
    side: 'color-mix(in oklab, var(--c-medium) 70%, var(--c-surface))',
    stand: 7,
    icon: Minus,
  },
  lost: {
    ink: 'text-critical',
    label: 'unspendable',
    tone: 'bg-critical',
    cell: 'border-critical/50 bg-critical/15 text-critical',
    face: 'border-dashed border-critical/60 bg-[color-mix(in_oklab,var(--c-critical)_12%,var(--c-sunken))] text-critical',
    side: 'color-mix(in oklab, var(--c-critical) 50%, var(--c-sunken))',
    stand: 1,
    icon: X,
  },
  exposed: {
    ink: 'text-critical',
    label: 'they can spend it',
    tone: 'bg-critical',
    cell: 'border-critical bg-critical/25 text-critical',
    face: 'border-critical bg-[color-mix(in_oklab,var(--c-critical)_26%,var(--c-raised))] text-critical',
    side: 'var(--c-critical)',
    stand: 22,
    icon: LockOpen,
  },
}

/** The tallest any verdict stands, for fitting a picture of them. */
export const VERDICT_LIFT = 22

export const VERDICT_ORDER: Verdict[] = ['safe', 'degraded', 'lost', 'exposed']
