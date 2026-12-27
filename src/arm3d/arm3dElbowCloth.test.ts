import type { Anime25DArmModel } from '../package/types'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { arm3DElbowCloth, arm3DPlainSleeve } from './arm3dElbowCloth'
import { arm3DShape } from './arm3dMotion'

// A forearm raised straight up from (200, 690) to (200, 420), its sleeve to 0.6 of the way.
const hand: Array<[number, number]> = Array.from({ length: 21 }, (_, i) => [200 + i, 400 - i * 5])
const model: Anime25DArmModel = {
  upper: 230, fore: 280, radius: Array.from({ length: 24 }, (_, i) => 50 - i), cuff: 0.6, bare: 22, bareShift: 0, restEnd: 0.4,
  restReach: Array.from({ length: 24 }, () => [48, 48] as [number, number]),
  rest: { shoulder: [420, 620, 0], elbow: [400, 850, 0], wrist: [390, 1130, 0] },
  raised: { shoulder: [420, 620, 0], elbow: [200, 690, 40], wrist: [200, 420, 60] },
  hand, fingers: [9, 8, 8, 8, 7], fingerProfile: [], keyProfile: [], palmOutline: null, hiddenFingers: [],
  skin: [240, 210, 196], shade: [210, 170, 160], line: [90, 60, 60], handOutline: [], armOutline: [],
}

/** What the elbow makes of an arm coloured by how far up the forearm (elbow 0, wrist 1) and across (x) it is. */
function clothOf(colour: (t: number, x: number) => number[], over: Partial<Anime25DArmModel> = {}) {
  const [w, h] = [400, 800]
  const arm = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      if (Math.abs(x - 200) < 60) arm.set([...colour((690 - y) / 270, x), 255], (y * w + x) * 4)
    }
  }
  const shape = arm3DShape({ ...model, ...over }, 0, 0)
  const pose = shape.raised
  const plain = arm3DPlainSleeve(arm, w, h, shape, pose, (x, y) => [x, y])
  return { plain, ...arm3DElbowCloth(shape, pose, plain) }
}
const BLUE = [90, 100, 170]
const WHITE = [240, 232, 228]

test('an elbow takes no cloth from the cuff, however wide the cuff is', () => {
  for (const from of [0.25, 0.35, 0.45]) {
    const { plain, shifts, upTo } = clothOf(t => t > from ? WHITE : BLUE)
    assert.ok(plain <= from && plain > from - 0.05, `a cuff from ${from}: ${plain}`)
    // Taken in one piece first: the elbow's whole width of it short of the cuff.
    const along = -shifts[0][1] / 270
    assert.ok(along >= 0 && along + 38 / 270 <= from, `${from}: from ${along} up`)
    // The line lies across the forearm there.
    assert.ok(Math.abs(upTo![0]) < 1e-9 && Math.abs(upTo![1] + 1) < 1e-9 && Math.abs(-upTo![2] - (690 - plain * 270)) < 1e-6, `${upTo}`)
  }
})

test('a sleeve of one cloth or a pattern is taken from to its end, none of the skin past it', () => {
  const kinds: Record<string, [ReturnType<typeof clothOf>, number]> = {
    plain: [clothOf(() => BLUE), 0.6],
    'a cuff a shade lighter': [clothOf(t => t > 0.4 ? [115, 125, 195] : BLUE), 0.6],
    stripes: [clothOf((_, x) => x % 10 < 5 ? WHITE : BLUE), 0.6],
    'a sleeve in shade at the elbow': [clothOf(t => t > 0.12 ? [250, 247, 250] : [200, 195, 222], { cuff: 0.9 }), 0.9],
    'a sleeve to halfway': [clothOf(t => t > 0.35 ? [240, 210, 196] : BLUE, { cuff: 0.35 }), 0.35],
  }
  for (const [kind, [{ plain, upTo }, cuff]] of Object.entries(kinds)) {
    assert.ok(plain <= cuff && plain > cuff - 0.05, `${kind}: ${plain}`)
    assert.ok(upTo, kind)
  }
})

test('an elbow drawn bare is taken from as far up as before: its skin goes on to the wrist', () => {
  const before = [0.45, 0.3, 0.6]
  const kinds = {
    'short sleeve': clothOf(t => t > 0.35 ? WHITE : BLUE, { shortSleeve: 0.3 }),
    bare: clothOf(t => t > 0.05 ? WHITE : BLUE, { cuff: 0.15 }),
  }
  for (const [kind, { plain, shifts, upTo }] of Object.entries(kinds)) {
    assert.equal(plain, Infinity, kind)
    assert.equal(upTo, undefined, kind)
    assert.equal(shifts.length, 3, kind)
    shifts.forEach(([x, y], i) => assert.ok(Math.abs(x) < 1e-9 && Math.abs(y + before[i] * 270) < 1e-9, `${kind}: ${x}, ${y}`))
  }
})

test('a fold\'s light on the sleeve is not its cuff, however far down it runs', () => {
  // (One, two and three of a row's fifteen places across.)
  for (const wide of [4, 8, 12]) {
    const { plain } = clothOf((t, x) => t > 0.4 || (x > 200 && x < 200 + wide) ? WHITE : BLUE)
    assert.ok(plain > 0.28 && plain <= 0.4, `${wide} wide: ${plain}`)
  }
})

test('a line of the sleeve\'s colour across the cuff is the cuff\'s, a band of it is the sleeve', () => {
  const lined = (line: number, wide: number) => clothOf(t => t > 0.2 && !(t > line && t < line + wide) ? WHITE : BLUE).plain
  for (const line of [0.22, 0.3]) assert.ok(lined(line, 0.055) <= 0.2 && lined(line, 0.055) > 0.15, `a line at ${line}: ${lined(line, 0.055)}`)
  assert.ok(lined(0.3, 0.09) > 0.35 && lined(0.3, 0.09) <= 0.39, `a band: ${lined(0.3, 0.09)}`)
})
