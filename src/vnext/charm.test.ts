import type { Vec3 } from './math'
import assert from 'node:assert/strict'
import test from 'node:test'
import { CharmMotion } from './charm'

const PIN: Vec3 = [500, -400, 60]
/** A metre is 1000 / 0.5 of these pixels on a figure without legs whose arm is as drawn. */
const FIGURE = { landmarks: {}, legs: undefined, arms: [{ scale: 0.5 }, { scale: 0.5 }] } as unknown as ConstructorParameters<typeof CharmMotion>[0]
const DEEP = 45
const made = () => new CharmMotion(FIGURE, PIN, [...PIN, PIN[0] - 9, PIN[1] - 20, PIN[2], PIN[0], PIN[1] - DEEP, PIN[2]])

/** Its angles in each frame of `seconds`, its pin `way(t)` from where it was drawn. */
function swung(way: (t: number) => Vec3, seconds: number, rate = 30): [number, number][] {
  const charm = made()
  return Array.from({ length: Math.round(seconds * rate) + 1 }, (_, i) => {
    const at = way(i / rate)
    charm.advance(PIN.map((p, z) => p + at[z]!), [1, 0, 0], [0, 0, 1], i === 0 ? 0 : 1 / rate)
    return [charm.across, charm.out]
  })
}

test('a charm taken along at one speed hangs plumb, whichever way it goes', () => {
  for (const way of [[90, 0, 0], [0, 0, 90], [-60, 0, -60]] as const) {
    for (const [across, out] of swung(t => [way[0] * (t + 1), 0, way[2] * (t + 1)], 6).slice(-60)) assert.ok(Math.abs(across) < 1e-4 && out < 1e-4, `${across} ${out}`)
  }
})

test('a charm walked with stays hanging: it does not climb from step to step', () => {
  const all = swung(t => [6 * Math.sin(Math.PI * 2 * t), 4 * Math.sin(Math.PI * 4 * t), 14 * Math.sin(Math.PI * 4 * t)], 8)
  const tall = all.map(([across, out]) => Math.cos(across) * Math.cos(out))
  assert.ok(Math.max(...all.map(([, out]) => out)) > 0.03)
  assert.ok(Math.min(...tall) > 0.8, `${Math.min(...tall)}`)
  assert.ok(Math.min(...tall.slice(120)) > Math.min(...tall.slice(30, 120)) - 0.01)
})

test('a charm brought to a stop swings past once and is still within two seconds, and never behind what it hangs before', () => {
  for (const to of [[60, 0, 0], [-60, 0, 0], [0, 0, 60], [0, 0, -60]] as const) {
    const go = (t: number) => Math.min(1, t / 0.3)
    const all = swung(t => [to[0] * go(t), 0, to[2] * go(t)], 3)
    for (const way of [0, 1] as const) {
      const at = all.slice(9).map(each => each[way])
      const turns = at.filter((x, i) => i > 0 && i < at.length - 1 && Math.abs(x) > Math.abs(at[i - 1]!) && Math.abs(x) >= Math.abs(at[i + 1]!)).map(Math.abs)
      turns.slice(2).forEach((x, i) => assert.ok(x < Math.max(0.4 * turns[i]!, 1e-3), `${to}: ${turns}`))
      assert.ok(at.slice(60).every(x => Math.abs(x) < 1e-3))
    }
    assert.ok(all.every(([, out]) => out >= 0))
  }
})
