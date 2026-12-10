import type { GraphEdge, GraphNode, Severity, Verdict } from '@outlive/core'

/**
 * What an assistant's host draws beside review_plan and what_if (MCP Apps):
 * the same columns the What if page draws, each wallet's verdict, and every
 * thing that can be taken away. It travels in the tool result's `_meta`, which
 * hosts hand to the drawing and not to the model, so the model's context holds
 * the answer and not the coordinates.
 */

export const PICTURE_URI = 'ui://outlive/picture.html'
export const PICTURE_META = 'outlive/picture'
export const PICTURE_MIME = 'text/html;profile=mcp-app'

export interface Picture {
  plan: { id: string; name: string }
  /** The world drawn, in words: today, or the situation it starts from. */
  world: string
  situation: string | null
  /** Asking what somebody else can take, so a reachable box is the bad news. */
  adversary: boolean
  takenAway: string[]
  wallets: { label: string; verdict: Verdict; word: string; waitDays: number | null }[]
  graph: { nodes: GraphNode[]; edges: GraphEdge[]; layers: number[] }
  layerLabels: string[]
  /** Everything what_if can take away, by label. */
  things: { kind: 'place' | 'device' | 'key' | 'person'; label: string }[]
  /** The situations that break a wallet, worst first, to draw with one press. */
  breaks: { id: string; what: string }[]
  counts: Record<Severity, number> | null
}
