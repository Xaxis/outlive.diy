import { describe, expect, it } from 'vitest'
import {
  baseWorld,
  buildGraph,
  EXAMPLES,
  exampleById,
  without,
  type GraphNode,
  type Plan,
} from '@outlive/core'
import { layoutWorld, type Rect } from './world-layout.ts'

const groupOf = (plan: Plan) => (place: GraphNode) =>
  plan.locations.find((entry) => entry.id === place.ref?.id)?.disasterGroup ?? null

const inside = (point: { x: number; z: number }, rect: Rect) =>
  Math.abs(point.x - rect.x) <= rect.w / 2 && Math.abs(point.z - rect.z) <= rect.d / 2

const overlap = (a: Rect, b: Rect) =>
  Math.abs(a.x - b.x) < (a.w + b.w) / 2 && Math.abs(a.z - b.z) < (a.d + b.d) / 2

describe('the world a plan is laid out as', () => {
  const plan = exampleById('two-of-three')!
  const graph = buildGraph(plan, baseWorld(plan), { includePeople: true })
  const world = layoutWorld(graph, groupOf(plan))

  it('stands every physical thing exactly once, on the place it is kept at', () => {
    const physical = graph.nodes.filter((node) =>
      ['device', 'backup', 'config', 'share', 'passphrase', 'pin'].includes(node.kind)
    )
    expect(physical.length).toBeGreaterThan(0)
    for (const node of physical) {
      const standing = world.things.filter((thing) => thing.id === node.id)
      expect(standing, node.label).toHaveLength(1)
      const keptAt = graph.edges.find((edge) => edge.kind === 'kept-at' && edge.from === node.id)
      const place = world.places.find((entry) => entry.id === standing[0].placeId)!
      expect(place.id).toBe(keptAt?.to ?? 'place:unplaced')
      expect(inside(standing[0], place), `${node.label} on ${place.node.label}`).toBe(true)
    }
  })

  it('puts places that fail together on one base, and keeps the bases apart', () => {
    const regionOf = (label: string) =>
      world.places.find((place) => place.node.label === label)!.regionId
    // Site A and Site B are both in "Home city"; Site C is on the coast.
    expect(regionOf('Site A')).toBe(regionOf('Site B'))
    expect(regionOf('Site C')).not.toBe(regionOf('Site A'))
    expect(world.regions.find((region) => region.id === regionOf('Site A'))?.name).toBe('Home city')
    for (const [index, a] of world.regions.entries())
      for (const b of world.regions.slice(index + 1)) expect(overlap(a, b)).toBe(false)
    for (const [index, a] of world.places.entries())
      for (const b of world.places.slice(index + 1)) expect(overlap(a, b)).toBe(false)
  })

  it('joins each wallet to the keys it needs, and each key to the forms it exists as', () => {
    const vault = world.links.filter((link) => link.from === 'wallet:wal_vault')
    // Three keys in the air, and one written configuration on a plinth.
    expect(
      vault
        .filter((link) => link.kind === 'key')
        .map((link) => link.to)
        .sort()
    ).toEqual(['key:key_a', 'key:key_b', 'key:key_c'])
    expect(vault.filter((link) => link.kind === 'config')).toHaveLength(1)
    // Each key drops to its device and its steel plate, in its own colour.
    for (const key of world.keys) {
      const forms = world.links.filter((link) => link.kind === 'form' && link.from === key.id)
      expect(forms, key.node.label).toHaveLength(2)
      for (const form of forms) {
        expect(form.keyIndex).toBe(key.keyIndex)
        expect(world.things.some((thing) => thing.id === form.to)).toBe(true)
      }
    }
    // A key hangs over its own forms, not over somebody else's.
    const keyA = world.keys.find((key) => key.id === 'key:key_a')!
    const formsA = world.things.filter((thing) => thing.keyLabels.includes('Key A'))
    const middle = formsA.reduce((sum, thing) => sum + thing.x, 0) / formsA.length
    expect(Math.abs(keyA.x - middle)).toBeLessThan(1.2)
  })

  it('stands the wallets in front of every place and the people behind', () => {
    const front = Math.max(...world.places.map((place) => place.z + place.d / 2))
    const back = Math.min(...world.places.map((place) => place.z - place.d / 2))
    for (const wallet of world.wallets) expect(wallet.z).toBeGreaterThan(front)
    expect(world.people.length).toBeGreaterThan(0)
    for (const person of world.people) expect(person.z).toBeLessThan(back)
    expect(world.links.some((link) => link.kind === 'opens')).toBe(true)
  })

  it('cuts a link exactly where the engine says a thing is out of reach', () => {
    const fire = without(baseWorld(plan), { locations: ['loc_home'], objects: [], people: [] })
    const burnt = layoutWorld(buildGraph(plan, fire, { includePeople: true }), groupOf(plan))
    for (const link of burnt.links.filter((entry) => entry.kind !== 'opens')) {
      const end =
        burnt.things.find((entry) => entry.id === link.to)?.node ??
        burnt.keys.find((entry) => entry.id === link.to)!.node
      expect(link.live).toBe(end.available)
    }
    const atHome = burnt.things.filter((thing) => thing.placeId === 'place:loc_home')
    expect(atHome.length).toBeGreaterThan(0)
    for (const thing of atHome) expect(thing.node.available).toBe(false)
  })

  it('lays out every shipped example without overlap or a missing thing', () => {
    for (const example of EXAMPLES) {
      const built = example.build()
      const g = buildGraph(built, baseWorld(built), { includePeople: true })
      const w = layoutWorld(g, groupOf(built))
      for (const [index, a] of w.places.entries())
        for (const b of w.places.slice(index + 1)) expect(overlap(a, b)).toBe(false)
      for (const thing of w.things) {
        const place = w.places.find((entry) => entry.id === thing.placeId)!
        expect(inside(thing, place), `${example.id}: ${thing.node.label}`).toBe(true)
      }
      expect(Number.isFinite(w.bounds.minX + w.bounds.maxX + w.bounds.minZ + w.bounds.maxZ)).toBe(
        true
      )
    }
  })
})
