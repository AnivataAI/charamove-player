import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ClothClock, TICK } from './clothclock'

/** How often the figure is put anywhere in so many frames, and how long its cloth has gone on for good. */
function run(frames: readonly number[]): { placed: number, gone: number } {
  const cloth = { gone: 0 }
  const clock = new ClothClock([{ fickle: [cloth] }])
  let placed = 0
  let lasting = 0
  clock.go(0, () => {})
  for (const seconds of frames) {
    clock.go(seconds, (_share, _part, on) => {
      placed++
      cloth.gone += on
      if (on === TICK) lasting += on
    })
  }
  return { placed, gone: lasting }
}

test('frames that are not quite even are still put up once each, and lose no time', () => {
  for (const rate of [30, 60, 120]) {
    const even = Array.from({ length: rate * 4 }, () => 1 / rate)
    const uneven = even.map((s, k) => s * (1 + 0.04 * Math.sin(k * 2.3)))
    for (const frames of [even, uneven]) {
      const { placed, gone } = run(frames)
      assert.equal(placed, frames.length)
      assert.ok(Math.abs(gone - 4) <= TICK + 1e-9)
    }
  }
})

test('cloth put as it was in another frame goes on from there', () => {
  const state = { at: 0 }
  const clock = new ClothClock([{ fickle: [state] }])
  const on = (seconds: number) => clock.go(seconds, (_share, _part, cloth) => { state.at += cloth })
  for (let k = 0; k < 7; k++) on(TICK / 2.5)
  state.at = 100
  clock.holds()
  on(TICK / 10)
  assert.ok(Math.abs(state.at - 100) <= TICK, `${state.at}`)
})

test('a screen a little slower than its name is put up twice at half its ticks, not at all of them', () => {
  const frames = Array.from({ length: 60 * 20 }, () => 1 / 59.94)
  const { placed, gone } = run(frames)
  assert.ok(placed < frames.length * 1.3)
  assert.ok(Math.abs(gone - frames.length / 59.94) <= TICK + 1e-9)
})
