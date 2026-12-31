import type { VnextHang, VnextManifest, VnextPart } from './format'
import type { Mesh } from './hungpieces'
import type { TrunkMotion } from './trunk'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fabricOf, HangingCloth } from './cloth'
import { ClothClock, TICK } from './clothclock'
import { LIVELY } from './fabric'
import { madeOf } from './garment'
import { KNITTED } from './hungcoat'
import { HungPieces } from './hungpieces'

// What cloth does is asked here of some that feels most of what the body does: how much a figure's does is a matter of taste.
LIVELY.body = 0.875

const METRE = 1385
const satin = madeOf({ garments: [{ id: 'g', fabric: 'ribbon_satin', make: 'double' }], garmentsOnTrial: true }, { garment: 'g', name: 'any', role: 'trunk' }, KNITTED, KNITTED)!

/** A sheet of cells 5 wide from (x, y) of the drawing on, bowed as a chest is, `z` before the middle. */
function sheet(name: string, [x, y, w, h]: [number, number, number, number], z: number, hang?: VnextHang, garment?: string) {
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

/** One goes sideways, or, along 2, forward; with a broader one below it that is its own, or without. */
function figure(along = 0, below = false) {
  let gone = 0
  const trunk = { carryAll: (p: Float32Array) => { for (let o = along; o < p.length; o += 3) p[o] = p[o]! + gone } } as unknown as TrunkMotion
  const ribbon: VnextHang = { to: 'front', at: span(480, 600, 40), free: span(480, 780, 40), down: [[500, 600], [500, 780]], over: 'front', layer: 2 }
  const meshes = [sheet('front', [350, 450, 300, 400], 0, { to: 'body', layer: 1 }), sheet('one', [480, 600, 40, 180], 4, ribbon, 'g'), sheet('end', [495, 780, 10, 20], 5, { to: 'one', at: span(495, 780, 10), layer: 3 })]
  if (below) meshes.push(sheet('low', [465, 600, 70, 180], 2, { ...ribbon, at: span(465, 600, 70), free: span(465, 780, 70), layer: 1.5 }, 'g'))
  const pieces = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, trunk, part => part.garment ? satin : null)
  const drawn = meshes.map(({ points }) => points.slice())
  return { pieces, meshes, drawn, step: (to: number, seconds = 1 / 30) => {
    gone = to
    meshes.forEach(({ points }, n) => points.set(drawn[n]!.map((v, o) => o % 3 === along ? v + to : v)))
    pieces.advance(0, 500, 0, seconds)
  } }
}

test('what the package tells hangs is a net from where it is sewn on, and what is sewn to it is worked out with it', () => {
  const { pieces, meshes } = figure()
  assert.deepEqual(pieces.cloths.map(({ name }) => name), ['one'])
  assert.deepEqual([...pieces.worked].map(({ name }) => name), ['one', 'end'])
  // What only goes along with another has no net of its own, and is still held off what is under it as before.
  assert.deepEqual([...pieces.worked].filter(part => pieces.hangs(part)).map(({ name }) => name), [...new Set(pieces.cloths.map(({ name }) => name))])
  assert.ok(pieces.cloths[0]!.cloth instanceof HangingCloth && meshes.length === 3)
})

test('a ribbon stays as drawn while she stands; pulled aside it comes after, grows no longer, keeps before what it lies on, and is as drawn again', () => {
  const { pieces, meshes, drawn, step } = figure()
  for (let k = 0; k < 40; k++) step(0)
  meshes.forEach(({ points }, n) => assert.deepEqual(points, drawn[n]))
  const { cloth } = pieces.cloths[0]!
  const { net: { across, rest } } = cloth
  let [far, long, deep] = [0, 0, 0]
  const swing: number[] = []
  for (let k = 1; k <= 200; k++) {
    step(60 * Math.min(1, k / 6))
    for (let i = across; i < cloth.points.length / 3; i++) {
      const length = (p: ArrayLike<number>) => Math.hypot(...[0, 1, 2].map(z => p[i * 3 + z]! - p[(i - across) * 3 + z]!))
      long = Math.max(long, Math.abs(length(cloth.points) / length(rest) - 1))
    }
    const { points } = meshes[1]!
    for (let o = 0; o < points.length; o += 3) {
      const x = points[o]! - 60 * Math.min(1, k / 6)
      far = Math.max(far, Math.abs(x - drawn[1]![o]!))
      deep = Math.max(deep, 80 - (x - 500) ** 2 / 400 - points[o + 2]!)
    }
    swing.push(cloth.moved[cloth.moved.length - 3 - 3 * (across >> 1)]!)
  }
  assert.ok(far > 5, `${far}`)
  assert.ok(long < 0.01, `${long}`)
  assert.ok(deep < 1, `${deep}`)
  // Behind; past; and what is left after that is less than half.
  const past = Math.max(...swing.slice(6, 60))
  const again = Math.min(...swing.slice(swing.indexOf(past), 90))
  assert.ok(Math.min(...swing.slice(0, 8)) < -5 && past > 0 && -again < past / 2 + 0.5, `${past} ${again}`)
  meshes.forEach(({ points }, n) => points.forEach((v, o) => assert.ok(Math.abs(v - drawn[n]![o]! - (o % 3 ? 0 : 60)) < 0.02)))
})

test('small pieces keep on what they lie on however fast she goes, and are not thrown out of it once she stands', () => {
  // Forward, at 1.2 and 2.4 metres a second, then on at a third of one.
  for (const by of [56, 112]) {
    const { pieces, meshes, step } = figure(2)
    for (let k = 0; k < 5; k++) step(0)
    const { cloth } = pieces.cloths[0]!
    let [deep, jerk, gone] = [0, 0, 0]
    let was = cloth.moved.slice()
    for (let k = 1; k <= 150; k++) {
      gone += k <= 4 ? by : k <= 20 ? 15 : 0
      step(gone)
      const { points } = meshes[1]!
      for (let o = 0; o < points.length; o += 3) deep = Math.max(deep, 80 - (points[o]! - 500) ** 2 / 400 + gone - points[o + 2]!)
      if (k > 40) jerk = Math.max(jerk, ...cloth.moved.map((v, o) => Math.abs(v - was[o]!)))
      was = cloth.moved.slice()
    }
    assert.ok(deep < 1 && jerk < 0.5, `${by}: ${deep} ${jerk}`)
  }
})

test('what still settles under a small piece keeps it from going home, but once it goes it goes on, unless that is knocked', () => {
  const { pieces, step } = figure(0, true)
  const [low, one] = ['low', 'one'].map(of => pieces.cloths.find(({ name }) => name === of)!.cloth) as [HangingCloth, HangingCloth]
  let by = 0
  const own = low.advance.bind(low)
  low.advance = (drive, seconds) => {
    own(drive, seconds)
    low.points[low.points.length - 1] = low.points[low.points.length - 1]! + by
  }
  const stands = (frames: number, most: number, each: () => void) => {
    for (let k = 0; k < frames; k++) {
      by = k % 2 ? 0 : most
      step(60)
      each()
    }
  }
  for (let k = 0; k < 5; k++) step(0)
  for (let k = 1; k <= 6; k++) step(k * 10)
  // It goes to and fro by a third of a pixel.
  stands(120, 0.3, () => assert.ok(!one.going && !one.home))
  stands(200, 0, () => {
    if (!one.going) return
    let was = one.moved.slice()
    stands(150, 0.3, () => {
      assert.ok(one.going || one.home)
      assert.ok(apart([...one.moved], [...was]) < 0.1)
      was = one.moved.slice()
    })
  })
  assert.ok(one.home)
  stands(1, 3, () => assert.ok(!one.home))
})

test('as she sets out what was as drawn, or half way there, comes to hang by itself little by little', () => {
  const { pieces, step } = figure(0, true)
  // As if it had been drawn up to two pixels aside of where it hangs.
  for (const { cloth: { hangs, net: { across, rows } } } of pieces.cloths) {
    for (let i = across; i < across * rows; i++) hangs[i * 3] = hangs[i * 3]! + 2 * Math.floor(i / across) / (rows - 1)
  }
  let gone = 0
  let [most, far] = [0, 0]
  const last = pieces.cloths.map(({ cloth }) => cloth.moved.slice())
  const goes = (by: number) => {
    step(gone += by)
    most = far = 0
    pieces.cloths.forEach(({ cloth: { moved } }, n) => {
      most = Math.max(most, apart([...moved], [...last[n]!]))
      far = Math.max(far, ...moved.map(Math.abs))
      last[n]!.set(moved)
    })
  }
  const setsOut = () => {
    for (let k = 0; k < 30; k++) {
      goes(0.4)
      assert.ok(most < 0.5, `${k}: ${most}`)
    }
    assert.ok(far > 0.8, `${far}`)
  }
  for (let k = 0; k < 5; k++) goes(0)
  assert.ok(pieces.cloths.every(({ cloth }) => cloth.home))
  setsOut()
  const { cloth } = pieces.cloths.find(({ name }) => name === 'one')!
  for (let k = 0; !cloth.going && k < 300; k++) goes(0)
  const [from, stillFar] = [far, () => far]
  do goes(0)
  while (stillFar() > from / 2)
  assert.ok(cloth.going)
  setsOut()
})

test('a small stiff piece that is knocked comes to rest of itself', () => {
  const { pieces } = figure()
  const { cloth } = pieces.cloths[0]!
  const { net } = cloth
  for (const fabric of [satin, fabricOf({ ...satin.of!, shear: 200 })]) {
    const own = new HangingCloth(net, { ...fabric, stiff: true }, null)
    const [goal, off] = [net.rest.slice(), net.rest.map((v, o) => o % 3 === 0 ? v + 0.02 * (net.rest[1]! - net.rest[o + 1]!) : v)]
    const drive = { turn: 0, middle: 500, wind: 0, stirred: true }
    own.advance({ goal, ...drive }, 1 / 30)
    own.advance({ goal: off, ...drive }, 1 / 30)
    let last = Infinity
    for (let k = 0; k < 150; k++) {
      const was = own.points.slice()
      own.advance({ goal, ...drive }, 1 / 30)
      last = Math.max(...own.points.map((v, o) => Math.abs(v - was[o]!)))
    }
    assert.ok(last < 0.02, `${last}`)
  }
})

/** How far the furthest of two lists of numbers are from each other: told of all of them at once, a test that fails takes minutes to say so. */
const apart = (a: readonly number[], b: readonly number[]) => a.reduce((most, v, o) => Math.max(most, Math.abs(v - b[o]!)), 0)

test('small pieces are the same to the bit however many frames are really drawn, at each tick and once they hang again', () => {
  // Out in six ticks, held, and back in ten: the frames between two ticks are fed as they would be drawn.
  const way = (tick: number) => 60 * (tick < 30 ? Math.min(1, tick / 6) : Math.max(0, 1 - (tick - 30) / 10))
  const seen = [1, 2, 4].map((frames) => {
    const { pieces, meshes, drawn, step } = figure()
    const clock = new ClothClock([pieces])
    step(0, 0)
    clock.go(0, () => {})
    const ticks: number[][] = []
    let [from, to] = [0, 0]
    for (let k = 0; k < 250; k++) {
      for (let f = 1; f <= frames; f++) {
        const now = way(k) + (way(k + 1) - way(k)) * f / frames
        ;[from, to] = [to, f === frames ? way(k + 1) : now]
        clock.go(TICK / frames, (share, _, cloth) => step(share === 1 ? to : from + (to - from) * share, cloth))
      }
      ticks.push(meshes.flatMap(({ points }) => [...points]))
    }
    assert.equal(apart(meshes.flatMap(({ points }) => [...points]), drawn.flatMap(points => [...points])), 0)
    return ticks
  })
  assert.ok(seen[0]![20]!.some((v, o) => o % 3 === 2 && Math.abs(v - seen[0]![0]![o]!) > 0.01))
  for (const other of seen.slice(1)) assert.deepEqual(other.map((tick, k) => apart(tick, seen[0]![k]!)), other.map(() => 0))
})

/** A sleeve down her side, with a pocket on it, and a ribbon sewn on that by its upper end. */
function onSleeve() {
  const pocket: VnextHang = { to: 'sleeve', at: span(480, 580, 40), over: ['sleeve'], layer: 1 }
  const ribbon: VnextHang = { to: 'pocket', at: span(480, 600, 40), free: span(480, 720, 40), down: [[500, 600], [500, 720]], over: ['pocket', 'sleeve'], layer: 2 }
  const sleeve = sheet('sleeve', [420, 450, 160, 400], 0)
  const meshes: Mesh[] = [sheet('low', [350, 450, 300, 400], -300, { to: 'body', layer: 1 }), sheet('pocket', [480, 580, 40, 180], 2, pocket), sheet('ribbon', [480, 600, 40, 120], 5, ribbon, 'g'), { ...sleeve, part: { ...sleeve.part, role: 'sleeve' }, live: true, apart: true, named: true }]
  const trunk = { carryAll: () => {} } as unknown as TrunkMotion
  const pieces = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, trunk, part => part.garment ? satin : null)
  const drawn = meshes.map(({ points }) => points.slice())
  // Turned back about its upper end, as an arm is lifted behind her: what was its outside is under it.
  const turned = (p: Float32Array, c: number, s: number) => p.map((v, o) => {
    const [y, z] = [p[o - o % 3 + 1]! + 450, p[o - o % 3 + 2]!]
    return o % 3 === 1 ? y * c - z * s - 450 : o % 3 === 2 ? y * s + z * c : v
  })
  return { pieces, meshes, drawn, turned, step: (c: number, s: number) => {
    meshes.forEach(({ points }, n) => points.set(n === 3 && s !== 0 ? turned(drawn[3]!, c, s) : drawn[n]!))
    pieces.advance(0, 500, 0, 1 / 30)
  } }
}

test('what is sewn to a sleeve goes with it as it is lifted, and what is loose of that falls from it', () => {
  const { pieces, meshes, drawn, turned, step } = onSleeve()
  assert.deepEqual([...pieces.worked].map(({ name }) => name).sort(), ['pocket', 'ribbon'])
  for (let k = 0; k < 30; k++) step(1, 0)
  meshes.forEach(({ points }, n) => assert.equal(apart([...points], [...drawn[n]!]), 0))
  const lifted = (k: number) => {
    const u = Math.min(1, k / 20)
    return [(1 - u * u) / (1 + u * u), 2 * u / (1 + u * u)] as const
  }
  for (let k = 1; k <= 120; k++) step(...lifted(k))
  assert.ok(apart([...meshes[1]!.points], [...turned(drawn[1]!, 0, 1)]) < 0.01)
  const { cloth } = pieces.cloths[0]!
  const { net: { across, rows } } = cloth
  const at = (i: number) => [...cloth.points.subarray(i * 3, i * 3 + 3)]
  const [top, end] = [at(across >> 1), at(across * (rows - 1) + (across >> 1))]
  // As stiff as satin sewn double is made to stand, it is let down by a third of its length.
  assert.ok(end[1]! < top[1]! - 36, `${top} ${end}`)
  assert.ok(Math.hypot(...end.map((v, z) => v - top[z]!)) < 121)
  for (let k = 20; k >= 0; k--) step(...lifted(k))
  for (let k = 0; k < 200; k++) step(1, 0)
  meshes.forEach(({ points }, n) => assert.equal(apart([...points], [...drawn[n]!]), 0))
})

test('it lies on all that its package lists, and on nothing else', () => {
  const lies = (over: string | string[]) => {
    const own: VnextHang = { to: 'front', at: span(480, 600, 40), free: span(480, 780, 40), down: [[500, 600], [500, 780]], over, layer: 3 }
    const meshes = [sheet('front', [350, 450, 300, 400], 0, { to: 'body', layer: 1 }), sheet('high', [350, 450, 300, 400], 20, { to: 'body', layer: 2 }), sheet('one', [480, 600, 40, 180], 24, own, 'g')]
    meshes[1]!.live = true
    const drawn = meshes.map(({ points }) => points.slice())
    const pieces = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, { carryAll: () => {} } as unknown as TrunkMotion, part => part.garment ? satin : null)
    // The one between them comes forward.
    for (let k = 0; k < 60; k++) {
      meshes.forEach(({ points }, n) => points.set(drawn[n]!.map((v, o) => n === 1 && o % 3 === 2 ? v + Math.min(20, k) : v)))
      pieces.advance(0, 500, 0, 1 / 30)
    }
    return meshes[2]!.points.at(-1)! - drawn[2]!.at(-1)!
  }
  const [one, both, first] = [lies('front'), lies(['high', 'front']), lies(['front'])]
  assert.ok(one > 10 && both > 10 && first < 5, `${one} ${both} ${first}`)
})
