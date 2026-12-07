import type { CSSProperties, ReactNode } from 'react'
import { cn } from '@/lib/cn.ts'

/**
 * The five faces of a block and its shadow, for whatever element is the
 * block's footprint: a button for a box that can be pressed, a span for one
 * that only stands there.
 *
 * The top face carries everything a reader sees on a flat drawing, its border,
 * its ground and its words, so that flat is simply the top face lying in the
 * footprint with the sides folded away. One markup, two ways of looking.
 */
export function Faces({
  children,
  className,
  style,
  shadow = true,
}: {
  children?: ReactNode
  className?: string
  style?: CSSProperties
  shadow?: boolean
}) {
  return (
    <>
      {shadow ? <span aria-hidden className="face face-shadow" /> : null}
      <span aria-hidden className="face face-side face-n" />
      <span aria-hidden className="face face-side face-w" />
      <span aria-hidden className="face face-side face-e" />
      <span aria-hidden className="face face-side face-s" />
      <span className={cn('face face-top', className)} style={style}>
        {children}
      </span>
    </>
  )
}

/** The custom properties a block reads, typed so a caller cannot misspell one. */
export function blockStyle({
  stand,
  colour,
  dim = 1,
  ...rest
}: {
  /** How tall it stands, in floor pixels. Its footprint is `width` and `height`. */
  stand: number
  colour?: string
  dim?: number
} & CSSProperties): CSSProperties {
  return {
    ...rest,
    '--h': `${stand}px`,
    ...(colour ? { '--block': colour } : {}),
    '--dim': dim,
  } as CSSProperties
}
