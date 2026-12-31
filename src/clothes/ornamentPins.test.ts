import type { Anime25DSecondaryDeformationFrame } from '../stage/secondaryDeformation'
import type { HairPin, PinnedHair } from './ornamentPins'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bindHairHang, hairHangOffset, writeHairHang } from '../hair/hairHang'
import { alignHairHangs, hangKept, hangPinned, hangsPinned } from './ornamentPins'

const FACE = { cy: 150, y0: 0, y1: 300 }
const NECK = { neckPivotY: 320, neckBottom: 400 }

/** An ornament of `front` points on the fringe, near the top, and `back` on a tail, well below. */
function pinnedOn(front: number, back: number): PinnedHair {
  const [fringe, tail] = [bindHairHang([0.4], true, FACE, 140, 170), bindHairHang([1], false, FACE, 420)!]
  const pin = (x: number, y: number, onFront: boolean): HairPin => ({ restX: x, restY: y, x, y, toX: x, toY: y, front: onFront, hang: onFront ? fringe : tail })
  return {
    back: tail,
    pins: [
      ...Array.from({ length: front }, (_, i) => pin(60 + i * 5, 40 + (i % 3) * 5, true)),
      ...Array.from({ length: back }, (_, i) => pin(20 + i * 5, 260 + (i % 3) * 5, false)),
    ],
  }
}

test('back hair keeps less of its hang under a stiff ornament that lies on the front hair too, and all of it under any other', () => {
  assert.equal(hangKept(pinnedOn(0, 12), 300, NECK), 1)
  assert.equal(hangKept(pinnedOn(12, 0), 300, NECK), 1)
  assert.equal(hangKept(pinnedOn(1, 12), 300, NECK), 1)
  const both = pinnedOn(6, 6)
  const kept = hangKept(both, 300, NECK)
  assert.ok(kept > 0.1 && kept < 1, `${kept}`)
  // Judged on copies: the hair itself has not been tilted.
  assert.ok(both.back!.x.every((x) => x === 0) && !both.back!.settled)
  // With that little of it, the ornament would no longer slip too far, or barely.
  both.back!.free = both.back!.free.map((share) => share * kept)
  assert.ok(hangKept(both, 300, NECK) > 0.9)
})

test('a turned ornament hangs by where its own key lays it, not by where it is drawn at rest', () => {
  const pinned = pinnedOn(6, 6)
  writeHairHang(pinned.back!, { ...NECK, headRollAngle: 0.4 }, 0)
  const frame = { expression: { physics: true, fhAmp: 1, rearHairSway: 0.5 } } as unknown as Anime25DSecondaryDeformationFrame
  const rest = Float32Array.from(pinned.pins.flatMap(({ restX, restY }) => [restX, restY]))
  const at = { x: 40, y: 150 }
  const hangWith = (shift: number) => {
    const origin = { ...at }
    const turn = { cosine: 1, sine: 0 }
    hangPinned(pinned, at, frame, origin, turn, { rest, laid: rest.map((v, i) => i % 2 ? v : v + shift) })
    // Where the drawn middle of it lands.
    const [x, y] = [0, 1].map((k) => rest.reduce((sum, v, i) => sum + (i % 2 === k ? v : 0), 0) / pinned.pins.length)
    const [dx, dy] = [x + shift - at.x, y - at.y]
    return { x: origin.x + turn.cosine * dx - turn.sine * dy - x - shift, y: origin.y + turn.sine * dx + turn.cosine * dy - y }
  }
  const mean = { x: 0, y: 0 }
  for (const { restY, hang } of pinned.pins) {
    const off = hang ? hairHangOffset(hang, restY, { x: 0, y: 0 }) : { x: 0, y: 0 }
    mean.x += off.x / pinned.pins.length
    mean.y += off.y / pinned.pins.length
  }
  for (const shift of [0, 80]) {
    const moved = hangWith(shift)
    assert.ok(Math.hypot(moved.x - mean.x, moved.y - mean.y) < 0.01, `${shift}: ${moved.x}, ${moved.y} for ${mean.x}, ${mean.y}`)
  }
  assert.ok(mean.x > 5)
})

test('an ornament on both hairs hangs by the numbers the native ports are checked against', () => {
  // rust/src/tests/tests.rs `an_ornament_hangs_with_the_hair_it_is_seen_on_as_the_web_has_it`, swift HairTests.
  const pinned = pinnedOn(6, 6)
  assert.ok(Math.abs(hangKept(pinned, 300, NECK) - 0.8115816839472959) < 1e-9)
  for (const hang of [pinned.back!, pinned.pins[0].hang!]) writeHairHang(hang, { ...NECK, headRollAngle: 0.4 }, 0)
  const frame = { expression: { physics: true, fhAmp: 1.5, rearHairSway: 0.4 } } as unknown as Anime25DSecondaryDeformationFrame
  const rest = Float32Array.from(pinned.pins.flatMap(({ restX, restY }) => [restX, restY]))
  const origin = { x: 90, y: 130 }
  const turn = { cosine: Math.cos(0.4), sine: Math.sin(0.4) }
  hangPinned(pinned, { x: 40, y: 150 }, frame, origin, turn, { rest, laid: rest.map((v, i) => i % 2 ? v : v + 80) })
  for (const [got, want] of [[origin.x, 106.99890501487553], [origin.y, 154.77557122692963], [turn.cosine, 0.9831310382026895], [turn.sine, 0.18290260173792464]]) {
    assert.ok(Math.abs(got - want) < 1e-9, `${got} for ${want}`)
  }
})

test('all front hair comes to hang at one rate, and working the hangs out again starts from the hair as bound', () => {
  const pinned = pinnedOn(6, 6)
  const fronts = [0.5, 2.2].map((ratio) => bindHairHang([ratio], true, FACE, 380, 170)!)
  const layers = [
    ...fronts.map((hairHang) => ({ source: { role: 'front-hair' }, secondaryDeformation: { hairHang } })),
    { source: { role: 'back-hair' }, secondaryDeformation: { hairHang: pinned.back } },
    { source: { role: 'headwear' }, attachment: { pinnedTo: pinned }, secondaryDeformation: {} },
  ] as unknown as Parameters<typeof alignHairHangs>[0]
  const anchors = { face: FACE, neckPivot: { x: 0, y: NECK.neckPivotY }, neckBottom: NECK.neckBottom } as unknown as Parameters<typeof alignHairHangs>[1]
  const slowest = Math.min(...fronts.map(({ rate }) => rate))
  alignHairHangs(layers, anchors)
  assert.deepEqual(fronts.map(({ rate }) => rate), [slowest, slowest])
  const { kept } = pinned.back!
  assert.ok(kept > 0.1 && kept < 1)
  alignHairHangs(layers, anchors)
  assert.equal(pinned.back!.kept, kept)
  // The ornament gone, the hair hangs in full again.
  alignHairHangs(layers.slice(0, 3), anchors)
  assert.equal(pinned.back!.kept, 1)
})

test('short back hair asked to go as one with the front hair hangs as the freest of that does, and an ornament on both holds it back no more', () => {
  const pinned = pinnedOn(6, 6)
  const fronts = [0.5, 2.2].map((ratio) => bindHairHang([ratio], true, FACE, 380, 170)!)
  const layers = [
    ...fronts.map((hairHang) => ({ source: { role: 'front-hair' }, secondaryDeformation: { hairHang } })),
    { source: { role: 'back-hair' }, secondaryDeformation: { hairHang: pinned.back } },
    { source: { role: 'headwear' }, attachment: { pinnedTo: pinned }, secondaryDeformation: {} },
  ] as unknown as Parameters<typeof alignHairHangs>[0]
  const anchors = { face: FACE, neckPivot: { x: 0, y: NECK.neckPivotY }, neckBottom: NECK.neckBottom } as unknown as Parameters<typeof alignHairHangs>[1]
  const slowest = Math.min(...fronts.map(({ rate }) => rate))
  alignHairHangs(layers, anchors, true)
  const { kept, rate, free, short, bound } = pinned.back!
  assert.equal(kept, 1)
  assert.ok(short > 0.8 && short < 1)
  assert.ok(Math.abs(rate - (bound!.rate + (slowest - bound!.rate) * short)) < 1e-9)
  // Done again it starts from the hair as it was bound.
  const once = free.slice()
  alignHairHangs(layers, anchors, true)
  assert.equal(pinned.back!.kept, kept)
  assert.deepEqual(pinned.back!.free, once)
})

test('an ornament hangs with its hair where all of that hair reaches the canvas cut', () => {
  const pinned = pinnedOn(0, 6)
  const frame = { expression: { physics: true } } as unknown as Anime25DSecondaryDeformationFrame
  assert.equal(hangsPinned(pinned, frame), false)
  writeHairHang(pinned.back!, { ...NECK, headRollAngle: 0.3, bodyPivotY: 420, bodyBendHeight: 200 }, 0)
  assert.equal(pinned.back!.y.at(-1), 0)
  assert.ok(hangsPinned(pinned, frame))
})
