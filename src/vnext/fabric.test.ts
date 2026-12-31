import type { ClothNet } from './cloth'
import type { Material } from './fabric'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fabricOf, HangingCloth } from './cloth'
import { LIVELY, make } from './fabric'

// What cloth does is asked here of some that feels most of what the body does: how much a figure's does is a matter of taste.
LIVELY.body = 0.875

const LONG = 0.35
const KNIT: Material = { thick: 0.0009, weight: 0.25, bendDown: 3e-6, bendRound: 3e-6, shear: 20, bendRubs: 1e-6, shearRubs: 0.2, rub: 0.4, opens: 0.1 }

/** A front that hangs straight down, `rows` points of it a third of a metre long and `across` over as much again. */
function front(rows: number, across: number): ClothNet {
  const rest = new Float64Array(rows * across * 3)
  for (let i = 0; i < rows * across; i++) rest.set([(i % across) / (across - 1) * 300, -Math.floor(i / across) / (rows - 1) * LONG * 1000, 90], i * 3)
  return { across, rows, closed: false, rest, metre: 1000 }
}

/** Where the middle of its hem comes to, taken along and stopped: each a frame. */
function hem(net: ClothNet, of: Material): number[] {
  const cloth = new HangingCloth(net, fabricOf(of), null)
  const goal = net.rest.slice()
  return Array.from({ length: 180 }, (_, k) => {
    const x = 40 * Math.min(1, k / 12)
    for (let o = 2; o < goal.length; o += 3) goal[o] = net.rest[o]! + x
    cloth.advance({ goal, turn: 0, middle: 0, wind: 0 }, k ? 1 / 60 : 0)
    return cloth.points[((net.rows - 1) * net.across + Math.floor(net.across / 2)) * 3 + 2]! - 90
  })
}
const farthest = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i]!)))

test('the same cloth goes the same however close its points are', () => {
  const coarse = hem(front(11, 11), KNIT)
  assert.ok(farthest(coarse, hem(front(17, 17), KNIT)) < 1.5)
  // Which another cloth does not.
  assert.ok(farthest(coarse, hem(front(11, 11), { ...KNIT, weight: 0.5 })) > 5)
  assert.ok(farthest(coarse, hem(front(11, 11), { ...KNIT, bendDown: 81e-6, bendRound: 81e-6 })) > 5)
})

test('what it weighs does not go by how close its points are, and a hem of more layers weighs more', () => {
  const weight = (rows: number, zones?: Material['zones']) => make({ ...KNIT, ...(zones && { zones }) }, front(rows, 11), 480).heavy.reduce((a, b) => a + b, 0)
  assert.ok(Math.abs(weight(11) - weight(17)) < 1e-9)
  assert.ok(Math.abs(weight(11) - KNIT.weight * 0.3 * LONG * 9.8) < 1e-9)
  const zones = [{ from: 'hem', wide: 0.07, stiffer: 8, heavier: 2, thicker: 2 }] as const
  assert.ok(Math.abs(weight(11, zones) / weight(11) - 1.2) < 1e-9)
})
