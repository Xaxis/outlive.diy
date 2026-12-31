import {
  baseWorld,
  buildGraph,
  evaluateWallet,
  verdictFor,
  type Finding,
  type FindingCategory,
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
  /**
   * When it raised none: the findings, worst first, about something it took
   * (or put in somebody else's hands) and asking the same kind of question.
   * Said as the nearest finding, never as this situation's own.
   */
  related: Finding[]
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

/** The kinds of node that are things somebody keeps, rather than a wallet or its route. */
const THINGS = new Set<GraphNodeKind>(['place', 'key', 'device', 'backup', 'config', 'person'])

/** Which findings ask the question this world asks, its own kind first. */
const ASKS: Record<World['actor'], FindingCategory[]> = {
  user: ['loss', 'structure', 'correlation'],
  successor: ['succession', 'loss', 'structure'],
  adversary: ['compromise', 'coercion', 'correlation'],
}

/**
 * What this world took out of reach, or put in somebody else's hands, by the
 * plan's own ids, and the wallets whose descriptor copies went with it.
 */
function touched(plan: Plan, world: World, graph: PlanGraph) {
  const before =
    world.actor === 'adversary'
      ? null
      : new Set(
          buildGraph(plan, baseWorld(plan))
            .nodes.filter((node) => node.available)
            .map((node) => node.id)
        )
  const ids = new Set<string>()
  const described = new Set<string>()
  for (const node of graph.nodes) {
    if (!THINGS.has(node.kind)) continue
    const hit = before ? before.has(node.id) && !node.available : node.available
    if (!hit) continue
    if (node.ref) ids.add(node.ref.id)
    if (node.kind === 'config') {
      const copy = node.id.slice(node.id.indexOf(':') + 1)
      const wallet = plan.wallets.find((entry) =>
        entry.configBackups.some((backup) => backup.id === copy)
      )
      if (wallet) described.add(wallet.id)
    }
  }
  return { ids, described }
}

/**
 * Whether a finding is about something this world touched. A finding about
 * things is matched on the things, not on the wallets it also names, or every
 * finding about a wallet would match every loss that costs it. One that names
 * only a wallet is about its configuration, and matches when a copy of that
 * went: a descriptor has no reference of its own for a finding to name.
 */
function about(finding: Finding, hit: ReturnType<typeof touched>): boolean {
  const things = finding.subjects.filter((subject) => subject.type !== 'wallet')
  return things.length > 0
    ? things.some((subject) => hit.ids.has(subject.id))
    : finding.subjects.some((subject) => hit.described.has(subject.id))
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
  const wallets = plan.wallets.map((wallet) => {
    const availability = evaluateWallet(plan, wallet, world)
    return {
      id: wallet.id,
      name: wallet.label,
      verdict: verdictFor(adversary ? 'adversary' : 'availability', availability) as Verdict,
      why: whyOf(availability, adversary),
    }
  })
  const todo = scenarioId ? findings.filter((finding) => finding.scenarioId === scenarioId) : []
  // Only where it costs something: a situation every wallet survives has
  // nothing to do, and the worst finding about one of its things would read
  // as if it had.
  let related: Finding[] = []
  if (todo.length === 0 && wallets.some((wallet) => wallet.verdict !== 'safe')) {
    const hit = touched(plan, world, graph)
    const asks = ASKS[world.actor]
    related = findings
      .filter((finding) => asks.includes(finding.category) && about(finding, hit))
      // Stable, so within a kind the analysis's own order, worst first, stands.
      .sort((a, b) => asks.indexOf(a.category) - asks.indexOf(b.category))
  }
  return {
    actor: world.actor,
    took: tookOf(plan, world, graph),
    wallets,
    todo,
    related,
  }
}
