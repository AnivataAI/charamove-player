import type { Anime25DPlayback } from '../package/types'
import type { VnextHeadManifest } from './head'
import type { StagedLayer } from './holding'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { headTurnRadians } from '../head/headTurn'
import { bindTurnKeyform } from '../head/turnKeyforms'
import { BROAD, madeFigure, madeHand, SKIRTED, SLIGHT } from './figure.test-support'
import { isOfHead } from './format'
import { headLayers, headRegion, layersBehind, playedAs, readVnextHeadManifest, stagedLayers, tipOnAtlas, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from './head'
import { boxAbout, boxOf, keptOf, pixelsOf } from './headbox'
import { Holding } from './holding'
import { readHandMesh, readSurfaces } from './load'
import { mix } from './math'
import { FigureMotion } from './motion'
import { bendNeck, headPlace, headTurnOn } from './neck'
import { patchPose, standingPose } from './pose'
import { HeadRelief, RELIEF_COLUMNS, RELIEF_ROWS } from './relief'
import { raisedNeck } from './throat'
import { TrunkMotion } from './trunk'

/** Two squares of the other player's stage, 100 wide, side by side: the second has gone 5 to the right and is turned a quarter round. */
function staged(): StagedLayer[] {
  const square = (x: number) => [x, 0, x + 100, 0, x, 100, x + 100, 100]
  const indices = [0, 1, 2, 1, 3, 2]
  return [
    { source: { name: 'a' }, rest: square(0), deformed: [0, 0, 100, 20, 0, 100, 100, 120], indices, layerTransform: [1, 0, 0, 0, 1, 0, 0, 0, 1] },
    { packageName: 'b', source: { name: 'renamed' }, rest: square(100), deformed: square(105), indices, layerTransform: [0, 1, 0, -1, 0, 0, 0, 0, 1] },
  ]
}

const DEG = Math.PI / 180
const MANIFEST: VnextHeadManifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place: { scale: 1, x: 0, y: 0 }, back: ['back-hair'] }

const NO_KEYS = { layers: [], anchors: playback().anchors }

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
    ['ink', { ink: [1, 2] }],
    ['ink', { ink: [1, 2, 256] }],
    ['ink', { ink: 'black' }],
    ['jawAsDrawn', { jawAsDrawn: 1 }],
    ['plainTurn', { plainTurn: 1 }],
  ]
  const pin = { key: 'pin', layer: 'front-hair', at: [[1, 2]] }
  const worn = { key: 'glasses', layer: 'eyewear', at: [[1, 2], [3, 4]], by: ['one', 'other'], arms: [false, true] }
  const held = { ...MANIFEST, ink: [120, 59, 60], jawAsDrawn: true, plainTurn: true, hidden: ['headwear'], ornaments: [pin, { ...pin, key: 'other', behind: false, over: ['front-hair'] }, worn] }
  assert.deepEqual(readVnextHeadManifest(structuredClone(held)), held)
  wrong.push(['hidden', { hidden: [1] }], ['ornaments', { ornaments: {} }], ['ornaments[1]', { ornaments: [pin, pin] }])
  for (const patch of [{ key: 1 }, { layer: undefined }, { at: [] }, { at: [[1]] }, { at: [[1, Number.NaN]] }, { behind: 1 }, { over: true }, { over: [1] }]) wrong.push(['ornaments[0]', { ornaments: [{ ...pin, ...patch }] }])
  // Two points go by two layers.
  for (const patch of [{ by: 'one' }, { by: ['one'] }, { by: ['one', 2] }, { by: undefined }, { arms: [true] }, { arms: [1, 0] }, { at: [[1, 2]] }]) wrong.push(['ornaments[0]', { ornaments: [{ ...worn, ...patch }] }])
  assert.doesNotThrow(() => readVnextHeadManifest({ ...MANIFEST, ornaments: [{ ...worn, armsUnder: [['a lock'], null] }] }))
  for (const armsUnder of ['a lock', [['a lock']], [['a lock'], 1], [[1], null]]) wrong.push(['ornaments[0]', { ornaments: [{ ...worn, armsUnder }] }])
  wrong.push(['ornaments[0]', { ornaments: [{ ...pin, armsUnder: [null, null] }] }])
  const tip = { layer: 'ears', u: 0, v: 3, w: 2, h: 1, rgba: 'AAAAAAAAAAA=' }
  assert.doesNotThrow(() => readVnextHeadManifest({ ...MANIFEST, ornaments: [{ ...worn, armTips: [null, [tip, { ...tip, u: 2 }]] }] }))
  for (const armTips of ['a tip', [null], [null, tip], ...[{ layer: 1 }, { u: -1 }, { v: 0.5 }, { w: 0 }, { w: 1 }, { h: 2 }, { rgba: 'AAAAAAAAAA==' }, { rgba: 'AAAAAAAAAA!=' }, { rgba: 'AAAAAAAAAA_=' }, { rgba: undefined }, { w: 513 }].map(patch => [null, [{ ...tip, ...patch }]])]) wrong.push(['ornaments[0]', { ornaments: [{ ...worn, armTips }] }])
  wrong.push(['ornaments[0]', { ornaments: [{ ...pin, armTips: [null, null] }] }])
  const rest = { layer: 'ears', at: [1, 2] }
  for (const rests of [[rest, null], [null, null], [rest, rest]]) assert.doesNotThrow(() => readVnextHeadManifest({ ...MANIFEST, ornaments: [{ ...worn, rests }] }))
  for (const rests of ['ears', [rest], [null, 1], [{ ...rest, layer: 1 }, null], [{ ...rest, at: [1] }, null], [{ layer: 'ears' }, null]]) wrong.push(['ornaments[0]', { ornaments: [{ ...worn, rests }] }])
  wrong.push(['ornaments[0]', { ornaments: [{ ...pin, rests: [null, null] }] }])
  // No two on the same texels, of one arm, of both or of two ornaments.
  for (const armTips of [[null, [tip, { ...tip, u: 1 }]], [[tip], [tip]]]) wrong.push(['ornaments[0].armTips', { ornaments: [{ ...worn, armTips }] }])
  wrong.push(['ornaments[1].armTips', { ornaments: [{ ...worn, armTips: [[tip], null] }, { ...worn, key: 'more', armTips: [null, [tip]] }] }])
  // It lies within its layer's part of the atlas, wherever that is.
  const part = { atlas: { x: 0.25, y: 0.5000001, w: 0.25, h: 0.25 } }
  assert.deepEqual(tipOnAtlas({ ...tip, u: 6 }, part, 32, 16), { x: 14, y: 11, width: 2, height: 1, pixels: new Uint8ClampedArray(8) })
  for (const patch of [{ u: 7 }, { v: 4 }, { u: 1e9 }]) assert.throws(() => tipOnAtlas({ ...tip, ...patch }, part, 32, 16), /tip of an arm/)
  // Each set of hair over an ornament is one more picture to draw in every frame.
  wrong.push(['ornaments', { ornaments: Array.from({ length: 5 }, (_, i) => ({ ...pin, key: `${i}`, over: [`hair ${i}`] })) }])
  wrong.push(['ornaments', { ornaments: [...Array.from({ length: 3 }, (_, i) => ({ ...pin, key: `${i}`, over: [`hair ${i}`] })), { ...worn, armsUnder: [['a lock'], ['another']] }] }])
  assert.doesNotThrow(() => readVnextHeadManifest({ ...MANIFEST, ornaments: Array.from({ length: 9 }, (_, i) => ({ ...pin, key: `${i}`, over: ['a', 'b'] })) }))
  for (const [field, patch] of wrong) assert.throws(() => readVnextHeadManifest({ ...MANIFEST, ...patch }), { field }, JSON.stringify(patch))
  for (const value of [null, 'x', 3]) assert.throws(() => readVnextHeadManifest(value), { field: 'manifest' })
})

test('what is kept of a head\'s canvas has all that is seen, and is never made anew for what only moves', () => {
  const across = [100, 2100] as const
  // Some of these are a hair from where the next step begins.
  for (const wide of [500, 442, 443.5, 443.9, 570, 571.93, 698.0001]) {
    let moved = 0
    let before = keptOf(across, 700, 700 + wide)
    for (let i = 0; i < 400; i++) {
      const from = 700 + 300 * Math.sin(i / 60) + 6 * Math.sin(i * 1.3)
      const kept = keptOf(across, from, from + wide)
      assert.ok(kept[0] >= 100 && kept[0] + kept[1] <= 2100 && kept[0] <= from && kept[0] + kept[1] >= from + wide)
      assert.equal(kept[1], before[1], `${wide}`)
      assert.ok(kept[1] < wide + 200)
      moved += Number(kept[0] !== before[0])
      before = kept
    }
    assert.ok(moved < 60, `moved ${moved} times`)
  }
  // All of a small one; and of one that is out of sight something, on the side it is.
  assert.deepEqual(keptOf([20, 90], -500, 800), [20, 70])
  assert.deepEqual(keptOf([0, 2000], 5000, 6000), [1872, 128])
  assert.deepEqual(keptOf([0, 2000], -6000, -5000), [0, 128])
})

test('a picture is as large as its layers are as they stand', () => {
  // A quarter turn to the right, and 100 along.
  const turned = boxOf({ deformed: [0, 0, 10, 0, 10, 4], layerTransform: [0, 1, 0, -1, 0, 0, 100, 0, 1] })
  assert.deepEqual(turned, [96, 0, 100, 10])
  // With a glint on it, as far about as that may be.
  const glinting = { deformed: [0, 0, 10, 4], layerTransform: [1, 0, 0, 0, 1, 0, 0, 0, 1] }
  assert.deepEqual(boxOf({ ...glinting, followers: [{}] }, 6), [-6, -6, 16, 10])
  assert.deepEqual(boxOf(glinting, 6), [0, 0, 10, 4])
  const all = boxAbout([turned, boxOf({ deformed: [-3.5, 2, 7, 5.2], layerTransform: [1, 0, 0, 0, 1, 0, 0, 0, 1] })])
  assert.deepEqual(all, [-3.5, 0, 100, 10])
  assert.deepEqual(pixelsOf([20.4, 9, 40.2, 90], { width: 200, height: 92 }), [17, 6, 44, 92])
  const [left, top, right, bottom] = pixelsOf(boxAbout([]), { width: 200, height: 92 })
  assert.ok(left >= right && top >= bottom)
})

test('a raised jaw is evened as in the other player unless the package says it is a clean fit', () => {
  const back = Array.from({ length: 9 * 9 * 2 }, (_, i) => i % 2 === 1 && i >> 1 >= 5 * 9 && (i >> 1) % 9 !== 4 ? -20 : 0)
  const key = (offsets: number[]) => ({ grid: 9, box: [0, 0, 100, 100] as [number, number, number, number], back: offsets })
  const still = key(back.map(() => 0))
  const document = { ...playback(), turnKeyforms: { face: { plus: still, minus: still, up: key(back), down: still } } }
  const raised = (keys: Anime25DPlayback['turnKeyforms']) => bindTurnKeyform(keys, { group: 'head', role: 'face', side: null }, new Float32Array([50, 95, 40, 90, 20, 80]))!
  const other = raised(document.turnKeyforms)
  for (const manifest of [{}, { jawAsDrawn: false }]) assert.deepEqual(raised(playedAs(manifest, document).turnKeyforms), other)
  assert.notDeepEqual(raised(playedAs({ jawAsDrawn: true }, document).turnKeyforms).up, other.up)
  assert.equal(playedAs({ jawAsDrawn: true }, { ...document, turnKeyforms: undefined }).turnKeyforms, undefined)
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
            // What hangs behind the figure is laid on the hair there: seen where it was, before the hair, behind the figure.
            const laid = relief.flat(place, Float32Array.of(...seen, seen[0]!, seen[1]!, seen[2]! - 0.01))
            const size = drawing.distance / (drawing.distance - laid[2]!)
            const moved = Math.hypot((laid[0]! - drawing.center[0]) * size - (seen[0]! - drawing.center[0]) * near, (laid[1]! + drawing.center[1]) * size - (seen[1]! + drawing.center[1]) * near)
            const [c, r] = [Math.floor(across), Math.floor(down)]
            const back = (column: number, row: number) => relief.depths[(row * RELIEF_COLUMNS + column) * 2 + 1]!
            const hair = mix(mix(back(c, r), back(c + 1, r), across - c), mix(back(c, r + 1), back(c + 1, r + 1), across - c), down - r)
            assert.ok(moved < 0.01 && laid[2]! > hair + 1 && laid[2]! < seen[2]! + part.bias, `${part.name} at yaw ${yaw}, forward ${forward}: ${laid[2]} before ${hair}, ${seen[2]}`)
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

test('above the chin the neck goes on as wide as it is there, however the drawing goes on, and wider toward the jaw', () => {
  // Rows of three, 10 apart, 60 wide at the chin (100) and as wide as the cheeks above.
  const rows = [[120, 60], [100, 60], [90, 60], [80, 200], [70, 200], [60, 200]] as const
  const at = rows.flatMap(([y, w]) => [-0.5, 0, 0.5].map(side => [30 + side * w, y] as const))
  const positions = Float32Array.from(at.flatMap(([x, y]) => [x, -y, 5]))
  const raised = raisedNeck({ positions, drawn: Float32Array.from(at.flatMap(([x, y]) => [x, y, 0])) }, 100)
  const seen = rows.map((_, r) => ({ y: -raised[r * 9 + 1]!, w: raised[r * 9 + 6]! - raised[r * 9]!, middle: raised[r * 9 + 3]! }))
  assert.deepEqual(raised.slice(0, 18), positions.slice(0, 18))
  seen.forEach(({ middle }) => assert.ok(Math.abs(middle - 30) < 1e-3))
  for (let r = 2; r < 5; r++) assert.ok(seen[r]!.y < seen[r - 1]!.y && seen[r]!.w >= seen[r - 1]!.w && seen[r]!.w < 60 * 1.3, JSON.stringify(seen[r]))
  // Past the jaw it draws in again.
  assert.ok(seen[5]!.w < seen[4]!.w)
  assert.deepEqual(raisedNeck({ positions: positions.slice(0, 9), drawn: positions.slice(0, 9) }, 100), positions.slice(0, 9))
})

test('the neck bends no further than the painted head has turned', () => {
  const { manifest } = figure()
  const pivot = [manifest.drawing.center[0] - manifest.drawing.offsetX, manifest.landmarks.chin + 30] as const
  const bent = (head: object, yaw: number, holds?: (asked: ReturnType<typeof headTurnOn>) => ReturnType<typeof headTurnOn>) => {
    const pose = patchPose(standingPose(), { head, yaw })
    const trunk = new TrunkMotion(manifest)
    trunk.setPose(pose)
    if (holds) bendNeck(trunk, pose, { pivot, holding: () => ({ turn: holds(headTurnOn(trunk, pose, pivot[1])), ornaments: [] }) })
    const point = Float64Array.of(manifest.drawing.center[0] + 20, -manifest.landmarks.chin + 60, 30)
    trunk.turnHead(point, 0, 1)
    return [...point]
  }
  const near = (a: number[], b: number[]) => a.forEach((v, i) => assert.ok(Math.abs(v - b[i]!) < 1e-6, `${a} ${b}`))
  const asked = { yaw: 20, nod: -25, roll: 10 }
  // As far as it was asked to: as ever.
  near(bent(asked, 0, turn => turn), bent(asked, 0))
  near(bent(asked, 0, turn => ({ ...turn, nod: -11 * DEG })), bent({ ...asked, nod: -11 }, 0))
  // What the head keeps back of the body's turn the neck takes off its own, and not the other way round past straight.
  near(bent({ yaw: 20 }, 30, turn => ({ ...turn, yaw: turn.yaw - 12 * DEG })), bent({ yaw: 8 }, 30))
  near(bent({ yaw: 20 }, 30, turn => ({ ...turn, yaw: turn.yaw - 50 * DEG })), bent({}, 30))
  near(bent({ yaw: -20 }, 30, turn => ({ ...turn, yaw: turn.yaw - 12 * DEG })), bent({ yaw: -20 }, 30))
})

test('an ornament goes with the place in the layer it was painted on, or the nearest there is', () => {
  const ornaments = [
    { key: 'inside', layer: 'a', at: [[50, 50], [100, 100], [130, 100]] as [number, number][] },
    { key: 'turned', layer: 'b', at: [[150, 50]] as [number, number][] },
  ]
  const [inside, turned] = new Holding(staged(), { ...MANIFEST, ornaments }, NO_KEYS).read(2, 0, 0, 0)
  const near = (a: readonly (readonly number[])[], b: number[][]) => a.forEach((point, i) => point.forEach((v, c) => assert.ok(Math.abs(v - b[i]![c]!) < 1e-9, JSON.stringify(a))))
  assert.equal(inside!.key, 'inside')
  near(inside!.moved, [[0, 20], [0, 40], [0, 40]])
  // (155, 50) turned a quarter round is (-50, 155).
  near(turned!.moved, [[-400, 210]])
  assert.deepEqual([inside!.past, turned!.past], [false, false])
  // Of a breath the head is held in none.
  near(new Holding(staged(), { ...MANIFEST, ornaments }, NO_KEYS).read(1, 3, 0, 0)[0]!.moved, [[0, 13], [0, 23], [0, 23]])
  assert.deepEqual(new Holding(staged(), MANIFEST, NO_KEYS).read(1, 0, 0, 0), [])
})

test('what is held by an ear goes past the face as that is turned away', () => {
  const layers = [{ name: 'one ear', role: 'ears' }, { name: 'other ear', role: 'ears' }, { name: 'rings', role: 'earwear' }, { name: 'hair', role: 'front-hair' }]
  const [square] = staged()
  const stage = layers.map(({ name }) => ({ ...square!, source: { name } }))
  const package_ = { layers, turnKeyforms: {}, anchors: { face: { cx: 100, x0: 20, x1: 180 } } } as unknown as Anime25DPlayback
  const ring = (key: string, layer: string, x: number, more: object = {}) => ({ key, layer, at: [[x, 62]] as [number, number][], ...more })
  const ornaments = [ring('left', 'one ear', 10), ring('right', 'other ear', 190), ring('own', 'rings', 190), ring('middle', 'rings', 100), ring('back', 'other ear', 190, { behind: true }), ring('lock', 'hair', 190)]
  const holding = new Holding(stage, { ...MANIFEST, ornaments }, package_)
  const past = (yaw: number) => holding.read(1, 0, yaw, 0).filter(held => held.past).map(({ key }) => key)
  assert.deepEqual([past(0), past(1), past(-1), past(0)], [[], ['right', 'own'], ['left'], []])
  // Held about where it goes past, it does not go back and forth.
  const share = DEG / headTurnRadians(true)
  assert.deepEqual([past(share), past(3 * share), past(share), past(0)], [[], ['right', 'own'], ['right', 'own'], []])
  // Told to forget it stands as if it had come from rest.
  past(3 * share)
  holding.forget()
  assert.deepEqual(past(share), [])
})

test('glasses go by the eyes behind them, and not by a blink', () => {
  const square = [0, 0, 200, 0, 0, 200, 200, 200]
  const by = (move: (x: number, y: number) => number[]) => square.map((_, i) => move(square[i - i % 2]!, square[i - i % 2 + 1]!)[i % 2]!)
  // A key tells how far back each place was.
  const key = (x: number, y = 0) => ({ box: [0, 0, 200, 200], grid: 2, back: [0, 1, 2, 3].flatMap(() => [-x, -y]) })
  /** The left eye goes 40 and the right one 10 at the full turn to the right, and the face 15; the other way they keep apart as they were. */
  const turnKeyforms = { 'face': { plus: key(15, 3), minus: key(-15) }, 'eye:L': { plus: key(40), minus: key(-20) }, 'eye:R': { plus: key(10), minus: key(-20) } }
  const layers = [{ name: 'skin', role: 'face' }, { name: 'left', role: 'eyewhite', side: 'L' }, { name: 'right', role: 'eyewhite', side: 'R' }, { name: 'glasses', role: 'eyewear' }].map(layer => ({ ...layer, group: 'head' }))
  const { anchors } = NO_KEYS
  const package_ = { layers, anchors, turnKeyforms } as unknown as Anime25DPlayback
  /** The stage at half the turn: all of the face a quarter round and 7 down besides, and the eyes shut somewhere. */
  const stage = (yaw: number): StagedLayer[] => layers.map(({ name }) => ({
    source: { name },
    rest: square,
    deformed: name === 'skin' ? by((x, y) => yaw === 0 ? [x, y] : [-(y + 3 * yaw), x + 15 * yaw + 7]) : by(() => [999, 999]),
    indices: [0, 1, 2, 1, 3, 2],
    layerTransform: [1, 0, 0, 0, 1, 0, 0, 0, 1],
  }))
  const manifest = { ...MANIFEST, ornaments: [{ key: 'worn', layer: 'glasses', at: [[50, 80], [150, 80]] as [number, number][], by: ['left', 'right'] }] }
  const read = (yaw: number, of = package_) => new Holding(stage(yaw), manifest, of).read(2, 0, yaw, 0)[0]!
  const near = (a: readonly (readonly number[])[], b: number[][]) => a.forEach((point, i) => point.forEach((v, c) => assert.ok(Math.abs(v - b[i]![c]!) < 1e-4, JSON.stringify(a))))
  near(read(0).moved, [[0, 0], [0, 0]])
  // Turned they are at (70, 80) and (155, 80), and then each at (-80, x + 7).
  near(read(0.5).moved, [[-260, -6], [-460, 164]])
  assert.equal(read(0.5).fit, true)
  // An eye whose middle alone the keys lift has as a whole not risen so far.
  const bent = { box: [0, 0, 200, 200], grid: 3, back: Array.from({ length: 18 }, (_, i) => i === 9 ? 40 : 0) }
  const lifted = { layers, anchors, turnKeyforms: { ...turnKeyforms, 'eye:L': { plus: bent, minus: bent }, 'face': { plus: key(0), minus: key(0) } } } as unknown as Anime25DPlayback
  const rows = stage(0).map(layer => ({ ...layer, rest: [...square, 100, 100], deformed: [...square, 100, 100], indices: [0, 1, 4, 1, 3, 4, 3, 2, 4, 2, 0, 4] }))
  const [, rise] = new Holding(rows, manifest, lifted).read(1, 0, 1, 0)[0]!.moved[0]!
  assert.ok(rise < -1 && rise > -10, `${rise}`)
  // Up goes by the key for up, down by the one for down.
  const nodding = { layers, anchors, turnKeyforms: Object.fromEntries(Object.entries(turnKeyforms).map(([name, keys]) => [name, { ...keys, up: key(0, name === 'face' ? 0 : -30), down: key(0, name === 'face' ? 0 : 20) }])) } as unknown as Anime25DPlayback
  const nod = (pitch: number) => new Holding(stage(0), manifest, nodding).read(1, 0, 0, pitch)[0]!.moved
  near(nod(1), [[0, -30], [0, -30]])
  near(nod(-0.5), [[0, 10], [0, 10]])
  // Where the package has no keys they go with their own layer.
  assert.ok(!('fit' in read(0, { layers, anchors } as unknown as Anime25DPlayback)))
  near(read(0.5, { layers, anchors } as unknown as Anime25DPlayback).moved, [[1898, 1838], [1698, 1838]])
})

test('as she turns once round her head goes over from one side to the other without a jump, and is back where it was', () => {
  const { manifest } = madeFigure()
  const trunk = new TrunkMotion(manifest)
  const at = (turn: number) => {
    const pose = { ...standingPose(), turn }
    trunk.setPose(pose)
    return headTurnOn(trunk, pose, manifest.landmarks.chin).yaw
  }
  for (let turn = 0; turn < 360; turn++) assert.ok(Math.abs(at(turn + 1) - at(turn)) < 0.03, `at ${turn}`)
  assert.ok(Math.abs(at(360) - at(0)) < 1e-9)
  assert.ok(Math.abs(at(190) - at(-170)) < 1e-9)
})

test('the sides of a head go on from one another to either hand, and none goes across the front', () => {
  const sides = (...turns: [number, number][]) => () => readVnextHeadManifest({ format: 'charamove-vnext-head', version: 1, playback: 'playback.json', atlas: 'atlas.png', place: { scale: 1, x: 0, y: 0 }, back: [], sides: turns.map(([from, to], i) => ({ from, to, head: `s${i}/head.json`, bend: `s${i}/bend.json` })) })
  assert.equal(sides([30, 73], [73, 90], [-73, -30], [-90, -73])().sides!.length, 4)
  for (const wrong of [[[0, 40]], [[-20, 40]], [[30, 50], [70, 90]], [[30, 60], [50, 90]], [[-50, -30], [-90, -70]], [[40, 30]]] as [number, number][][]) assert.throws(sides(...wrong), { name: 'VnextPackageError' })
})
