import assert from 'node:assert/strict'
import test from 'node:test'
import { plainHiddenCollars } from '../clothes/hiddenCollar'
import { shadeHiddenBackHair } from './hiddenHair'
import { clearHiddenTemples, fillHiddenSkin } from './hiddenSkin'

type Paint = (x: number, y: number) => [number, number, number, number]

function image(width: number, height: number, paint: Paint) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) pixels.set(paint(x, y), (y * width + x) * 4)
  }
  return { pixels, width, height }
}

function at(out: { pixels: Uint8ClampedArray; width: number }, x: number, y: number) {
  return Array.from(out.pixels.slice((y * out.width + x) * 4, (y * out.width + x) * 4 + 4))
}

test('the face under the fringe is plain skin, its painted shadow gone', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // Skin everywhere; a dark stripe of shadow up where the fringe hides it.
  const face = image(100, 100, (_, y) => (y >= 20 && y < 30 ? [120, 80, 80, 255] : [250, 220, 210, 255]))
  const fringe = image(100, 100, (_, y) => [0, 0, 0, y < 40 ? 255 : 0])
  const out = fillHiddenSkin(box, face, [{ layer: box, image: fringe }])!
  assert.ok(out)
  const [r, g, b] = at(out, 50, 25)
  assert.ok(r > 230 && g > 200 && b > 190, `under the fringe ${[r, g, b]}`)
  // What shows is untouched.
  assert.deepEqual(at(out, 50, 70), [250, 220, 210, 255])
})

test('the shadow right at the edge of the fringe goes too, not only deep under it', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // The shadow is darkest along the fringe's edge (y 38..40), inside what it hides.
  const face = image(100, 100, (_, y) => (y >= 38 && y < 40 ? [120, 80, 80, 255] : [250, 220, 210, 255]))
  const fringe = image(100, 100, (_, y) => [0, 0, 0, y < 40 ? 255 : 0])
  const out = fillHiddenSkin(box, face, [{ layer: box, image: fringe }])!
  const [r, g, b] = at(out, 50, 39)
  assert.ok(r > 230 && g > 200 && b > 190, `at the edge ${[r, g, b]}`)
})

test('beside and above the eyes the face the side locks cover goes, so the hair behind shows', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  const face = image(100, 100, () => [250, 220, 210, 255])
  // The fringe covers the top down to y 30; side locks cover the outer columns down to y 60,
  // except for a gap at x 90..95 where the temple shows from y 40.
  const fringe = image(100, 100, (x, y) => [0, 0, 0, y < 30 || ((x < 20 || x >= 80) && y < 60 && !(x >= 90 && x < 95 && y >= 40)) ? 255 : 0])
  const eyeL = { x0: 25, y0: 50 }
  const eyeR = { x1: 75, y0: 50 }
  const out = clearHiddenTemples(box, face, [{ layer: box, image: fringe }], eyeL, eyeR)!
  assert.ok(out)
  // The temple above the eye's height is cleared, out to the drawing's edge.
  assert.equal(at(out, 10, 20)[3], 0)
  assert.equal(at(out, 0, 10)[3], 0)
  // The forehead between the eyes stays skin; so does what the locks cover below the eyes.
  assert.deepEqual(at(out, 50, 10), [250, 220, 210, 255])
  assert.deepEqual(at(out, 10, 55), [250, 220, 210, 255])
  // Where the temple shows at rest, that column keeps its skin from there down.
  assert.deepEqual(at(out, 92, 45), [250, 220, 210, 255])
  assert.equal(at(out, 92, 20)[3], 0)
  // What shows is untouched.
  assert.deepEqual(at(out, 10, 70), [250, 220, 210, 255])
})

test('a soft edge under a lock not quite opaque is no skin for the temple to fade in from', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // The face goes out to x 5, its last two columns faint; the lock over them is solid but for those, here and there.
  const face = image(100, 100, x => [250, 220, 210, x < 5 ? 0 : x < 7 ? 120 : 255])
  const lock = image(100, 100, (x, y) => [0, 0, 0, y >= 60 || (x >= 45 && x < 55) ? 0 : x < 7 && y % 10 < 3 ? 210 : 255])
  const out = clearHiddenTemples(box, face, [{ layer: box, image: lock }], { x0: 30, y0: 50 }, { x1: 70, y0: 50 })!
  for (let y = 15; y < 30; y++) assert.equal(at(out, 8, y)[3], 0, `beside the edge at ${y}`)
  // What the lock leaves uncovered stays as it was.
  assert.equal(at(out, 6, 21)[3], 120)
})

test('the temple fades in from solid skin that shows under it', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  const face = image(100, 100, () => [250, 220, 210, 255])
  const lock = image(100, 100, (_, y) => [0, 0, 0, y < 30 ? 255 : 0])
  const out = clearHiddenTemples(box, face, [{ layer: box, image: lock }], { x0: 30, y0: 50 }, { x1: 70, y0: 50 })!
  const fade = [30, 29, 28, 27, 26, 25].map(y => at(out, 10, y)[3]!)
  assert.equal(fade[0], 255)
  for (let i = 1; i < fade.length; i++) assert.ok(fade[i]! < fade[i - 1]! && fade[i]! > 0, fade.join())
  assert.equal(at(out, 10, 20)[3], 0)
})

test('a sliver of skin past the lock, apart from the face, keeps nothing under the lock', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  const face = image(100, 100, () => [250, 220, 210, 255])
  // The lock leaves the face below y 60, a sliver at the drawing's right edge from y 10 to 40, and one pinhole.
  const lock = image(100, 100, (x, y) => [0, 0, 0, y >= 60 || (x >= 97 && y >= 10 && y < 40) || (x === 85 && y === 30) ? 0 : 255])
  const out = clearHiddenTemples(box, face, [{ layer: box, image: lock }], { x0: 30, y0: 50 }, { x1: 70, y0: 50 })!
  for (let y = 12; y < 44; y++) assert.equal(at(out, 94, y)[3], 0, `beside the sliver and under it at ${y}`)
  // The sliver stays as it was; the pinhole is gone.
  assert.deepEqual(at(out, 98, 25), [250, 220, 210, 255])
  assert.equal(at(out, 85, 30)[3], 0)
})

test('a face a lock cuts in two is face on both sides of it', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  const face = image(100, 100, () => [250, 220, 210, 255])
  // One lock from the top to the chin, and hair over the top on either side down to y 20.
  const lock = image(100, 100, (x, y) => [0, 0, 0, (x >= 60 && x < 74) || y < 20 ? 255 : 0])
  const out = clearHiddenTemples(box, face, [{ layer: box, image: lock }], { x0: 30, y0: 50 }, { x1: 55, y0: 50 })!
  // Beside the smaller part too, what the lock covers fades in from it, and is whole below its top.
  assert.deepEqual(at(out, 73, 30), [250, 220, 210, 255])
  assert.ok(at(out, 85, 19)[3]! > 0)
})

test('behind the head the back hair is the hair in its own shadow', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // Hair with a lighter and a darker tone, painted pale behind the face.
  const hair = image(100, 100, (x, y) => (x > 30 && x < 70 && y > 30 ? [250, 240, 245, 255] : x % 10 < 2 ? [150, 90, 120, 255] : [240, 170, 200, 255]))
  const face = image(100, 100, (x, y) => [0, 0, 0, x > 25 && x < 75 && y > 25 ? 255 : 0])
  const out = shadeHiddenBackHair(box, hair, [{ layer: box, image: face }])!
  assert.ok(out)
  const [r, g, b] = at(out, 50, 60)
  assert.ok(Math.abs(r - 150) < 15 && Math.abs(g - 90) < 15 && Math.abs(b - 120) < 15, `behind the face ${[r, g, b]}`)
  assert.deepEqual(at(out, 10, 10), [150, 90, 120, 255])
  assert.deepEqual(at(out, 15, 10), [240, 170, 200, 255])
})

test('the shadow behind the head deepens from the tone of the hair beside it', () => {
  const box = { x: 0, y: 0, w: 200, h: 200 }
  // One dark strand in five; the face over all but the sides.
  const hair = image(200, 200, x => (x % 10 < 2 ? [100, 60, 80, 255] : [240, 170, 200, 255]))
  const face = { x: 40, y: 40, w: 120, h: 160 }
  const out = shadeHiddenBackHair(box, hair, [{ layer: face, image: image(120, 160, () => [0, 0, 0, 255]) }])!
  const red = Array.from({ length: 60 }, (_, x) => at(out, 40 + x, 120)[0])
  assert.ok(red[8]! > 180, `past its edge ${red[8]}`)
  assert.equal(red[45], 100)
  for (let x = 8; x < 45; x++) {
    assert.ok(red[x + 1]! <= red[x]! && red[x]! - red[x + 1]! < 10, `from ${red[x]} to ${red[x + 1]} at ${x}`)
  }
})

test('hair dyed dark above and light below is light behind the neck, with no step down it', () => {
  const box = { x: 0, y: 0, w: 100, h: 200 }
  const dyed = (y: number, shade: number): [number, number, number, number] => [60 + y - shade, 70 + y * 0.5 - shade, 200 - shade, 255]
  // It shows on both sides, and not at all beside the head from y 90 to 110.
  const hair = image(100, 200, (x, y) => (y >= 90 && y < 110 && (x < 30 || x >= 70) ? [0, 0, 0, 0] : dyed(y, x % 10 < 2 ? 30 : 0)))
  const head = image(100, 200, (x, y) => [0, 0, 0, x >= 30 && x < 70 && y >= 40 ? 255 : 0])
  const out = shadeHiddenBackHair(box, hair, [{ layer: box, image: head }])!
  for (const y of [60, 100, 150, 185]) {
    const [r, g, b] = at(out, 50, y)
    const [wr, wg, wb] = dyed(y, 30)
    assert.ok(Math.abs(r - wr) < 16 && Math.abs(g - wg) < 16 && Math.abs(b - wb) < 16, `at ${y}: ${[r, g, b]}, not ${[wr, wg, wb]}`)
  }
  for (let y = 50; y < 199; y++) assert.ok(Math.abs(at(out, 50, y + 1)[0] - at(out, 50, y)[0]) < 5, `a step at ${y}`)
})

test('where little hair shows at a height, its shadow is read from the hair nearest', () => {
  const box = { x: 0, y: 0, w: 100, h: 200 }
  const tone = (x: number): [number, number, number, number] => (x % 10 < 2 ? [190, 120, 150, 255] : [240, 170, 200, 255])
  // Below y 60 it shows no more, but for a few dark pixels at y 150.
  const hair = image(100, 200, (x, y) => (y < 60 || (x >= 30 && x < 70) ? tone(x) : y === 150 && x < 5 ? [20, 10, 10, 255] : [0, 0, 0, 0]))
  const head = image(100, 200, (x, y) => [0, 0, 0, x >= 30 && x < 70 && y >= 40 ? 255 : 0])
  const out = shadeHiddenBackHair(box, hair, [{ layer: box, image: head }])!
  assert.deepEqual(at(out, 50, 150), [190, 120, 150, 255])
})

test('the outline of thin locks beside the neck is not taken for the hair\'s shadow', () => {
  const box = { x: 0, y: 0, w: 300, h: 400 }
  // Below y 250 the hair shows as one lock on either side, 16 wide with an outline of 2.
  const locks = [60, 224]
  const hair = image(300, 400, (x, y) => {
    const lock = locks.find(from => x >= from && x < from + 16)
    if (y >= 250 && lock !== undefined && (x < lock + 2 || x >= lock + 14)) return [50, 20, 30, 255]
    if (y >= 250 && lock === undefined && (x < 110 || x >= 190)) return [0, 0, 0, 0]
    return x % 10 < 2 ? [190, 120, 150, 255] : [240, 170, 200, 255]
  })
  const head = image(300, 400, (x, y) => [0, 0, 0, x >= 110 && x < 190 && y >= 80 ? 255 : 0])
  const out = shadeHiddenBackHair(box, hair, [{ layer: box, image: head }])!
  for (const y of [240, 300, 350]) {
    const [r, g, b] = at(out, 150, y)
    assert.ok(r >= 185 && g >= 115 && b >= 145, `at ${y}: ${[r, g, b]}`)
  }
})

test('behind the neck the top is the cloth it shows around the neck, strokes and holes gone', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // A white collar; behind the neck (x 40..60, y 0..60) skin with dark strokes and a hole.
  const top = image(100, 100, (x, y) => {
    if (x >= 40 && x < 60 && y < 60) {
      if (x === 50 && y >= 20 && y < 24) return [0, 0, 0, 0]
      return x % 6 === 0 ? [30, 20, 20, 255] : [240, 205, 190, 255]
    }
    return [245, 245, 248, 255]
  })
  const neck = image(100, 100, (x, y) => [240, 205, 190, x >= 40 && x < 60 && y < 60 ? 255 : 0])
  const front = image(100, 100, (x, y) => (x >= 44 && x < 56 && y >= 50 && y < 60 ? [245, 245, 248, 255] : [0, 0, 0, 0]))
  const out = plainHiddenCollars([{ layer: box, image: top }, { layer: box, image: front, inFront: true }], box, neck)
  assert.deepEqual([...out.keys()], [0], 'the front collar over the neck shows: only the top is filled')
  const filled = out.get(0)!
  for (const [x, y] of [[48, 30], [50, 21]]) {
    const [r, g, b, a] = at(filled, x, y)
    assert.ok(r > 235 && g > 235 && b > 235 && a === 255, `behind the neck at ${x},${y}: ${[r, g, b, a]}`)
  }
  assert.deepEqual(at(filled, 20, 30), [245, 245, 248, 255])
  // Through a collar the neck shows only within its clip: below it, the top shows and stays.
  const clip = Float32Array.from([40, 0, 60, 0, 40, 40, 60, 40])
  const clipped = plainHiddenCollars([{ layer: box, image: top }], box, neck, clip).get(0)!
  assert.deepEqual(at(clipped, 49, 50), [240, 205, 190, 255])
  assert.ok(at(clipped, 48, 30)[0] > 235)
})

test('a hole in the top under the neck\'s lower edge takes the top that shows beside it, not the collar cloth', () => {
  const box = { x: 0, y: 0, w: 100, h: 100 }
  // A grey collar around the neck (x 40..60, y 0..50); below y 50 the chest skin. The top left
  // a hole at y 44..52 under the neck's lower edge, which reaches down to y 50.
  const skin = [240, 205, 190] as const
  const grey = [80, 75, 80] as const
  const top = image(100, 100, (x, y) => {
    if (x >= 42 && x < 58 && y >= 44 && y < 52) return [0, 0, 0, 0]
    return y >= 46 ? [...skin, 255] : x >= 40 && x < 60 ? [...skin, 255] : [...grey, 255]
  })
  const neck = image(100, 100, (x, y) => [...skin, x >= 40 && x < 60 && y < 50 ? 255 : 0])
  const out = plainHiddenCollars([{ layer: box, image: top }], box, neck).get(0)!
  const [r, g, b, a] = at(out, 50, 48)
  assert.equal(a, 255, 'the hole is closed')
  assert.ok(r > 200 && g > 170 && b > 160, `like the chest beside it: ${[r, g, b]}`)
})
