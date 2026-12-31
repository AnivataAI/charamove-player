import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readOnce, repainted } from './renderer.ts'

const RING = 56
/** Rings round a middle of 100, 40 wide; `way` 1 as the left arm's go, -1 as the right arm's, which are those mirrored. */
function rings(way: number): Float32Array {
  return Float32Array.from({ length: RING * 3 * 3 }, (_, k) => {
    const v = Math.floor(k / 3)
    return k % 3 === 0 ? 100 + way * 20 * Math.cos(2 * Math.PI * (v % RING) / RING) : k % 3 === 1 ? 10 * Math.floor(v / RING) : 0
  })
}

for (const way of [1, -1]) {
  test(`what lies near an outline is painted from its own side, a ring going round ${way > 0 ? 'one way' : 'the other way'}`, () => {
    const drawn = rings(way)
    const [around, back] = [repainted(drawn, RING), readOnce(drawn, RING)]
    for (let v = 0; v < drawn.length / 3; v++) {
      const from = drawn[v * 3]! - 100
      if (Math.abs(from) < 1) continue
      // Behind, the front is read on over the middle; as far as to the outline it is not.
      if (v % RING <= RING / 2) assert.ok(Math.sign(from) === Math.sign(around[v * 2]! - 100), `${v}: at ${from}, painted from ${around[v * 2]! - 100}`)
      assert.ok(Math.sign(from) === Math.sign(back[v]! - 100), `${v}: at ${from}, its back from ${back[v]! - 100}`)
    }
  })
}

test('one arm and the other mirrored are painted alike', () => {
  const [one, other] = [repainted(rings(1), RING), repainted(rings(-1), RING)]
  for (let v = 0; v < one.length; v += 2) {
    assert.ok(Math.abs(one[v]! - 100 + (other[v]! - 100)) < 1e-3)
    assert.equal(one[v + 1], other[v + 1])
  }
})
