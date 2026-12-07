/**
 * Where a point on a tilted floor lands on the screen.
 *
 * Every picture in this application that has depth is the same arrangement: a
 * flat drawing laid on a floor, the floor tilted back and turned, and things
 * standing on it. The drawing is laid out in two dimensions exactly as it
 * would be flat, so the third dimension can only add to it: a box stands when
 * it is within reach and lies flat when it is not, and turning the floor
 * changes the angle and never the answer.
 *
 * It is done with CSS transforms rather than a WebGL canvas, and that is a
 * decision about honesty as much as weight. Every box on a floor is still a
 * button with a name, so a screen reader, the tests, the browser's own agent
 * and a printer all read the same thing the eye does, and nothing is added to
 * what the page downloads.
 *
 * This file is the arithmetic, with no DOM in it: how a floor point projects,
 * and what scale makes a floor fit a box. The browser does the drawing; this
 * only has to agree with it closely enough to size the window around it.
 */

/** The angle the floor is seen from. Degrees. */
export interface Camera {
  /** How far the floor is tipped back. 0 is looking straight down. */
  tilt: number
  /** How far it is turned about the vertical. 0 reads left to right. */
  spin: number
}

/**
 * Tipped back far enough that height reads as height, not so far that the
 * labels lying on the tops of boxes are squashed past reading. Turned a little,
 * so the sides of the boxes show and the columns still read left to right.
 */
export const DEFAULT_CAMERA: Camera = { tilt: 36, spin: -8 }
export const FLAT_CAMERA: Camera = { tilt: 0, spin: 0 }
/**
 * Tipped but not turned. For floors of rows that are read across, where a turn
 * slopes every row, and for a phone, where only one end of a wide floor is in
 * view and a turn sinks that end to the bottom of the window.
 */
export const SQUARE_CAMERA: Camera = { tilt: 34, spin: 0 }

/**
 * Square on, tipped less the deeper the floor runs away from you.
 *
 * A table of thirty worlds is a floor three times as deep as one of ten, and
 * at the same tilt its far rows recede until the labels on them shrink and the
 * floor reads as a wedge. Up to a shallow table this is `SQUARE_CAMERA`; past
 * it the tilt eases towards a floor that still stands its blocks up.
 */
export function readingCamera(depth: number): Camera {
  const SHALLOW = 360
  const FLATTEST = 18
  if (depth <= SHALLOW) return SQUARE_CAMERA
  const tilt = SQUARE_CAMERA.tilt * Math.sqrt(SHALLOW / depth)
  return { tilt: Math.max(FLATTEST, Math.round(tilt)), spin: 0 }
}

export const TILT_RANGE = [0, 68] as const
export const SPIN_RANGE = [-60, 60] as const

/**
 * The distance from the eye to the screen, in CSS pixels. Long, so the far side
 * of a wide drawing is not much smaller than the near side: perspective here is
 * a cue to depth, not an effect, and a strong one makes the far column of a
 * plan harder to read than the near one for no reason about custody.
 */
export const PERSPECTIVE = 2400

export interface Point3 {
  x: number
  y: number
  z: number
}

const RADIANS = Math.PI / 180

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

export function clampCamera(camera: Camera): Camera {
  return {
    tilt: clamp(camera.tilt, TILT_RANGE[0], TILT_RANGE[1]),
    spin: clamp(camera.spin, SPIN_RANGE[0], SPIN_RANGE[1]),
  }
}

/**
 * A floor point turned and tipped about the floor's centre, before any scale
 * or perspective. The same order CSS applies `rotateX(tilt) rotateZ(spin)`:
 * the rightmost transform acts on the point first.
 */
export function rotate(point: Point3, centre: { x: number; y: number }, camera: Camera): Point3 {
  const t = camera.tilt * RADIANS
  const r = camera.spin * RADIANS
  const dx = point.x - centre.x
  const dy = point.y - centre.y
  const x1 = dx * Math.cos(r) - dy * Math.sin(r)
  const y1 = dx * Math.sin(r) + dy * Math.cos(r)
  const z1 = point.z
  return {
    x: x1,
    y: y1 * Math.cos(t) - z1 * Math.sin(t),
    z: y1 * Math.sin(t) + z1 * Math.cos(t),
  }
}

/**
 * The CSS transform for a floor of a given size seen from a camera, turned
 * about its own centre. Applied inside whatever translate and scale place it.
 */
export function floorTransform(width: number, height: number, camera: Camera): string {
  if (camera.tilt === 0 && camera.spin === 0) return ''
  const cx = width / 2
  const cy = height / 2
  return `translate(${cx}px, ${cy}px) rotateX(${camera.tilt}deg) rotateZ(${camera.spin}deg) translate(${-cx}px, ${-cy}px)`
}

export interface Box {
  left: number
  right: number
  top: number
  bottom: number
}

/**
 * Where a floor of a given size lands on screen at a given scale, relative to
 * the point its centre is drawn at, with things standing on it up to `lift`
 * pixels tall. Perspective is taken about that same point, which is how the
 * surfaces here are arranged: the floor's centre sits under the eye.
 */
export function projectedBox(
  width: number,
  height: number,
  lift: number,
  camera: Camera,
  scale: number
): Box {
  const centre = { x: width / 2, y: height / 2 }
  const box: Box = { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity }
  for (const x of [0, width])
    for (const y of [0, height])
      for (const z of [0, lift]) {
        const p = rotate({ x, y, z }, centre, camera)
        const k = PERSPECTIVE / (PERSPECTIVE - p.z * scale)
        const sx = p.x * scale * k
        const sy = p.y * scale * k
        box.left = Math.min(box.left, sx)
        box.right = Math.max(box.right, sx)
        box.top = Math.min(box.top, sy)
        box.bottom = Math.max(box.bottom, sy)
      }
  return box
}

/**
 * The largest scale at which the floor fits a width, a height, or both. Found
 * by halving rather than solved, because with perspective the size is not
 * linear in the scale, and thirty halvings are exact to far less than a pixel.
 */
export function fitScale(
  width: number,
  height: number,
  lift: number,
  camera: Camera,
  room: { width?: number; height?: number },
  ceiling = 4
): number {
  const fits = (scale: number) => {
    const box = projectedBox(width, height, lift, camera, scale)
    if (room.width !== undefined && box.right - box.left > room.width) return false
    if (room.height !== undefined && box.bottom - box.top > room.height) return false
    return true
  }
  if (fits(ceiling)) return ceiling
  let low = 0
  let high = ceiling
  for (let step = 0; step < 30; step += 1) {
    const middle = (low + high) / 2
    if (fits(middle)) low = middle
    else high = middle
  }
  return low
}

/**
 * Turn a camera by a drag. Sideways turns the floor and up and down tips it,
 * at a rate where a drag across a typical drawing is a quarter turn.
 */
export function orbit(camera: Camera, dx: number, dy: number): Camera {
  return clampCamera({ spin: camera.spin + dx * 0.3, tilt: camera.tilt - dy * 0.3 })
}
