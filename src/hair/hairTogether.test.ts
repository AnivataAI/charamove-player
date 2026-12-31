import assert from 'node:assert/strict'
import test from 'node:test'
import { createHairChain } from './hairChain'
import { bindHairTogether, isCutOffLock, keepTogether, writeFrontHairGoing } from './hairTogether'

/** A face 500 high: apart by 1.5 px freely, by 3.5 at most, and five times that at a lock's very tip. */
const face = { y0: 0, y1: 500, cy: 250 }
const FREE = 1.5
const MOST = 3.5

/** One lock drawn from `x0` to `x1`, from `top` to `bottom`, on one chain: a grid of 4 by 8 cells. */
function lock(x0: number, x1: number, top: number, bottom: number, frontHair = true) {
  const rest: number[] = []
  const indices: number[] = []
  const along: number[] = []
  for (let row = 0; row <= 8; row++) {
    for (let col = 0; col <= 4; col++) {
      rest.push(x0 + (x1 - x0) * col / 4, top + (bottom - top) * row / 8)
      along.push(row / 8)
      if (row === 8 || col === 4) continue
      const a = row * 5 + col
      indices.push(a, a + 1, a + 5, a + 1, a + 6, a + 5)
    }
  }
  const middle = (x0 + x1) / 2
  const chain = createHairChain(middle, top, middle, bottom, 4)
  return {
    source: { y: top },
    rest: Float32Array.from(rest),
    indices: Uint16Array.from(indices),
    chain,
    secondaryDeformation: {
      frontHair,
      springs: [{ chain, rootX: middle, amplitudeScale: 1 }],
      strandWeights: new Float32Array(along.length).fill(1),
      alongStrand: Float32Array.from(along),
      hairTogether: undefined as Parameters<typeof keepTogether>[0] | null | undefined,
    },
  }
}

type Lock = ReturnType<typeof lock>

/** Swings the lock's tip `far` aside, as an even slope from its root. */
function swing({ chain }: Lock, far: number): void {
  for (let k = 0; k <= chain.links; k++) chain.offsetX[k] = far * k / chain.links
}

/** How far aside the vertex in the middle of a row goes, kept with the rest. */
function goes({ chain, secondaryDeformation }: Lock, row: number): number {
  const out = { x: chain.offsetX[chain.links] * row / 8, y: 0 }
  keepTogether(secondaryDeformation.hairTogether!, row * 5 + 2, out)
  return out.x
}

test('locks that swing apart by less than they freely may are left exactly as they swing', () => {
  const locks = [lock(100, 200, 50, 250), lock(180, 280, 50, 250)]
  bindHairTogether(locks, face)
  swing(locks[0], 0.6)
  swing(locks[1], -0.6)
  writeFrontHairGoing(locks)
  assert.equal(locks[0].secondaryDeformation.hairTogether!.going.still, true)
  // And where the whole swings far, but all of it alike.
  swing(locks[0], 30)
  swing(locks[1], 31)
  writeFrontHairGoing(locks)
  assert.equal(locks[0].secondaryDeformation.hairTogether!.going.still, false)
  for (const it of locks) { for (let row = 0; row <= 8; row++) assert.equal(goes(it, row), it.chain.offsetX[4] * row / 8)
}
})

test('a lock flung past the one it lies on is kept near it, the closer the further it is from its tip', () => {
  // A long lock's middle beside a short one's tip.
  const [long, short] = [lock(100, 220, 50, 450), lock(110, 210, 50, 250)]
  bindHairTogether([long, short], face)
  swing(long, 10)
  swing(short, 80)
  writeFrontHairGoing([long, short])
  // At the same height: half way down the one, three quarters down the other.
  const [a, b] = [goes(long, 3), goes(short, 6)]
  assert.ok(Math.abs(b - a) <= 2 * MOST, `${a} ${b}`)
  assert.ok(b - a > 2 * FREE, 'they still swing apart')
  // The tip flies looser, and still goes further than the rest.
  const [tip, under] = [goes(short, 8), goes(long, 4)]
  assert.ok(tip - under > 2 * MOST && tip - under <= 6 * MOST, `${under} ${tip}`)
})

test('it keeps more the further apart they are, without a jump', () => {
  const locks = [lock(100, 200, 50, 250), lock(100, 200, 50, 250)]
  bindHairTogether(locks, face)
  let before = 0
  for (let far = 0; far <= 60; far += 0.25) {
    swing(locks[0], far)
    swing(locks[1], -far)
    writeFrontHairGoing(locks)
    const now = goes(locks[0], 4)
    assert.ok(now >= before - 1e-6 && now - before <= 0.125 + 1e-6 && now <= MOST, `${far}: ${before} to ${now}`)
    before = now
  }
  assert.ok(before > MOST - 0.1)
})

test('one lock alone, and hair behind the face, are let be', () => {
  const [front, back] = [lock(100, 200, 50, 250), lock(100, 200, 50, 450, false)]
  bindHairTogether([front, back], face)
  assert.equal(front.secondaryDeformation.hairTogether, null)
  assert.equal(back.secondaryDeformation.hairTogether, undefined)
  writeFrontHairGoing([front, back])
  // And hair over a face of next to no height.
  const locks = [lock(100, 200, 50, 250), lock(180, 280, 50, 250)]
  for (const y1 of [0, 1, 10]) {
    bindHairTogether(locks, { ...face, y1 })
    assert.equal(locks[0].secondaryDeformation.hairTogether, null)
  }
})

test('only a lock that starts below the middle of the face is one cut off the hair it lies on', () => {
  assert.equal(isCutOffLock({ y: 40 }, face), false)
  assert.equal(isCutOffLock({ y: 200 }, face), false)
  assert.equal(isCutOffLock({ y: 260 }, face), true)
})
