import assert from 'node:assert/strict'
import test from 'node:test'
import { bindStandingTuft, stepStandingTuft, tuftShares, tuftSway } from './standingTuft'

const FRAME = 1 / 60

test('a tuft comes after the head, goes past as it stops, and is still again', () => {
  const tuft = bindStandingTuft(400)
  stepStandingTuft(tuft, 0, 0, 0, 1, FRAME)
  let [behind, past] = [0, 0]
  for (let n = 1; n <= 300; n++) {
    stepStandingTuft(tuft, Math.min(n, 12) * 3, 0, 0, 1, FRAME)
    if (n <= 12) behind = Math.min(behind, tuft.x)
    else past = Math.max(past, tuft.x)
  }
  assert.ok(behind < -2 && past > 2)
  assert.ok(Math.abs(tuft.x) < 0.2)
})

test('it is never drawn further off than it may be, nor thrown by being put elsewhere', () => {
  const tuft = bindStandingTuft(400)
  for (let n = 0; n < 200; n++) {
    stepStandingTuft(tuft, 60 * Math.sin(n * 0.22), 0, 0, 1, FRAME)
    assert.ok(Math.hypot(...Object.values(tuftSway(tuft, { x: 0, y: 0 })) as [number, number]) <= tuft.most)
  }
  stepStandingTuft(tuft, 5000, 0, 0, 1, FRAME)
  assert.equal(tuft.x, 0)
})

test('each vertex goes by the part of the tuft it is on', () => {
  const shares = tuftShares(Float32Array.of(0, 0, 50, 0, 100, 0), [[0, 0, 0], [50, 0, 1], [100, 0, 0.2]], 400)
  assert.ok(shares[0]! < 0.01 && shares[1]! > 0.99 && Math.abs(shares[2]! - 0.2) < 0.01)
})
