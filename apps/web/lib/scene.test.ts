import { describe, expect, it } from 'vitest'
import {
  DEFAULT_CAMERA,
  FLAT_CAMERA,
  SQUARE_CAMERA,
  TILT_RANGE,
  type Camera,
  fitScale,
  floorTransform,
  orbit,
  projectedBox,
  readingCamera,
  rotate,
} from './scene.ts'

describe('the floor, projected', () => {
  it('is the drawing itself when seen from straight above', () => {
    const box = projectedBox(400, 200, 0, FLAT_CAMERA, 1)
    expect(box).toEqual({ left: -200, right: 200, top: -100, bottom: 100 })
    expect(floorTransform(400, 200, FLAT_CAMERA)).toBe('')
  })

  it('foreshortens the depth of the floor as it tips back', () => {
    const flat = projectedBox(400, 200, 0, { tilt: 0, spin: 0 }, 1)
    const tipped = projectedBox(400, 200, 0, { tilt: 60, spin: 0 }, 1)
    const depth = (box: typeof flat) => box.bottom - box.top
    // About half, by cos 60, give or take what perspective adds to the near edge.
    expect(depth(tipped) / depth(flat)).toBeGreaterThan(0.48)
    expect(depth(tipped) / depth(flat)).toBeLessThan(0.56)
    // The near edge is drawn wider than the far one.
    const near = rotate({ x: 0, y: 200, z: 0 }, { x: 200, y: 100 }, { tilt: 60, spin: 0 })
    const far = rotate({ x: 0, y: 0, z: 0 }, { x: 200, y: 100 }, { tilt: 60, spin: 0 })
    expect(near.z).toBeGreaterThan(0)
    expect(far.z).toBeLessThan(0)
  })

  it('shows the height of what stands on it only once it is tipped', () => {
    const flat = projectedBox(400, 200, 0, FLAT_CAMERA, 1)
    const flatTall = projectedBox(400, 200, 30, FLAT_CAMERA, 1)
    // From straight above, height is only perspective: barely anything.
    expect(flatTall.bottom - flatTall.top - (flat.bottom - flat.top)).toBeLessThan(6)
    const tipped = projectedBox(400, 200, 0, DEFAULT_CAMERA, 1)
    const tippedTall = projectedBox(400, 200, 30, DEFAULT_CAMERA, 1)
    expect(tippedTall.top).toBeLessThan(tipped.top - 15)
  })

  it('turning the floor widens what it covers', () => {
    const straight = projectedBox(400, 200, 0, { tilt: 40, spin: 0 }, 1)
    const turned = projectedBox(400, 200, 0, { tilt: 40, spin: 30 }, 1)
    expect(turned.bottom - turned.top).toBeGreaterThan(straight.bottom - straight.top)
  })
})

describe('fitting a floor into a window', () => {
  it('finds the scale at which the width is filled exactly', () => {
    const scale = fitScale(800, 300, 20, DEFAULT_CAMERA, { width: 600 })
    const box = projectedBox(800, 300, 20, DEFAULT_CAMERA, scale)
    expect(box.right - box.left).toBeLessThanOrEqual(600)
    expect(box.right - box.left).toBeGreaterThan(599)
  })

  it('takes whichever of the width and the height is tighter', () => {
    const wide = fitScale(800, 300, 0, FLAT_CAMERA, { width: 400, height: 1000 })
    const tall = fitScale(800, 300, 0, FLAT_CAMERA, { width: 4000, height: 150 })
    expect(wide).toBeCloseTo(0.5, 3)
    expect(tall).toBeCloseTo(0.5, 3)
  })

  it('stops at the ceiling when everything fits', () => {
    expect(fitScale(10, 10, 0, FLAT_CAMERA, { width: 1000 }, 1)).toBe(1)
  })
})

describe('turning the camera by hand', () => {
  it('turns sideways with a sideways drag and tips with a vertical one', () => {
    const turned = orbit(DEFAULT_CAMERA, 100, 0)
    expect(turned.spin).toBeGreaterThan(DEFAULT_CAMERA.spin)
    expect(turned.tilt).toBe(DEFAULT_CAMERA.tilt)
    const tipped = orbit(DEFAULT_CAMERA, 0, -40)
    expect(tipped.tilt).toBeGreaterThan(DEFAULT_CAMERA.tilt)
  })

  it('never turns the floor over or past edge-on', () => {
    expect(orbit(DEFAULT_CAMERA, 0, -10_000).tilt).toBe(TILT_RANGE[1])
    expect(orbit(DEFAULT_CAMERA, 0, 10_000).tilt).toBe(TILT_RANGE[0])
  })

  it('tips a deep table less, so its far rows stay readable', () => {
    expect(readingCamera(200)).toEqual(SQUARE_CAMERA)
    const ten = readingCamera(360)
    const thirty = readingCamera(1000)
    const hundred = readingCamera(4000)
    expect(ten).toEqual(SQUARE_CAMERA)
    expect(thirty.tilt).toBeLessThan(ten.tilt)
    expect(thirty.tilt).toBeGreaterThan(hundred.tilt)
    // Never laid flat by depth alone: flat is the reader's choice.
    expect(hundred.tilt).toBeGreaterThan(0)
    expect(thirty.spin).toBe(0)
    // And the far edge of a deep table recedes less than it did square on.
    const far = (camera: Camera) => {
      const box = projectedBox(400, 1000, 0, camera, 1)
      return box.bottom - box.top
    }
    expect(far(thirty)).toBeGreaterThan(far(SQUARE_CAMERA))
  })
})
