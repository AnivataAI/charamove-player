import type { Anime25DPlayback } from '../src/package/types'
import type { VnextOrnament } from '../src/vnext/format'
import type { OrnamentPicture } from './vnext-ornaments'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADORNED, madeFigure } from '../src/vnext/figure.test-support'
import { readVnextHeadManifest, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from '../src/vnext/head'
import { readSurfaces } from '../src/vnext/load'
import { ornamentPictures, takeOff } from './vnext-ornaments'

type Color = [number, number, number, number]
const PINK: Color = [230, 150, 170, 255]
const BROWN: Color = [120, 80, 60, 255]
const SKIN: Color = [250, 220, 205, 255]
const GOLD: Color = [240, 200, 60, 255]
const CLEAR: Color = [0, 0, 0, 0]

/** Layers 100 by 100 on a canvas as large, drawn by place. */
function head(layers: { name: string, role: string, at: (x: number, y: number) => Color }[]) {
  const width = 100 * layers.length
  const rgba = new Uint8Array(width * 100 * 4)
  layers.forEach(({ at }, i) => {
    for (let y = 0; y < 100; y++) {
      for (let x = 0; x < 100; x++) rgba.set(at(x, y), (y * width + i * 100 + x) * 4)
    }
  })
  const playback = { layers: layers.map(({ name, role }, i) => ({ name, role, group: 'head', x: 0, y: 0, w: 100, h: 100, atlas: { x: i / layers.length, y: 0, w: 1 / layers.length, h: 1 } })) } as unknown as Pick<Anime25DPlayback, 'layers'>
  const atlas = { width, height: 100, rgba }
  const texel = (picture: { rgba: Uint8Array }, layer: string, x: number, y: number) => Array.from(picture.rgba.subarray((y * width + layers.findIndex(l => l.name === layer) * 100 + x) * 4).subarray(0, 4))
  return { playback, atlas, texel }
}
/** An ornament of one colour from 40 to 60 both ways. */
const inside = (x: number, y: number) => x >= 40 && x < 60 && y >= 40 && y < 60
function gold(color = GOLD): OrnamentPicture {
  return { key: 'pin', box: [40, 40, 60, 60], pixels: { width: 20, height: 20, rgba: Uint8Array.from({ length: 1600 }, (_, i) => color[i % 4]!) }, at: [[50, 50]] }
}
const PLACE = { scale: 1, x: 0, y: 0 }

test('an arm of glasses comes before the hair where the ear it goes to is to be seen', () => {
  // An ear at either side, under the face as far as that goes, and hair over as much of each as is told.
  const heldWith = (left: number, right: number, earsLast = false, armsUnder?: OrnamentPicture['armsUnder'], armTips?: OrnamentPicture['armTips'], armRests?: OrnamentPicture['armRests']) => {
    const ears = { name: 'ears', role: 'ears', at: (x: number, y: number): Color => y >= 40 && y < 60 && (x < 15 || x >= 85) ? SKIN : CLEAR }
    const { playback, atlas } = head([
      ...(earsLast ? [] : [{ ...ears, name: 'one ear' }, { ...ears, name: 'other ear' }]),
      { name: 'face', role: 'face', at: x => x >= 10 && x < 90 ? SKIN : CLEAR },
      ...(earsLast ? [{ ...ears, name: 'one ear' }, { ...ears, name: 'other ear' }] : []),
      { name: 'one', role: 'eyewhite', at: () => CLEAR },
      { name: 'other', role: 'eyewhite', at: () => CLEAR },
      { name: 'wear', role: 'eyewear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
      { name: 'hair', role: 'front-hair', at: (x, y) => y >= 40 && y < 40 + 20 * (x < 50 ? left : right) && (x < 15 || x >= 85) ? BROWN : CLEAR },
    ])
    const eye = { y: 46, w: 4, h: 6 }
    const placed: Record<string, object> = { 'one': { side: 'L', x: 42, ...eye }, 'other': { side: 'R', x: 54, ...eye }, 'one ear': { side: 'L', w: 15 }, 'other ear': { side: 'R', x: 85, w: 15 } }
    const layers = playback.layers.map((layer) => {
      const to = { ...layer, ...placed[layer.name] }
      // A layer that is narrower than the canvas shows that part of it.
      return layer.role === 'ears' ? { ...to, atlas: { ...layer.atlas, x: layer.atlas.x + to.x / 100 * layer.atlas.w, w: layer.atlas.w * 0.15 } } : to
    })
    return takeOff({ layers } as typeof playback, atlas, PLACE, [], [{ ...gold(), ...(armsUnder && { armsUnder }), ...(armTips && { armTips }), ...(armRests && { armRests }) }]).ornaments[0]!
  }
  const armsWith = (...told: Parameters<typeof heldWith>) => heldWith(...told).arms
  assert.deepEqual(armsWith(0, 0), [true, true])
  assert.deepEqual(armsWith(0.8, 0.2), [false, true])
  assert.deepEqual(armsWith(0.2, 0.8), [true, false])
  assert.equal(armsWith(1, 1), undefined)
  // Ears painted over the face are no such ears.
  assert.equal(armsWith(0, 0, true), undefined)
  // The hair an arm goes under is told to the head, if that has it.
  assert.equal('armsUnder' in heldWith(0, 0), false)
  assert.deepEqual(heldWith(0, 0, false, [['hair'], null]).armsUnder, [['hair'], null])
  for (const name of ['lock', 'face']) assert.throws(() => heldWith(0, 0, false, [null, [name]]), new RegExp(name))
  // And the ear without the end of an arm, where it has one there: on that ear, and none for the other.
  const tip = (x: number) => ({ x, y: 48.5, fine: 1, pixels: { width: 4, height: 3, rgba: new Uint8Array(48).fill(255) } })
  const { armTips } = heldWith(0, 0, false, undefined, [tip(30.5), tip(88.5)])
  assert.equal(armTips![0], null)
  assert.deepEqual(armTips![1]!.map(({ rgba: _, ...where }) => where), [{ layer: 'other ear', u: 3, v: 48, w: 4, h: 3 }])
  assert.equal('armTips' in heldWith(0, 0, false, undefined, [tip(30.5), null]), false)
  // Where an arm lies is told by the ear that is there; one with none there lies on none.
  assert.deepEqual(heldWith(0, 0, false, undefined, undefined, [[12, 50], [88, 50]]).rests, [{ layer: 'one ear', at: [12, 50] }, { layer: 'other ear', at: [88, 50] }])
  assert.deepEqual(heldWith(0, 0, false, undefined, undefined, [[50, 50], [88, 50]]).rests, [null, { layer: 'other ear', at: [88, 50] }])
  assert.equal('rests' in heldWith(0, 0, false, undefined, undefined, [null, null]), false)
})

test('an ornament with a layer of its own has it hidden, and the hair behind is left as it was painted', () => {
  const { playback, atlas, texel } = head([
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'hair', role: 'front-hair', at: () => BROWN },
    { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual(off.hidden, ['wear'])
  assert.deepEqual(off.ornaments, [{ key: 'pin', layer: 'wear', at: [[50, 50]] }])
  for (const [x, y] of [[50, 50], [40, 40], [59, 59], [10, 10]] as const) {
    assert.deepEqual(texel(off.atlas, 'hair', x, y), BROWN)
    assert.deepEqual(texel(off.atlas, 'face', x, y), SKIN)
  }
  // It is not shown, but how it moves is told by its picture.
  assert.deepEqual(texel(off.atlas, 'wear', 50, 50), GOLD)
  // What was given is left as it was.
  assert.deepEqual(texel(atlas, 'wear', 50, 50), GOLD)
})

test('of a layer with two ornaments only the one that is modelled goes', () => {
  const second = (x: number, y: number) => x >= 80 && y >= 80
  const { playback, atlas, texel } = head([
    { name: 'hair', role: 'front-hair', at: () => BROWN },
    { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) || second(x, y) ? GOLD : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual(off.hidden, [])
  assert.equal(texel(off.atlas, 'wear', 50, 50)[3], 0)
  assert.deepEqual(texel(off.atlas, 'wear', 90, 90), GOLD)
  // Of ear-rings that is told, since the one taken out may be held by the other's ear then.
  assert.ok(!off.report.some(line => /wrong ear/.test(line)))
  const pair = { layers: playback.layers.map(layer => layer.name === 'wear' ? { ...layer, role: 'earwear' } : layer) } as typeof playback
  assert.ok(takeOff(pair, atlas, PLACE, [], [gold()]).report.some(line => /wrong ear/.test(line)))
})

test('a scrap of one that has a layer to itself goes with it, and not a thing beside it that it only touches', () => {
  const scrap = (x: number, y: number) => x >= 40 && x < 45 && y >= 40 && y < 45
  const touching = (x: number, y: number) => x >= 30 && x < 42 && y >= 56 && y < 64
  const { playback, atlas } = head([
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'wear', role: 'earwear', at: (x, y) => inside(x, y) && !scrap(x, y) ? GOLD : CLEAR },
    { name: 'scrap', role: 'earwear', at: (x, y) => scrap(x, y) ? GOLD : CLEAR },
    { name: 'other', role: 'earwear', at: (x, y) => touching(x, y) ? GOLD : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.equal(off.ornaments[0]!.layer, 'wear')
  assert.deepEqual(off.hidden, ['wear', 'scrap'])
})

test('a scrap in a layer of its own does not tell what holds an ornament that is painted into the hair', () => {
  const scrap = (x: number, y: number) => x >= 40 && x < 43 && y >= 40 && y < 43
  // The hair shows less than half of it: enough while no layer of what is worn does.
  const { playback, atlas, texel } = head([
    { name: 'scrap', role: 'earwear', at: (x, y) => scrap(x, y) ? GOLD : CLEAR },
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'hair', role: 'front-hair', at: (x, y) => inside(x, y) && y < 49 ? GOLD : BROWN },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual(off.ornaments, [{ key: 'pin', layer: 'hair', at: [[50, 50]] }])
  assert.deepEqual(off.hidden, ['scrap'])
  assert.notDeepEqual(texel(off.atlas, 'hair', 50, 45), GOLD)
  // Nothing but the scrap shows it: it is not held.
  const alone = takeOff({ layers: playback.layers.slice(0, 2) }, atlas, PLACE, [], [gold()])
  assert.deepEqual([alone.ornaments, alone.hidden], [[], []])
})

test('one worn on an ear is held by that ear, whichever layer showed it', () => {
  const heldBy = (role: string, onEar: boolean, near = true) => {
    const { playback, atlas } = head([
      { name: 'one ear', role: 'ears', at: (x, y) => x < 20 && y < 50 ? SKIN : CLEAR },
      { name: 'other ear', role: 'ears', at: (x, y) => x >= 55 && x < 70 && y < (near ? 45 : 20) ? SKIN : CLEAR },
      { name: 'face', role: 'face', at: () => SKIN },
      { name: 'wear', role, at: (x, y) => inside(x, y) ? GOLD : CLEAR },
    ])
    return takeOff(playback, atlas, PLACE, [], [{ ...gold(), ...(onEar && { onEar }) }])
  }
  for (const role of ['earwear', 'front-hair']) {
    assert.equal(heldBy(role, true).ornaments[0]!.layer, 'other ear')
    assert.equal(heldBy(role, false).ornaments[0]!.layer, 'wear')
    // With none near it goes with its layer, and that is told.
    const far = heldBy(role, true, false)
    assert.equal(far.ornaments[0]!.layer, 'wear')
    assert.ok(far.report.some(line => /has none there/.test(line)))
  }
})

test('the shadow painted about one goes with it, but not the next one beside it nor what is not modelled', () => {
  // One bar by the other, the second no wider than a scrap; a shadow under the first, and a third thing apart from them.
  const [bar, next, shadow, other] = [[40, 40, 80, 50], [80, 44, 85, 50], [50, 50, 60, 58], [10, 40, 16, 46]].map(([x0, y0, x1, y1]) => (x: number, y: number) => x >= x0! && x < x1! && y >= y0! && y < y1!) as [typeof inside, typeof inside, typeof inside, typeof inside]
  const worn = (x: number, y: number) => bar(x, y) || next(x, y) ? GOLD : shadow(x, y) ? PINK : other(x, y) ? GOLD : CLEAR
  const { playback, atlas, texel } = head([{ name: 'back', role: 'back-hair', at: () => BROWN }, { name: 'pins', role: 'headwear', at: worn }])
  const picture = (key: string, [x0, y0, x1, y1]: [number, number, number, number]): OrnamentPicture => ({ ...gold(), key, box: [x0, y0, x1, y1], pixels: { width: x1 - x0, height: y1 - y0, rgba: Uint8Array.from({ length: (x1 - x0) * (y1 - y0) * 4 }, (_, i) => GOLD[i % 4]!) } })
  const off = takeOff(playback, atlas, PLACE, [], [picture('bar', [40, 40, 80, 50]), picture('next', [80, 44, 85, 50])])
  assert.deepEqual(off.ornaments.map(({ key }) => key), ['bar', 'next'])
  assert.deepEqual([[60, 45], [82, 47], [55, 57], [13, 43]].map(([x, y]) => texel(off.atlas, 'pins', x!, y!)[3]! > 0), [false, false, false, true])
  // What touches a small one is no scrap of it for being small beside a large one of the same layer.
  const few = takeOff(playback, atlas, PLACE, [], [picture('next', [80, 44, 85, 50]), picture('other', [10, 40, 16, 46])])
  assert.ok(texel(few.atlas, 'pins', 60, 45)[3]! > 0)
})

test('one painted into the hair leaves hair, not a hole', () => {
  const { playback, atlas, texel } = head([
    { name: 'face', role: 'face', at: () => CLEAR },
    { name: 'hair', role: 'front-hair', at: (x, y) => inside(x, y) ? GOLD : x < 50 ? BROWN : PINK },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual(off.hidden, [])
  for (let y = 36; y < 64; y++) {
    for (let x = 36; x < 64; x++) {
      const [r, g, b, a] = texel(off.atlas, 'hair', x, y) as Color
      assert.equal(a, 255)
      // Between the two colours about it, with nothing of the gold.
      assert.ok(r >= BROWN[0] - 2 && r <= PINK[0] + 2 && g >= BROWN[1] - 2 && g <= PINK[1] + 2 && b >= BROWN[2] - 2 && b <= PINK[2] + 2, `${x}, ${y}: ${r} ${g} ${b}`)
    }
  }
  assert.ok(texel(off.atlas, 'hair', 42, 50)[0]! < texel(off.atlas, 'hair', 57, 50)[0]!, 'it goes from the one to the other')
})

test('what is cut to the face covers no hole beside it', () => {
  const { playback, atlas, texel } = head([
    { name: 'hair', role: 'back-hair', at: (x, y) => inside(x, y) ? CLEAR : BROWN },
    { name: 'face', role: 'face', at: x => x < 30 ? SKIN : CLEAR },
    { name: 'cast', role: 'facedetail', at: x => x < 80 ? PINK : CLEAR },
    { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
  ])
  const filled = (drawn: object) => texel(takeOff({ ...playback, ...drawn } as typeof playback, atlas, PLACE, [], [gold()]).atlas, 'hair', 50, 50)[3]! > 0
  assert.equal(filled({}), false)
  assert.equal(filled({ version: 10, drawing: { version: 1, clips: [{ layers: ['cast'], inside: ['face'] }] } }), true)
  assert.equal(filled({ version: 10, drawing: { version: 1, clips: [{ layers: ['cast'], outside: ['face'] }] } }), false)
})

test('a loose strand that goes by beside the hair makes no hole of what is between them', () => {
  const { playback, atlas, texel } = head([
    { name: 'hair', role: 'front-hair', at: (x, y) => inside(x, y) ? GOLD : x < 50 || Math.abs(x - 64 - (y - 50) / 4) < 2 ? BROWN : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual([[44, 50], [56, 50], [58, 44]].map(([x, y]) => texel(off.atlas, 'hair', x!, y!)[3]), [255, 0, 0])
})

test('hair of an ornament\'s colour is no ornament where that has a layer of its own', () => {
  const { playback, atlas, texel } = head([
    { name: 'hair', role: 'front-hair', at: (x, y) => inside(x, y) && y >= 50 ? BROWN : PINK },
    { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) ? PINK : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold(PINK)])
  assert.deepEqual(off.hidden, ['wear'])
  assert.deepEqual(texel(off.atlas, 'hair', 50, 45), texel(atlas, 'hair', 50, 45))
  assert.deepEqual(texel(off.atlas, 'hair', 50, 55), BROWN)
})

test('hair that is not painted under what is worn on it is drawn on, before the face too', () => {
  const { playback, atlas, texel } = head([
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'hair', role: 'front-hair', at: (x, y) => inside(x, y) ? CLEAR : BROWN },
    { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual(texel(off.atlas, 'hair', 50, 50), BROWN)
  // Glasses are worn on the face: between them and the hair is skin.
  const glasses = { layers: playback.layers.map(layer => layer.name === 'wear' ? { ...layer, role: 'eyewear' } : layer) } as typeof playback
  assert.equal(texel(takeOff(glasses, atlas, PLACE, [], [gold()]).atlas, 'hair', 50, 50)[3], 0)
})

test('glasses before both eyes are held by those, and others by what they were painted on', () => {
  const { playback, atlas } = head([
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'one', role: 'eyewhite', at: () => CLEAR },
    { name: 'other', role: 'eyewhite', at: () => CLEAR },
    { name: 'wear', role: 'eyewear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
  ])
  // The right eye of the picture comes first here, and the canvas is half as large as the drawing.
  const held = (right: number, role = 'eyewear') => {
    const layers = playback.layers.map(layer => layer.name === 'one' ? { ...layer, side: 'R', x: right, y: 46, w: 4, h: 6 } : layer.name === 'other' ? { ...layer, side: 'L', x: 42, y: 47, w: 4, h: 4 } : layer.name === 'wear' ? { ...layer, role } : layer)
    const drawn = { ...gold(), box: [80, 80, 120, 120] as OrnamentPicture['box'], at: [[100, 100]] as [number, number][] }
    return takeOff({ layers } as typeof playback, atlas, { scale: 2, x: 0, y: 0 }, [], [drawn]).ornaments[0]
  }
  assert.deepEqual(held(54), { key: 'pin', layer: 'wear', at: [[44, 49], [56, 49]], by: ['other', 'one'] })
  // Before one eye alone, or worn in the hair.
  assert.deepEqual(held(70), { key: 'pin', layer: 'wear', at: [[50, 50]] })
  assert.deepEqual(held(54, 'headwear'), { key: 'pin', layer: 'wear', at: [[50, 50]] })
})

test('of the hair about what is worn on it only the front is drawn on before the face, each layer to where it meets the next', () => {
  const hole = (x: number, y: number) => inside(x, y) ? CLEAR : BROWN
  for (const behind of [() => BROWN, hole]) {
    const { playback, atlas, texel } = head([
      { name: 'behind', role: 'back-hair', at: behind },
      { name: 'face', role: 'face', at: () => SKIN },
      { name: 'left', role: 'front-hair', at: (x, y) => x < 50 ? hole(x, y) : CLEAR },
      { name: 'right', role: 'front-hair', at: (x, y) => x < 50 || inside(x, y) ? CLEAR : PINK },
      { name: 'wear', role: 'headwear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
    ])
    const off = takeOff(playback, atlas, PLACE, ['behind'], [gold()])
    assert.deepEqual(texel(off.atlas, 'behind', 50, 50), texel(atlas, 'behind', 50, 50))
    for (let y = 40; y < 60; y++) {
      for (let x = 40; x < 60; x++) assert.ok(['left', 'right'].some(name => texel(off.atlas, name, x, y)[3] === 255), `${x}, ${y}`)
      assert.deepEqual([texel(off.atlas, 'left', 42, y), texel(off.atlas, 'right', 57, y)], [BROWN, PINK])
      // Neither goes on under the whole of it.
      assert.deepEqual([texel(off.atlas, 'left', 57, y)[3], texel(off.atlas, 'right', 42, y)[3]], [0, 0])
    }
  }
})

test('a head is given no more different layers of hair over its ornaments than it may have', () => {
  const spots = [0, 1, 2, 3, 4, 5]
  const spot = (i: number, color: Color) => (x: number, y: number) => x >= i * 16 && x < i * 16 + 10 && y >= 40 && y < 60 ? color : CLEAR
  // Each has a lock right after it, over a part of it that is the smaller the later.
  const { playback, atlas } = head(spots.flatMap(i => [
    { name: `wear ${i}`, role: 'headwear', at: spot(i, GOLD) },
    { name: `lock ${i}`, role: 'front-hair', at: (x: number, y: number) => y >= 42 + i ? CLEAR : spot(i, BROWN)(x, y) },
  ]))
  const pins = spots.map((i): OrnamentPicture => ({ key: `pin ${i}`, box: [i * 16, 40, i * 16 + 10, 60], pixels: { width: 10, height: 20, rgba: Uint8Array.from({ length: 800 }, (_, k) => GOLD[k % 4]!) }, at: [[i * 16 + 5, 50]] }))
  const off = takeOff(playback, atlas, PLACE, [], pins)
  const lists = off.ornaments.map(({ over }) => over!)
  assert.equal(new Set(lists.map(list => JSON.stringify(list))).size, 4)
  assert.doesNotThrow(() => readVnextHeadManifest({ format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'a', atlas: 'b', place: PLACE, back: [], ornaments: off.ornaments }))
  // None is under hair it is painted over, and the locks that hide most are kept.
  lists.forEach((list, i) => assert.ok(list.every(name => Number(name.at(-1)) >= i)))
  assert.deepEqual([3, 4, 5].map(i => lists[i]!.includes(`lock ${i}`)), [true, true, true])
  assert.ok(off.report.some(line => line.startsWith('too many')))
})

test('the hair that arms go under counts among those, and stays as it was told', () => {
  const spots = [0, 1, 2, 3]
  const spot = (i: number, color: Color, to = 20) => (x: number, y: number) => x >= i * 25 && x < i * 25 + 10 && y >= 4 && y < to ? color : CLEAR
  const { playback, atlas } = head([
    { name: 'rear', role: 'back-hair', at: (_, y) => y >= 90 ? BROWN : CLEAR },
    { name: 'face', role: 'face', at: (_, y) => y >= 30 && y < 80 ? SKIN : CLEAR },
    { name: 'one', role: 'eyewhite', at: () => CLEAR },
    { name: 'other', role: 'eyewhite', at: () => CLEAR },
    ...spots.flatMap(i => [
      { name: `wear ${i}`, role: 'headwear', at: spot(i, GOLD) },
      { name: `lock ${i}`, role: 'front-hair', at: spot(i, BROWN, 14 - i) },
    ]),
    { name: 'wear', role: 'eyewear', at: (x, y) => inside(x, y) ? GOLD : CLEAR },
  ])
  const eyes: Record<string, object> = { one: { side: 'L', x: 42, y: 46, w: 4, h: 6 }, other: { side: 'R', x: 54, y: 46, w: 4, h: 6 } }
  const layers = playback.layers.map(layer => ({ ...layer, ...eyes[layer.name] }))
  const pins = spots.map((i): OrnamentPicture => ({ key: `pin ${i}`, box: [i * 25, 4, i * 25 + 10, 20], pixels: { width: 10, height: 16, rgba: Uint8Array.from({ length: 640 }, (_, k) => GOLD[k % 4]!) }, at: [[i * 25 + 5, 12]] }))
  const off = (armsUnder: OrnamentPicture['armsUnder']) => takeOff({ layers } as typeof playback, atlas, PLACE, ['rear'], [{ ...gold(), key: 'glasses', armsUnder }, ...pins])
  const lists = (of: Pick<ReturnType<typeof off>, 'ornaments'>) => of.ornaments.filter(({ key }) => key !== 'glasses').map(({ over = [] }) => over)
  // One that lies over an ornament as well is drawn once.
  const shared = off([['lock 3'], null])
  assert.deepEqual(lists(shared), spots.map(i => spots.slice(i).map(k => `lock ${k}`)))
  assert.ok(!shared.report.some(line => line.startsWith('too many')))
  for (const [armsUnder, left] of [[[['lock 0', 'lock 1'], null], 3], [[['lock 0', 'lock 1'], ['lock 0', 'lock 2']], 2]] as [OrnamentPicture['armsUnder'], number][]) {
    const { ornaments, report } = off(armsUnder)
    assert.deepEqual(ornaments.find(({ key }) => key === 'glasses')!.armsUnder, armsUnder)
    assert.equal(new Set(lists({ ornaments }).map(String)).size, left)
    assert.doesNotThrow(() => readVnextHeadManifest({ format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'a', atlas: 'b', place: PLACE, back: [], ornaments }))
    assert.ok(report.some(line => line.startsWith('too many')))
  }
  // One that is drawn for an arm as well is not made less for nothing.
  assert.deepEqual(lists(off([['lock 0', 'lock 1', 'lock 2', 'lock 3'], ['lock 1']]))[0], spots.map(i => `lock ${i}`))
  // The hair behind the face lies over no arm.
  assert.throws(() => off([['rear'], null]), /rear/)
})

test('the hair over each ornament is told of that one alone, without the hair it was painted into', () => {
  const at = (from: number, to: number, color: Color) => (x: number, y: number) => x >= from && x < to && y >= 40 && y < 60 ? color : CLEAR
  const { playback, atlas } = head([
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'glasses', role: 'eyewear', at: at(10, 30, GOLD) },
    { name: 'fringe', role: 'front-hair', at: (x, y) => x >= 25 && !(inside(x, y) && x < 52) ? BROWN : inside(x, y) ? GOLD : CLEAR },
    { name: 'wear', role: 'headwear', at: at(40, 60, GOLD) },
    { name: 'lock', role: 'front-hair', at: at(57, 70, PINK) },
  ])
  const off = takeOff(playback, atlas, PLACE, [], [{ ...gold(), key: 'glasses', box: [10, 40, 30, 60], at: [[20, 50]] }, gold()])
  assert.deepEqual(off.ornaments.map(({ key, over }) => [key, over]), [['glasses', ['fringe', 'lock']], ['pin', ['lock']]])
})

test('one that hair lies over is told so, and one on the hair behind as well', () => {
  const layers = [
    { name: 'hair behind', role: 'back-hair', at: () => BROWN },
    { name: 'wear behind', role: 'headwear', at: () => CLEAR },
    { name: 'face', role: 'face', at: () => SKIN },
    { name: 'glasses', role: 'eyewear', at: (x: number, y: number) => inside(x, y) && (x < 46 || x > 54) ? GOLD : CLEAR },
    { name: 'hair', role: 'front-hair', at: (x: number) => x > 45 && x < 55 ? BROWN : CLEAR },
  ]
  const { playback, atlas } = head(layers)
  // Cut out where the hair lies over it.
  const seen = { ...gold(), pixels: { width: 20, height: 20, rgba: Uint8Array.from({ length: 1600 }, (_, i) => (i >> 2) % 20 > 5 && (i >> 2) % 20 < 15 ? 0 : GOLD[i % 4]!) } }
  const off = takeOff(playback, atlas, PLACE, ['hair behind', 'wear behind'], [seen])
  assert.deepEqual(off.ornaments[0]!.over, ['hair'])
  assert.ok(!off.ornaments[0]!.behind)
  assert.deepEqual(off.hidden, ['glasses'])

  layers[1]!.at = (x, y) => inside(x, y) ? GOLD : CLEAR
  layers[3]!.at = () => CLEAR
  const other = head(layers)
  const behind = takeOff(other.playback, other.atlas, PLACE, ['hair behind', 'wear behind'], [gold()])
  assert.equal(behind.ornaments[0]!.behind, true)
  assert.equal(behind.ornaments[0]!.over, undefined)
})

test('an ornament the head does not show is not held by it, and that is said', () => {
  const { playback, atlas } = head([{ name: 'hair', role: 'front-hair', at: () => BROWN }])
  const off = takeOff(playback, atlas, PLACE, [], [gold()])
  assert.deepEqual([off.ornaments, off.hidden], [[], []])
  assert.deepEqual(off.atlas, atlas)
  assert.ok(off.report.some(line => line.startsWith('pin:')))
})

test('the ornaments of a figure are cut from its atlas, each with all of its parts', () => {
  const { manifest } = madeFigure(ADORNED)
  const { width, height } = manifest.atlas
  const at = (x: number, y: number): Color => [x % 256, y % 256, 7, 255]
  const atlas = { width, height, rgba: Uint8Array.from({ length: width * height * 4 }, (_, i) => at((i >> 2) % width, Math.floor((i >> 2) / width))[i % 4]!) }
  const clasp = manifest.parts.find(p => p.name === 'clasp')!.ornament!
  const pin = manifest.parts.find(p => p.name === 'pin')!.ornament!
  clasp.key = 'pin'
  const pictures = ornamentPictures(manifest, atlas, () => [])
  assert.deepEqual(pictures.map(({ key }) => key), ['pin', 'drop'])
  const { box, pixels } = pictures[0]!
  assert.deepEqual(box, [0, 1, 2, 3].map(i => Math[i < 2 ? 'min' : 'max'](pin.box[i]!, clasp.box[i]!)))
  const read = (x: number, y: number) => Array.from(pixels.rgba.subarray(((y - box[1]) * pixels.width + x - box[0]) * 4).subarray(0, 4))
  for (const each of [pin, clasp]) assert.deepEqual(read(each.box[0], each.box[1]), at(each.box[0], each.box[1]))
  assert.equal(pixels.width, box[2] - box[0])
  // A stiff one is held by its seat and its ends, what hangs by its seat alone.
  assert.deepEqual(pictures.map(({ at }) => at.length), [5, 1])
})

test('what the parts of glasses say of the hair their arms go under is put together', () => {
  const { manifest } = madeFigure(ADORNED)
  const { width, height } = manifest.atlas
  const atlas = { width, height, rgba: new Uint8Array(width * height * 4).fill(255) }
  const [pin, clasp] = ['pin', 'clasp'].map(name => manifest.parts.find(p => p.name === name)!.ornament!) as [VnextOrnament, VnextOrnament]
  clasp.key = 'pin'
  const told = () => ornamentPictures(manifest, atlas, () => [])[0]!.armsUnder
  assert.equal(told(), undefined)
  pin.armsUnder = [['one'], null]
  clasp.armsUnder = [null, ['other']]
  assert.deepEqual(told(), [['one'], ['other']])
  clasp.armsUnder = [['one', 'one'], []]
  assert.deepEqual(told(), [['one'], []])
  clasp.armsUnder = [['other'], null]
  assert.throws(told, /pin/)
})

test('the ear without the end of an arm goes from the figure’s atlas to the head, by the part of glasses that has it', () => {
  const { manifest } = madeFigure(ADORNED)
  const { width, height } = manifest.atlas
  const atlas = { width, height, rgba: Uint8Array.from({ length: width * height * 4 }, (_, i) => i % 4 < 3 ? (i >> 2) % 200 : 255) }
  const [pin, clasp] = ['pin', 'clasp'].map(name => manifest.parts.find(p => p.name === name)!.ornament!) as [VnextOrnament, VnextOrnament]
  clasp.key = 'pin'
  const told = () => ornamentPictures(manifest, atlas, () => [])[0]!.armTips
  assert.equal(told(), undefined)
  const tip = { x: 7, y: 8, u: 3, v: 2, w: 2, h: 2, fine: 4 }
  clasp.armTips = [null, tip]
  const at = (u: number, v: number) => [...atlas.rgba.subarray((v * width + u) * 4).subarray(0, 4)]
  assert.deepEqual(told(), [null, { x: 7, y: 8, fine: 4, pixels: { width: 2, height: 2, rgba: Uint8Array.from([...at(3, 2), ...at(4, 2), ...at(3, 3), ...at(4, 3)]) } }])
  pin.armTips = [tip, null]
  assert.equal(told()!.filter(Boolean).length, 2)
  // Two parts may say the same, and not different things.
  pin.armTips = [null, { ...tip }]
  assert.equal(told()!.filter(Boolean).length, 1)
  pin.armTips = [null, { ...tip, u: 9 }]
  assert.throws(told, /pin/)
})

test('one with a picture of its own is looked for as its surface looks in the drawing', () => {
  const { manifest, geometry } = madeFigure(ADORNED)
  const { width, height } = manifest.atlas
  const part = manifest.parts.find(p => p.name === 'pin')!
  const { center: [cx, cy], distance, offsetX } = manifest.drawing
  // A wire 20 wide and 2 high, whose picture goes on down it, and one behind it that is hidden.
  const wire = (z: number, high: number, row: number) => [[0, 0], [20, 0], [0, 1], [20, 1]].map(([x, y]) => {
    const near = distance / (distance - z)
    return { position: [(90 + x! - 0.5 + offsetX - cx) / near + cx, -((60 + y! * high - 0.5 - cy) / near + cy), z], drawn: [x! / 20 * 4 - 0.5, row + y! * 2 - 0.5, 0] }
  })
  const vertices = [...wire(30, 2, 0), ...wire(-40, 2, 2)]
  const surfaces = readSurfaces(manifest, geometry.buffer)
  Object.assign(surfaces[manifest.parts.indexOf(part)]!, { positions: Float32Array.from(vertices.flatMap(v => v.position)), drawn: Float32Array.from(vertices.flatMap(v => v.drawn)), triangles: Uint16Array.of(0, 1, 2, 1, 3, 2, 4, 5, 6, 5, 7, 6) })
  Object.assign(part.picture!, { x: 0, y: 0, w: 4, h: 4 })
  Object.assign(part.ornament!, { fine: 1, ownPicture: true, box: [88, 58, 112, 64] })
  const atlas = { width, height, rgba: new Uint8Array(width * height * 4) }
  for (let i = 0; i < 16; i++) atlas.rgba.set(i < 8 ? GOLD : PINK, ((part.picture!.v + (i >> 2)) * width + part.picture!.u + i % 4) * 4)
  manifest.parts = [part]
  const { box, pixels } = ornamentPictures(manifest, atlas, () => [surfaces.find(each => each.part === part)!])[0]!
  assert.deepEqual(box, [88, 58, 112, 64])
  const fine = pixels.width / 24
  const read = (x: number, y: number) => Array.from(pixels.rgba.subarray((Math.floor((y - 58) * fine) * pixels.width + Math.floor((x - 88) * fine)) * 4).subarray(0, 4))
  for (const [x, y] of [[90.2, 60.2], [100, 61], [109.8, 61.8]] as const) assert.deepEqual(read(x, y), GOLD, `${x} ${y}`)
  for (const [x, y] of [[89.5, 61], [110.5, 61], [100, 59.5], [100, 62.5]] as const) assert.deepEqual(read(x, y), CLEAR, `${x} ${y}`)
})
