import assert from 'node:assert/strict'
import { test } from 'node:test'
import { outlineOf, shadeUnderJaw } from './vnext-neck'

const [W, H, CHIN] = [160, 120, 60]
const [SHADOW, LIT, FILL] = [[200, 150, 140], [250, 220, 210], [90, 60, 50]] as const

/** A neck 120 wide, in the shadow of the jaw down to `shadow` and in `below` from there, and made up in a dark colour where the head is before it. */
function scene(shadow = 80, below: readonly number[] = LIT) {
  const size = W * H * 4
  const file = new Uint8Array(size * 2 + W * H * 3)
  const image = (a: number, b: number) => ({ x: 0, y: 0, w: W, h: H, a, b })
  for (let i = 0; i < W * H; i++) {
    const [x, y] = [i % W, Math.floor(i / W)]
    const neck = x >= 20 && x < 140
    if (neck) file.set([...(y < CHIN ? FILL : y < shadow ? SHADOW : below), 255], i * 4)
    file.set(file.subarray(i * 4, i * 4 + 3), size * 2 + i * 3)
    if (y < CHIN) file.set([255, 230, 220, 255], size + i * 4)
  }
  const neck: [number, number, number][] = [[62, 20, 140], [90, 20, 140]]
  return { file, at: (x: number, y: number) => [...file.subarray((y * W + x) * 4, (y * W + x) * 4 + 4)], parts: [{ key: 'skin', tex: image(0, size * 2), neck }, { key: 'head', tex: image(size, -1) }] }
}

test('what the head hides of the neck is in the shadow the drawing has under the chin, and what is seen stays', () => {
  const { file, at, parts } = scene()
  const before = file.slice()
  shadeUnderJaw(file, parts, CHIN)
  for (const [x, y] of [[80, 58], [22, 50], [130, 40], [80, 20]] as const) at(x, y).slice(0, 3).forEach((v, c) => assert.ok(v <= SHADOW[c]! && v > 0.93 * SHADOW[c]!, `${x},${y}: ${at(x, y)}`))
  // Deeper toward the jaw, and nothing where there is no neck.
  assert.ok(at(80, 40)[1]! < at(80, 58)[1]!)
  assert.deepEqual(at(5, 40), [0, 0, 0, 0])
  assert.deepEqual(file.subarray(W * CHIN * 4, W * H * 4), before.subarray(W * CHIN * 4, W * H * 4))
  // The colour with blood on goes along.
  const blood = W * H * 8 + (40 * W + 80) * 3
  assert.deepEqual([...file.subarray(blood, blood + 3)], at(80, 40).slice(0, 3))
})

test('a collar right under the chin gives the neck nothing of its colour', () => {
  const { file, at, parts } = scene(CHIN + 8, [90, 20, 30])
  shadeUnderJaw(file, parts, CHIN)
  at(80, 30).slice(0, 3).forEach((v, c) => assert.ok(v <= SHADOW[c]! && v > 0.93 * SHADOW[c]!, `${at(80, 30)}`))
})

test('a braid down the middle over a collar has no part in it', () => {
  const COLLAR = [90, 20, 30]
  const { file, at, parts } = scene(CHIN + 8, COLLAR)
  const head = parts[1]!.tex.a
  for (let y = CHIN; y < 100; y++) {
    for (let x = 75; x < 85; x++) file[head + (y * W + x) * 4 + 3] = 255
  }
  shadeUnderJaw(file, parts, CHIN)
  assert.deepEqual(at(80, 90), [...COLLAR, 255])
  at(80, 30).slice(0, 3).forEach((v, c) => assert.ok(v <= SHADOW[c]! && v > 0.93 * SHADOW[c]!, `${at(80, 30)}`))
})

test('the shadow goes over from what is seen even where the head comes down past the chin', () => {
  const { file, at, parts } = scene()
  // Three rows of the head more in the middle, and one that covers half.
  const head = parts[1]!.tex.a
  for (let x = 75; x < 85; x++) {
    for (let y = CHIN; y < CHIN + 4; y++) {
      file.set([...FILL, 255], (y * W + x) * 4)
      file[head + (y * W + x) * 4 + 3] = y < CHIN + 3 ? 255 : 120
    }
  }
  shadeUnderJaw(file, parts, CHIN)
  for (let y = CHIN - 10; y < CHIN + 6; y++) at(80, y).slice(0, 3).forEach((v, c) => assert.ok(Math.abs(v - SHADOW[c]!) < 8, `${y}: ${at(80, y)}`))
})

test('without a head, or a neck told of, no neck is painted', () => {
  for (const drop of [(p: ReturnType<typeof scene>['parts']) => p.slice(0, 1), (p: ReturnType<typeof scene>['parts']) => [{ ...p[0]!, neck: [] }, p[1]!]]) {
    const { file, parts } = scene()
    const before = file.slice()
    shadeUnderJaw(file, drop(parts), CHIN)
    assert.deepEqual(file, before)
  }
})

test('a face is outlined in the colour of the line along its jaw, or not at all', () => {
  const size = 100
  const atlas = (line: readonly number[] | null) => {
    const rgba = new Uint8Array(size * size * 4)
    for (let y = 0; y < 90; y++) {
      for (let x = 0; x < size; x++) rgba.set(line && y >= 88 ? [...line, 255] : [250, 220, 210, 255], (y * size + x) * 4)
    }
    return { width: size, height: size, rgba }
  }
  const layers = [{ group: 'head', role: 'face', atlas: { x: 0, y: 0, w: 1, h: 1 } }] as never
  assert.deepEqual(outlineOf({ layers }, atlas([120, 59, 60])), [120, 59, 60])
  assert.equal(outlineOf({ layers }, atlas(null)), null)
  assert.equal(outlineOf({ layers: [] }, atlas([120, 59, 60])), null)
})
