import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RoundHips } from './roundhips'

const MIDDLE = 600

/** A trunk of rings far from where x is nothing, narrower at its waist. */
const trunk = Float32Array.from({ length: 41 * 32 * 3 }, (_, o) => {
  const v = Math.floor(o / 3)
  const down = Math.floor(v / 32) / 40
  const angle = 2 * Math.PI * (v % 32) / 32
  const wide = 200 - 120 * Math.sin(Math.PI * down)
  return [MIDDLE + wide * Math.cos(angle), -400 - 800 * down, wide / 2 * Math.sin(angle)][o % 3]!
})

test('a trunk that a breath makes wider pushes nothing that is made wider with it', () => {
  const body = new RoundHips(trunk)
  const wide = 1.012
  body.pose(Float64Array.of(wide, 0, 0, MIDDLE * (1 - wide), 0, 1, 0, 3, 0, 0, 1.07, 0))
  body.between(1)
  for (let y = -420; y > -1180; y -= 7) {
    const [x, z] = [470, 30]
    const least = body.drawn(x, y, z)
    const p = Float64Array.of(wide * x + MIDDLE * (1 - wide), y + 3, 1.07 * z)
    assert.ok(Math.abs(body.far(p, 0) - least) < 1e-9)
    body.push(p, 0, least + 1e-9)
    assert.ok(Math.hypot(p[0]! - (wide * x + MIDDLE * (1 - wide)), p[2]! - 1.07 * z) < 1e-4)
  }
})

test('what slides down a trunk is not thrown out anywhere on the way', () => {
  const body = new RoundHips(trunk)
  let last = body.drawn(470, -430, 20)
  for (let y = -430.5; y > -1170; y -= 0.5) {
    const now = body.drawn(470, y, 20)
    assert.ok(Math.abs(now - last) < 0.02, `${y}: ${now - last}`)
    last = now
  }
})
