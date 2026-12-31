'use client'

import { useEffect, useMemo, useRef, useState, type MutableRefObject } from 'react'
import { Canvas, useFrame, useThree } from '@react-three/fiber'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js'
import type { GraphNode, Plan, PlanGraph, Verdict } from '@outlive/core'
import { KEY_HUES, layoutWorld, type WorldLayout } from '@/lib/world-layout.ts'
import { VERDICT } from '@/lib/verdict.ts'
import { cn } from '@/lib/cn.ts'
import { usePalette, type Palette } from './palette.ts'
import {
  Arc,
  Ground,
  KEY_Y,
  KeyToken,
  PLINTH_H,
  Person,
  Plinth,
  REGION_H,
  RegionBase,
  THING_HEIGHT,
  TOP,
  Thing,
  Vault,
  type Look,
  type ThingShape,
} from './objects.tsx'

export interface WorldProps {
  plan: Plan
  graph: PlanGraph
  /** Each wallet's verdict in this world, from the one verdict table. */
  verdicts?: ReadonlyMap<string, Verdict>
  /** Plan ids the reader has taken away. */
  marked?: ReadonlySet<string>
  selectedId?: string | null
  /** A press on a place, a thing, a person or a wallet, by graph node id. */
  onSelectNode?: (id: string) => void
  /** How a wheel over the world behaves: zoom it, or leave the page to scroll. */
  wheel?: 'zoom' | 'page'
  /** Light moving along what holds. Off for reduced motion. */
  flow?: boolean
  /**
   * Pixels at the top and bottom of the canvas that something laid over it
   * covers, so the plan is framed in the part that can be seen rather than
   * behind a card.
   */
  inset?: { top: number; bottom: number }
  className?: string
  label: string
}

const shapeOf = (node: GraphNode): ThingShape => {
  if (node.kind === 'device') return 'device'
  if (node.kind === 'config') return 'config'
  if (node.kind === 'key') return 'key'
  if (node.kind === 'backup')
    return /steel|metal|titanium/i.test(node.detail ?? '') ? 'steel' : 'paper'
  return 'token'
}

/** The engine's answer for one node in this world, as a look. */
function lookOf(
  node: GraphNode,
  adversary: boolean,
  marked: ReadonlySet<string> | undefined
): Look {
  if (node.ref && marked?.has(node.ref.id)) return 'removed'
  if (node.kind === 'config' && marked?.has(node.id.slice(node.id.indexOf(':') + 1)))
    return 'removed'
  if (adversary) return node.available ? 'taken' : 'normal'
  return node.available ? 'normal' : 'lost'
}

interface Anchor {
  id: string
  position: [number, number, number]
  kind: 'region' | 'place' | 'thing' | 'key' | 'wallet' | 'person'
}

export default function World({
  plan,
  graph,
  verdicts,
  marked,
  selectedId,
  onSelectNode,
  wheel = 'page',
  flow = true,
  inset,
  className,
  label,
}: WorldProps) {
  const palette = usePalette()
  // In a narrow space the names of things would sit on top of each other:
  // the places, keys and wallets keep theirs, and a thing names itself when
  // it is pointed at. Measured on the world, not the screen, because a world
  // in a side column is narrow on the widest screen.
  const [width, setWidth] = useState(0)
  const layout = useMemo(
    () =>
      layoutWorld(graph, (place) => {
        const location = plan.locations.find((entry) => entry.id === place.ref?.id)
        return location?.disasterGroup?.trim() || null
      }),
    [graph, plan.locations]
  )
  const adversary = graph.world.actor === 'adversary'
  const [hovered, setHovered] = useState<string | null>(null)
  const labels = useRef(new Map<string, HTMLElement>())

  const verdictOf = (wallet: GraphNode): Verdict =>
    verdicts?.get(wallet.ref?.id ?? '') ??
    (adversary ? (wallet.available ? 'exposed' : 'safe') : wallet.available ? 'safe' : 'lost')

  const heightOf = (id: string) => {
    const thing = layout.things.find((entry) => entry.id === id)
    if (!thing) return TOP + 0.4
    const shape = shapeOf(thing.node)
    return TOP + THING_HEIGHT[shape] + (shape === 'key' ? 0.35 : 0) + 0.04
  }
  const positionOf = (id: string): [number, number, number] | null => {
    const thing = layout.things.find((entry) => entry.id === id)
    if (thing) return [thing.x, heightOf(id), thing.z]
    const key = layout.keys.find((entry) => entry.id === id)
    if (key) return [key.x, KEY_Y, key.z]
    const place = layout.places.find((entry) => entry.id === id)
    if (place) return [place.x, TOP + 0.02, place.z + place.d / 2 - 0.15]
    const wallet = layout.wallets.find((entry) => entry.id === id)
    if (wallet) return [wallet.x, 1.14, wallet.z]
    const person = layout.people.find((entry) => entry.id === id)
    if (person) return [person.x, 1.15, person.z]
    return null
  }

  const anchors: Anchor[] = [
    ...layout.regions
      .filter((region) => region.name)
      .map((region) => ({
        id: region.id,
        kind: 'region' as const,
        position: [region.x - region.w / 2 + 0.3, REGION_H, region.z + region.d / 2] as [
          number,
          number,
          number,
        ],
      })),
    ...layout.places.map((place) => ({
      id: place.id,
      kind: 'place' as const,
      // On the plinth's front face, where nothing standing on it can cover it.
      position: [place.x, REGION_H + PLINTH_H * 0.5, place.z + place.d / 2 + 0.01] as [
        number,
        number,
        number,
      ],
    })),
    ...layout.things.map((thing) => ({
      id: thing.id,
      kind: 'thing' as const,
      position: [thing.x, heightOf(thing.id) + 0.12, thing.z] as [number, number, number],
    })),
    ...layout.keys.map((key) => ({
      id: key.id,
      kind: 'key' as const,
      position: [key.x, KEY_Y + 0.32, key.z] as [number, number, number],
    })),
    ...layout.wallets.map((wallet) => ({
      id: wallet.id,
      kind: 'wallet' as const,
      position: [wallet.x, 0, wallet.z + 0.5] as [number, number, number],
    })),
    ...layout.people.map((person) => ({
      id: person.id,
      kind: 'person' as const,
      position: [person.x, 1.45, person.z] as [number, number, number],
    })),
  ]

  // Pointing at a safe lights its own chain, its keys and the forms they
  // exist as, and fades every other line: which of a dozen lines belong to
  // one wallet is the question a pointer at a wallet is asking.
  const chain = useMemo(() => {
    if (!hovered?.startsWith('wallet:')) return null
    const mine = layout.links.filter((link) => link.from === hovered)
    const keys = new Set(mine.filter((link) => link.kind === 'key').map((link) => link.to))
    return new Set([
      ...mine.map((link) => link.id),
      ...layout.links
        .filter((link) => link.kind === 'form' && keys.has(link.from))
        .map((link) => link.id),
    ])
  }, [hovered, layout.links])

  const pick = (id: string) => ({
    id,
    hovered: hovered === id || selectedId === id,
    onHover: setHovered,
    onPick: onSelectNode,
  })

  const container = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const element = container.current
    if (!element || typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width))
    observer.observe(element)
    return () => observer.disconnect()
  }, [])
  const compact = width > 0 && width < 700
  // A wheel over the world scrolls the page unless the world owns the screen
  // or a modifier is held: a picture that swallows the page's scroll is a
  // trap on the way to the rest of it.
  useEffect(() => {
    const element = container.current
    if (!element || wheel === 'zoom') return
    const stop = (event: WheelEvent) => {
      if (!event.ctrlKey && !event.metaKey) event.stopPropagation()
    }
    element.addEventListener('wheel', stop, { capture: true })
    return () => element.removeEventListener('wheel', stop, { capture: true })
  }, [wheel])

  const hoveredNode =
    hovered === null
      ? null
      : ([...layout.things, ...layout.places, ...layout.wallets, ...layout.people].find(
          (entry) => entry.id === hovered
        )?.node ?? null)

  return (
    <div
      ref={container}
      role="img"
      aria-label={label}
      className={cn('relative isolate overflow-hidden', className)}
      style={{ background: palette.canvas }}
    >
      <Canvas
        shadows="soft"
        dpr={[1, 2]}
        frameloop="demand"
        camera={{ fov: 32, near: 0.1, far: 400, position: [0, 14, 18] }}
        gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
        onPointerMissed={() => setHovered(null)}
        aria-hidden
      >
        <color attach="background" args={[palette.canvas]} />
        <SceneLight palette={palette} layout={layout} />
        <Rig
          layout={layout}
          haze={palette.canvas}
          insetTop={inset?.top ?? 0}
          insetBottom={inset?.bottom ?? 0}
        />
        <Ground
          palette={palette}
          size={Math.max(60, (layout.bounds.maxX - layout.bounds.minX) * 3)}
        />
        {layout.regions.map((region) => (
          <RegionBase
            key={region.id}
            x={region.x}
            z={region.z}
            w={region.w}
            d={region.d}
            palette={palette}
            shared={region.name !== null}
          />
        ))}
        {layout.places.map((place) => (
          <Plinth
            key={place.id}
            x={place.x}
            z={place.z}
            w={place.w}
            d={place.d}
            look={lookOf(place.node, adversary, marked)}
            palette={palette}
            {...pick(place.id)}
          />
        ))}
        {layout.things.map((thing) => (
          <Thing
            key={thing.id}
            x={thing.x}
            z={thing.z}
            shape={shapeOf(thing.node)}
            hue={
              thing.keyIndex === null ? palette.muted : KEY_HUES[thing.keyIndex % KEY_HUES.length]
            }
            look={lookOf(thing.node, adversary, marked)}
            palette={palette}
            {...pick(thing.id)}
          />
        ))}
        {layout.keys.map((key) => (
          <KeyToken
            key={key.id}
            x={key.x}
            z={key.z}
            hue={KEY_HUES[key.keyIndex % KEY_HUES.length]}
            look={lookOf(key.node, adversary, marked)}
            palette={palette}
            {...pick(key.id)}
          />
        ))}
        {layout.wallets.map((wallet) => (
          <Vault
            key={wallet.id}
            x={wallet.x}
            z={wallet.z}
            verdict={verdictOf(wallet.node)}
            palette={palette}
            dim={false}
            {...pick(wallet.id)}
          />
        ))}
        {layout.people.map((person) => (
          <Person
            key={person.id}
            x={person.x}
            z={person.z}
            look={lookOf(person.node, adversary, marked)}
            palette={palette}
            {...pick(person.id)}
          />
        ))}
        {layout.links.map((link) => {
          const a = positionOf(link.from)
          const b = positionOf(link.to)
          if (!a || !b) return null
          return (
            <Arc
              key={link.id}
              // Drawn from what is depended on to what depends on it, so the
              // light runs towards the wallet.
              from={b}
              to={a}
              colour={
                link.kind === 'opens'
                  ? palette.muted
                  : link.kind === 'config'
                    ? palette.body
                    : KEY_HUES[(link.keyIndex ?? 0) % KEY_HUES.length]
              }
              live={link.live && !adversary}
              flow={flow && link.kind !== 'opens'}
              thin={link.kind === 'opens' || link.kind === 'form'}
              rise={link.kind === 'form' ? 0 : link.kind === 'opens' ? 0.25 : 0.18}
              faded={chain !== null && !chain.has(link.id)}
              palette={palette}
            />
          )
        })}
        <Labels anchors={anchors} elements={labels} />
      </Canvas>

      {/* Names, as text on the page rather than pixels in the picture, so they
          stay sharp at any zoom and in any language the browser renders. */}
      <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden>
        {anchors
          .filter(
            (anchor) =>
              !compact ||
              anchor.kind === 'place' ||
              anchor.kind === 'key' ||
              anchor.kind === 'wallet'
          )
          .map((anchor) => (
            <div
              key={anchor.id}
              ref={(element) => {
                if (element) labels.current.set(anchor.id, element)
                else labels.current.delete(anchor.id)
              }}
              className="world-label absolute left-0 top-0 will-change-transform"
              style={{ visibility: 'hidden' }}
            >
              <AnchorText
                anchor={anchor}
                layout={layout}
                verdictOf={verdictOf}
                adversary={adversary}
                marked={marked}
              />
            </div>
          ))}
      </div>

      {hoveredNode && onSelectNode ? (
        <p className="pointer-events-none absolute bottom-2 left-2 rounded-[var(--radius-control)] border border-line bg-surface/95 px-2.5 py-1.5 text-xs text-body shadow-[var(--elev-2)]">
          <span className="font-semibold text-strong">{hoveredNode.label}</span>
          {hoveredNode.blocker ? (
            <span className="text-muted"> · {hoveredNode.blocker}</span>
          ) : null}
          <span className="text-faint">
            {' '}
            ·{' '}
            {hoveredNode.kind === 'wallet'
              ? 'click to see why'
              : marked?.has(hoveredNode.ref?.id ?? '')
                ? 'click to put it back'
                : 'click to take it away'}
          </span>
        </p>
      ) : null}
    </div>
  )
}

function AnchorText({
  anchor,
  layout,
  verdictOf,
  adversary,
  marked,
}: {
  anchor: Anchor
  layout: WorldLayout
  verdictOf: (wallet: GraphNode) => Verdict
  adversary: boolean
  marked: ReadonlySet<string> | undefined
}) {
  if (anchor.kind === 'region') {
    const region = layout.regions.find((entry) => entry.id === anchor.id)!
    return <span className="world-tag eyebrow block -translate-y-1">{region.name}</span>
  }
  if (anchor.kind === 'key') {
    const key = layout.keys.find((entry) => entry.id === anchor.id)!
    const look = lookOf(key.node, adversary, marked)
    return (
      <span
        className={cn(
          'world-tag block -translate-x-1/2 -translate-y-full whitespace-nowrap text-[0.75rem] font-semibold',
          look === 'normal' ? 'text-strong' : look === 'taken' ? 'text-critical' : 'text-faint'
        )}
      >
        {key.node.label}
      </span>
    )
  }
  if (anchor.kind === 'place') {
    const place = layout.places.find((entry) => entry.id === anchor.id)!
    const look = lookOf(place.node, adversary, marked)
    return (
      <span className="block -translate-x-1/2 text-center">
        <span
          className={cn(
            'world-tag block text-[0.8125rem] font-semibold text-strong',
            (look === 'lost' || look === 'removed') &&
              'line-through decoration-critical decoration-2'
          )}
        >
          {place.node.label}
        </span>
        {place.node.detail ? (
          <span className="world-tag world-detail block text-[0.6875rem] text-muted">
            {place.node.detail}
          </span>
        ) : null}
      </span>
    )
  }
  if (anchor.kind === 'thing') {
    const thing = layout.things.find((entry) => entry.id === anchor.id)!
    const look = lookOf(thing.node, adversary, marked)
    return (
      <span className="block -translate-x-1/2 -translate-y-full text-center">
        <span
          className={cn(
            'world-tag block whitespace-nowrap text-[0.6875rem] font-medium',
            look === 'normal' ? 'text-strong' : look === 'taken' ? 'text-critical' : 'text-faint'
          )}
        >
          {thing.node.kind === 'config' ? 'Descriptor' : thing.node.label}
        </span>
      </span>
    )
  }
  if (anchor.kind === 'wallet') {
    const wallet = layout.wallets.find((entry) => entry.id === anchor.id)!
    const verdict = verdictOf(wallet.node)
    const style = VERDICT[verdict]
    const Icon = style.icon
    return (
      <span className="block -translate-x-1/2 text-center">
        <span className="world-tag block text-sm font-semibold text-strong">
          {wallet.node.label}
        </span>
        <span
          className={cn(
            'world-tag world-chip mt-0.5 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[0.6875rem] font-medium text-strong',
            style.cell
          )}
        >
          <Icon className={cn('size-3', style.ink)} strokeWidth={2.5} />
          <span className="world-verdict">{style.label}</span>
        </span>
      </span>
    )
  }
  const person = layout.people.find((entry) => entry.id === anchor.id)!
  return (
    <span className="block -translate-x-1/2 -translate-y-full text-center">
      <span className="world-tag block whitespace-nowrap text-[0.75rem] font-medium text-body">
        {person.node.label}
      </span>
    </span>
  )
}

/** Projects every label's anchor to the screen, each frame, without React. */
// Which name gives way when two land on each other: a wallet's name and
// verdict are the answer, a place's name is where things are, and the rest
// name themselves when pointed at.
const RANK: Record<Anchor['kind'], number> = {
  wallet: 0,
  place: 1,
  key: 2,
  person: 3,
  region: 4,
  thing: 5,
}

interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * Where a name's words are, in the world's own pixels, with its anchor at
 * (x, y): every piece of text in it, together. Measured from the name's own
 * corner, so the answer does not wait on the browser applying the position
 * just given to it.
 */
function boxOf(element: HTMLElement, x: number, y: number): Box {
  const origin = element.getBoundingClientRect()
  const box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const tag of element.querySelectorAll('.world-tag')) {
    const rect = tag.getBoundingClientRect()
    // A line let go of measures nothing.
    if (rect.width === 0 && rect.height === 0) continue
    box.left = Math.min(box.left, x + rect.left - origin.left)
    box.right = Math.max(box.right, x + rect.right - origin.left)
    box.top = Math.min(box.top, y + rect.top - origin.top)
    box.bottom = Math.max(box.bottom, y + rect.bottom - origin.top)
  }
  return box
}

const overlaps = (a: Box, b: Box, drop: number) =>
  a.left < b.right && a.right > b.left && a.top + drop < b.bottom && a.bottom + drop > b.top

function Labels({
  anchors,
  elements,
}: {
  anchors: Anchor[]
  elements: MutableRefObject<Map<string, HTMLElement>>
}) {
  const { camera, size } = useThree()
  const point = useMemo(() => new THREE.Vector3(), [])
  useFrame(() => {
    const shown: { anchor: Anchor; element: HTMLElement; x: number; y: number }[] = []
    for (const anchor of anchors) {
      const element = elements.current.get(anchor.id)
      if (!element) continue
      point.set(...anchor.position).project(camera)
      if (point.z > 1 || Math.abs(point.x) > 1.2 || Math.abs(point.y) > 1.2) {
        element.style.visibility = 'hidden'
        continue
      }
      const x = ((point.x + 1) / 2) * size.width
      const y = ((1 - point.y) / 2) * size.height
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`
      shown.push({ anchor, element, x, y })
    }
    // Wallets close together keep their names and say their verdicts as
    // the glyph alone, which is a shape and not only a colour.
    const wallets = shown.filter((entry) => entry.anchor.kind === 'wallet')
    for (const wallet of wallets) wallet.element.classList.remove('tight')
    const full = wallets.map((wallet) => boxOf(wallet.element, wallet.x, wallet.y))
    const crowded = full.some((a, i) => full.some((b, j) => j > i && overlaps(a, b, 0)))
    for (const wallet of wallets) wallet.element.classList.toggle('tight', crowded)

    // Then any name that lands on one already placed. A place first lets go
    // of its second line, how far away it is, and stays by its plinth; a
    // wallet's or a place's name that still lands on one steps down until
    // it clears, since both are needed; any other stays hidden until the
    // camera moves it clear.
    shown.sort((a, b) => RANK[a.anchor.kind] - RANK[b.anchor.kind] || a.x - b.x)
    const placed: Box[] = []
    for (const { anchor, element, x, y } of shown) {
      if (anchor.kind === 'place') element.classList.remove('brief')
      let box = boxOf(element, x, y)
      let drop = 0
      let hidden = false
      for (let pass = 0; pass < 4; pass++) {
        const hit = placed.find((other) => overlaps(box, other, drop))
        if (!hit) break
        if (RANK[anchor.kind] > RANK.place) {
          hidden = true
          break
        }
        if (anchor.kind === 'place' && !element.classList.contains('brief')) {
          element.classList.add('brief')
          box = boxOf(element, x, y)
          continue
        }
        drop = hit.bottom - box.top + 2
      }
      if (hidden) {
        element.style.visibility = 'hidden'
        continue
      }
      if (drop) {
        element.style.transform = `translate3d(${x.toFixed(1)}px, ${(y + drop).toFixed(1)}px, 0)`
      }
      element.style.visibility = 'visible'
      placed.push({ ...box, top: box.top + drop, bottom: box.bottom + drop })
    }
  })
  return null
}

function SceneLight({ palette, layout }: { palette: Palette; layout: WorldLayout }) {
  const { gl, scene } = useThree()
  // Reflections from a room built in code, so the steel looks like steel and
  // nothing is fetched to light it.
  useEffect(() => {
    const generator = new THREE.PMREMGenerator(gl)
    const room = new RoomEnvironment()
    const texture = generator.fromScene(room, 0.04).texture
    scene.environment = texture
    scene.environmentIntensity = palette.dark ? 0.32 : 0.55
    return () => {
      scene.environment = null
      texture.dispose()
      generator.dispose()
      room.dispose?.()
    }
  }, [gl, scene, palette.dark])
  const { minX, maxX, minZ, maxZ } = layout.bounds
  const cx = (minX + maxX) / 2
  const cz = (minZ + maxZ) / 2
  const span = Math.max(maxX - minX, maxZ - minZ)
  return (
    <>
      <hemisphereLight
        args={[
          palette.dark ? '#dcebe7' : '#ffffff',
          palette.dark ? '#0c1315' : '#dfe2dc',
          palette.dark ? 0.9 : 1.0,
        ]}
      />
      {/* A cool light from behind and to the right, so every edge facing away
          from the key light still has a shape. */}
      <directionalLight
        position={[cx + span * 0.6, span * 0.5, cz - span * 0.8]}
        intensity={palette.dark ? 0.7 : 0.5}
        color={palette.dark ? '#b4ebe2' : '#ffffff'}
      />
      <directionalLight
        position={[cx - span * 0.35, span * 0.9, cz + span * 0.55]}
        intensity={palette.dark ? 1.6 : 1.9}
        castShadow
        shadow-mapSize={[2048, 2048]}
        shadow-bias={-0.0004}
        shadow-normalBias={0.02}
        shadow-camera-left={-span}
        shadow-camera-right={span}
        shadow-camera-top={span}
        shadow-camera-bottom={-span}
        shadow-camera-far={span * 4}
        shadow-radius={4}
      >
        <object3D attach="target" position={[cx, 0, cz]} />
      </directionalLight>
    </>
  )
}

/** Looking down at about thirty five degrees, a little from the left. */
const POLAR = 0.96
const AZIMUTH = -0.32
/** How much of the frame the plan fills, leaving room for its names. */
const FILL = 0.9

/**
 * The camera: framed on the whole plan from the front and above, turned with a
 * drag, panned with a right drag, zoomed with a pinch or a modified wheel.
 */
function Rig({
  layout,
  haze,
  insetTop,
  insetBottom,
}: {
  layout: WorldLayout
  haze: string
  insetTop: number
  insetBottom: number
}) {
  const { camera, gl, scene, size, invalidate } = useThree()
  const controls = useRef<OrbitControls | null>(null)

  useEffect(() => {
    const orbit = new OrbitControls(camera, gl.domElement)
    orbit.enableDamping = true
    orbit.dampingFactor = 0.12
    orbit.minPolarAngle = 0.12
    orbit.maxPolarAngle = 1.32
    orbit.screenSpacePanning = false
    orbit.zoomToCursor = true
    orbit.addEventListener('change', () => invalidate())
    controls.current = orbit
    return () => orbit.dispose()
  }, [camera, gl, invalidate])

  // Framed on the plan whenever its extent or the canvas changes: every
  // corner, from the ground to the keys in the air, projected and fitted, so
  // nothing starts off the edge and nothing starts lost in empty floor.
  const { minX, maxX, minZ, maxZ } = layout.bounds
  useEffect(() => {
    const orbit = controls.current
    if (!orbit || !(camera instanceof THREE.PerspectiveCamera)) return
    camera.aspect = Math.max(0.3, size.width / Math.max(1, size.height))
    camera.updateProjectionMatrix()
    // The things themselves, at the heights they reach, rather than a box
    // around them whose top corners float over nothing.
    const corners: THREE.Vector3[] = [
      ...layout.regions.flatMap((r) =>
        [-1, 1].flatMap((sx) =>
          [-1, 1].map((sz) => new THREE.Vector3(r.x + (sx * r.w) / 2, 0, r.z + (sz * r.d) / 2))
        )
      ),
      ...layout.places.flatMap((p) =>
        [-1, 1].map((sx) => new THREE.Vector3(p.x + (sx * p.w) / 2, TOP + 0.9, p.z - p.d / 2))
      ),
      ...layout.keys.map((k) => new THREE.Vector3(k.x, KEY_Y + 0.6, k.z)),
      ...layout.wallets.flatMap((w) => [
        new THREE.Vector3(w.x - 0.6, 0, w.z + 1.1),
        new THREE.Vector3(w.x + 0.6, 1.3, w.z),
      ]),
      ...layout.people.map((p) => new THREE.Vector3(p.x, 1.7, p.z)),
    ]
    // The part of the canvas nothing covers, in the projection's terms (-1 at
    // the bottom, 1 at the top), with the same margin inside it as the whole
    // canvas would have had. A band too thin to read a plan in is ignored:
    // behind a card beats a plan too small to see.
    const height = Math.max(1, size.height)
    const usable = (height - insetTop - insetBottom) / height > 0.2
    const ceiling = usable ? 1 - (2 * insetTop) / height : 1
    const floor = usable ? -1 + (2 * insetBottom) / height : -1
    const margin = (1 - FILL) * ((ceiling - floor) / 2)
    // The wallets' names and verdicts hang below their safes as page text,
    // outside every corner measured here, so the bottom keeps room for them.
    const below = Math.max(margin, (2 * 44) / height)
    const middle = (ceiling + floor) / 2
    // A tall, narrow frame looks further down, so the plan's depth uses the
    // height it has instead of leaving it empty above and below. The frame
    // is the band the plan is fitted into, so a tall canvas whose middle is
    // all that shows is looked at as the short, wide strip it is.
    const portrait = (size.width / Math.max(1, size.height)) * (2 / (ceiling - floor)) < 1
    const direction = new THREE.Vector3().setFromSphericalCoords(
      1,
      portrait ? 0.62 : POLAR,
      portrait ? -0.12 : AZIMUTH
    )
    const target = new THREE.Vector3((minX + maxX) / 2, 0.9, (minZ + maxZ) / 2)
    const point = new THREE.Vector3()
    const extent = (distance: number) => {
      camera.position.copy(target).addScaledVector(direction, distance)
      camera.lookAt(target)
      camera.updateMatrixWorld()
      let left = Infinity
      let right = -Infinity
      let bottom = Infinity
      let top = -Infinity
      for (const corner of corners) {
        point.copy(corner).project(camera)
        left = Math.min(left, point.x)
        right = Math.max(right, point.x)
        bottom = Math.min(bottom, point.y)
        top = Math.max(top, point.y)
      }
      return { left, right, bottom, top }
    }
    // Where the camera looks, so the plan sits centred across and at the
    // middle of the band up and down at this distance. The camera always
    // looks at the middle of the canvas, so a band above or below it is
    // reached by looking past the plan; each step corrects for the last,
    // since moving what it looks at changes the perspective a little.
    const centre = new THREE.Vector3((minX + maxX) / 2, 0.9, (minZ + maxZ) / 2)
    const right = new THREE.Vector3()
    const up = new THREE.Vector3()
    const place = (distance: number) => {
      target.copy(centre)
      const halfH = distance * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2))
      const halfW = halfH * camera.aspect
      let box = extent(distance)
      for (let step = 0; step < 3; step++) {
        right.setFromMatrixColumn(camera.matrixWorld, 0)
        up.setFromMatrixColumn(camera.matrixWorld, 1)
        target.addScaledVector(right, ((box.left + box.right) / 2) * halfW)
        target.addScaledVector(up, ((box.bottom + box.top) / 2 - middle) * halfH)
        box = extent(distance)
      }
      return box
    }
    let near = 2
    let far = 400
    for (let step = 0; step < 30; step++) {
      const mid = (near + far) / 2
      const box = place(mid)
      const fits =
        box.left > -FILL &&
        box.right < FILL &&
        box.bottom > floor + below &&
        box.top < ceiling - margin
      if (fits) far = mid
      else near = mid
    }
    const distance = far
    place(distance)
    camera.position.copy(target).addScaledVector(direction, distance)
    orbit.target.copy(target)
    // The floor fades out past the plan, measured from where the camera
    // stands: a fog measured from the plan put a far camera inside it.
    scene.fog = new THREE.Fog(haze, distance * 1.05, distance * 2.6)
    orbit.minDistance = Math.max(2.5, distance * 0.2)
    orbit.maxDistance = distance * 2.2
    orbit.update()
    invalidate()
  }, [
    camera,
    scene,
    haze,
    layout,
    minX,
    maxX,
    minZ,
    maxZ,
    size.width,
    size.height,
    insetTop,
    insetBottom,
    invalidate,
  ])

  useFrame(() => {
    if (controls.current?.update()) invalidate()
  })
  return null
}
