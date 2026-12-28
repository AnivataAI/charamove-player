import type { Body, Piece } from './bodies'
import type { VnextOutline } from './format'
import type { Vec3 } from './math'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { offOutline, outOf } from './bodies'
import { dot, minus, plus, unit } from './math'

const AXES: Body['axes'] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
/** Wider by 2 with every unit down, 100 wide at its middle, twice as deep to the back as to the front. */
const SLOPE: VnextOutline = { on: 'trunk', at: [0, 0, 0], top: 40, step: 4, rows: Array.from({ length: 21 }, (_, i) => [0, 20 + 8 * i, 30, 60]), gaps: [[5, 5], [5, -2]] }

test('an outline tells how far off a point is, and which way out is', () => {
  // Level with its middle it is 100 wide there, and falls away two to one.
  const beside = offOutline(SLOPE, [110, 0, 0])!
  assert.ok(Math.abs(beside.by - 10 / Math.sqrt(5)) < 0.5, `${beside.by}`)
  const on = offOutline(SLOPE, [100, 0, 0])!
  assert.ok(Math.abs(on.by) < 1e-9 && Math.hypot(...minus(on.out, unit([1, 2, 0]))) < 1e-9, `${on.by} ${on.out}`)
  assert.ok(offOutline(SLOPE, [90, 0, 0])!.by < -3)
  assert.ok(Math.abs(offOutline(SLOPE, [0, 0, 33])!.by - 3) < 0.3)
  assert.ok(Math.abs(offOutline(SLOPE, [0, 0, -66])!.by - 6) < 0.7)
  // The other side is the same the other way round.
  const other = offOutline(SLOPE, [-110, 0, 0])!
  assert.deepEqual([other.by, -other.out[0], other.out[1]], [beside.by, beside.out[0], beside.out[1]])
  // Above its first row and below its last there is nothing.
  for (const y of [41, -41]) assert.equal(offOutline(SLOPE, [0, y, 0]), null)
})

test('a piece on an outline goes out square to itself, as far as it is to stay off', () => {
  const body: Body = { at: [0, 0, 0], axes: AXES, solid: SLOPE }
  const piece = (at: Vec3, over: Partial<Piece> = {}): Piece => ({ index: 0, radius: 5, from: plus(at, [0, 30, 0]), to: at, along: 1, ...over })
  const p: Vec3 = [98, 0, 0]
  const out = outOf(body, body.at, piece(p))!
  assert.ok(out[0] > 1 && Math.abs(dot(out, [0, 1, 0])) < 1e-9, `${out}`)
  // Square to itself it goes further than straight out, so as to come as far off.
  const by = offOutline(SLOPE, plus(p, out))!.by
  assert.ok(by > 2.5 && by < 5.5, `${by}`)
  assert.equal(outOf(body, body.at, piece([115, 0, 0])), null)
  // One drawn nearer than it is thick stays as near.
  assert.equal(outOf(body, body.at, piece([99.9, 0, 0], { index: 1 })), null)
  assert.ok(outOf(body, body.at, piece([99.9, 0, 0], { index: 1, from: [99.9, 0.1, 0], to: [99.9, -0.1, 0], along: 0.5 })))
  // Its middle is asked for by itself, and a body that has gone elsewhere with the trunk pushes there.
  assert.ok(outOf(body, body.at, piece([98, -10, 0], { from: [98, 10, 0], along: 0.5 }))![0] > 1)
  assert.equal(outOf(body, [-40, 0, 0], piece(p)), null)
})

test('a rounded body pushes the nearest way out', () => {
  const body: Body = { at: [0, 0, 0], axes: AXES, solid: { on: 'head', at: [0, 0, 0], radii: [20, 40, 20] } }
  const out = outOf(body, body.at, { index: 0, radius: 5, from: [22, 10, 0], to: [22, 0, 0], along: 1 })!
  assert.ok(Math.abs(out[0] - 3) < 0.5 && out[1] === 0 && out[2] === 0, `${out}`)
  assert.equal(outOf(body, body.at, { index: 0, radius: 5, from: [26, 10, 0], to: [26, 0, 0], along: 1 }), null)
})
