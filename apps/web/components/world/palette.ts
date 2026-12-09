'use client'

import { useSyncExternalStore } from 'react'

/**
 * The page's own colours, read from its custom properties, so the 3D world is
 * lit and painted in the theme it sits in and changes with it. A second set of
 * colours for the world would drift from the page the first time either moved.
 */
export interface Palette {
  dark: boolean
  canvas: string
  surface: string
  raised: string
  sunken: string
  line: string
  lineStrong: string
  body: string
  strong: string
  muted: string
  faint: string
  accent: string
  ok: string
  medium: string
  high: string
  critical: string
}

const FALLBACK: Palette = {
  dark: true,
  canvas: '#08090b',
  surface: '#0e1014',
  raised: '#14171c',
  sunken: '#0b0d10',
  line: '#1e222a',
  lineStrong: '#2e3440',
  body: '#d5d9e0',
  strong: '#f2f4f8',
  muted: '#8e96a3',
  faint: '#7d8694',
  accent: '#22d3ee',
  ok: '#34d399',
  medium: '#fbbf24',
  high: '#fb923c',
  critical: '#fb7185',
}

let cached: { theme: string | null; palette: Palette } | null = null

function read(): Palette {
  if (typeof document === 'undefined') return FALLBACK
  const theme = document.documentElement.getAttribute('data-theme')
  if (cached && cached.theme === theme) return cached.palette
  const style = getComputedStyle(document.documentElement)
  const value = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const palette: Palette = {
    dark: theme !== 'light',
    canvas: value('--c-canvas', FALLBACK.canvas),
    surface: value('--c-surface', FALLBACK.surface),
    raised: value('--c-raised', FALLBACK.raised),
    sunken: value('--c-sunken', FALLBACK.sunken),
    line: value('--c-line', FALLBACK.line),
    lineStrong: value('--c-line-strong', FALLBACK.lineStrong),
    body: value('--c-body', FALLBACK.body),
    strong: value('--c-strong', FALLBACK.strong),
    muted: value('--c-muted', FALLBACK.muted),
    faint: value('--c-faint', FALLBACK.faint),
    accent: value('--c-accent', FALLBACK.accent),
    ok: value('--c-ok', FALLBACK.ok),
    medium: value('--c-medium', FALLBACK.medium),
    high: value('--c-high', FALLBACK.high),
    critical: value('--c-critical', FALLBACK.critical),
  }
  cached = { theme, palette }
  return palette
}

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  return () => observer.disconnect()
}

export function usePalette(): Palette {
  return useSyncExternalStore(subscribe, read, () => FALLBACK)
}
