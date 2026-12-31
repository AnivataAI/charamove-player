import assert from 'node:assert/strict'
import test from 'node:test'
import { madeFigure, madeHand, SLEEVED } from './figure.test-support'
import { readHandMesh, readSurfaces } from './load'
import { FigureMotion } from './motion'
import { easeVnextPose, patchPose, standingPose } from './pose'
import { KNITTED_SLEEVE } from './sleeve'

const STEPS = 4.8

function made() {
  const { manifest, geometry } = madeFigure(SLEEVED)
  const hand = madeHand()
  return new FigureMotion(manifest, readSurfaces(manifest, geometry.buffer), readHandMesh(hand.manifest, hand.geometry.buffer), false, { sleeve: KNITTED_SLEEVE })
}
const sleeve = (motion: FigureMotion) => motion.surfaces.find(s => s.surface.part.name === 'sleeve0')!.points.slice()
const furthest = (a: Float32Array, b: Float32Array) => a.reduce((most, v, o) => o % 3 ? most : Math.max(most, Math.hypot(v - b[o]!, a[o + 1]! - b[o + 1]!, a[o + 2]! - b[o + 2]!)), 0)

test('a sleeve that is first seen on a lifted arm hangs as on one that was lifted', () => {
  const lifted = patchPose(standingPose(), { left: { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3], twist: 0 } })
  const [cut, gone] = [made(), made()]
  cut.update(lifted, 0)
  const first = sleeve(cut)
  for (let i = 0; i < 240; i++) gone.update(easeVnextPose(standingPose(), lifted, Math.min(1, i / 30)), i && STEPS)
  const off = furthest(first, sleeve(gone))
  assert.ok(off < 25, `${off}`)
  cut.settle()
  cut.update(lifted, 0)
  assert.deepEqual(sleeve(cut), first)
})

test('a sleeve on an arm that is held up comes to rest, and goes with a breath', () => {
  const motion = made()
  const lifted = patchPose(standingPose(), { left: { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3], twist: 0 } })
  const breathes = (i: number) => ({ ...lifted, breath: 0.5 - 0.5 * Math.cos(i / 20) })
  motion.update(standingPose(), 0)
  for (let i = 0; i <= 75; i++) motion.update(i < 15 ? easeVnextPose(standingPose(), lifted, i / 15) : breathes(i), STEPS)
  let last = sleeve(motion)
  for (let i = 76; i < 136; i++) {
    motion.update(breathes(i), STEPS)
    const now = sleeve(motion)
    assert.ok(furthest(now, last) < 1, `${furthest(now, last)}, ${i}`)
    last = now
  }
})

test('a sleeve draws along the coat the package names, wherever another garment on the trunk is among the parts', () => {
  const goes = (at: 'before' | 'after' | 'none', named = true) => {
    const { manifest, geometry } = madeFigure(SLEEVED)
    const hand = madeHand()
    const surfaces = readSurfaces(manifest, geometry.buffer)
    const c = surfaces.findIndex(s => s.part.name === 'coat')
    const coat = surfaces[c]!
    if (named) coat.part.coat = true
    const lap = { ...coat, positions: coat.positions.slice(), drawn: coat.drawn.slice(), part: { ...coat.part, name: 'lap', coat: undefined } }
    if (at !== 'none') {
      surfaces.splice(c + Number(at === 'after'), 0, lap)
      manifest.parts.splice(manifest.parts.indexOf(coat.part) + Number(at === 'after'), 0, lap.part)
    }
    const motion = new FigureMotion(manifest, surfaces, readHandMesh(hand.manifest, hand.geometry.buffer), false, { sleeve: KNITTED_SLEEVE })
    const lifted = patchPose(standingPose(), { left: { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3], twist: 0 } })
    motion.update(standingPose(), 0)
    const points = (name: string) => motion.surfaces.find(s => s.surface.part.name === name)!.points.slice()
    const stood = at === 'none' ? null : points('lap')
    for (let i = 0; i < 30; i++) motion.update(easeVnextPose(standingPose(), lifted, Math.min(1, i / 15)), STEPS)
    return { coat: points('coat'), sleeve: points('sleeve0'), lap: stood && points('lap'), stood }
  }
  const [alone, before, after] = [goes('none'), goes('before'), goes('after')]
  assert.deepEqual(goes('none', false), alone)
  for (const { coat, sleeve, lap, stood } of [before, after]) {
    assert.deepEqual([coat, sleeve], [alone.coat, alone.sleeve])
    assert.deepEqual(lap, stood)
  }
  assert.notDeepEqual(alone.coat, before.lap)
})
