// The skirt: a net hung from the waist. It wants to hang as it was drawn, comes after the hips late, and lies on the
// legs. The surface itself is carried by the net: only how far each of its points is from where it was drawn.

import type { VnextManifest, VnextSide } from './format'
import type { Hips, LegLine, LegPose, LegsMotion } from './legs'
import type { Turn, Vec3 } from './math'
import { ringAt, ringHeights } from './legs'
import { clamp, DEG, minus, plus, smoothstep, transform, turnBack, turned, turnThen, unit } from './math'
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
/** What a wind of 1 does to its hem. */
const WIND = 900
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
          let [low, high] = [Infinity, -Infinity]
          for (let i = r * ring[side]; i < (r + 1) * ring[side]; i++) {
            low = Math.min(low, surfaces[side][i * 3 + axis]!)
            high = Math.max(high, surfaces[side][i * 3 + axis]!)
          }
          return [(low + high) / 2, (high - low) / 2] as const
        })
        halves.push(Math.max(box[0]![1], box[1]![1]))
        return [box[0]![0] - legs.middleAt(side, y)[0], 0, box[1]![0]]
      }))
      const [hip, knee, ankle] = [bone.hip[1], bone.knee[1], bone.ankle[1]]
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

  pose(lines: readonly LegLine[], hips: Hips): this {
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
export interface SkirtDrive { hips: Hips, legs: readonly [LegPose, LegPose], lines: readonly [LegLine, LegLine], wind: number }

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
  private readonly aim = new Float64Array(3)

  /** How far the cloth is from hanging as drawn, in degrees of a swing from the waist. */
  swung = 0

  constructor(manifest: VnextManifest, private readonly motion: LegsMotion, private readonly positions: Float32Array, private readonly ring: number, surfaces: readonly [Float32Array, Float32Array], rings: readonly [number, number], still: Omit<SkirtDrive, 'wind'>) {
    this.waist = -manifest.legs!.waist
    const rows = positions.length / 3 / ring
    this.across = ring / 2
    this.rows = Math.min(MOST_ROWS, rows)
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
    this.room = Float64Array.from({ length: count }, (_, i) => Math.min(5, room(this.rest, i * 3)))
    this.fine = Float32Array.from({ length: positions.length / 3 }, (_, v) => Math.min(3, room(positions, v * 3)))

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
  }

  get state(): Float64Array {
    return this.points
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
      const front = smoothstep(-0.45, 0.45, z)
      let raise = 0
      let spread = 0
      for (const leg of [left, right]) {
        raise += (leg === left ? 1 - toRight : toRight) * (Math.max(0, leg.forward) * (0.12 + 0.88 * front) + Math.min(0, leg.forward) * (0.12 + 0.88 * (1 - front)))
        spread += leg.outward * leg.aside * smoothstep(0.2, 1.1, leg.outward * x)
      }
      raise *= below
      spread *= below
      // Raised about the hips' line, then spread to the side.
      const [ca, sa, cs, ss] = [Math.cos(raise), -Math.sin(raise), Math.cos(spread), Math.sin(spread)]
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
  advance(drive: SkirtDrive, steps: number, out: Float32Array, stored?: ArrayLike<number>): void {
    const { rest, goal, goalBefore, points, before, across } = this
    const lift = this.lifting(drive)
    for (let i = 0; i < this.lifted.length; i++) this.lifted[i] = lift(rest[i * 3]!, rest[i * 3 + 1]!, rest[i * 3 + 2]!, goal, i * 3)
    this.round.pose(drive.lines, drive.hips)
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
      const [blown, fall] = [wind * r * WIND, lifted[i]! * r * FALL]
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
        const [x, y, z] = [p[o]!, p[o + 1]!, p[o + 2]!]
        const up = lifted[i]!
        if (!round.push(p, o, room[i]! + 7 * up, up > 0.1 ? goal : null, o, smoothstep(0.1, 0.4, up))) continue
        // It does not fly off by what it was pushed.
        before[o]! += (p[o]! - x) * 0.85
        before[o + 1]! += (p[o + 1]! - y) * 0.85
        before[o + 2]! += (p[o + 2]! - z) * 0.85
      }
    }
  }

  /** The surface from the net. */
  private surface(hips: Hips, lift: ReturnType<SkirtMotion['lifting']>, out: Float32Array): void {
    const { rest, points, moved, across, rows, ring, wide, positions, lifted, round, aim } = this
    const back: Turn = turnBack(hips.turn)
    let most = 0
    for (let o = 0; o < points.length; o += 3) {
      const at = transform(hips.affine, rest[o]!, rest[o + 1]!, rest[o + 2]!)
      const d = turned(back, [points[o]! - at[0], points[o + 1]! - at[1], points[o + 2]! - at[2]])
      moved.set(d, o)
      most = Math.max(most, Math.hypot(...d))
    }
    this.swung = most / (this.drop || 1) / DEG
    // Each row of the net at every vertex of a ring: half of them lie on the net, the others half way between two of its points.
    const half = curve(0.5)
    for (let row = 0; row < rows; row++) {
      for (let j = 0; j < ring; j++) {
        const c = j >> 1
        for (let z = 0; z < 3; z++) {
          const at = (k: number) => moved[(row * across + (c + k + across) % across) * 3 + z]!
          wide[(row * ring + j) * 3 + z] = j % 2 === 0 ? at(0) : half[0]! * at(-1) + half[1]! * at(0) + half[2]! * at(1) + half[3]! * at(2)
        }
      }
    }
    const [a, b, c, d, e, f, g, h, i, j, k, l] = hips.affine
    for (let r = 0; r < this.between.length; r++) {
      const { row, share, weights } = this.between[r]!
      const [w0, w1, w2, w3] = weights as [number, number, number, number]
      const [r0, r1, r2, r3] = [0, 1, 2, 3].map(n => clamp(row - 1 + n, 0, rows - 1) * ring * 3) as [number, number, number, number]
      const above = Math.min(rows - 2, Math.floor(share))
      const t = share - above
      const pushed = r / (this.between.length - 1) > 0.06
      for (let n = 0; n < ring; n++) {
        const o = (r * ring + n) * 3
        const m = n * 3
        const x = positions[o]! + w0 * wide[r0 + m]! + w1 * wide[r1 + m]! + w2 * wide[r2 + m]! + w3 * wide[r3 + m]!
        const y = positions[o + 1]! + w0 * wide[r0 + m + 1]! + w1 * wide[r1 + m + 1]! + w2 * wide[r2 + m + 1]! + w3 * wide[r3 + m + 1]!
        const z = positions[o + 2]! + w0 * wide[r0 + m + 2]! + w1 * wide[r1 + m + 2]! + w2 * wide[r2 + m + 2]! + w3 * wide[r3 + m + 2]!
        out[o] = a! * x + b! * y + c! * z + d!
        out[o + 1] = e! * x + f! * y + g! * z + h!
        out[o + 2] = i! * x + j! * y + k! * z + l!
        if (!pushed) continue
        const left = n >> 1
        const right = (left + 1) % across
        const u = n % 2 / 2
        const up = (lifted[above * across + left]! * (1 - u) + lifted[above * across + right]! * u) * (1 - t) + (lifted[(above + 1) * across + left]! * (1 - u) + lifted[(above + 1) * across + right]! * u) * t
        if (up > 0.1) lift(positions[o]!, positions[o + 1]!, positions[o + 2]!, aim, 0)
        round.push(out, o, this.fine[r * ring + n]! + 4 * smoothstep(0, 0.12, up) + 7 * up, up > 0.1 ? aim : null, 0, smoothstep(0.1, 0.4, up))
      }
    }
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

/** How many points of the skirt a point of a coat over it goes with, and how far off they stop to count each its own. */
const NEAREST = 10
const NEAR = 300

/** Behind the middle by this much, a vertex is of the back: a coat's edge at the side lies on the middle, and comes back from the package a little to either side of it. */
const BEHIND = -0.01

/** A coat worn over the skirt: below the waist it lies on the skirt and goes where the skirt goes. */
export class OverSkirt {
  private readonly vertices: number[] = []
  private readonly nearest: Uint16Array
  private readonly weights: Float32Array
  /** How much of the skirt's way each vertex goes, and how far off the skirt it is lifted to lie over it. */
  private readonly share: Float32Array
  private readonly off: Float32Array
  /** How far each point of the skirt is from where the hips alone would have it. */
  private readonly away: Float32Array

  constructor(manifest: VnextManifest, positions: Float32Array, private readonly skirt: Float32Array, ring: number) {
    const from = -manifest.legs!.waist - 6
    const nearest: number[] = []
    const weights: number[] = []
    const share: number[] = []
    const off: number[] = []
    const heights = ringHeights(skirt, ring)
    const spans = heights.map((_, r) => {
      const ys = Array.from({ length: ring / 2 }, (_, i) => skirt[(r * ring + i * 2) * 3 + 1]!)
      return [Math.min(...ys), Math.max(...ys)] as const
    })
    for (let v = 0; v < positions.length / 3; v++) {
      const [x, y, z] = positions.subarray(v * 3, v * 3 + 3) as unknown as Vec3
      if (y > from) continue
      const behind = z < BEHIND
      // Every other vertex of the skirt that is on the same side of it, front or back; a ring too far up or down has none.
      const found: [far: number, vertex: number][] = []
      // How far the last of them is, once there are enough.
      let worst = Infinity
      const [at] = ringAt(heights, y)
      for (const step of [-1, 1]) {
        for (let r = step < 0 ? at : at + 1; r >= 0 && r < spans.length; r += step) {
          const [low, high] = spans[r]!
          const least = Math.max(0, low - y, y - high) ** 2
          if (least > worst) {
            // Rings lean a little: a few further on may still reach nearer.
            if (Math.abs(heights[r]! - y) > Math.sqrt(worst) + high - low) break
            continue
          }
          for (let u = r * ring; u < (r + 1) * ring; u += 2) {
            if (skirt[u * 3 + 2]! < BEHIND !== behind) continue
            const far = (skirt[u * 3]! - x) ** 2 + (skirt[u * 3 + 1]! - y) ** 2
            if (far >= worst) continue
            let i = found.length
            while (i > 0 && found[i - 1]![0] > far) i--
            found.splice(i, 0, [far, u])
            if (found.length > NEAREST) found.pop()
            if (found.length === NEAREST) worst = found[NEAREST - 1]![0]
          }
        }
      }
      if (found.length < NEAREST) continue
      const each = found.map(([far]) => 1 / (far + NEAR))
      const sum = each.reduce((a, b) => a + b, 0)
      const depth = found.reduce((all, [, u], i) => all + Math.abs(skirt[u * 3 + 2]!) * each[i]! / sum, 0)
      this.vertices.push(v)
      found.forEach(([, u], i) => {
        nearest.push(u)
        weights.push(each[i]! / sum)
      })
      const taken = smoothstep(from, from - 54, y)
      share.push(taken)
      off.push(Math.max(0, depth + 9 - Math.abs(z)) * (behind ? -1 : 1) * (1 - smoothstep(20, 60, Math.sqrt(found[0]![0]))) * smoothstep(0, 0.15, taken))
    }
    this.nearest = Uint16Array.from(nearest)
    this.weights = Float32Array.from(weights)
    this.share = Float32Array.from(share)
    this.off = Float32Array.from(off)
    this.away = new Float32Array(skirt.length)
  }

  /** Whether there is any of it over the skirt. */
  get any(): boolean {
    return this.vertices.length > 0
  }

  /** Takes a coat that has gone with the hips to where the skirt, now at `skirt`, has it. */
  lay(points: Float32Array, skirt: Float32Array, hips: Hips): void {
    const { away, nearest, weights } = this
    const [a, b, c, d, e, f, g, h, i, j, k, l] = hips.affine
    for (let o = 0; o < away.length; o += 3) {
      const [x, y, z] = [this.skirt[o]!, this.skirt[o + 1]!, this.skirt[o + 2]!]
      away[o] = skirt[o]! - (a! * x + b! * y + c! * z + d!)
      away[o + 1] = skirt[o + 1]! - (e! * x + f! * y + g! * z + h!)
      away[o + 2] = skirt[o + 2]! - (i! * x + j! * y + k! * z + l!)
    }
    for (let v = 0; v < this.vertices.length; v++) {
      let x = 0
      let y = 0
      let z = 0
      for (let n = v * NEAREST; n < (v + 1) * NEAREST; n++) {
        const o = nearest[n]! * 3
        const w = weights[n]!
        x += away[o]! * w
        y += away[o + 1]! * w
        z += away[o + 2]! * w
      }
      const o = this.vertices[v]! * 3
      const share = this.share[v]!
      const off = this.off[v]!
      points[o]! += x * share + c! * off
      points[o + 1]! += y * share + g! * off
      points[o + 2]! += z * share + k! * off
    }
  }
}
