// What lies on an arm: its skin, sleeves, capes and bands. At rest each goes back exactly to where it was drawn. As
// the arm is lifted, what is near the shoulder turns only part of the way and is drawn taut between trunk and arm, and
// a sleeve wider than the arm in it hangs down from it and slides back toward the shoulder.

import type { ArmBones, ResolvedArm } from './arm'
import type { VnextManifest, VnextPart, VnextSide } from './format'
import type { Frame, Vec3 } from './math'
import { Lens } from './lens'
import { clamp, compose, onLine, rotate, rotation, smoothstep, turnBetween } from './math'

/** How much of the way between trunk and arm is drawn straight, the rest along the curve of the turn. */
const TAUT = 0.9
/** How far from the opening, in arm's widths, cloth has come all the way with the arm. */
const FOLLOWS_BY = 0.9
/** A cape lies over the shoulder and follows later. */
const CAPE_FOLLOWS = 1.6
/** How far what is too wide slides back down a raised arm. */
const SLIDE = 0.2
/** Heights on the shared arm that tell how the upper arm and the forearm lie. */
const UPPER = -800
const FORE = -200
const ELBOW_Y = -429
const ORIGIN: Vec3 = [0, 0, 0]

/** The mean width of the arm at each ring of its skin, for telling how much wider a sleeve is. */
export interface ArmGirth { heights: number[], half: number[] }

export function ringGirth(positions: Float32Array, ring: number): ArmGirth {
  const heights: number[] = []
  const half: number[] = []
  for (let r = 0; r < positions.length / 3; r += ring) {
    let low = Infinity
    let high = -Infinity
    for (let i = r; i < r + ring; i++) {
      low = Math.min(low, positions[i * 3]!)
      high = Math.max(high, positions[i * 3]!)
    }
    heights.push(positions[r * 3 + 1]!)
    half.push((high - low) / 2)
  }
  return { heights, half }
}

/** The bones of the arm as it was drawn, that everything on it is turned from. */
export interface RestArm { bones: ArmBones, upper: Frame, fore: Frame }

export function restArm(bones: ArmBones): RestArm {
  return { bones, upper: bones.frame(UPPER), fore: bones.frame(FORE) }
}

/** A mean along a row of rings, weighted by how near each is and how much of the length it stands for. */
class Smoother {
  private readonly from: number[] = []
  private readonly weights: number[][] = []

  constructor(heights: readonly number[], reach: number) {
    const n = heights.length
    for (let r = 0; r < n; r++) {
      const near: number[] = []
      let first = -1
      for (let j = 0; j < n; j++) {
        const d = (heights[j]! - heights[r]!) / reach
        // Heights rise, so what is near is one run; one ring outside it would only be a gap in it.
        if (Math.abs(d) >= 3) {
          if (first >= 0) near.push(0)
          continue
        }
        if (first < 0) first = j
        near.push(Math.exp(-d * d / 2) * (Math.abs(heights[Math.min(j + 1, n - 1)]! - heights[Math.max(j - 1, 0)]!) || 1))
      }
      const sum = near.reduce((a, b) => a + b, 0)
      this.from.push(first)
      this.weights.push(near.map(w => w / sum))
    }
  }

  smooth(values: ArrayLike<number>, stride = 1, offset = 0): number[] {
    return this.weights.map((near, r) => {
      let sum = 0
      for (let j = 0; j < near.length; j++) sum += near[j]! * values[(this.from[r]! + j) * stride + offset]!
      return sum
    })
  }
}

interface Loose {
  /** How loose each ring is, 0…1, and how far below the arm it hangs. */
  share: number[]
  over: number[]
  /** The rings' middles at rest, smoothed, and how each hangs there. */
  middles: number[][]
  hang: Vec3[]
  /** How far each ring is past the elbow, bent gently. */
  bend: number[]
  smoother: Smoother
}

export class WornOnArm {
  private readonly heights: Float32Array
  /** From where the bones put each vertex at rest to where it was drawn. */
  private readonly offset: Float32Array
  private readonly rest: Float32Array
  /** How much of the arm's turn each vertex takes. */
  private readonly follows: Float32Array
  private readonly loose: Loose | null

  constructor(
    manifest: VnextManifest,
    part: VnextPart,
    private readonly positions: Float32Array,
    drawn: Float32Array,
    private readonly restPose: RestArm,
    girth: ArmGirth,
  ) {
    const count = positions.length / 3
    this.heights = new Float32Array(count)
    this.offset = new Float32Array(positions.length)
    this.rest = positions.slice()
    const side = part.side!
    const at = whereDrawn(manifest, side, positions, drawn)
    for (let v = 0; v < count; v++) {
      const o = v * 3
      const y = positions[o + 1]!
      this.heights[v] = y
      restPose.bones.apply(this.rest, o, y)
      // Skin runs into the shared hand at the wrist; a cuff stays where it was drawn.
      const own = part.material === 'garment' ? 1 : 1 - smoothstep(-60, -8, y)
      for (let z = 0; z < 3; z++) {
        const off = (at[o + z]! - this.rest[o + z]!) * own
        this.offset[o + z] = off
        this.rest[o + z]! += off
      }
    }
    this.follows = followsArm(manifest, part, this.rest)
    this.loose = part.role === 'sleeve' ? this.looseness(part.ring!, girth) : null
  }

  /** Every vertex with the arm so, in the shared arm's space, into `out`. */
  pose(arm: ResolvedArm, bones: ArmBones, out: Float32Array): void {
    const { offset, rest, follows } = this
    const { near } = arm
    out.set(this.positions)
    const { axis, angle } = turnBetween(this.restPose.upper, bones.frame(UPPER))
    const [kx, ky, kz] = axis
    const backCos = Math.cos(angle)
    const backSin = -Math.sin(angle)
    for (let v = 0, o = 0; o < out.length; v++, o += 3) {
      const g = follows[v]!
      if (g === 0) {
        out[o] = rest[o]!
        out[o + 1] = rest[o + 1]!
        out[o + 2] = rest[o + 2]!
        continue
      }
      bones.apply(out, o, this.heights[v]!)
      const x = out[o]! + offset[o]! * near
      const y = out[o + 1]! + offset[o + 1]! * near
      const z = out[o + 2]! + offset[o + 2]! * near
      if (g === 1) {
        out[o] = x
        out[o + 1] = y
        out[o + 2] = z
        continue
      }
      // Between trunk and arm. Straight from one to the other would pinch the shoulder to a thread half way round;
      // the curve is what keeps its girth: turned back to rest, mixed there, and turned part of the way again.
      let d = (kx * x + ky * y + kz * z) * (1 - backCos)
      const h = 1 - g
      const bx = rest[o]! * h + (x * backCos + (ky * z - kz * y) * backSin + kx * d) * g
      const by = rest[o + 1]! * h + (y * backCos + (kz * x - kx * z) * backSin + ky * d) * g
      const bz = rest[o + 2]! * h + (z * backCos + (kx * y - ky * x) * backSin + kz * d) * g
      const c = Math.cos(angle * g)
      const s = Math.sin(angle * g)
      d = (kx * bx + ky * by + kz * bz) * (1 - c)
      const curve = 1 - TAUT
      out[o] = (bx * c + (ky * bz - kz * by) * s + kx * d) * curve + (rest[o]! * h + x * g) * TAUT
      out[o + 1] = (by * c + (kz * bx - kx * bz) * s + ky * d) * curve + (rest[o + 1]! * h + y * g) * TAUT
      out[o + 2] = (bz * c + (kx * by - ky * bx) * s + kz * d) * curve + (rest[o + 2]! * h + z * g) * TAUT
    }
    if (this.loose) this.hangLoose(this.loose, bones, out)
  }

  /** How loose each ring of a sleeve is; null for a sleeve that fits all along. */
  private looseness(ring: number, girth: ArmGirth): Loose | null {
    const { heights, half } = ringGirth(this.positions, ring)
    const count = heights.length
    const arm = heights.map(y => onLine(girth.heights, girth.half, clamp(y, girth.heights[0]!, girth.heights.at(-1)!)))
    const free = heights.map((_, r) => Math.min(...this.follows.subarray(r * ring, (r + 1) * ring)))
    const width = new Smoother(heights, 60).smooth(half)
    const share = new Smoother(heights, 25)
      .smooth(width.map((w, r) => smoothstep(1.3, 1.9, w / arm[r]!) * smoothstep(0.75, 1, free[r]!)))
      .map((v, r) => v * smoothstep(0.75, 1, free[r]!))
    if (!share.some(v => v > 0.02)) return null
    const widest = Math.max(...width)
    const smoother = new Smoother(heights, Math.max(1, 0.45 * widest))
    const middles = smoothedMiddles(this.rest, ring, smoother)
    return {
      share,
      over: new Smoother(heights, 80).smooth(width.map((w, r) => 0.75 * Math.max(0, w - 1.25 * arm[r]!) * share[r]!)),
      middles,
      hang: Array.from({ length: count }, (_, r) => downFrom(alongRings(middles, r))),
      bend: heights.map((y, r) => {
        const reach = 52 + (Math.max(52, 1.7 * widest) - 52) * share[r]!
        return smoothstep(ELBOW_Y - reach, ELBOW_Y + reach, y)
      }),
      smoother,
    }
  }

  private hangLoose(loose: Loose, bones: ArmBones, out: Float32Array): void {
    const { share, over, middles, hang, bend } = loose
    const count = share.length
    const ring = out.length / 3 / count
    const now = smoothedMiddles(out, ring, loose.smoother)
    const upper = turnBetween(this.restPose.upper, bones.frame(UPPER))
    const turned = this.restPose.fore.map(v => rotate(v, ORIGIN, upper.axis, upper.angle)) as Frame
    const fore = turnBetween(turned, bones.frame(FORE))
    const lifted = rotation(ORIGIN, upper.axis, upper.angle)
    const slid: Vec3 = [0, 0, 0]
    for (let r = 0; r < count; r++) {
      const along = alongRings(now, r)
      const k = share[r]!
      if (r > 0) {
        for (let z = 0; z < 3; z++) slid[z]! -= (now[z]![r]! - now[z]![r - 1]!) * SLIDE * k * Math.max(0, along[1])
      }
      if (k === 0) continue
      const down = downFrom(along)
      const place = [0, 1, 2].map(z => now[z]![r]! + (down[z]! - hang[r]![z]!) * over[r]! + slid[z]!)
      const turn = compose(rotation(ORIGIN, fore.axis, fore.angle * bend[r]!), lifted)
      for (let i = r * ring; i < (r + 1) * ring; i++) {
        const o = i * 3
        const x = this.rest[o]! - middles[0]![r]!
        const y = this.rest[o + 1]! - middles[1]![r]!
        const z = this.rest[o + 2]! - middles[2]![r]!
        for (let c = 0; c < 3; c++) {
          const at = turn[c * 4]! * x + turn[c * 4 + 1]! * y + turn[c * 4 + 2]! * z + place[c]!
          out[o + c] = out[o + c]! * (1 - k) + at * k
        }
      }
    }
  }
}

/** Where each vertex was drawn, in the shared arm's space: the arm at rest goes back exactly there. */
function whereDrawn(manifest: VnextManifest, side: VnextSide, positions: Float32Array, drawn: Float32Array): Float32Array {
  const { center: [cx], offsetX } = manifest.drawing
  const lens = new Lens(manifest)
  const { shoulder, scale } = manifest.arms[side]
  const out = new Float32Array(positions.length)
  for (let o = 0; o < out.length; o += 3) {
    const z = -positions[o + 2]!
    const [x, y] = lens.place(drawn[o]! + offsetX, drawn[o + 1]!, z * scale, z * scale + shoulder[2])
    out[o] = ((side === 0 ? x : 2 * cx - x) - shoulder[0]) / scale
    out[o + 1] = (y - shoulder[1]) / scale
    out[o + 2] = z
  }
  return out
}

/** How much of the arm's turn each vertex takes: none on the opening's line or inside it, all of it about an arm's width away. */
function followsArm(manifest: VnextManifest, part: VnextPart, rest: Float32Array): Float32Array {
  const { shoulder, scale, width, opening } = manifest.arms[part.side!]
  const line = opening.map(([x, y]) => [(x - shoulder[0]) / scale, (-y - shoulder[1]) / scale] as const)
  const reach = FOLLOWS_BY * width / scale * (part.role === 'cape' ? CAPE_FOLLOWS : 1)
  const out = new Float32Array(rest.length / 3)
  const top = line[0]!
  const armpit = line.at(-1)!
  for (let v = 0; v < out.length; v++) {
    const x = rest[v * 3]!
    const y = rest[v * 3 + 1]!
    let edge = Infinity
    if (y >= top[1]) {
      edge = top[0]
    }
    else if (y > armpit[1]) {
      let j = 0
      while (y < line[j + 1]![1]) j++
      const a = line[j]!
      const b = line[j + 1]!
      edge = a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])
    }
    if (x > edge) continue
    let away = Infinity
    for (let j = 0; j < line.length - 1; j++) {
      const a = line[j]!
      const ux = line[j + 1]![0] - a[0]
      const uy = line[j + 1]![1] - a[1]
      const t = clamp(((x - a[0]) * ux + (y - a[1]) * uy) / (ux * ux + uy * uy || 1), 0, 1)
      away = Math.min(away, Math.hypot(x - a[0] - ux * t, y - a[1] - uy * t))
    }
    out[v] = smoothstep(0.12 * reach, reach, away)
  }
  return out
}

/** Each ring's middle, smoothed along the arm: x, y and z apart. */
function smoothedMiddles(points: Float32Array, ring: number, smoother: Smoother): number[][] {
  const count = points.length / 3 / ring
  const middles = new Float64Array(count * 3)
  for (let r = 0; r < count; r++) {
    for (let o = r * ring * 3; o < (r + 1) * ring * 3; o += 3) {
      for (let z = 0; z < 3; z++) middles[r * 3 + z]! += points[o + z]! / ring
    }
  }
  return [0, 1, 2].map(z => smoother.smooth(middles, 3, z))
}

/** Which way the arm runs at a ring. */
function alongRings(middles: number[][], r: number): Vec3 {
  const a = Math.max(0, r - 4)
  const b = Math.min(middles[0]!.length - 1, r + 4)
  const d = middles.map(m => m[b]! - m[a]!) as Vec3
  const l = Math.hypot(...d) || 1
  return [d[0] / l, d[1] / l, d[2] / l]
}

/** Down, less what of it runs along the arm. */
function downFrom(along: Vec3): Vec3 {
  return [along[1] * along[0], -1 + along[1] * along[1], along[1] * along[2]]
}
