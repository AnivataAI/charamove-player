import type { VnextManifest, VnextOrnament, VnextOutline, VnextSwing } from './format'
import type { LooseState } from './motion'
import type { VnextPose } from './pose'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HEAD_NOD_RADIANS } from '../head/headTurn'
import { offOutline } from './bodies'
import { ADORNED, BROAD, madeFigure, madeHand } from './figure.test-support'
import { readHandMesh, readSurfaces } from './load'
import { transform } from './math'
import { FigureMotion } from './motion'
import { headHold, holderOf, overDrawing } from './neck'
import { OrnamentMotion } from './ornament'
import { patchPose, standingPose } from './pose'
import { STEP } from './strand'

const DEG = Math.PI / 180

function made(build = ADORNED, change?: (manifest: VnextManifest) => void) {
  const { manifest, geometry } = madeFigure(build)
  change?.(manifest)
  const hand = madeHand()
  const motion = new FigureMotion(manifest, readSurfaces(manifest, geometry.buffer), readHandMesh(hand.manifest, hand.geometry.buffer))
  const { center: [cx, cy], distance, offsetX } = manifest.drawing
  const of = (name: string) => motion.surfaces.find(s => s.surface.part.name === name)!
  const seen = (points: ArrayLike<number>, v: number): [number, number] => {
    const size = distance / (distance - points[v * 3 + 2]!)
    return [cx + (points[v * 3]! - cx) * size - offsetX, cy + (-points[v * 3 + 1]! - cy) * size]
  }
  return {
    manifest,
    motion,
    of,
    seen: (name: string, v: number) => seen(of(name).points, v),
    /** Where each vertex shows in the drawing, less where it was drawn: the furthest. */
    offDrawing: (name: string) => {
      const { points, surface: { drawn } } = of(name)
      return Math.max(...Array.from({ length: points.length / 3 }, (_, v) => {
        const [x, y] = seen(points, v)
        return Math.hypot(x - drawn[v * 3]!, y - drawn[v * 3 + 1]!)
      }))
    },
  }
}
const middle = (points: ArrayLike<number>, from = 0, to = points.length / 3) => [0, 1, 2].map(z => Array.from({ length: to - from }, (_, i) => points[(from + i) * 3 + z]!).reduce((a, b) => a + b, 0) / (to - from)) as [number, number, number]
const apart = (points: ArrayLike<number>, a: number, b: number) => Math.hypot(...[0, 1, 2].map(z => points[a * 3 + z]! - points[b * 3 + z]!))
/** A painted head that holds the ornaments and has turned and moved them. */
function painter({ drawing, landmarks, parts }: VnextManifest, turn = { yaw: 0, nod: 0, roll: 0 }, moved: [number, number] = [0, 0], keys = ['pin', 'drop', 'clasp']) {
  const { center: [cx, cy], distance, offsetX } = drawing
  const at = ({ seat: { at: [x, y, z] } }: VnextOrnament) => [(x - cx) * distance / (distance - z) + cx - offsetX, (-y - cy) * distance / (distance - z) + cy] as const
  const held = parts.flatMap(({ ornament }) => ornament && keys.includes(ornament.key) ? [{ key: ornament.key, at: [at(ornament)], behind: false, over: null, ears: false, arms: [false, false] as const }] : [])
  return {
    pivot: [cx - offsetX, landmarks.chin + 30] as const,
    ornaments: held,
    holding: () => ({ turn, ornaments: held.map(({ key }) => ({ key, moved: [moved], past: false })) }),
  }
}

test('standing, what is worn on the head is where it was drawn', () => {
  const { motion, offDrawing, of } = made()
  motion.update(standingPose(), 0)
  for (const name of ['pin', 'clasp']) assert.ok(offDrawing(name) < 0.05, `${name}: ${offDrawing(name)}`)
  assert.ok(offDrawing('drop') < 1.5, `${offDrawing('drop')}`)
  assert.ok(of('pin').ornament!.shown && of('pin').ornament!.facing > 0.8 && of('clasp').ornament!.facing < -0.99)
  // And under a painted head that stands still as well.
  motion.settle()
  motion.update(standingPose(), 0, () => headHold(motion.trunk, motion.manifest.drawing, painter(motion.manifest)))
  for (const name of ['pin', 'clasp']) assert.ok(offDrawing(name) < 0.05, `${name}, held: ${offDrawing(name)}`)
  assert.ok(offDrawing('drop') < 1.5, `held: ${offDrawing('drop')}`)
})

test('a stiff ornament turns with the head as one piece, in thickness too', () => {
  const { motion, of } = made()
  motion.update(standingPose(), 0)
  const before = of('pin').points.slice()
  for (const patch of [{ head: { yaw: 30 } }, { head: { nod: 14, roll: 20 } }, { yaw: 25, side: 8, turn: 60, head: { yaw: -30 } }]) {
    motion.update(patchPose(standingPose(), patch), 2)
    const { points } = of('pin')
    assert.ok(apart(middle(points), 0, 0) === 0 && Math.hypot(...middle(points).map((v, z) => v - middle(before)[z]!)) > 5, JSON.stringify(patch))
    for (const [a, b] of [[0, 1], [0, 2], [0, 4], [0, 7], [3, 4]] as const) assert.ok(Math.abs(apart(points, a, b) - apart(before, a, b)) < 1e-3)
  }
})

test('what hangs goes on hanging down when the head leans, and turns after it when it goes round', () => {
  const { motion, of } = made()
  const hung = (pose: VnextPose) => {
    motion.settle()
    motion.update(pose, 0)
    const { points } = of('drop')
    return { first: middle(points, 0, 8), second: middle(points, 8, 16), across: [points[3]! - points[0]!, points[5]! - points[2]!] as const }
  }
  const upright = hung(standingPose())
  const leaned = hung(patchPose(standingPose(), { head: { roll: 24 } }))
  assert.ok(Math.hypot(leaned.first[0] - upright.first[0], leaned.first[1] - upright.first[1]) > 10, 'it goes along with the head')
  assert.ok(Math.abs(leaned.second[0] - leaned.first[0]) < 1.5 && leaned.first[1] - leaned.second[1] > 28, `${leaned.first} ${leaned.second}`)
  const round = hung(patchPose(standingPose(), { turn: 40 }))
  assert.ok(Math.abs(Math.atan2(round.across[1], round.across[0]) + 40 * DEG) < 0.03 || Math.abs(Math.atan2(round.across[1], round.across[0]) - 40 * DEG) < 0.03, `${Math.atan2(round.across[1], round.across[0]) / DEG}`)
})

test('it does not shiver as the head shakes, however long the frames are', () => {
  /** The furthest it goes to and fro in each of four frames running, as the head shakes for three seconds. */
  const shiver = (rate: number, secondsOf: (i: number) => number) => {
    const { motion, of } = made()
    const hung: number[] = []
    for (let i = 0; i < rate * 3; i++) {
      motion.update(patchPose(standingPose(), { head: { yaw: 20 * Math.sin(2 * Math.PI * i / rate), roll: 6 * Math.sin(1.5 * Math.PI * i / rate) } }), secondsOf(i) / STEP)
      const { points } = of('drop')
      hung.push(middle(points, 8, 16)[0] - middle(points, 0, 8)[0])
    }
    const by = hung.slice(1).map((x, i) => x - hung[i]!)
    return Math.max(...by.slice(3).map((_, i) => [1, 2, 3].every(k => by[i + k]! * by[i + k - 1]! < 0) ? Math.min(...by.slice(i, i + 4).map(Math.abs)) : 0))
  }
  for (const rate of [24, 30, 50, 60, 75, 90, 120]) assert.ok(shiver(rate, i => i && 1 / rate) < 0.02, `${rate}: ${shiver(rate, i => i && 1 / rate)}`)
  // As it would if a frame were held to steps of 1/144 second, now two and now three of them.
  const steps = (i: number) => Math.floor(i * 144 / 60 + 1e-6)
  assert.ok(shiver(60, i => i && (steps(i) - steps(i - 1)) / 144) > 0.1)
})

test('it hangs as good as plumb from a head that goes evenly along, in a package that is measured', () => {
  const { manifest, surfaces } = made().motion
  const { ornament } = manifest.parts.find(p => p.name === 'drop')!
  const surface = surfaces.find(s => s.surface.part.name === 'drop')!.surface
  const lag = (measured: boolean) => {
    const hung = new OrnamentMotion({ ...ornament!, swing: { ...ornament!.swing!, solids: [] } }, surface, new Float32Array(surface.positions.length / 3), measured)
    const [points, light] = [new Float32Array(surface.positions.length), new Float32Array(surface.positions.length / 3)]
    for (let i = 0; i < 150; i++) hung.pose(new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 8 * i]), () => { throw new Error('on the head only') }, i && 1 / 30, undefined, points, light)
    const [a, b] = [middle(points, 0, 8), middle(points, 8, 16)]
    return Math.atan2(a[2] - b[2], a[1] - b[1]) / DEG
  }
  const [before, now] = [lag(false), lag(true)]
  assert.ok(before > 3 && now > 0 && now < 1, `${before} ${now}`)
})

test('it swings after a quick turn, no further than it may, and comes to rest', () => {
  const { motion, of } = made()
  motion.update(standingPose(), 0)
  const rest = of('drop').points.slice()
  let [most, last] = [0, 0]
  for (let i = 0; i < 360; i++) {
    const wild = i < 90 ? Math.sin(i / 60 * 2 * Math.PI * 2.5) : 0
    motion.update(patchPose(standingPose(), { side: wild * 8, head: { yaw: wild * 30, roll: wild * 20 } }), i % 3 === 0 ? 2 : 1)
    const { points } = of('drop')
    assert.ok(points.every(Number.isFinite))
    const [a, b] = [middle(points, 0, 8), middle(points, 8, 16)]
    const off = Math.atan2(Math.hypot(a[0] - b[0], a[2] - b[2]), a[1] - b[1])
    assert.ok(off < 0.95, `${off}`)
    if (wild) most = Math.max(most, off)
    last = Math.max(...points.map((v, k) => Math.abs(v - rest[k]!)))
  }
  assert.ok(most > 0.1, `${most}`)
  assert.ok(last < 0.2, `${last}`)
})

test('a body it would hang in pushes it out of the way', () => {
  const hung = (solids: boolean) => {
    // A ball just where it hangs.
    const { motion, manifest } = made(ADORNED, (m) => {
      const { swing } = m.parts.find(p => p.name === 'drop')!.ornament!
      const [x, y, z] = swing!.joints[2]!
      swing!.solids = solids ? [{ on: 'trunk', at: [x - 12, y, z], radii: [15, 15, 15] }] : []
    })
    motion.update(standingPose(), 0)
    const { swing } = manifest.parts.find(p => p.name === 'drop')!.ornament!
    return { end: motion.looseState().ornaments![0]!.slice(6, 9), ball: swing!.solids[0]?.at }
  }
  const [free, pushed] = [hung(false), hung(true)]
  assert.ok(pushed.end[0]! > free.end[0]! + 5, `${pushed.end} ${free.end}`)
  assert.ok(Math.hypot(...pushed.end.map((v, z) => v - pushed.ball![z]!)) > 15 + 6 - 1)
})

test('what hangs over a shoulder slides off along it when the head leans, and does not go in', () => {
  /** How far the pieces are out of a shoulder just below where they hang, at the worst, once at rest. */
  const hung = (roll: number, solid: boolean) => {
    const { motion, manifest } = made(ADORNED, (m) => {
      const { swing } = m.parts.find(p => p.name === 'drop')!.ornament!
      const { offsetX, center: [cx] } = m.drawing
      assert.ok(offsetX !== undefined)
      const [x, y] = swing!.joints[2]!
      const wide = Math.abs(x - cx)
      // It falls away to the sides, two to one, from its top beside the neck.
      const outline: VnextOutline = { on: 'trunk', at: [cx, y, 0], top: 20, step: 5, rows: Array.from({ length: 60 }, (_, i) => [0, wide - 40 + i * 10, 60 + i, 60 + i]), gaps: [[4, 4], [4, 4]] }
      swing!.solids = solid ? [outline] : []
      swing!.radii = [4, 4]
    })
    motion.update(patchPose(standingPose(), { head: { roll } }), 0)
    const { swing } = manifest.parts.find(p => p.name === 'drop')!.ornament!
    const state = motion.looseState().ornaments![0]!
    const joints = [0, 1, 2].map(i => state.slice(i * 3, i * 3 + 3) as [number, number, number])
    const [outline] = swing!.solids as VnextOutline[]
    const lengths = [1, 2].map(i => Math.hypot(...joints[i]!.map((v, z) => v - joints[i - 1]![z]!)))
    const off = outline ? Math.min(...[1, 2].map(i => offOutline(outline, joints[i]!.map((v, z) => v - outline.at[z]!) as [number, number, number])?.by ?? 1e3)) : 0
    return { off, lengths, end: joints[2]! }
  }
  let touched = 0
  for (const roll of [-24, -12, 0, 12, 24]) {
    const [free, kept] = [hung(roll, false), hung(roll, true)]
    assert.ok(kept.off > -1, `${roll}: ${kept.off}`)
    kept.lengths.forEach(l => assert.ok(Math.abs(l - 30) < 1.5, `${roll}: ${l}`))
    if (Math.hypot(...kept.end.map((v, z) => v - free.end[z]!)) > 5) touched++
  }
  assert.ok(touched > 0, 'the shoulder is in its way in some of them')
})

test('a piece alike all round turns with the head only so far, a flat one all the way', () => {
  const turned = (round: boolean[] | undefined) => {
    const { motion, of } = made(ADORNED, m => m.parts.find(p => p.name === 'drop')!.ornament!.swing!.round = round)
    motion.update(patchPose(standingPose(), { turn: 60 }), 0)
    const { points } = of('drop')
    return [0, 8].map(v => Math.abs(Math.atan2(points[v * 3 + 5]! - points[v * 3 + 2]!, points[v * 3 + 3]! - points[v * 3]!)) / DEG)
  }
  const [flat, round, mixed] = [turned(undefined), turned([true, true]), turned([true, false])]
  flat.forEach(v => assert.ok(Math.abs(v - 60) < 2, `${v}`))
  round.forEach(v => assert.ok(v > 20 && v < 24.1, `${v}`))
  assert.ok(mixed[0]! < 24.1 && Math.abs(mixed[1]! - 60) < 2, `${mixed}`)
})

test('what lies on hair is kept by what is under each of its joints', () => {
  const deep = (lies: VnextSwing['lies']) => {
    const { motion } = made(ADORNED, (m) => {
      const { swing } = m.parts.find(p => p.name === 'drop')!.ornament!
      Object.assign(swing!, { solids: [], lies })
    })
    // Bent forward, it would hang straight down behind where it lay.
    motion.update(patchPose(standingPose(), { head: { nod: -25 } }), 0)
    const state = motion.looseState().ornaments![0]!
    return [state[5]!, state[8]!] as const
  }
  const { joints } = made().manifest.parts.find(p => p.name === 'drop')!.ornament!.swing!
  const under = (back: number[]) => joints.map(([x, y, z], i) => ({ at: [x, y, z - back[i]!] as [number, number, number], out: [0, 0, 1] as [number, number, number] }))
  const [free, near, between, thick] = [deep(undefined), deep(under([0, 0, 0])), deep(under([0, 60, 0])), deep(under([10, 10, 10]))]
  assert.ok(near[1] - free[1] > 20, `${near} ${free}`)
  // Where there is none under its middle that goes further back, its end no further.
  assert.ok(near[0] - between[0] > 2 && Math.abs(near[1] - between[1]) < 0.5, `${between} ${near}`)
  // Drawn 10 off the hair and 6 thick, it may go 4 further back and no more.
  for (const k of [0, 1] as const) assert.ok(Math.abs(near[k] - thick[k] - 4) < 0.6, `${thick} ${near}`)
})

test('stored frames are drawn again to the last bit, in any order, on another player', () => {
  for (const held of [false, true]) {
    const [first, again] = [made(), made()]
    const pose = (i: number) => patchPose(standingPose(), { side: 6 * Math.sin(i / 7), turn: i, head: { yaw: 25 * Math.sin(i / 5), roll: 15 * Math.sin(i / 9) } })
    const hold = ({ motion }: typeof first, i: number) => held ? () => headHold(motion.trunk, motion.manifest.drawing, painter(motion.manifest, { yaw: 0.4 * Math.sin(i / 5), nod: 0.1, roll: 0.2 }, [Math.sin(i / 5) * 12, 2])) : undefined
    const frames: { loose: LooseState, points: Float32Array[], light: Float32Array[] }[] = []
    const shown = ({ of }: typeof first) => ({ points: ['pin', 'drop', 'clasp'].map(name => of(name).points.slice()), light: ['pin', 'drop', 'clasp'].map(name => of(name).light.slice()) })
    for (let i = 0; i < 50; i++) {
      // Frames of no step, of one and of several.
      first.motion.update(pose(i), [1, 0, 2, 5][i % 4]!, hold(first, i))
      // They go through a file.
      const stored = JSON.stringify(first.motion.looseState())
      frames.push({ loose: JSON.parse(stored) as LooseState, ...shown(first) })
    }
    for (const i of [49, 3, 17, 17, 0, 32]) {
      const { loose, points, light } = frames[i]!
      assert.ok(again.motion.fits(loose))
      again.motion.restore(pose(i), loose, hold(again, i))
      assert.deepEqual(shown(again), { points, light }, `frame ${i}`)
    }
  }
})

test('stored frames of another figure, or broken ones, do not fit', () => {
  const { motion } = made()
  motion.update(standingPose(), 0)
  const loose = motion.looseState()
  const { ornaments, ...without } = loose
  assert.ok(motion.fits(loose))
  assert.equal(motion.fits(without), false)
  assert.equal(made(BROAD).motion.fits(loose), false)
  assert.equal(motion.fits({ ...loose, ornaments: [ornaments![0]!.slice(1)] }), false)
  assert.equal(motion.fits({ ...loose, ornaments: [ornaments![0]!.map((v, i) => i === 4 ? Number.NaN : v)] }), false)
})

test('a painted head takes them where it has taken the place each was painted at, turned as it is', () => {
  const { motion, of, seen, manifest } = made()
  motion.update(standingPose(), 0)
  const { distance } = manifest.drawing
  const at = [seen('pin', 4), seen('drop', 4)]
  const face = (points: ArrayLike<number>) => Math.atan2(points[5 * 3 + 2]! - points[4 * 3 + 2]!, points[5 * 3]! - points[4 * 3]!)
  motion.settle()
  motion.update(standingPose(), 0, () => headHold(motion.trunk, manifest.drawing, painter(manifest, undefined, [14, -9])))
  for (const [i, name] of ['pin', 'drop'].entries()) {
    const now = seen(name, 4)
    assert.ok(Math.abs(now[0] - at[i]![0] - 14) < 0.6 && Math.abs(now[1] - at[i]![1] + 9) < 0.6, `${name}: ${now} from ${at[i]}`)
  }
  const flat = face(of('pin').points)
  motion.update(standingPose(), 0, () => headHold(motion.trunk, manifest.drawing, painter(manifest, { yaw: 25 * DEG, nod: 0, roll: 0 }, [14, 0])))
  assert.ok(Math.abs(Math.abs(face(of('pin').points) - flat) - 25 * DEG) < 1e-4)
  // Its seat is seen just there, however it is turned.
  const { seat } = manifest.parts.find(p => p.name === 'pin')!.ornament!
  const hold = headHold(motion.trunk, manifest.drawing, painter(manifest, { yaw: 0.4, nod: -0.2, roll: 0.3 }, [14, 5]))(manifest.parts.find(p => p.name === 'pin')!.ornament!)!
  const [x, y, z] = [0, 1, 2].map(r => hold[r * 4]! * seat.at[0] + hold[r * 4 + 1]! * seat.at[1] + hold[r * 4 + 2]! * seat.at[2] + hold[r * 4 + 3]!) as [number, number, number]
  const [cx, cy] = manifest.drawing.center
  const size = distance / (distance - z)
  const own = distance / (distance - seat.at[2])
  assert.ok(Math.abs((x - cx) * size - (seat.at[0] - cx) * own - 14) < 1e-6)
  assert.ok(Math.abs((-y - cy) * size - (-seat.at[1] - cy) * own - 5) < 1e-6)
})

test('glasses told how far they are nodded are so with the head up and down, and half as far with it half way', () => {
  const { motion, manifest } = made()
  motion.update(standingPose(), 0)
  const { ornament } = manifest.parts.find(p => p.name === 'pin')!
  const worn: VnextOrnament = { ...ornament!, seat: { at: [manifest.drawing.center[0], -200, 60], out: [0, 0, 1], up: [0, 1, 0] } }
  const at: [number, number][] = [[manifest.drawing.center[0] - 30, 200], [manifest.drawing.center[0] + 30, 200]]
  /** How far what faces the viewer is nodded then, the way down more than none. */
  const nodded = (nod: number, fit: boolean, nods?: [number, number]) => {
    const holder = { ...painter(manifest), ornaments: [{ key: worn.key, at, behind: false, over: null, ears: false, arms: [false, false] as const }], holding: () => ({ turn: { yaw: 0, nod, roll: 0 }, ornaments: [{ key: worn.key, moved: [[0, 0], [0, 0]] as [number, number][], past: false, fit }] }) }
    const hold = headHold(motion.trunk, manifest.drawing, holder)({ ...worn, ...(nods && { nods }) })!
    return Math.atan2(-hold[1 * 4 + 2]!, hold[2 * 4 + 2]!)
  }
  const near = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} not ${b}`)
  for (const nod of [-HEAD_NOD_RADIANS, -0.07, 0, 0.1, HEAD_NOD_RADIANS]) {
    near(nodded(nod, true), nod)
    near(nodded(nod, true, [0.5, 0.6]), nod / HEAD_NOD_RADIANS * (nod < 0 ? 0.5 : 0.6))
    // What is held by one layer goes as the head.
    near(nodded(nod, false, [0.5, 0.6]), nod)
  }
})

test('glasses are as far across as the eyes are painted, and lean as they do', () => {
  const { motion, manifest } = made()
  motion.update(standingPose(), 0)
  const { drawing: { center: [cx, cy], distance, offsetX } } = manifest
  const { ornament } = manifest.parts.find(p => p.name === 'pin')!
  // On a seat that faces the viewer, 30 to either side of it.
  const worn: VnextOrnament = { ...ornament!, seat: { at: [cx, -200, 60], out: [0, 0, 1], up: [0, 1, 0] } }
  const seen = (p: readonly number[]) => [(p[0]! - cx) * distance / (distance - p[2]!) + cx - offsetX, (-p[1]! - cy) * distance / (distance - p[2]!) + cy] as [number, number]
  const lenses = [[cx - 30, -200, 60], [cx + 30, -200, 60]] as const
  const at = lenses.map(seen)
  const turn = { yaw: 25 * DEG, nod: 0.1, roll: 0.15 }
  const holder = (moved: [number, number][]) => ({ ...painter(manifest), ornaments: [worn.key, 'chain'].map(key => ({ key, at, behind: false, over: null, ears: false, arms: [false, false] as const })), holding: () => ({ turn, ornaments: [worn.key, 'chain'].map(key => ({ key, moved, past: false, fit: true as const })) }) })
  // The eyes painted 50 apart, on a line that falls to the right.
  const to: [number, number][] = [[at[0]![0] + 12, at[0]![1] + 3], [at[0]![0] + 12 + 50 * Math.cos(0.3), at[0]![1] + 3 + 50 * Math.sin(0.3)]]
  const hold = headHold(motion.trunk, manifest.drawing, holder(to.map(([x, y], i) => [x - at[i]![0], y - at[i]![1]])))(worn)!
  const now = lenses.map(p => transform(hold, ...p as [number, number, number]))
  // Each is before its eye.
  now.map(seen).forEach((lens, i) => assert.ok(Math.hypot(lens[0] - to[i]![0], lens[1] - to[i]![1]) < 0.5, `${lens} not ${to[i]}`))
  // It is turned no further than the head for that, and is as high as ever: only narrower.
  assert.ok(Math.abs(Math.asin((now[0]![2] - now[1]![2]) / 60) - 25 * DEG) < 0.01)
  const up = [0, 1, 2].map(r => hold[r * 4 + 1]!)
  assert.ok(Math.abs(Math.hypot(...up) - 1) < 0.01, `${up}`)
  // The hair over it is asked for at the place it was drawn at.
  const over = new Float32Array(4)
  overDrawing(hold, Float32Array.from(now.flat()), manifest.drawing, over)
  at.forEach(([x, y], i) => assert.ok(Math.hypot(over[i * 2]! - x, over[i * 2 + 1]! - y) < 0.01))
  // What swings from it is stiff, and stays where it is fixed to it; what does not swing is as it is.
  const hung = (moves: [number, number][], more: Partial<VnextOrnament> = {}) => headHold(motion.trunk, manifest.drawing, holder(moves))({ ...worn, key: 'chain', from: worn.key, ...more })!
  const moves = to.map(([x, y], i): [number, number] => [x - at[i]![0], y - at[i]![1]])
  const pin: [number, number, number] = [cx + 85, -204, 30]
  const { swing } = manifest.parts.find(p => p.name === 'drop')!.ornament!
  const chain = hung(moves, { swing: { ...swing!, joints: [pin, [cx + 85, -260, 30]] } })
  for (const c of [0, 1, 2]) assert.ok(Math.abs(Math.hypot(chain[c]!, chain[4 + c]!, chain[8 + c]!) - 1) < 1e-9)
  transform(chain, ...pin).forEach((v, c) => assert.ok(Math.abs(v - transform(hold, ...pin)[c]!) < 1e-9))
  hung(moves).forEach((v, i) => assert.ok(Math.abs(v - hold[i]!) < 1e-9))
  // It is nodded as far as what it hangs from, which alone tells how far.
  const nodding = { ...holder(moves), holding: () => ({ turn: { yaw: 25 * DEG, nod: -HEAD_NOD_RADIANS, roll: 0 }, ornaments: [{ key: worn.key, moved: moves, past: false, fit: true }] }) }
  const glasses = { ...worn, nods: [0.5, 0.6] as [number, number] }
  const nodded = headHold(motion.trunk, manifest.drawing, nodding, [{ ornament: glasses, middle: [0, 0, 0], rests: null }])
  const [frame, hanging] = [nodded(glasses)!, nodded({ ...worn, key: 'chain', from: worn.key, swing: { ...swing!, joints: [pin, [cx + 85, -260, 30]] } })!]
  transform(hanging, ...pin).forEach((v, c) => assert.ok(Math.abs(v - transform(frame, ...pin)[c]!) < 1e-9))
  // Eyes told to be nowhere near where they can be do not crush it, nor pull it out.
  const wide = (apart: number) => {
    const m = hung([[0, 0], [apart - (at[1]![0] - at[0]![0]), 0]])
    return Math.hypot(m[0]!, m[4]!) / Math.cos(25 * DEG)
  }
  assert.ok(Math.abs(wide(1) - 1 / 1.4) < 0.01 && Math.abs(wide(400) - 1.4) < 0.01, `${wide(1)} ${wide(400)}`)
})

test('glasses told where their arms lie on the ears stand as upright as the head, and have them there', () => {
  const { motion, manifest } = made()
  motion.update(standingPose(), 0)
  const { drawing: { center: [cx, cy], distance, offsetX } } = manifest
  const seen = (p: readonly number[]): [number, number] => [(p[0]! - cx) * distance / (distance - p[2]!) + cx - offsetX, (-p[1]! - cy) * distance / (distance - p[2]!) + cy]
  const { ornament } = manifest.parts.find(p => p.name === 'pin')!
  const ends = [[cx - 80, -190, -40], [cx + 80, -195, -40]] as [number, number, number][]
  const eyes = [[cx - 30, -200, 60], [cx + 30, -200, 60]].map(seen)
  const rests = ends.map(seen) as [[number, number], [number, number]]
  const worn: VnextOrnament = { ...ornament!, box: [eyes[0]![0] - 50, 180, eyes[1]![0] + 50, 220], seat: { at: [cx, -200, 60], out: [0, 0, 1], up: [0, 1, 0] }, armRests: rests.map((rest, i) => [...rest, ends[i]![2]]) as VnextOrnament['armRests'] }
  const held = (turn: { yaw: number, nod: number, roll: number }, moved: [number, number][], gone?: ([number, number] | null)[]) => ({ ...painter(manifest), ornaments: [{ key: worn.key, at: eyes, rests, behind: false, over: null, ears: false, arms: [false, false] as const }, { key: 'chain', at: [eyes[0]!], behind: false, over: null, ears: false, arms: [false, false] as const }], holding: () => ({ turn, ornaments: [{ key: worn.key, moved, past: false, fit: true as const, ...(gone && { rests: gone as [[number, number] | null, [number, number] | null] }) }, { key: 'chain', moved: [[0, 0]] as [number, number][], past: false }] }) })
  // An arm is all that is as far to the side as its end, and starts 10 behind the seat.
  const arm = ([x, , z]: readonly number[]) => Math.abs(x! - cx) < 70 ? 0 : Math.sign(x! - cx) * Math.min(1, Math.max(0, (50 - z!) / 90))
  const on = { ornament: worn, middle: worn.seat.at, rests: { shares: new Float32Array(0), at: arm } }
  const { swing } = manifest.parts.find(p => p.name === 'drop')!.ornament!
  const chainAt = (joint: [number, number, number]): VnextOrnament => ({ ...ornament!, seat: worn.seat, key: 'chain', from: worn.key, swing: { ...swing!, joints: [joint, [joint[0], joint[1] - 50, joint[2]]] } })
  for (const turn of [{ yaw: 0.5, nod: 0.2, roll: 0 }, { yaw: -0.5, nod: 0.2, roll: 0.3 }, { yaw: 0.3, nod: -0.2, roll: -0.2 }]) {
    const moved: [number, number][] = [[12, 3], [2, 9]]
    // Both ears taken further from the face than the lenses would have the arms.
    const gone: [number, number][] = [[-60, 25], [60, -14]]
    const hold = headHold(motion.trunk, manifest.drawing, held(turn, moved, gone))
    const m = hold(worn)!
    assert.ok(Math.abs(Math.atan2(-m[1]!, m[5]!) - turn.roll) < 1e-9, 'as upright as the head')
    eyes.forEach((eye, i) => {
      const lens = seen(transform(m, ...[[cx - 30, -200, 60], [cx + 30, -200, 60]][i] as [number, number, number]))
      assert.ok(Math.hypot(lens[0] - eye[0] - moved[i]![0], lens[1] - eye[1] - moved[i]![1]) < 0.8, `${lens}`)
    })
    ends.forEach((end, i) => {
      const [x, y, z] = transform(m, ...end)
      const lies = seen([x + m.arms![i]![0], y + m.arms![i]![1], z])
      assert.ok(Math.hypot(lies[0] - rests[i]![0] - gone[i]![0], lies[1] - rests[i]![1] - gone[i]![1]) < 1e-6, `${lies}`)
      // What hangs there hangs there still, and what hangs from the lenses goes as those do.
      const chain = headHold(motion.trunk, manifest.drawing, held(turn, moved, gone), [on])(chainAt(end))!
      transform(chain, ...end).forEach((v, c) => assert.ok(Math.abs(v - [x + m.arms![i]![0], y + m.arms![i]![1], z][c]!) < 1e-6))
    })
    // Fixed to a rim it goes as that does, however far back; half way along an arm half as far with it, whether it swings or not.
    for (const [place, share] of [[[cx + 50, -200, 40], 0], [[cx + 80, -200, 5], 0.5]] as [[number, number, number], number][]) {
      const to = transform(m, ...place).map((v, c) => v + (m.arms![1]![c] ?? 0) * share)
      const charm: VnextOrnament = { ...ornament!, seat: worn.seat, key: 'chain', from: worn.key }
      for (const [hung, middle] of [[chainAt(place), worn.seat.at], [charm, place]] as const) {
        const taken = headHold(motion.trunk, manifest.drawing, held(turn, moved, gone), [on, { ornament: hung, middle, rests: null }])(hung)!
        transform(taken, ...place).forEach((v, c) => assert.ok(Math.abs(v - to[c]!) < 1e-6, `${share}: ${v} not ${to[c]}`))
        assert.equal(taken.arms, undefined)
      }
    }
    // The hair over an arm is asked for at the place that was drawn at.
    const place = new Float32Array(2)
    const [x, y, z] = transform(m, ...ends[0]!)
    overDrawing(m, Float32Array.of(x + m.arms![0]![0], y + m.arms![0]![1], z), manifest.drawing, place, Float32Array.of(-1))
    assert.ok(Math.hypot(place[0]! - rests[0]![0], place[1]! - rests[0]![1]) < 0.01)
    // One that lies on no ear goes on back as the lenses have it, and so do both where the head tells of none.
    assert.equal(headHold(motion.trunk, manifest.drawing, held(turn, moved, [null, gone[1]!]))(worn)!.arms![0], null)
    assert.equal(headHold(motion.trunk, manifest.drawing, held(turn, moved))(worn)!.arms, undefined)
  }
  // Where the ear stays nearer the face than that, the end goes on behind it, but no further than so much.
  const { arms } = headHold(motion.trunk, manifest.drawing, held({ yaw: 0, nod: 0, roll: 0 }, [[0, 0], [0, 0]], [[2, 0], [-40, 0]]))(worn)!
  assert.ok(Math.abs(arms![0]![0]) < 1e-9)
  const all = headHold(motion.trunk, manifest.drawing, held({ yaw: 0, nod: 0, roll: 0 }, [[0, 0], [0, 0]], [[0, 0], [40, 0]]))(worn)!.arms![1]![0]
  assert.ok(Math.abs(-arms![1]![0] - (all - 0.035 * (worn.box[2] - worn.box[0]))) < 1e-6)
})

test('what hangs on the head is over the place of the drawing it would be over with the head as drawn', () => {
  const { motion, manifest, of } = made()
  const { drawing } = manifest
  const { center: [cx, cy], distance, offsetX } = drawing
  const { ornament } = manifest.parts.find(p => p.name === 'pin')!
  const { at } = ornament!.seat
  // As near as its seat, before it, and behind it.
  const places = [[0, 0, 0], [14, 0, 0], [0, -14, 12], [-12, 12, -9], [3, -30, 25]].map(by => at.map((v, z) => v + by[z]!))
  const over = new Float32Array(places.length * 2)
  for (const turn of [{ yaw: 0, nod: 0, roll: 0 }, { yaw: 0.5, nod: -0.2, roll: 0.3 }, { yaw: -1.2, nod: 0.2, roll: -0.4 }, { yaw: Math.PI / 2, nod: 0, roll: 0 }]) {
    motion.update(standingPose(), 0)
    const hold = headHold(motion.trunk, drawing, painter(manifest, turn, [9, -4]))(ornament!)!
    overDrawing(hold, Float32Array.from(places.flatMap(([x, y, z]) => transform(hold, x!, y!, z!))), drawing, over)
    places.forEach(([x, y, z], i) => {
      const near = distance / (distance - z!)
      const drawn = [(x! - cx) * near + cx - offsetX, (-y! - cy) * near + cy]
      assert.ok(Math.hypot(over[i * 2]! - drawn[0]!, over[i * 2 + 1]! - drawn[1]!) < 0.01, JSON.stringify([turn, i]))
    })
  }
  // As drawn that is where its picture is.
  motion.update(standingPose(), 0)
  const { points, ornament: shown, surface } = of('pin')
  const all = new Float32Array(points.length / 3 * 2)
  overDrawing(shown!.hold, points, drawing, all)
  all.forEach((v, i) => assert.ok(Math.abs(v - surface.drawn[(i >> 1) * 3 + i % 2]!) < 0.6))
})

test('one that a painted head does not hold is not shown', () => {
  const { motion, of, offDrawing } = made()
  motion.update(standingPose(), 0, () => headHold(motion.trunk, motion.manifest.drawing, painter(motion.manifest, undefined, undefined, ['clasp'])))
  assert.deepEqual(['pin', 'drop', 'clasp'].map(name => of(name).ornament!.shown), [false, false, true])
  const loose = motion.looseState()
  assert.deepEqual(loose.ornaments, [[]])
  // The head shows painted whichever of a pin and its drop it does not hold; the other is there all the same, in its place.
  for (const [keys, shown] of [[['pin'], [true, false]], [['drop'], [false, true]]] as const) {
    motion.settle()
    motion.update(standingPose(), 0, () => headHold(motion.trunk, motion.manifest.drawing, painter(motion.manifest, undefined, undefined, [...keys])))
    assert.deepEqual(['pin', 'drop'].map(name => of(name).ornament!.shown), shown)
    assert.ok(offDrawing(keys[0]) < 1.5)
  }
  assert.ok(motion.fits(loose))
  motion.update(standingPose(), 0)
  assert.ok(of('pin').ornament!.shown && of('drop').ornament!.shown)
})

test('what hangs from an ornament the head holds goes with that one', () => {
  const held = [{ key: 'pin' }, { key: 'drop' }]
  assert.equal(holderOf(held, { key: 'drop', from: 'pin' }), 0)
  assert.equal(holderOf(held, { key: 'drop', from: 'bow' }), 1)
  assert.equal(holderOf(held, { key: 'pin' }), 0)
  assert.equal(holderOf(held, { key: 'clasp', from: 'pin' }), -1)
})
