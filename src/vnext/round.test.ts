import type { VnextOrnament } from './format'
import type { Vec3 } from './math'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dot, rotation, transform } from './math'
import { axisOf, onNearHalf, takenAlong } from './round'

const EYE: Vec3 = [500, -100, 3000]
const ALL = Uint32Array.from({ length: 72 }, (_, v) => v * 3)

/** A circlet round (500, -100, -20), 200 across and 160 deep, that lies `lean` back: down at the back of the head. */
function circlet(lean: number): { positions: Float32Array, ornament: VnextOrnament } {
  const back = rotation([500, -100, -20], [1, 0, 0], lean)
  const positions = Float32Array.from(Array.from(ALL, (_, i) => transform(back, 500 + 100 * Math.sin(i * Math.PI / 36), -100 + (i % 2 ? 6 : -6), -20 + 80 * Math.cos(i * Math.PI / 36))).flat())
  const at = transform(back, 500, -100, 60)
  const [out, up] = [[0, 0, 1], [0, 1, 0]].map(([x, y, z]) => transform(rotation([0, 0, 0], [1, 0, 0], lean), x!, y!, z!)) as [Vec3, Vec3]
  return { positions, ornament: { key: 'circlet', seat: { at, out, up }, box: [400, 90, 600, 110], fine: 1, goesRound: true } }
}

test('what goes round the head is told to go round its own middle', () => {
  for (const lean of [0, 0.3]) {
    const { positions, ornament } = circlet(lean)
    const { middle, up } = axisOf(positions, ornament)
    assert.ok([500, -100, -20].every((v, i) => Math.abs(v - middle[i]!) < 0.01), String(middle))
    assert.ok(Math.abs(dot(up, ornament.seat.up) - 1) < 1e-6)
  }
})

test('half of what goes round the head is before it, whichever way that is turned', () => {
  const { positions, ornament } = circlet(0.2)
  const axis = axisOf(positions, ornament)
  for (const [way, angle] of [[[0, 1, 0], 0], [[0, 1, 0], 0.5], [[0, 1, 0], -1.2], [[0, 1, 0], Math.PI], [[1, 0, 0], 0.4], [[1, 0, 0], -0.4], [[0, 0, 1], 0.3]] as [Vec3, number][]) {
    const hold = rotation([500, 0, -40], way, angle)
    const points = Float32Array.from(positions)
    for (let o = 0; o < points.length; o += 3) points.set(transform(hold, points[o]!, points[o + 1]!, points[o + 2]!), o)
    const taken = takenAlong(axis, hold)
    const near = onNearHalf(points, ALL, taken, EYE)
    // From as near as this a little less than half of it is seen from outside.
    assert.ok(near.length >= 32 && near.length <= 37, `${way} ${angle}: ${near.length}`)
    const far = ALL.filter(o => !near.includes(o))
    const least = (of: Uint32Array) => Math.min(...Array.from(of, o => points[o + 2]!))
    const most = Math.max(...Array.from(far, o => points[o + 2]!))
    assert.ok(least(near) > most - 25, `${way} ${angle}: what is near lies before what is far`)
  }
})
