import assert from 'node:assert/strict'
import { test } from 'node:test'
import { liftOver } from './lockover'

/** A flat sheet from `x0`, `y0` to `x1`, `y1` at depth `z`. */
function sheet(x0: number, y0: number, x1: number, y1: number, z: number) {
  const drawn = [x0, y0, 0, x1, y0, 0, x1, y1, 0, x0, y1, 0]
  return { drawn, points: drawn.map((v, i) => i % 3 === 2 ? z : v), triangles: [0, 1, 2, 0, 2, 3] }
}

const [ROWS, COLUMNS] = [20, 5]
const drawn = Array.from({ length: ROWS * COLUMNS }, (_, v) => [100 + v % COLUMNS * 15, 200 + Math.floor(v / COLUMNS) * 16, 0]).flat()
const points = drawn.map((v, i) => i % 3 === 2 ? 20 : v)

test('a lock comes before the cloth it was drawn over, in one sweep, and no further up than it takes', () => {
  assert.equal(liftOver(drawn, points, ROWS, COLUMNS, [sheet(0, 0, 400, 800, 12)], []), null)
  const lift = liftOver(drawn, points, ROWS, COLUMNS, [sheet(0, 0, 400, 800, 12), sheet(0, 440, 400, 480, 50)], [])!
  for (let v = 0; v < lift.length; v++) {
    const y = drawn[v * 3 + 1]!
    if (y >= 424 && y <= 496) assert.ok(20 + lift[v]! > 50, `${y}: ${lift[v]}`)
    if (y < 270) assert.equal(lift[v], 0)
    if (v >= COLUMNS) assert.ok(Math.abs(lift[v]! - lift[v - COLUMNS]!) < 10, `${y}: from ${lift[v - COLUMNS]} to ${lift[v]}`)
  }
})

test('an ornament behind it already keeps it from nothing', () => {
  const lift = liftOver(drawn, points, ROWS, COLUMNS, [sheet(0, 0, 400, 800, 60)], [sheet(100, 200, 160, 504, 5)])!
  assert.ok(lift.every(v => 20 + v > 60))
})

test('and stays behind an earring that hangs before it', () => {
  const earring = sheet(120, 250, 140, 300, 40)
  const lift = liftOver(drawn, points, ROWS, COLUMNS, [sheet(0, 0, 400, 800, 60)], [earring])!
  for (let v = 0; v < lift.length; v++) {
    const [x, y] = [drawn[v * 3]!, drawn[v * 3 + 1]!]
    if (x >= 115 && x <= 145 && y >= 248 && y <= 302) assert.ok(20 + lift[v]! < 40, `${x}, ${y}: ${lift[v]}`)
    if (y > 330) assert.ok(20 + lift[v]! > 60)
  }
})
