import type { GraphNode, GraphNodeKind, PlanGraph } from '@outlive/core'

/**
 * Where everything in a plan stands in the 3D world, in world units on the
 * ground (x across, z towards the viewer; height is the renderer's business).
 *
 * The world is the plan's own graph, laid out the way the things in it are
 * laid out in life rather than in dependency columns: each place is a plinth,
 * what is kept there stands on it, places that fail together share a base,
 * the wallets stand in front, and the people who can open a place stand
 * behind. Every connection drawn is an edge of the graph, and every state is
 * a node's own `available`, so the world cannot say anything the findings do
 * not. This file decides positions only, which is why it is pure and tested:
 * where a box goes on a screen is not a question about custody.
 */

/** Things that sit on a plinth: everything with a physical form. */
const PHYSICAL: ReadonlySet<GraphNodeKind> = new Set([
  'device',
  'backup',
  'share',
  'passphrase',
  'pin',
  'config',
])

export const CELL_W = 1.25
export const CELL_D = 1.1
const PER_ROW = 3
const PLINTH_PAD = 0.35
/** Room at the front of a plinth for its name. */
const PLINTH_FRONT = 0.55
const PLACE_GAP = 0.7
const REGION_PAD = 0.45
const REGION_GAP = 1.6
const REGIONS_PER_ROW_WIDTH = 18
const WALLET_GAP = 2.2
const PERSON_GAP = 1.8
const KEY_GAP = 1.1

export interface Rect {
  x: number
  z: number
  w: number
  d: number
}

export interface WorldRegion extends Rect {
  id: string
  /** The disaster group, or null for a place that fails on its own. */
  name: string | null
}

export interface WorldPlace extends Rect {
  id: string
  node: GraphNode
  regionId: string
}

export interface WorldThing {
  id: string
  node: GraphNode
  x: number
  z: number
  placeId: string | null
  /** Which key this is a form of, as an index into the plan's keys, for its colour. */
  keyIndex: number | null
  keyLabels: string[]
}

/**
 * A key, floating above where its forms are kept. A key is not a thing in a
 * room: it is what a device and a backup are both forms of, and drawing it in
 * the air between the wallets and the plinths is what turns a wallet's lines
 * into a chain of two short steps rather than a dozen long ones.
 */
export interface WorldKey {
  id: string
  node: GraphNode
  x: number
  z: number
  keyIndex: number
}

export interface WorldWallet {
  id: string
  node: GraphNode
  x: number
  z: number
}

export interface WorldPerson {
  id: string
  node: GraphNode
  x: number
  z: number
}

export interface WorldLink {
  id: string
  from: string
  to: string
  /**
   * A wallet needing a key, a key existing as a thing, a wallet needing its
   * written configuration, or a person who can open a place.
   */
  kind: 'key' | 'form' | 'config' | 'opens'
  live: boolean
  keyIndex: number | null
  label: string | null
}

export interface WorldLayout {
  regions: WorldRegion[]
  places: WorldPlace[]
  things: WorldThing[]
  keys: WorldKey[]
  wallets: WorldWallet[]
  people: WorldPerson[]
  links: WorldLink[]
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }
}

/**
 * @param groupOf the disaster group a place node belongs to, or null.
 */
export function layoutWorld(
  graph: PlanGraph,
  groupOf: (place: GraphNode) => string | null
): WorldLayout {
  const byId = new Map(graph.nodes.map((node) => [node.id, node]))
  const out = (id: string, kind: string) =>
    graph.edges.filter((edge) => edge.from === id && edge.kind === kind)

  // Each key's index, in the order the graph meets them, for a stable colour.
  const keys = graph.nodes.filter((node) => node.kind === 'key')
  const keyIndex = new Map(keys.map((key, index) => [key.id, index]))

  // Which keys each physical thing is a form of.
  const heldBy = new Map<string, GraphNode[]>()
  for (const edge of graph.edges) {
    if (edge.kind !== 'holds') continue
    const key = byId.get(edge.from)
    if (!key) continue
    heldBy.set(edge.to, [...(heldBy.get(edge.to) ?? []), key])
  }

  // What stands where.
  const placeOf = new Map<string, string>()
  for (const edge of graph.edges) {
    if (edge.kind === 'kept-at') placeOf.set(edge.from, edge.to)
  }
  const physical = graph.nodes.filter((node) => PHYSICAL.has(node.kind))
  const places = graph.nodes.filter((node) => node.kind === 'place')
  const contents = new Map<string | null, GraphNode[]>()
  for (const thing of physical) {
    const at = placeOf.get(thing.id) ?? null
    contents.set(at, [...(contents.get(at) ?? []), thing])
  }

  // Places grouped by what fails together, in the order the graph lists them.
  type Group = { name: string | null; places: (GraphNode | null)[] }
  const groups: Group[] = []
  for (const place of places) {
    const name = groupOf(place)
    const existing = name ? groups.find((group) => group.name === name) : undefined
    if (existing) existing.places.push(place)
    else groups.push({ name, places: [place] })
  }
  // Things whose place is not recorded stand together on a plinth of their own.
  if (contents.has(null)) groups.push({ name: null, places: [null] })

  const size = (count: number) => {
    const cols = Math.max(1, Math.min(PER_ROW, count))
    const rows = Math.max(1, Math.ceil(count / PER_ROW))
    return { w: cols * CELL_W + PLINTH_PAD * 2, d: rows * CELL_D + PLINTH_PAD + PLINTH_FRONT }
  }

  const regions: WorldRegion[] = []
  const placed: WorldPlace[] = []
  const things: WorldThing[] = []

  // Regions in rows, left to right, wrapping when a row gets too wide.
  let cursorX = 0
  let cursorZ = 0
  let rowDepth = 0
  for (const [groupIndex, group] of groups.entries()) {
    const sizes = group.places.map((place) => size(contents.get(place?.id ?? null)?.length ?? 0))
    const innerW = sizes.reduce((sum, entry) => sum + entry.w, 0) + PLACE_GAP * (sizes.length - 1)
    const innerD = Math.max(...sizes.map((entry) => entry.d))
    const w = innerW + REGION_PAD * 2
    const d = innerD + REGION_PAD * 2
    if (cursorX > 0 && cursorX + w > REGIONS_PER_ROW_WIDTH) {
      cursorX = 0
      cursorZ -= rowDepth + REGION_GAP
      rowDepth = 0
    }
    const regionId = `region:${groupIndex}`
    regions.push({ id: regionId, name: group.name, x: cursorX + w / 2, z: cursorZ - d / 2, w, d })

    let px = cursorX + REGION_PAD
    for (const [index, place] of group.places.entries()) {
      const { w: pw, d: pd } = sizes[index]
      const centreX = px + pw / 2
      // Aligned to the front of the region, so every name sits on one line.
      const front = cursorZ - REGION_PAD
      const centreZ = front - pd / 2
      const id = place?.id ?? 'place:unplaced'
      if (place) placed.push({ id, node: place, regionId, x: centreX, z: centreZ, w: pw, d: pd })
      else
        placed.push({
          id,
          node: {
            id,
            kind: 'place',
            label: 'Place not recorded',
            detail: null,
            ref: null,
            layer: 4,
            available: true,
            blocker: null,
          },
          regionId,
          x: centreX,
          z: centreZ,
          w: pw,
          d: pd,
        })

      const inside = contents.get(place?.id ?? null) ?? []
      const cols = Math.max(1, Math.min(PER_ROW, inside.length))
      for (const [slot, thing] of inside.entries()) {
        const col = slot % PER_ROW
        const row = Math.floor(slot / PER_ROW)
        const held = heldBy.get(thing.id) ?? []
        things.push({
          id: thing.id,
          node: thing,
          placeId: id,
          // Centred across the plinth, rows running back from the name.
          x: centreX + (col - (cols - 1) / 2) * CELL_W,
          z: front - PLINTH_FRONT - CELL_D / 2 - row * CELL_D,
          keyIndex: held.length > 0 ? (keyIndex.get(held[0].id) ?? null) : null,
          keyLabels: held.map((key) => key.label),
        })
      }
      px += pw + PLACE_GAP
    }
    cursorX += w + REGION_GAP
    rowDepth = Math.max(rowDepth, d)
  }

  const placesMinX = Math.min(0, ...regions.map((region) => region.x - region.w / 2))
  const placesMaxX = Math.max(0, ...regions.map((region) => region.x + region.w / 2))
  const placesMinZ = Math.min(0, ...regions.map((region) => region.z - region.d / 2))
  const centre = (placesMinX + placesMaxX) / 2

  // The wallets stand in front, the people behind, both centred on the places.
  const walletNodes = graph.nodes.filter((node) => node.kind === 'wallet')
  const wallets: WorldWallet[] = walletNodes.map((node, index) => ({
    id: node.id,
    node,
    x: centre + (index - (walletNodes.length - 1) / 2) * WALLET_GAP,
    z: 2.6,
  }))
  const personNodes = graph.nodes.filter((node) => node.kind === 'person')
  const people: WorldPerson[] = personNodes.map((node, index) => ({
    id: node.id,
    node,
    x: centre + (index - (personNodes.length - 1) / 2) * PERSON_GAP,
    z: placesMinZ - 2.2,
  }))

  // Each key in the air above the middle of its forms; a key with no form in
  // the plan, held by somebody else or not yet described, floats over the
  // front, between the wallets and the places.
  const worldKeys: WorldKey[] = keys.map((key, index) => {
    const forms = things.filter((thing) =>
      graph.edges.some(
        (edge) => edge.kind === 'holds' && edge.from === key.id && edge.to === thing.id
      )
    )
    return forms.length > 0
      ? {
          id: key.id,
          node: key,
          keyIndex: index,
          x: forms.reduce((sum, thing) => sum + thing.x, 0) / forms.length,
          z: forms.reduce((sum, thing) => sum + thing.z, 0) / forms.length,
        }
      : { id: key.id, node: key, keyIndex: index, x: centre, z: 1.4 }
  })
  // Keys whose forms share a middle would hang on top of each other.
  worldKeys.sort((a, b) => a.x - b.x)
  for (let index = 1; index < worldKeys.length; index++) {
    const previous = worldKeys[index - 1]
    const key = worldKeys[index]
    if (Math.abs(key.z - previous.z) < 0.9 && key.x - previous.x < KEY_GAP)
      key.x = previous.x + KEY_GAP
  }

  const links: WorldLink[] = []
  const keyIds = new Set(worldKeys.map((key) => key.id))
  const thingIds = new Set(things.map((thing) => thing.id))
  for (const wallet of graph.nodes.filter((node) => node.kind === 'wallet')) {
    const needed = new Set<string>()
    const configs = new Set<string>()
    const walk = (id: string, depth: number) => {
      if (depth > 3) return
      for (const edge of out(id, 'needs')) {
        if (keyIds.has(edge.to)) needed.add(edge.to)
        else if (thingIds.has(edge.to)) configs.add(edge.to)
        else walk(edge.to, depth + 1)
      }
    }
    walk(wallet.id, 0)
    for (const keyId of needed) {
      const key = byId.get(keyId)!
      links.push({
        id: `${wallet.id}>${keyId}`,
        from: wallet.id,
        to: keyId,
        kind: 'key',
        live: key.available,
        keyIndex: keyIndex.get(keyId) ?? null,
        label: key.label,
      })
    }
    for (const configId of configs) {
      links.push({
        id: `${wallet.id}>${configId}`,
        from: wallet.id,
        to: configId,
        kind: 'config',
        live: byId.get(configId)!.available,
        keyIndex: null,
        label: null,
      })
    }
  }
  for (const edge of graph.edges) {
    if (edge.kind !== 'holds' || !keyIds.has(edge.from) || !thingIds.has(edge.to)) continue
    links.push({
      id: edge.id,
      from: edge.from,
      to: edge.to,
      kind: 'form',
      live: byId.get(edge.to)!.available,
      keyIndex: keyIndex.get(edge.from) ?? null,
      label: null,
    })
  }
  for (const edge of graph.edges) {
    if (edge.kind !== 'opens') continue
    const person = graph.nodes.find((node) => node.id === edge.to && node.kind === 'person')
    if (!person) continue
    links.push({
      id: edge.id,
      from: person.id,
      to: edge.from,
      kind: 'opens',
      live: edge.live,
      keyIndex: null,
      label: edge.label,
    })
  }

  const xs = [
    ...regions.flatMap((region) => [region.x - region.w / 2, region.x + region.w / 2]),
    ...wallets.map((wallet) => wallet.x),
    ...people.map((person) => person.x),
  ]
  const zs = [
    ...regions.flatMap((region) => [region.z - region.d / 2, region.z + region.d / 2]),
    ...wallets.map((wallet) => wallet.z),
    ...people.map((person) => person.z),
  ]
  return {
    regions,
    places: placed,
    things,
    keys: worldKeys,
    wallets,
    people,
    links,
    bounds: {
      minX: Math.min(...xs, 0) - 0.8,
      maxX: Math.max(...xs, 0) + 0.8,
      minZ: Math.min(...zs, 0) - 0.8,
      maxZ: Math.max(...zs, 0) + 0.8,
    },
  }
}

/**
 * Distinct hues for keys, none of them a verdict's: a key that is a form of
 * red would read as a key that failed.
 */
export const KEY_HUES = [
  '#60a5fa',
  '#a78bfa',
  '#2dd4bf',
  '#f0abfc',
  '#38bdf8',
  '#c4b5fd',
  '#5eead4',
  '#93c5fd',
]
