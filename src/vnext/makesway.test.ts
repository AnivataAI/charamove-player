import assert from 'node:assert/strict'
import { test } from 'node:test'
import { MakesWay } from './makesway'

const NET = { across: 24, rows: 6 }
/** A skirt round where x and z are 0, 300 long and 100 out at its hem, swung out to the side by `aside` there. */
function skirt(aside: number): Float64Array {
  const points = new Float64Array(NET.across * NET.rows * 3)
  for (let i = 0; i < NET.across * NET.rows; i++) {
    const down = Math.floor(i / NET.across) / (NET.rows - 1)
    const round = (i % NET.across) / NET.across * Math.PI * 2
    points.set([Math.sin(round) * (60 + 40 * down) + aside * down, -200 - 300 * down, Math.cos(round) * (60 + 40 * down)], i * 3)
  }
  return points
}
/** An arm that hangs beside it, 30 to its half, with 10 between the two at the hem. */
const ENDS = Float32Array.of(100, 100, 0, 140, -500, 0)
function still(): void {}
const made = () => new MakesWay(ENDS, ENDS, 30, NET, skirt(0))
function after(way: MakesWay, aside: number, seconds: number, near = 1): number {
  for (let t = 0; t < seconds * 30; t++) way.advance(skirt(aside), still, near, 1 / 30)
  return way.angle
}

test('an arm stays as drawn by a skirt that does, and by one that swings away from it', () => {
  const way = made()
  assert.equal(after(way, 0, 1), 0)
  assert.equal(after(way, -40, 1), 0)
})

test('it goes out as the skirt comes, not without end, and back to where it was', () => {
  const [near, far] = [after(made(), 8, 1), after(made(), 16, 1)]
  assert.ok(near > 0.01 && far > near * 1.5, `${near} ${far}`)
  const way = made()
  assert.ok(after(way, 200, 1) < 0.0901 && way.angle > 0.0899, `${way.angle}`)
  assert.equal(after(way, 0, 2), 0)
})

test('it goes there without a jump, and not past it', () => {
  const way = made()
  let last = 0
  for (let t = 0; t < 30; t++) {
    way.advance(skirt(16), still, 1, 1 / 30)
    assert.ok(way.angle >= last && way.angle - last < 0.02, `${t}: ${last} ${way.angle}`)
    last = way.angle
  }
})

test('a lifted arm is left where it is', () => {
  assert.equal(after(made(), 16, 1, 0), 0)
})
