// Whatever swings by the clock of cloth has all that changes of it named there (Fickle): else a frame drawn between two
// ticks goes on for good, and it swings too soon and too little the more often she is drawn.

import type { Fickle } from './clothclock'
import type { VnextHang, VnextManifest, VnextPart } from './format'
import type { TrunkMotion } from './trunk'
import assert from 'node:assert/strict'
import test from 'node:test'
import { CharmMotion } from './charm'
import { ClothClock, TICK } from './clothclock'
import { Dangle } from './dangle'
import { madeOf } from './garment'
import { KNITTED } from './hungcoat'
import { HungPieces } from './hungpieces'
import { Trinkets } from './trinkets'

const METRE = 1385
const satin = madeOf({ garments: [{ id: 'g', fabric: 'ribbon_satin', make: 'double' }], garmentsOnTrial: true }, { garment: 'g', name: 'any', role: 'trunk' }, KNITTED, KNITTED)!

interface Swinging { of: Fickle, step: (to: number, seconds: number) => void, out: () => number[] }

/** A sheet from (x, y) of the drawing on, `z` out, of cells 5 wide. */
function sheet(part: Partial<VnextPart>, [x, y, w, h]: readonly [number, number, number, number], z: number) {
  const [across, rows] = [w / 5 + 1, h / 5 + 1]
  const drawn = new Float32Array(across * rows * 3)
  const rest = new Float32Array(across * rows * 3)
  const triangles: number[] = []
  for (let i = 0; i < across * rows; i++) {
    const [u, v] = [x + i % across * 5, y + Math.floor(i / across) * 5]
    drawn.set([u, v, 0], i * 3)
    rest.set([u, -v, z], i * 3)
    if (i % across < across - 1 && i < across * (rows - 1)) triangles.push(i, i + across, i + 1, i + 1, i + across, i + across + 1)
  }
  return { part: { role: 'trunk', material: 'garment', bias: 0, ...part } as VnextPart, points: rest.slice(), rest, drawn, triangles: Uint16Array.from(triangles), live: false }
}
const span = (x: number, y: number, w: number) => Array.from({ length: w / 5 + 1 }, (_, i): [number, number] => [x + i * 5, y])
const aside = (each: { points: Float32Array, rest: Float32Array }, to: number) => each.points.set(each.rest.map((v, o) => o % 3 === 0 ? v + to : v))

/** Everything there is that swings by that clock. */
const ALL: Record<string, () => Swinging> = {
  'a ribbon at a knot': () => {
    let gone = 0
    const trunk = { carryAll: (p: Float32Array) => { for (let o = 0; o < p.length; o += 3) p[o] = p[o]! + gone } } as unknown as TrunkMotion
    const ribbon: VnextHang = { to: 'knot', at: span(480, 600, 40), free: span(480, 780, 40), down: [[500, 600], [500, 780]], over: 'front', layer: 2 }
    const meshes = [sheet({ name: 'front', hang: { to: 'body', layer: 1 } }, [350, 450, 300, 400], 0), sheet({ name: 'one', hang: ribbon, garment: 'g' }, [480, 600, 40, 180], 4), sheet({ name: 'knot', hang: { to: 'front', at: span(480, 585, 40), layer: 3, over: 'front' } }, [480, 585, 40, 30], 8)]
    const of = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, trunk, part => part.garment ? satin : null)
    return { of, step: (to, seconds) => {
      gone = to
      for (const each of meshes) aside(each, to)
      of.advance(0, 500, 0, seconds)
    }, out: () => [...meshes[1]!.points] }
  },
  'a chain on her breast': () => {
    let gone = 0
    const [chain, breast] = [sheet({ name: 'chain' }, [500, 600, 5, 80], 4), sheet({ name: 'front' }, [400, 550, 200, 200], 0)]
    const of = new Dangle(chain, breast, [breast], [0, 1], [], METRE, (p) => { for (let o = 0; o < p.length; o += 3) p[o] = p[o]! + gone })
    return { of, step: (to, seconds) => {
      gone = to
      for (const each of [chain, breast]) aside(each, to)
      of.advance(seconds)
    }, out: () => [...chain.points] }
  },
  'a star on a chain, livelier than a real one': () => {
    let gone = 0
    const [chain, breast] = [sheet({ name: 'chain' }, [500, 600, 40, 60], 4), sheet({ name: 'front' }, [400, 550, 200, 200], 0)]
    const of = new Dangle(chain, breast, [breast], [0, 1], [], METRE, (p) => { for (let o = 0; o < p.length; o += 3) p[o] = p[o]! + gone }, 12)
    return { of, step: (to, seconds) => {
      gone = to
      for (const each of [chain, breast]) aside(each, to)
      of.advance(seconds)
    }, out: () => [...chain.points] }
  },
  'a star sewn on cloth, livelier than a real one': () => {
    const [star, sleeve] = [sheet({ name: 'star', role: 'charm', lively: 12, hang: { to: 'sleeve', at: [[500, 600]], free: [[500, 640]], layer: 1 } }, [495, 600, 10, 40], 3), sheet({ name: 'sleeve' }, [400, 550, 200, 200], 0)]
    const of = new Trinkets([star, sleeve], () => star.rest, 9.8 * METRE)
    return { of, step: (to, seconds) => {
      aside(sleeve, to)
      of.lay(seconds)
    }, out: () => [...star.points] }
  },
  'a star sewn on cloth': () => {
    const [star, sleeve] = [sheet({ name: 'star', role: 'charm', hang: { to: 'sleeve', at: [[500, 600]], free: [[500, 640]], layer: 1 } }, [495, 600, 10, 40], 3), sheet({ name: 'sleeve' }, [400, 550, 200, 200], 0)]
    const of = new Trinkets([star, sleeve], () => star.rest, 9.8 * METRE)
    return { of, step: (to, seconds) => {
      aside(sleeve, to)
      of.lay(seconds)
    }, out: () => [...star.points] }
  },
  'a charm on its pin': () => {
    const of = new CharmMotion({ landmarks: {}, arms: [{ scale: 0.7 }] } as unknown as VnextManifest, [0, 0, 0], [0, 0, 0, 0, -50, 0])
    return { of, step: (to, seconds) => of.advance([to, 0, 0], [1, 0, 0], [0, 0, 1], seconds), out: () => [of.across, of.out] }
  },
}

/** How it is at every tick, drawn so many times from one to the next, she going to and fro. */
function run({ of, step, out }: Swinging, times: number): number[][] {
  const clock = new ClothClock([of])
  const way = (tick: number) => 30 * Math.sin(Math.min(tick, 45) / 5)
  const seen: number[][] = []
  let from = 0
  clock.go(0, (_, __, seconds) => step(0, seconds))
  for (let k = 0; k < 75; k++) {
    for (let n = 1; n <= times; n++) {
      const to = n === times ? way(k + 1) : way(k) + (way(k + 1) - way(k)) * n / times
      clock.go(TICK / times, (share, _, seconds) => step(share === 1 ? to : from + (to - from) * share, seconds))
      from = to
    }
    seen.push(out())
  }
  return seen
}

/** How far apart two runs are, where most. */
const apart = (a: number[][], b: number[][]) => a.reduce((most, seen, k) => seen.reduce((far, v, o) => Math.max(far, Math.abs(v - b[k]![o]!)), most), 0)

for (const [name, make] of Object.entries(ALL)) {
  test(`${name} is as it is at 30 frames a second, to the bit, at 60 and 120`, () => {
    const at30 = run(make(), 1)
    assert.ok(at30.some(seen => seen.some((v, o) => Math.abs(v - at30[0]![o]!) > 0.01)), 'it swings')
    for (const times of [2, 4]) assert.equal(apart(run(make(), times), at30), 0, `${30 * times}`)
  })
}
