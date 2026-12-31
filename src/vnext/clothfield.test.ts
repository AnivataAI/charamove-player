import type { VnextHang, VnextManifest, VnextPart, VnextPlace } from './format'
import type { TrunkMotion } from './trunk'
import assert from 'node:assert/strict'
import test from 'node:test'
import { ClothClock, TICK } from './clothclock'
import { fieldOf, meeting } from './clothfield'
import { madeOf } from './garment'
import { KNITTED } from './hungcoat'
import { HungPieces } from './hungpieces'

const METRE = 1385
const cotton = madeOf({ garments: [{ id: 'g', fabric: 'shirting_plain', make: 'double' }], garmentsOnTrial: true }, { garment: 'g', name: 'any', role: 'trunk' }, KNITTED, KNITTED)!

/** Round her at `a` from straight before her, `s` of the way from the neck to where it ends: shoulders, so far out of them. */
function shoulders(a: number, s: number, out: number): [number, number, number] {
  const r = 70 + 190 * s + out
  return [500 + r * Math.sin(a), -500 - 40 * s - 130 * s * s + out, 0.6 * r * Math.cos(a)]
}

/** A piece round her from one angle to another, cut into what is drawn before and behind; all round where that is a whole turn. */
function round(name: string, [from, to]: [number, number], [top, end]: [number, number], out: number, hang?: VnextHang, garment?: string) {
  const [turns, rows] = [Math.round((to - from) / 0.06), 14]
  const [points, drawn, triangles]: [number[], number[], number[]] = [[], [], []]
  for (let c = 0; c < turns; c++) {
    const each = [c, c + 1].map(k => from + (to - from) * (k === turns && to - from > 6.28 ? 0 : k) / turns)
    const behind = Number(Math.cos(from + (to - from) * (c + 0.5) / turns) < 0)
    for (let r = 0; r <= rows; r++) {
      for (const a of each) {
        const p = shoulders(a, top + (end - top) * r / rows, out)
        points.push(...p)
        drawn.push(p[0], -p[1], behind)
      }
      const i = points.length / 3 - 2
      if (r < rows) triangles.push(i, i + 2, i + 1, i + 1, i + 2, i + 3)
    }
  }
  return { part: { name, role: 'trunk', material: 'garment', bias: 0, ...(hang && { hang }), ...(garment && { garment }) } as VnextPart, points: Float32Array.from(points), triangles: Uint16Array.from(triangles), drawn: Float32Array.from(drawn), live: false }
}

function line([from, to]: [number, number], s: number, out: number, n = 40): VnextPlace[] {
  return Array.from({ length: n + 1 }, (_, k) => {
  const a = from + (to - from) * (k + (k < n / 2 ? 0.001 : -0.001)) / n
  const [x, y] = shoulders(a, s, out)
  return [x, -y, Math.cos(a) < 0 ? 1 : 0]
})
}

const OPEN: [number, number] = [0.5, 2 * Math.PI - 0.5]
const WHOLE: [number, number] = [0, 2 * Math.PI]

function figure(reach: [number, number]) {
  const collar: VnextHang = { to: 'shirt', at: line(reach, 0.05, 6), free: line(reach, 0.9, 6), layer: 2 }
  const meshes = [round('shirt', WHOLE, [0, 1], 0, { to: 'body', layer: 1 }), round('collar', reach, [0.05, 0.9], 6, collar, 'g')]
  const drawn = meshes.map(({ points }) => points.slice())
  let gone = 0
  const trunk = { carryAll: (p: Float32Array) => { for (let o = 2; o < p.length; o += 3) p[o] = p[o]! + gone } } as unknown as TrunkMotion
  const pieces = new HungPieces({ landmarks: { armpit: 680 } } as VnextManifest, meshes, METRE, trunk, part => part.garment ? cotton : null)
  return { pieces, meshes, drawn, step: (to: number, seconds = 1 / 30) => {
    gone = to
    meshes.forEach(({ points }, n) => points.set(drawn[n]!.map((v, o) => o % 3 === 2 ? v + to : v)))
    pieces.advance(0, 500, 0, seconds)
  } }
}

const apart = (a: ArrayLike<number>, b: ArrayLike<number>) => Array.from(a).reduce((most, v, o) => Math.max(most, Math.abs(v - b[o]!)), 0)

test('a net goes round behind her from where a piece is sewn on to where it is free, with cells that are alike', () => {
  for (const reach of [OPEN, WHOLE]) {
    const { points, triangles } = round('collar', reach, [0.05, 0.9], 6)
    const at = (s: number) => line(reach, s, 6).map(([x, y, back]) => {
      const [turn, all] = [[...points.keys()].filter(o => o % 3 === 0), [Infinity, 0]]
      for (const o of turn) {
        const far = (points[o]! - x) ** 2 + (points[o + 1]! + y) ** 2 + (points[o + 2]! < 0 === (back === 1) ? 0 : 1e6)
        if (far < all[0]!) [all[0], all[1]] = [far, o / 3]
      }
      return all[1]!
    })
    if (reach === WHOLE) {
      for (const l of [at(0.05), at(0.9)]) assert.ok(apart(points.subarray(l[0]! * 3, l[0]! * 3 + 3), points.subarray(l.at(-1)! * 3, l.at(-1)! * 3 + 3)) < 20)
    }
    const ends = (l: number[]) => reach === WHOLE ? [...l.slice(0, -1), l[0]!] : l
    const found = fieldOf({ points, triangles }, ends(at(0.05)), ends(at(0.9)), 20, [160, 40])!
    const { across, rows, closed, rest, along, down } = found
    assert.equal(closed, reach === WHOLE)
    const p = (r: number, c: number) => rest.subarray((r * across + c % across) * 3, (r * across + c % across) * 3 + 3)
    const far = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0]! - b[0]!, a[1]! - b[1]!, a[2]! - b[2]!)
    const last = Array.from({ length: closed ? across : across - 1 }, (_, c) => far(p(rows - 1, c), p(rows - 1, c + 1)))
    assert.ok(Math.max(...last) < 1.3 * Math.min(...last), `${Math.min(...last)} ${Math.max(...last)}`)
    const deep = Array.from({ length: (rows - 1) * across }, (_, i) => far(p(Math.floor(i / across), i % across), p(Math.floor(i / across) + 1, i % across)))
    assert.ok(Math.max(...deep) < 2.2 * Math.min(...deep), `${Math.min(...deep)} ${Math.max(...deep)}`)
    // It is as much behind her as before, and each vertex is where its place on the net tells.
    assert.ok(Math.min(...rest.filter((_, o) => o % 3 === 2)) < -100)
    for (let v = 0; v < along.length; v++) {
      const [c, r] = [Math.min(Math.floor(along[v]!), closed ? across - 1 : across - 2), Math.min(Math.floor(down[v]!), rows - 2)]
      const [u, w] = [along[v]! - c, down[v]! - r]
      const own = [0, 1, 2].map(z => (p(r, c)[z]! * (1 - u) + p(r, c + 1)[z]! * u) * (1 - w) + (p(r + 1, c)[z]! * (1 - u) + p(r + 1, c + 1)[z]! * u) * w)
      assert.ok(far(own, points.subarray(v * 3, v * 3 + 3)) < 4, `${v}: ${far(own, points.subarray(v * 3, v * 3 + 3))}`)
    }
  }
})

test('two lines that nothing joins make no net', () => {
  const { points, triangles } = round('collar', OPEN, [0.05, 0.9], 6)
  assert.equal(fieldOf({ points: Float32Array.from([...points, ...points].map((v, o) => o < points.length ? v : v + 5000)), triangles: Uint16Array.from([...triangles, ...triangles].map((v, t) => t < triangles.length ? v : v + points.length / 3)) }, [0, 2, 4], [points.length / 3 + 28, points.length / 3 + 30, points.length / 3 + 32], 20, [160, 40]), null)
})

test('a line meets the furthest of what it goes through, that is near enough', () => {
  const [points, triangles] = [Float32Array.from([-9, -9, 0, 9, -9, 0, 0, 9, 0, -9, -9, 5, 9, -9, 5, 0, 9, 5]), Uint16Array.from([0, 1, 2, 3, 4, 5])]
  const from = [0, 0, 0, 0, 0, 20]
  const way = [0, 0, 0, 0, 0, 1]
  assert.equal(meeting({ points, triangles }, from, way, 3, -30, 0)!.far, -15)
  assert.equal(meeting({ points, triangles }, from, way, 3, -30, -16)!.far, -20)
  assert.equal(meeting({ points, triangles }, from, way, 3, -10, 0), null)
})

test('a collar sewn on all round her neck hangs behind her as before her, off her shoulders, and is as drawn again', () => {
  for (const reach of [OPEN, WHOLE]) {
    const { pieces, meshes, drawn, step } = figure(reach)
    assert.deepEqual(pieces.unlaid, [])
    const { cloth: { net } } = pieces.cloths[0]!
    assert.equal(net.closed, reach === WHOLE)
    for (let k = 0; k < 40; k++) step(0)
    meshes.forEach(({ points }, n) => assert.equal(apart(points, drawn[n]!), 0))
    const far = { before: 0, behind: 0, deep: 0 }
    for (let k = 1; k <= 170; k++) {
      const to = 60 * (k < 60 ? Math.min(1, k / 6) : Math.max(0, 1 - (k - 60) / 6))
      step(to)
      const { points } = meshes[1]!
      for (let o = 0; o < points.length; o += 3) {
        const [x, y, z] = [points[o]! - 500, points[o + 1]!, points[o + 2]! - to]
        const by = Math.hypot(x - drawn[1]![o]! + 500, y - drawn[1]![o + 1]!, z - drawn[1]![o + 2]!)
        const side = drawn[1]![o + 2]! < 0 ? 'behind' : 'before'
        far[side] = Math.max(far[side], by)
        // How far it is into the shoulders, measured straight down.
        const s = (Math.hypot(x, z / 0.6) - 70) / 190
        if (s > 0.05 && s < 0.95) far.deep = Math.max(far.deep, -500 - 40 * s - 130 * s * s - y)
      }
    }
    assert.ok(far.before > 3 && far.behind > 3, JSON.stringify(far))
    assert.ok(far.deep < 2, JSON.stringify(far))
    meshes.forEach(({ points }, n) => assert.equal(apart(points, drawn[n]!), 0))
  }
})

test('what goes round her is the same to the bit however many frames are really drawn', () => {
  const way = (tick: number) => 60 * (tick < 30 ? Math.min(1, tick / 6) : Math.max(0, 1 - (tick - 30) / 10))
  const seen = [1, 2, 4].map((frames) => {
    const { pieces, meshes, step } = figure(OPEN)
    const clock = new ClothClock([pieces])
    step(0, 0)
    clock.go(0, () => {})
    const ticks: Float32Array[] = []
    let [from, to] = [0, 0]
    for (let k = 0; k < 50; k++) {
      for (let f = 1; f <= frames; f++) {
        const now = way(k) + (way(k + 1) - way(k)) * f / frames
        ;[from, to] = [to, f === frames ? way(k + 1) : now]
        clock.go(TICK / frames, (share, _, cloth) => step(share === 1 ? to : from + (to - from) * share, cloth))
      }
      ticks.push(meshes[1]!.points.slice())
    }
    return ticks
  })
  assert.ok(apart(seen[0]![20]!, seen[0]![0]!) > 1)
  for (const other of seen.slice(1)) other.forEach((tick, k) => assert.equal(apart(tick, seen[0]![k]!), 0))
})
