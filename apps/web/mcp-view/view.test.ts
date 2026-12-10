import { beforeAll, describe, expect, it, vi } from 'vitest'
import {
  LAYER_LABELS,
  VERDICT_WORD,
  baseWorld,
  buildGraph,
  evaluateWallet,
  exampleById,
  verdictFor,
  without,
  type World,
} from '@outlive/core'
import type { Picture } from '@outlive/service/protocol'

/**
 * The drawing as a host drives it: by messages. tools/mcp-view.mjs bundles
 * this same module into the page the MCP server serves, and the reference
 * host in the account recipe drives that page in a browser; this proves the
 * conversation in CI.
 */

const sent: Record<string, unknown>[] = []
const plan = exampleById('two-of-three')!

function drawn(world: World, takenAway: string[] = []): Picture {
  const graph = buildGraph(plan, world, { includePeople: true })
  return {
    plan: { id: plan.id, name: plan.name },
    world: world.label,
    situation: null,
    adversary: false,
    takenAway,
    wallets: plan.wallets.map((wallet) => {
      const availability = evaluateWallet(plan, wallet, world)
      const verdict = verdictFor('availability', availability)
      return { label: wallet.label, verdict, word: VERDICT_WORD[verdict], waitDays: null }
    }),
    graph: { nodes: graph.nodes, edges: graph.edges, layers: graph.layers },
    layerLabels: [...LAYER_LABELS],
    things: plan.locations.map((entry) => ({ kind: 'place' as const, label: entry.label })),
    breaks: [{ id: 'fire', what: 'A fire' }],
    counts: { critical: 1, high: 0, medium: 0, low: 0, info: 0 },
  }
}

function fromHost(data: Record<string, unknown>) {
  window.dispatchEvent(
    new MessageEvent('message', { data: { jsonrpc: '2.0', ...data }, source: window })
  )
}

const lastSent = (method: string) =>
  [...sent].reverse().find((message) => message.method === method)

beforeAll(async () => {
  ;(globalThis as Record<string, unknown>).__VIEW_CSS__ = ''
  globalThis.ResizeObserver = class {
    observe() {}
    disconnect() {}
    unobserve() {}
  } as unknown as typeof ResizeObserver
  window.matchMedia ??= (() => ({ matches: false })) as unknown as typeof window.matchMedia
  vi.spyOn(window, 'postMessage').mockImplementation((message: unknown) => {
    sent.push(message as Record<string, unknown>)
  })
  document.body.innerHTML = '<div id="root"></div>'
  await import('./view.ts')
})

describe('the drawing inside an assistant', () => {
  it('introduces itself, takes the host’s theme, and draws the answer it is given', () => {
    const hello = lastSent('ui/initialize')!
    expect(hello.params).toMatchObject({ protocolVersion: '2026-01-26' })
    fromHost({ id: hello.id, result: { hostContext: { theme: 'light' } } })
    return vi.waitFor(() => {
      expect(lastSent('ui/notifications/initialized')).toBeDefined()
      expect(document.documentElement.dataset.theme).toBe('light')
      fromHost({
        method: 'ui/notifications/tool-result',
        params: { content: [], _meta: { 'outlive/picture': drawn(baseWorld(plan)) } },
      })
      expect(document.querySelector('h1')!.textContent).toBe(baseWorld(plan).label)
      const verdicts = [...document.querySelectorAll('.verdict')].map((node) => node.textContent)
      expect(verdicts).toEqual(
        plan.wallets.map((wallet) => expect.stringContaining(wallet.label)) as unknown as string[]
      )
      expect(document.querySelectorAll('.node').length).toBeGreaterThan(5)
    })
  })

  it('asks the host to call what_if when a place is pressed, and draws what comes back', async () => {
    const place = plan.locations[0]!.label
    const box = [...document.querySelectorAll<HTMLButtonElement>('button.node')].find(
      (node) => node.querySelector('.label')!.textContent === place
    )!
    box.click()
    const call = lastSent('tools/call')!
    expect(call.params).toEqual({
      name: 'what_if',
      arguments: { plan: plan.id, takeAway: [place] },
    })
    expect(document.querySelector('main')!.getAttribute('aria-busy')).toBe('true')
    const placeId = plan.locations[0]!.id
    const world = without(baseWorld(plan), { locations: [placeId], objects: [], people: [] })
    fromHost({
      id: call.id,
      result: { content: [], _meta: { 'outlive/picture': drawn(world, [place]) } },
    })
    await vi.waitFor(() =>
      expect(document.querySelector('h1')!.textContent).toBe(`Without ${place}`)
    )
    const pressed = document.querySelector('button.node[aria-pressed="true"]')!
    expect(pressed.textContent).toContain('taken away')
    // The situations review_plan listed are kept while what_if answers.
    expect(document.querySelector('.situations button')!.textContent).toBe('A fire')
  })

  it('shows the verdicts alone when a host passes the answer without the drawing', async () => {
    fromHost({
      method: 'ui/notifications/tool-result',
      params: {
        content: [],
        structuredContent: {
          plan: { id: plan.id, name: plan.name },
          wallets: [{ wallet: 'Vault', verdict: 'unspendable' }],
        },
      },
    })
    await vi.waitFor(() =>
      expect(document.querySelector('.verdict')!.getAttribute('data-verdict')).toBe('lost')
    )
    expect(document.querySelectorAll('.node')).toHaveLength(0)
  })

  it('says so when the call is refused', async () => {
    fromHost({
      method: 'ui/notifications/tool-result',
      params: { content: [], _meta: { 'outlive/picture': drawn(baseWorld(plan)) } },
    })
    ;[...document.querySelectorAll<HTMLButtonElement>('.chip')][0]!.click()
    const call = lastSent('tools/call')!
    fromHost({ id: call.id, result: { isError: true, content: [{ type: 'text', text: 'No.' }] } })
    await vi.waitFor(() =>
      expect(document.querySelector('[role="alert"]')!.textContent).toBe('No.')
    )
  })
})
