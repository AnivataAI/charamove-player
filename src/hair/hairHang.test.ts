import assert from 'node:assert/strict'
import test from 'node:test'
import { createAnime25DSecondaryDeformationBinding, deformAnime25DHairPoint } from '../stage/secondaryDeformation'
import { bindHairHang, easeTiltThrow, hairBesideFace, hairHangOffset, headRollShare, writeHairHang } from './hairHang'

const face = { cy: 200, y0: 100, y1: 300 }
/** The lower lids. */
const LID = 230
/** A head on its neck, with nothing below it to rest on and no cut. */
const loose = { headRollAngle: 0.4, neckPivotY: 350, neckBottom: 10_000 }
/** A bust: her hair rests on her body below the neck, and the canvas cuts it at 900. */
const bust = { headRollAngle: 0.4, neckPivotY: 350, neckBottom: 360, hairDrapeLength: 400, bodyPivotY: 900, bodyBendHeight: 540 }

/** Where hair at rest height `y` on the neck's own line is, as the head's roll carries it and it hangs back. */
function placed(hang: NonNullable<ReturnType<typeof bindHairHang>>, frame: typeof loose, y: number) {
  const angle = frame.headRollAngle * headRollShare(y, frame, true)
  const offset = hairHangOffset(hang, y, { x: 0, y: 0 })
  return { x: -(y - frame.neckPivotY) * Math.sin(angle) + offset.x, y: (y - frame.neckPivotY) * Math.cos(angle) + offset.y }
}

/** How far from the vertical it is drawn between two heights, as a share of the head's tilt. */
function follows(hang: NonNullable<ReturnType<typeof bindHairHang>>, frame: typeof loose, y0: number, y1: number) {
  const upper = placed(hang, frame, y0)
  const lower = placed(hang, frame, y1)
  return Math.atan2(-(lower.x - upper.x), lower.y - upper.y) / frame.headRollAngle
}

test('a bob hangs nearly straight down from a tilt by the jaw, and stays on the crown', () => {
  const hang = bindHairHang([1.4], false, face, 320)!
  writeHairHang(hang, loose, 0)
  assert.deepEqual(hairHangOffset(hang, 60, { x: 1, y: 1 }), { x: 0, y: 0 })
  assert.deepEqual(hairHangOffset(hang, 100, { x: 1, y: 1 }), { x: 0, y: 0 })
  assert.ok(follows(hang, loose, 260, 320) < 0.05, `${follows(hang, loose, 260, 320)}`)
  // From its roots to its tips, half the head's tilt at most.
  assert.ok(follows(hang, loose, 60, 320) < 0.5, `${follows(hang, loose, 60, 320)}`)
  // It is as long as drawn.
  const [upper, lower] = [placed(hang, loose, 260), placed(hang, loose, 320)]
  assert.ok(Math.abs(Math.hypot(lower.x - upper.x, lower.y - upper.y) - 60) < 0.1)
  // The other way, the same.
  const back = hairHangOffset(hang, 320, { x: 0, y: 0 })
  writeHairHang(hang, { ...loose, headRollAngle: -0.4 }, 0)
  const other = hairHangOffset(hang, 320, { x: 0, y: 0 })
  assert.ok(Math.abs(other.x + back.x) < 1e-9 && Math.abs(other.y - back.y) < 1e-9)
})

test('what is drawn of the back hair beside the face is measured on each side, over all of its layers', () => {
  // Ten wide and ten high, drawn from the first to the last of these columns.
  const drawing = (x: number, w: number, [first, last]: [number, number]) => {
    const pixels = new Uint8ClampedArray(10 * 10 * 4)
    for (let i = 0; i < 100; i++) pixels[i * 4 + 3] = i % 10 >= first && i % 10 <= last ? 128 : 127
    return { source: { x, y: 100, w, h: 200 }, image: { pixels, width: 10, height: 10 } }
  }
  const beside = hairBesideFace([drawing(0, 200, [2, 6]), drawing(100, 100, [0, 8])], drawing(50, 100, [1, 8]), 230, 300)
  assert.deepEqual([beside.y.length, beside.y[0], beside.y[15]], [16, 230 + 70 / 32, 300 - 70 / 32])
  assert.ok(beside.left.every(room => room === 60 - 40) && beside.right.every(room => room === 190 - 140), `${beside.left} ${beside.right}`)
  // Where either is not drawn, or its pixels cannot be read, there is nothing to measure.
  assert.ok(hairBesideFace([], drawing(50, 100, [1, 8]), 230, 300).left.every(Number.isNaN))
  assert.ok(hairBesideFace([{ ...drawing(0, 200, [2, 6]), image: null }], drawing(50, 100, [1, 8]), 230, 300).right.every(Number.isNaN))
})

test('a bob keeps most of what is drawn of it beside the face there as it hangs from a far tilt', () => {
  const y = Float64Array.of(240, 270, 300)
  const beside = { y, left: Float64Array.of(30, NaN, 20), right: Float64Array.of(90, NaN, 80) }
  const across = (roll: number, limited: boolean, at = 300, bottom = 320) => {
    const hang = bindHairHang([1.4], false, face, bottom, LID, limited ? beside : null)!
    writeHairHang(hang, { ...loose, headRollAngle: roll }, 0)
    return hairHangOffset(hang, at, { x: 0, y: 0 }).x
  }
  // Tilted to the right its left side goes behind the face, of which least is drawn; to the left its right side.
  const [right, left] = [Math.abs(across(0.4, true, 270)), Math.abs(across(-0.4, true, 270))]
  assert.ok(right > 5 && right < 13, `${right}`)
  assert.ok(left > right * 2, `${left}`)
  assert.ok(Math.abs(across(0.4, false, 270)) > right * 2.5, `${across(0.4, false, 270)}`)
  // From a slight tilt it hangs as it would, and tilted further it does not come back.
  assert.ok(Math.abs(across(0.02, true) / across(0.02, false) - 1) < 0.01, `${across(0.02, true)} for ${across(0.02, false)}`)
  for (let roll = 0.02; roll < 0.42; roll += 0.02) assert.ok(across(roll + 0.02, true) > across(roll, true) * 0.99, `at ${roll}`)
  // With nothing drawn beside the face it hangs from a slight tilt all the same.
  const bare = bindHairHang([1.4], false, face, 320, LID, { y, left: new Float64Array(3), right: new Float64Array(3) })!
  writeHairHang(bare, { ...loose, headRollAngle: 0.03 }, 0)
  assert.ok(hairHangOffset(bare, 300, { x: 0, y: 0 }).x > across(0.03, false) * 0.95)
  // The numbers the native players are held to.
  const back = bindHairHang([1.5], false, face, 430, LID, { y: Float64Array.of(240, 255, 270, 285, 300), left: Float64Array.of(30, 25, NaN, 22, 20), right: Float64Array.of(90, 85, NaN, 60, 80) })!
  for (const [roll, at] of [[0.4, [52.58185412675698, 14.92250553358736]], [-0.4, [-60.12066943463576, 16.22077393258138]]] as const) {
    writeHairHang(back, { ...bust, headRollAngle: roll, expression: { headYaw: -0.6 } }, 0.05)
    const by = hairHangOffset(back, 430, { x: 0, y: 0 })
    assert.ok(Math.abs(by.x - at[0]) < 1e-9 && Math.abs(by.y - at[1]) < 1e-9, `${roll}: ${by.x}, ${by.y}`)
  }
  const none = bindHairHang([1.5], false, face, 430, LID, { y: Float64Array.of(240, 300), left: new Float64Array(2), right: new Float64Array(2) })!
  writeHairHang(none, { ...bust, headRollAngle: 0.4, expression: { headYaw: -0.6 } }, 0.05)
  assert.ok(Math.abs(hairHangOffset(none, 430, { x: 0, y: 0 }).x - 24.9052955405931) < 1e-9)
  // Hair down the back hangs as it would.
  assert.equal(across(0.4, true, 300, 520), across(0.4, false, 300, 520))
})

test('front hair moves as one over the brow, whatever its length, and only what hangs below the eyes hangs free', () => {
  const [bangs, side] = [bindHairHang([0.6], true, face, 236, LID)!, bindHairHang([1.4], true, face, 330, LID)!]
  writeHairHang(bangs, loose, 0)
  writeHairHang(side, loose, 0)
  for (let y = 100; y <= LID; y += 10) {
    const [a, b] = [bangs, side].map((hang) => hairHangOffset(hang, y, { x: 0, y: 0 }))
    assert.ok(Math.hypot(a.x - b.x, a.y - b.y) < 0.1, `at ${y}: ${JSON.stringify([a, b])}`)
  }
  assert.ok(Math.abs(hairHangOffset(bangs, 230, { x: 0, y: 0 }).x) < 0.4 * 130 * 0.1)
  assert.ok(follows(side, loose, 290, 330) < 0.1, `${follows(side, loose, 290, 330)}`)
  // A tuft above the face goes round with the head.
  assert.equal(bindHairHang([0.5], true, face, 95, LID), null)
})

test('an upright head leaves hair as drawn, at once and once it has come to rest', () => {
  const hang = bindHairHang([2], true, face, 900, LID)!
  writeHairHang(hang, loose, 0)
  assert.ok(Math.abs(hang.x[32]) > 10)
  for (let i = 0; i < 600; i++) writeHairHang(hang, { ...loose, headRollAngle: 0 }, 0, 1 / 60)
  assert.ok(hang.x.every((x) => x === 0) && hang.y.every((y) => y === 0))
  writeHairHang(hang, loose, 0)
  writeHairHang(hang, { ...loose, headRollAngle: 0 }, 0)
  assert.ok(hang.x.every((x) => x === 0) && hang.y.every((y) => y === 0))
})

test('hair comes to hang over a moment, never past where it rests', () => {
  const hang = bindHairHang([1.4], false, face, 320)!
  writeHairHang(hang, { ...loose, headRollAngle: 0 }, 0)
  const rest = bindHairHang([1.4], false, face, 320)!
  writeHairHang(rest, loose, 0)
  const end = rest.x[32]
  let before = 0
  for (let i = 0; i < 240; i++) {
    writeHairHang(hang, loose, 0, 1 / 60)
    const x = hang.x[32]
    // (The first steps are hardly any: it starts from rest.)
    assert.ok(x / end >= before / end - 1e-9 && x / end <= 1 + 1e-9, `step ${i}: ${x} of ${end}`)
    if (i === 5) assert.ok(x / end < 0.2, `${x} of ${end}`)
    before = x
  }
  assert.ok(Math.abs(before - end) < 0.05)
})

test('as the head goes back its hair hangs no further than it would at rest there, and the other way only from upright', () => {
  const roll = loose.headRollAngle!
  const hang = bindHairHang([1.4], false, face, 320)!
  const still = bindHairHang([1.4], false, face, 320)!
  writeHairHang(hang, loose, 0)
  const full = hang.x[32]
  let before = full
  // Back to upright in 0.2 s, on to the other side in as long again, and held there.
  for (let i = 1; i <= 180; i++) {
    const frame = { ...loose, headRollAngle: roll * Math.max(-1, 1 - i / 12) }
    writeHairHang(hang, frame, 0, 1 / 60)
    still.settled = false
    writeHairHang(still, frame, 0)
    const [x, end] = [hang.x[32], still.x[32]]
    assert.ok(Math.abs(x) <= Math.abs(end) + 1e-9 && x * end >= -1e-9, `step ${i}: ${x} of ${end}`)
    if (i <= 12) assert.ok(Math.abs(x - end) < 1e-6, `step ${i}: ${x}, not yet ${end}`)
    // No jump: no more in a step than the head's own.
    assert.ok(Math.abs(x - before) < Math.abs(full) * 0.15, `step ${i}: from ${before} to ${x}`)
    before = x
  }
  assert.ok(Math.abs(before - still.x[32]) < 0.05)
})

test('a tilted head turning from side to side has its hair go one way all along', () => {
  for (const [frontHair, bottom] of [[true, 330], [false, 320]] as const) {
    const hang = bindHairHang([1.4], frontHair, face, bottom, LID)!
    const at = (headYaw: number) => {
      hang.settled = false
      writeHairHang(hang, { ...loose, expression: { headYaw } }, 0)
      return hang.x[32]
    }
    const front = at(0)
    assert.equal(at(1), front)
    let before = front
    for (let yaw = 0; yaw >= -1; yaw -= 0.05) {
      const x = at(yaw)
      assert.ok(Math.abs(x) <= Math.abs(before) + 1e-9, `${yaw}`)
      before = x
    }
    assert.ok(Math.abs(before) < Math.abs(front) * 0.9 && Math.abs(before) > Math.abs(front) * 0.3)
  }
})

test('a tilt throws a lock less than a turn or a nod does', () => {
  const lock = { rootX: 100, rootY: 50, supportX: -70, supportY: 12 }
  easeTiltThrow([lock], true, { ...loose, headRollAngle: 0, neckPivotX: 100 })
  assert.deepEqual([lock.supportX, lock.supportY], [-70, 12])
  // Its root carried by the tilt alone: part of that is taken away.
  const thrown = { x: 300 * Math.sin(0.4), y: 300 - 300 * Math.cos(0.4) }
  Object.assign(lock, { supportX: thrown.x, supportY: thrown.y })
  easeTiltThrow([lock], true, { ...loose, neckPivotX: 100 })
  assert.ok(lock.supportX > thrown.x * 0.3 && lock.supportX < thrown.x * 0.9, `${lock.supportX} of ${thrown.x}`)
  assert.ok(Math.abs(lock.supportX / thrown.x - lock.supportY / thrown.y) < 1e-9)
})

test('hair resting on her body hangs back only from the tilt it is left with, and what the canvas cuts ends on the cut', () => {
  const hang = bindHairHang([2.5], false, face, 900)!
  writeHairHang(hang, bust, 0)
  assert.ok(Math.abs(hang.y[32]) < 1e-9, `${hang.y[32]}`)
  // Nowhere far from straight down.
  for (let y = 220; y < 700; y += 20) {
    const a = placed(hang, bust, y)
    const b = placed(hang, bust, y + 20)
    assert.ok(Math.abs(Math.atan2(-(b.x - a.x), b.y - a.y)) < 0.4, `at ${y}`)
  }
  // The body's lean turns it too, and comes in evenly against the head's own roll: no jump where the two cancel.
  let before = -1
  for (let roll = -0.06; roll <= -0.04; roll += 0.0005) {
    writeHairHang(hang, { ...bust, headRollAngle: roll }, 0.05)
    const { x } = hairHangOffset(hang, 700, { x: 0, y: 0 })
    if (before !== -1) assert.ok(Math.abs(x - before) < 0.5, `${roll}: ${before} to ${x}`)
    before = x
  }
})

test('hair side by side hangs back together, whatever lock each is on or none', () => {
  // A side lock at x 100 whose layer reaches past it (weight 0), at one height; the last held at the hairline by half.
  const chain = {
    links: 5, linkLength: 100, restX: 0, restY: 1, x: new Float64Array(6), y: new Float64Array(6), vx: new Float64Array(6), vy: new Float64Array(6),
    offsetX: new Float32Array(6), offsetY: new Float32Array(6), settled: true, hanging: 0,
  }
  const hairHang = bindHairHang([2], true, face, 900)
  const binding = createAnime25DSecondaryDeformationBinding({
    source: { role: 'front-hair', group: 'head', x: 0, y: 0, w: 300, h: 900, depth: 1 } as never,
    baseRole: 'front-hair', shaderGlobalTransform: false, collarContact: false, frontHair: true, frontHairParallaxScale: null, chestWeights: null,
    bangWeights: null, strandWeights: new Float32Array([1, 0.3, 0, 0]), alongStrand: new Float32Array([0.8, 0.8, 0.8, 0.8]), hairHang,
    hairlinePinWeights: new Float32Array([0, 0, 0, 0.5]),
    springs: [{ chain, rootX: 100, rootY: 0, amplitudeScale: 1 } as never],
  })
  writeHairHang(hairHang!, loose, 0)
  const frame = { ...loose, shellActivation: 1, faceScale: 1, bodyRotationCosine: 1, bodyRotationSine: 0, expression: { physics: true, fhAmp: 1, bangL: 0, bangC: 0, bangR: 0 } }
  const moved = (vertex: number, x: number, over = {}) => {
    const point = { x, y: 700 }
    deformAnime25DHairPoint(point, vertex, binding, { ...frame, ...over } as never, x, 700)
    return { x: point.x - x, y: point.y - 700 }
  }
  const offset = hairHangOffset(hairHang!, 700, { x: 0, y: 0 })
  assert.ok(Math.abs(offset.x) > 20)
  for (const [vertex, x] of [[0, 100], [1, 180], [2, 290]]) {
    const by = moved(vertex, x)
    assert.ok(Math.abs(by.x - offset.x) < 1e-6 && Math.abs(by.y - offset.y) < 1e-6, `${vertex}: ${JSON.stringify(by)}`)
  }
  const held = moved(3, 290)
  assert.ok(Math.abs(held.x - offset.x / 2) < 1e-6 && Math.abs(held.y - offset.y / 2) < 1e-6, JSON.stringify(held))
  assert.deepEqual(moved(0, 100, { expression: { ...frame.expression, physics: false } }), { x: 0, y: 0 })
})

test('side hair on a leaning body hangs by the numbers the native ports are checked against, a bust\'s and a standing figure\'s', () => {
  // rust/src/tests/tests.rs `her_hair_hangs_back_from_a_tilt_as_the_web_has_it`, swift HairTests.
  let hang = bindHairHang([0.6, 1.1], true, face, 900, LID)!
  const check = (numbers: [y: number, x: number, down: number][]) => {
    for (const [y, x, down] of numbers) {
      const by = hairHangOffset(hang, y, { x: 0, y: 0 })
      assert.ok(Math.abs(by.x - x) < 1e-9 && Math.abs(by.y - down) < 1e-9, `${y}: ${JSON.stringify(by)}`)
    }
  }
  writeHairHang(hang, bust, 0.05)
  check([[120, 0.029059763740089298, 0.012259270675247081], [200, 2.0399018858890834, 0.8211568367707578], [290, 16.238926948190333, 4.7626713173872], [455, 77.50209777418249, 13.884723126146127], [700, 63.64593771667514, 5.407330051825423], [900, 54.46492469994985, 0], [950, 54.46492469994985, 0]])
  writeHairHang(hang, { ...bust, figure: {} }, 0.05)
  check([[290, 15.980598162087631, 5.568327297133888], [455, 76.77864437151834, 18.99387483349857], [700, 67.21285843388017, 20.638354982938274], [950, 66.48437714385666, 20.71928872614554]])
  // On its way there, 0.15 s on from upright, her head turned.
  hang = bindHairHang([0.6, 1.1], true, face, 900, LID)!
  writeHairHang(hang, { ...bust, headRollAngle: 0 }, 0)
  for (let i = 0; i < 3; i++) writeHairHang(hang, { ...bust, expression: { headYaw: -0.6 } }, 0.05, 0.05)
  check([[200, 0.10269231116022759, 0.04331152210718514], [290, 2.947600321756148, 1.1254211046937717], [455, 15.77404065144943, 5.090915079329746], [700, -17.562122422005054, 2.228591208533155], [900, -26.067632061531718, 0]])
  // Back hair a little longer than a bob, her head turned.
  hang = bindHairHang([1.5], false, face, 430, LID)!
  assert.ok(Math.abs(hang.rate - 6.293480948737143) < 1e-9)
  writeHairHang(hang, { ...bust, expression: { headYaw: -0.6 } }, 0.05)
  check([[120, 0.07714238840448082, 0.03230065004122659], [200, 7.201307591241055, 2.531391589217576], [290, 28.014819968418124, 8.487359886109363], [430, 60.345693611498625, 16.23484590207803]])
  // What of a tilt's throw its roots feel, above her neck and below it.
  const roots = [120, 420].map((rootY) => ({ rootX: 220, rootY, supportX: 90, supportY: 20 }))
  easeTiltThrow(roots, true, { ...bust, neckPivotX: 160 })
  for (const [i, [x, y]] of [[56.06804865153491, 3.391571232857814], [101.66277564682707, 13.246685118402354]].entries()) {
    assert.ok(Math.abs(roots[i].supportX - x) < 1e-9 && Math.abs(roots[i].supportY - y) < 1e-9, `${JSON.stringify(roots[i])}`)
  }
})
