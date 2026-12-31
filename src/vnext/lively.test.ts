import type { Worn } from './dangle'
import type { VnextManifest, VnextPart } from './format'
import assert from 'node:assert/strict'
import test from 'node:test'
import { CharmMotion } from './charm'
import { Dangle } from './dangle'
import { swingOf } from './lively'
import { Trinkets } from './trinkets'

const METRE = 1385
const G = 9.8 * METRE

test('told nothing, all is as a real one so long', () => {
  assert.deepEqual(swingOf(G, 50, 1, 0.2), { pull: G / 50, thrown: 1, rubs: 0.2 })
})

test('so many times livelier it goes so many times further, and swings no slower than in nine tenths of a second', () => {
  for (const lively of [2, 8, 20]) {
    for (const long of [20, 60, 400]) {
      const { pull, thrown } = swingOf(G, long, lively, 0.2)
      assert.ok(Math.abs(thrown / pull - lively * long / G) < 1e-9)
      assert.ok(2 * Math.PI / Math.sqrt(pull) <= Math.max(0.9, 2 * Math.PI / Math.sqrt(G / long)) + 1e-9)
    }
  }
})

/** Tiles of cells 5 wide, where `on` says so. */
function tiles(wide: number, high: number, on: (x: number, y: number) => boolean, z: number, part: Partial<VnextPart> = {}): Worn & { drawn: Float32Array } {
  const at = new Map<string, number>()
  const all: number[] = []
  const place = (x: number, y: number) => {
    const key = `${x} ${y}`
    if (!at.has(key)) { at.set(key, all.length / 3); all.push(x * 5, -y * 5, z) }
    return at.get(key)!
  }
  const triangles: number[] = []
  for (let y = 0; y < high; y++) {
    for (let x = 0; x < wide; x++) {
      if (on(x, y)) triangles.push(place(x, y), place(x, y + 1), place(x + 1, y), place(x + 1, y), place(x, y + 1), place(x + 1, y + 1))
    }
  }
  const rest = Float32Array.from(all)
  return { part: { name: 'any', role: 'charm', ...part } as VnextPart, points: rest.slice(), rest, drawn: Float32Array.from(all, (v, o) => o % 3 === 1 ? -v : o % 3 === 2 ? 0 : v), triangles: Uint16Array.from(triangles) }
}

/** A cord 10 long and 60 down, then a plate 45 wide under it; she goes 40 aside in a fifth of a second, and stops. */
function plate(lively: number, folded = false) {
  const own = tiles(9, 21, (x, y) => y >= 12 || (x === 4), 4)
  if (folded) own.rest.forEach((v, o) => { if (o % 3 === 1 && v < -80) own.rest[o] = -160 - v })
  const breast = tiles(60, 50, () => true, 0)
  breast.rest.forEach((_, o) => { if (o % 3 === 0) breast.rest[o]! -= 130; if (o % 3 === 1) breast.rest[o]! += 60 })
  breast.points.set(breast.rest)
  let gone = 0
  const carry = (p: Float32Array) => { for (let o = 0; o < p.length; o += 3) p[o]! += gone }
  const top = [...own.rest.keys()].filter(o => o % 3 === 1 && own.rest[o] === 0).map(o => (o - 1) / 3)
  const dangle = new Dangle(own, breast, [breast], top, [], METRE, carry, lively)
  const low = [...own.rest.keys()].filter(o => o % 3 === 1 && own.rest[o] === (folded ? -80 : -105)).map(o => (o - 1) / 3)[4]!
  const seen: number[] = []
  let held = 0
  for (let k = 0; k <= 150; k++) {
    gone = 40 * Math.min(1, k / 12)
    for (const each of [own, breast]) { each.points.set(each.rest); carry(each.points) }
    dangle.advance(1 / 60)
    seen.push(own.points[low * 3]! - own.rest[low * 3]! - gone)
    for (const v of top) held = Math.max(held, Math.abs(own.points[v * 3]! - own.rest[v * 3]! - gone))
  }
  return { seen, held }
}

/** Where it turns back once she has stopped, of what goes further than a tenth of the most. */
const ends = (seen: number[], from: number, most = Math.max(...seen.map(Math.abs))) => seen.filter((v, k) => k > from && k < seen.length - 1 && Math.abs(v) > most / 10 && (v - seen[k - 1]!) * (seen[k + 1]! - v) < 0)

test('a thing on a chain, told to be livelier, swings further, past once and is still in two seconds, and what holds it does not give', () => {
  const [real, lively] = [plate(1), plate(12)]
  const most = (seen: number[]) => Math.max(...seen.map(Math.abs))
  assert.ok(most(lively.seen) > 1.3 * most(real.seen), `${most(lively.seen)} ${most(real.seen)}`)
  assert.ok(lively.held < 1e-3)
  assert.ok(ends(lively.seen, 30).length <= 1, `${ends(lively.seen, 30)}`)
  assert.ok(lively.seen.slice(132).every(v => Math.abs(v) < 1), `${lively.seen.slice(132)}`)
})

test('so does one on its pin, and one sewn on cloth', () => {
  const pinned = (lively: number) => {
    const charm = new CharmMotion({ landmarks: {}, arms: [{ scale: 0.7 }] } as unknown as VnextManifest, [0, 0, 0], [0, 0, 0, 0, -50, 0], 0, lively)
    return Array.from({ length: 150 }, (_, k) => {
      charm.advance([10 * Math.min(1, k / 20), 0, 0], [1, 0, 0], [0, 0, 1], 1 / 60)
      return 50 * charm.across
    })
  }
  const sewn = (lively: number) => {
    const star = tiles(2, 10, () => true, 3, { name: 'star', lively, hang: { to: 'sleeve', at: [[5, 0]], free: [[5, 50]], layer: 1 } })
    const sleeve = tiles(40, 40, () => true, 0, { name: 'sleeve', role: 'trunk' })
    sleeve.rest.forEach((_, o) => { if (o % 3 === 0) sleeve.rest[o]! -= 90; if (o % 3 === 1) sleeve.rest[o]! += 60 })
    sleeve.points.set(sleeve.rest)
    const all = new Trinkets([star, sleeve], part => part === star.part ? star.rest : sleeve.rest, G)
    return Array.from({ length: 150 }, (_, k) => {
      const gone = 10 * Math.min(1, k / 20)
      sleeve.points.set(sleeve.rest.map((v, o) => o % 3 === 0 ? v + gone : v))
      all.lay(k === 0 ? 0 : 1 / 60)
      const o = star.rest.findIndex((v, o) => o % 3 === 1 && v === -50) - 1
      return star.points[o]! - star.rest[o]! - gone
    })
  }
  for (const [name, of] of Object.entries({ pinned, sewn })) {
    const [real, lively] = [of(1), of(10)].map(seen => Math.max(...seen.map(Math.abs))) as [number, number]
    assert.ok(lively > 2 * real && real > 0, `${name} ${lively} ${real}`)
    assert.ok(ends(of(10), 30).length <= 2, `${name} ${ends(of(10), 30)}`)
    assert.ok(of(10).slice(140).every(v => Math.abs(v) < 1), `${name}`)
  }
})

test('she turns whole, and all that hangs is left behind by where it hangs, which goes round with her', () => {
  // It hangs 100 before the line she turns about: a tenth of a radian takes that 10 to the side x grows to.
  const turn = (k: number) => 0.1 * Math.min(1, k / 20)
  const charm = new CharmMotion({ landmarks: {}, arms: [{ scale: 0.7 }] } as unknown as VnextManifest, [0, 0, 100], [0, 0, 100, 0, -50, 100], 0, 10)
  const moved = new CharmMotion({ landmarks: {}, arms: [{ scale: 0.7 }] } as unknown as VnextManifest, [0, 0, 100], [0, 0, 100, 0, -50, 100], 0, 10)
  const star = tiles(2, 10, () => true, 103, { name: 'star', lively: 10, hang: { to: 'sleeve', at: [[5, 0]], free: [[5, 50]], layer: 1 } })
  const sleeve = tiles(40, 40, () => true, 100, { name: 'sleeve', role: 'trunk' })
  sleeve.rest.forEach((_, o) => { if (o % 3 === 0) sleeve.rest[o]! -= 90; if (o % 3 === 1) sleeve.rest[o]! += 60 })
  sleeve.points.set(sleeve.rest)
  const all = new Trinkets([star, sleeve], part => part === star.part ? star.rest : sleeve.rest, G)
  const low = star.rest.findIndex((v, o) => o % 3 === 1 && v === -50) - 1
  const [own, breast] = [tiles(8, 8, () => true, 103), tiles(40, 40, () => true, 100)]
  breast.rest.forEach((_, o) => { if (o % 3 === 0) breast.rest[o]! -= 80; if (o % 3 === 1) breast.rest[o]! += 60 })
  breast.points.set(breast.rest)
  const chain = new Dangle(own, breast, [breast], [...own.rest.keys()].filter(o => o % 3 === 1 && own.rest[o] === 0).map(o => (o - 1) / 3), [], METRE, undefined, 10)
  const end = own.rest.findIndex((v, o) => o % 3 === 1 && v === -40) - 1
  const most = [0, 0, 0, 0]
  for (let k = 0; k < 60; k++) {
    charm.advance([0, 0, 100], [1, 0, 0], [0, 0, 1], 1 / 60, turn(k))
    moved.advance([100 * turn(k), 0, 100], [1, 0, 0], [0, 0, 1], 1 / 60)
    all.lay(k === 0 ? 0 : 1 / 60, turn(k))
    chain.advance(k === 0 ? 0 : 1 / 60, turn(k))
    ;[50 * charm.across, 50 * moved.across, star.points[low]! - star.rest[low]!, own.points[end]! - own.rest[end]!].forEach((v, n) => { if (Math.abs(v) > Math.abs(most[n]!)) most[n] = v })
  }
  assert.ok(Math.abs(most[0]! - most[1]!) < 1e-6, `${most}`)
  assert.ok(Math.sign(most[2]!) === -1 && most[2]! < -1, `${most}`)
  assert.ok(most[3]! < -0.2, `${most}`)
})

test('two points of a thing in one place, as where the cloth it was cut from folds, do not end it', () => {
  assert.ok(plate(12, true).seen.every(Number.isFinite))
})
