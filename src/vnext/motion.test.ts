import type { Build } from './figure.test-support'
import type { VnextManifest } from './format'
import type { VnextPose } from './pose'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ArmBones, armReach, resolveArm } from './arm'
import { OverSkirt } from './coat'
import { BROAD, madeFigure, madeHand, SKIRTED, SLEEVED, SLIGHT, TROUSERED } from './figure.test-support'
import { LegsMotion } from './legs'
import { Lens } from './lens'
import { readHandMesh, readSurfaces } from './load'
import { facingLight, lightOn, normals } from './mesh'
import { FigureMotion } from './motion'
import { patchPose, standingPose, VNEXT_HAND_SHAPES } from './pose'
import { StrandMotion } from './strand'
import { TrunkMotion } from './trunk'

const BUILDS = { slight: SLIGHT, broad: BROAD }
const RAISED = { elbow: [0.55, 0.75, -0.35] as [number, number, number], forearm: [28, 0, -3] as [number, number, number], twist: 0, fingers: VNEXT_HAND_SHAPES.open.map(f => [...f]) }

function made(build: Build, change?: (manifest: VnextManifest) => void) {
  const { manifest, geometry } = madeFigure(build)
  change?.(manifest)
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
  // The skin leaves the shoulder a little sooner than cloth does.
  assert.ok(below(SLIGHT) < 9, `narrow: ${below(SLIGHT)}`)
  assert.ok(below(BROAD) > 20, `wide: ${below(BROAD)}`)
})

test('a wide sleeve slides down a raised arm by a little, and does not gather at the elbow', () => {
  const { manifest, motion, points } = made(BROAD)
  const long = () => {
    const sleeve = points('sleeve0')
    let sum = 0
    for (let o = 72; o < sleeve.length; o += 72) sum += Math.hypot(...middle(sleeve.slice(o, o + 72)).map((v, z) => v - middle(sleeve.slice(o - 72, o))[z]!))
    return sum / manifest.arms[0].scale
  }
  motion.update(standingPose(), 0)
  const hanging = long()
  motion.update(patchPose(standingPose(), { left: { elbow: [0, -1, 0], forearm: [0, 0, 0], twist: 0 } }), 0)
  const share = long() / hanging
  assert.ok(share > 0.8 && share < 0.92, `${share} of its length`)
})

for (const [name, build] of Object.entries(BUILDS)) {
  test(`${name}: an arm level or up with its forearm up keeps its girth all along, and gets there without a jump`, () => {
    // With the opening a little inward of the arm’s own middle, as it is on the figures measured.
    const { motion, points } = made(build, ({ arms }) => arms.forEach(a => a.opening.forEach(p => p[0] += 60 * a.scale)))
    const arm = motion.surfaces.find(s => s.surface.part.name === 'arm0')!.surface
    const ring = arm.part.ring!
    const areas = () => {
      const p = points('arm0')
      return Array.from({ length: p.length / 3 / ring }, (_, r) => {
        const at = (i: number) => p.subarray((r * ring + i % ring) * 3, (r * ring + i % ring) * 3 + 3)
        const [x, y, z] = [0, 1, 2].map(c => Array.from({ length: ring }, (_, i) => at(i)[c]! / ring).reduce((a, b) => a + b))
        const sum = [0, 0, 0]
        for (let i = 0; i < ring; i++) {
          const [a, b] = [at(i), at(i + 1)].map(q => [q[0]! - x!, q[1]! - y!, q[2]! - z!])
          for (let c = 0; c < 3; c++) sum[c]! += a![(c + 1) % 3]! * b![(c + 2) % 3]! - a![(c + 2) % 3]! * b![(c + 1) % 3]!
        }
        return Math.hypot(...sum) / 2
      })
    }
    const ways = [
      { elbow: [0.1225, 0.9925, 0], forearm: [180, 0, -6.6] },
      { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3] },
      { elbow: [0.9, 0, 0.3], forearm: [20, 0, 0] },
      { elbow: [0.55, -0.75, 0.35], forearm: [10, 0, 0] },
    ]
    motion.update(patchPose(standingPose(), { left: { ...ways[0], twist: 0 } as never }), 0)
    const hanging = areas()
    const whole = hanging.length
    const heights = hanging.map((_, r) => arm.positions[r * ring * 3 + 1]!)
    let before = points('arm0').slice()
    for (let k = 1; k <= 90; k++) {
      const [a, b, t] = [ways[Math.floor((k - 1) / 30)]!, ways[Math.floor((k - 1) / 30) + 1]!, ((k - 1) % 30 + 1) / 30]
      const between = (u: number[], v: number[]) => u.map((x, i) => x + (v[i]! - x) * t)
      motion.update(patchPose(standingPose(), { left: { elbow: between(a.elbow, b.elbow), forearm: between(a.forearm, b.forearm), twist: 0 } as never }), 0)
      const now = areas()
      // From where it turns to short of the elbow: a ring above that is half on the trunk, and folds as the arm goes up.
      for (let r = 0; r < whole; r++) {
        if (heights[r]! > -900 && heights[r]! < -480) assert.ok(now[r]! > 0.9 * hanging[r]!, `${k}, ring ${r}: ${now[r]! / hanging[r]!}`)
      }
      const far = furthest(points('arm0'), before)
      assert.ok(far < 60, `${k}: ${far} in one step`)
      before = points('arm0').slice()
    }
  })
}

for (const [name, build] of Object.entries(BUILDS)) {
  test(`${name}: an arm level or up with its forearm up has a round elbow, no notch above it, and no shade of its own up to the shoulder`, () => {
    const { motion, points } = made(build, ({ arms }) => arms.forEach(a => a.opening.forEach(p => p[0] += 60 * a.scale)))
    const arm = motion.surfaces.find(s => s.surface.part.name === 'arm0')!
    const { positions, part } = arm.surface
    const ring = part.ring!
    const drawn = arm.restLight.slice()
    const heights = Array.from({ length: positions.length / 3 / ring }, (_, r) => positions[r * ring * 3 + 1]!)
    const direction = (a: number[], b: number[]) => Math.atan2(b[1]! - a[1]!, b[0]! - a[0]!)
    for (const [elbow, forearm] of [[[0.9, 0, 0.3], [20, 0, 0]], [[0.72, -0.38, 0.33], [15, 0, 0]], [[0.55, -0.75, 0.35], [10, 0, 0]]]) {
      motion.update(patchPose(standingPose(), { left: { elbow, forearm, twist: 0 } as never }), 0)
      const p = points('arm0')
      // The outside of the bend is to the left and down: the furthest there of each ring, and even steps along that.
      const outside = heights.flatMap((y, r) => {
        if (y < -640 || y > -220) return []
        const at = Array.from({ length: ring }, (_, i) => [p[(r * ring + i) * 3]!, p[(r * ring + i) * 3 + 1]!])
        const [m, n] = [r - 1, r + 1].map(each => [0, 1].map(c => Array.from({ length: ring }, (_, i) => p[(each * ring + i) * 3 + c]!).reduce((sum, v) => sum + v) / ring))
        const [dx, dy] = [n![0]! - m![0]!, n![1]! - m![1]!]
        return [at.reduce((best, q) => q[0]! * dy - q[1]! * dx < best[0]! * dy - best[1]! * dx ? q : best)]
      })
      const steps = [outside[0]!]
      for (const q of outside) {
        while (Math.hypot(q[0]! - steps.at(-1)![0]!, q[1]! - steps.at(-1)![1]!) >= 5) {
          const last = steps.at(-1)!
          const far = Math.hypot(q[0]! - last[0]!, q[1]! - last[1]!)
          steps.push([last[0]! + (q[0]! - last[0]!) * 5 / far, last[1]! + (q[1]! - last[1]!) * 5 / far])
        }
      }
      const turns = steps.slice(5, -5).map((q, j) => {
        const by = direction(q, steps[j + 10]!) - direction(steps[j]!, q)
        return -Math.atan2(Math.sin(by), Math.cos(by)) * 180 / Math.PI
      })
      // As the picture has it: the skin's shade is by how much less it faces the light than as drawn. Of what one sees of a ring, the mean.
      const shades = heights.flatMap((y, r) => {
        if (y < -780 || y > -480) return []
        const of = Array.from({ length: ring }, (_, i) => r * ring + i)
        const depth = of.reduce((sum, v) => sum + p[v * 3 + 2]!, 0) / ring
        const seen = of.filter(v => p[v * 3 + 2]! > depth)
        return [seen.reduce((sum, v) => sum + Math.max(-0.3, arm.light[v]!) - Math.max(-0.3, arm.restLight[v]!), 0) / seen.length]
      })
      const where = elbow!.join(' ')
      assert.ok(Math.max(...turns) < 50, `${where}: a corner of ${Math.max(...turns)}`)
      assert.ok(Math.min(...turns) > -3, `${where}: turns back by ${-Math.min(...turns)}`)
      assert.ok(Math.max(...shades) - Math.min(...shades) < 0.25, `${where}: from ${Math.min(...shades)} to ${Math.max(...shades)}`)
    }
    motion.update(standingPose(), 0)
    assert.equal(furthest(arm.restLight, drawn), 0)
  })
}

test('hair behind the face goes with it down to the jaw, and hair beside it hangs back as it goes down', () => {
  const { manifest } = made(SLIGHT)
  const trunk = new TrunkMotion(manifest)
  const { chin } = manifest.landmarks
  const jaw = [...Array.from({ length: 400 }, (_, i) => chin - i)].find(y => trunk.level(y) <= 336)!
  const lagging = trunk.headShare(jaw, 'hair')
  assert.ok(lagging > 0.5 && lagging < 0.85, `${lagging}`)
  // A head as round as the pipeline makes it: in front as far as the face goes, and flat behind that at its sides.
  const head: number[] = []
  for (let y = chin - 200; y <= chin; y += 7) {
    for (let x = -200; x <= 200; x += 7) head.push(trunk.middle + x, -y, Math.max(94 - 108 * (x / 100) ** 2, -22))
  }
  trunk.setFace(Float32Array.from(head))
  for (const x of [-80, 0, 80]) assert.equal(trunk.headShare(jaw, 'hair', trunk.middle + x), 1)
  for (const x of [-190, 190]) assert.equal(trunk.headShare(jaw, 'hair', trunk.middle + x), lagging)
  assert.equal(trunk.headShare(manifest.landmarks.shoulder, 'hair', trunk.middle), 0)
  let last = 1
  for (let x = 0; x <= 200; x += 5) {
    const share = trunk.headShare(jaw, 'hair', trunk.middle + x)
    assert.ok(share <= last && last - share < 0.08, `${x}: ${last} to ${share}`)
    last = share
  }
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
    // Row by row too; and some of them alone, which leaves the rest.
    const byRows = new Float32Array(points.length)
    trunk.carryRows(trunk.rowsOf(points), points, byRows)
    assert.deepEqual(byRows, all)
    const some = points.slice()
    trunk.carryRows(trunk.rowsOf(points, Uint32Array.of(9000, 30, 33)), points, some)
    for (let o = 0; o < points.length; o += 3) assert.deepEqual(some.slice(o, o + 3), ([9000, 30, 33].includes(o) ? all : points).slice(o, o + 3))
    // And as at each point's own level, which is worked out without the table the two share.
    for (let o = 0; o < points.length; o += 3) {
      if (points[o + 1]! > 60 || points[o + 1]! < -manifest.drawing.height) continue
      const at = points.slice(o, o + 3)
      trunk.carrierAt(trunk.level(-at[1]!))(at)
      assert.ok(furthest(at, all.subarray(o, o + 3)) < 0.1, `at ${-points[o + 1]!}: ${furthest(at, all.subarray(o, o + 3))}`)
    }
  }
})

test('what goes with an arm is lit as its normals there say, breathing or not, on either side', () => {
  for (const build of [BROAD, SLIGHT]) {
    const { motion } = made(build)
    for (const patch of [{ yaw: 22, side: 5, forward: -6, turn: 30 }, { yaw: -14, breath: 1 }]) {
      motion.update(patchPose(standingPose(), { ...patch, left: RAISED }), 0)
      let seen = 0
      for (const { surface: { part }, points, triangles, light } of motion.surfaces) {
        if (!['arm', 'hand', 'sleeve', 'cape', 'band'].includes(part.role)) continue
        const [normal, now] = [new Float32Array(points.length), new Float32Array(light.length)]
        normals(points, triangles, normal)
        facingLight(normal, 1, now, lightOn(motion.trunk.whole))
        const sign = Math.sign(now.reduce((sum, l, v) => sum + l * light[v]!, 0))
        const off = Array.from(light, (l, v) => Math.abs(l - now[v]! * sign)).sort((a, b) => a - b)
        // The breath steps where the figure's middle plane goes through it: that is no shape of its own to be lit.
        assert.ok(off[Math.floor(off.length * 0.5)]! < 1e-5 && off[Math.floor(off.length * 0.95)]! < 0.02 && off.at(-1)! < ('breath' in patch ? 0.12 : 1e-4), `${part.name} is ${off.at(-1)} off`)
        seen++
      }
      assert.ok(seen >= 4)
    }
  }
})

test('an arm at rest is as it is built, and one bent hard has a blunt point for an elbow, not a ball, that is taken in as it folds right up', () => {
  const { manifest, motion } = made(BROAD)
  const { positions, part } = motion.surfaces.find(s => s.surface.part.name === 'arm0')!.surface
  const reach = armReach(positions, part.ring!)
  const back = (bend: number, what: 'worn' | 'skin') => {
    const pose = resolveArm(manifest, 0, { elbow: [0, -1, 0], forearm: [bend, 0, 0], twist: 0, wrist: [0, 0], fingers: VNEXT_HAND_SHAPES.open })
    const bones = new ArmBones(pose, what, reach)
    // The middle of the arm, and how far its skin is from there all round, at the elbow.
    const at = (y: number) => {
      const ring = Array.from({ length: 48 }, (_, i) => bones.point(-14 + 50 * Math.cos(i * Math.PI / 24), y, 50 * Math.sin(i * Math.PI / 24)))
      const m = [0, 1, 2].map(z => ring.reduce((sum, p) => sum + p[z]!, 0) / ring.length)
      return Math.max(...ring.map(p => Math.hypot(p[0] - m[0]!, p[1] - m[1]!, p[2] - m[2]!)))
    }
    // How far out of the bend it stands: past the elbow's middle, away from the shoulder and the wrist.
    const [m, up, down] = [-429, -929, 0].map(y => bones.point(-14, y, 0))
    const out = m!.map((v, z) => 2 * v - up![z]! - down![z]!)
    const past = Math.max(...[-60, -40, -20, 0, 20, 40, 60].flatMap(s => Array.from({ length: 48 }, (_, i) => bones.point(-14 + 50 * Math.cos(i * Math.PI / 24), -429 + s, 50 * Math.sin(i * Math.PI / 24)))
      .map(p => p.reduce((sum, v, z) => sum + (v - m![z]!) * out[z]!, 0) / Math.hypot(...out))))
    return { elbow: at(-429), above: at(-429 - 60), below: at(-429 + 60), past }
  }
  for (const y of [-600, -429, -300]) {
    const pose = resolveArm(manifest, 0, { elbow: [0, -1, 0], forearm: [0, 0, 0], twist: 0, wrist: [0, 0], fingers: VNEXT_HAND_SHAPES.open })
    const [skin, worn] = [new ArmBones(pose, 'skin', reach), new ArmBones(pose, 'worn')]
    assert.ok(furthest(skin.point(30, y, 20), worn.point(30, y, 20)) < 1e-6)
  }
  const bent = back(100, 'skin')
  assert.ok(bent.elbow > bent.above && bent.elbow > bent.below, `${JSON.stringify(bent)}`)
  for (const bend of [100, 130, 150]) assert.ok(back(bend, 'skin').elbow < back(bend, 'worn').elbow, `nearer than the ball it was at ${bend}`)
  assert.ok(back(150, 'skin').past < 0.7 * bent.past, `folded right up its tip is taken in: ${back(150, 'skin').past} of ${bent.past}`)
})

test('an arm\'s bones turn a mesh as they turn a point, whatever order its heights come in', () => {
  const { manifest, motion } = made(BROAD)
  const skin = motion.surfaces.find(s => s.surface.part.name === 'arm0')!.surface
  const reach = armReach(skin.positions, skin.part.ring!)
  const pose = resolveArm(manifest, 0, { elbow: [0.7, -0.6, 0.4], forearm: [110, 12, -50], twist: 130, wrist: [28, -18], fingers: VNEXT_HAND_SHAPES.open })
  const [low, high] = [-930, 200]
  const count = 1200
  const orders = {
    rising: (i: number) => i / count,
    falling: (i: number) => 1 - i / count,
    jumping: (i: number) => i * 0.618 % 1,
  }
  for (const what of ['worn', 'hand', 'skin'] as const) {
    const bones = new ArmBones(pose, what, reach).prepare(low, high)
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

/** What hangs loose, its lowest point in each frame of two seconds in which the figure sways, gone on by `stepsOf` in the frame. */
function swayed(rate: number, stepsOf: (frame: number) => number): Record<string, number[][]> {
  const { motion, points } = made(SKIRTED)
  const parts = ['end', 'lock', 'tail', 'charm', 'skirt']
  const lowest = Object.fromEntries(parts.map(part => [part, [] as number[][]]))
  for (let i = 0; i < rate * 2; i++) {
    const at = (hertz: number) => Math.sin(2 * Math.PI * hertz * i / rate)
    motion.update(patchPose(standingPose(), { side: 5 * at(0.8), yaw: 14 * at(1), head: { yaw: 15 * at(1.1) }, hip: { x: 25 * at(1), roll: 4 * at(0.7) } }), stepsOf(i))
    for (const part of parts) lowest[part]!.push(Array.from(points(part).slice(-3)))
  }
  return lowest
}

test('what hangs loose does not shiver as the figure sways, however long the frames are', () => {
  /** The furthest it goes to and fro across the picture in each of four frames running. */
  const shiver = (at: number[][]) => {
    const by = at.slice(1).map((p, i) => p[0]! - at[i]![0]!)
    return Math.max(...by.slice(3).map((_, i) => [1, 2, 3].every(k => by[i + k]! * by[i + k - 1]! < 0) ? Math.min(...by.slice(i, i + 4).map(Math.abs)) : 0))
  }
  for (const rate of [24, 30, 50, 60, 75, 90, 120]) {
    for (const [part, at] of Object.entries(swayed(rate, i => i && 144 / rate))) assert.ok(shiver(at) < 0.05, `${part} at ${rate}: ${shiver(at)}`)
  }
  // As it would in whole steps, now two and now three to a frame.
  const steps = (i: number) => Math.floor(i * 144 / 60 + 1e-6)
  const whole = swayed(60, i => i && steps(i) - steps(i - 1))
  assert.ok(Object.values(whole).some(at => shiver(at) > 0.1), Object.entries(whole).map(([part, at]) => `${part} ${shiver(at)}`).join())
})

test('a lock is not left behind by a head that goes evenly along, but for what the air does, in a package that is measured', () => {
  const { manifest, motion } = made(SLIGHT)
  motion.trunk.setPose(standingPose())
  const end = (measured: boolean, by: number) => {
    const lock = new StrandMotion({ ...manifest, ...(measured && { garmentsOnTrial: true }) }, manifest.parts.find(p => p.name === 'lock')!, motion.trunk)
    // Up, clear of the trunk: 0.18 m a second, near enough.
    for (let i = 0; i < 240; i++) lock.advance((out, o) => out[o + 1]! += by * i, i && 4.8, 0)
    return lock.points.at(-2)! - by * 239
  }
  const behind = (measured: boolean) => end(measured, 0) - end(measured, 8)
  const [before, now] = [behind(false), behind(true)]
  assert.ok(now > 0 && now < before / 5, `${before} ${now}`)
})

test('a lock put out in front of the trunk is not thrown off it', () => {
  // A line of points held at its upper end and taken through the trunk and out again.
  const { manifest, motion } = made(SLIGHT)
  const lock = new StrandMotion(manifest, manifest.parts.find(p => p.name === 'lock')!, motion.trunk)
  motion.trunk.setPose(standingPose())
  let most = 0
  for (let i = 0; i < 96; i++) {
    const back = 45 * (1 - Math.cos(2 * Math.PI * i / 24))
    const before = lock.points.slice(-1)[0]!
    lock.advance((out, o) => out[o + 2]! -= back, i && 6, 0)
    if (i > 24) most = Math.max(most, Math.abs(lock.points.at(-1)! - before))
  }
  // In front it lies still, and is not flung on.
  assert.ok(most < 0.05, `${most}`)
})

test('what hangs loose goes much the same way in frames of any length', () => {
  const film = swayed(24, i => i && 6)
  for (const rate of [48, 60, 120]) {
    for (const [part, at] of Object.entries(swayed(rate, i => i && 144 / rate))) {
      // Where both have a frame.
      const apart = film[part]!.flatMap((p, i) => Number.isInteger(i * rate / 24) ? [furthest(p, at[i * rate / 24]!)] : [])
      const way = Math.max(...film[part]!.map(p => furthest(p, film[part]![0]!)))
      assert.ok(Math.max(...apart) < way * 0.15 + 1, `${part} at ${rate}: ${Math.max(...apart)} of ${way}`)
    }
  }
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

const LEGGED = { skirted: SKIRTED, trousered: TROUSERED }
/** Where a leg's middle is in ring `r` of its surface; the last with -1. */
function ringMiddle(points: Float32Array, r: number): [number, number, number] {
  return middle(points.slice(r < 0 ? points.length + r * 72 : r * 72, r === -1 ? undefined : (r + 1) * 72))
}

for (const [name, build] of Object.entries(LEGGED)) {
  test(`${name}: standing, the legs show where they were drawn`, () => {
    const { motion, manifest } = made(build)
    motion.update(standingPose(), 0)
    const lens = new Lens(manifest)
    const { offsetX } = manifest.drawing
    for (const { surface: { part, drawn }, points, away } of motion.surfaces) {
      if (!/^(?:pelvis|leg|foot|skirt)/.test(part.name)) continue
      let most = 0
      for (let o = 0; o < points.length; o += 3) {
        const [x, y] = lens.place(drawn[o]! + offsetX, drawn[o + 1]!, points[o + 2]!)
        most = Math.max(most, Math.hypot(x - points[o]!, y - points[o + 1]!))
      }
      // The cloth of a skirt lies off the legs by a little.
      assert.ok(most < (part.role === 'skirt' ? 4 : 0.1), `${part.name}: ${most}`)
      assert.equal(away, 0, part.name)
    }
  })

  test(`${name}: the feet stay where they are put while the hips move, and what is above goes along`, () => {
    const { motion, points } = made(build)
    motion.update(standingPose(), 0)
    const before = Object.fromEntries(motion.surfaces.map(s => [s.surface.part.name, s.points.slice()]))
    motion.settle()
    motion.update(patchPose(standingPose(), { hip: { x: 30, y: -90 } }), 0)
    for (const side of [0, 1]) {
      assert.ok(furthest(points(`foot${side}`), before[`foot${side}`]!) < 1e-3)
      assert.ok(furthest(ringMiddle(points(`leg${side}`), -1), ringMiddle(before[`leg${side}`]!, -1)) < 6)
      // The knee comes forward.
      const forward = Math.max(...Array.from({ length: 40 }, (_, r) => ringMiddle(points(`leg${side}`), r)[2]))
      assert.ok(forward > 80, `the knee is ${forward} forward`)
    }
    const [from, to] = [middle(before.head!), middle(points('head'))]
    assert.ok(Math.abs(to[0] - from[0] - 30) < 0.5 && Math.abs(to[1] - from[1] + 90) < 0.5, `the head went ${to[0] - from[0]}, ${to[1] - from[1]}`)
  })

  test(`${name}: a foot lifted takes its own leg only, and none is pulled longer than it is`, () => {
    const { motion, points } = made(build)
    motion.update(standingPose(), 0)
    const [other, knee] = [points('leg0').slice(), ringMiddle(points('leg1'), 20)]
    motion.update(patchPose(standingPose(), { rightFoot: { y: 200, z: 150, pitch: 20 } }), 0)
    assert.equal(furthest(points('leg0'), other), 0)
    assert.ok(ringMiddle(points('leg1'), 20)[2] > knee[2] + 60)
    const long = (part: string) => {
      let sum = 0
      for (let r = 1; r < 40; r++) sum += Math.hypot(...ringMiddle(points(part), r).map((v, z) => v - ringMiddle(points(part), r - 1)[z]!))
      return sum
    }
    const own = long('leg0')
    assert.ok(Math.abs(long('leg1') / own - 1) < 0.06, `${long('leg1')} of ${own}`)
    motion.update(patchPose(standingPose(), { rightFoot: { y: -900 } }), 0)
    assert.ok(Math.abs(long('leg1') / own - 1) < 0.03, `${long('leg1')} of ${own}`)
  })

  test(`${name}: hips that lean leave what is above the waist upright, and take the tops of the legs along`, () => {
    const { motion, points } = made(build)
    motion.update(standingPose(), 0)
    const before = Object.fromEntries(motion.surfaces.map(s => [s.surface.part.name, s.points.slice()]))
    motion.settle()
    motion.update(patchPose(standingPose(), { hip: { roll: 10, tilt: 8 } }), 0)
    const way = middle(points('head')).map((v, z) => v - middle(before.head!)[z]!)
    assert.ok(points('head').every((v, i) => Math.abs(v - before.head![i]! - way[i % 3]!) < 0.01), 'the head leans')
    // The seat's lowest ring has turned; trousers are one with it.
    const across = (at: Float32Array) => Math.atan2(at[37]! - at[1]!, at[36]! - at[0]!)
    const leaned = (part: string) => {
      const by = across(points(part)) - across(before[part]!)
      return Math.abs(Math.atan2(Math.sin(by), Math.cos(by))) * 180 / Math.PI
    }
    assert.ok(Math.abs(leaned('pelvis') - 10) < 1, `the seat leans ${leaned('pelvis')}`)
    if (build.legs === 'trousers') assert.ok(leaned('leg0') > 4, `the trousers' top leans ${leaned('leg0')}`)
  })

  test(`${name}: turned whole and else as it was, the legs take the light of where they face`, () => {
    const [turned, fresh] = [made(build), made(build)]
    turned.motion.update(standingPose(), 0)
    const before = turned.motion.surfaces.map(s => s.light.slice())
    turned.motion.update(patchPose(standingPose(), { turn: 40 }), 0)
    fresh.motion.update(patchPose(standingPose(), { turn: 40 }), 0)
    turned.motion.surfaces.forEach((s, i) => {
      if (!/^(?:pelvis|leg|foot)/.test(s.surface.part.name)) return
      assert.ok(furthest(s.light, before[i]!) > 0.05, s.surface.part.name)
      assert.ok(furthest(s.light, fresh.motion.surfaces[i]!.light) < 1e-6, s.surface.part.name)
    })
  })

  test(`${name}: every number is one in poses far from standing`, () => {
    const { motion } = made(build)
    for (const sign of [-1, 0, 1]) {
      for (const lifted of [0, 300, 900]) {
        motion.update(patchPose(standingPose(), { turn: 60 * sign, yaw: 25 * sign, wind: sign, hip: { x: 80 * sign, y: -300, z: 40, yaw: 30 * sign, roll: 12, tilt: -15 }, leftFoot: { x: -200, y: lifted, z: 300 * sign, pitch: 40, yaw: 50 }, rightFoot: { y: lifted / 2, z: -200 } }), 6)
        for (const { surface, points, light, away } of motion.surfaces) assert.ok(points.every(Number.isFinite) && light.every(Number.isFinite) && Number.isFinite(away), `${surface.part.name}, ${sign}, ${lifted}`)
      }
    }
  })
}

test('a skirt lies on a leg that is lifted, comes after the hips and to rest again', () => {
  const { motion, points } = made(SKIRTED)
  const stand = standingPose()
  motion.update(stand, 0)
  const still = points('skirt').slice()
  motion.update(stand, 6)
  assert.ok(furthest(points('skirt'), still) < 0.5, 'still air')
  const lifted = patchPose(stand, { leftFoot: { y: 380, z: 260 } })
  for (let i = 0; i < 40; i++) motion.update(lifted, 6)
  // No vertex of the skirt is inside the thigh: nearer to its middle line than the leg is thick there.
  const [leg, skirt] = [points('leg0'), points('skirt')]
  for (let r = 4; r < 14; r++) {
    const at = ringMiddle(leg, r)
    const thick = Math.hypot(...at.map((v, z) => v - leg[r * 72 + z]!))
    for (let o = 0; o < skirt.length; o += 3) {
      // Nor is the middle of the cloth between it and the next.
      const next = o % 72 === 69 ? o - 69 : o + 3
      for (const share of [0, 0.5]) {
        const far = Math.hypot(...at.map((v, z) => skirt[o + z]! * (1 - share) + skirt[next + z]! * share - v))
        assert.ok(far > thick * 1.08, `${o / 3 + share} is ${far} from the middle of a thigh ${thick} thick`)
      }
    }
  }
  // It bends over the hip and the thigh without a break: how far each vertex has gone lies between those above and below it.
  const gone = skirt.map((v, o) => v - still[o]!)
  for (let r = 1; r < 21; r++) {
    for (let o = r * 72; o < (r + 1) * 72; o += 3) {
      const off = Math.hypot(...[0, 1, 2].map(z => gone[o + z - 72]! + gone[o + z + 72]! - 2 * gone[o + z]!))
      assert.ok(off < 36, `row ${r} is ${off} out of line`)
    }
  }
  // The thigh comes forward: the cloth at its side comes with it less than half as far as that before it.
  const forward = (at: number) => gone[(14 * 24 + at) * 3 + 2]!
  assert.ok(forward(9) > 100 && forward(12) < forward(9) * 0.58, `${forward(12)} beside ${forward(9)}`)
  for (let i = 0; i < 240; i++) motion.update(stand, 6)
  assert.ok(furthest(points('skirt'), still) < 3, `back at rest: ${furthest(points('skirt'), still)}`)
  for (let i = 0; i < 24; i++) motion.update({ ...stand, wind: 1 }, 6)
  assert.ok(middle(points('skirt'))[0] > middle(still)[0] + 1, 'blown to the right')
})

test('a skirt is taken along by the hips at once, but for its hem', () => {
  const { motion, points } = made(SKIRTED)
  motion.update(standingPose(), 0)
  const before = points('skirt').slice()
  motion.update(patchPose(standingPose(), { hip: { x: 50 } }), 1)
  const went = (r: number) => middle(points('skirt').slice(r * 144, (r + 1) * 144))[0] - middle(before.slice(r * 144, (r + 1) * 144))[0]
  const last = before.length / 144 - 1
  assert.ok(went(0) > 45, `the waist went ${went(0)}`)
  assert.ok(went(last) > 15 && went(last) < 45, `the hem went ${went(last)}`)
})

test('a coat goes where the skirt under it goes, and its edges at the side to the front', () => {
  const { manifest, motion, points } = made(SKIRTED)
  const skirt = motion.surfaces.find(s => s.surface.part.name === 'skirt')!.surface
  const low = -manifest.legs!.waist - 340
  // Three of a coat's vertices: in front of a thigh, behind it, and at the side, where the package gives an edge drawn on the middle back a little behind it.
  const coat = Float32Array.of(490, low, 60, 490, low, -60, 720, low, -0.0015)
  const over = new OverSkirt(manifest, coat, skirt.positions, skirt.part.ring!)
  const legs = new LegsMotion(manifest, [[], []])
  const laid = (pose: VnextPose) => {
    const out = coat.slice()
    over.lay(out, points('skirt'), legs.hips(pose.hip))
    return out
  }
  motion.update(standingPose(), 0)
  const still = laid(standingPose())
  assert.ok(still[2]! >= 60 && still[5]! <= -60)
  assert.ok(still[8]! > 5, `the edge went ${still[8]}`)
  const lifted = patchPose(standingPose(), { leftFoot: { y: 380, z: 260 }, rightFoot: { y: 380, z: 260 } })
  for (let i = 0; i < 40; i++) motion.update(lifted, 6)
  assert.ok(laid(lifted)[2]! > still[2]! + 20, `the front went ${laid(lifted)[2]! - still[2]!}`)
  // And the figure lays its own: with the hips where they were, nothing else moves it. It reaches little below the waist.
  const own = points('coat').slice()
  motion.settle()
  motion.update(standingPose(), 0)
  assert.ok(furthest(points('coat'), own) > 0.3, `the coat went ${furthest(points('coat'), own)}`)
})

test('a foot put on its own hip leaves every number one, then and after', () => {
  const { manifest, motion } = made(SKIRTED)
  const { hip, ankle } = manifest.legs!.bones[1]
  for (const pose of [{}, { rightFoot: { x: hip[0] - ankle[0], y: ankle[1] - hip[1] } }, {}]) {
    motion.update(patchPose(standingPose(), pose), 6)
    for (const { surface, points } of motion.surfaces) assert.ok(points.every(Number.isFinite), surface.part.name)
  }
})

test('legs whose measures leave nothing to divide by come out as numbers', () => {
  const wrong: ((m: VnextManifest) => void)[] = [
    // Boots' tops only; all of the leg below the ankle, or above the hip; a knee right under the hip.
    m => m.parts.filter(p => p.role === 'leg').forEach(p => p.positions!.min![1] = p.positions!.max![1]! - 300),
    m => m.parts.filter(p => p.role === 'leg').forEach(p => Object.assign(p.positions!, { min: [400, -3500, -60], max: [700, -3000, 60] })),
    m => m.parts.filter(p => p.role === 'leg').forEach(p => Object.assign(p.positions!, { min: [400, -300, -60], max: [700, -100, 60] })),
    m => m.legs!.bones.forEach(b => b.knee[1] = b.hip[1] + 26),
    // Legs of no width, all at the height of the hip.
    (m) => {
      m.legs!.bones.forEach(b => b.widths[0] = 0)
      m.parts.filter(p => p.role === 'leg').forEach(p => p.positions!.min![1] = p.positions!.max![1] = -m.legs!.bones[0].hip[1])
    },
  ]
  for (const build of [SKIRTED, TROUSERED]) {
    wrong.forEach((change, i) => {
      const { motion } = made(build, change)
      for (const pose of [{}, { hip: { y: -80 }, leftFoot: { y: 200 } }]) {
        motion.update(patchPose(standingPose(), pose), 6)
        for (const { surface, points } of motion.surfaces) assert.ok(points.every(Number.isFinite), `${i}: ${surface.part.name}`)
      }
    })
  }
})

test('a stored frame of a skirt is drawn again as it was, and one of another figure is not', () => {
  const { motion } = made(SKIRTED)
  const pose = patchPose(standingPose(), { turn: 15, hip: { x: 20 }, leftFoot: { y: 200, z: 100 } })
  motion.update(standingPose(), 0)
  for (let i = 0; i < 5; i++) motion.update(pose, 6)
  const loose = motion.looseState()
  const frame = motion.surfaces.map(s => ({ points: s.points.slice(), light: s.light.slice(), away: s.away }))
  motion.update(patchPose(pose, { hip: { x: -40 } }), 6)
  assert.ok(motion.fits(loose))
  motion.restore(pose, loose)
  motion.surfaces.forEach((s, i) => {
    assert.ok(furthest(s.points, frame[i]!.points) < 1e-3 && furthest(s.light, frame[i]!.light) < 1e-3, s.surface.part.name)
    assert.ok(Math.abs(s.away - frame[i]!.away) < 1e-6, s.surface.part.name)
  })
  const { skirt, ...without } = loose
  assert.equal(motion.fits(without), false)
  assert.equal(motion.fits({ ...loose, skirt: [...skirt!.slice(1), Number.NaN] }), false)
  assert.equal(made(TROUSERED).motion.fits(loose), false)
})

test('a figure without legs is as it was whatever the pose says of them, but for its turn', () => {
  const [plain, asked] = [made(SLIGHT), made(SLIGHT)]
  plain.motion.update(patchPose(standingPose(), { yaw: 10 }), 0)
  asked.motion.update(patchPose(standingPose(), { yaw: 10, leftFoot: { y: 100 }, hip: { x: 40, yaw: 30, roll: 5 } }), 0)
  asked.motion.surfaces.forEach((s, i) => assert.equal(furthest(s.points, plain.motion.surfaces[i]!.points), 0, s.surface.part.name))
})

test('the shoulder under a sleeve goes along the middle of it as the arm is lifted; one a sleeve leaves bare does not', () => {
  const shoulder = (change?: (manifest: VnextManifest) => void) => {
    const { motion } = made(SLEEVED, change)
    motion.update(patchPose(standingPose(), { left: RAISED }), 0)
    const { points, surface: { positions } } = motion.surfaces.find(s => s.surface.part.name === 'arm0')!
    return points.filter((_, o) => positions[Math.floor(o / 3) * 3 + 1]! < -845)
  }
  const bare = shoulder(m => delete m.parts.find(p => p.name === 'arm0')!.covered)
  assert.ok(furthest(shoulder(), bare) > 3)
  assert.equal(furthest(shoulder(m => m.parts = m.parts.filter(p => p.name !== 'sleeve0')), bare), 0)
})

for (const [name, build] of Object.entries(BUILDS)) {
  test(`${name}: how far a forearm comes toward the viewer is told as its arm lies, either side and whichever way she has turned`, () => {
    const { motion, manifest, points } = made(build)
    let seen = 0
    for (const forearm of [[28, 0, -3], [60, 40, 0], [90, -60, 20], [250, 0, 0], [180, 0, -6.6]] as const) {
      for (const [turn, yaw] of [[0, 0], [70, 0], [-70, 0], [0, 25], [150, -20]] as const) {
        const pose = standingPose()
        pose.turn = turn
        pose.yaw = yaw
        for (const arm of [pose.left, pose.right]) Object.assign(arm, { elbow: [0.35, 0.9, 0.1], forearm: [...forearm], twist: 0 })
        motion.update(pose, 0)
        for (const side of [0, 1] as const) {
          const { elbow: [, elbowY], wrist: [, wristY], scale } = manifest.arms[side]
          const { surface: { drawn } } = motion.surfaces.find(s => s.surface.part.name === `arm${side}`)!
          const at = points(`arm${side}`)
          // The middle of what was drawn a little above the wrist less that of what was a little below the elbow.
          const middleAt = (y: number) => {
            const near: number[][] = []
            for (let o = 0; o < drawn.length; o += 3) {
              if (Math.abs(drawn[o + 1]! - y) < 12) near.push([at[o]!, at[o + 1]!, at[o + 2]!])
            }
            return [0, 1, 2].map(k => near.reduce((sum, p) => sum + p[k]!, 0) / near.length)
          }
          const from = middleAt(elbowY + 0.35 * (wristY - elbowY))
          const to = middleAt(elbowY + 0.75 * (wristY - elbowY))
          const [c, s] = [Math.cos(turn * Math.PI / 180), Math.sin(turn * Math.PI / 180)]
          const way = [0, 1, 2].map(k => to[k]! - from[k]!)
          const toward = (way[2]! * c - way[0]! * s) / Math.hypot(...way)
          assert.ok(Math.abs(toward - motion.ahead[side]) < 0.2, `${forearm} turned ${turn} ${yaw}, arm ${side}: ${toward} but ${motion.ahead[side]}`)
          if (Math.abs(toward) > 0.3) seen++
          assert.ok(scale > 0)
        }
      }
    }
    assert.ok(seen > 20, String(seen))
  })
}

test('what hangs beside a foot or a leg goes where that goes, hangs plumb, and swings along it but never into it', () => {
  const { motion, points } = made({ ...SKIRTED, dangling: true })
  const surfaceOf = (name: string) => motion.surfaces.find(s => s.surface.part.name === name)!.surface
  motion.update(standingPose(), 0)
  for (const name of ['foot0star', 'foot1star', 'leg1star']) assert.ok(furthest(points(name), surfaceOf(name).positions) < 1e-3, name)
  const top = (name: string, of: ArrayLike<number>) => [0, 1, 2].map(z => (of[z]! + of[3 + z]!) / 2)
  const low = (of: ArrayLike<number>) => [0, 1, 2].map(z => (of[6 + z]! + of[9 + z]!) / 2)
  const gap = (star: string, foot: string, now: boolean) => {
    const [a, b] = [top(star, now ? points(star) : surfaceOf(star).positions), now ? points(foot) : surfaceOf(foot).positions]
    return Math.hypot(...[0, 1, 2].map(z => a[z]! - b[z]!))
  }
  for (const [side, star] of [[0, 'foot0star'], [1, 'foot1star']] as const) {
    const away = side === 0 ? -1 : 1
    const foot = side === 0 ? 'leftFoot' : 'rightFoot'
    let [into, along] = [0, 0]
    for (let i = 0; i < 240; i++) {
      const t = Math.min(1, i / 12)
      motion.update(patchPose(standingPose(), { [foot]: { x: away * 60 * t, y: 120 * t, z: 160 * t, pitch: 30 * t } }), 6)
      const [across, out] = motion.looseState().charms[1 + side]!
      into = Math.max(into, -away * across)
      along = Math.max(along, Math.abs(out))
    }
    assert.ok(into <= 0, `${star} into the shoe ${into}`)
    assert.ok(along > 0.02, `${star} ${along}`)
    // Its pin is as far from the foot's own points as it was drawn, and it hangs straight down again though the foot is tipped.
    assert.ok(Math.abs(gap(star, `foot${side}`, true) - gap(star, `foot${side}`, false)) < 0.05)
    const [a, b] = [top(star, points(star)), low(points(star))]
    assert.ok(Math.abs(a[0]! - b[0]!) < 0.5 && Math.abs(a[2]! - b[2]!) < 0.5, `${a} ${b}`)
    motion.update(standingPose(), 0)
  }
})
