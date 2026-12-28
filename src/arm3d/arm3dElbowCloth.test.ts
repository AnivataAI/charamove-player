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
function clothOf(colour: (t: number, x: number) => number[] | null, over: Partial<Anime25DArmModel> = {}) {
  const [w, h] = [400, 800]
  const arm = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const c = Math.abs(x - 200) < 60 ? colour((690 - y) / 270, x) : null
      if (c) arm.set([...c, 255], (y * w + x) * 4)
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

test('a cuff is told from the sleeve by a trim\'s width of it, or a shade of difference', () => {
  const PALE = [170, 195, 235]
  const kinds: Record<string, [ReturnType<typeof clothOf>, number]> = {
    'a trim': [clothOf(t => t > 0.55 ? WHITE : BLUE), 0.55],
    'a short sleeve\'s trim': [clothOf(t => t > 0.3 ? WHITE : BLUE, { cuff: 0.35 }), 0.3],
    'a shade lighter': [clothOf(t => t > 0.4 ? [115, 125, 195] : BLUE), 0.4],
    'white on pale blue': [clothOf(t => t > 0.5 ? WHITE : PALE), 0.5],
    'cream on white': [clothOf(t => t > 0.45 ? [235, 225, 205] : [245, 245, 248]), 0.45],
  }
  for (const [kind, [{ plain }, from]] of Object.entries(kinds)) assert.ok(plain <= from && plain > from - 0.05, `${kind}: ${plain}`)
})

test('a fold\'s light on the sleeve is not its cuff, however far down it runs', () => {
  // (One, two and three of a row's fifteen places across.)
  for (const wide of [4, 8, 12]) {
    const { plain } = clothOf((t, x) => t > 0.4 || (x > 200 && x < 200 + wide) ? WHITE : BLUE)
    assert.ok(plain > 0.28 && plain <= 0.4, `${wide} wide: ${plain}`)
  }
})

test('a line of the sleeve\'s colour across the cuff is the cuff\'s', () => {
  for (const line of [0.22, 0.3, 0.4]) {
    const { plain } = clothOf(t => t > 0.2 && !(t > line && t < line + 0.055) ? WHITE : BLUE)
    assert.ok(plain <= 0.2 && plain > 0.15, `a line at ${line}: ${plain}`)
  }
})

test('a cuff is found past shade at the elbow, a gap in the drawing, or none of the elbow drawn', () => {
  const SHADE = [60, 67, 114]
  const kinds: Record<string, [ReturnType<typeof clothOf>, number]> = {
    // (The shade ends further down than a cuff may begin, and tells better than a narrow cuff does.)
    'a shaded elbow, a narrow cuff': [clothOf(t => t < 0.35 ? SHADE : t > 0.85 ? WHITE : BLUE, { cuff: 0.95 }), 0.85],
    'no elbow drawn': [clothOf(t => t < 0.12 ? null : t > 0.4 ? WHITE : BLUE), 0.4],
    'a gap below the cuff': [clothOf(t => t > -0.04 && t < 0.36 ? null : t > 0.4 ? WHITE : BLUE), 0.4],
    'a sleeve growing lighter': [clothOf(t => t > 0.4 ? WHITE : BLUE.map(v => v + 80 * (t + 0.1))), 0.4],
  }
  for (const [kind, [{ plain }, from]] of Object.entries(kinds)) assert.ok(plain <= from && plain > from - 0.12, `${kind}: ${plain}`)
})

test('the print of one cloth is no cuff', () => {
  const { plain } = clothOf((t, x) => (Math.floor(t * 100) + 100) % 12 < 3 && x % 24 < 8 ? WHITE : BLUE)
  assert.ok(plain > 0.5, `${plain}`)
})
