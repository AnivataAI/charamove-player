// The skirt: a net hung from the waist. It wants to hang as it was drawn, comes after the hips late, and lies on the
// legs. The surface itself is carried by the net: only how far each of its points is from where it was drawn.

import type { Fabric } from './cloth'
import type { VnextManifest, VnextSide } from './format'
import type { Hips, LegLine, LegPose, LegsMotion } from './legs'
import type { Turn, Vec3 } from './math'
import { HangingCloth } from './cloth'
import { rowsOf, shareAlong, turnedNet } from './clothskin'
import { tall } from './garment'
import { ringAt } from './legs'
import { clamp, DEG, minus, plus, smoothstep, transform, turnBack, turned, turnThen, unit } from './math'
import { RoundHips } from './roundhips'
import { STEP } from './strand'

/** The net's rows at most; across it has a point to every other vertex of a ring. */
const MOST_ROWS = 14
/** The net's own time runs a little slower than the figure's: heavier cloth. Its steps are as near to 1/120 of that as go evenly into a frame. */
const PACE = 0.8
const NET_STEP = 1 / 120
/** Steps after which a skirt hangs still. */
const SETTLING = 160
/** How cloth falls where a leg has lifted it off its line, in drawing pixels a second and second. */
const FALL = 4500
/** How far outside of a leg the cloth between two vertices of a ring is kept, on top of how near they may come. */
const EDGE = 4
/** Where between two of them it is looked at. */
const ALONG = [0.5, 0.25, 0.75]
/** What a wind of 1 does to its hem. */
export const WIND = 900
/** Numbers to a capsule: from, its way, that way's length squared, the radius there and how much it grows; its lowest and highest y, and its greatest radius. */
const CAPSULE = 12

/** The legs as the skirt feels them: a round one along the middle of each leg's own surface, in pieces. */
class RoundLegs {
  readonly capsules: Float64Array
  readonly count: number
  /** Of each piece's ends: which leg, where along its surface's rings (or how far up to the hip joint past their top), and how thick. */
  private readonly ends: { side: VnextSide, ring: number, share: number, above: number, half: number }[][]
  /** For each ring the middle of the surface from the leg's middle line. */
  private readonly off: Vec3[][]

  constructor(private readonly legs: LegsMotion, surfaces: readonly [Float32Array, Float32Array], ring: readonly [number, number]) {
    this.off = []
    this.ends = ([0, 1] as const).map((side) => {
      const bone = legs.bones[side]
      const heights = legs.heights[side]
      const halves: number[] = []
      this.off.push(heights.map((y, r) => {
        const box = [0, 2].map((axis) => {
          let low = Infinity
          let high = -Infinity
          for (let i = r * ring[side]; i < (r + 1) * ring[side]; i++) {
            low = Math.min(low, surfaces[side][i * 3 + axis]!)
            high = Math.max(high, surfaces[side][i * 3 + axis]!)
          }
          return [(low + high) / 2, (high - low) / 2] as const
        })
        halves.push(Math.max(box[0]![1], box[1]![1]))
        return [box[0]![0] - legs.middleAt(side, y)[0], 0, box[1]![0]]
      }))
      const hip = bone.hip[1]
      const knee = bone.knee[1]
      const ankle = bone.ankle[1]
      const reach = legs.kneeReach(side)
      const pieces = bone.thigh.length - 1
      const ys = [
        ...Array.from({ length: pieces }, (_, k) => hip + (knee + reach - hip) * k / (pieces - 1)),
        knee + reach / 2,
        knee,
        knee - reach / 2,
        ...Array.from({ length: 4 }, (_, k) => knee - reach + (ankle - knee + reach) * k / 3),
      ]
      return ys.map((y) => {
        const down = y > knee ? (hip - y) / (hip - knee) * pieces : 0
        const i = clamp(Math.floor(down), 0, pieces - 1)
        const drawn = y > knee
          ? bone.thigh[i]! + (bone.thigh[i + 1]! - bone.thigh[i]!) * Math.min(1, down - i)
          : bone.half[1] * 0.97 + (bone.half[2] - bone.half[1] * 0.97) * (knee - y) / (knee - ankle)
        if (y > heights[0]!) return { side, ring: 0, share: 0, above: Math.min(1, (y - heights[0]!) / Math.max(1, hip - heights[0]!)), half: drawn }
        const [k, t] = ringAt(heights, y)
        const share = clamp(t, 0, 1)
        // Never thinner than it was drawn.
        return { side, ring: k, share, above: 0, half: Math.max(drawn, halves[k]! + (halves[k + 1]! - halves[k]!) * share) }
      })
    })
    this.count = this.ends.reduce((sum, ends) => sum + ends.length - 1, 0)
    this.capsules = new Float64Array(this.count * CAPSULE)
  }

  /** The capsules of the pose before, for what is worked out between the two; and those between. */
  private before: Float64Array | null = null
  private now: Float64Array | null = null

  /** Has them stand a `share` of the way from the last pose() to this one. */
  between(share: number): void {
    const { capsules: c, before, now } = this
    if (!before || !now) return
    for (let o = 0; o < c.length; o++) c[o] = before[o]! + (now[o]! - before[o]!) * share
  }

  pose(lines: readonly LegLine[], hips: Hips, keep = false): this {
    if (keep) this.before = (this.now ?? this.capsules).slice()
    let o = 0
    for (const [side, ends] of this.ends.entries()) {
      const { points, turns } = lines[side]!
      const off = this.off[side]!
      const middle = (r: number): Vec3 => plus(points[r]!, turned(turns[r]!, off[r]!))
      const hip = transform(hips.affine, ...this.legs.bones[side as VnextSide].hip)
      let last: { at: Vec3, half: number } | null = null
      for (const { ring, share, above, half } of ends) {
        const from = middle(ring)
        const to = above > 0 ? minus(hip, points[0]!) : minus(middle(ring + 1), from)
        const at = plus(from, to, above > 0 ? above : share)
        if (last) {
          const way = minus(at, last.at)
          this.capsules.set([...last.at, ...way, way[0] ** 2 + way[1] ** 2 + way[2] ** 2, last.half, half - last.half, Math.min(at[1], last.at[1]), Math.max(at[1], last.at[1]), Math.max(half, last.half)], o)
          o += CAPSULE
        }
        last = { at, half }
      }
    }
    if (keep) this.now = this.capsules.slice()
    return this
  }

  /** How far a point is outside of them, less than nothing inside. */
  outside(x: number, y: number, z: number): number {
    const { capsules: c } = this
    let least = Infinity
    for (let o = 0; o < c.length; o += CAPSULE) {
      const px = x - c[o]!
      const py = y - c[o + 1]!
      const pz = z - c[o + 2]!
      const t = clamp((px * c[o + 3]! + py * c[o + 4]! + pz * c[o + 5]!) / (c[o + 6]! || 1), 0, 1)
      least = Math.min(least, Math.hypot(px - c[o + 3]! * t, py - c[o + 4]! * t, pz - c[o + 5]! * t) - c[o + 7]! - c[o + 8]! * t)
    }
    return least
  }

  /**
   * Brings the point at `p[o]` to `gap` outside of them. With `side`, a point where it belongs, it comes out to that
   * side, `share` of the way: what should lie on a thigh is never let through to below it. Whether it was moved.
   */
  push(p: Float64Array | Float32Array, o: number, gap: number, side: Float64Array | null, s: number, share: number): boolean {
    const { capsules: c } = this
    let x = p[o]!
    let y = p[o + 1]!
    let z = p[o + 2]!
    let moved = false
    // How near one must be to matter, in its radii.
    const reach = side ? 3 : 1
    for (let i = 0; i < c.length; i += CAPSULE) {
      const near = reach * (c[i + 11]! + gap)
      if (y < c[i + 9]! - near || y > c[i + 10]! + near) continue
      const dx = c[i + 3]!
      const dy = c[i + 4]!
      const dz = c[i + 5]!
      const dd = c[i + 6]!
      const ax = x - c[i]!
      const ay = y - c[i + 1]!
      const az = z - c[i + 2]!
      const t = dd > 1e-6 ? Math.min(1, Math.max(0, (ax * dx + ay * dy + az * dz) / dd)) : 0
      const r = c[i + 7]! + c[i + 8]! * t + gap
      let nx = ax - dx * t
      let ny = ay - dy * t
      let nz = az - dz * t
      let far = nx * nx + ny * ny + nz * nz
      if (r <= 0 || far >= reach * reach * r * r) continue
      if (side) {
        const gx = side[s]! - c[i]!
        const gy = side[s + 1]! - c[i + 1]!
        const gz = side[s + 2]! - c[i + 2]!
        const along = dd > 0 ? (gx * dx + gy * dy + gz * dz) / dd : 0
        let ux = gx - dx * along
        let uy = gy - dy * along
        let uz = gz - dz * along
        const l = Math.sqrt(ux * ux + uy * uy + uz * uz) || 1
        ux /= l
        uy /= l
        uz /= l
        const up = nx * ux + ny * uy + nz * uz
        const across = (nx - ux * up) ** 2 + (ny - uy * up) ** 2 + (nz - uz * up) ** 2
        if (across < r * r) {
          const top = Math.sqrt(r * r - across)
          if (up < top) {
            const by = share * (top - up)
            x += ux * by
            y += uy * by
            z += uz * by
            moved = true
            if (share > 0.99) continue
            nx += ux * by
            ny += uy * by
            nz += uz * by
            far = nx * nx + ny * ny + nz * nz
          }
        }
      }
      if (far >= r * r) continue
      moved = true
      const l = Math.sqrt(far)
      if (l > 1e-3) {
        const k = r / l - 1
        x += nx * k
        y += ny * k
        z += nz * k
      }
      else {
        z += r
      }
    }
    if (moved) {
      p[o] = x
      p[o + 1] = y
      p[o + 2] = z
    }
    return moved
  }
}

/** What moves the skirt in a frame. */
export interface SkirtDrive { hips: Hips, legs: readonly [LegPose, LegPose], lines: readonly [LegLine, LegLine], wind: number, turn?: number, middle?: number }

/** The net keeps this much off the hips, of how far they reach: it is straight between its points, and they are round. */
const OFF_HIPS = 1.03
export class SkirtMotion {
  /** Points of the net round it, and its rows. */
  private readonly across: number
  private readonly rows: number
  /** The rings of the surface that the rows are. */
  private readonly ringOf: number[]
  private readonly rest: Float64Array
  private readonly waist: number
  /** Between a point and the one above it, and the next round. */
  private readonly length: Float64Array
  private readonly hoop: Float64Array
  /** From the waist to the hem. */
  private readonly drop: number
  /** How near to a leg each point of the net, and of the surface, may come: as near as it was drawn. */
  private readonly room: Float64Array
  private readonly fine: Float32Array
  /** How far each is pushed to the side it belongs on: not at the hips, wholly from half way down to the knees, or the cloth would bulge beside the hip. */
  private readonly hold: Float64Array
  private readonly fineHold: Float32Array

  /** The net now, one of its own steps ago, and where it wants to be, this frame and the last. */
  private readonly points: Float64Array
  private readonly before: Float64Array
  private readonly goal: Float64Array
  private readonly goalBefore: Float64Array
  /** How far a leg has lifted each point of the net off its line, 0…1. */
  private readonly lifted: Float64Array
  private hipsAt: Vec3 | null = null
  private lastStep = NET_STEP
  private started = false

  private readonly round: RoundLegs
  /** Each ring's place between two rows, and how each of four rows tells there. */
  private readonly between: { row: number, share: number, weights: number[] }[]
  private readonly moved: Float64Array
  private readonly wide: Float64Array
  /** How far a leg has lifted each vertex, and whether it was pushed out of one. */
  private readonly up: Float32Array
  private readonly pushed: Uint8Array
  private readonly aim = new Float64Array(3)
  /** The skirt as a piece of cloth, if it is told of which. */
  readonly cloth: HangingCloth | null = null
  private readonly hangsOn: Float64Array
  /** The hips under it, and how far out from them each point of the net, and of the surface, may not come nearer than. */
  private readonly hips: RoundHips | null = null
  private readonly onHips: Float64Array | null = null
  private readonly fineOnHips: Float64Array | null = null
  /** Each vertex from where the net alone would have it, as drawn, for those that are not on it: that turns with the cloth there. */
  private readonly offNet: Float32Array | null = null
  private readonly turnedBy: Float64Array | null = null
  /** How high the joints of the hips are, the lower of them. What was drawn above lies on the hips, which it goes with: a thigh is round at its top, and gives way there. */
  private readonly joint: number
  /** How far from one point of the net to the next round the vertex between them is, 0…1. */
  private readonly beside: Float64Array | null = null

  /** How far the cloth is from hanging as drawn, in degrees of a swing from the waist. */
  swung = 0

  constructor(manifest: VnextManifest, private readonly motion: LegsMotion, private readonly positions: Float32Array, private readonly ring: number, surfaces: readonly [Float32Array, Float32Array], rings: readonly [number, number], still: Omit<SkirtDrive, 'wind'>, fabric?: Fabric, pelvis?: Float32Array) {
    this.waist = -manifest.legs!.waist
    this.joint = Math.min(motion.bones[0].hip[1], motion.bones[1].hip[1])
    const rows = positions.length / 3 / ring
    this.across = ring / 2
    this.rows = Math.min(fabric ? rowsOf(positions, ring) : MOST_ROWS, rows)
    this.ringOf = Array.from({ length: this.rows }, (_, k) => Math.round(k * (rows - 1) / (this.rows - 1)))
    const count = this.rows * this.across
    this.rest = new Float64Array(count * 3)
    for (let i = 0; i < count; i++) this.rest.set(positions.subarray(this.vertexOf(i) * 3, this.vertexOf(i) * 3 + 3), i * 3)
    const apart = (i: number, j: number) => Math.hypot(...[0, 1, 2].map(z => this.rest[i * 3 + z]! - this.rest[j * 3 + z]!))
    this.length = Float64Array.from({ length: count }, (_, i) => i < this.across ? 0 : apart(i, i - this.across))
    this.hoop = Float64Array.from({ length: count }, (_, i) => apart(i, this.next(i)))
    this.drop = apart((this.rows - 1) * this.across, 0)

    this.round = new RoundLegs(motion, surfaces, rings).pose(still.lines, still.hips)
    const room = (p: ArrayLike<number>, o: number) => Math.max(-60, this.round.outside(p[o]!, p[o + 1]!, p[o + 2]!))
    // Cloth is straight from one point of its net to the next: over a round leg it must lie off it by as much as that cuts off.
    const thick = Math.min(...motion.bones.map(b => Math.min(...b.thigh)))
    const cuts = (i: number) => fabric ? Math.max(this.hoop[i]!, this.hoop[i % this.across ? i - 1 : i - 1 + this.across]!) ** 2 / (8 * thick) : 0
    this.room = Float64Array.from({ length: count }, (_, i) => Math.min(5 + cuts(i), room(this.rest, i * 3)))
    this.fine = Float32Array.from({ length: positions.length / 3 }, (_, v) => Math.min(3, room(positions, v * 3)))

    const hipY = motion.middle[1]
    const kneeY = (motion.bones[0].knee[1] + motion.bones[1].knee[1]) / 2
    const hold = (y: number) => smoothstep(0, 0.5, (hipY - y) / (hipY - kneeY))
    this.hold = Float64Array.from({ length: count }, (_, i) => hold(this.rest[i * 3 + 1]!))
    this.fineHold = Float32Array.from({ length: positions.length / 3 }, (_, v) => hold(positions[v * 3 + 1]!))
    this.up = new Float32Array(positions.length / 3)
    this.pushed = new Uint8Array(positions.length / 3)

    this.points = new Float64Array(count * 3)
    this.before = new Float64Array(count * 3)
    this.goal = new Float64Array(count * 3)
    this.goalBefore = new Float64Array(count * 3)
    this.lifted = new Float64Array(count)
    this.moved = new Float64Array(count * 3)
    this.wide = new Float64Array(this.rows * ring * 3)
    this.between = Array.from({ length: rows }, (_, r) => {
      let row = 0
      while (row < this.rows - 2 && this.ringOf[row + 1]! < r) row++
      const t = (r - this.ringOf[row]!) / (this.ringOf[row + 1]! - this.ringOf[row]!)
      return { row, share: r / (rows - 1) * (this.rows - 1), weights: curve(t) }
    })
    this.hangsOn = new Float64Array(fabric ? count * 3 : 0)
    if (!fabric) return
    if (pelvis) {
      const hips = this.hips = new RoundHips(pelvis)
      hips.pose(still.hips.affine)
      hips.pose(still.hips.affine)
      hips.between(1)
      this.onHips = Float64Array.from({ length: count }, (_, i) => Math.min(OFF_HIPS, hips.drawn(this.rest[i * 3]!, this.rest[i * 3 + 1]!, this.rest[i * 3 + 2]!)))
      this.fineOnHips = Float64Array.from({ length: positions.length / 3 }, (_, v) => Math.min(1, hips.drawn(positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!)))
    }
    this.cloth = this.hung(fabric, manifest.landmarks.chin)
    this.turnedBy = new Float64Array(count * 9)
    this.beside = Float64Array.from({ length: count }, (_, i) => shareAlong(this.rest, i, this.next(i), positions, this.vertexOf(i) + 1))
    this.offNet = Float32Array.from(positions)
    this.widen(this.rest)
    for (let v = 0; v < positions.length / 3; v++) {
      const { row, weights } = this.between[Math.floor(v / ring)]!
      for (let n = 0; n < 4; n++) {
        const from = (clamp(row - 1 + n, 0, this.rows - 1) * ring + v % ring) * 3
        for (let z = 0; z < 3; z++) this.offNet[v * 3 + z]! -= weights[n]! * this.wide[from + z]!
      }
    }
  }

  /** The skirt as a piece of hanging cloth (cloth.ts), out of the legs. */
  private hung(fabric: Fabric, chin: number): HangingCloth {
    const { across, rows, rest, round, room, lifted, goal, hold, joint, motion: { bones } } = this
    const metre = (-chin - (bones[0].ankle[1] + bones[1].ankle[1]) / 2) / tall(!!fabric.of)
    return new HangingCloth({ across, rows, closed: true, rest, metre }, fabric, {
      at: (share) => {
        round.between(share)
        this.hips?.between(share)
      },
      push: (p, o, i) => {
        const up = lifted[i]!
        const hips = this.hips?.push(p, o, this.onHips![i]!) ?? false
        return round.push(p, o, room[i]! + 7 * up - Math.max(0, rest[o + 1]! - joint), up > 0.1 ? goal : null, o, smoothstep(0.1, 0.4, up) * hold[i]!) || hips
      },
    })
  }

  /** The vertex of the surface that a point of the net was taken from. */
  private vertexOf(i: number): number {
    return this.ringOf[Math.floor(i / this.across)]! * this.ring + i % this.across * 2
  }

  private next(i: number): number {
    return (i + 1) % this.across === 0 ? i + 1 - this.across : i + 1
  }

  /** Lets it hang still wherever the hips are next. */
  reset(): void {
    this.started = false
    this.cloth?.reset()
  }

  get fickle(): object[] {
    return [this, this.round, ...this.cloth ? [this.cloth] : [], ...this.hips ? [this.hips] : []]
  }

  get state(): Float64Array {
    return this.cloth?.points ?? this.points
  }

  /** Where the cloth wants to be: the front goes up with a thigh that comes forward, the back with one that goes back, the side with one that goes out. The far side of a leg that leaves just hangs. */
  private lifting({ hips, legs }: SkirtDrive): (x: number, y: number, z: number, out: Float64Array, o: number) => number {
    const { bones, middle: [, hipY] } = this.motion
    const back = turnBack(hips.turn)
    const [left, right] = ([0, 1] as const).map((side) => {
      const { hip, knee } = bones[side]
      const drawn = unit(minus(knee, hip))
      const now = turned(turnThen(back, legs[side].thigh), drawn)
      const outward = side === 0 ? -1 : 1
      return {
        outward,
        forward: Math.atan2(now[2], Math.hypot(now[1], now[0]) * (now[1] > 0 ? -1 : 1)),
        aside: Math.max(0, Math.asin(clamp(outward * (now[0] - drawn[0]), -1, 1))),
      }
    }) as [{ outward: number, forward: number, aside: number }, { outward: number, forward: number, aside: number }]
    const x0 = (bones[0].hip[0] + bones[1].hip[0]) / 2
    const half = (bones[1].hip[0] - bones[0].hip[0]) / 2
    const { waist } = this
    const [a, b, c, d, e, f, g, h, i, j, k, l] = hips.affine
    return (px, py, pz, out, o) => {
      const x = (px - x0) / half
      const z = pz / Math.max(1, Math.hypot(px - x0, pz))
      const toRight = smoothstep(-0.95, 0.95, x)
      const below = smoothstep(waist - 0.15 * (waist - hipY), hipY - 0.2 * half, py)
      const front = smoothstep(-0.2, 0.9, z)
      let raise = 0
      let spread = 0
      for (const leg of [left, right]) {
        raise += (leg === left ? 1 - toRight : toRight) * (Math.max(0, leg.forward) * (0.12 + 0.88 * front) + Math.min(0, leg.forward) * (0.12 + 0.88 * (1 - front)))
        spread += leg.outward * leg.aside * smoothstep(0.2, 1.1, leg.outward * x)
      }
      raise *= below
      spread *= below
      // Raised about the hips' line, then spread to the side.
      const ca = Math.cos(raise)
      const sa = -Math.sin(raise)
      const cs = Math.cos(spread)
      const ss = Math.sin(spread)
      const y1 = (py - hipY) * ca - pz * sa
      const z1 = (py - hipY) * sa + pz * ca
      const x2 = (px - x0) * cs - y1 * ss + x0
      const y2 = (px - x0) * ss + y1 * cs + hipY
      out[o] = a! * x2 + b! * y2 + c! * z1 + d!
      out[o + 1] = e! * x2 + f! * y2 + g! * z1 + h!
      out[o + 2] = i! * x2 + j! * y2 + k! * z1 + l!
      return Math.sin(Math.min(Math.PI / 2, Math.abs(raise) + Math.abs(spread)))
    }
  }

  /** Goes on by `steps` (strand.ts STEP), or with `stored` stands as it did in a frame; and puts the surface into `out`. */
  advance(drive: SkirtDrive, steps: number, out: Float32Array, stored?: ArrayLike<number>, seconds = 0): void {
    const { rest, goal, goalBefore, points, before, across } = this
    const lift = this.lifting(drive)
    for (let i = 0; i < this.lifted.length; i++) this.lifted[i] = lift(rest[i * 3]!, rest[i * 3 + 1]!, rest[i * 3 + 2]!, goal, i * 3)
    this.round.pose(drive.lines, drive.hips, this.cloth !== null)
    this.hips?.pose(drive.hips.affine)
    if (this.cloth) {
      const { hips: { affine: [a, b, c, d, e, f, g, h, i, j, k, l] }, wind, turn = 0, middle = this.motion.middle[0] } = drive
      const at = this.hangsOn
      for (let o = 0; o < at.length; o += 3) {
        const x = rest[o]!
        const y = rest[o + 1]!
        const z = rest[o + 2]!
        at[o] = a! * x + b! * y + c! * z + d!
        at[o + 1] = e! * x + f! * y + g! * z + h!
        at[o + 2] = i! * x + j! * y + k! * z + l!
      }
      const to = { goal: at, turn, middle, wind: wind * WIND }
      if (stored) this.cloth.restore(to, stored)
      else this.cloth.advance(to, seconds)
      this.round.between(1)
      this.hips?.between(1)
      this.surface(drive.hips, lift, out)
      return
    }
    const hipsAt = plus(this.motion.middle, drive.hips.by)
    if (stored) {
      points.set(stored)
      before.set(points)
      goalBefore.set(goal)
    }
    else if (!this.started) {
      points.set(goal)
      before.set(goal)
      goalBefore.set(goal)
      this.lastStep = NET_STEP
      for (let s = 0; s < SETTLING; s++) this.step(1, NET_STEP, 0.93, [0, 0, 0], drive.wind)
    }
    else {
      // The cloth goes where the hips go; late is only what is left of that, more towards the hem, and little of it up and down.
      const way = minus(hipsAt, this.hipsAt!)
      const time = steps * STEP * PACE
      const count = Math.max(1, Math.round(time / NET_STEP))
      if (steps > 0) {
        const h = time / count
        for (let o = 0; o < points.length; o++) before[o] = points[o]! - (points[o]! - before[o]!) * h / this.lastStep
        this.lastStep = h
        for (let s = 1; s <= count; s++) this.step(s / count, h, null, way.map(v => v / count) as Vec3, drive.wind)
      }
      else {
        this.along(way)
        points.set(goal.subarray(0, across * 3))
      }
      goalBefore.set(goal)
    }
    this.started = true
    this.hipsAt = hipsAt
    this.surface(drive.hips, lift, out)
  }

  /** Takes the net along with the hips. */
  private along(way: Vec3): void {
    if (way[0] === 0 && way[1] === 0 && way[2] === 0) return
    const { points, before, across, rows } = this
    for (let i = across; i < rows * across; i++) {
      const r = Math.floor(i / across) / (rows - 1)
      const side = 1 - 0.55 * r
      const share = [side, 1 - 0.12 * r, side]
      for (let z = 0; z < 3; z++) {
        points[i * 3 + z]! += way[z]! * share[z]!
        before[i * 3 + z]! += way[z]! * share[z]!
      }
    }
  }

  /** One step of `h` seconds of the net's, held where the waist is `t` of the way from the last frame to this. */
  private step(t: number, h: number, keep: number | null, way: Vec3, wind: number): void {
    const { points: p, before, goal, goalBefore, lifted, across, rows, length, hoop, room, round } = this
    const count = rows * across
    this.along(way)
    for (let i = across; i < count; i++) {
      const r = Math.floor(i / across) / (rows - 1)
      const pull = (34 + 260 * (1 - r) ** 3) * (1 - 0.55 * lifted[i]!)
      const kept = keep ?? Math.exp(-(5.5 + 7 * (1 - r)) * h)
      const blown = wind * r * WIND
      const fall = lifted[i]! * r * FALL
      for (let z = 0; z < 3; z++) {
        const o = i * 3 + z
        const x = p[o]!
        const v = x - before[o]!
        const to = goalBefore[o]! + (goal[o]! - goalBefore[o]!) * t
        before[o] = x
        p[o] = x + v * kept + ((to - x) * pull + (z === 0 ? blown : z === 1 ? -fall : 0)) * h * h
      }
    }
    for (let o = 0; o < across * 3; o++) p[o] = goalBefore[o]! + (goal[o]! - goalBefore[o]!) * t
    for (let round_ = 0; round_ < 4; round_++) {
      for (let i = across; i < count; i++) {
        const a = i * 3
        const b = a - across * 3
        const dx = p[a]! - p[b]!
        const dy = p[a + 1]! - p[b + 1]!
        const dz = p[a + 2]! - p[b + 2]!
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
        const e = (l - length[i]!) / l
        const upper = i >= 2 * across ? 0.5 : 0
        const lower = 1 - upper
        p[a]! -= dx * e * lower
        p[a + 1]! -= dy * e * lower
        p[a + 2]! -= dz * e * lower
        if (upper === 0) continue
        p[b]! += dx * e * upper
        p[b + 1]! += dy * e * upper
        p[b + 2]! += dz * e * upper
      }
      for (let i = across; i < count; i++) {
        const a = i * 3
        const b = this.next(i) * 3
        const dx = p[b]! - p[a]!
        const dy = p[b + 1]! - p[a + 1]!
        const dz = p[b + 2]! - p[a + 2]!
        const l = Math.sqrt(dx * dx + dy * dy + dz * dz) || 1
        const most = hoop[i]! * (1.05 + 0.9 * Math.floor(i / across) / (rows - 1))
        const least = hoop[i]! * 0.55
        const e = l > most ? (l - most) / l : l < least ? (l - least) / l : 0
        if (e === 0) continue
        p[a]! += dx * e * 0.5
        p[a + 1]! += dy * e * 0.5
        p[a + 2]! += dz * e * 0.5
        p[b]! -= dx * e * 0.5
        p[b + 1]! -= dy * e * 0.5
        p[b + 2]! -= dz * e * 0.5
      }
      for (let i = across; i < count; i++) {
        const o = i * 3
        const x = p[o]!
        const y = p[o + 1]!
        const z = p[o + 2]!
        const up = lifted[i]!
        if (!round.push(p, o, room[i]! + 7 * up, up > 0.1 ? goal : null, o, smoothstep(0.1, 0.4, up) * this.hold[i]!)) continue
        // It does not fly off by what it was pushed.
        before[o]! += (p[o]! - x) * 0.85
        before[o + 1]! += (p[o + 1]! - y) * 0.85
        before[o + 2]! += (p[o + 2]! - z) * 0.85
      }
    }
  }

  /** Spreads the bend at the hip over a few rows of the net: cloth does not break there. */
  private soften(): void {
    const { moved, lifted, across, rows } = this
    let from = moved.slice()
    for (let round = 0; round < 3; round++) {
      for (let i = across; i < (rows - 1) * across; i++) {
        const share = 0.7 * Math.min(1, 2 * Math.max(lifted[i]!, lifted[i + across]!)) * (1 - smoothstep(0.35, 0.6, Math.floor(i / across) / (rows - 1)))
        if (share <= 0) continue
        for (let o = i * 3; o < i * 3 + 3; o++) moved[o] = from[o]! * (1 - share) + 0.5 * share * (from[o - across * 3]! + from[o + across * 3]!)
      }
      from = moved.slice()
    }
  }

  /**
   * The cloth is straight from one vertex to the next: where only one of two was pushed out of a leg, what is between
   * them can still cut through its round. Then both go out by as much.
   */
  private closeEdges(out: Float32Array): void {
    const { ring, up, pushed, fine, fineHold, round, aim: at } = this
    for (let turn = 0; turn < 3; turn++) {
      for (let v = 0; v < up.length; v++) {
        const w = (v + 1) % ring === 0 ? v + 1 - ring : v + 1
        if (!pushed[v] && !pushed[w]) continue
        const share = smoothstep(0.05, 0.2, Math.min(up[v]!, up[w]!)) * fineHold[v]!
        if (share <= 0) continue
        for (const t of ALONG) {
          for (let z = 0; z < 3; z++) at[z] = out[v * 3 + z]! * (1 - t) + out[w * 3 + z]! * t
          const [x, y, z] = at as unknown as Vec3
          if (!round.push(at, 0, Math.min(fine[v]!, fine[w]!) + EDGE, null, 0, 0)) continue
          const way = [at[0]! - x, at[1]! - y, at[2]! - z]
          for (let c = 0; c < 3; c++) {
            out[v * 3 + c]! += share * way[c]!
            out[w * 3 + c]! += share * way[c]!
          }
          pushed[v] = 1
          pushed[w] = 1
        }
      }
    }
  }

  /** Each row of the net at every vertex of a ring: half of them lie on the net, the others half way between two of its points. */
  private widen(net: Float64Array): void {
    const { across, rows, ring, wide, beside } = this
    const half = curve(0.5)
    for (let row = 0; row < rows; row++) {
      for (let j = 0; j < ring; j++) {
        const c = j >> 1
        for (let z = 0; z < 3; z++) {
          const at = (k: number) => net[(row * across + (c + k + across) % across) * 3 + z]!
          // Cloth is straight from one thread to the next, and what was drawn between them turns with it (offNet); a curve there would draw it long at a crease.
          wide[(row * ring + j) * 3 + z] = j % 2 === 0 ? at(0) : beside ? at(0) + (at(1) - at(0)) * beside[row * across + c]! : half[0]! * at(-1) + half[1]! * at(0) + half[2]! * at(1) + half[3]! * at(2)
        }
      }
    }
  }

  /** The surface from the net. */
  private surface(hips: Hips, lift: ReturnType<SkirtMotion['lifting']>, out: Float32Array): void {
    const { rest, points, moved, across, rows, ring, wide, positions, lifted, round, aim } = this
    const back: Turn = turnBack(hips.turn)
    for (let o = 0; o < points.length; o += 3) {
      const at = transform(hips.affine, rest[o]!, rest[o + 1]!, rest[o + 2]!)
      const loose = this.cloth?.moved
      const d = turned(back, loose ? [loose[o]!, loose[o + 1]!, loose[o + 2]!] : [points[o]! - at[0], points[o + 1]! - at[1], points[o + 2]! - at[2]])
      moved.set(d, o)
    }
    // Cloth bends as far as it does by itself; this would make it shorter there.
    if (!this.cloth) this.soften()
    let most = 0
    for (let o = 0; o < moved.length; o += 3) most = Math.max(most, Math.hypot(moved[o]!, moved[o + 1]!, moved[o + 2]!))
    this.swung = most / (this.drop || 1) / DEG
    this.widen(moved)
    const turns = this.cloth && !this.cloth.home ? turnedNet(this.cloth.net, moved, this.turnedBy!) : null
    const off = this.offNet
    const [a, b, c, d, e, f, g, h, i, j, k, l] = hips.affine
    for (let r = 0; r < this.between.length; r++) {
      const { row, share, weights } = this.between[r]!
      const [w0, w1, w2, w3] = weights as [number, number, number, number]
      const [r0, r1, r2, r3] = [0, 1, 2, 3].map(n => clamp(row - 1 + n, 0, rows - 1) * ring * 3) as [number, number, number, number]
      const above = Math.min(rows - 2, Math.floor(share))
      const t = share - above
      const below = r / (this.between.length - 1) > 0.06
      for (let n = 0; n < ring; n++) {
        const o = (r * ring + n) * 3
        const m = n * 3
        let x = positions[o]! + w0 * wide[r0 + m]! + w1 * wide[r1 + m]! + w2 * wide[r2 + m]! + w3 * wide[r3 + m]!
        let y = positions[o + 1]! + w0 * wide[r0 + m + 1]! + w1 * wide[r1 + m + 1]! + w2 * wide[r2 + m + 1]! + w3 * wide[r3 + m + 1]!
        let z = positions[o + 2]! + w0 * wide[r0 + m + 2]! + w1 * wide[r1 + m + 2]! + w2 * wide[r2 + m + 2]! + w3 * wide[r3 + m + 2]!
        if (turns && off && Math.abs(off[o]!) + Math.abs(off[o + 1]!) + Math.abs(off[o + 2]!) > 0.05) {
          const u = off[o]!
          const v = off[o + 1]!
          const w = off[o + 2]!
          const side = n % 2 === 0 ? 0 : this.beside![above * across + (n >> 1)]!
          const next = ((n >> 1) + 1) % across
          for (const [q, by] of [[above * across + (n >> 1), (1 - t) * (1 - side)], [above * across + next, (1 - t) * side], [(above + 1) * across + (n >> 1), t * (1 - side)], [(above + 1) * across + next, t * side]] as const) {
            if (by === 0) continue
            const m9 = q * 9
            x += by * (turns[m9]! * u + turns[m9 + 1]! * v + turns[m9 + 2]! * w)
            y += by * (turns[m9 + 3]! * u + turns[m9 + 4]! * v + turns[m9 + 5]! * w)
            z += by * (turns[m9 + 6]! * u + turns[m9 + 7]! * v + turns[m9 + 8]! * w)
          }
        }
        out[o] = a! * x + b! * y + c! * z + d!
        out[o + 1] = e! * x + f! * y + g! * z + h!
        out[o + 2] = i! * x + j! * y + k! * z + l!
        this.pushed[r * ring + n] = 0
        this.up[r * ring + n] = 0
        if (this.hips && !this.cloth!.home) this.hips.push(out, o, this.fineOnHips![r * ring + n]!)
        if (!below) continue
        const left = n >> 1
        const right = (left + 1) % across
        const u = n % 2 / 2
        const up = (lifted[above * across + left]! * (1 - u) + lifted[above * across + right]! * u) * (1 - t) + (lifted[(above + 1) * across + left]! * (1 - u) + lifted[(above + 1) * across + right]! * u) * t
        if (up > 0.1) lift(positions[o]!, positions[o + 1]!, positions[o + 2]!, aim, 0)
        this.up[r * ring + n] = up
        this.pushed[r * ring + n] = Number(round.push(out, o, this.fine[r * ring + n]! + (this.cloth ? -Math.max(0, positions[o + 1]! - this.joint) : 4 * smoothstep(0, 0.12, up)) + 7 * up, up > 0.1 ? aim : null, 0, smoothstep(0.1, 0.4, up) * this.fineHold[r * ring + n]!))
      }
    }
    this.closeEdges(out)
  }
}

/** How four values in a row tell `t` of the way from the second to the third, on a curve through all of them. */
function curve(t: number): number[] {
  return [
    0.5 * (-t + 2 * t * t - t ** 3),
    1 + 0.5 * (-5 * t * t + 3 * t ** 3),
    0.5 * (t + 4 * t * t - 3 * t ** 3),
    0.5 * (-t * t + t ** 3),
  ]
}
