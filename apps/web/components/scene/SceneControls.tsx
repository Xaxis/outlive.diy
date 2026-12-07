'use client'

import type { ReactNode } from 'react'
import { Box, RotateCcw, RotateCw, Square } from 'lucide-react'
import { useStore } from '@/lib/store.ts'
import { clampCamera, type Camera } from '@/lib/scene.ts'
import { cn } from '@/lib/cn.ts'

/** How far one press of a turn button turns the floor. */
const TURN_STEP = 15

/** Whether pictures stand up or lie flat, for every picture at once. */
export function useDepth() {
  const depth = useStore((state) => state.preferences.depth)
  const setDepth = useStore((state) => state.setDepth)
  return [depth, setDepth] as const
}

/**
 * The camera's row of buttons. Every picture with depth has this row, in the
 * same corner, in the same order, and the first button is always the one that
 * lays every picture flat: depth is a way of looking, and somebody who reads
 * better without it turns it off once rather than on each picture.
 */
export function SceneControls({
  camera,
  onCamera,
  children,
  className,
}: {
  camera: Camera
  onCamera: (camera: Camera) => void
  /** Anything a particular picture adds, such as zoom, after the camera's own. */
  children?: ReactNode
  className?: string
}) {
  const [depth, setDepth] = useDepth()
  const deep = depth === '3d'
  return (
    <div className={cn('scene-controls no-print', className)}>
      <SceneButton
        label={deep ? 'Lay the pictures flat' : 'Stand the pictures up in depth'}
        pressed={deep}
        onClick={() => setDepth(deep ? 'flat' : '3d')}
      >
        {deep ? (
          <Box className="size-3.5" aria-hidden />
        ) : (
          <Square className="size-3.5" aria-hidden />
        )}
        <span className="mono text-[0.625rem] font-semibold tracking-wide">
          {deep ? '3D' : '2D'}
        </span>
      </SceneButton>
      {deep ? (
        <>
          <SceneButton
            label="Turn left"
            onClick={() => onCamera(clampCamera({ ...camera, spin: camera.spin - TURN_STEP }))}
          >
            <RotateCcw className="size-3.5" aria-hidden />
          </SceneButton>
          <SceneButton
            label="Turn right"
            onClick={() => onCamera(clampCamera({ ...camera, spin: camera.spin + TURN_STEP }))}
          >
            <RotateCw className="size-3.5" aria-hidden />
          </SceneButton>
        </>
      ) : null}
      {children ? <span className="divider" aria-hidden /> : null}
      {children}
    </div>
  )
}

export function SceneButton({
  label,
  onClick,
  pressed,
  children,
}: {
  label: string
  onClick: () => void
  pressed?: boolean
  children: ReactNode
}) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        'flex h-6 min-w-6 items-center justify-center gap-1 rounded-[6px] px-1 text-muted transition-colors hover:bg-[rgb(var(--tint)/0.07)] hover:text-strong',
        pressed && 'text-accent'
      )}
    >
      {children}
    </button>
  )
}
