import type { Anime25DPlayback } from '../package/types'
import type { VnextHeadManifest } from './head'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BROAD, madeFigure, madeHand, SLIGHT } from './figure.test-support'
import { isOfHead } from './format'
import { headLayers, headRegion, layersBehind, readVnextHeadManifest, stagedLayers, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from './head'
import { readHandMesh, readSurfaces } from './load'
import { FigureMotion } from './motion'
import { headPlace, headTurnOn } from './neck'
import { patchPose, standingPose } from './pose'
import { HeadRelief, RELIEF_COLUMNS, RELIEF_ROWS } from './relief'
import { TrunkMotion } from './trunk'

const DEG = Math.PI / 180
const MANIFEST: VnextHeadManifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place: { scale: 1, x: 0, y: 0 }, back: ['back-hair'] }

function playback(): Anime25DPlayback {
  return JSON.parse(readFileSync(new URL('../fixtures/test-figure/manifest.json', import.meta.url), 'utf8')).anime25dPlayback
}
function figure(build = SLIGHT) {
  const { manifest, geometry } = madeFigure(build)
  return { manifest, surfaces: readSurfaces(manifest, geometry.buffer) }
}

test('a head package is read whole or refused by the place that is wrong', () => {
  assert.deepEqual(readVnextHeadManifest(structuredClone(MANIFEST)), MANIFEST)
  const wrong: [string, object][] = [
    ['format', { format: 'another' }],
    ['version', { version: 2 }],
    ['playback', { playback: '../playback.json' }],
    ['atlas', { atlas: 'https://example.com/a.png' }],
    ['place', { place: { scale: 0, x: 0, y: 0 } }],
    ['place', { place: { scale: 1, x: Number.NaN, y: 0 } }],
    ['place', { place: undefined }],
    ['back', { back: [1] }],
    ['back', { back: undefined }],
  ]
  for (const [field, patch] of wrong) assert.throws(() => readVnextHeadManifest({ ...MANIFEST, ...patch }), { field }, JSON.stringify(patch))
  for (const value of [null, 'x', 3]) assert.throws(() => readVnextHeadManifest(value), { field: 'manifest' })
})

test('only what lies under the whole body hangs behind the figure', () => {
  const p = playback()
  assert.deepEqual(layersBehind(p), ['back-hair'])
  assert.equal(headLayers(p).length, p.layers.length - 2)
  assert.deepEqual(layersBehind({ layers: headLayers(p) }), [])
  const region = headRegion(p, { scale: 2, x: 10, y: 20 })
  for (const l of headLayers(p)) assert.ok(l.x * 2 + 10 >= region.x && (l.x + l.w) * 2 + 10 <= region.x + region.w && l.y * 2 + 20 >= region.y && (l.y + l.h) * 2 + 20 <= region.y + region.h)
})

test('the other player is given the neck with the head, and no other layer of the body', () => {
  const p = playback()
  const [first] = p.layers
  const layers = [...p.layers, ...(['neck', 'collar-front', 'collar-back', 'topwear'] as const).map(role => ({ ...first!, name: `a ${role}`, role, group: 'body' as const }))]
  const given = stagedLayers({ layers }).filter(layer => layer.group !== 'head')
  assert.ok(given.some(layer => layer.name === 'a neck'))
  assert.ok(given.every(layer => layer.role === 'neck'))
  assert.equal(stagedLayers({ layers }).length - given.length, headLayers({ layers }).length)
})

for (const [name, build] of [['slight', SLIGHT], ['broad', BROAD]] as const) {
  test(`the head stays on the neck of the ${name} figure`, () => {
    const { manifest } = figure(build)
    const { drawing, landmarks } = manifest
    const trunk = new TrunkMotion(manifest)
    const pivot = [drawing.center[0] - drawing.offsetX + 6, landmarks.chin + 30] as const
    const region = { x: pivot[0] - 200, y: pivot[1] - 300, w: 420, h: 380 }
    trunk.setPose(standingPose())
    const rest = headPlace(trunk, drawing, { pivot }, region)
    for (const key of ['x', 'y', 'w', 'h'] as const) assert.ok(Math.abs(rest[key] - region[key] - (key === 'x' ? drawing.offsetX : 0)) < 1e-6, key)

    for (const patch of [{ side: 8 }, { yaw: 25 }, { forward: 12 }, { breath: 1 }, { yaw: -20, side: -6, forward: -8, breath: 0.5 }]) {
      const pose = patchPose(standingPose(), patch)
      trunk.setPose(pose)
      const place = headPlace(trunk, drawing, { pivot }, region)
      // The same point of the neck, carried and seen as a surface's are.
      const near = drawing.distance / (drawing.distance - 10)
      const [cx, cy] = drawing.center
      const point = Float64Array.of((pivot[0] + drawing.offsetX - cx) / near + cx, -((pivot[1] - cy) / near + cy), 10)
      trunk.carry(point, 0)
      const seen = drawing.distance / (drawing.distance - point[2]!)
      assert.ok(Math.abs(place.x + 200 * place.w / region.w - ((point[0]! - cx) * seen + cx)) < 1e-6)
      assert.ok(Math.abs(place.y + 300 * place.h / region.h - ((-point[1]! - cy) * seen + cy)) < 1e-6)
      assert.ok(Math.abs(place.w / region.w - seen / near) < 1e-9)
    }
  })
}

test('the head turns with the trunk and by itself', () => {
  const { manifest } = figure()
  const trunk = new TrunkMotion(manifest)
  const pose = patchPose(standingPose(), { yaw: 10, side: 3, forward: 4, head: { yaw: 5, roll: -2, nod: 6 } })
  trunk.setPose(pose)
  const turn = headTurnOn(trunk, pose, manifest.landmarks.chin + 30)
  assert.ok(Math.abs(turn.yaw - 15 * DEG) < 1e-9)
  assert.ok(Math.abs(turn.roll - 1 * DEG) < 1e-9)
  assert.ok(Math.abs(turn.nod - 10 * DEG) < 1e-9)
})

test('a head lies before all it covers, and what hangs behind it behind all of the figure', () => {
  const { manifest, surfaces } = figure()
  const { drawing: { offsetX, center }, landmarks: { chin } } = manifest
  const region = { x: center[0] - offsetX - 250, y: chin - 320, w: 500, h: 560 }
  const relief = new HeadRelief(manifest, surfaces, region)
  const trunk = new TrunkMotion(manifest)
  trunk.setPose(standingPose())
  relief.carry(trunk)
  assert.ok(relief.depths.every(Number.isFinite))
  let met = 0
  for (const { part, positions } of surfaces) {
    if (!['head', 'body', 'trunk', 'charm'].includes(part.role)) continue
    for (let o = 0; o < positions.length; o += 3) {
      const [x, y, z] = [positions[o]! - offsetX, -positions[o + 1]!, positions[o + 2]!]
      const column = Math.floor((x - region.x) / region.w * RELIEF_COLUMNS)
      const row = Math.floor((y - region.y) / region.h * RELIEF_ROWS)
      if (column < 0 || column >= RELIEF_COLUMNS || row < 0 || row >= RELIEF_ROWS || (y < chin && !isOfHead(part))) continue
      const cell = (row * RELIEF_COLUMNS + column) * 2
      assert.ok(relief.depths[cell]! > z + part.bias, `${part.name} at ${x}, ${y}`)
      assert.ok(relief.depths[cell + 1]! < z)
      met++
    }
  }
  assert.ok(met > 100)

  // A figure without a head of its own has a depth everywhere too.
  const bare = new HeadRelief(manifest, surfaces.filter(s => !isOfHead(s.part)), region)
  bare.carry(trunk)
  assert.ok(bare.depths.every(Number.isFinite))
})

test('the neck goes on up behind the jaw only under a painted head', () => {
  const { manifest, surfaces } = figure()
  const { manifest: handManifest, geometry } = madeHand()
  const motion = new FigureMotion(manifest, surfaces, readHandMesh(handManifest, geometry.buffer))
  const skin = motion.surfaces.find(s => s.surface.part.role === 'body')!
  const { chin } = manifest.landmarks
  const own = skin.surface.positions
  const at = () => {
    motion.update(standingPose(), 0)
    return skin.points.slice()
  }
  const before = at()
  motion.raiseNeck(true)
  const raised = at()
  let above = 0
  for (let o = 0; o < own.length; o += 3) {
    if (own[o + 1]! <= -chin) {
      assert.deepEqual(raised.slice(o, o + 3), before.slice(o, o + 3))
      continue
    }
    above++
    assert.ok(raised[o + 1]! > before[o + 1]! && raised[o + 2]! <= before[o + 2]!)
  }
  motion.raiseNeck(false)
  assert.deepEqual(at(), before)
  assert.ok(above > 0, 'the made-up neck reaches above the chin')
})
