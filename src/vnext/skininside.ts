// What is seen of a sleeve that is cloth goes nowhere into the arm in it: the net it goes with is coarse (sleeve.ts), and
// has the arm as round. Only its looks are moved; the cloth itself knows nothing of it.

import type { Vec3 } from './math'
import { clamp, cross, smoothstep, unit } from './math'
import { CORE } from './sleeve'

/** What is seen of the cloth is so many pixels off the skin; how far that reaches is told in so many directions round the arm. */
const CLEAR = 2.5
/** Near the shoulder, where it goes with the trunk in part and the net does not lie on the arm, so much more, from here to here on the shared arm. */
const CLEAR_MORE = 4
const SHOULDER = [-640, -760] as const
const WAYS = 32
/** There a lifted arm bends as sharply as at the elbow, and from one piece of the bone to the next what is let out goes another way: over so many rings either way that is made even. */
const EVENS = 6
/** In the bend of the elbow, what is further in than this, in pixels, does not lie on that side of the arm but hangs across it; so much more a unit of the shared arm once so far from there. */
const PAST = 13
const PAST_MORE = 0.3
const BEND = [-429, 120] as const
/** On the outside of the bend all that is in the skin only lags behind it, and is let out from so much deeper. */
const PAST_OUTSIDE = 4
/** There the elbow comes to a point between two of the CORE heights: so much more off it, so far up and down from it. */
const POINT = 4
const POINT_LONG = [60, 160] as const

/** Of each vertex of a garment, about which of the arm's CORE heights it is, how far it was drawn in the skin, how far in it still lies on the arm, how far off that it is kept, and how much more round the point of the elbow. */
export interface Clearing { nearest: Uint8Array, within: Float32Array, past: Float32Array, off: Float32Array, point: Float32Array, ring?: number, even?: Float32Array }

export class SkinInside {
  /** The middle of the skin itself, that has an elbow (arm.ts); two ways out of it at right angles; and how far it reaches each way. */
  private readonly bones = new Float64Array(CORE * 3)
  private readonly sides = new Float64Array(CORE * 6)
  private readonly reach = new Float64Array(CORE * WAYS)
  /** Its furthest at each height. */
  private readonly most = new Float64Array(CORE)

  /** How far each vertex near the shoulder is let out. */
  private lets = new Float32Array(0)

  /** Which of the CORE is at the elbow. */
  private elbow = 0

  /** `widest` is how far from its middle the skin is nowhere. */
  constructor(private readonly widest: number) {}

  /** What the garment `drawn` needs, its vertices at `heights` on the shared arm and that told at `at`; `over` more off it. */
  of(drawn: Float32Array, heights: Float32Array, at: readonly number[], over = 0, ring = 0): Clearing {
    const near = (y: number) => at.reduce((best, h, k) => Math.abs(h - y) < Math.abs(at[best]! - y) ? k : best, 0)
    this.elbow = near(BEND[0])
    const clearing: Clearing = {
      nearest: Uint8Array.from(heights, near),
      within: new Float32Array(heights.length),
      past: heights.map(y => PAST + PAST_MORE * Math.max(0, Math.abs(y - BEND[0]) - BEND[1])),
      off: heights.map(y => CLEAR + CLEAR_MORE * (1 - smoothstep(SHOULDER[1], SHOULDER[0], y)) + over),
      point: heights.map(y => POINT * (1 - smoothstep(...POINT_LONG, Math.abs(y - BEND[0])))),
    }
    this.clear(drawn, clearing)
    if (ring > 0) Object.assign(clearing, { ring, even: Float32Array.from({ length: heights.length / ring }, (_, r) => 1 - smoothstep(SHOULDER[1], SHOULDER[0], heights[r * ring]!)) })
    return clearing
  }

  /** How far the skin at each of CORE heights reaches from its middle, in WAYS directions round the bone. */
  gather(points: Float32Array, ring: number): void {
    const { bones: c, reach, sides, most } = this
    c.fill(0)
    for (let v = 0; v < points.length / 3; v++) {
      for (let z = 0; z < 3; z++) c[Math.floor(v / ring) * 3 + z]! += points[v * 3 + z]! / ring
    }
    for (let k = 0; k < CORE; k++) {
      const [a, b] = [Math.max(0, k - 1) * 3, Math.min(CORE - 1, k + 1) * 3]
      const along = unit([c[b]! - c[a]!, c[b + 1]! - c[a + 1]!, c[b + 2]! - c[a + 2]!])
      const front = unit(cross(along, Math.abs(along[2]) < 0.8 ? [0, 0, 1] : [1, 0, 0]))
      sides.set([...front, ...cross(along, front)], k * 6)
      most[k] = 0
      for (let w = 0; w < WAYS; w++) {
        const f = k * 6
        const u = ROUND[w * 2]!
        const v = ROUND[w * 2 + 1]!
        const x = sides[f]! * u + sides[f + 3]! * v
        const y = sides[f + 1]! * u + sides[f + 4]! * v
        const z = sides[f + 2]! * u + sides[f + 5]! * v
        const from = c[k * 3]! * x + c[k * 3 + 1]! * y + c[k * 3 + 2]! * z
        let furthest = 0
        for (let i = k * ring * 3; i < (k + 1) * ring * 3; i += 3) {
          const far = points[i]! * x + points[i + 1]! * y + points[i + 2]! * z - from
          if (far > furthest) furthest = far
        }
        reach[k * WAYS + w] = furthest
        if (furthest > most[k]!) most[k] = furthest
      }
    }
  }

  private bend(): Vec3 {
    const { bones: c } = this
    const [e, last] = [this.elbow * 3, (CORE - 1) * 3]
    const up = unit([c[0]! - c[e]!, c[1]! - c[e + 1]!, c[2]! - c[e + 2]!])
    const down = unit([c[last]! - c[e]!, c[last + 1]! - c[e + 1]!, c[last + 2]! - c[e + 2]!])
    return [up[0] + down[0], up[1] + down[1], up[2] + down[2]]
  }

  /** As clear(), for a garment in rings from the shoulder down: at the shoulder no two of them are let out very differently. */
  clearEvenly(points: Float32Array, clearing: Clearing, near: number): void {
    const { even, ring } = clearing
    if (!even || !ring) return this.clear(points, clearing, near)
    let to = 0
    while (to < even.length && even[to]! > 0) to++
    const rows = Math.min(even.length, to + EVENS)
    const size = rows * ring * 3
    if (this.lets.length < size) this.lets = new Float32Array(size)
    const { lets } = this
    for (let o = 0; o < size; o++) lets[o] = points[o]!
    this.clear(points, clearing, near)
    let any = false
    for (let o = 0; o < size; o++) {
      lets[o] = points[o]! - lets[o]!
      any ||= lets[o] !== 0
    }
    if (!any) return
    for (let r = 0; r < to; r++) {
      for (let o = r * ring * 3; o < (r + 1) * ring * 3; o++) {
        let sum = 0
        let all = 0
        for (let k = -EVENS; k <= EVENS; k++) {
          if (r + k < 0 || r + k >= rows) continue
          const much = EVENS + 1 - (k < 0 ? -k : k)
          sum += lets[o + k * ring * 3]! * much
          all += much
        }
        points[o] = points[o]! + (sum / all - lets[o]!) * even[r]!
      }
    }
  }

  /**
   * The net is coarse and the arm in it told as round; what is seen of the cloth goes nowhere into the skin there really
   * is, or not more than as drawn, `near` of it. Without `near` it is only looked at how far each vertex is in.
   */
  clear(points: Float32Array, { nearest, within, past, off, point }: Clearing, near?: number): void {
    const { bones: c, reach, sides, most } = this
    const widest = this.widest + CLEAR + CLEAR_MORE + 2 * POINT
    // The way into the bend of the arm, the longer the more it is bent.
    const [ix, iy, iz] = this.bend()
    // Which piece of the bone (x, y, z) is at, how far along it, and how far off, squared.
    for (let v = 0, o = 0; o < points.length; v++, o += 3) {
      const x = points[o]!
      const y = points[o + 1]!
      const z = points[o + 2]!
      let least = Infinity
      let piece = 0
      let share = 0
      const from = Math.min(nearest[v]!, CORE - 2)
      // Down the arm from there as long as it comes nearer, then up.
      for (let k = from, way = 1; k >= 0;) {
        const e = k * 3
        const ux = c[e + 3]! - c[e]!
        const uy = c[e + 4]! - c[e + 1]!
        const uz = c[e + 5]! - c[e + 2]!
        const t = clamp(((x - c[e]!) * ux + (y - c[e + 1]!) * uy + (z - c[e + 2]!) * uz) / (ux * ux + uy * uy + uz * uz || 1), 0, 1)
        const u = x - c[e]! - ux * t
        const w = y - c[e + 1]! - uy * t
        const h = z - c[e + 2]! - uz * t
        const far = u * u + w * w + h * h
        const nearer = far < least
        if (nearer) {
          least = far
          piece = k
          share = t
        }
        if (way > 0 && (!nearer || k === CORE - 2)) {
          way = -1
          k = from - 1
        }
        else if (!nearer) {
          break
        }
        else {
          k += way
        }
      }
      if (least > widest * widest || least < 1e-6) continue
      // Most of it is nowhere near the skin.
      const l = Math.sqrt(least)
      if (l > Math.max(most[piece]!, most[piece + 1]!) + off[v]! + point[v]! * 2) {
        if (near === undefined) within[v] = 0
        continue
      }
      const a = piece * 3
      const dx = (x - c[a]! * (1 - share) - c[a + 3]! * share) / l
      const dy = (y - c[a + 1]! * (1 - share) - c[a + 4]! * share) / l
      const dz = (z - c[a + 2]! * (1 - share) - c[a + 5]! * share) / l
      const outside = Math.max(0, -(dx * ix + dy * iy + dz * iz))
      let out = off[v]! + point[v]! * outside - l
      for (let n = 0; n < 2; n++) {
        const k = piece + n
        const f = k * 6
        const round = around(dx * sides[f]! + dy * sides[f + 1]! + dz * sides[f + 2]!, dx * sides[f + 3]! + dy * sides[f + 4]! + dz * sides[f + 5]!) * WAYS
        const i = Math.floor(round)
        const there = reach[k * WAYS + i % WAYS]!
        out += (there + (reach[k * WAYS + (i + 1) % WAYS]! - there) * (round - i)) * (n === 0 ? 1 - share : share)
      }
      if (near === undefined) within[v] = Math.max(0, out)
      else out -= within[v]! * near
      const deep = past[v]! * (1 + PAST_OUTSIDE * outside)
      if (near === undefined || out <= 0 || out >= 2 * deep) continue
      out *= 1 - smoothstep(deep, 2 * deep, out)
      points[o] = x + dx * out
      points[o + 1] = y + dy * out
      points[o + 2] = z + dz * out
    }
  }
}

/** How far round (x, y) is, 0…1, with no angle worked out; and the angle that is. */
function around(x: number, y: number): number {
  const s = y / (Math.abs(x) + Math.abs(y) || 1)
  return x < 0 ? (2 - s) / 4 : s < 0 ? (4 + s) / 4 : s / 4
}
function angleOf(round: number): number {
  const s = round < 0.25 ? round * 4 : round < 0.75 ? 2 - round * 4 : round * 4 - 4
  const c = (1 - Math.abs(s)) * (round < 0.25 || round >= 0.75 ? 1 : -1)
  return Math.atan2(s, c)
}
/** Each of those ways, as a point on a circle. */
const ROUND = Float64Array.from({ length: WAYS * 2 }, (_, n) => (n % 2 ? Math.sin : Math.cos)(angleOf((n >> 1) / WAYS)))
