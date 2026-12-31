import type { Worn } from './dangle'
import type { VnextPart } from './format'
import assert from 'node:assert/strict'
import test from 'node:test'
import { Dangle } from './dangle'

const METRE = 1385
const part = { name: 'any', role: 'charm' } as VnextPart

/** A strip or a sheet of so many points across and down, `apart` from one to the next, from (x, y) on, `z` out. */
function net(across: number, down: number, apart: number, [x, y, z]: [number, number, number]): Worn {
  const points = new Float32Array(across * down * 3)
  const triangles: number[] = []
  for (let i = 0; i < across * down; i++) {
    points.set([x + i % across * apart, y - Math.floor(i / across) * apart, z], i * 3)
    if (i % across < across - 1 && i < across * (down - 1)) triangles.push(i, i + across, i + 1, i + 1, i + across, i + across + 1)
  }
  return { part, points, rest: points.slice(), drawn: points.slice(), triangles: Uint16Array.from(triangles) }
}

/** A chain 80 long before a breast that goes sideways, and out. */
function figure() {
  const chain = net(2, 21, 4, [0, 0, 4])
  const breast = net(41, 41, 7, [-140, 60, 0])
  let gone = [0, 0]
  const carry = (p: Float32Array) => { for (let o = 0; o < p.length; o += 3) { p[o]! += gone[0]!; p[o + 2]! += gone[1]! } }
  const dangle = new Dangle(chain, breast, [breast], [0, 1], [], METRE, carry)
  return { chain, dangle, step: (x: number, z = 0, seconds = 1 / 60) => {
    gone = [x, z]
    for (const each of [chain, breast]) { each.points.set(each.rest); carry(each.points) }
    dangle.advance(seconds)
  } }
}
const END = 40 * 3

test('a chain hangs as it was drawn, to the last bit, while she stands', () => {
  const { chain, step } = figure()
  for (let k = 0; k < 60; k++) {
    step(0)
    assert.deepEqual(chain.points, chain.rest)
  }
})

test('as she goes aside it comes after, swings on less and less as long as its length lets it, and hangs still after', () => {
  const { chain, dangle, step } = figure()
  const off: number[] = []
  step(0)
  for (let k = 1; k <= 140; k++) {
    const to = 40 * Math.min(1, k / 12)
    step(to)
    off.push(chain.points[END]! - chain.rest[END]! - to)
    // Held where it hangs, no link longer, nor in what is under it.
    for (const v of [0, 1]) assert.ok(Math.abs(chain.points[v * 3]! - chain.rest[v * 3]! - to) < 1e-3)
    assert.ok(dangle.faults.stretch < 0.03, `${dangle.faults.stretch}`)
    assert.ok(dangle.faults.sunk < 0.1, `${dangle.faults.sunk}`)
  }
  assert.ok(Math.min(...off) < -8, `lags ${Math.min(...off)}`)
  // Of its own accord it swings as a real one so long does, about half a second there and back, each time less far.
  const ends = off.map((v, k) => [v, k] as const).filter(([v, k]) => k > 12 && k < 100 && (v - off[k - 1]!) * (off[k + 1]! - v) < 0)
  assert.ok(ends.length >= 4)
  assert.ok(ends[0]![0] > 0.5)
  for (let k = 1; k < ends.length; k++) assert.ok(Math.abs(ends[k]![0]) < 0.8 * Math.abs(ends[k - 1]![0]), `${ends}`)
  const beat = (ends[2]![1] - ends[0]![1]) / 60
  assert.ok(beat > 0.35 && beat < 0.65, `${beat}`)
  assert.ok(off.slice(120).every(v => Math.abs(v) < 0.5), `still ${off.at(-1)}`)
})

test('as she comes forward it stays before her, however fast', () => {
  const { chain, dangle, step } = figure()
  step(0)
  for (let k = 1; k <= 60; k++) {
    step(0, 60 * Math.min(1, k / 6))
    assert.ok(dangle.faults.sunk < 0.1, `${dangle.faults.sunk}`)
  }
  assert.ok(chain.points.every(Number.isFinite))
})

test('it is where it would be anyway once it is put back and gone on from there', () => {
  const { chain, dangle, step } = figure()
  for (let k = 0; k < 20; k++) step(k)
  const kept = structuredClone(dangle.state)
  step(30)
  const once = chain.points.slice()
  dangle.state.at.set(kept.at)
  dangle.state.speed.set(kept.speed)
  dangle.state.pins.set(kept.pins)
  step(30)
  assert.deepEqual(chain.points, once)
})
