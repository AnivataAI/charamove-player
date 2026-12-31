import assert from 'node:assert/strict'
import { test } from 'node:test'
import { handShade } from './hand'

/** Points down one finger's middle, all of them its own, on its back or in the palm: `z` is how far the pictures face the viewer there. */
function finger(f: number, z: number, downs: readonly number[]) {
  const joints = [0, 1, 2, 3, 4].map(i => [0, 1, 2, 3].map(j => [i * 30, 100 + j * 60, 0] as const))
  const weights = new Float32Array(downs.length * 20)
  downs.forEach((_, v) => weights.fill(1, v * 20 + 5 + f * 3, v * 20 + 8 + f * 3).fill(1, v * 20 + f, v * 20 + f + 1))
  return { count: downs.length, weights, joints, positions: Float32Array.from(downs.flatMap(d => [f * 30, 100 + d * 60, 0])), painted: Float32Array.from(downs.flatMap(() => [0.5, 0.5, z])) }
}

test('on their backs the three fingers come into the shade little by little from the knuckle down, and in the palm all at once', () => {
  const downs = [0, 0.2, 0.4, 0.6, 0.8, 1, 2]
  for (const f of [1, 2, 3]) {
    const back = handShade(finger(f, -1, downs))
    assert.ok(back[0]! < 0.55)
    for (let i = 1; i < 6; i++) {
      assert.ok(back[i]! > back[i - 1]!)
      assert.ok(back[i]! - back[i - 1]! < 0.2)
    }
    assert.equal(back[6], 1)
    assert.deepEqual([...handShade(finger(f, 1, downs))], downs.map(() => 1))
  }
})

test('the first finger and the thumb have none of that shade, and are flushed at the tip', () => {
  for (const f of [0, 4]) {
    const shade = handShade(finger(f, -1, [0.5, 3]))
    assert.ok(Math.abs(shade[0]!) < 1e-6)
    assert.ok(Math.abs(shade[1]! + 1) < 1e-6)
  }
})
