import type { Build } from './figure.test-support'
import type { VnextPose } from './pose'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArmBones, resolveArm } from './arm'
import { BROAD, madeFigure, madeHand, SLIGHT } from './figure.test-support'
import { readHandMesh, readSurfaces } from './load'
import { FigureMotion } from './motion'
import { patchPose, standingPose, VNEXT_HAND_SHAPES } from './pose'
import { StrandMotion } from './strand'
import { TrunkMotion } from './trunk'

const BUILDS = { slight: SLIGHT, broad: BROAD }
const RAISED = { elbow: [0.55, 0.75, -0.35] as [number, number, number], forearm: [28, 0, -3] as [number, number, number], twist: 0, fingers: VNEXT_HAND_SHAPES.open.map(f => [...f]) }

function made(build: Build) {
  const { manifest, geometry } = madeFigure(build)
  const hand = madeHand()
  const motion = new FigureMotion(manifest, readSurfaces(manifest, geometry.buffer), readHandMesh(hand.manifest, hand.geometry.buffer))
  const { center: [cx, cy], distance, offsetX } = manifest.drawing
  return {
    manifest,
    motion,
    points: (name: string) => motion.surfaces.find(s => s.surface.part.name === name)!.points,
    /** Where each vertex shows in the drawing, less where it was drawn: the furthest. */
    offDrawing: (name: string) => {
      const { points, surface: { drawn } } = motion.surfaces.find(s => s.surface.part.name === name)!
      let most = 0
      for (let o = 0; o < points.length; o += 3) {
        const size = distance / (distance - points[o + 2]!)
        most = Math.max(most, Math.hypot(cx + (points[o]! - cx) * size - offsetX - drawn[o]!, cy + (-points[o + 1]! - cy) * size - drawn[o + 1]!))
      }
      return most
    },
  }
}
/** Middle of a surface's points. */
function middle(points: Float32Array): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0]
  points.forEach((v, i) => sum[i % 3]! += v * 3 / points.length)
  return sum
}
function furthest(a: ArrayLike<number>, b: ArrayLike<number>): number {
  let most = 0
  for (let i = 0; i < a.length; i++) most = Math.max(most, Math.abs(a[i]! - b[i]!))
  return most
}

for (const [name, build] of Object.entries(BUILDS)) {
  test(`${name}: standing, everything on the trunk and head is where it was drawn`, () => {
    const { motion, offDrawing } = made(build)
    motion.update(standingPose(), 0)
    for (const part of ['skin', 'cloth', 'coat', 'head', 'charm']) assert.ok(offDrawing(part) < 0.1, `${part}: ${offDrawing(part)}`)
    for (const part of ['end', 'lock']) assert.ok(offDrawing(part) < 1, `${part}: ${offDrawing(part)}`)
    assert.deepEqual(motion.near, [1, 1])
  })

  test(`${name}: an arm raised takes its hand, sleeve and band along and leaves the rest`, () => {
    const { motion, points, manifest } = made(build)
    motion.update(standingPose(), 0)
    const before = Object.fromEntries(motion.surfaces.map(s => [s.surface.part.name, s.points.slice()]))
    motion.settle()
    motion.update(patchPose(standingPose(), { left: RAISED }), 0)
    assert.ok(middle(points('hand0'))[1] > -manifest.landmarks.shoulder, 'the hand is above the shoulder')
    for (const part of ['hand0', 'band', 'arm0', 'sleeve0', 'tail']) assert.ok(furthest(points(part), before[part]!) > 40, part)
    for (const part of ['hand1', 'arm1', 'sleeve1', 'coat', 'skin', 'head', 'lock']) assert.equal(furthest(points(part), before[part]!), 0, part)
    assert.ok(motion.near[0] < 0.01 && motion.near[1] === 1)
  })

  test(`${name}: the two arms are each other's mirror image`, () => {
    const { motion, points } = made(build)
    motion.update(patchPose(standingPose(), { left: RAISED, right: RAISED }), 0)
    for (const part of ['arm', 'sleeve', 'hand']) {
      const mirrored = points(`${part}1`).map((v, i) => i % 3 === 0 ? 1200 - v : v)
      assert.ok(furthest(points(`${part}0`), mirrored) < 0.5, `${part}: ${furthest(points(`${part}0`), mirrored)}`)
    }
  })

  test(`${name}: the head turns without the trunk, and the trunk takes the head along`, () => {
    const { motion, points } = made(build)
    motion.update(standingPose(), 0)
    const [head, coat] = [points('head').slice(), points('coat').slice()]
    motion.update(patchPose(standingPose(), { head: { yaw: 15 } }), 0)
    assert.equal(furthest(points('coat'), coat), 0)
    assert.ok(furthest(points('head'), head) > 5)
    motion.update(patchPose(standingPose(), { yaw: 15 }), 0)
    assert.ok(furthest(points('coat'), coat) > 5)
    assert.ok(furthest(points('head'), head) > 5)
  })
}

test('every number is one in poses far from standing', () => {
  const { motion } = made(BROAD)
  // The last but one is exactly opposite to hanging.
  const arms = [RAISED, { elbow: [0, -1, 0] as [number, number, number] }, { elbow: [-0.1225, -0.9925, 0] as [number, number, number], forearm: [0, 0, 0] as [number, number, number] }, { twist: 180, wrist: [70, -40] as [number, number], fingers: VNEXT_HAND_SHAPES.fist.map(f => [...f]) }]
  for (const arm of arms) {
    for (const yaw of [-40, 0, 40]) {
      motion.update(patchPose(standingPose(), { yaw, side: yaw / 4, forward: 10, breath: 1, wind: 1, head: { yaw, roll: -yaw, nod: 20 }, left: arm, right: arm }), 6)
      for (const { surface, points, light } of motion.surfaces) assert.ok(points.every(Number.isFinite) && light.every(Number.isFinite), `${surface.part.name} at ${yaw}`)
    }
  }
})

test('what hangs loose lags, is blown by the wind and comes to rest', () => {
  const { motion, points } = made(SLIGHT)
  const pose = standingPose()
  motion.update(pose, 0)
  const still = points('end').slice()
  motion.update(pose, 6)
  assert.ok(furthest(points('end'), still) < 1, 'still air')
  for (let i = 0; i < 24; i++) motion.update({ ...pose, wind: 1 }, 6)
  assert.ok(middle(points('end'))[0] > middle(still)[0] + 1, 'blown to the right')
  for (let i = 0; i < 240; i++) motion.update(pose, 6)
  assert.ok(furthest(points('end'), still) < 1.5, `back at rest: ${furthest(points('end'), still)}`)
  // Turned at once, the end's tip is behind where it comes to hang.
  const turned = patchPose(pose, { yaw: 20 })
  motion.update(turned, 1)
  const first = points('end').slice()
  for (let i = 0; i < 240; i++) motion.update(turned, 6)
  assert.ok(furthest(points('end'), first) > 5)
})

test('a frame too short for a step takes along what is held', () => {
  const { motion, points } = made(SLIGHT)
  motion.update(standingPose(), 0)
  const root = points('lock').slice(0, 27 * 3)
  motion.update(patchPose(standingPose(), { side: 8, head: { roll: 12 } }), 0)
  const short = points('lock').slice(0, 27 * 3)
  assert.ok(furthest(short, root) > 20)
  motion.settle()
  motion.update(patchPose(standingPose(), { side: 8, head: { roll: 12 } }), 0)
  // The last of the held rows is turned by the first that is not.
  assert.ok(furthest(short.subarray(0, 8 * 9), points('lock').subarray(0, 8 * 9)) < 0.5)
})

test('a charm swings when its pin is moved, and comes to rest', () => {
  const { motion } = made(SLIGHT)
  motion.update(standingPose(), 0)
  const swung = (yaw: number, frames: number) => {
    let most = 0
    for (let i = 0; i < frames; i++) {
      motion.update(patchPose(standingPose(), { yaw }), 6)
      most = Math.max(most, Math.abs(motion.looseState().charms[0]![0]))
    }
    return most
  }
  assert.ok(swung(25, 20) > 0.01)
  swung(25, 300)
  assert.ok(swung(25, 20) < 0.001)
})

test('a wide sleeve hangs from an arm held out, a narrow one does not', () => {
  const out = { elbow: [1, 0.05, 0] as [number, number, number], forearm: [90, 0, 0] as [number, number, number] }
  const below = (build: Build) => {
    const { motion, points } = made(build)
    motion.update(patchPose(standingPose(), { left: out }), 0)
    // The upper half of the sleeve is shared with the trunk: its lower half, against the arm's skin at the same heights.
    const lowest = (name: string) => {
      const { positions } = motion.surfaces.find(s => s.surface.part.name === name)!.surface
      const heights = Array.from(points(name)).filter((_, i) => i % 3 === 1 && positions[i]! > -640 && positions[i]! < -500)
      return heights.reduce((a, b) => a + b) / heights.length
    }
    return (lowest('arm0') - lowest('sleeve0')) / build.armScale
  }
  assert.ok(below(SLIGHT) < 6, `narrow: ${below(SLIGHT)}`)
  assert.ok(below(BROAD) > 20, `wide: ${below(BROAD)}`)
})

test('a loose end pushed into the trunk comes out in front of it', () => {
  const { manifest } = made(SLIGHT)
  const trunk = new TrunkMotion(manifest)
  trunk.setPose(standingPose())
  const strand = new StrandMotion(manifest, manifest.parts.find(p => p.name === 'end')!, trunk)
  for (let i = 0; i < 60; i++) strand.advance((out, o) => out[o + 2]! -= 60, 6, 0)
  for (let i = 4; i < strand.count; i++) {
    const [x, y, z] = strand.points.subarray(i * 3, i * 3 + 3)
    assert.ok(z! > trunk.surface(x!, -y!) - 1, `${i}: ${z} behind ${trunk.surface(x!, -y!)}`)
  }
})

test('fingers close into a fist, and a breath lifts the chest and not the feet', () => {
  const { motion, points } = made(SLIGHT)
  const reach = (shape: keyof typeof VNEXT_HAND_SHAPES) => {
    motion.update(patchPose(standingPose(), { left: { ...RAISED, fingers: VNEXT_HAND_SHAPES[shape].map(f => [...f]) } }), 0)
    const hand = points('hand0')
    let [low, high] = [Infinity, -Infinity]
    for (let o = 1; o < hand.length; o += 3) [low, high] = [Math.min(low, hand[o]!), Math.max(high, hand[o]!)]
    return high - low
  }
  assert.ok(reach('fist') < reach('open') * 0.8, `${reach('fist')} of ${reach('open')}`)
  motion.update(standingPose(), 0)
  const [coat, cloth] = [points('coat').slice(), points('cloth').slice()]
  motion.update(patchPose(standingPose(), { breath: 1 }), 0)
  assert.ok(furthest(points('coat'), coat) > 2)
  const feet = cloth.length - 39
  assert.ok(furthest(points('cloth').subarray(feet), cloth.subarray(feet)) < 0.05)
})

test('a tall drawing is carried by the trunk down to its foot', () => {
  const tall = made({ ...BROAD, height: 3000 })
  const { points, motion } = tall
  const pose = patchPose(standingPose(), { yaw: 20 })
  motion.update(standingPose(), 0)
  const before = points('cloth').slice()
  motion.update(pose, 0)
  const trunk = new TrunkMotion(tall.manifest)
  trunk.setPose(pose)
  for (let o = 0; o < before.length; o += 3) {
    const at = before.slice(o, o + 3)
    trunk.carrierAt(trunk.level(-at[1]!))(at)
    assert.ok(Math.hypot(at[0]! - points('cloth')[o]!, at[2]! - points('cloth')[o + 2]!) < 0.05, `at ${-before[o + 1]!}`)
  }
})

test('a whole mesh is carried as each of its points is, at every height and past both ends', () => {
  const { manifest } = made(BROAD)
  const trunk = new TrunkMotion(manifest)
  const points = Float32Array.from({ length: 3 * 4000 }, (_, i) => i % 3 === 1 ? 700 - i / 3 * 0.77 : Math.sin(i * 1.7) * 160 + (i % 3 === 0 ? trunk.middle : 0))
  for (const patch of [{ yaw: 25, side: 6, forward: -8, breath: 0.6 }, { yaw: -25, breath: 0 }]) {
    trunk.setPose(patchPose(standingPose(), patch))
    const [one, all] = [points.slice(), points.slice()]
    for (let o = 0; o < one.length; o += 3) trunk.carry(one, o)
    trunk.carryAll(all)
    assert.ok(furthest(one, points) > 20)
    assert.equal(furthest(one, all), 0)
    // And as at each point's own level, which is worked out without the table the two share.
    for (let o = 0; o < points.length; o += 3) {
      if (points[o + 1]! > 60 || points[o + 1]! < -manifest.drawing.height) continue
      const at = points.slice(o, o + 3)
      trunk.carrierAt(trunk.level(-at[1]!))(at)
      assert.ok(furthest(at, all.subarray(o, o + 3)) < 0.1, `at ${-points[o + 1]!}: ${furthest(at, all.subarray(o, o + 3))}`)
    }
  }
})

test('an arm\'s bones turn a mesh as they turn a point, whatever order its heights come in', () => {
  const { manifest } = made(BROAD)
  const pose = resolveArm(manifest, 0, { elbow: [0.7, -0.6, 0.4], forearm: [110, 12, -50], twist: 130, wrist: [28, -18], fingers: VNEXT_HAND_SHAPES.open })
  const [low, high] = [-930, 200]
  const count = 1200
  const orders = {
    rising: (i: number) => i / count,
    falling: (i: number) => 1 - i / count,
    jumping: (i: number) => i * 0.618 % 1,
  }
  for (const what of ['worn', 'hand'] as const) {
    const bones = new ArmBones(pose, what).prepare(low, high)
    for (const [order, share] of Object.entries(orders)) {
      const out = Float32Array.from({ length: count * 3 }, (_, i) => i % 3 === 1 ? low + (high - low) * share((i - 1) / 3) : Math.sin(i) * 45)
      const at = out.slice()
      for (let o = 0; o < out.length; o += 3) {
        bones.apply(out, o, at[o + 1]!)
        const off = furthest(out.subarray(o, o + 3), bones.point(at[o]!, at[o + 1]!, at[o + 2]!))
        assert.ok(off < 0.25, `${what}, ${order}, at ${at[o + 1]!}: ${off}`)
      }
    }
  }
})

test('its own head is left alone under a painted one, and is where it belongs once that is off', () => {
  const [under, own] = [made(SLIGHT), made(SLIGHT)]
  const [before, after] = [patchPose(standingPose(), { yaw: -10 }), patchPose(standingPose(), { yaw: 20, head: { yaw: 15 } })]
  under.motion.update(before, 0)
  const [still, coat] = [under.points('head').slice(), under.points('coat').slice()]
  under.motion.raiseNeck(true)
  under.motion.update(after, 0)
  assert.equal(furthest(under.points('head'), still), 0)
  assert.ok(furthest(under.points('coat'), coat) > 5)
  under.motion.raiseNeck(false)
  for (const { motion } of [under, own]) {
    motion.settle()
    motion.update(after, 0)
  }
  under.motion.surfaces.forEach((s, i) => {
    assert.equal(furthest(s.points, own.motion.surfaces[i]!.points), 0, s.surface.part.name)
    assert.equal(furthest(s.light, own.motion.surfaces[i]!.light), 0, s.surface.part.name)
  })
})

test('a frame of six steps is six frames of one, on a pose that holds', () => {
  const [one, six] = [made(SLIGHT), made(SLIGHT)]
  const pose: VnextPose = { ...standingPose(), wind: 0.7 }
  for (let i = 0; i < 10; i++) {
    six.motion.update(pose, 6)
    for (let s = 0; s < 6; s++) one.motion.update(pose, 1)
  }
  for (const part of ['end', 'lock', 'tail', 'charm']) assert.ok(furthest(one.points(part), six.points(part)) < 1e-3, part)
})

test('a stored frame is drawn again as it was, after any other', () => {
  const { motion, points } = made(SLIGHT)
  const pose = patchPose(standingPose(), { yaw: 8, wind: 0.5, left: RAISED })
  motion.update(standingPose(), 0)
  for (let i = 0; i < 5; i++) motion.update(pose, 6)
  const loose = motion.looseState()
  const frame = motion.surfaces.map(s => s.points.slice())
  motion.update(patchPose(pose, { yaw: -20, left: { twist: 90 } }), 6)
  assert.ok(furthest(points('coat'), frame[motion.surfaces.findIndex(s => s.surface.part.name === 'coat')]!) > 1)
  assert.ok(motion.fits(loose))
  motion.restore(pose, loose)
  motion.surfaces.forEach((s, i) => assert.ok(furthest(s.points, frame[i]!) < 1e-3, s.surface.part.name))
  assert.equal(motion.fits({ strands: loose.strands.slice(1), charms: loose.charms }), false)
  assert.equal(motion.fits({ strands: loose.strands.map(s => s.map((v, i) => i === 7 ? Number.NaN : v)), charms: loose.charms }), false)
})
