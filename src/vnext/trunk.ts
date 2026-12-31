// How the trunk carries what is on it, skin and clothes alike: it turns, leans and breathes about the hips, and the
// head turns on the neck. Heights are told by the drawing's own landmarks: `level` turns a height of this drawing into
// the height of the figure the numbers below were set on, so that they hold for every figure.

import type { VnextManifest } from './format'
import type { Affine, Vec3 } from './math'
import type { VnextPose } from './pose'
import { rideOf } from './legs'
import { DEG, identity, inOrder, onLine, rotation, smoothstep } from './math'

/** The landmarks' heights on the figure the numbers were set on: 364 above the chin's own, then chin … foot of the drawing. */
const LEVELS = [0, 364, 420, 550, 780, 1008, 1536]

/** Heights the trunk's motion is worked out at, so many drawing pixels apart; between two it is read on the line. */
export const TABLE_FROM = -200
export const TABLE_STEP = 4
/** How far below the drawing the table goes on. */
const TABLE_BELOW = 400
/** Twelve numbers of the turn, then two of the breath: how much of it reaches here, and how far that lifts. */
const TABLE_WIDTH = 14
/** Numbers to a height that sharesAt() gives. */
const SHARES = 5
/** The level of the hips, whose yaw everything below takes too on a figure with legs. */
const HIPS_LEVEL = 1008

export type HeadHold = 'neck' | 'hair'

/** The points of a mesh by which two rows of the table each lies between, for carryRows(). */
export interface Rows {
  /** Where each point is in the mesh, all of one row after all of the one above. */
  order: Uint32Array
  /** How far it lies on from its row to the next, in that order. */
  on: Float64Array
  /** The rows there are any in, and from where on in the order, and up to where. */
  rows: readonly (readonly [number, number, number])[]
}

export class TrunkMotion {
  /** The figure x of the figure's middle. */
  readonly middle: number
  private readonly heights: number[]
  private readonly hip: number
  private readonly chin: number
  private readonly rows: number
  private readonly table: Float64Array
  /** What the table is made from at each of its rows: how much of the lean, and of the yaw, is taken there, how much of the breath and how far that lifts, and how much of the hips' lean. */
  private readonly shares: Float64Array
  /** For each row whether the turn is the same at the next. */
  private readonly flat: Uint8Array
  /** The table read at one height: whole rows of a mesh lie at the same. */
  private readonly here = new Float64Array(TABLE_WIDTH)
  private hereAt = Number.NaN
  private pose!: Readonly<VnextPose>
  private headTurn!: Affine
  /** The figure x of the face's middle, and how far from it the head is round: beyond lies the flat of its sides. */
  private face: readonly [number, number] | null = null
  /** What the hips do to a height that takes so much of their lean; null without legs. */
  private readonly ride: ReturnType<typeof rideOf>
  /** The whole figure's turn about its middle: its cosine and sine. Nothing here takes part in it; it is done last. */
  readonly whole: [number, number] = [1, 0]

  constructor(private readonly manifest: VnextManifest) {
    const { chin, collar, shoulder, armpit, waist } = manifest.landmarks
    this.heights = [chin - 364, chin, collar, shoulder, armpit, waist, manifest.drawing.height]
    this.middle = manifest.drawing.center[0]
    this.hip = -(waist + 7)
    this.chin = chin
    this.ride = rideOf(manifest)
    this.rows = Math.ceil((manifest.drawing.height + TABLE_BELOW - TABLE_FROM) / TABLE_STEP) + 1
    this.table = new Float64Array(this.rows * TABLE_WIDTH)
    this.shares = Float64Array.from(Array.from({ length: this.rows }, (_, row) => this.sharesAt(this.level(TABLE_FROM + row * TABLE_STEP))).flat())
    this.flat = Uint8Array.from({ length: this.rows }, (_, row) => Number([0, 1, 4].every(i => this.shares[row * SHARES + i] === this.shares[(row + 1) * SHARES + i])))
  }

  /** A height of this drawing as a height of the figure the numbers were set on. */
  level(drawingY: number): number {
    return onLine(this.heights, LEVELS, drawingY)
  }

  /** How much of the trunk's yaw is taken at a level: all of it at the shoulders, a third below the hips. */
  yawShare(level: number): number {
    return 0.34 + 0.66 * (1 - smoothstep(600, 1330, level))
  }

  /** How much of the head's own turn is taken at a height, and for hair at a figure x: skin of the neck, or hair that hangs behind it. */
  headShare(drawingY: number, hold: HeadHold, x = Number.NaN): number {
    const level = this.level(drawingY)
    if (hold === 'neck') return 0.8 * (1 - smoothstep(345, 425, level))
    const loose = 1 - smoothstep(290, 430, level)
    if (!this.face || Number.isNaN(x)) return loose
    const [middle, half] = this.face
    const behind = 1 - smoothstep(0.95 * half, 1.6 * half, Math.abs(x - middle))
    return loose + (1 - smoothstep(340, 400, level) - loose) * behind
  }

  /**
   * Tells how broad the face is, from the head's own mesh as drawn: that is round as far as the face goes. Hair behind
   * the face goes all the way with it down to the chin: what lagged there would come out in front of a jaw that turns away.
   */
  setFace(head: Float32Array): void {
    let from = Infinity
    let to = -Infinity
    for (let o = 0; o < head.length; o += 3) {
      const level = this.level(-head[o + 1]!)
      if (level < 300 || level > 364 || head[o + 2]! <= 0) continue
      from = Math.min(from, head[o]!)
      to = Math.max(to, head[o]!)
    }
    this.face = to > from ? [(from + to) / 2, (to - from) / 2] : null
  }

  /** The hips' own yaw, in degrees, that all above them goes along with. */
  get hipYaw(): number {
    return this.ride ? this.pose.hip.yaw : 0
  }

  /** How much of the trunk's yaw the hips take. */
  get hipsYawShare(): number {
    return this.yawShare(HIPS_LEVEL)
  }

  /** At one level: how much of the lean and of the yaw is taken, how much of the breath reaches there, how far that lifts, and how much of the hips' lean is taken. */
  private sharesAt(level: number): [number, number, number, number, number] {
    const yaw = this.yawShare(level)
    return [1 - smoothstep(700, 1080, level), this.ride ? Math.max(yaw, this.hipsYawShare) : yaw, Math.exp(-(((level - 640) / 170) ** 2)), 3 * (1 - smoothstep(520, 900, level)), smoothstep(640, HIPS_LEVEL, level)]
  }

  private turn(up: number, yawShare: number, hipsLean: number): Affine {
    const { yaw, side, forward } = this.pose
    const hip: Vec3 = [this.middle, this.hip, 0]
    const ridden = this.ride ? [this.ride(this.pose.hip, hipsLean)] : []
    return inOrder(
      rotation(hip, [0, 0, 1], side * DEG * up),
      rotation(hip, [1, 0, 0], forward * DEG * up),
      rotation([this.middle, 0, 0], [0, 1, 0], yaw * yawShare * DEG),
      ...ridden,
    )
  }

  /** Takes the frame's pose; every point asked for after is carried by it. */
  setPose(pose: Readonly<VnextPose>): void {
    this.pose = pose
    this.whole[0] = Math.cos(pose.turn * DEG)
    this.whole[1] = Math.sin(pose.turn * DEG)
    this.hereAt = Number.NaN
    let turn: Affine | null = null
    for (let row = 0, o = 0; row < this.rows; row++, o += TABLE_WIDTH) {
      const at = row * SHARES
      if (row === 0 || !this.flat[row - 1]) turn = this.turn(this.shares[at]!, this.shares[at + 1]!, this.shares[at + 4]!)
      this.table.set(turn!, o)
      this.table[o + 12] = pose.breath * this.shares[at + 2]!
      this.table[o + 13] = this.shares[at + 3]!
    }
    this.setHeadTurn(pose.head)
  }

  /** What `asked` of the head, in degrees, its own neck goes along with. */
  private setHeadTurn({ yaw, nod, roll }: Readonly<VnextPose['head']>): void {
    const pivot: Vec3 = [this.middle, -(this.chin + 30), 10]
    this.headTurn = inOrder(
      rotation(pivot, [0, 0, 1], roll * DEG),
      rotation(pivot, [1, 0, 0], nod * DEG),
      rotation(pivot, [0, 1, 0], yaw * DEG),
    )
  }

  /**
   * After setPose(), for a head that does not go all the way it was `asked` to, in degrees, but only `gone`: the neck is
   * bent by its own turn no further than the head is.
   */
  holdBack(asked: Readonly<VnextPose['head']>, gone: Readonly<VnextPose['head']>): void {
    const { head } = this.pose
    const less = (of: 'yaw' | 'nod' | 'roll') => {
      const over = asked[of] - gone[of]
      return head[of] * over > 0 ? Math.sign(over) * Math.max(0, Math.abs(head[of]) - Math.abs(over)) : head[of]
    }
    this.setHeadTurn({ yaw: less('yaw'), nod: less('nod'), roll: less('roll') })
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

  /** How many heights the table for the card has. */
  get cardRows(): number {
    return this.rows
  }

  /** The table as the card reads it (shaders.ts CARRY): four times four numbers to a height, the turn's three rows and then the breath's two numbers. */
  forCard(out: Float32Array): void {
    for (let row = 0; row < this.rows; row++) {
      for (let i = 0; i < TABLE_WIDTH; i++) out[row * 16 + i] = this.table[row * TABLE_WIDTH + i]!
    }
  }

  /** A height of the drawing as so many rows down the table. */
  private rowAt(drawingY: number): number {
    return Math.min(this.rows - 1 - 1e-6, Math.max(0, (drawingY - TABLE_FROM) / TABLE_STEP))
  }

  /** The points of a mesh, those at `of` alone if that is given, as carryRows() goes through them. */
  rowsOf(points: Float32Array, of: Uint32Array = Uint32Array.from({ length: points.length / 3 }, (_, v) => v * 3)): Rows {
    const order = of.slice().sort((a, b) => Math.floor(this.rowAt(-points[a + 1]!)) - Math.floor(this.rowAt(-points[b + 1]!)) || a - b)
    const at = Array.from(order, o => this.rowAt(-points[o + 1]!))
    const rows: [number, number, number][] = []
    at.forEach((each, i) => {
      const row = Math.floor(each)
      if (rows.at(-1)?.[0] === row) rows.at(-1)![2] = i + 1
      else rows.push([row, i, i + 1])
    })
    return { order, on: Float64Array.from(at, each => each - Math.floor(each)), rows }
  }

  /** carryAll() for a mesh that is as it was when its rows were told, into `out`: the same to the last bit, and far sooner. */
  carryRows({ order, on, rows }: Rows, points: Float32Array, out: Float32Array): void {
    const { table, flat, middle } = this
    for (const [row, from, to] of rows) {
      const a = row * TABLE_WIDTH
      const b = a + TABLE_WIDTH
      const still = flat[row] === 1
      const a0 = table[a]!
      const a1 = table[a + 1]!
      const a2 = table[a + 2]!
      const a3 = table[a + 3]!
      const a4 = table[a + 4]!
      const a5 = table[a + 5]!
      const a6 = table[a + 6]!
      const a7 = table[a + 7]!
      const a8 = table[a + 8]!
      const a9 = table[a + 9]!
      const a10 = table[a + 10]!
      const a11 = table[a + 11]!
      const a12 = table[a + 12]!
      const a13 = table[a + 13]!
      const d0 = table[b]! - a0
      const d1 = table[b + 1]! - a1
      const d2 = table[b + 2]! - a2
      const d3 = table[b + 3]! - a3
      const d4 = table[b + 4]! - a4
      const d5 = table[b + 5]! - a5
      const d6 = table[b + 6]! - a6
      const d7 = table[b + 7]! - a7
      const d8 = table[b + 8]! - a8
      const d9 = table[b + 9]! - a9
      const d10 = table[b + 10]! - a10
      const d11 = table[b + 11]! - a11
      const d12 = table[b + 12]! - a12
      const d13 = table[b + 13]! - a13
      for (let i = from; i < to; i++) {
        const o = order[i]!
        const t = on[i]!
        let x = points[o]!
        let y = points[o + 1]!
        let z = points[o + 2]!
        const breath = a12 + d12 * t
        if (breath !== 0) {
          z += breath * 7 * (z > 0 ? Math.min(1, z / 70 + 0.1) : 0.2 * 0.1)
          x += breath * (x - middle) * 0.012
          y += breath * (a13 + d13 * t)
        }
        if (still) {
          out[o] = a0 * x + a1 * y + a2 * z + a3
          out[o + 1] = a4 * x + a5 * y + a6 * z + a7
          out[o + 2] = a8 * x + a9 * y + a10 * z + a11
          continue
        }
        out[o] = (a0 + d0 * t) * x + (a1 + d1 * t) * y + (a2 + d2 * t) * z + (a3 + d3 * t)
        out[o + 1] = (a4 + d4 * t) * x + (a5 + d5 * t) * y + (a6 + d6 * t) * z + (a7 + d7 * t)
        out[o + 2] = (a8 + d8 * t) * x + (a9 + d9 * t) * y + (a10 + d10 * t) * z + (a11 + d11 * t)
      }
    }
  }

  /** carry() for a whole mesh, whose heights go up and down from one vertex to the next. */
  carryAll(points: Float32Array): void {
    const { table, flat, middle } = this
    for (let o = 0; o < points.length; o += 3) {
      let x = points[o]!
      let y = points[o + 1]!
      let z = points[o + 2]!
      const at = this.rowAt(-y)
      const row = Math.floor(at)
      const t = at - row
      const a = row * TABLE_WIDTH
      const b = a + TABLE_WIDTH
      const breath = table[a + 12]! + (table[b + 12]! - table[a + 12]!) * t
      if (breath !== 0) {
        z += breath * 7 * (z > 0 ? Math.min(1, z / 70 + 0.1) : 0.2 * 0.1)
        x += breath * (x - middle) * 0.012
        y += breath * (table[a + 13]! + (table[b + 13]! - table[a + 13]!) * t)
      }
      if (flat[row]) {
        points[o] = table[a]! * x + table[a + 1]! * y + table[a + 2]! * z + table[a + 3]!
        points[o + 1] = table[a + 4]! * x + table[a + 5]! * y + table[a + 6]! * z + table[a + 7]!
        points[o + 2] = table[a + 8]! * x + table[a + 9]! * y + table[a + 10]! * z + table[a + 11]!
        continue
      }
      points[o] = (table[a]! + (table[b]! - table[a]!) * t) * x + (table[a + 1]! + (table[b + 1]! - table[a + 1]!) * t) * y + (table[a + 2]! + (table[b + 2]! - table[a + 2]!) * t) * z + (table[a + 3]! + (table[b + 3]! - table[a + 3]!) * t)
      points[o + 1] = (table[a + 4]! + (table[b + 4]! - table[a + 4]!) * t) * x + (table[a + 5]! + (table[b + 5]! - table[a + 5]!) * t) * y + (table[a + 6]! + (table[b + 6]! - table[a + 6]!) * t) * z + (table[a + 7]! + (table[b + 7]! - table[a + 7]!) * t)
      points[o + 2] = (table[a + 8]! + (table[b + 8]! - table[a + 8]!) * t) * x + (table[a + 9]! + (table[b + 9]! - table[a + 9]!) * t) * y + (table[a + 10]! + (table[b + 10]! - table[a + 10]!) * t) * z + (table[a + 11]! + (table[b + 11]! - table[a + 11]!) * t)
    }
  }

  /** What carries points as the trunk is carried at one level: an arm goes with the shoulder. */
  carrierAt(level: number): (points: Float32Array | Float64Array, before?: Affine) => void {
    const [up, yawShare, breathShare, lift, hipsLean] = this.sharesAt(level)
    const [a, b, c, d, e, f, g, h, i, j, k, l] = this.turn(up, yawShare, hipsLean)
    const breath = this.pose.breath * breathShare
    const { middle } = this
    return (points, before) => {
      const [ba, bb, bc, bd, be, bf, bg, bh, bi, bj, bk, bl] = before ?? identity()
      for (let o = 0; o < points.length; o += 3) {
        let x = points[o]!
        let y = points[o + 1]!
        let z = points[o + 2]!
        if (before) {
          const px = x
          const py = y
          const pz = z
          x = ba! * px + bb! * py + bc! * pz + bd!
          y = be! * px + bf! * py + bg! * pz + bh!
          z = bi! * px + bj! * py + bk! * pz + bl!
        }
        z += breath * 7 * (z > 0 ? Math.min(1, z / 70 + 0.1) : 0.2 * 0.1)
        x += breath * (x - middle) * 0.012
        y += breath * lift
        points[o] = a! * x + b! * y + c! * z + d!
        points[o + 1] = e! * x + f! * y + g! * z + h!
        points[o + 2] = i! * x + j! * y + k! * z + l!
      }
    }
  }

  /**
   * How far what carrierAt() carries faces the light there, from its normals before that: `points` and `normal`, of any
   * length, are as they were given to it with `before`. What stays as it is on an arm needs no new normals so.
   */
  lightAt(level: number, light: Readonly<Vec3>): (points: Float32Array, normal: Float32Array, before: Affine, facing: number, out: Float32Array) => void {
    const [up, yawShare, breathShare, , hipsLean] = this.sharesAt(level)
    // The light as it is seen from before the trunk turned it.
    const m = this.turn(up, yawShare, hipsLean)
    const [lx, ly, lz] = [0, 1, 2].map(i => m[i]! * light[0] + m[4 + i]! * light[1] + m[8 + i]! * light[2]) as Vec3
    // The breath makes it a little broader and, up to where it is deepest, a little deeper.
    const breath = this.pose.breath * breathShare
    const broader = 1 + breath * 0.012
    const deeper = 1 + breath * 0.1
    return (points, normal, before, facing, out) => {
      const [a, b, c, , e, f, g, , i, j, k, l] = Array.from(before) as [number, number, number, number, number, number, number, number, number, number, number, number]
      // Normals go by the cofactors, which also turn them over where a side is the other mirrored.
      const na = f * k - g * j
      const nb = g * i - e * k
      const nc = e * j - f * i
      const ne = c * j - b * k
      const nf = a * k - c * i
      const ng = b * i - a * j
      const ni = b * g - c * f
      const nj = c * e - a * g
      const nk = a * f - b * e
      for (let v = 0, o = 0; v < out.length; v++, o += 3) {
        const px = normal[o]!
        const py = normal[o + 1]!
        const pz = normal[o + 2]!
        const depth = i * points[o]! + j * points[o + 1]! + k * points[o + 2]! + l
        const deep = depth > 0 && depth < 63 ? deeper : 1
        const x = (na * px + nb * py + nc * pz) * deep
        const y = (ne * px + nf * py + ng * pz) * deep * broader
        const z = (ni * px + nj * py + nk * pz) * broader
        out[v] = facing * (x * lx + y * ly + z * lz) / (Math.sqrt(x * x + y * y + z * z) || 1)
      }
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

  /** Turns the point at `out[o]` with the whole figure, after everything else. */
  turnWhole(out: Float32Array | Float64Array, o: number): void {
    const [c, s] = this.whole
    const x = out[o]! - this.middle
    const z = out[o + 2]!
    out[o] = this.middle + x * c + z * s
    out[o + 2] = z * c - x * s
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

  /** The trunk's own yaw at a figure y, radians: without the hips' and the whole figure's. */
  yawAt(figureY: number): number {
    return this.pose.yaw * this.yawShare(this.level(-figureY)) * DEG
  }
}
