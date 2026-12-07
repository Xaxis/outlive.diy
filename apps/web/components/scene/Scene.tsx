'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import {
  DEFAULT_CAMERA,
  FLAT_CAMERA,
  PERSPECTIVE,
  fitScale,
  floorTransform,
  orbit,
  projectedBox,
  type Camera,
} from '@/lib/scene.ts'
import { SceneControls, useDepth } from './SceneControls.tsx'
import { cn } from '@/lib/cn.ts'

/** How far a press has to travel before it turns the floor rather than clicks. */
const DRAG_THRESHOLD = 4
const PAD = 16
/** The width of an A4 page inside its margins, in CSS pixels. */
const PAPER = 680

/** Room under the drawing for the camera's row, so it never sits on a block. */
const CONTROLS_ROOM = 34

/**
 * A picture with depth that fits its own column.
 *
 * The drawing inside is laid out flat, in pixels, at whatever size suits it,
 * and given here as `width` by `height` with nothing taller than `lift`
 * standing on it. This tips it, turns it, and scales it so that the whole of
 * it fits the width it has been given, then takes exactly the height that
 * needs, so a picture never leaves a band of empty floor under itself and never
 * crops its own far corner.
 *
 * Dragging anywhere on it turns it, and a press that does not travel is still
 * a click on whatever is under it: every block on a floor is a control first
 * and a picture second.
 */
export function Scene({
  width,
  height,
  lift,
  label,
  children,
  className,
  camera: initial = DEFAULT_CAMERA,
  maxScale = 1,
  plate = true,
  controls = true,
}: {
  width: number
  height: number
  /** The tallest thing that stands on the floor, in floor pixels. */
  lift: number
  /** What the picture shows, for a screen reader, which reads the controls inside it. */
  label: string
  children: ReactNode
  className?: string
  camera?: Camera
  /** The largest the drawing is ever shown, so a small one is not blown up. */
  maxScale?: number
  /** Whether the floor is drawn as a platform under the drawing. */
  plate?: boolean
  controls?: boolean
}) {
  const [depth] = useDepth()
  const [camera, setCamera] = useState<Camera>(initial)
  // A picture whose shape changes, a table shown whole after its worst rows,
  // asks for a different camera; take it, as a new picture would.
  const [asked, setAsked] = useState<Camera>(initial)
  if (asked.tilt !== initial.tilt || asked.spin !== initial.spin) {
    setAsked(initial)
    setCamera(initial)
  }
  const eye = depth === '3d' ? camera : FLAT_CAMERA
  const frame = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState(0)

  useEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = () => setAvailable(element.clientWidth)
    measure()
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', measure)
      return () => window.removeEventListener('resize', measure)
    }
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    return () => observer.disconnect()
  }, [])

  // The platform overhangs the drawing, so the fit is of the platform.
  const margin = plate && depth === '3d' ? 22 : 0
  const floorWidth = width + margin * 2
  const floorHeight = height + margin * 2
  const room = Math.max(0, available - PAD * 2)
  const scale =
    room > 0 ? fitScale(floorWidth, floorHeight, lift, eye, { width: room }, maxScale) : 1
  const box = projectedBox(floorWidth, floorHeight, lift, eye, scale)
  const drawn = Math.ceil(box.bottom - box.top)
  const bottom = controls ? CONTROLS_ROOM : PAD
  // Where the floor's centre goes, so that what it projects to sits in the
  // middle of the width and at the top of the height.
  const cx = available / 2 - (box.left + box.right) / 2
  const cy = PAD - box.top

  // Turning by dragging. The press is remembered until it has travelled far
  // enough to be a drag, and a drag swallows the click that ends it.
  const press = useRef<{ x: number; y: number; camera: Camera; turning: boolean } | null>(null)
  const swallow = useRef(false)

  return (
    <div
      ref={frame}
      role="group"
      aria-label={label}
      data-depth={depth}
      className={cn(
        'scene relative w-full select-none',
        depth === '3d' && 'touch-pan-y',
        className
      )}
      style={{
        height: available > 0 ? drawn + PAD + bottom : undefined,
        perspective: depth === '3d' ? `${PERSPECTIVE}px` : undefined,
        perspectiveOrigin: `${cx}px ${cy}px`,
        // Paper has no scrollbar: a floor wider than the page prints shrunk.
        ['--print-zoom' as string]: Math.min(1, PAPER / floorWidth),
      }}
      onPointerDown={(event) => {
        if (depth !== '3d' || event.button !== 0) return
        if ((event.target as HTMLElement).closest('.scene-controls')) return
        press.current = { x: event.clientX, y: event.clientY, camera, turning: false }
      }}
      onPointerMove={(event) => {
        const held = press.current
        if (!held) return
        const dx = event.clientX - held.x
        const dy = event.clientY - held.y
        if (!held.turning && Math.hypot(dx, dy) < DRAG_THRESHOLD) return
        if (!held.turning) {
          held.turning = true
          event.currentTarget.setPointerCapture?.(event.pointerId)
        }
        setCamera(orbit(held.camera, dx, dy))
      }}
      onPointerUp={() => {
        if (press.current?.turning) swallow.current = true
        press.current = null
      }}
      onPointerCancel={() => {
        press.current = null
      }}
      onClickCapture={(event) => {
        if (!swallow.current) return
        swallow.current = false
        event.stopPropagation()
        event.preventDefault()
      }}
    >
      {/* Drawn before it has been measured as well, at life size, because a
          picture whose blocks are buttons cannot wait for a width to exist:
          an environment with no layout still has to be able to press them. */}
      {
        <div
          className="scene-stage floor absolute left-0 top-0"
          style={{
            width: floorWidth,
            height: floorHeight,
            transformOrigin: '0 0',
            transform: `translate(${cx - (scale * floorWidth) / 2}px, ${cy - (scale * floorHeight) / 2}px) scale3d(${scale}, ${scale}, ${scale}) ${floorTransform(floorWidth, floorHeight, eye)}`,
          }}
        >
          {plate ? <div className="floor-plate" style={{ inset: 0 }} aria-hidden /> : null}
          <div className="floor absolute" style={{ left: margin, top: margin, width, height }}>
            {children}
          </div>
        </div>
      }
      {controls ? (
        <SceneControls camera={camera} onCamera={setCamera} className="absolute bottom-1 right-1" />
      ) : null}
    </div>
  )
}
