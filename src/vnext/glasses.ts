// The arms of glasses: which of an ornament they are, and what of them comes before the hair.

import type { VnextOrnament } from './format'
import { clamp, cross, dot, smoothstep } from './math'

/** How far behind its seat, of its size, a vertex of an ornament lies at most to count as before the head: the arms of glasses go on back along it. */
const BACK = 0.15
/** Looked at from the back in slices this deep, of its size, an arm goes on forward for as long as it is no wider than this from side to side: what it is hinged to is. */
const SLICE = 0.025
const NARROW = 0.04
/** An arm is bent if it goes this much of its ornament's size above the line from its hinge to its tip; before the bend it fades over this share of itself. */
const BENT = 0.012
const FADES = 0.2
/** From a turn of the head this far to this far, in radians, the arm of glasses there comes before the hair, if it is to. */
const ARM_SHOWS = [0.05, 0.25] as const
/** One told what hair it goes under comes out from its front on back, all of it by the second of these: less than a head without keys for its turn turns. */
const ARM_COMES_OUT = [0, 0.18] as const
/** By so much of a turn it is as near the viewer as all of it is to be: before that, as near as its front, which straight on is no nearer than without. */
const ARM_NEARS = [0, 0.03] as const
/** So much of it, up to where it is out, goes over into the hair. */
export const COMING = 0.12
/** And how far to have the front of an arm on the side turned away gone, and what is behind that: it would only show through the lens. */
const FRONT_GOES = [0, 0.12] as const
const ARM_GOES = [0, 0.05] as const
/** And from its being raised this far to this far their ends go into the hair. */
const ENDS_GO = [0.08, 0.13] as const
/** From side to side an arm and its hinge are no more than this, of its ornament's size. */
const HINGE = 0.2
/** Rims go back no further than this behind where their arms start, of their size. */
const RIMS_BACK = 0.1
/** Vertices of an ornament at most that are asked how the head lies about them. */
const ASKED = 400

const sizeOf = ({ box: [left, top, right, bottom] }: VnextOrnament) => Math.max(right - left, bottom - top)

/** How far each vertex of an ornament is before its seat, along the way out of the head there. */
function beforeSeat(positions: Float32Array, { seat: { at, out } }: VnextOrnament): Float32Array {
  return Float32Array.from({ length: positions.length / 3 }, (_, v) => out.reduce((sum, way, c) => sum + (positions[v * 3 + c]! - at[c]!) * way, 0))
}

/**
 * For each vertex of an ornament −1 or 1 if it is of what goes on back along the head, on the picture's left or right, as
 * the arms of glasses do, and 0 if not. Toward the bend that goes down behind the ear that rises to −2 or 2, and stays so
 * from there on.
 */
export function alongHead(positions: Float32Array, ornament: VnextOrnament): Float32Array {
  const size = sizeOf(ornament)
  const far = beforeSeat(positions, ornament)
  const sides = far.map((_, v) => positions[v * 3]! < ornament.seat.at[0] ? -1 : 1)
  // From which slice on it is no arm any more, on either side.
  const [left, right] = [-1, 1].map((side) => {
    const slices = new Map<number, [number, number]>()
    far.forEach((z, v) => {
      if (sides[v] !== side) return
      const x = positions[v * 3]!
      const [least, most] = slices.get(Math.floor(z / size / SLICE)) ?? [x, x]
      slices.set(Math.floor(z / size / SLICE), [Math.min(least, x), Math.max(most, x)])
    })
    const all = [...slices].sort(([a], [b]) => a - b)
    if (all.length === 0 || all[0]![0] * SLICE >= -BACK) return -Infinity
    return all.find(([slice, [least, most]]) => slice >= 0 || most - least > size * NARROW)?.[0] ?? 0
  }) as [number, number]
  const along = far.map((z, v) => Math.floor(z / size / SLICE) < (sides[v]! < 0 ? left : right) ? sides[v]! : 0)
  const up = far.map((_, v) => ornament.seat.up.reduce((sum, way, c) => sum + positions[v * 3 + c]! * way, 0))
  for (const side of [-1, 1]) {
    const of = Array.from(along.keys()).filter(v => along[v] === side).sort((a, b) => far[b]! - far[a]!)
    if (of.length === 0) continue
    // Seen from the side: from its hinge to its tip, and where it is furthest above that line.
    const [hinge, tip] = [of[0]!, of.at(-1)!]
    const back = (v: number) => (far[hinge]! - far[v]!) / Math.max(1e-6, far[hinge]! - far[tip]!)
    const above = (v: number) => up[v]! - up[hinge]! - (up[tip]! - up[hinge]!) * back(v)
    const bend = of.reduce((a, b) => above(b) > above(a) ? b : a)
    if (above(bend) < size * BENT) continue
    for (const v of of) along[v] = side * (1 + smoothstep(back(bend) - FADES, back(bend), back(v)))
  }
  return along
}

/**
 * How far each arm of glasses, on the picture's left and right, has come before the hair with the head turned so, and
 * how far their ends are gone into it: a raised head's ears stay behind what the glasses do, and those would hang free.
 */
export function armsShown(arms: readonly boolean[], { yaw, nod }: { yaw: number, nod: number }): [number, number, number] {
  const [left, right] = [1, -1].map((side, i) => arms[i] ? smoothstep(...ARM_SHOWS, yaw * side) : 0) as [number, number]
  return [left, right, smoothstep(...ENDS_GO, -nod)]
}

/** How far the head turned so has come to show all of the arm on the picture's left, and of the one on its right. */
export function armsSeen(yaw: number): [number, number] {
  return [1, -1].map(side => smoothstep(...ARM_COMES_OUT, yaw * side)) as [number, number]
}

/**
 * How much of the arms on the picture's left and right, from their fronts on, goes by the hair they are told to go under
 * with the head turned so. Straight on that is no more than what comes before the hair anyway, as drawn; toward the
 * side an arm is seen on it is ever more, until the stretch of COMING that goes over into the hair is past its tip.
 */
export function armsOut(fronts: readonly number[], told: readonly boolean[], yaw: number): [number, number] {
  return armsSeen(yaw).map((seen, i) => told[i] ? fronts[i]! + (1 + COMING - fronts[i]!) * seen : fronts[i]!) as [number, number]
}

/** How far the ends of both arms that were painted on the ears are gone: as far as each arm itself has come out of the hair, and not where it never does. */
export function tipsGone(arms: readonly boolean[] = [], under: readonly (readonly string[] | null)[] = [], yaw = 0): [number, number] {
  const [seen, shown] = [armsSeen(yaw), armsShown(arms, { yaw, nod: 0 })]
  return [0, 1].map(i => under[i] ? seen[i]! : shown[i]!) as [number, number]
}

/** How far each arm that is told what hair it goes under has come from as near as its front is drawn to as near as all of it is to be. */
export function armsNear(told: readonly boolean[], yaw: number): [number, number] {
  return [1, -1].map((side, i) => told[i] ? smoothstep(...ARM_NEARS, yaw * side) : 0) as [number, number]
}

/** The most of `values` at these places; with a `sign` of −1 the least of them, less than none. */
function mostOf(places: readonly number[], values: Float32Array, sign = 1): number {
  return places.reduce((most, v) => Math.max(most, values[v]! * sign), -Infinity)
}

/**
 * For each vertex of what an arm of glasses is, with the hinge that is of one piece with it, 1 at its front to 2 at its
 * tip by how far back it lies, less than none on the picture's left; and 0 for all the rest.
 */
export function wayBack(positions: Float32Array, triangles: ArrayLike<number>, along: Float32Array, ornament: VnextOrnament): Float32Array {
  const far = beforeSeat(positions, ornament)
  // Vertices at one point are one: a surface may be cut open where its picture is.
  const first = new Map<string, number>()
  const of = Array.from(far, (_, v) => {
    const at = positions.slice(v * 3, v * 3 + 3).join()
    if (!first.has(at)) first.set(at, v)
    return first.get(at)!
  })
  const root = (v: number): number => {
    while (of[v] !== v) v = of[v] = of[of[v]!]!
    return v
  }
  for (let i = 0; i < triangles.length; i++) of[root(triangles[i]!)] = root(triangles[i - i % 3]!)
  const pieces = new Map<number, number[]>()
  far.forEach((_, v) => {
    const piece = pieces.get(root(v))
    if (piece) piece.push(v)
    else pieces.set(root(v), [v])
  })
  const way = new Float32Array(far.length)
  const size = sizeOf(ornament)
  const wide = cross(ornament.seat.up, ornament.seat.out)
  const across = far.map((_, v) => dot(wide, [positions[v * 3]!, positions[v * 3 + 1]!, positions[v * 3 + 2]!]))
  for (const side of [-1, 1]) {
    const isArm = (v: number) => Math.sign(along[v]!) === side
    const armed = [...pieces.values()].filter(piece => piece.some(isArm))
    const starts = mostOf(armed.flat().filter(isArm), far)
    const its = armed.flatMap((piece) => {
      if (mostOf(piece, across) + mostOf(piece, across, -1) < size * HINGE) return piece
      // One that is of a piece with the rims has no hinge that could be told from them; and rims alone go back no further than this.
      const arm = piece.filter(isArm)
      return starts + mostOf(arm, far, -1) > size * RIMS_BACK ? arm : []
    })
    if (its.length === 0) continue
    const [front, tip] = [mostOf(its, far), -mostOf(its, far, -1)]
    for (const v of its) way[v] = side * (1 + (front - far[v]!) / Math.max(1e-6, front - tip))
  }
  return way
}

/** How far on the way from its arm's front, 0, to where that lies on the ear, 1, something is; less than none on the picture's left. */
export interface Rests {
  /** Each vertex: 0 for what is of no arm. */
  shares: Float32Array
  /** What is fixed at a point, to the vertex nearest to that; found once for each array it is asked with. */
  at: (point: readonly number[]) => number
}

/** The arms of glasses that are told where they lie. The way is told by depth, and what lies further back is all the way: so an arm that is moved by it stays straight. */
export function restsOf(positions: Float32Array, triangles: ArrayLike<number>, ornament: VnextOrnament): Rests {
  const way = wayBack(positions, triangles, alongHead(positions, ornament), ornament)
  const depth = (v: number) => positions[v * 3 + 2]!
  const ways = ornament.armRests!.map((rest, i) => {
    const its = Array.from(way.keys()).filter(v => way[v]! * (i === 0 ? -1 : 1) >= 1)
    if (!rest || its.length === 0) return null
    const front = Math.max(...its.map(depth))
    // One said to lie on the ear right at its hinge would come off that.
    return { front, long: Math.max((front - Math.min(...its.map(depth))) / 4, front - rest[2]) }
  })
  const shareOf = (v: number, z: number) => {
    const arm = Math.abs(way[v]!) >= 1 ? ways[way[v]! < 0 ? 0 : 1] : null
    return arm ? Math.sign(way[v]!) * clamp((arm.front - z) / arm.long, 0, 1) : 0
  }
  const found = new WeakMap<readonly number[], number>()
  return {
    shares: Float32Array.from(way, (_, v) => shareOf(v, depth(v))),
    at: (point) => {
      const known = found.get(point)
      if (known !== undefined) return known
      const [x, y, z] = point
      let [nearest, least] = [0, Infinity]
      for (let v = 0; v < way.length; v++) {
        const far = (positions[v * 3]! - x!) ** 2 + (positions[v * 3 + 1]! - y!) ** 2 + (depth(v) - z!) ** 2
        if (far < least) [nearest, least] = [v, far]
      }
      const share = shareOf(nearest, z!)
      found.set(point, share)
      return share
    },
  }
}

/** How far the fronts of the arms on the picture's left and right have gone behind the face with the head turned so, and how far the rest of them. */
export function armsAway(yaw: number): [number, number, number, number] {
  return [FRONT_GOES, ARM_GOES].flatMap(([from, to]) => [-1, 1].map(side => smoothstep(from, to, yaw * side))) as [number, number, number, number]
}

/** Where in an ornament's points the vertices are that `is` holds for: enough of them. */
export function asked(count: number, is: (v: number) => boolean, most = ASKED): Uint32Array {
  const all = Uint32Array.from({ length: count }, (_, v) => v * 3).filter((_, v) => is(v))
  const each = Math.ceil(all.length / most)
  return all.filter((_, i) => i % each === 0)
}

/** Those of an ornament that lie before the head, or on it. */
export function beforeHead(positions: Float32Array, ornament: VnextOrnament): Uint32Array {
  const far = beforeSeat(positions, ornament)
  return asked(far.length, v => far[v]! >= -BACK * sizeOf(ornament))
}

/** Those of what goes on back along the head on the left, and on the right. */
export function armsOf(along: Float32Array): [Uint32Array, Uint32Array] {
  return [-1, 1].map(side => asked(along.length, v => Math.sign(along[v]!) === side)) as [Uint32Array, Uint32Array]
}

/** Up to where in wayBack() an arm comes before the hair with so much of it to: 0 for none, and past its tip for all of it. */
export function upTo(share: number): number {
  return share <= 0 ? 0 : share >= 1 ? 3 : 1 + share
}

/** Those of them, on the left and on the right, that the front of each is drawn between, so much of it as `fronts` says. */
export function frontsOf(way: Float32Array, triangles: ArrayLike<number>, fronts: readonly [number, number]): [Uint32Array, Uint32Array] {
  return [-1, 1].map((side, i) => {
    const between = new Set<number>()
    for (let t = 0; t < triangles.length; t += 3) {
      const its = [0, 1, 2].map(k => triangles[t + k]!).filter(v => way[v]! * side >= 1)
      if (its.some(v => way[v]! * side < upTo(fronts[i]!))) its.forEach(v => between.add(v))
    }
    return asked(way.length, v => between.has(v))
  }) as [Uint32Array, Uint32Array]
}
