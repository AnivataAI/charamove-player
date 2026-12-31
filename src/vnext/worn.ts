// What lies on an arm: its skin, sleeves, capes and bands. At rest each goes back exactly to where it was drawn. As
// the arm is lifted, what is near the shoulder turns only part of the way and is drawn taut between trunk and arm, and
// a sleeve wider than the arm in it hangs down from it and slides back toward the shoulder.

import type { ArmBones, ResolvedArm, Wring } from './arm'
import type { VnextManifest, VnextPart, VnextSide } from './format'
import type { Frame, Vec3 } from './math'
import { ELBOW } from './arm'
import { Lens } from './lens'
import { clamp, compose, cross, DEG, onLine, rotate, rotation, smoothstep, turnBetween } from './math'

/** How much of the way between trunk and arm is drawn straight, the rest along the curve of the turn. */
const TAUT = 0.9
/** How far from the opening, in arm's widths, cloth has come all the way with the arm. */
const FOLLOWS_BY = 0.9
/** How far below the top of the shoulder an arm's own armpit is, in arm's widths; and how far out along it the shoulder is round. */
const ARMPIT = 1.15
const SHOULDER_FOLLOWS = 0.4
/** Skin between trunk and arm is not drawn as taut as cloth. */
const SKIN_TAUT = 0.5
/** By which height an arm's skin is the shared hand's, and over how many times as long as it is off there. */
const INTO_HAND = -8
const INTO_HAND_OVER = 6
/** A cape lies over the shoulder and follows later. */
const CAPE_FOLLOWS = 1.6
/** How far what is too wide slides back down a raised arm. */
const SLIDE = 0.2
/** Cloth that hangs from a level arm closes to the arm at its sides, by no more than this, and is so much the longer downwards. */
const CLOSES = 0.38
const LONGER = 0.35
/** Heights on the shared arm that tell how the upper arm and the forearm lie. */
const UPPER = -800
const FORE = -200
const ELBOW_Y = ELBOW[1]
const ORIGIN: Vec3 = [0, 0, 0]
const UP: Vec3 = [0, 1, 0]
const SHOULDER_Y = -929
/** How far an arm may turn about its own length with the shoulder drawn across that; what is more is wrung out of it down the upper arm, every ring as a whole. */
const WRINGS = 80 * DEG
/** Turned further than that it lets go of what it took too, so much of each degree more, down to this. */
const GIVES = 0.6
const LEFT = 20 * DEG
/** Once so much of that is in the arm, its skin goes round and its shape does not. */
const KEPT = 0.7
/** Near half a turn from the middle, where the count goes over from one way round to the other, nothing is wrung out: so both ways come to the same there. */
const PARTS = [140 * DEG, 180 * DEG] as const
/** The middle of all the ways round a lifted arm is turned: past half a turn from there it is counted the other way round. The same however far it is lifted, or the count would go over while the arm only rises. */
const MIDDLE = 90 * DEG
/** An arm near the body keeps the shoulder it has: there a small move of the elbow turns it far about its length, and wringing that out would throw the sleeve round. All of it is wrung out only once the arm is lifted so far. */
const LIFTED = [35 * DEG, 65 * DEG] as const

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
  /** How much wider than the arm in it each ring is: what it may close by at its sides. */
  spare: number[]
}

export class WornOnArm {
  readonly heights: Float32Array
  /** From where the bones put each vertex at rest to where it was drawn. */
  private readonly offset: Float32Array
  /** Where each vertex was drawn, in the shared arm's space. */
  private readonly rest: Float32Array
  readonly ring: number
  /** How much of the arm's turn each vertex takes. */
  readonly follows: Float32Array
  private readonly loose: Loose | null
  private taut: number
  /** Whether it is the arm's own skin. */
  private readonly skin: boolean
  /** The arm's own armpit, as a height on the shared arm. */
  private readonly armpit: number

  constructor(
    manifest: VnextManifest,
    part: VnextPart,
    private readonly positions: Float32Array,
    drawn: Float32Array,
    private readonly restPose: RestArm,
    girth: ArmGirth,
  ) {
    const count = positions.length / 3
    this.ring = part.ring!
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
      for (let z = 0; z < 3; z++) this.offset[o + z] = at[o + z]! - this.rest[o + z]!
    }
    // Skin runs into the shared hand at the wrist, the slower the further that is from where it was drawn: else its rings would be pushed through one another. A cuff stays where it was drawn.
    let far = 0
    if (part.material !== 'garment') this.heights.forEach((y, v) => far = Math.abs(y + 34) > 34 ? far : Math.max(far, Math.hypot(...this.offset.subarray(v * 3, v * 3 + 3))))
    const from = INTO_HAND - clamp(far * INTO_HAND_OVER, 52, 320)
    for (let v = 0; v < count; v++) {
      const own = part.material === 'garment' ? 1 : 1 - smoothstep(from, INTO_HAND, this.heights[v]!)
      for (let o = v * 3; o < v * 3 + 3; o++) this.rest[o]! += this.offset[o]! *= own
    }
    this.skin = part.role === 'arm'
    this.taut = this.skin ? SKIN_TAUT : TAUT
    const { shoulder, scale, opening } = manifest.arms[side]
    this.armpit = Math.min(SHOULDER_Y + (opening.at(-1)![1] + shoulder[1]) / scale, UPPER + 220)
    this.follows = followsArm(manifest, part, this.rest)
    this.loose = part.role === 'sleeve' ? this.looseness(part.ring!, girth) : null
  }

  /** Every vertex with the arm so, in the shared arm's space, into `out`. */
  pose(arm: ResolvedArm, bones: ArmBones, out: Float32Array): void {
    this.turn(arm, bones, out, 0, 0, out.length)
    if (this.loose) this.hangLoose(this.loose, bones, out)
  }

  /** Goes round the shoulder just as the skin in it does: cloth that is told where that is lies on it, and is not drawn through it. */
  asSkin(): void {
    this.taut = SKIN_TAUT
  }

  get drawn(): Float32Array {
    return this.rest
  }

  /** One ring of it so, as the arm alone has it, into `out` from `at` on. */
  poseRing(arm: ResolvedArm, bones: ArmBones, r: number, out: Float32Array, at: number): void {
    const size = this.ring * 3
    this.turn(arm, bones, out, at, r * size, size)
  }

  private turn(arm: ResolvedArm, bones: ArmBones, out: Float32Array, at: number, first: number, size: number): void {
    const { offset, rest, follows, taut } = this
    const { near } = arm
    out.set(this.positions.subarray(first, first + size), at)
    const wrung = bones.wring?.by ?? wrungBy(this.restPose.upper, bones.frame(UPPER))
    const { axis, angle } = turnBetween(this.restPose.upper, bones.frame(UPPER))
    if (wrung !== 0) {
      this.turnWrung(bones, out, at, first, size, near, wrung)
      return
    }
    const [kx, ky, kz] = axis
    const backCos = Math.cos(angle)
    const backSin = -Math.sin(angle)
    for (let n = 0; n < size; n += 3) {
      const o = at + n
      const f = first + n
      const v = f / 3
      const g = follows[v]!
      if (g === 0) {
        out[o] = rest[f]!
        out[o + 1] = rest[f + 1]!
        out[o + 2] = rest[f + 2]!
        continue
      }
      bones.apply(out, o, this.heights[v]!)
      const x = out[o]! + offset[f]! * near
      const y = out[o + 1]! + offset[f + 1]! * near
      const z = out[o + 2]! + offset[f + 2]! * near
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
      const bx = rest[f]! * h + (x * backCos + (ky * z - kz * y) * backSin + kx * d) * g
      const by = rest[f + 1]! * h + (y * backCos + (kz * x - kx * z) * backSin + ky * d) * g
      const bz = rest[f + 2]! * h + (z * backCos + (kx * y - ky * x) * backSin + kz * d) * g
      const c = Math.cos(angle * g)
      const s = Math.sin(angle * g)
      d = (kx * bx + ky * by + kz * bz) * (1 - c)
      const curve = 1 - taut
      out[o] = (bx * c + (ky * bz - kz * by) * s + kx * d) * curve + (rest[f]! * h + x * g) * taut
      out[o + 1] = (by * c + (kz * bx - kx * bz) * s + ky * d) * curve + (rest[f + 1]! * h + y * g) * taut
      out[o + 2] = (bz * c + (kx * by - ky * bx) * s + kz * d) * curve + (rest[f + 2]! * h + z * g) * taut
    }
  }

  /** How much of what the arm is wrung by has gone into it at a height: none at the armpit, all at the elbow. */
  private wrungAt(y: number): number {
    return smoothstep(this.armpit, ELBOW_Y, y)
  }

  /**
   * The same for an arm turned so far about its own length that a ring drawn across that would close: both the arm and what it is
   * drawn from are turned by what is too much, each its part, so that between them there is never more than the shoulder can take.
   */
  private turnWrung(bones: ArmBones, out: Float32Array, at: number, first: number, size: number, near: number, wrung: number): void {
    const { offset, rest, follows, taut } = this
    const from = unit(this.restPose.upper[1])
    const now = bones.wring?.upper ?? bones.frame(UPPER)
    const to = unit(now[1])
    // The arm with none of what is too much in it.
    const { axis, angle } = turnBetween(this.restPose.upper, now.map(v => rotate(v, ORIGIN, to, -wrung)) as Frame)
    for (let n = 0; n < size; n += 3) {
      const o = at + n
      const f = first + n
      const v = f / 3
      const g = follows[v]!
      const drawn: Vec3 = [rest[f]!, rest[f + 1]!, rest[f + 2]!]
      if (g === 0) {
        out.set(drawn, o)
        continue
      }
      const share = this.wrungAt(this.heights[v]!)
      const held = -wrung * (1 - share)
      if (this.skin && held !== 0) this.keepShape(out, o, v, wrung)
      if (this.skin && !bones.wring && held !== 0) out.set(rotate([out[o]!, out[o + 1]!, out[o + 2]!], ELBOW, UP, held), o)
      bones.apply(out, o, this.heights[v]!)
      const there: Vec3 = [out[o]! + offset[f]! * near, out[o + 1]! + offset[f + 1]! * near, out[o + 2]! + offset[f + 2]! * near]
      const p = this.skin ? there : rotate(there, ORIGIN, to, held)
      if (g === 1) {
        out.set(p, o)
        continue
      }
      const a = rotate(drawn, ORIGIN, from, wrung * share)
      const back = rotate(p, ORIGIN, axis, -angle)
      const curved = rotate([0, 1, 2].map(z => a[z]! * (1 - g) + back[z]! * g) as Vec3, ORIGIN, axis, angle * g)
      for (let z = 0; z < 3; z++) out[o + z] = curved[z]! * (1 - taut) + (a[z]! * (1 - g) + p[z]! * g) * taut
    }
  }

  /** How far an arm so is turned about its own length past what the shoulder takes; none if it is not. */
  wringIn(bones: ArmBones): Wring | undefined {
    const upper = bones.frame(UPPER)
    const by = wrungBy(this.restPose.upper, upper)
    return by === 0 ? undefined : { by, upper, held: y => -by * (1 - this.wrungAt(y)), kept: y => this.keptAt(y) }
  }

  /**
   * How far each vertex faced the light as drawn, into `out`; of an arm that is wrung, what was drawn where it lies now. The light
   * goes by where a side of the arm has come to, not by which side it is: else the wrung part would be in a shade of its own.
   */
  litAsDrawn(bones: ArmBones, light: Float32Array, out: Float32Array): boolean {
    const wrung = bones.wring?.by ?? 0
    if (wrung === 0 && !this.relit) return false
    out.set(light)
    this.relit = wrung !== 0
    if (!this.relit) return true
    this.round ??= this.angles()
    for (let v = 0; v < light.length; v++) {
      const held = bones.wring!.held(this.heights[v]!)
      if (held !== 0) out[v] = this.readRound(light, v, held)
    }
    return true
  }

  /** How much of the arm's shape stays where it was at a height while its skin goes round: by some way down from the armpit, all of it. An arm is broader than it is deep, and would have a waist where it is half way round. */
  private keptAt(y: number): number {
    return smoothstep(0, KEPT, this.wrungAt(y))
  }

  private keepShape(out: Float32Array, o: number, v: number, wrung: number): void {
    const { ring } = this
    const first = Math.floor(v / ring) * ring
    if (this.shaped.first !== first || this.shaped.wrung !== wrung) this.shape(first, wrung)
    const k = this.shaped.by[v - first]!
    out[o] = ELBOW[0] + (out[o]! - ELBOW[0]) * k
    out[o + 2] = out[o + 2]! * k
  }

  /** By how much each vertex of a ring is brought out or in so that its shape stays where it was, and it as big round as before. */
  private shape(first: number, wrung: number): void {
    const { ring, positions } = this
    const round = this.round ??= this.angles()
    const by = new Float32Array(ring)
    for (let i = 0; i < ring; i++) {
      const v = first + i
      const y = this.heights[v]!
      const held = -wrung * (1 - this.wrungAt(y))
      by[i] = 1 + (this.readRound(round.far, v, held) / round.far[v]! - 1) * this.keptAt(y)
    }
    let [was, is] = [0, 0]
    for (let i = 0; i < ring; i++) {
      const j = (i + 1) % ring
      const [a, b] = [(first + i) * 3, (first + j) * 3]
      const area = (positions[a]! - ELBOW[0]) * positions[b + 2]! - (positions[b]! - ELBOW[0]) * positions[a + 2]!
      was += area
      is += area * by[i]! * by[j]!
    }
    const whole = Math.sqrt(was / is) || 1
    this.shaped = { first, wrung, by: by.map(k => k * whole) }
  }

  private shaped = { first: -1, wrung: 0, by: new Float32Array(0) }

  /** Of numbers to a vertex, that on its ring where the vertex comes to if it is turned by `held`. */
  private readRound(of: Float32Array, v: number, held: number): number {
    const { ring } = this
    const { angle, order } = this.round!
    const r = Math.floor(v / ring) * ring
    const whole = 2 * Math.PI
    const at = angle[v]! + held
    const to = at - whole * Math.floor(at / whole)
    let j = 0
    for (let end = ring; j < end;) {
      const half = (j + end) >> 1
      if (angle[order[r + half]!]! <= to) j = half + 1
      else end = half
    }
    const [a, b] = [order[r + (j + ring - 1) % ring]!, order[r + j % ring]!]
    const from = angle[a]! - (j === 0 ? whole : 0)
    return of[a]! + (of[b]! - of[a]!) * (to - from) / (angle[b]! + (j === ring ? whole : 0) - from || 1)
  }

  private relit = false
  /** Where round its ring each vertex lies, 0…2π, how far from the bone, and each ring's vertices in that order. */
  private round: { angle: Float32Array, far: Float32Array, order: Uint16Array } | null = null

  private angles(): { angle: Float32Array, far: Float32Array, order: Uint16Array } {
    const { positions, ring } = this
    const angle = new Float32Array(positions.length / 3)
    const far = new Float32Array(angle.length)
    const order = new Uint16Array(angle.length)
    for (let r = 0; r < angle.length; r += ring) {
      for (let i = r; i < r + ring; i++) {
        const [x, z] = [positions[i * 3]! - ELBOW[0], positions[i * 3 + 2]!]
        angle[i] = (Math.atan2(x, z) + 2 * Math.PI) % (2 * Math.PI)
        far[i] = Math.hypot(x, z)
      }
      order.set(Array.from({ length: ring }, (_, i) => r + i).sort((a, b) => angle[a]! - angle[b]!), r)
    }
    return { angle, far, order }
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
      spare: width.map((w, r) => clamp(1 - 1.15 * arm[r]! / w, 0, CLOSES)),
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
    const wrung = wrungBy(this.restPose.upper, bones.frame(UPPER))
    const from = unit(this.restPose.upper[1])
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
      const all = compose(rotation(ORIGIN, fore.axis, fore.angle * bend[r]!), lifted)
      const turn = wrung === 0 ? all : compose(all, rotation(ORIGIN, from, -wrung * (1 - this.wrungAt(this.heights[r * ring]!))))
      const level = Math.hypot(...down)
      const closes = k * loose.spare[r]! * Math.max(0, smoothstep(0.25, 0.8, level) - smoothstep(0.25, 0.8, Math.hypot(...hang[r]!)))
      const under: Vec3 = level > 1e-3 ? [down[0] / level, down[1] / level, down[2] / level] : [0, -1, 0]
      const beside = cross(along, under)
      for (let i = r * ring; i < (r + 1) * ring; i++) {
        const o = i * 3
        const x = this.rest[o]! - middles[0]![r]!
        const y = this.rest[o + 1]! - middles[1]![r]!
        const z = this.rest[o + 2]! - middles[2]![r]!
        const at = [0, 1, 2].map(c => turn[c * 4]! * x + turn[c * 4 + 1]! * y + turn[c * 4 + 2]! * z) as Vec3
        const aside = closes * (at[0] * beside[0] + at[1] * beside[1] + at[2] * beside[2])
        const below = closes * LONGER * (at[0] * under[0] + at[1] * under[1] + at[2] * under[2])
        for (let c = 0; c < 3; c++) out[o + c] = out[o + c]! * (1 - k) + (at[c]! - aside * beside[c]! + below * under[c]! + place[c]!) * k
      }
    }
  }
}

function unit([x, y, z]: Vec3): Vec3 {
  const l = Math.hypot(x, y, z) || 1
  return [x / l, y / l, z / l]
}

/** By how much more than a shoulder can take the upper arm is turned about its own length, besides being lifted. */
/** How far an upper arm so is lifted from how it was drawn, and turned about its own length past that, counted from the middle of all ways; in degrees. */
export function turnOf(rest: Frame, now: Frame): { swing: number, turn: number } {
  const from = unit(rest[1])
  const to = unit(now[1])
  const across = cross(from, to)
  const size = Math.hypot(...across)
  const swing = Math.atan2(size, from[0] * to[0] + from[1] * to[1] + from[2] * to[2])
  const a = unit(size > 1e-6 ? rotate(rest[0], ORIGIN, unit(across), swing) : rest[0])
  const b = unit(now[0])
  const c = cross(a, b)
  const turn = Math.atan2(c[0] * to[0] + c[1] * to[1] + c[2] * to[2], a[0] * b[0] + a[1] * b[1] + a[2] * b[2])
  return { swing: swing / DEG, turn: (turn - 2 * Math.PI * Math.round((turn - MIDDLE) / (2 * Math.PI))) / DEG }
}

function wrungBy(rest: Frame, now: Frame): number {
  const from = unit(rest[1])
  const to = unit(now[1])
  const across = cross(from, to)
  const size = Math.hypot(...across)
  const swing = Math.atan2(size, from[0] * to[0] + from[1] * to[1] + from[2] * to[2])
  const a = unit(size > 1e-6 ? rotate(rest[0], ORIGIN, unit(across), swing) : rest[0])
  const b = unit(now[0])
  const c = cross(a, b)
  const turn = Math.atan2(c[0] * to[0] + c[1] * to[1] + c[2] * to[2], a[0] * b[0] + a[1] * b[1] + a[2] * b[2])
  const whole = 2 * Math.PI
  const counted = turn - whole * Math.round((turn - MIDDLE) / whole)
  const over = Math.abs(counted) - WRINGS
  if (over <= 0) return 0
  return Math.sign(counted) * (over + Math.min(WRINGS - LEFT, over * GIVES)) * (1 - smoothstep(...PARTS, Math.abs(counted - MIDDLE))) * smoothstep(...LIFTED, swing)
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
  let line = opening.map(([x, y]) => [(x - shoulder[0]) / scale, (-y - shoulder[1]) / scale] as const)
  // A sleeve hangs from the whole of its opening; the arm in it grows out of the body only down to its own armpit.
  if (part.role === 'arm') line = above(line, line[0]![1] - ARMPIT * width / scale)
  const reach = FOLLOWS_BY * width / scale * (part.role === 'cape' ? CAPE_FOLLOWS : part.role === 'arm' ? SHOULDER_FOLLOWS / FOLLOWS_BY : 1)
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

/** So much of a line that runs down as lies above a height. */
function above(line: readonly (readonly [number, number])[], low: number): (readonly [number, number])[] {
  const end = line.findIndex(([, y]) => y < low)
  if (end <= 0) return [...line]
  const [a, b] = [line[end - 1]!, line[end]!]
  return [...line.slice(0, end), [a[0] + (b[0] - a[0]) * (low - a[1]) / (b[1] - a[1]), low]]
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
