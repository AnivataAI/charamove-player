import type { Anime25DPlayback } from '../package/types'
import type { VnextHeadManifest } from './head'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { BROAD, madeFigure, madeHand, SKIRTED, SLIGHT } from './figure.test-support'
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

for (const [name, build] of [['slight', SLIGHT], ['broad', BROAD], ['skirted', SKIRTED]] as const) {
  test(`the head stays on the neck of the ${name} figure`, () => {
    const { manifest } = figure(build)
    const { drawing, landmarks } = manifest
    const trunk = new TrunkMotion(manifest)
    const pivot = [drawing.center[0] - drawing.offsetX + 6, landmarks.chin + 30] as const
    const region = { x: pivot[0] - 200, y: pivot[1] - 300, w: 420, h: 380 }
    trunk.setPose(standingPose())
    const rest = headPlace(trunk, drawing, { pivot }, region)
    for (const key of ['x', 'y', 'w', 'h'] as const) assert.ok(Math.abs(rest[key] - region[key] - (key === 'x' ? drawing.offsetX : 0)) < 1e-6, key)

    for (const patch of [{ side: 8 }, { yaw: 25 }, { forward: 12 }, { breath: 1 }, { yaw: -20, side: -6, forward: -8, breath: 0.5 }, { turn: 35, side: 4 }, { yaw: 10, turn: -20, hip: { x: 40, y: -90, yaw: 15, roll: 8, tilt: -6 } }]) {
      const pose = patchPose(standingPose(), patch)
      trunk.setPose(pose)
      const place = headPlace(trunk, drawing, { pivot }, region)
      // The same point of the neck, carried and seen as a surface's are.
      const near = drawing.distance / (drawing.distance - 10)
      const [cx, cy] = drawing.center
      const point = Float64Array.of((pivot[0] + drawing.offsetX - cx) / near + cx, -((pivot[1] - cy) / near + cy), 10)
      trunk.carry(point, 0)
      trunk.turnWhole(point, 0)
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

test('the head turns with the hips where there are any, and with the whole figure', () => {
  for (const [build, yaw] of [[SLIGHT, 20], [SKIRTED, 50]] as const) {
    const { manifest } = figure(build)
    const trunk = new TrunkMotion(manifest)
    const pose = patchPose(standingPose(), { turn: 20, hip: { yaw: 30, roll: 8 } })
    trunk.setPose(pose)
    const turn = headTurnOn(trunk, pose, manifest.landmarks.chin + 30)
    assert.ok(Math.abs(turn.yaw - yaw * DEG) < 1e-9, `${turn.yaw / DEG}`)
    assert.equal(turn.roll, 0)
  }
})

test('a head lies before all it covers, and what hangs behind it behind all of the figure', () => {
  const { manifest, surfaces } = figure()
  const { drawing: { offsetX, center }, landmarks: { chin } } = manifest
  const region = { x: center[0] - offsetX - 250, y: chin - 320, w: 500, h: 560 }
  const relief = new HeadRelief(manifest, surfaces, region)
  const trunk = new TrunkMotion(manifest)
  const pivot = [center[0] - offsetX, chin + 30] as const
  const carry = (of: HeadRelief) => of.carry(trunk, headPlace(trunk, manifest.drawing, { pivot }, region), surfaces.map(surface => ({ surface, points: surface.positions })))
  trunk.setPose(standingPose())
  carry(relief)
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
  carry(bare)
  assert.ok(bare.depths.every(Number.isFinite))
})

test('what is held before the face stays before it when the body turns, and what is behind the head behind', () => {
  const { manifest, surfaces } = figure()
  const { drawing: { center, offsetX }, landmarks: { chin }, drawing } = manifest
  const region = { x: center[0] - offsetX - 160, y: chin - 280, w: 320, h: 300 }
  const pivot = [center[0] - offsetX, chin + 30] as const
  const relief = new HeadRelief(manifest, surfaces, region)
  const trunk = new TrunkMotion(manifest)
  const cellOf = (place: typeof region, x: number, y: number) => {
    const column = Math.floor((x - place.x) / place.w * RELIEF_COLUMNS)
    const row = Math.floor((y - place.y) / place.h * RELIEF_ROWS)
    return column >= 0 && column < RELIEF_COLUMNS && row >= 0 && row < RELIEF_ROWS ? (row * RELIEF_COLUMNS + column) * 2 : -1
  }
  trunk.setPose(standingPose())
  relief.carry(trunk, headPlace(trunk, drawing, { pivot }, region), [])
  const rest = relief.depths.slice()
  let met = 0
  for (const patch of [{ yaw: -25 }, { yaw: 25 }, { head: { yaw: 30, nod: 12 } }, { yaw: 20, forward: 10, head: { yaw: 20 } }, { turn: 30 }]) {
    trunk.setPose(patchPose(standingPose(), patch))
    const place = headPlace(trunk, drawing, { pivot }, region)
    relief.carry(trunk, place, [])
    for (let o = 0; o < rest.length; o += 2) {
      for (const [side, off] of [[0, 25], [1, -25]] as const) {
        const cell = o / 2
        const point = Float64Array.of(region.x + (cell % RELIEF_COLUMNS + 0.5) / RELIEF_COLUMNS * region.w + offsetX, -(region.y + (Math.floor(cell / RELIEF_COLUMNS) + 0.5) / RELIEF_ROWS * region.h), rest[o + side]! + off)
        trunk.carry(point, 0)
        trunk.turnWhole(point, 0)
        const near = drawing.distance / (drawing.distance - point[2]!)
        const at = cellOf(place, (point[0]! - center[0]) * near + center[0], (-point[1]! - center[1]) * near + center[1])
        if (at < 0) continue
        met++
        assert.ok(side === 0 ? point[2]! > relief.depths[at]! : point[2]! < relief.depths[at + 1]!, JSON.stringify(patch))
      }
    }
  }
  assert.ok(met > 5000)
})

test('no pose brings the neck through the face, nor the clothes on the chest through the hair before them', () => {
  const { manifest, surfaces } = figure()
  const { manifest: handManifest, geometry } = madeHand()
  const motion = new FigureMotion(manifest, surfaces, readHandMesh(handManifest, geometry.buffer))
  motion.raiseNeck(true)
  const { drawing, landmarks: { chin } } = manifest
  const region = { x: drawing.center[0] - drawing.offsetX - 250, y: chin - 320, w: 500, h: 560 }
  const pivot = [drawing.center[0] - drawing.offsetX, chin + 30] as const
  const relief = new HeadRelief(manifest, surfaces, region)
  for (const yaw of [-30, 0, 30]) {
    for (const forward of [-10, 12]) {
      for (const head of [{ yaw: 30, nod: 12, roll: -24 }, { yaw: -30, nod: -12, roll: 24 }, {}]) {
        const pose = patchPose(standingPose(), { yaw, forward, head, turn: yaw })
        motion.update(pose, 0)
        const place = headPlace(motion.trunk, drawing, { pivot }, region)
        relief.carry(motion.trunk, place, motion.surfaces)
        let met = 0
        for (const { surface: { part, positions }, points } of motion.surfaces) {
          if (part.role !== 'body' && part.role !== 'trunk') continue
          for (let o = 0; o < points.length; o += 3) {
            if (part.role === 'trunk' && -positions[o + 1]! < chin) continue
            const seen = Float64Array.from(points.subarray(o, o + 3))
            motion.trunk.turnWhole(seen, 0)
            const near = drawing.distance / (drawing.distance - seen[2]!)
            const across = ((seen[0]! - drawing.center[0]) * near + drawing.center[0] - place.x) / place.w * RELIEF_COLUMNS - 0.5
            const down = ((-seen[1]! - drawing.center[1]) * near + drawing.center[1] - place.y) / place.h * RELIEF_ROWS - 0.5
            if (across < 0 || down < 0 || across >= RELIEF_COLUMNS - 1 || down >= RELIEF_ROWS - 1) continue
            // Every corner the depth here is read between.
            for (const [c, r] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
              const at = ((Math.floor(down) + r) * RELIEF_COLUMNS + Math.floor(across) + c) * 2
              assert.ok(relief.depths[at]! > seen[2]! + part.bias, `${part.name} at yaw ${yaw}, forward ${forward}`)
              assert.ok(relief.depths[at + 1]! < seen[2]! + part.bias)
            }
            met++
          }
        }
        assert.ok(met > 50)
      }
    }
  }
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
