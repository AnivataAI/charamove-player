// What a surface has from the net of cloth under it (cloth.ts): the net is coarse, the surface was drawn, and each of its
// points goes with the net as if it were fast to it there.

import type { ClothNet } from './cloth'
import type { Vec3 } from './math'
import { clamp, minus } from './math'

/** A net of cloth has its points down about this much of as far apart as round the hem, within so many rows. */
const APART = 0.75
const ROWS = [6, 16] as const

/** As many rows as have the net about as close down as it is round the hem. */
export function rowsOf(positions: Float32Array, ring: number): number {
  const count = positions.length / 3
  const apart = (a: number, b: number) => Math.hypot(positions[a * 3]! - positions[b * 3]!, positions[a * 3 + 1]! - positions[b * 3 + 1]!, positions[a * 3 + 2]! - positions[b * 3 + 2]!)
  let [round, down] = [0, 0]
  for (let i = 0; i < ring; i++) {
    round += apart(count - ring + i, count - ring + (i + 1) % ring)
    for (let v = i; v + ring < count; v += ring) down += apart(v, v + ring) / ring
  }
  return clamp(Math.round(down / (APART * round / (ring / 2))) + 1, ...ROWS)
}

/** What goes slower than this, in metres a second, does not stir the cloth on it, as breath does not: that goes along with it as it hangs. */
const SLOW = 0.008
/** So far from the middle, in metres, a turn is told by. */
export const WIDE = 0.3

/** Whether what cloth hangs on went no faster than that from `last` to `goal`, and round by `turned`. */
export function hardlyMoves(last: Float64Array, goal: Float64Array, turned: number, seconds: number, metre: number): boolean {
  const most = SLOW * seconds
  if (Math.abs(turned) * WIDE > most) return false
  const far = (most * metre) ** 2
  for (let o = 0; o < goal.length; o += 3) {
    if ((goal[o]! - last[o]!) ** 2 + (goal[o + 1]! - last[o + 1]!) ** 2 + (goal[o + 2]! - last[o + 2]!) ** 2 > far) return false
  }
  return true
}

/** The furthest any point went from `last` to `goal`, or by a turn that takes the sides of her `round`. */
export function furthest(last: Float64Array, goal: Float64Array, round: number): number {
  let most = round * round
  for (let o = 0; o < goal.length; o += 3) most = Math.max(most, (goal[o]! - last[o]!) ** 2 + (goal[o + 1]! - last[o + 1]!) ** 2 + (goal[o + 2]! - last[o + 2]!) ** 2)
  return Math.sqrt(most)
}

/** How far from one point of the net to another the vertex `v` of the surface is, 0…1. */
export function shareAlong(net: Float64Array, a: number, b: number, positions: Float32Array, v: number): number {
  const at = (p: ArrayLike<number>, i: number): Vec3 => [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!]
  const way = minus(at(net, b), at(net, a))
  const to = minus(at(positions, v), at(net, a))
  return clamp((to[0] * way[0] + to[1] * way[1] + to[2] * way[2]) / (way[0] ** 2 + way[1] ** 2 + way[2] ** 2 || 1), 0, 1)
}

/** How the cloth is turned at each point of its net, `moved` from how it was drawn, less not turned at all: nine numbers a point into `out`. */
export function turnedNet({ rest, across, rows, closed }: Pick<ClothNet, 'rest' | 'across' | 'rows' | 'closed'>, moved: ArrayLike<number>, out: Float64Array): Float64Array {
  const f = FRAMES
  for (let i = 0; i < rows * across; i++) {
    const up = (i < across ? i : i - across) * 3
    const low = (i < (rows - 1) * across ? i + across : i) * 3
    const left = (i % across > 0 ? i - 1 : closed ? i - 1 + across : i) * 3
    const right = ((i + 1) % across > 0 ? i + 1 : closed ? i + 1 - across : i) * 3
    for (let k = 0; k < 18; k += 9) {
      const now = k ? 1 : 0
      let x = rest[low]! + now * moved[low]! - rest[up]! - now * moved[up]!
      let y = rest[low + 1]! + now * moved[low + 1]! - rest[up + 1]! - now * moved[up + 1]!
      let z = rest[low + 2]! + now * moved[low + 2]! - rest[up + 2]! - now * moved[up + 2]!
      let l = Math.sqrt(x * x + y * y + z * z) || 1
      x /= l
      y /= l
      z /= l
      let a = rest[right]! + now * moved[right]! - rest[left]! - now * moved[left]!
      let b = rest[right + 1]! + now * moved[right + 1]! - rest[left + 1]! - now * moved[left + 1]!
      let c = rest[right + 2]! + now * moved[right + 2]! - rest[left + 2]! - now * moved[left + 2]!
      const s = a * x + b * y + c * z
      a -= s * x
      b -= s * y
      c -= s * z
      l = Math.sqrt(a * a + b * b + c * c) || 1
      a /= l
      b /= l
      c /= l
      f[k] = x
      f[k + 1] = y
      f[k + 2] = z
      f[k + 3] = a
      f[k + 4] = b
      f[k + 5] = c
      f[k + 6] = y * c - z * b
      f[k + 7] = z * a - x * c
      f[k + 8] = x * b - y * a
    }
    for (let r = 0; r < 3; r++) {
      for (let c = 0; c < 3; c++) out[i * 9 + r * 3 + c] = f[9 + r]! * f[c]! + f[12 + r]! * f[3 + c]! + f[15 + r]! * f[6 + c]! - (r === c ? 1 : 0)
    }
  }
  return out
}
const FRAMES = new Float64Array(18)

/** The longest way back it goes at this share a step, and it comes to its full pace in so many steps. */
const LAST = 0.03
const SETS_OUT = 60
/** Of its speed so much is left after a step on the way. */
const RUNS_OUT = 0.92

/**
 * Cloth that has come to rest near how it was drawn, a fold still caught maybe, goes back there as one, `n` steps after it
 * set out: none of it by more than `pace` a step, however far, so that nobody sees it go. It is not worked out meanwhile:
 * a fold cannot come out with a snap. How far the furthest is from there yet.
 */
export function goesBack(points: Float64Array, speed: Float64Array, home: Float64Array, hangs: Float64Array | null, seconds: number, pace: number, n: number): number {
  let most = 0
  for (let o = 0; o < points.length; o += 3) {
    let far = 0
    for (let i = o; i < o + 3; i++) {
      points[i] = points[i]! + speed[i]! * seconds
      speed[i] = speed[i]! * RUNS_OUT
      const d = points[i]! - home[i]! - (hangs ? hangs[i]! : 0)
      far += d * d
    }
    most = Math.max(most, far)
  }
  most = Math.sqrt(most)
  if (most === 0) return 0
  const left = 1 - Math.min(LAST * most, pace * Math.min(1, n / SETS_OUT)) / most
  for (let o = 0; o < points.length; o++) {
    const at = home[o]! + (hangs ? hangs[o]! : 0)
    points[o] = at + (points[o]! - at) * left
  }
  return most * left
}
