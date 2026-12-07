'use client'

import { useSyncExternalStore } from 'react'

/**
 * Whether the screen is a phone's width.
 *
 * A picture with depth lays its words on its floor, and a floor laid out for a
 * desktop and shrunk onto a phone puts those words at five pixels. So a
 * picture with words in it lays itself out a second way below this width,
 * rather than only shrinking.
 */
const QUERY = '(max-width: 639px)'

function subscribe(callback: () => void) {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return () => {}
  const list = window.matchMedia(QUERY)
  list.addEventListener('change', callback)
  return () => list.removeEventListener('change', callback)
}

function getSnapshot() {
  return typeof window.matchMedia === 'function' && window.matchMedia(QUERY).matches
}

export function useNarrow(): boolean {
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
