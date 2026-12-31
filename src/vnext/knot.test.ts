import type { VnextHang, VnextManifest, VnextPart } from './format'
import type { Mesh } from './hungpieces'
import type { TrunkMotion } from './trunk'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ClothClock, TICK } from './clothclock'
import { madeOf } from './garment'
import { KNITTED } from './hungcoat'
import { HungPieces } from './hungpieces'
import { Knotted, leans } from './knot'

const METRE = 1385
const satin = madeOf({ garments: [{ id: 'g', fabric: 'ribbon_satin', make: 'double' }], garmentsOnTrial: true }, { garment: 'g', name: 'any', role: 'trunk' }, KNITTED, KNITTED)!

/** A ribbon that hangs straight down for so many metres. */
const ribbon = (long: number, stands = 1) => new Knotted([0, -long / 2 * METRE], long, METRE, satin.of!, stands, 1)

/** Turns to and fro of what is let go of leaning: where each turn back is, in frames, and how far out. */
function turns(of: Knotted, frames = 120): [number, number][] {
  const went: number[] = []
  of.advance(0, 0, 0.3, 0)
  for (let k = 0; k < frames; k++) {
    of.advance(0, 0, 0, TICK / 8)
    went.push(of.turned)
  }
  return went.flatMap((v, k): [number, number][] => k > 0 && k + 1 < went.length && Math.abs(v) >= Math.abs(went[k - 1]!) && Math.abs(v) > Math.abs(went[k + 1]!) ? [[k, v]] : [])
}

test('it swings as often as a ribbon of that length and weight does that is held at its end, and stiffer or shorter more often', () => {
  // A chain swings by 1.446 of its fall over its length, a rod by 1.5; the air goes along.
  const { weight } = satin.of!
  const chain = (long: number) => Math.sqrt(1.446 * 9.8 / long * weight / (weight + 0.048)) / (2 * Math.PI)
  const long = ribbon(0.3).beats
  assert.ok(long > chain(0.3) && long < chain(0.3) * 1.03, `${long} ${chain(0.3)}`)
  assert.ok(ribbon(0.08).beats > ribbon(0.14).beats * 1.2)
  assert.ok(ribbon(0.08, 2).beats > ribbon(0.08).beats * 1.2)
  const [first, second] = turns(ribbon(0.134), 400)
  const half = 0.5 / ribbon(0.134).beats / Math.sqrt(1 - 0.3 ** 2)
  assert.ok(Math.abs((second![0] - first![0]) * TICK / 8 / half - 1) < 0.03)
})

test('it goes past once, and after that by no more than two fifths, and hangs within two seconds, to the bit in the end', () => {
  for (const long of [0.07, 0.134, 0.2, 0.5]) {
    const of = ribbon(long)
    const all = turns(ribbon(long), 480)
    assert.ok(all[0]![1] > 0)
    all.slice(1).forEach(([, v], k) => assert.ok(Math.abs(v) <= Math.abs(all[k]![1]) * 0.4, `${long}: ${v} after ${all[k]![1]}`))
    of.advance(0, 0, 0.3, 0)
    for (let k = 0; k < 60; k++) of.advance(0, 0, 0, TICK)
    assert.ok(Math.abs(of.turned) < 0.3 * 0.02, `${long}: ${of.turned}`)
    for (let k = 0; k < 180; k++) of.advance(0, 0, 0, TICK)
    assert.equal(of.turned, 0)
  }
})

test('it hangs down as what it is tied on leans, is left behind by that, and is turned as far as told', () => {
  const of = ribbon(0.3)
  of.advance(0, 0, 0.2, 0)
  assert.ok(Math.abs(of.turned + 0.2) < 0.02)
  const back = ribbon(0.134)
  back.advance(0, 0, 0, 0)
  back.advance(20, 0, 0, TICK)
  assert.ok(back.turned < 0)
  const p = Float64Array.of(5, 5 - 100, 7)
  back.swing(p, 5, 5)
  assert.ok(p[0]! < 5 && p[2] === 7 && Math.abs((p[0]! - 5) ** 2 + (p[1]! - 5) ** 2 - 1e4) < 1e-8)
  assert.ok(Math.abs(leans([0, -1], [Math.sin(0.3), -Math.cos(0.3)]) - 2 * Math.tan(0.15)) < 1e-12)
  // All at once is another pose: it hangs there as it did.
  const { turned } = back
  back.advance(900, 300, 0, TICK, true)
  assert.ok(Math.abs(back.turned - turned) < 1e-12)
})

function sheet(name: string, [x, y, w, h]: [number, number, number, number], z: number, hang?: VnextHang, garment?: string): Mesh {
  const [across, rows] = [w / 5 + 1, h / 5 + 1]
  const drawn = new Float32Array(across * rows * 3)
  const points = new Float32Array(across * rows * 3)
  const triangles: number[] = []
  for (let i = 0; i < across * rows; i++) {
    const [u, v] = [x + i % across * 5, y + Math.floor(i / across) * 5]
    drawn.set([u, v, 0], i * 3)
    points.set([u, -v, z + 80 - (u - 500) ** 2 / 400], i * 3)
    if (i % across === across - 1 || i >= across * (rows - 1)) continue
    triangles.push(i, i + across, i + 1, i + 1, i + across, i + across + 1)
  }
  return { part: { name, role: 'trunk', material: 'garment', bias: 0, ...(hang && { hang }), ...(garment && { garment }) } as VnextPart, points, triangles: Uint16Array.from(triangles), drawn, live: false }
}
const span = (x: number, y: number, w: number) => Array.from({ length: w / 5 + 1 }, (_, i): [number, number] => [x + i * 5, y])

/** A ribbon sewn to something `size` big, that is on her front; she goes sideways. */
function figure(size: [number, number, number, number] = [480, 585, 40, 30], wide = 40, cloth = false) {
  let gone = 0
  const trunk = { carryAll: (p: Float32Array) => { for (let o = 0; o < p.length; o += 3) p[o] = p[o]! + gone } } as unknown as TrunkMotion
  const left = 500 - wide / 2
  const one: VnextHang = { to: 'knot', at: span(left, 600, wide), free: span(left, 780, wide), down: [[500, 600], [500, 780]], over: 'front', layer: 2 }
  const knot: VnextHang = { to: 'front', at: span(size[0], size[1], size[2]), layer: 3, over: 'front', ...(cloth && { free: span(size[0], size[1] + size[3], size[2]), down: [[500, size[1]], [500, size[1] + size[3]]] }) }
  const meshes = [sheet('front', [350, 450, 300, 400], 0, { to: 'body', layer: 1 }), sheet('one', [left, 600, wide, 180], 4, one, 'g'), sheet('knot', size, 8, knot, cloth ? 'g' : undefined)]
  const drawn = meshes.map(({ points }) => points.slice())
  const pieces = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, trunk, part => part.garment ? satin : null)
  return { pieces, meshes, drawn, step: (to: number, seconds = TICK) => {
    gone = to
    meshes.forEach(({ points }, n) => points.set(drawn[n]!.map((v, o) => o % 3 === 0 ? v + to : v)))
    pieces.advance(0, 500, 0, seconds)
  } }
}
const swings = ({ pieces }: ReturnType<typeof figure>) => pieces.fickle.some(of => of instanceof Knotted)

test('only what is sewn to a small thing that is no cloth, over less than it hangs down, is tied', () => {
  assert.ok(swings(figure()))
  assert.ok(!swings(figure([480, 585, 40, 30], 40, true)), 'a knot of cloth hangs by itself')
  assert.ok(!swings(figure([400, 560, 200, 60])), 'too big for a knot')
  assert.ok(!swings(figure([395, 590, 210, 15], 200)), 'a panel on a belt')
})

test('what is tied stays as drawn to the bit while she stands, goes further than its cloth alone when she goes, and is as drawn again', () => {
  const [tied, sewn] = [figure(), figure([480, 585, 40, 30], 40, true)]
  const [far, farSewn] = [tied, sewn].map((of) => {
    for (let k = 0; k < 40; k++) of.step(0)
    of.meshes.forEach(({ points }, n) => assert.deepEqual(points, of.drawn[n]))
    let most = 0
    for (let k = 0; k < 60; k++) {
      const by = 30 * Math.sin(k / 30 * 2 * Math.PI)
      of.step(by)
      const { points } = of.meshes[1]!
      const o = points.length - 3
      most = Math.max(most, Math.abs(points[o]! - of.drawn[1]![o]! - by))
    }
    return most
  })
  assert.ok(far! > farSewn! * 1.2, `${far} ${farSewn}`)
  for (let k = 0; k < 30 * 12; k++) tied.step(0)
  tied.meshes.forEach(({ points }, n) => assert.deepEqual(points, tied.drawn[n]))
})

test('at its end it goes past once, by two fifths of that at most once more, and stops within two seconds', () => {
  const of = figure()
  for (let k = 0; k < 10; k++) of.step(k * 6)
  const went: number[] = []
  const o = of.drawn[1]!.length - 3
  for (let k = 0; k < 90; k++) {
    of.step(54)
    went.push(of.meshes[1]!.points[o]! - of.drawn[1]![o]! - 54)
  }
  const past = Math.max(...went)
  const then = went.slice(went.indexOf(past))
  const again = -Math.min(...then)
  assert.ok(past > 2, `${past}`)
  assert.ok(again <= past * 0.4, `${again} after ${past}`)
  assert.ok(went.slice(60).every(v => Math.abs(v - went.at(-1)!) < 0.3), `${went.slice(60)}`)
})

test('it is the same to the bit at each tick however many frames are drawn', () => {
  const run = (times: number) => {
    const of = figure()
    const clock = new ClothClock([of.pieces])
    const out: Float32Array[] = []
    let last = 0
    for (let k = 0; k <= 90 * times; k++) {
      const s = Math.min(k / times, 45) / 30
      const to = Math.round(40 * Math.sin(s * 9))
      const from = last
      // From tick to tick evenly, as a pose is eased.
      const goal = times === 1 ? to : (() => {
        const tick = Math.floor(k / times)
        const at = (n: number) => Math.round(40 * Math.sin(Math.min(n, 45) / 30 * 9))
        return at(tick) + (at(tick + 1) - at(tick)) * (k % times) / times
      })()
      clock.go(k ? TICK / times : 0, (share, _, seconds) => of.step(from + (goal - from) * share, seconds))
      last = goal
      if (k % times === 0) out.push(of.meshes[1]!.points.slice())
    }
    return out
  }
  const [one, two, four] = [run(1), run(2), run(4)]
  const apart = (all: Float32Array[]) => Math.max(...all.map((seen, k) => seen.reduce((far, v, o) => Math.max(far, Math.abs(v - one[k]![o]!)), 0)))
  assert.equal(apart(two), 0)
  assert.equal(apart(four), 0)
})
