import type { EyeJellyDrive, EyeJellyMove } from './eyeJelly'
import assert from 'node:assert/strict'
import test from 'node:test'
import { IDENTITY_DRIVER } from '../motion/driver'
import { Anime25DEyeJelly, eyeJellyPart } from './eyeJelly'
import { Anime25DIrisRebound } from './irisRebound'
import { bindAnime25DEyeFeature, deformAnime25DEyeFeaturePoint, hasLayeredEyes, irisPartOf } from './layerDeformation'

const STILL: EyeJellyDrive = { lidL: 1, lidR: 1, eyeWide: 0, gazeX: 0, gazeY: 0, headYaw: 0, headPitch: 0, headRoll: 0 }
const lies = ({ x, y, scaleX, scaleY }: EyeJellyMove) => Math.abs(x) + Math.abs(y) + Math.abs(scaleX - 1) + Math.abs(scaleY - 1)

test('the parts of an iris are told by their names, and an iris with its highlight alone is not a layered eye', () => {
  assert.equal(eyeJellyPart('irides-pupil'), 'pupil')
  assert.equal(eyeJellyPart('irides'), null)
  assert.equal(irisPartOf({ role: 'irides', name: 'irides-spark-2-L' }), 'spark')
  assert.equal(irisPartOf({ role: 'eyelash', name: 'irides-pupil-L' }), null)
  assert.equal(hasLayeredEyes([{ role: 'irides', name: 'irides-L' }, { role: 'irides', name: 'irides-highlight-L' }]), false)
  assert.equal(hasLayeredEyes([{ role: 'irides', name: 'irides-glow-R' }]), true)
})

test('eyes that rest lie as drawn, and say nothing moved', () => {
  const eyes = new Anime25DEyeJelly()
  eyes.step(1 / 60, STILL, false)
  const { revision } = eyes
  for (let i = 0; i < 60; i++) eyes.step(1 / 60, STILL, false)
  assert.equal(eyes.revision, revision)
  for (const part of [eyes.L.iris, eyes.L.pupil, eyes.L.glow, eyes.L.highlight, ...eyes.L.sparks]) assert.equal(lies(part), 0)
  assert.equal(Math.abs(eyes.L.lid) + Math.abs(eyes.L.tips), 0)
})

test('a wink bounces its own eye alone: the pupil most, a few times, and it comes to rest, on any screen', () => {
  for (const fps of [30, 60, 144]) {
    const eyes = new Anime25DEyeJelly()
    let pupil = 0
    let iris = 0
    let turns = 0
    let last = 0
    for (let i = 0; i <= fps * 4; i++) {
      const t = i / fps
      eyes.step(1 / fps, { ...STILL, lidL: t < 0.1 ? 1 - t / 0.1 : t < 0.3 ? 0 : t < 0.4 ? (t - 0.3) / 0.1 : 1 }, false)
      assert.equal(lies(eyes.R.pupil), 0)
      if (t <= 0.4) continue
      const swell = eyes.L.pupil.scaleY - 1
      pupil = Math.max(pupil, swell)
      iris = Math.max(iris, eyes.L.iris.scaleY - 1)
      if (swell * last < 0) turns++
      if (swell !== 0) last = swell
    }
    assert.ok(pupil > 0.1 && pupil < 0.45, `${fps} fps: ${pupil}`)
    assert.ok(iris > 0.03 && iris < pupil, `${fps} fps: ${iris}`)
    assert.ok(turns >= 3, `${fps} fps: ${turns}`)
    assert.equal(lies(eyes.L.pupil) + lies(eyes.L.glow) + Math.abs(eyes.L.lid) + Math.abs(eyes.L.tips), 0)
  }
})

test('what lies in the iris stays behind a darting look and a turning head, then passes it', () => {
  for (const key of ['gazeX', 'headYaw'] as const) {
    const eyes = new Anime25DEyeJelly()
    let behind = 0
    let past = 0
    for (let i = 0; i < 90; i++) {
      eyes.step(1 / 60, { ...STILL, [key]: Math.min(1, i / 6) }, false)
      behind = Math.min(behind, eyes.L.glow.x)
      past = Math.max(past, eyes.L.glow.x)
    }
    assert.ok(behind < -0.05 && past > 0.02, `${key}: ${behind} ${past}`)
  }
})

test('an eye another drawing takes over is held still, and a value that is no number moves nothing', () => {
  const eyes = new Anime25DEyeJelly()
  for (let i = 0; i < 30; i++) eyes.step(1 / 60, { ...STILL, lidL: i % 7 / 7, lidR: i % 5 / 5, gazeX: i % 3 }, true)
  assert.equal(lies(eyes.L.pupil) + lies(eyes.R.glow), 0)
  for (let i = 0; i < 30; i++) eyes.step(1 / 60, { ...STILL, gazeX: Number.NaN, headYaw: Number.POSITIVE_INFINITY }, false)
  assert.ok([eyes.L.pupil, eyes.L.glow].every(part => Number.isFinite(lies(part))))
})

test('the pooled light gives inside the iris and never leaves its rim', () => {
  const eye = { x0: 0, x1: 100, y0: 0, y1: 80, icx: 50, icy: 40, closeY: 60 }
  const driver = { ...IDENTITY_DRIVER, lidL: 1 }
  const source = { fade: 'eyeOpen', role: 'irides', side: 'L', name: 'irides-glow-L', x: 20, y: 45, w: 60, h: 30 } as const
  const input = bindAnime25DEyeFeature(source, eye, 1, driver)!
  assert.equal(input.kind, 'eye-open-part')
  Object.assign(input, { irisRadiusX: 36, irisRadiusY: 36 })
  const iris = new Anime25DIrisRebound()
  iris.setLayered(true)
  let inner = 0
  for (let i = 0; i < 60; i++) {
    iris.step(1 / 60, 1, 0, 0, 0, false, { ...STILL, headYaw: Math.min(1, i / 5) })
    const rim = { x: 86, y: 40 }
    const middle = { x: 50, y: 50 }
    deformAnime25DEyeFeaturePoint(rim, input, iris)
    deformAnime25DEyeFeaturePoint(middle, input, iris)
    // The rim moves as the whole iris does, and no more.
    const { x, scaleX } = iris.jelly!.L.iris
    assert.ok(Math.abs(rim.x - (50 + (36 + x * 36) * scaleX)) < 1e-6)
    inner = Math.max(inner, Math.abs(middle.x - 50))
  }
  assert.ok(inner > 2, String(inner))
  iris.setLayered(false)
  assert.equal(iris.jelly, null)
})
