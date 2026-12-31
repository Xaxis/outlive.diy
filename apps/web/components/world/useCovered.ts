'use client'

import { useEffect, useState } from 'react'

export interface Covered {
  top: number
  bottom: number
}

/**
 * How much of a world the cards laid over it cover, at its top and its
 * bottom, so the camera frames the plan in the part that shows. Nothing
 * while the cards are in the page's flow, which is how a narrow screen has
 * them: stacked beside the world, covering none of it.
 *
 * Within one size of world it only grows, so the camera does not lurch each
 * time a card comes out a line longer or shorter than the last one did.
 *
 * The elements arrive through the returned refs rather than ref objects, so
 * a world that mounts after the page does (a plan still loading) is measured
 * when it appears.
 */
export function useCovered() {
  const [world, setWorld] = useState<HTMLElement | null>(null)
  const [over, setOver] = useState<HTMLElement | null>(null)
  const [under, setUnder] = useState<HTMLElement | null>(null)
  const [covered, setCovered] = useState<Covered>()
  useEffect(() => {
    if (!world || !over || typeof ResizeObserver === 'undefined') return
    let size = ''
    const measure = () => {
      if (getComputedStyle(over).position !== 'absolute') {
        setCovered(undefined)
        return
      }
      const frame = world.getBoundingClientRect()
      const key = `${Math.round(frame.width)}x${Math.round(frame.height)}`
      const same = key === size
      size = key
      const next = {
        top: Math.max(0, Math.round(over.getBoundingClientRect().bottom - frame.top)),
        bottom: under
          ? Math.max(0, Math.round(frame.bottom - under.getBoundingClientRect().top))
          : 0,
      }
      setCovered((was) => {
        const merged =
          same && was
            ? { top: Math.max(was.top, next.top), bottom: Math.max(was.bottom, next.bottom) }
            : next
        return was && merged.top === was.top && merged.bottom === was.bottom ? was : merged
      })
    }
    const observer = new ResizeObserver(measure)
    for (const node of [world, over, under]) if (node) observer.observe(node)
    return () => observer.disconnect()
  }, [world, over, under])
  return { covered, world: setWorld, over: setOver, under: setUnder }
}
