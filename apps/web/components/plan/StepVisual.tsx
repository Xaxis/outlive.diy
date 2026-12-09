'use client'

import { useMemo, useState } from 'react'
import { baseWorld, buildGraph, type Plan } from '@outlive/core'
import { Segmented } from '@/components/ui/Field.tsx'
import { PlacementGrid } from '@/components/plan/PlacementGrid.tsx'
import { LiveDrawing } from '@/components/plan/LiveDrawing.tsx'
import { PlanWorld } from '@/components/world/PlanWorld.tsx'

/**
 * The grid and the drawing, one at a time.
 *
 * Each step showed both, stacked, above the editor they describe, and the
 * wallets step added a third picture below it. That was a page of pictures
 * with a form somewhere under them. Now it is one panel: the grid where the
 * grid is what you edit, the drawing where the shape is the point, and a way
 * to put both away. The choice is the reader's and it is remembered for the
 * visit, not written to the plan.
 */
type Showing = 'world' | 'grid' | 'drawing' | 'none'

let remembered: Showing | null = null

export function StepVisual({ plan, preferDrawing }: { plan: Plan; preferDrawing: boolean }) {
  const [showing, setShowing] = useState<Showing>(remembered ?? (preferDrawing ? 'world' : 'grid'))
  const choose = (next: Showing) => {
    remembered = next
    setShowing(next)
  }
  if (plan.locations.length === 0 && plan.wallets.length === 0) return null

  return (
    <div className="mb-4 no-print">
      <Segmented
        value={showing}
        onChange={choose}
        className="mb-2"
        options={[
          { value: 'world', label: 'In 3D' },
          { value: 'grid', label: 'What goes where' },
          { value: 'drawing', label: 'Diagram' },
          { value: 'none', label: 'Hide' },
        ]}
      />
      {showing === 'world' ? <LiveWorld plan={plan} /> : null}
      {showing === 'grid' ? <PlacementGrid plan={plan} /> : null}
      {showing === 'drawing' ? <LiveDrawing plan={plan} /> : null}
    </div>
  )
}

/**
 * The plan as it is being described, as the same world the What if page
 * draws. It starts from the wallets, so until there is one the diagram, which
 * says what it is waiting for, stands in.
 */
function LiveWorld({ plan }: { plan: Plan }) {
  const graph = useMemo(
    () =>
      plan.wallets.length > 0 ? buildGraph(plan, baseWorld(plan), { includePeople: true }) : null,
    [plan]
  )
  if (!graph) return <LiveDrawing plan={plan} />
  return (
    <PlanWorld
      plan={plan}
      graph={graph}
      height="min(52vh, 28rem, 100vw)"
      label="The plan as described so far, as a world: every place, what is kept there, and the wallets that depend on it."
      fallback={<LiveDrawing plan={plan} />}
    />
  )
}
