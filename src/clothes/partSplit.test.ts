import type { Anime25DPart, Anime25DPlaybackAnchors, Anime25DPlaybackLayer } from '../package/types'
import type { CroppedLayerPixels } from '../render/webglRuntime'
import assert from 'node:assert/strict'
import test from 'node:test'
import { bindHangingPhysics } from './earwearPhysics'
import { createCutTexture, largestPieces, partOfLayer, splitHangingParts, splitLayerName } from './partSplit'

const PINK = [240, 170, 190]
const GOLD = [210, 160, 40]

/** A w×h layer, pink and opaque, with a gold block at [gx0, gy0, gx1, gy1). */
function art(w: number, h: number, gold: [number, number, number, number] | null, clear: [number, number, number, number] | null = null): CroppedLayerPixels {
  const pixels = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4
      const inGold = gold && x >= gold[0] && x < gold[2] && y >= gold[1] && y < gold[3]
      const inClear = clear && x >= clear[0] && x < clear[2] && y >= clear[1] && y < clear[3]
      const colour = inGold ? GOLD : PINK
      pixels.set([...colour, inClear && !inGold ? 0 : 255], i)
    }
  }
  return { pixels, width: w, height: h }
}

test('the pieces of an inventory are cut out of their hosts, named for their part', () => {
  const layer = (name: string, role: string): Anime25DPlaybackLayer => ({
    name, role, x: 100, y: 100, w: 60, h: 40, atlas: { x: 0, y: 0, w: 0.1, h: 0.1 },
  }) as Anime25DPlaybackLayer
  const choker = layer('neckwear', 'neckwear')
  const face = layer('face', 'face')
  const part = (patch: Partial<Anime25DPart>): Anime25DPart => ({
    name: 'pendant', layer: 'neckwear', separate: false, box: [114, 112, 126, 132], anchor: [120, 112],
    bone: 'neck', motion: 'dangle', material: 'metal', stiffness: 0.6, weight: 0.5, ...patch,
  })
  const profile = { version: 1 as const, source: 'ai-vision' as const, parts: [
    part({}),
    part({ name: 'unnamed', layer: null, box: [143, 130, 151, 139], anchor: [147, 130] }),
    part({ name: 'cloth', motion: 'sway' }),
    part({ name: 'earring', bone: 'head' }),
  ] }
  const pixels = art(60, 40, [16, 14, 24, 30], [0, 16, 60, 40])
  // A second charm low on the right, which the inventory did not place in a layer.
  for (let y = 32; y < 38; y++) {
    for (let x = 44; x < 50; x++) pixels.pixels.set([...GOLD, 255], (y * 60 + x) * 4)
  }
  const cut = splitHangingParts([face, choker], profile, { width: 1000, height: 1000 }, (l) => (l === choker ? pixels : null))
  assert.equal(cut.length, 2, 'the named and the found host; cloth stays, and an "earring" on the choker is not cut')
  assert.equal(cut[0].source.name, splitLayerName(0, profile.parts[0]))
  assert.equal(cut[0].source.role, 'objects')
  assert.equal(cut[0].host, choker)
  assert.equal(cut[1].host, choker, 'the topmost layer opaque at its middle')
  assert.equal(partOfLayer(profile, cut[0].source.name), profile.parts[0])
  assert.equal(partOfLayer(profile, 'neckwear'), profile.parts[0])
})

test('a gem said to be alone on a choker is cut out of it, and the choker is not the gem', () => {
  const canvas = { width: 300, height: 400 }
  const face = { x0: 60, y0: 20, x1: 200, y1: 180, cx: 130, cy: 100 }
  const layer = (role: string, more = {}) => ({
    name: 'neckwear', role, z: 0, depth: 1, group: 'body', x: 0, y: 0, w: 60, h: 60,
    atlas: { x: 0, y: 0, w: 1, h: 1 }, strands: [], phys: null, fade: null, side: null, ...more,
  }) as Anime25DPlaybackLayer
  const gem = { name: 'gem', layer: 'neckwear', separate: true, box: [24, 18, 37, 44], anchor: [30, 18], bone: 'neck', motion: 'dangle', material: 'glass', stiffness: 0.6, weight: 0.5 } as Anime25DPart
  const profile = (part: Partial<Anime25DPart>) => ({ version: 1 as const, source: 'ai-vision' as const, parts: [{ ...gem, ...part }] })
  /** The band of the choker, a gem on it of `colour`. */
  const picture = (colour: readonly number[]): CroppedLayerPixels => {
    const pixels = new Uint8ClampedArray(60 * 60 * 4)
    const put = (x: number, y: number, c: readonly number[]) => pixels.set([...c, 255], (y * 60 + x) * 4)
    for (let y = 10; y < 18; y++) { for (let x = 0; x < 60; x++) put(x, y, [30, 30, 40])
}
    for (let y = 18; y < 24; y++) put(30, y, [220, 200, 80])
    for (let y = 24; y < 44; y++) { for (let x = 24; x < 37; x++) put(x, y, colour)
}
    return { pixels, width: 60, height: 60 }
  }
  const play = (part: Partial<Anime25DPart>, host = layer('neckwear'), image = picture([200, 30, 60])) => {
    const partProfile = profile(part)
    const cuts = splitHangingParts([host], partProfile, canvas, () => image)
    const swings = bindHangingPhysics(host, { x: 30, y: 10 }, { anchors: { face } as Anime25DPlaybackAnchors, partProfile }, () => image) !== null
    return { cuts: cuts.length, swings, looked: largestPieces([host], partProfile, canvas).length }
  }
  assert.deepEqual(play({}), { cuts: 1, swings: false, looked: 1 })
  // As one the inventory says shares it.
  assert.deepEqual(play({ separate: false }), { cuts: 1, swings: false, looked: 1 })
  // Covering 0.6 of its layer or more, given its chains, or on a piece already, it is taken at its word.
  assert.deepEqual(play({ box: [-9, 0, 60, 36] }), { cuts: 0, swings: true, looked: 0 })
  assert.deepEqual(play({ chains: [{ joints: [[30, 18], [30, 44]] }] }), { cuts: 0, swings: true, looked: 0 })
  assert.deepEqual(play({}, layer('neckwear', { piece: 'neckwear:choker' })), { cuts: 0, swings: true, looked: 0 })
  assert.equal(play({}, layer('headwear')).looked, 0)
  assert.equal(play({}, layer('earwear')).looked, 0)
  // One that cannot be told apart, or whose box is no box, swings its layer as before.
  assert.deepEqual(play({ box: [37, 44, 24, 18] }), { cuts: 0, swings: true, looked: 1 })
  assert.deepEqual(play({}, layer('neckwear'), { pixels: new Uint8ClampedArray(60 * 60 * 4).fill(255), width: 60, height: 60 }), { cuts: 0, swings: true, looked: 1 })
  // The choker said to swing as well goes on doing so with its gem cut out.
  const both = { ...profile({}), parts: [{ ...gem, name: 'choker', motion: 'sway' as const, box: [0, 0, 60, 60] as Anime25DPart['box'] }, gem] }
  const worn = layer('neckwear')
  assert.equal(splitHangingParts([worn], both, canvas, () => picture([200, 30, 60])).length, 1)
  assert.notEqual(bindHangingPhysics(worn, { x: 30, y: 10 }, { anchors: { face } as Anime25DPlaybackAnchors, partProfile: both }, () => null), null)
  // The same layer read again with a part that is not cut out of it is that part.
  const host = layer('neckwear')
  assert.equal(play({}, host).swings, false)
  assert.equal(play({ box: [-9, 0, 60, 36] }, host).swings, true)
})

test('a piece found outside where its part may be, on a layer drawn at another scale one way than the other, stays', () => {
  // A wide gold block hanging from a band; the part is a thin strip of it.
  const image = art(120, 120, [30, 30, 90, 100], [0, 34, 120, 120])
  const hostOf = (w: number): Anime25DPlaybackLayer => ({
    name: 'hair', role: 'back-hair', z: 0, depth: 1, group: 'head', x: 0, y: 0, w, h: 120,
    atlas: { x: 0, y: 0, w: 1, h: 1 }, strands: [], phys: 'hair', fade: null, side: null,
  })
  const cutAt = (scale: number, half: number) => splitHangingParts([hostOf(120 * scale)], { version: 1, source: 'ai-vision', parts: [{
    name: 'block', layer: 'hair', separate: false,
    box: [(60 - half) * scale, 30, (60 + half) * scale, 100], anchor: [60 * scale, 30],
    bone: 'head', motion: 'dangle', material: 'metal', stiffness: 0.2, weight: 0.5,
  } satisfies Anime25DPart] }, { width: 8192, height: 8192 }, () => image)
  assert.equal(cutAt(1, 30).length, 1, 'one to one, it is cut')
  assert.equal(cutAt(20, 30).length, 1, 'stretched, it is cut where its box is')
  assert.equal(cutAt(20, 9).length, 0, 'found past its window, it is not the part')
})

test('a cut piece is a texture as it always was; one packed finer than the rest has smaller levels, of an even picture', () => {
  const calls: [string, ...unknown[]][] = []
  const gl = new Proxy({}, {
    get: (_, name: string) => /^[A-Z]/.test(name) ? name : (...args: unknown[]) => {
      calls.push([name, ...args])
      return name === 'createTexture' ? {} : null
    },
  }) as unknown as WebGL2RenderingContext
  const image = { width: 5, height: 4, pixels: new Uint8ClampedArray(5 * 4 * 4).fill(200) }
  const uploaded = () => calls.filter(([name]) => name === 'texImage2D').at(-1)!
  const min = () => calls.find(([name, , parameter]) => name === 'texParameteri' && parameter === 'TEXTURE_MIN_FILTER')![3]

  const even = createCutTexture(gl, image, { w: 5, h: 4 }, 1)
  assert.deepEqual(even.uv, [0, 0, 1, 1])
  assert.equal(even.texels, undefined)
  assert.deepEqual(uploaded().slice(4, 6), [5, 4])
  assert.deepEqual([...new Set(uploaded()[9] as Uint8Array)], [157, 200])
  assert.equal(min(), 'LINEAR')
  assert.ok(!calls.some(([name]) => name === 'generateMipmap'))

  calls.length = 0
  const finer = createCutTexture(gl, image, { w: 2.5, h: 2 }, 1)
  assert.deepEqual(finer.uv, [0, 0, 5 / 6, 1])
  assert.deepEqual(finer.texels, [5, 4])
  assert.deepEqual(uploaded().slice(4, 6), [6, 4])
  const pixels = uploaded()[9] as Uint8Array
  assert.deepEqual([...pixels.slice(16, 28)], [157, 157, 157, 200, 0, 0, 0, 0, 157, 157, 157, 200])
  assert.equal(min(), 'LINEAR_MIPMAP_LINEAR')
  assert.ok(calls.findIndex(([name]) => name === 'generateMipmap') > calls.findIndex(([name]) => name === 'texImage2D'))
  // An atlas packed as fine all through has nothing finer.
  assert.equal(createCutTexture(gl, image, { w: 2.5, h: 2 }, 2).texels, undefined)
})
