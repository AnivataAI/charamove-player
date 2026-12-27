// How the trunk carries what is on it, skin and clothes alike: it turns, leans and breathes about the hips, and the
// head turns on the neck. Heights are told by the drawing's own landmarks: `level` turns a height of this drawing into
// the height of the figure the numbers below were set on, so that they hold for every figure.

import type { VnextManifest } from './format'
import type { Affine, Vec3 } from './math'
import type { VnextPose } from './pose'
import { DEG, inOrder, onLine, rotation, smoothstep } from './math'

/** The landmarks' heights on the figure the numbers were set on: 364 above the chin's own, then chin … foot of the drawing. */
const LEVELS = [0, 364, 420, 550, 780, 1008, 1536]

/** Heights the trunk's motion is worked out at, so many drawing pixels apart; between two it is read on the line. */
const TABLE_FROM = -200
const TABLE_STEP = 4
/** How far below the drawing the table goes on. */
const TABLE_BELOW = 400
/** Twelve numbers of the turn, then two of the breath: how much of it reaches here, and how far that lifts. */
const TABLE_WIDTH = 14

export type HeadHold = 'neck' | 'hair'

export class TrunkMotion {
  /** The figure x of the figure's middle. */
  readonly middle: number
  private readonly heights: number[]
  private readonly hip: number
  private readonly chin: number
  private readonly rows: number
  private readonly table: Float64Array
  /** The table read at one height: whole rows of a mesh lie at the same. */
  private readonly here = new Float64Array(TABLE_WIDTH)
  private hereAt = Number.NaN
  private pose!: Readonly<VnextPose>
  private headTurn!: Affine

  constructor(private readonly manifest: VnextManifest) {
    const { chin, collar, shoulder, armpit, waist } = manifest.landmarks
    this.heights = [chin - 364, chin, collar, shoulder, armpit, waist, manifest.drawing.height]
    this.middle = manifest.drawing.center[0]
    this.hip = -(waist + 7)
    this.chin = chin
    this.rows = Math.ceil((manifest.drawing.height + TABLE_BELOW - TABLE_FROM) / TABLE_STEP) + 1
    this.table = new Float64Array(this.rows * TABLE_WIDTH)
  }

  /** A height of this drawing as a height of the figure the numbers were set on. */
  level(drawingY: number): number {
    return onLine(this.heights, LEVELS, drawingY)
  }

  /** How much of the trunk's yaw is taken at a level: all of it at the shoulders, a third below the hips. */
  yawShare(level: number): number {
    return 0.34 + 0.66 * (1 - smoothstep(600, 1330, level))
  }

  /** How much of the head's own turn a height takes: skin of the neck, or hair that hangs behind it. */
  headShare(drawingY: number, hold: HeadHold): number {
    const level = this.level(drawingY)
    return hold === 'neck' ? 0.8 * (1 - smoothstep(345, 425, level)) : 1 - smoothstep(290, 430, level)
  }

  /** The turn and breath at one level. */
  private at(level: number): { turn: Affine, breath: number, lift: number } {
    const { yaw, side, forward, breath } = this.pose
    const up = 1 - smoothstep(700, 1080, level)
    const hip: Vec3 = [this.middle, this.hip, 0]
    return {
      turn: inOrder(
        rotation(hip, [0, 0, 1], side * DEG * up),
        rotation(hip, [1, 0, 0], forward * DEG * up),
        rotation([this.middle, 0, 0], [0, 1, 0], yaw * this.yawShare(level) * DEG),
      ),
      breath: breath * Math.exp(-(((level - 640) / 170) ** 2)),
      lift: 3 * (1 - smoothstep(520, 900, level)),
    }
  }

  /** Takes the frame's pose; every point asked for after is carried by it. */
  setPose(pose: Readonly<VnextPose>): void {
    this.pose = pose
    this.hereAt = Number.NaN
    for (let row = 0, o = 0; row < this.rows; row++, o += TABLE_WIDTH) {
      const { turn, breath, lift } = this.at(this.level(TABLE_FROM + row * TABLE_STEP))
      this.table.set(turn, o)
      this.table[o + 12] = breath
      this.table[o + 13] = lift
    }
    const pivot: Vec3 = [this.middle, -(this.chin + 30), 10]
    this.headTurn = inOrder(
      rotation(pivot, [0, 0, 1], pose.head.roll * DEG),
      rotation(pivot, [1, 0, 0], pose.head.nod * DEG),
      rotation(pivot, [0, 1, 0], pose.head.yaw * DEG),
    )
  }

  private read(drawingY: number): void {
    this.hereAt = drawingY
    const { table, here } = this
    const y = Math.min(this.rows - 1 - 1e-6, Math.max(0, (drawingY - TABLE_FROM) / TABLE_STEP))
    const row = Math.floor(y)
    const a = row * TABLE_WIDTH
    for (let i = 0; i < TABLE_WIDTH; i++) here[i] = table[a + i]! + (table[a + TABLE_WIDTH + i]! - table[a + i]!) * (y - row)
  }

  /** Carries the point at `out[o]` where it lies, by the trunk at its own height. */
  carry(out: Float32Array | Float64Array, o: number): void {
    let x = out[o]!
    let y = out[o + 1]!
    let z = out[o + 2]!
    if (-y !== this.hereAt) this.read(-y)
    const m = this.here
    const breath = m[12]!
    if (breath !== 0) {
      z += breath * 7 * (z > 0 ? Math.min(1, z / 70 + 0.1) : 0.2 * 0.1)
      x += breath * (x - this.middle) * 0.012
      y += breath * m[13]!
    }
    out[o] = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!
    out[o + 1] = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!
    out[o + 2] = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!
  }

  /** What carries every point as the trunk is carried at one level: an arm goes with the shoulder. */
  carrierAt(level: number): (out: Float32Array | Float64Array, o: number, before?: Affine) => void {
    const { turn, breath, lift } = this.at(level)
    return (out, o, before) => {
      let x = out[o]!
      let y = out[o + 1]!
      let z = out[o + 2]!
      if (before) {
        const px = x
        const py = y
        const pz = z
        x = before[0]! * px + before[1]! * py + before[2]! * pz + before[3]!
        y = before[4]! * px + before[5]! * py + before[6]! * pz + before[7]!
        z = before[8]! * px + before[9]! * py + before[10]! * pz + before[11]!
      }
      z += breath * 7 * (z > 0 ? Math.min(1, z / 70 + 0.1) : 0.2 * 0.1)
      x += breath * (x - this.middle) * 0.012
      y += breath * lift
      out[o] = turn[0]! * x + turn[1]! * y + turn[2]! * z + turn[3]!
      out[o + 1] = turn[4]! * x + turn[5]! * y + turn[6]! * z + turn[7]!
      out[o + 2] = turn[8]! * x + turn[9]! * y + turn[10]! * z + turn[11]!
    }
  }

  /** Turns the point at `out[o]` with the head, `share` of the way, before the trunk carries it. */
  turnHead(out: Float32Array | Float64Array, o: number, share: number): void {
    const m = this.headTurn
    const x = out[o]!
    const y = out[o + 1]!
    const z = out[o + 2]!
    out[o] = x + (m[0]! * x + m[1]! * y + m[2]! * z + m[3]! - x) * share
    out[o + 1] = y + (m[4]! * x + m[5]! * y + m[6]! * z + m[7]! - y) * share
    out[o + 2] = z + (m[8]! * x + m[9]! * y + m[10]! * z + m[11]! - z) * share
  }

  /** How far in front of the trunk's middle its surface lies, at a figure x and a drawing y. */
  surface(x: number, drawingY: number): number {
    const { trunk, lower } = this.manifest.outline
    const rows = drawingY < this.manifest.landmarks.waist ? trunk : lower
    let i = 1
    let high = rows.length - 1
    while (i < high) {
      const half = (i + high) >> 1
      if (drawingY > rows[half]![0]) i = half + 1
      else high = half
    }
    const a = rows[i - 1]!
    const b = rows[i]!
    const t = Math.max(0, Math.min(1, (drawingY - a[0]) / (b[0] - a[0])))
    const left = a[1] + (b[1] - a[1]) * t + this.manifest.drawing.offsetX
    const right = a[2] + (b[2] - a[2]) * t + this.manifest.drawing.offsetX
    const across = Math.min(1, Math.abs(x - (left + right) / 2) / Math.max(1, (right - left) / 2))
    return (a[3] + (b[3] - a[3]) * t) * Math.sqrt(Math.max(0, 1 - across ** 2.3))
  }

  /** The trunk's yaw at a figure y, radians. */
  yawAt(figureY: number): number {
    return this.pose.yaw * this.yawShare(this.level(-figureY)) * DEG
  }
}
