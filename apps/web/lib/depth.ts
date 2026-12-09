'use client'

import { useStore } from '@/lib/store.ts'

/**
 * Whether the plan is drawn as a 3D world or as the flat diagram, for every
 * picture at once: somebody who reads better without depth turns it off once.
 */
export function useDepth() {
  const depth = useStore((state) => state.preferences.depth)
  const setDepth = useStore((state) => state.setDepth)
  return [depth, setDepth] as const
}
