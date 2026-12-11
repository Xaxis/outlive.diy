'use client'

import { useMemo, useRef, useState } from 'react'
import { useFrame, type ThreeEvent } from '@react-three/fiber'
import * as THREE from 'three'
import { RoundedBoxGeometry } from 'three/examples/jsm/geometries/RoundedBoxGeometry.js'
import type { Verdict } from '@outlive/core'
import type { Palette } from './palette.ts'

/** Heights, in world units. One unit is roughly a hand's width. */
export const REGION_H = 0.14
export const PLINTH_H = 0.32
export const TOP = REGION_H + PLINTH_H

/**
 * What the world says about one thing, decided by the engine and only drawn
 * here: standing as it is, out of reach, in somebody else's hands, or taken
 * away by the reader.
 */
export type Look = 'normal' | 'lost' | 'taken' | 'removed'

const box = (w: number, h: number, d: number, r = 0.06) =>
  new RoundedBoxGeometry(w, h, d, 3, Math.min(r, w / 2, h / 2, d / 2))

/** How far a lost thing sinks, and how much of its colour it keeps. */
const SINK = 0.22

const tmp = new THREE.Color()

/**
 * Moves a group and a set of materials towards where they should be, and
 * reports whether anything is still moving so a demand-driven canvas knows to
 * draw another frame.
 */
function useSettle(
  group: React.RefObject<THREE.Group | null>,
  material: React.RefObject<THREE.MeshStandardMaterial | null>,
  target: { y: number; opacity: number; colour: string; glow: string; strength: number }
) {
  useFrame((state, delta) => {
    let moving = false
    const g = group.current
    if (g) {
      const y = THREE.MathUtils.damp(g.position.y, target.y, 9, delta)
      const settled = Math.abs(y - target.y) <= 0.001
      g.position.y = settled ? target.y : y
      if (!settled) moving = true
    }
    const m = material.current
    if (m) {
      tmp.set(target.colour)
      const before = m.color.getHex()
      m.color.lerp(tmp, Math.min(1, delta * 8))
      if (m.color.getHex() !== before) moving = true
      const o = THREE.MathUtils.damp(m.opacity, target.opacity, 9, delta)
      if (Math.abs(o - target.opacity) > 0.005) moving = true
      m.opacity = o
      m.transparent = o < 0.999
      m.depthWrite = o > 0.6
      tmp.set(target.glow)
      m.emissive.lerp(tmp, Math.min(1, delta * 8))
      const e = THREE.MathUtils.damp(m.emissiveIntensity, target.strength, 9, delta)
      if (Math.abs(e - target.strength) > 0.005) moving = true
      m.emissiveIntensity = e
    }
    if (moving) state.invalidate()
  })
}

interface Pickable {
  id: string
  hovered: boolean
  onHover: (id: string | null) => void
  onPick?: (id: string) => void
}

/** Pointer handling every pickable object shares: a drag is not a click. */
function pickHandlers({ id, onHover, onPick }: Pickable) {
  if (!onPick) return {}
  return {
    onPointerOver: (event: ThreeEvent<PointerEvent>) => {
      event.stopPropagation()
      onHover(id)
      document.body.style.cursor = 'pointer'
    },
    onPointerOut: () => {
      onHover(null)
      document.body.style.cursor = ''
    },
    onClick: (event: ThreeEvent<MouseEvent>) => {
      if (event.delta > 6) return
      event.stopPropagation()
      onPick(id)
    },
  }
}

export function Ground({ palette, size }: { palette: Palette; size: number }) {
  const grid = useMemo(() => {
    const helper = new THREE.GridHelper(
      size,
      Math.round(size / 1.25),
      palette.lineStrong,
      palette.line
    )
    const material = helper.material as THREE.LineBasicMaterial
    material.transparent = true
    material.opacity = palette.dark ? 0.35 : 0.55
    return helper
  }, [palette, size])
  return (
    <group>
      <mesh rotation-x={-Math.PI / 2} receiveShadow>
        <planeGeometry args={[size, size]} />
        <meshStandardMaterial color={palette.sunken} roughness={1} metalness={0} />
      </mesh>
      <primitive object={grid} position-y={0.002} />
    </group>
  )
}

/** A base under places that fail together, raised a little off the ground. */
export function RegionBase({
  x,
  z,
  w,
  d,
  palette,
  shared,
}: {
  x: number
  z: number
  w: number
  d: number
  palette: Palette
  shared: boolean
}) {
  const geometry = useMemo(() => box(w, REGION_H, d, 0.12), [w, d])
  return (
    <mesh geometry={geometry} position={[x, REGION_H / 2, z]} receiveShadow castShadow>
      <meshStandardMaterial
        color={palette.dark ? (shared ? '#1a2729' : '#152123') : shared ? '#e2e5df' : '#ebede8'}
        roughness={0.92}
        metalness={0}
      />
    </mesh>
  )
}

export function Plinth({
  x,
  z,
  w,
  d,
  look,
  palette,
  ...pick
}: { x: number; z: number; w: number; d: number; look: Look; palette: Palette } & Pickable) {
  const group = useRef<THREE.Group>(null)
  const top = useRef<THREE.MeshStandardMaterial>(null)
  const geometry = useMemo(() => box(w, PLINTH_H, d, 0.1), [w, d])
  const colour =
    look === 'lost'
      ? palette.dark
        ? '#1d1618'
        : '#ecdfe0'
      : look === 'taken'
        ? palette.critical
        : palette.dark
          ? '#26363a'
          : '#ffffff'
  // The colour it starts in; later ones are eased to, never jumped to.
  const [initial] = useState(colour)
  useSettle(group, top, {
    y: look === 'lost' ? -SINK : 0,
    opacity: look === 'removed' ? 0.28 : 1,
    colour,
    glow: look === 'taken' ? palette.critical : palette.accent,
    strength: look === 'taken' ? 0.35 : pick.hovered ? 0.18 : 0,
  })
  return (
    <group ref={group}>
      <mesh
        geometry={geometry}
        position={[x, REGION_H + PLINTH_H / 2, z]}
        castShadow
        receiveShadow
        {...pickHandlers(pick)}
      >
        <meshStandardMaterial
          ref={top}
          color={initial}
          roughness={0.75}
          metalness={0.05}
          emissiveIntensity={0}
        />
      </mesh>
      {look === 'lost' || look === 'removed' ? (
        <Cross x={x} z={z} w={w} d={d} colour={palette.critical} />
      ) : null}
    </group>
  )
}

/** Two bars lying across a plinth that is gone, so its loss reads without colour. */
function Cross({
  x,
  z,
  w,
  d,
  colour,
}: {
  x: number
  z: number
  w: number
  d: number
  colour: string
}) {
  const length = Math.hypot(w, d) * 0.92
  const angle = Math.atan2(d, w)
  return (
    <group position={[x, TOP + 0.012, z]}>
      {[angle, -angle].map((a) => (
        <mesh key={a} rotation={[-Math.PI / 2, 0, a]}>
          <planeGeometry args={[length, 0.06]} />
          <meshBasicMaterial color={colour} transparent opacity={0.55} />
        </mesh>
      ))}
    </group>
  )
}

export type ThingShape = 'device' | 'steel' | 'paper' | 'config' | 'token' | 'key'

export const THING_HEIGHT: Record<ThingShape, number> = {
  device: 0.86,
  steel: 0.6,
  paper: 0.04,
  config: 0.04,
  token: 0.14,
  key: 0.42,
}

/**
 * One physical thing on a plinth, shaped like what it is: a signer stands up
 * with its screen lit in its key's colour, a steel plate stands brushed and
 * reflective, paper lies flat. The ring underneath is its key's colour too, so
 * two forms of one key read as a pair from across the room.
 */
export function Thing({
  x,
  z,
  shape,
  hue,
  look,
  palette,
  ...pick
}: {
  x: number
  z: number
  shape: ThingShape
  hue: string
  look: Look
  palette: Palette
} & Pickable) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.MeshStandardMaterial>(null)
  const geometry = useMemo(() => {
    switch (shape) {
      case 'device':
        return box(0.5, 0.86, 0.16, 0.07)
      case 'steel':
        return box(0.82, 0.6, 0.05, 0.03)
      case 'paper':
        return box(0.66, 0.02, 0.84, 0.01)
      case 'config':
        return box(0.66, 0.02, 0.84, 0.01)
      case 'token':
        return box(0.46, 0.14, 0.46, 0.07)
      case 'key':
        return box(0.6, 0.12, 0.24, 0.06)
    }
  }, [shape])
  const base =
    shape === 'device'
      ? palette.dark
        ? '#0f1318'
        : '#2a3039'
      : shape === 'steel'
        ? '#b9c0c9'
        : shape === 'paper'
          ? palette.dark
            ? '#efe8d8'
            : '#e4d6b4'
          : shape === 'config'
            ? palette.dark
              ? '#e6ecf5'
              : '#c9d6ea'
            : hue
  const colour =
    look === 'lost'
      ? palette.dark
        ? '#3a3f47'
        : '#c3c8cf'
      : look === 'taken'
        ? palette.critical
        : base
  const h = THING_HEIGHT[shape]
  const lift = shape === 'key' ? 0.35 : 0
  // The colour it starts in; later ones are eased to, never jumped to.
  const [initial] = useState(colour)
  useSettle(group, body, {
    y: look === 'lost' ? -SINK : 0,
    opacity: look === 'removed' ? 0.22 : look === 'lost' ? 0.75 : 1,
    colour,
    glow: look === 'taken' ? palette.critical : palette.accent,
    strength: look === 'taken' ? 0.45 : pick.hovered ? 0.25 : 0,
  })
  const standing = shape === 'device' || shape === 'steel'
  return (
    <group ref={group}>
      <group position={[x, TOP, z]}>
        {/* The key's colour, as a ring on the plinth under the thing. */}
        <mesh rotation-x={-Math.PI / 2} position-y={0.008}>
          <ringGeometry args={[0.42, 0.5, 40]} />
          <meshBasicMaterial
            color={look === 'lost' ? palette.lineStrong : hue}
            transparent
            opacity={look === 'removed' ? 0.25 : 0.9}
          />
        </mesh>
        <mesh
          geometry={geometry}
          position={[0, lift + h / 2 + 0.005, 0]}
          // A steel plate leans back against nothing, the way one is stored.
          rotation-x={shape === 'steel' ? -0.18 : 0}
          rotation-y={shape === 'paper' || shape === 'config' ? 0.12 : 0}
          castShadow
          receiveShadow={!standing}
          {...pickHandlers(pick)}
        >
          <meshStandardMaterial
            ref={body}
            color={initial}
            roughness={shape === 'steel' ? 0.32 : shape === 'device' ? 0.45 : 0.85}
            metalness={shape === 'steel' ? 0.9 : shape === 'device' ? 0.2 : 0}
            emissiveIntensity={0}
          />
        </mesh>
        {shape === 'device' ? (
          // The screen, lit in the key's colour while the device is in reach.
          <mesh position={[0, 0.56, 0.082]}>
            <planeGeometry args={[0.36, 0.26]} />
            <meshBasicMaterial
              color={look === 'normal' || look === 'taken' ? hue : palette.lineStrong}
              transparent
              opacity={look === 'removed' ? 0.2 : 1}
            />
          </mesh>
        ) : null}
        {shape === 'config' ? (
          // A written configuration: a sheet with a band across its head.
          <mesh position={[0, 0.032, -0.28]} rotation={[-Math.PI / 2, 0, 0.12]}>
            <planeGeometry args={[0.62, 0.16]} />
            <meshBasicMaterial color={look === 'lost' ? palette.lineStrong : hue} />
          </mesh>
        ) : null}
      </group>
    </group>
  )
}

/** Height at which keys float, between the wallets and the plinths. */
export const KEY_Y = 2.5

/**
 * A key, floating where its forms are kept: a lit ring and a shaft in its own
 * colour. It dims and drops a little when none of its forms is in reach.
 */
export function KeyToken({
  x,
  z,
  hue,
  look,
  palette,
  ...pick
}: { x: number; z: number; hue: string; look: Look; palette: Palette } & Pickable) {
  const group = useRef<THREE.Group>(null)
  const ring = useRef<THREE.MeshStandardMaterial>(null)
  const colour = look === 'lost' ? palette.lineStrong : look === 'taken' ? palette.critical : hue
  const [initial] = useState(colour)
  useSettle(group, ring, {
    y: look === 'lost' ? -0.5 : 0,
    opacity: look === 'removed' ? 0.25 : 1,
    colour,
    glow: colour,
    strength: look === 'lost' ? 0 : pick.hovered ? 1.1 : 0.55,
  })
  return (
    <group ref={group}>
      <group position={[x, KEY_Y, z]} rotation-y={0.5} {...pickHandlers(pick)}>
        <mesh castShadow>
          <torusGeometry args={[0.2, 0.065, 16, 40]} />
          <meshStandardMaterial
            ref={ring}
            color={initial}
            emissive={initial}
            emissiveIntensity={0.55}
            roughness={0.3}
            metalness={0.4}
          />
        </mesh>
        <mesh position-x={0.42} rotation-z={Math.PI / 2} castShadow>
          <cylinderGeometry args={[0.05, 0.05, 0.46, 12]} />
          <meshStandardMaterial color={initial} roughness={0.3} metalness={0.4} />
        </mesh>
        <mesh position={[0.56, -0.08, 0]} castShadow>
          <boxGeometry args={[0.08, 0.16, 0.08]} />
          <meshStandardMaterial color={initial} roughness={0.3} metalness={0.4} />
        </mesh>
      </group>
    </group>
  )
}

const VERDICT_COLOUR = (palette: Palette, verdict: Verdict) =>
  verdict === 'safe' ? palette.ok : verdict === 'degraded' ? palette.medium : palette.critical

/**
 * A wallet, as a safe. Its beacon is the verdict's colour; it sinks when
 * nobody who is asking can open it, and its door swings open when somebody
 * else can.
 */
export function Vault({
  x,
  z,
  verdict,
  palette,
  dim,
  ...pick
}: { x: number; z: number; verdict: Verdict; palette: Palette; dim: boolean } & Pickable) {
  const group = useRef<THREE.Group>(null)
  const door = useRef<THREE.Group>(null)
  const beacon = useRef<THREE.MeshStandardMaterial>(null)
  const geometry = useMemo(() => box(0.9, 1.0, 0.8, 0.09), [])
  const colour = VERDICT_COLOUR(palette, verdict)
  // The colour it starts in; later ones are eased to, never jumped to.
  const [initial] = useState(colour)
  useSettle(group, beacon, {
    y: verdict === 'lost' ? -0.35 : 0,
    opacity: dim ? 0.35 : 1,
    colour,
    glow: colour,
    strength: pick.hovered ? 1.2 : 0.8,
  })
  useFrame((state, delta) => {
    const d = door.current
    if (!d) return
    const target = verdict === 'exposed' ? -1.9 : 0
    const next = THREE.MathUtils.damp(d.rotation.y, target, 6, delta)
    if (Math.abs(next - target) > 0.002) state.invalidate()
    d.rotation.y = next
  })
  return (
    <group ref={group} position={[x, 0, z]} {...pickHandlers(pick)}>
      <mesh geometry={geometry} position-y={0.5} castShadow receiveShadow>
        <meshStandardMaterial
          color={palette.dark ? '#36464a' : '#8e9792'}
          roughness={0.35}
          metalness={0.75}
          transparent={dim}
          opacity={dim ? 0.35 : 1}
        />
      </mesh>
      {/* The door, hinged on its left edge. */}
      <group ref={door} position={[-0.36, 0.5, 0.405]}>
        <mesh position={[0.36, 0, 0.02]} castShadow>
          <boxGeometry args={[0.72, 0.82, 0.05]} />
          <meshStandardMaterial
            color={palette.dark ? '#465659' : '#a4aca7'}
            roughness={0.3}
            metalness={0.8}
          />
        </mesh>
        <mesh position={[0.36, 0, 0.06]} rotation-x={Math.PI / 2}>
          <cylinderGeometry args={[0.13, 0.13, 0.04, 32]} />
          <meshStandardMaterial color="#c8ced6" roughness={0.25} metalness={0.95} />
        </mesh>
      </group>
      {/* The verdict, lit, on top. */}
      <mesh position-y={1.08}>
        <cylinderGeometry args={[0.3, 0.3, 0.1, 40]} />
        <meshStandardMaterial
          ref={beacon}
          color={initial}
          emissive={initial}
          emissiveIntensity={0.8}
          roughness={0.4}
        />
      </mesh>
    </group>
  )
}

/** Somebody who can open a place, standing behind the places. */
export function Person({
  x,
  z,
  look,
  palette,
  ...pick
}: { x: number; z: number; look: Look; palette: Palette } & Pickable) {
  const group = useRef<THREE.Group>(null)
  const body = useRef<THREE.MeshStandardMaterial>(null)
  const colour =
    look === 'lost'
      ? palette.lineStrong
      : look === 'taken'
        ? palette.critical
        : palette.dark
          ? '#8b93a1'
          : '#6b7482'
  // The colour it starts in; later ones are eased to, never jumped to.
  const [initial] = useState(colour)
  useSettle(group, body, {
    y: 0,
    opacity: look === 'removed' ? 0.25 : look === 'lost' ? 0.5 : 1,
    colour,
    glow: palette.accent,
    strength: pick.hovered ? 0.3 : 0,
  })
  return (
    <group ref={group} position={[x, 0, z]} {...pickHandlers(pick)}>
      <mesh position-y={0.5} castShadow>
        <capsuleGeometry args={[0.22, 0.46, 6, 16]} />
        <meshStandardMaterial ref={body} color={initial} roughness={0.6} emissiveIntensity={0} />
      </mesh>
      <mesh position-y={1.12} castShadow>
        <sphereGeometry args={[0.2, 24, 16]} />
        <meshStandardMaterial color={colour} roughness={0.6} />
      </mesh>
    </group>
  )
}

/**
 * A dependency, as an arc through the air: from what a wallet needs to the
 * wallet. Live, it is the key's colour and carries light towards the wallet;
 * dead, it is a faint grey line, because a link that no longer holds is the
 * news and the light stopping is how it is told.
 */
export function Arc({
  from,
  to,
  colour,
  live,
  flow,
  palette,
  thin = false,
  rise = 0.32,
  faded = false,
}: {
  from: [number, number, number]
  to: [number, number, number]
  colour: string
  live: boolean
  flow: boolean
  palette: Palette
  thin?: boolean
  /** How far the arc bows up, as a share of its length. */
  rise?: number
  /** Another wallet's chain is being pointed at. */
  faded?: boolean
}) {
  const [ax, ay, az] = from
  const [bx, by, bz] = to
  const curve = useMemo(() => {
    const a = new THREE.Vector3(ax, ay, az)
    const b = new THREE.Vector3(bx, by, bz)
    const mid = a.clone().add(b).multiplyScalar(0.5)
    mid.y += rise === 0 ? 0 : Math.max(0.5, a.distanceTo(b) * rise)
    return new THREE.QuadraticBezierCurve3(a, mid, b)
  }, [ax, ay, az, bx, by, bz, rise])
  const geometry = useMemo(
    () => new THREE.TubeGeometry(curve, 40, thin ? 0.014 : live ? 0.028 : 0.016, 6, false),
    [curve, live, thin]
  )
  const pulses = useRef<(THREE.Mesh | null)[]>([])
  useFrame((state) => {
    if (!flow || !live) return
    const t = state.clock.getElapsedTime()
    pulses.current.forEach((mesh, index) => {
      if (!mesh) return
      // From the thing to the wallet: towards what depends on it.
      const p = 1 - ((((t * 0.35 + index / pulses.current.length) % 1) + 1) % 1)
      mesh.position.copy(curve.getPoint(p))
    })
    state.invalidate()
  })
  return (
    <group>
      <mesh geometry={geometry}>
        <meshBasicMaterial
          color={live ? colour : palette.lineStrong}
          transparent
          opacity={faded ? 0.08 : live ? 0.85 : 0.45}
          depthWrite={false}
        />
      </mesh>
      {flow && live && !faded
        ? [0, 1].map((index) => (
            <mesh key={index} ref={(mesh) => void (pulses.current[index] = mesh)}>
              <sphereGeometry args={[0.055, 12, 8]} />
              <meshBasicMaterial color={colour} />
            </mesh>
          ))
        : null}
    </group>
  )
}
