import assert from 'node:assert/strict'
import test from 'node:test'
import { GIVES_WAY, OF_LEGS, TurnedPicture } from './turnedpicture'

function run(angle: (t: number) => number, rate: number, seconds: number, from = new TurnedPicture(OF_LEGS)) {
  return Array.from({ length: seconds * rate + 1 }, (_, i) => from.turn(angle(i / rate), i ? 1 / rate : 0))
}

test('a part that stays turned a little has one picture, not half of each', () => {
  // On its way to 5 degrees it is still the front's, wherever it stops; and past that it is soon the side's alone.
  for (const stop of [2, 3, 4, 4.9]) assert.ok(run(t => Math.min(stop, t * 20), 30, 2).every(share => share === 0), `${stop}`)
  const past = run(t => Math.min(5.2, t * 20), 30, 2)
  assert.ok(past.filter(share => share > 0 && share < 1).length <= Math.ceil(GIVES_WAY * 30))
  assert.equal(past.at(-1), 1)
  // Back between the two it stays the side's, and goes with the way back past 3.
  assert.equal(run(t => Math.max(3.1, 12 - t * 20), 30, 2).at(-1), 1)
  assert.equal(run(t => Math.max(2.9, 12 - t * 20), 30, 2).at(-1), 0)
})

test('a part that turns fast is its side\'s by the time it is turned that far', () => {
  const shares = run(t => t * 300, 60, 0.1)
  shares.forEach((share, i) => {
    if (i * 5 >= OF_LEGS.all) assert.equal(share, 1)
    assert.ok(i === 0 || share >= shares[i - 1]!)
  })
})

test('a part that sways about where it changes does not change to and fro', () => {
  const sway = run(t => Math.min(5, t * 30) + 1.5 * Math.sin(t * 12), 60, 6)
  const last = sway.findIndex(share => share === 1)
  assert.ok(last > 0 && sway.slice(last).every(share => share === 1))
})

test('it is the same at any number of frames a second, and there at once in a first frame', () => {
  const angle = (t: number) => t < 1 ? t * 14 : 28 - t * 14
  const [slow, middle, fast] = [30, 60, 120].map(rate => run(angle, rate, 2))
  slow!.forEach((share, i) => {
    assert.ok(Math.abs(share - middle![i * 2]!) < 1e-9 && Math.abs(share - fast![i * 4]!) < 1e-9, `${i}: ${share} ${middle![i * 2]} ${fast![i * 4]}`)
  })
  assert.equal(new TurnedPicture(OF_LEGS).turn(20, 0), 1)
  assert.equal(new TurnedPicture(OF_LEGS).turn(1, 0), 0)
  const cut = new TurnedPicture(OF_LEGS)
  cut.turn(0, 0)
  cut.reset()
  assert.equal(cut.turn(30, 1 / 30), 1)
})

test('it goes on from where a stored frame had got to', () => {
  const one = new TurnedPicture(OF_LEGS)
  run(t => t * 40, 30, 0.3, one)
  const other = new TurnedPicture(OF_LEGS)
  other.state = structuredClone(one.state)
  assert.equal(other.turn(13, 1 / 30), one.turn(13, 1 / 30))
})
