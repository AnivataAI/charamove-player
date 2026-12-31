import assert from 'node:assert/strict'
import test from 'node:test'
import { IDENTITY_DRIVER } from '../motion/driver'
import { browsOverFace } from './browsOverFace'
import { Anime25DFaceFrames, browOverHair, browsPaintedOverHair } from './faceFrames'
import { Anime25DIrisRebound } from './irisRebound'
import { browLiftOf } from './layerDeformation'

test('brows show through the bangs only as they move, so the portrait at rest stays as drawn', () => {
  assert.equal(browOverHair(IDENTITY_DRIVER), 0)
  // A small speaking accent barely shows; a raised, lowered or knit brow does.
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browLift: 0.1 }), 0)
  const slight = browOverHair({ ...IDENTITY_DRIVER, browLift: 0.25 })
  const raised = browOverHair({ ...IDENTITY_DRIVER, browLift: 1 })
  assert.ok(slight > 0 && slight < raised)
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browLift: -1 }), raised)
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browTilt: -1 }), raised)
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browTiltR: 0.6 }), raised)
  // Never more than about half: the hair stays in front.
  assert.ok(raised > 0.4 && raised < 0.6)
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browLift: Number.NaN }), 0)
})

test('a brow raised by itself shows through as both do, and never goes past where both go', () => {
  const raised = browOverHair({ ...IDENTITY_DRIVER, browLift: 1 })
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browLiftL: 1 }), raised)
  assert.equal(browOverHair({ ...IDENTITY_DRIVER, browLiftR: -1 }), raised)
  assert.equal(browLiftOf({ browLift: 0.8, browLiftL: 0.6, browLiftR: -0.3 }, 'L'), 1)
  assert.equal(browLiftOf({ browLift: 0.8, browLiftL: 0.6, browLiftR: -0.3 }, 'R'), 0.5)
  assert.equal(browLiftOf({ browLift: 0.37, browLiftL: 0, browLiftR: 0 }, 'L'), 0.37)
})

const stack = (...roles: string[]) => roles.map(role => role.endsWith('*') ? { role: role.slice(0, -1), group: 'body' as const } : { role, group: 'head' as const }) as Parameters<typeof browsPaintedOverHair>[0]

test('a package has painted its brows over the hair with a brow after the last front hair of the head', () => {
  assert.equal(browsPaintedOverHair(stack('face', 'eyebrow', 'front-hair', 'front-hair', 'eyebrow', 'headwear')), true)
  assert.equal(browsPaintedOverHair(stack('face', 'front-hair', 'eyebrow', 'front-hair*')), true)
  for (const roles of [['face', 'eyebrow', 'front-hair'], ['front-hair', 'eyebrow', 'front-hair'], ['face', 'eyebrow'], ['front-hair*', 'eyebrow'], ['front-hair', 'face'], []])
    assert.equal(browsPaintedOverHair(stack(...roles)), false, roles.join())
  // As they are drawn: a brow the package has under the face is over the hair there.
  const { layers } = browsOverFace({ layers: stack('eyebrow', 'front-hair', 'face').map(layer => ({ name: layer.role, ...layer })) } as unknown as Parameters<typeof browsOverFace>[0])
  assert.equal(browsPaintedOverHair(layers), true)
})

test('brows painted over the hair are not shown through it once more, nor are those the package before had showing', () => {
  const anchors = {
    face: { x0: -160, x1: 160, y0: -160, y1: 200, cx: 0, cy: 20 }, mouth: { x0: -30, x1: 30, y0: 94, y1: 106, cx: 0, cy: 100 },
    eyeL: { x0: -90, x1: -30, y0: -10, y1: 30 }, eyeR: { x0: 30, x1: 90, y0: -10, y1: 30 }, faceScale: 1,
  }
  const frames = new Anime25DFaceFrames({ ...IDENTITY_DRIVER, browLift: 1 }, new Anime25DIrisRebound(), { opacity: () => 1 } as never)
  const put = (...roles: string[]) => {
    const layers = roles.map((role, index) => ({ name: `${role}-${index}`, role, group: 'head', side: null, fade: null, x: 0, y: 0, w: 10, h: 10 }))
    frames.bind(frames.measure({ version: 10, layers, anchors, mouthProfile: { bridges: [] } } as never))
    return layers.map(source => ({ source }) as unknown as Parameters<typeof frames.prepare>[1][number])
  }
  let time = 0
  const shown = (layers: ReturnType<typeof put>, frameCount: number) => {
    for (let i = 0; i < frameCount; i++) frames.prepare({ time: time += 1 / 60, jawDrop: 0, jawOpen: 0, stickerFaceMotion: null, stickerMouthShare: 0, headTurn: null }, layers)
    return layers.filter(layer => layer.source.role === 'eyebrow').map(layer => layer.overHair!)
  }
  const [plain] = shown(put('face', 'eyebrow', 'front-hair'), 60)
  assert.ok(plain! > 0.44)
  const painted = put('face', 'eyebrow', 'front-hair', 'eyebrow')
  assert.deepEqual(shown(painted, 1), [0, 0])
  assert.deepEqual(shown(painted, 60), [0, 0])
  // And from it to one that has not: they come through from none.
  const [back] = shown(put('face', 'eyebrow', 'front-hair'), 1)
  assert.ok(back! > 0 && back! < 0.2)
})
