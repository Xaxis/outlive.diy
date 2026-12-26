'use client'

import { useCallback, useSyncExternalStore } from 'react'

/**
 * Whether the screen is a phone's width.
 *
 * A picture with depth lays its words on its floor, and a floor laid out for a
 * desktop and shrunk onto a phone puts those words at five pixels. So a
 * picture with words in it lays itself out a second way below this width,
 * rather than only shrinking.
 */
const NARROW = '(max-width: 639px)'

/**
 * Whether there is room for a list and the thing open from it side by side,
 * beside the sidebar, which arrives at 1024. Tailwind's `xl`, so a layout that
 * changes here agrees with the classes.
 */
const WIDE = '(min-width: 1280px)'

function useMedia(query: string): boolean {
  const subscribe = useCallback(
    (callback: () => void) => {
      if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
      const list = window.matchMedia(query)
      list.addEventListener('change', callback)
      return () => list.removeEventListener('change', callback)
    },
    [query]
  )
  return useSyncExternalStore(
    subscribe,
    () => typeof window.matchMedia === 'function' && window.matchMedia(query).matches,
    () => false
  )
}

export function useNarrow(): boolean {
  return useMedia(NARROW)
}

export function useWide(): boolean {
  return useMedia(WIDE)
}
