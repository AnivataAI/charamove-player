import type { Anime25DPlaybackLayer } from '../src/package/types'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import { tipsOnEars } from './vnext-armtips'

/** An ear 20 by 10 units at 30, 40 of the canvas, twice as fine, clear in its left quarter, in an atlas beside something else. */
const layer = (role: string, name = role) => ({ name, role, x: 30, y: 40, w: 20, h: 10, atlas: { x: 0.5, y: 0.25, w: 0.5, h: 0.5 } }) as unknown as Anime25DPlaybackLayer
const atlas = { width: 80, height: 40, rgba: Uint8Array.from({ length: 80 * 40 * 4 }, (_, i) => i % 4 < 3 ? 90 : (i >> 2) % 80 < 50 ? 0 : 255) }

test('the ear without the end of an arm is laid on the texels of the ear that lie there', () => {
  // The drawing is three times the canvas, and 5 and 7 on; a tip of 4 texels to its pixel over the units 33 to 37 across and 42 to 44 down.
  const place = { scale: 3, x: 5, y: 7 }
  const [x, y] = [33 * 3 + 5 + 0.5, 42 * 3 + 7 + 0.5]
  const pixels = { width: 48, height: 24, rgba: Uint8Array.from({ length: 48 * 24 * 4 }, (_, i) => [10, 20, 30, (i >> 2) % 48 < 24 ? 255 : 51][i % 4]!) }
  const tips = tipsOnEars([layer('face'), layer('ears')], atlas, place, { x, y, fine: 4, pixels })
  assert.equal(tips.length, 1)
  const { rgba, ...where } = tips[0]!
  // From texel 6, but the ear begins at 10.
  assert.deepEqual(where, { layer: 'ears', u: 10, v: 4, w: 4, h: 4 })
  const colors = [...Buffer.from(rgba, 'base64')]
  assert.equal(colors.length, 4 * 4 * 4)
  assert.deepEqual(colors.slice(0, 4), [10, 20, 30, 51])
  // Beside the ear there is none.
  assert.deepEqual(tipsOnEars([layer('ears')], atlas, place, { x: x + 90, y, fine: 4, pixels }), [])
  assert.deepEqual(tipsOnEars([layer('ears')], atlas, place, { x: x - 9, y, fine: 4, pixels: { width: 8, height: 24, rgba: pixels.rgba.slice(0, 8 * 24 * 4) } }), [])
})

test('a texel wider than the tip’s has as much of it as covers it, in its colour', () => {
  // Coarse: 1 texel of the ear to 8 by 8 of the tip, which is there in its right half alone.
  const pixels = { width: 8, height: 8, rgba: Uint8Array.from({ length: 256 }, (_, i) => (i >> 2) % 8 < 4 ? 0 : [200, 100, 50, 255][i % 4]!) }
  const [tip] = tipsOnEars([layer('ears')], atlas, { scale: 4, x: 0, y: 0 }, { x: 40 * 4 + 0.5, y: 45 * 4 + 0.5, fine: 4, pixels })
  assert.deepEqual([tip!.u, tip!.v, tip!.w, tip!.h, ...Buffer.from(tip!.rgba, 'base64')], [20, 10, 1, 1, 200, 100, 50, 128])
})
