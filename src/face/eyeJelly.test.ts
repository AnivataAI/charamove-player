import type { EyeJellyDrive, EyeJellyMove } from './eyeJelly'
import assert from 'node:assert/strict'
import test from 'node:test'
import { IDENTITY_DRIVER } from '../motion/driver'
import { Anime25DEyeJelly, eyeJellyPart, waterBend, waterShown } from './eyeJelly'
import { Anime25DIrisRebound } from './irisRebound'
import { bindAnime25DEyeFeature, deformAnime25DEyeFeaturePoint, hasLayeredEyes, irisPartOf } from './layerDeformation'

const STILL: EyeJellyDrive = { lidL: 1, lidR: 1, eyeWide: 0, gazeX: 0, gazeY: 0, headYaw: 0, headPitch: 0, headRoll: 0 }
const lies = ({ x, y, scaleX, scaleY }: EyeJellyMove) => Math.abs(x) + Math.abs(y) + Math.abs(scaleX - 1) + Math.abs(scaleY - 1)

test('the parts of an iris are told by their names, and an iris with its highlight alone is not a layered eye', () => {
  for (const part of ['pupil', 'core', 'glow', 'gleam', 'spark', 'highlight']) assert.equal(eyeJellyPart(`irides-${part}`), part)
  assert.equal(eyeJellyPart('irides'), null)
  assert.equal(irisPartOf({ role: 'irides', name: 'irides-spark-2-L' }), 'spark')
  assert.equal(irisPartOf({ role: 'eyelash', name: 'irides-pupil-L' }), null)
  assert.equal(hasLayeredEyes([{ role: 'irides', name: 'irides-L' }, { role: 'irides', name: 'irides-highlight-L' }]), false)
  assert.equal(hasLayeredEyes([{ role: 'irides', name: 'irides-glow-R' }]), true)
})

test('calm water runs slowly on, a little; a glance stirs it, and it calms again', () => {
  const eyes = new Anime25DEyeJelly()
  const bend = { x: 0, y: 0 }
  const over = (frames: number, gazeX: number) => {
    let far = 0
    const from = eyes.L.water.phase
    for (let i = 0; i < frames; i++) {
      eyes.step(1 / 60, { ...STILL, gazeX }, false)
      waterBend(eyes.L.water, 'glow', 0, 0.2, 0.3, bend)
      far = Math.max(far, Math.hypot(bend.x, bend.y))
    }
    return { far, ran: (eyes.L.water.phase - from) / frames }
  }
  const calm = over(240, 0)
  const stirred = over(45, 0.8)
  over(420, 0.8)
  const after = over(240, 0.8)
  assert.ok(calm.far > 0.01 && calm.far < 0.05, String(calm.far))
  assert.ok(stirred.far > calm.far * 1.3 && stirred.ran > calm.ran * 1.3, `${calm.far} ${stirred.far} ${calm.ran} ${stirred.ran}`)
  assert.ok(Math.abs(after.far - calm.far) < 0.01 && eyes.L.water.stir < 0.02, `${after.far} ${eyes.L.water.stir}`)
  // The net of light shows with it, and the eye is told to be drawn anew.
  const { revision } = eyes
  const faint = waterShown(eyes.L.water, 'gleam', 0)
  over(12, -0.8)
  assert.ok(waterShown(eyes.L.water, 'gleam', 0) > faint * 1.5)
  assert.ok(eyes.revision > revision)
})

test('each layer wanders up, down and to either side by itself, smoothly, and both eyes\' drops go together', () => {
  const eyes = new Anime25DEyeJelly()
  const ways = { highlight: [] as number[][], pupil: [] as number[][], spark: [] as number[][] }
  for (let i = 0; i < 60 * 30; i++) {
    eyes.step(1 / 60, STILL, false)
    const { wander } = eyes.L
    ways.highlight.push([wander.highlight.x, wander.highlight.y])
    ways.pupil.push([wander.pupil.x, wander.pupil.y])
    ways.spark.push([wander.sparks[0]!.x, wander.sparks[0]!.y])
    assert.deepEqual(eyes.R.wander.highlight, wander.highlight)
  }
  for (const [part, far] of [['highlight', 0.04], ['pupil', 0.02], ['spark', 0.05]] as const) {
    for (const axis of [0, 1]) {
      const way = ways[part].map(at => at[axis]!)
      assert.ok(Math.max(...way) > far && Math.min(...way) < -far, `${part} ${axis}: ${Math.min(...way)} ${Math.max(...way)}`)
      assert.ok(way.every((at, i) => i === 0 || Math.abs(at - way[i - 1]!) < 0.02), `${part} ${axis} jumps`)
    }
  }
  const together = (a: number[][], b: number[][]) => {
    const dot = (p: number[][], q: number[][]) => p.reduce((sum, at, i) => sum + at[0]! * q[i]![0]!, 0)
    return dot(a, b) / Math.sqrt(dot(a, a) * dot(b, b))
  }
  assert.ok(Math.abs(together(ways.highlight, ways.pupil)) < 0.5 && Math.abs(together(ways.highlight, ways.spark)) < 0.5)
})

test('a wink stirs its own eye alone: the pupil gives after it, back and forth a few times, and settles, on any screen', () => {
  for (const fps of [30, 60, 144]) {
    const eyes = new Anime25DEyeJelly()
    let most = 0
    let turns = 0
    let last = 0
    for (let i = 0; i <= fps * 5; i++) {
      const t = i / fps
      eyes.step(1 / fps, { ...STILL, lidL: t < 0.1 ? 1 - t / 0.1 : t < 0.3 ? 0 : t < 0.4 ? (t - 0.3) / 0.1 : 1 }, false)
      assert.equal(lies(eyes.R.pupil), 0)
      assert.equal(eyes.R.water.stir, 0)
      if (t <= 0.4) continue
      const swell = eyes.L.pupil.scaleY - 1
      most = Math.max(most, Math.abs(swell))
      if (swell * last < 0 && Math.abs(swell) > 0.004) turns++
      if (Math.abs(swell) > 0.004) last = swell
    }
    assert.ok(most > 0.02 && most < 0.35, `${fps} fps: ${most}`)
    assert.ok(turns >= 1 && turns <= 5, `${fps} fps: ${turns}`)
    assert.equal(lies(eyes.L.pupil) + lies(eyes.L.glow) + Math.abs(eyes.L.lid) + Math.abs(eyes.L.tips), 0)
  }
})

test('what lies in the iris stays behind a darting look and a turning head, then passes it a little', () => {
  for (const key of ['gazeX', 'headYaw'] as const) {
    const eyes = new Anime25DEyeJelly()
    let behind = 0
    let past = -1
    for (let i = 0; i < 90; i++) {
      eyes.step(1 / 60, { ...STILL, [key]: Math.min(1, i / 6) }, false)
      behind = Math.min(behind, eyes.L.glow.x)
      past = Math.max(past, i > 20 ? eyes.L.glow.x : -1)
    }
    const rests = eyes.L.glow.x
    assert.ok(behind < rests - 0.08 && past > rests && past - rests < (rests - behind) * 0.7, `${key}: ${behind} ${past} ${rests}`)
  }
})

test('an eye another drawing takes over is held still, and a value that is no number moves nothing', () => {
  const eyes = new Anime25DEyeJelly()
  for (let i = 0; i < 30; i++) eyes.step(1 / 60, { ...STILL, lidL: i % 7 / 7, lidR: i % 5 / 5, gazeX: i % 3 }, true)
  assert.equal(lies(eyes.L.pupil) + lies(eyes.R.glow) + eyes.L.water.runs + eyes.L.water.phase, 0)
  assert.equal(waterShown(eyes.L.water, 'gleam', 0), 0)
  assert.equal(waterShown(eyes.L.water, 'spark', 1), 1)
  for (let i = 0; i < 30; i++) eyes.step(1 / 60, { ...STILL, gazeX: Number.NaN, headYaw: Number.POSITIVE_INFINITY }, false)
  assert.ok([eyes.L.pupil, eyes.L.glow].every(part => Number.isFinite(lies(part))))
})

test('after one eye has winked, what both mirror alike still goes alike', () => {
  const eyes = new Anime25DEyeJelly()
  for (let i = 0; i < 60 * 40; i++) {
    eyes.step(1 / 60, { ...STILL, lidL: i < 600 && i % 200 < 20 ? 0 : 1 }, false)
    for (const part of ['pupil', 'core', 'glow', 'gleam', 'highlight'] as const) assert.deepEqual(eyes.L.wander[part], eyes.R.wander[part])
  }
  assert.notDeepEqual(eyes.L.wander.sparks[0], eyes.R.wander.sparks[0])
})

const EYE = { x0: 0, x1: 100, y0: 0, y1: 80, icx: 50, icy: 40, closeY: 60 }
function layer(name: string, x: number, y: number, size: number, irisRadiusX = 36, irisRadiusY = 36) {
  return Object.assign(
  bindAnime25DEyeFeature({ fade: 'eyeOpen', role: 'irides', side: 'L', name, x, y, w: size, h: size }, EYE, 1, { ...IDENTITY_DRIVER, lidL: 1 })!,
  { irisRadiusX, irisRadiusY },
)
}

test('an eye taken over by another drawing while it swims, and given back, does not jump', () => {
  const iris = new Anime25DIrisRebound()
  iris.setLayered(true)
  const parts = [layer('irides-highlight-L', 25, 10, 18), layer('irides-pupil-L', 35, 25, 30), layer('irides-spark-1-L', 60, 50, 6), layer('irides-gleam-1-L', 14, 30, 60)]
  const places = () => parts.map(input => {
    const point = { x: input.centerX, y: input.centerY }
    deformAnime25DEyeFeaturePoint(point, input, iris)
    return point
  })
  let last = places()
  let gleam = 0
  for (let i = 0; i < 60 * 60; i++) {
    const taken = i % 400 >= 300
    iris.step(1 / 60, 1, 0, 0, 0, taken, STILL)
    const now = places()
    const most = Math.max(...now.map((at, k) => Math.hypot(at.x - last[k]!.x, at.y - last[k]!.y)))
    assert.ok(most < 1.2, `${i}: ${most} px at once`)
    const shown = waterShown(iris.jelly!.L.water, 'gleam', 0)
    assert.ok(Math.abs(shown - gleam) < 0.06, `${i}: the net of light goes from ${gleam} to ${shown}`)
    if (i % 400 === 399) assert.ok(now.every((at, k) => at.x === parts[k]!.centerX && at.y === parts[k]!.centerY))
    last = now
    gleam = shown
  }
})

test('no point of what lies in the iris goes out over its rim, or past one further out, however it is shaken', () => {
  for (const [radiusX, radiusY] of [[36, 36], [27, 36]] as const) {
    for (const name of ['irides-glow-L', 'irides-gleam-1-L', 'irides-gleam-2-L', 'irides-L']) {
      const input = layer(name, 50 - radiusX, 40 - radiusY, 2 * radiusX, radiusX, radiusY)
      const iris = new Anime25DIrisRebound()
      iris.setLayered(true)
      let gave = 0
      for (let i = 0; i < 60 * 15; i++) {
        const turn = Math.floor(i / 25) % 3 - 1
        iris.step(1 / 60, 1, 0, turn, -turn, false, { ...STILL, gazeX: turn, gazeY: -turn, headYaw: turn })
        if (i < 12) continue
        const { x, y, scaleX, scaleY } = iris.jelly!.L.iris
        for (let a = 0; a < 16; a++) {
          const [c, s] = [Math.cos(a * Math.PI / 8), Math.sin(a * Math.PI / 8)]
          let inner = -1
          for (const r of [0.7, 0.8, 0.9, 0.96, 1]) {
            const point = { x: 50 + radiusX * r * c, y: 40 + radiusY * r * s }
            deformAnime25DEyeFeaturePoint(point, input, iris)
            const u = ((point.x - 50) / scaleX - x * 36) / radiusX
            const v = ((point.y - 40) / scaleY - y * 36) / radiusY
            assert.ok(Math.hypot(u, v) < 1 + 1e-9, `${name} ${radiusX}: ${r} goes to ${Math.hypot(u, v)}`)
            const along = u * c + v * s
            assert.ok(along > inner, `${name} ${radiusX}: folded at ${r}`)
            inner = along
            gave = Math.max(gave, Math.abs(Math.hypot(u, v) - r))
          }
        }
      }
      assert.ok(gave > 0.02, `${name}: ${gave}`)
    }
  }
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
  for (let i = 0; i < 12; i++) iris.step(1 / 60, 1, 0, 0, 0, false, STILL)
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
  assert.ok(inner > 1.5, String(inner))
  iris.setLayered(false)
  assert.equal(iris.jelly, null)
})

test('a glint by the rim never goes out over it, left to itself or stirred by a glance and a shake', () => {
  const eye = { x0: 0, x1: 100, y0: 0, y1: 80, icx: 50, icy: 40, closeY: 60 }
  const source = { fade: 'eyeOpen', role: 'irides', side: 'L', name: 'irides-spark-1-L', x: 16, y: 46, w: 8, h: 8 } as const
  const input = bindAnime25DEyeFeature(source, eye, 1, { ...IDENTITY_DRIVER, lidL: 1 })!
  Object.assign(input, { irisRadiusX: 36, irisRadiusY: 36 })
  const iris = new Anime25DIrisRebound()
  iris.setLayered(true)
  for (let i = 0; i < 12; i++) iris.step(1 / 60, 1, 0, 0, 0, false, STILL)
  const rest = Math.hypot(20 - 50, 50 - 40)
  let least = rest
  for (let i = 0; i < 60 * 40; i++) {
    // Left alone for the first half, looking and shaking about in the second.
    const turn = i < 60 * 20 ? 0 : Math.floor(i / 25) % 3 - 1
    iris.step(1 / 60, 1, 0, turn, -turn, false, { ...STILL, gazeX: turn, gazeY: -turn, headYaw: turn })
    const middle = { x: 20, y: 50 }
    deformAnime25DEyeFeaturePoint(middle, input, iris)
    // As it lies in the iris, which has gone its own way.
    const { x, y, scaleX, scaleY } = iris.jelly!.L.iris
    const out = Math.hypot((middle.x - 50) / scaleX - x * 36, (middle.y - 40) / scaleY - y * 36)
    assert.ok(out < rest + 0.8, `${i}: ${out - rest}`)
    least = Math.min(least, out)
  }
  assert.ok(least < rest - 0.6, String(rest - least))
})
