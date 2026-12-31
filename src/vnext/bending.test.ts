import type { Bend } from './bending'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { TubeBending } from './bending'

test('what bends the rings of a tube is found to be what it would pull by once it has gone there, all round it', () => {
  const [across, rows, step] = [6, 5, 1 / 480]
  const count = across * rows
  const some = (n: number) => 0.5 + (n * 7919 % 101) / 101
  const [down, round]: [Bend[], Bend[]] = [[], []]
  const to = (r: number, c: number) => r * across + (c + across) % across
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < across; c++) {
      round.push({ at: [to(r, c - 1), to(r, c), to(r, c + 1)], by: [1, -2, 1], pull: 40000 * some(r * 11 + c) })
      if (r > 0 && r < rows - 1) down.push({ at: [to(r - 1, c), to(r, c), to(r + 1, c)], by: [1, -2, 1], pull: 0 })
    }
  }
  const weighs = Float64Array.from({ length: count }, (_, i) => some(i))
  const bends = [...down, ...round]
  const tube = new TubeBending({ across, rows }, weighs, new Uint8Array(count), down, round, step * step)
  const pushed = Float64Array.from({ length: count * 3 }, (_, i) => some(i + 5) - 1)
  const speed = Float64Array.from({ length: count * 3 }, (_, i) => some(i + 50) - 1)
  const pull = pushed.slice()
  tube.ease(pull, speed, n => bends[n]!.pull, step)
  // m a = m f - h B'kB v - h h B'kB a, with a what it is made to go by.
  const left = Float64Array.from(pull, (a, o) => weighs[Math.floor(o / 3)]! * (a - pushed[o]!))
  for (const { at, by, pull: k } of bends) {
    for (let w = 0; w < 3; w++) {
      const bent = at.reduce((sum, i, n) => sum + by[n]! * (step * speed[i * 3 + w]! + step * step * pull[i * 3 + w]!), 0)
      at.forEach((i, n) => left[i * 3 + w] = left[i * 3 + w]! + k * by[n]! * bent)
    }
  }
  assert.ok(Math.max(...left.map(Math.abs)) < 1e-9, `${Math.max(...left.map(Math.abs))}`)
  assert.ok(pull.some((a, o) => Math.abs(a - pushed[o]!) > 1e-3))
})
