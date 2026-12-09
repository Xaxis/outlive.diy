'use client'

import { Component, useSyncExternalStore, type ReactNode } from 'react'
import dynamic from 'next/dynamic'
import { useDepth } from '@/components/scene/SceneControls.tsx'
import { cn } from '@/lib/cn.ts'
import type { WorldProps } from './World.tsx'

/**
 * The plan as a world you can walk around, where the browser can draw one.
 *
 * The 3D world is loaded only when it is shown, so the pages that do not show
 * one do not pay for the renderer. Without WebGL, with the flat preference,
 * and on paper, the flat diagram stands in: it is the same graph drawn from
 * above, so nothing the world says is missing from it, and paper prints it
 * rather than a snapshot of a canvas.
 */
const World = dynamic(() => import('./World.tsx'), {
  ssr: false,
  loading: () => <div className="size-full animate-pulse bg-sunken" aria-hidden />,
})

let webgl: boolean | null = null
function canDraw(): boolean {
  if (webgl !== null) return webgl
  if (typeof window === 'undefined' || typeof window.WebGL2RenderingContext === 'undefined') {
    webgl = false
    return webgl
  }
  try {
    webgl = document.createElement('canvas').getContext('webgl2') !== null
  } catch {
    webgl = false
  }
  return webgl
}
const noop = () => () => {}

export function useWorldAvailable(): boolean {
  const [depth] = useDepth()
  const drawable = useSyncExternalStore(noop, canDraw, () => false)
  return drawable && depth === '3d'
}

function reducedMotion(): boolean {
  return (
    typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
  )
}

/** A renderer that fails part way falls back to the drawing rather than to nothing. */
class Fallback extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children
  }
}

export function PlanWorld({
  height,
  fallback,
  className,
  ...props
}: WorldProps & {
  /** The world's height on screen. */
  height: string
  /** The flat drawing, for paper and for a browser that cannot draw the world. */
  fallback: ReactNode
}) {
  const available = useWorldAvailable()
  const still = useSyncExternalStore(noop, reducedMotion, () => true)
  if (!available) return <>{fallback}</>
  return (
    <>
      <div
        className={cn(
          'no-print overflow-hidden rounded-[var(--radius-card)] border border-line',
          className
        )}
        style={{ height }}
      >
        <Fallback fallback={fallback}>
          <World {...props} flow={props.flow ?? !still} className="size-full" />
        </Fallback>
      </div>
      <div className="print-only">{fallback}</div>
    </>
  )
}
