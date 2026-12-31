import type { Painted } from './skinon'
import assert from 'node:assert/strict'
import test from 'node:test'
import { skinOn } from './skinon'

const HAND = [254, 230, 225]
const SKIN = [252, 232, 226]
const W = 200
const H = 160

function painted(y: number, colour: (x: number, y: number) => readonly number[] | null): Painted {
  const texels = new Uint8Array(W * H * 4)
  for (let i = 0; i < W * H; i++) {
    const c = colour(i % W, Math.floor(i / W) + y)
    if (c) texels.set([...c, 255], i * 4)
  }
  return { x: 0, y, w: W, h: H, texels }
}

/** Her neck, down to 100 and a little under what is worn. */
const neck = (tone = SKIN) => painted(0, (x, y) => x > 50 && x < 150 && y < 104 ? tone : null)
/** What is worn from 100 on: `within` a neckline that goes down to 170, cloth beside and under it, with a line between. */
function worn(within: readonly number[], cloth: readonly number[]) {
  return painted(100, (x, y) => {
  const inside = Math.min(x - 50, 150 - x, 170 - y)
  return inside > 2 ? within : inside > -2 ? [120, 70, 80] : cloth
})
}
const at = (found: Uint8Array | null, x: number, y: number) => found?.[(y - 100) * W + x]

test('a chest painted with the dress is found, down to the line round it and no further', () => {
  // Cream, near enough to skin by its colour.
  const found = skinOn(worn(SKIN, [250, 236, 226]), neck(), HAND)
  for (const [x, y] of [[100, 101], [60, 140], [100, 160]] as const) assert.equal(at(found, x, y), 255, `${x} ${y}`)
  for (const [x, y] of [[20, 120], [180, 150], [100, 180], [100, 250]] as const) assert.equal(at(found, x, y), 0, `${x} ${y}`)
})

test('a shirt is not skin, nor is a coat of about its colour in her neckline', () => {
  assert.equal(skinOn(worn([245, 245, 252], [90, 80, 150]), neck(), HAND), null)
  assert.equal(skinOn(worn([253, 249, 243], [90, 80, 150]), neck(), HAND), null)
  // The body's own picture has the coat's colour beside it.
  assert.equal(skinOn(worn([205, 180, 160], [90, 80, 150]), neck([205, 180, 160]), HAND), null)
})

test('skin that is nowhere beside her own is left as it is', () => {
  const window = painted(100, (x, y) => x > 80 && x < 120 && y > 180 && y < 230 ? SKIN : [90, 80, 150])
  assert.equal(skinOn(window, neck(), HAND), null)
})
