// The legs: the hips move as one, each foot stays where the pose puts it, and the knee between them bends forward by as
// much as it must. What is round a leg is bent on a curve at the knee, so that it keeps its girth.

import type { VnextLeg, VnextManifest, VnextSide } from './format'
import type { Affine, Turn, Vec3 } from './math'
import type { VnextFootPose, VnextPose } from './pose'
import { clamp, DEG, dot, minus, plus, smoothstep, transform, turnAbout, turnAffine, turnBetweenTurns, turned, turnFromTo, turnThen, unit } from './math'

const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
/** A leg is never quite straight: at its longest it is this much of what its two bones come to. */
const LONGEST = 0.9995
/** And an ankle never quite at its hip, from where it would lie in no direction. */
const SHORTEST = 1

/** How the hips are turned and moved. */
export interface Hips { turn: Turn, by: Vec3, affine: Affine }

/** One leg's bones in a pose. */
export interface LegPose {
  hip: Vec3
  knee: Vec3
  ankle: Vec3
  /** How the thigh, the shin and the foot are turned from how they were drawn. */
  thigh: Turn
  shin: Turn
  foot: Turn
}

/** The middle line of a leg in a pose: at each ring of its surface where it is and how it is turned. */
export interface LegLine { points: Vec3[], turns: Turn[] }

interface Bone { hip: Vec3, knee: Vec3, ankle: Vec3, half: VnextLeg['widths'], thigh: number[] }

/** Each ring's mean height in figure space, from the top down. */
export function ringHeights(positions: Float32Array, ring: number): number[] {
  const out: number[] = []
  for (let v = 0; v < positions.length / 3; v += ring) {
    let sum = 0
    for (let i = v; i < v + ring; i++) sum += positions[i * 3 + 1]!
    out.push(sum / ring)
  }
  return out
}

/** The ring of `heights`, which fall, that `y` lies at or below, short of the last; and how far on to the next, which may be past either. */
export function ringAt(heights: readonly number[], y: number): [ring: number, share: number] {
  let k = 0
  while (k < heights.length - 2 && heights[k + 1]! > y) k++
  return [k, (heights[k]! - y) / ((heights[k]! - heights[k + 1]!) || 1)]
}

export class LegsMotion {
  readonly bones: readonly [Bone, Bone]
  /** What the hips turn about: the middle between the hip joints. */
  readonly middle: Vec3
  private readonly trousers: boolean

  /** `heights` are those of the rings of each leg's own surface. */
  constructor({ drawing, legs }: VnextManifest, readonly heights: readonly [number[], number[]]) {
    const { bones, trousers } = legs!
    this.trousers = trousers
    const at = ([x, y]: [number, number]): Vec3 => [x + drawing.offsetX, -y, 0]
    this.bones = bones.map(b => ({ hip: at(b.hip), knee: at(b.knee), ankle: at(b.ankle), half: b.widths, thigh: b.thigh })) as [Bone, Bone]
    this.middle = hipMiddle({ drawing, legs })
  }

  hips(hip: Readonly<VnextPose['hip']>, yaw = hip.yaw): Hips {
    return hipsOf(this.middle, hip, yaw, 1)
  }

  /** One leg from where the hips have it to where its foot is put. The knee was drawn a little off the straight line and stays so; what more it bends, it bends forward. */
  leg(side: VnextSide, foot: Readonly<VnextFootPose>, hips: Hips, hipYaw: number): LegPose {
    const b = this.bones[side]
    const hip = transform(hips.affine, ...b.hip)
    let ankle = plus(b.ankle, [foot.x, foot.y, foot.z])
    const thighBone = minus(b.knee, b.hip)
    const shinBone = minus(b.ankle, b.knee)
    const drawn = minus(b.ankle, b.hip)
    const [upper, lower] = [Math.hypot(...thighBone), Math.hypot(...shinBone)]
    const longest = Math.max((upper + lower) * LONGEST, Math.hypot(...drawn))
    let far = Math.hypot(...minus(ankle, hip))
    // Hips further from the foot than the leg is long take it along.
    if (far > longest) {
      ankle = plus(hip, minus(ankle, hip), longest / far)
      far = longest
    }
    if (far < SHORTEST) {
      ankle = plus(hip, unit(drawn), SHORTEST)
      far = SHORTEST
    }
    const down = unit(minus(ankle, hip))
    const along = (upper * upper - lower * lower + far * far) / (2 * far)
    const out = Math.sqrt(Math.max(0, upper * upper - along * along))
    const downDrawn = unit(drawn)
    const aside = plus(thighBone, downDrawn, -dot(thighBone, downDrawn))
    const off = Math.hypot(...aside)
    const side_ = turned(turnFromTo(downDrawn, down), aside)
    const facing = turned(turnAbout(Y, (foot.yaw * 0.6 + hipYaw * 0.4) * DEG), Z)
    const forward = unit(plus(facing, down, -dot(facing, down)))
    const bent = Math.sqrt(Math.max(0, out * out - off * off))
    let knee = plus(hip, down, along)
    knee = plus(knee, side_, Math.min(1, out / (off || 1)) * Math.max(0, 1 - bent / (3 * upper) * 1.5))
    knee = plus(knee, forward, bent)
    const thigh = turnFromTo(unit(thighBone), unit(minus(knee, hip)))
    const shin = turnThen(turnFromTo(turned(thigh, unit(shinBone)), unit(minus(ankle, knee))), thigh)
    return { hip, knee, ankle, thigh, shin, foot: turnThen(turnAbout(Y, foot.yaw * DEG), turnAbout(X, foot.pitch * DEG)) }
  }

  /** The leg's middle line as drawn, at a height. */
  middleAt(side: VnextSide, y: number): Vec3 {
    const { hip, knee, ankle } = this.bones[side]
    const [a, b] = y > knee[1] ? [hip, knee] : [knee, ankle]
    return [a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]), y, 0]
  }

  /** How far to either side of the knee it bends. */
  kneeReach(side: VnextSide): number {
    return Math.max(26, 0.62 * this.bones[side].half[1])
  }

  /** The middle line in a pose. */
  line(side: VnextSide, pose: LegPose, hips: Hips): LegLine {
    const { trousers } = this
    const { hip, knee, ankle, half } = this.bones[side]
    const heights = this.heights[side]
    const n = heights.length
    const reach = this.kneeReach(side)
    const wide = half[0] || 1
    const turns = heights.map((y) => {
      const turn = turnBetweenTurns(pose.thigh, pose.shin, 1 - smoothstep(knee[1] - reach, knee[1] + reach, y))
      // Trousers are one with the seat at their top.
      return trousers ? turnBetweenTurns(hips.turn, turn, 1 - smoothstep(hip[1] - 0.9 * wide, hip[1] + 0.5 * wide, y)) : turn
    })
    // Down the middle line ring by ring; then what the round corners cut off is shared out.
    const points: Vec3[] = []
    for (let r = 0; r < n; r++) {
      const at = this.middleAt(side, heights[r]!)
      points.push(r === 0 ? transform(hips.affine, ...at) : plus(points[r - 1]!, turned(turnBetweenTurns(turns[r - 1]!, turns[r]!, 0.5), minus(at, this.middleAt(side, heights[r - 1]!)))))
    }
    const near = (y: number): number => {
      let r = 0
      while (r < n - 1 && heights[r]! > y) r++
      return r
    }
    const missing = (r: number, to: Vec3, turn: Turn, from: Vec3): Vec3 => minus(plus(to, turned(turn, minus(this.middleAt(side, heights[r]!), from))), points[r]!)
    const atHip = near(hip[1])
    const atAnkle = near(ankle[1])
    const first: Vec3 = trousers ? [0, 0, 0] : missing(atHip, pose.hip, pose.thigh, hip)
    const rest = minus(missing(atAnkle, pose.ankle, pose.shin, ankle), first)
    const top = heights[0]!
    const foot = heights[atAnkle]!
    for (let r = 0; r < n; r++) {
      const from = trousers ? top : heights[atHip]!
      const share = smoothstep(0, 1, (from - heights[r]!) / (from - foot || 1))
      points[r] = plus(plus(points[r]!, first), rest, share)
    }
    return { points, turns }
  }
}

function hipMiddle({ drawing, legs }: Pick<VnextManifest, 'drawing' | 'legs'>): Vec3 {
  const [left, right] = legs!.bones
  return [drawing.center[0], -(left.hip[1] + right.hip[1]) / 2, 0]
}

function hipsOf(middle: Vec3, hip: Readonly<VnextPose['hip']>, yaw: number, lean: number): Hips {
  const turn = turnThen(turnAbout(Y, yaw * DEG), turnThen(turnAbout(Z, hip.roll * lean * DEG), turnAbout(X, hip.tilt * lean * DEG)))
  const by: Vec3 = [hip.x, hip.y, hip.z]
  return { turn, by, affine: turnAffine(turn, middle, by) }
}

/** What the hips do to the body above them, which takes `lean` of how they lean: null for a figure without legs. */
export function rideOf(manifest: VnextManifest): ((hip: Readonly<VnextPose['hip']>, lean: number) => Affine) | null {
  if (!manifest.legs) return null
  const middle = hipMiddle(manifest)
  return (hip, lean) => hipsOf(middle, hip, hip.yaw, lean).affine
}

/** A surface round a leg, or lying on one, that goes with its middle line. */
export class RoundLeg {
  /** For each ring the middle line's ring above it and how far on to the next, and the middle as drawn. */
  private readonly at: { ring: number, share: number, middle: Vec3 }[]

  constructor(legs: LegsMotion, side: VnextSide, private readonly positions: Float32Array, private readonly ring: number) {
    this.at = ringHeights(positions, ring).map((y) => {
      const [k, share] = ringAt(legs.heights[side], y)
      return { ring: k, share, middle: legs.middleAt(side, y) }
    })
  }

  pose({ points, turns }: LegLine, out: Float32Array): void {
    const { positions, ring } = this
    this.at.forEach(({ ring: k, share, middle }, r) => {
      const turn = turnBetweenTurns(turns[k]!, turns[k + 1]!, clamp(share, 0, 1))
      const to = plus(points[k]!, minus(points[k + 1]!, points[k]!), share)
      place(positions, r * ring, (r + 1) * ring, turnAffine(turn, middle, minus(to, middle)), out)
    })
  }
}

/** Vertices `from`…`to` moved by `m`, into `out`. */
export function place(positions: Float32Array, from: number, to: number, m: Affine, out: Float32Array): void {
  const [a, b, c, d, e, f, g, h, i, j, k, l] = m
  for (let o = from * 3; o < to * 3; o += 3) {
    const x = positions[o]!
    const y = positions[o + 1]!
    const z = positions[o + 2]!
    out[o] = a! * x + b! * y + c! * z + d!
    out[o + 1] = e! * x + f! * y + g! * z + h!
    out[o + 2] = i! * x + j! * y + k! * z + l!
  }
}
