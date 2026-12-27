// The shared arm: every figure's arms are posed in its measure, the wrist at the origin, the elbow at ELBOW and the
// shoulder 500 further up, and set on the figure's own shoulder afterwards. Skin, sleeves and bands round an arm are
// all turned by the same bones; the hand's fingers are in hand.ts.

import type { VnextArm, VnextManifest, VnextSide } from './format'
import type { Affine, Frame, Vec3 } from './math'
import type { VnextArmPose } from './pose'
import { clamp, compose, cross, DEG, identity, inOrder, rotate, rotation, smoothstep, transform, unit } from './math'

const ELBOW: Vec3 = [5, -429, 0]
const UPPER_ARM = 500
/** How the shared arm hangs. */
const HANG = { elbow: [0.1225, 0.9925] as const, forearmZ: -6.6, twist: 38 }
const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const ORIGIN: Vec3 = [0, 0, 0]
/** The forearm's own axis, from the elbow to the wrist: a hand turns about it. */
const FOREARM_AXIS = unit([-ELBOW[0], -ELBOW[1], -ELBOW[2]])
/** How far each side of the elbow the bend is spread. */
const BEND_REACH = 52

/** An arm's pose worked out for one figure's arm: what its bones are turned by. */
export interface ResolvedArm {
  elbow: Vec3
  forearm: Vec3
  /** The hand's turn about the forearm; and that of what is worn on the arm, which was drawn with the hand hanging. */
  twist: number
  wornTwist: number
  wrist: [number, number]
  fingers: readonly (readonly number[])[]
  /** 1 while the arm hangs as it was drawn, 0 once it is well away from that. */
  near: number
}

/**
 * The pose on this figure's arm. Near hanging, the arm goes to exactly where it was drawn: its own upper arm's and
 * forearm's slant, its own wrist's bend and the hand turned as its own.
 */
export function resolveArm(manifest: VnextManifest, side: VnextSide, pose: Readonly<VnextArmPose>): ResolvedArm {
  const arm = manifest.arms[side]
  const [sx, sy] = [arm.shoulder[0] - manifest.drawing.offsetX, -arm.shoulder[1]]
  const upperSlant = Math.atan2(sx - arm.elbow[0], arm.elbow[1] - sy)
  const foreSlant = Math.atan2(arm.elbow[0] - arm.wrist[0], arm.wrist[1] - arm.elbow[1])
  let elbow = unit(pose.elbow)
  const away = Math.acos(clamp(elbow[0] * HANG.elbow[0] + elbow[1] * HANG.elbow[1], -1, 1)) / DEG
  const near = (1 - smoothstep(4, 45, away)) * (1 - smoothstep(5, 60, Math.abs(180 - pose.forearm[0])))
  elbow = rotate(elbow, ORIGIN, Z, -(upperSlant - Math.asin(HANG.elbow[0])) * near)
  return {
    elbow,
    forearm: [pose.forearm[0], pose.forearm[1], pose.forearm[2] + (-foreSlant / DEG - HANG.forearmZ) * near],
    twist: pose.twist + near * (arm.hang - HANG.twist),
    wornTwist: pose.twist - HANG.twist,
    wrist: [pose.wrist[0] + near * arm.lean[0], pose.wrist[1] + near * arm.lean[1]],
    fingers: pose.fingers,
    near,
  }
}

/** An arm's turn at one height: before the elbow's bend, how far its point stands out, and the bend and after; and how far along each is there. */
interface BoneTurn { before: Affine, bulge: number, after: Affine, twisted: number, wrist: number, bent: number }

/** Numbers to a height in an ArmBones' table: the turn before the bend, the elbow's bulge, the turn of the bend and after. */
const ROW = 25
/** Heights between a table's rows; between two it is read on the line. */
const ROW_STEP = 2

/**
 * The turn of an arm's bones along its length, for a whole mesh at a time. The skin and what is worn (`worn`) twist
 * from how they were drawn; the hand (`hand`) also bends at the wrist.
 */
export class ArmBones {
  private readonly axis: Vec3
  private readonly angle: number
  private readonly last: Affine
  private readonly bulgeX: number
  private readonly bulgeZ: number
  private from = 0
  private rows = 0
  private table = new Float64Array(0)
  /** The table read at one height: a whole ring lies at the same. */
  private readonly here = new Float64Array(ROW)
  private hereAt = Number.NaN
  /** Each row's run of rows that are all turned the same, but for the bulge, or −1 where the next is turned otherwise; and the run `here` is of. */
  private runs = new Int32Array(0)
  private hereRun = -1

  constructor(private readonly pose: ResolvedArm, private readonly what: 'worn' | 'hand') {
    const [x, y, z] = pose.forearm
    let v = rotate(pose.elbow, ORIGIN, Z, -z * DEG)
    v = rotate(v, ORIGIN, Y, -y * DEG)
    v = rotate(v, ORIGIN, X, -x * DEG)
    const k = cross([0, -1, 0], v)
    this.axis = unit(k)
    this.angle = Math.atan2(Math.hypot(...k), -v[1])
    this.bulgeX = -this.axis[2]
    this.bulgeZ = this.axis[0]
    const place = identity()
    place[3] = -ELBOW[0] - UPPER_ARM * pose.elbow[0]
    place[7] = -ELBOW[1] - UPPER_ARM * pose.elbow[1]
    place[11] = -UPPER_ARM * pose.elbow[2]
    this.last = inOrder(rotation(ELBOW, X, x * DEG), rotation(ELBOW, Y, y * DEG), rotation(ELBOW, Z, z * DEG), place)
  }

  /** The bones' turn at one height of the arm; `near` is that at another, whose parts are taken where they are the same. */
  private at(y: number, near?: BoneTurn): BoneTurn {
    const twisted = smoothstep(-420, -30, y)
    const wrist = this.what === 'hand' ? smoothstep(-30, 26, y) : 0
    const bent = 1 - smoothstep(ELBOW[1] - BEND_REACH, ELBOW[1] + BEND_REACH, y)
    let before = near?.before
    if (!before || near!.twisted !== twisted || near!.wrist !== wrist) {
      before = rotation(ORIGIN, FOREARM_AXIS, (this.what === 'worn' ? this.pose.wornTwist : this.pose.twist) * DEG * twisted)
      if (this.what === 'hand') before = inOrder(rotation(ORIGIN, X, this.pose.wrist[0] * DEG * wrist), rotation(ORIGIN, Z, this.pose.wrist[1] * DEG * wrist), before)
    }
    return {
      twisted,
      wrist,
      bent,
      before,
      // The elbow's point stands out as it bends.
      bulge: Math.exp(-(((y - ELBOW[1]) / 27) ** 2)) * 27 * Math.sin(this.angle / 2),
      after: near?.bent === bent ? near.after : compose(this.last, rotation(ELBOW, this.axis, this.angle * bent)),
    }
  }

  /** One point of the arm, turned. */
  point(x: number, y: number, z: number): Vec3 {
    const { before, bulge, after } = this.at(y)
    const p = transform(before, x, y, z)
    const h = Math.max(0, ((p[0] - ELBOW[0]) * this.bulgeX + p[2] * this.bulgeZ) / 45)
    return transform(after, p[0] + this.bulgeX * bulge * h * h, p[1], p[2] + this.bulgeZ * bulge * h * h)
  }

  /** How the bone lies at a height of the arm. */
  frame(y: number): Frame {
    const o = this.point(0, y, 0)
    const along = (x: number, up: number, z: number): Vec3 => {
      const p = this.point(x, y + up, z)
      return [(p[0] - o[0]) / 50, (p[1] - o[1]) / 50, (p[2] - o[2]) / 50]
    }
    return [along(50, 0, 0), along(0, 50, 0), along(0, 0, 50)]
  }

  /** Works the turns out for heights `low`…`high`, for apply(). */
  prepare(low: number, high: number): this {
    this.from = Math.floor(low)
    this.rows = Math.ceil((high - this.from) / ROW_STEP) + 2
    this.table = new Float64Array(this.rows * ROW)
    this.runs = new Int32Array(this.rows).fill(-1)
    let turn: BoneTurn | undefined
    for (let r = 0, run = 0; r < this.rows; r++) {
      const last = turn
      turn = this.at(this.from + r * ROW_STEP, last)
      if (last && turn.before === last.before && turn.after === last.after) this.runs[r - 1] = run
      else run++
      this.table.set(turn.before, r * ROW)
      this.table[r * ROW + 12] = turn.bulge
      this.table.set(turn.after, r * ROW + 13)
    }
    return this
  }

  private read(y: number): void {
    this.hereAt = y
    const { table, here } = this
    const at = Math.min(this.rows - 1 - 1e-6, Math.max(0, (y - this.from) / ROW_STEP))
    const row = Math.floor(at)
    const a = row * ROW
    const run = this.runs[row]!
    if (run >= 0 && run === this.hereRun) {
      here[12] = table[a + 12]! + (table[a + ROW + 12]! - table[a + 12]!) * (at - row)
      return
    }
    this.hereRun = run
    for (let i = 0; i < ROW; i++) here[i] = table[a + i]! + (table[a + ROW + i]! - table[a + i]!) * (at - row)
  }

  /** Turns the point at `out[o]` by the bones at height `y`, which is where it lay on the arm before its finger bent. */
  apply(out: Float32Array, o: number, y: number): void {
    if (y !== this.hereAt) this.read(y)
    const m = this.here
    const x = out[o]!
    const v = out[o + 1]!
    const z = out[o + 2]!
    let px = m[0]! * x + m[1]! * v + m[2]! * z + m[3]!
    const py = m[4]! * x + m[5]! * v + m[6]! * z + m[7]!
    let pz = m[8]! * x + m[9]! * v + m[10]! * z + m[11]!
    const h = ((px - ELBOW[0]) * this.bulgeX + pz * this.bulgeZ) / 45
    if (h > 0) {
      const far = m[12]! * h * h
      px += this.bulgeX * far
      pz += this.bulgeZ * far
    }
    out[o] = m[13]! * px + m[14]! * py + m[15]! * pz + m[16]!
    out[o + 1] = m[17]! * px + m[18]! * py + m[19]! * pz + m[20]!
    out[o + 2] = m[21]! * px + m[22]! * py + m[23]! * pz + m[24]!
  }
}

/** From the shared arm's space to the figure's, before the trunk carries it. */
export function armPlacement(manifest: VnextManifest, side: VnextSide): Affine {
  const arm: VnextArm = manifest.arms[side]
  const middle = manifest.drawing.center[0]
  const mirror = side === 0 ? 1 : -1
  return Float64Array.of(
    mirror * arm.scale, 0, 0, middle + mirror * (arm.shoulder[0] - middle),
    0, arm.scale, 0, arm.shoulder[1],
    0, 0, arm.scale, arm.shoulder[2],
  )
}
