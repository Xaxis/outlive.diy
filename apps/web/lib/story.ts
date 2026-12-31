import {
  baseWorld,
  buildGraph,
  evaluateWallet,
  verdictFor,
  type Finding,
  type GraphNodeKind,
  type Plan,
  type PlanGraph,
  type Verdict,
  type WalletAvailability,
  type World,
} from '@outlive/core'

/**
 * One situation told in the order a reader needs it: what it took, what that
 * did to each wallet, and what the engine says to do about it.
 *
 * Every part is read off something the engine already answered. What it took
 * is the difference between the graph of the plan as it stands and the graph
 * in this world, node by node; what it did is `evaluateWallet` and the one
 * verdict table; what to do is the findings the analysis raised from this
 * scenario, in the order it ranked them. Nothing here decides anything, so a
 * story cannot disagree with the findings beside it.
 */
export interface Story {
  actor: World['actor']
  /** What the situation took out of reach, or what is in somebody else's hands. */
  took: string
  wallets: StoryWallet[]
  /** The findings this situation raised, worst first. Empty when it raised none. */
  todo: Finding[]
}

export interface StoryWallet {
  id: string
  name: string
  verdict: Verdict
  /** Why, in the engine's terms: keys in reach against keys needed, or its first blocker. */
  why: string
}

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`

/** "A", "A and B", "A, B and C". */
export function listed(items: string[]): string {
  if (items.length <= 1) return items[0] ?? ''
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}

function labels(graph: PlanGraph, kind: GraphNodeKind, keep: (id: string) => boolean): string[] {
  return graph.nodes.filter((node) => node.kind === kind && keep(node.id)).map((node) => node.label)
}

function tookOf(plan: Plan, world: World, graph: PlanGraph): string {
  if (world.actor === 'adversary') {
    const keys = labels(graph, 'key', (id) => available(graph, id))
    const configs = labels(graph, 'config', (id) => available(graph, id)).length
    const held = [
      ...keys,
      ...(configs > 0
        ? [configs === 1 ? 'a descriptor copy' : `${configs} descriptor copies`]
        : []),
    ]
    return held.length > 0
      ? `In their hands: ${listed(held)}.`
      : 'Nothing that signs is within their reach.'
  }
  const before = buildGraph(plan, baseWorld(plan))
  const was = new Set(before.nodes.filter((node) => node.available).map((node) => node.id))
  const lost = (id: string) => was.has(id) && !available(graph, id)
  const places = labels(graph, 'place', lost)
  const keys = labels(graph, 'key', lost)
  const configs = labels(graph, 'config', lost).length
  const memorised = labels(graph, 'pin', lost).length + labels(graph, 'passphrase', lost).length > 0
  const things = [
    ...keys,
    ...(configs > 0 ? [configs === 1 ? 'a descriptor copy' : `${configs} descriptor copies`] : []),
    ...(memorised ? ['what only you remember'] : []),
  ]
  if (places.length === 0 && things.length === 0) {
    // A device or a backup gone while its key lives on in another form. Named
    // by its key, because every steel plate in a plan is called Steel plate.
    const forms = graph.nodes
      .filter((node) => (node.kind === 'device' || node.kind === 'backup') && lost(node.id))
      .map((node) => {
        if (node.kind === 'device') return node.label
        const key = graph.edges
          .filter((edge) => edge.to === node.id)
          .map((edge) => graph.nodes.find((entry) => entry.id === edge.from))
          .find((entry) => entry?.kind === 'key')
        return key ? `${key.label}'s ${node.label.toLowerCase()}` : node.label
      })
    return forms.length > 0
      ? `Out of reach: ${listed(forms)}. Every key still has another way to sign.`
      : 'Nothing any wallet depends on is out of reach.'
  }
  if (things.length === 0)
    return `Out of reach: ${listed(places)}. No key or descriptor went with ${
      places.length === 1 ? 'it' : 'them'
    }.`
  return `Out of reach: ${listed([...places, ...things])}.`
}

function available(graph: PlanGraph, id: string): boolean {
  return graph.nodes.find((node) => node.id === id)?.available === true
}

function whyOf(availability: WalletAvailability, adversary: boolean): string {
  const paths = availability.paths
  const best =
    paths.find((path) => path.pathId === availability.viaPathId) ??
    [...paths].sort(
      (a, b) => b.availableKeyIds.length - b.threshold - (a.availableKeyIds.length - a.threshold)
    )[0]
  if (!best) return availability.blockers[0] ?? 'it has no way to spend'
  const have = best.availableKeyIds.length
  if (adversary) {
    if (have === 0) return 'no key in their hands'
    return `${plural(have, 'key', 'keys')} in their hands, ${best.threshold} needed`
  }
  if (!availability.spendable)
    return availability.blockers[0] ?? `${have} in reach, ${best.threshold} needed`
  const wait =
    availability.waitDays > 0 ? `, after ${plural(availability.waitDays, 'day', 'days')}` : ''
  return `${have} in reach, ${best.threshold} needed${wait}`
}

export function storyOf(
  plan: Plan,
  world: World,
  findings: readonly Finding[],
  scenarioId: string | null,
  graph: PlanGraph = buildGraph(plan, world)
): Story {
  const adversary = world.actor === 'adversary'
  return {
    actor: world.actor,
    took: tookOf(plan, world, graph),
    wallets: plan.wallets.map((wallet) => {
      const availability = evaluateWallet(plan, wallet, world)
      return {
        id: wallet.id,
        name: wallet.label,
        verdict: verdictFor(adversary ? 'adversary' : 'availability', availability) as Verdict,
        why: whyOf(availability, adversary),
      }
    }),
    todo: scenarioId ? findings.filter((finding) => finding.scenarioId === scenarioId) : [],
  }
}
