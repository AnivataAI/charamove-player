import type { Painted } from './vnext-align'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { align } from './vnext-align'

/** A blob with stripes and spots all over it, which tell every part of it from its neighbours. */
function shape(x: number, y: number): [number, number, number, number] {
  const round = Math.hypot((x - 300) / 210, (y - 330) / 260)
  const alpha = Math.min(1, Math.max(0, (1 - round) * 60))
  const wave = (a: number, b: number) => 0.5 + 0.5 * Math.sin(x / a + 2 * Math.sin(y / b))
  return [wave(17, 23) * alpha, wave(29, 13) * alpha, wave(-11, 31) * alpha, alpha]
}
/** What `shape` is from the texel (0, 0) at (x, y), `step` units a texel. */
function picture(x: number, y: number, width: number, height: number, step: number, of: typeof shape): Float32Array {
  const texels = new Float32Array(width * height * 4)
  for (let i = 0; i < width * height; i++) texels.set(of(x + i % width * step, y + Math.floor(i / width) * step), i * 4)
  return texels
}

const HEAD: Painted = { x: 0.5, y: 0.5, width: 600, height: 660, texels: picture(0.5, 0.5, 600, 660, 1, shape) }
const PLACE = { scale: 0.6, x: 41.3, y: -12.7 }

/** The head as it lies in a drawing, `aside` of where the rest is in its lower half. */
function drawn(aside = 0): Painted {
  const [x, y, width, height] = [40, -15, 370, 410]
  return { x, y, width, height, texels: picture(x, y, width, height, 1, (dx, dy) => shape((dx - PLACE.x - (dy > 190 ? aside : 0)) / PLACE.scale, (dy - PLACE.y) / PLACE.scale)) }
}

test('a head is found where it lies in the drawing', () => {
  const { place, error } = align(HEAD, drawn())
  assert.ok(Math.abs(place.scale - PLACE.scale) < 3e-4, String(place.scale))
  // At the head's middle, where it is told best.
  for (const [k, middle] of [['x', 300], ['y', 330]] as const) assert.ok(Math.abs(place[k] + middle * place.scale - PLACE[k] - middle * PLACE.scale) < 0.1, k)
  assert.ok(error.places > 20 && error.most < 0.25, JSON.stringify(error))
})

test('a head with long hair is found where the drawing has it cut short', () => {
  const long = (x: number, y: number): ReturnType<typeof shape> => {
    const own = shape(x, y)
    if (own[3] > 0 || y < 300 || Math.abs(x - 300) > 260) return own
    const strands = 0.4 + 0.2 * Math.sin(x / 9)
    return [strands, strands * 0.7, strands * 0.6, 1]
  }
  const { place, error } = align({ x: 0.5, y: 0.5, width: 600, height: 1300, texels: picture(0.5, 0.5, 600, 1300, 1, long) }, drawn())
  assert.ok(Math.abs(place.scale - PLACE.scale) < 2e-3, String(place.scale))
  assert.ok(error.median < 0.3 && error.unlike < 0.4, JSON.stringify(error))
})

test('two heads that do not agree are told by how much', () => {
  const { error } = align(HEAD, drawn(2.4))
  assert.ok(error.most > 0.8 && error.most < 3, JSON.stringify(error))
})

test('a head of another picture is unlike in most places, however near it is put', () => {
  // The same outline, otherwise painted: no shift is better than another.
  const other = (x: number, y: number) => {
    const [,,, alpha] = shape(x, y)
    const wave = (a: number, b: number) => (0.5 + 0.5 * Math.cos(y / a + 3 * Math.sin(x / b))) * alpha
    return [wave(23, 41), wave(-13, 19), wave(37, 29), alpha] as [number, number, number, number]
  }
  assert.ok(align({ ...HEAD, texels: picture(0.5, 0.5, 600, 660, 1, other) }, drawn()).error.unlike > 0.6)
  assert.ok(align(HEAD, drawn()).error.unlike < 0.1)
})

test('nothing to align is refused', () => {
  const clear = { ...HEAD, texels: new Float32Array(HEAD.texels.length) }
  assert.throws(() => align(clear, drawn()))
  assert.throws(() => align(HEAD, clear))
})
