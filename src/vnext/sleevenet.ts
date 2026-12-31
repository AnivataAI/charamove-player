// The net a sleeve of cloth (sleeve.ts) is worked out on: which of its places are fast, and how the sleeve's surface,
// much closer than the net, goes along with it.

import type { SleeveNet } from './sleeve'
import { turnedNet } from './clothskin'
import { clamp, smoothstep } from './math'

/**
 * How far down there is cloth of a sleeve: the last of its rings that is painted all the way round, and the last with
 * anything on it. A mesh may go on past the edge that was drawn, about a strap or as nothing at all. `edges` are the
 * heights in the drawing its front and its back end at, by the columns of that.
 */
export function endsOf(flat: Float32Array, ring: number, edges: readonly Float32Array[]): [whole: number, any: number] {
  const rings = flat.length / 3 / ring
  let [whole, any] = [rings - 1, 0]
  for (let r = 0; r < rings; r++) {
    let painted = 0
    for (let o = r * ring * 3; o < (r + 1) * ring * 3; o += 3) {
      const edge = edges[flat[o + 2]! > 0.5 ? 1 : 0]!
      if (flat[o + 1]! <= edge[clamp(Math.round(flat[o]!), 0, edge.length - 1)]!) painted++
    }
    if (painted < ring) whole = Math.min(whole, r - 1)
    if (painted > 0) any = r
  }
  return [whole, any]
}

/** From where down the drawing one can see into an open sleeve that is `whole` to that ring: half as deep as it is wide there, further up only a fold shows its inside. */
export function intoOpen(flat: Float32Array, ring: number, whole: number): number {
  let [left, right, top] = [Infinity, -Infinity, Infinity]
  for (let o = whole * ring * 3; o < (whole + 1) * ring * 3; o += 3) {
    left = Math.min(left, flat[o]!)
    right = Math.max(right, flat[o]!)
    top = Math.min(top, flat[o + 1]!)
  }
  return Math.max(1, top - (right - left) / 2)
}

/** How fast each vertex is; the ring the cuff begins at, or how many there are; the last that is cloth; and the first of a band drawn on the arm further down, which goes with that alone. */
export interface Held { hold: Float64Array, cuff: number, end: number, band: number }

/** How far it is round each ring. */
export function girthsOf(rest: Float32Array, ring: number): number[] {
  return Array.from({ length: rest.length / 3 / ring }, (_, r) => {
    let sum = 0
    for (let i = 0; i < ring; i++) {
      const [a, b] = [(r * ring + i) * 3, (r * ring + (i + 1) % ring) * 3]
      sum += Math.sqrt((rest[a]! - rest[b]!) ** 2 + (rest[a + 1]! - rest[b + 1]!) ** 2 + (rest[a + 2]! - rest[b + 2]!) ** 2)
    }
    return sum
  })
}

/** What of a sleeve is fast: what the trunk holds, what lies under a cape, and the cuff that is drawn in, or, as the other sleeve of a pair has it, the last `cuffLong` of it. `follows` is how much of the arm's turn each vertex takes. */
export function holdOf(rest: Float32Array, ring: number, follows: Float32Array, heights: readonly number[], cape: number, [whole, any]: readonly [number, number] = [heights.length - 1, heights.length - 1], cuffLong?: number): Held {
  const rings = heights.length
  const girth = girthsOf(rest, ring)
  const widest = girth.indexOf(Math.max(...girth.slice(Math.floor(rings / 4))))
  const low = heights.at(-1)!
  let cuff = rings
  // The very end may be drawn turned in, and is no measure of a cuff that is longer than that.
  for (const upTo of [low - TURNED_IN, low]) {
    const least = Math.min(...girth.slice(widest).filter((_, k) => heights[widest + k]! <= upTo))
    if (cuff < rings || least >= CUFF * girth[widest]!) continue
    cuff = widest
    while (girth[cuff]! > 1.1 * least || heights[cuff]! < low - CUFF_LONG) cuff++
  }
  if (cuffLong !== undefined) cuff = heights.findIndex(y => y >= low - cuffLong)
  // Where the mesh is narrow with nothing painted on it there is no cuff: the sleeve is open, and ends where its cloth does.
  const open = cuff < rings && cuff > whole && cuffLong === undefined
  const end = open ? any : rings - 1
  const band = open && cuff > end + 1 ? cuff : rings
  if (open) cuff = rings
  const hold = Float64Array.from({ length: rings * ring }, (_, v) => {
    const r = Math.floor(v / ring)
    const y = heights[r]!
    if (follows[v]! <= INSIDE) return 2
    const under = cape > -Infinity ? 1 - smoothstep(cape - UNDER, cape, y) : 0
    // The end of a sleeve under a cape is seen by nobody: it gives.
    if (r === 0) return cape > y ? Math.max(GIVES, under) : 1
    return r >= cuff ? 1 : Math.max(SEAM * (1 - follows[v]!), under)
  })
  return { hold, cuff, end, band }
}
/** What takes less than this of the arm's turn is within the trunk; and how fast to it is what is next to that. */
const INSIDE = 0.02
const SEAM = 0.15
const GIVES = 0.5
/** The seam under the arm is lifted with it: this fast is what is just within the trunk. */
const LIFTS = 0.5
const LIFTED = 0.16
/** A sleeve that ends in less than this share of its widest has a cuff. */
const CUFF = 0.85
/** On the shared arm: a cuff is no longer than this, and so much of its end is turned in. */
const CUFF_LONG = 170
const TURNED_IN = 40
/** What of the trunk's side is lifted with the arm: the nearer to where the sleeve comes out of it, the more. */
export function giving({ rest, hold, inside, metre }: SleeveNet, lifts = LIFTS, lifted = LIFTED): Float64Array {
  return hold.map((h, i) => {
    if (!inside[i]) return h
    let near = Infinity
    for (let j = 0; j < hold.length; j++) {
      if (!inside[j] && hold[j]! < 1) near = Math.min(near, length(rest[i * 3]! - rest[j * 3]!, rest[i * 3 + 1]! - rest[j * 3 + 1]!, rest[i * 3 + 2]! - rest[j * 3 + 2]!))
    }
    return lifts + (1 - lifts) * smoothstep(0, lifted * metre, near)
  })
}

/** A point of the net round to so many of the sleeve's vertices; and where it falls and is to fold by itself. */
const EACH = 4
const EACH_FALLING = 2
/** On the shared arm: how far above a cape's end the sleeve under it begins to be its own. */
export const UNDER = 200

/** The net under a sleeve's surface and what each vertex takes from it. */
/** The painted folds at the cuff come out to so much more than they were. */
const COMES_OUT = 2

export class SleeveSkin {
  readonly net: SleeveNet
  /** The vertex each point of the net is. */
  readonly from: Uint32Array
  /** For each ring the four rows of the net it is between, and for each place round it four of its columns, and their shares: a curve through four either way. */
  private readonly rows: Uint32Array
  private readonly down: Float64Array
  private readonly columns: Uint32Array
  private readonly aside: Float64Array
  /** One row of the net where a ring is: how far it moved, and where the arm alone has it. */
  private readonly between: Float64Array
  private readonly turns: Float64Array
  /** With `blends`: how far each ring is from the row above it to the next; and how that row of the net is turned there. */
  private readonly part: Float64Array
  private readonly turned: Float64Array
  /** How much of what the net does each ring takes. */
  private readonly takes: Float64Array
  /** From one ring to the next as drawn, for each vertex; and as it is laid, down one column. */
  private readonly gaps: Float64Array
  private readonly ring: number
  /** So many vertices round to a point of the net. */
  private readonly each: number
  private readonly column: Float64Array
  /** What is painted is as long as it was drawn from the first of these rings to the third; the second is where the net begins to have cloth in folds, and that all comes out between the third and the last. */
  private evens: readonly [number, number, number, number] = [0, 0, 0, 0]

  /** Its ring of vertices where the cuff begins. */
  readonly cuffFrom: number

  constructor(drawn: Float32Array, ring: number, { hold, cuff, end, band }: Held, metre: number, folded: { wide: number, rows: number } | null = null, private readonly blends = false, falls = false) {
    const each = this.each = falls ? EACH_FALLING : EACH
    this.cuffFrom = cuff
    const rings = drawn.length / 3 / ring
    const across = ring / each
    const apart = (a: number, b: number) => length(drawn[a * 3]! - drawn[b * 3]!, drawn[a * 3 + 1]! - drawn[b * 3 + 1]!, drawn[a * 3 + 2]! - drawn[b * 3 + 2]!)
    // Down the sleeve a row about every so far as the points are apart round it.
    const far = [0]
    let round = 0
    for (let r = 1; r < rings; r++) {
      let sum = 0
      for (let i = 0; i < ring; i++) sum += apart(r * ring + i, (r - 1) * ring + i) / ring
      far.push(far[r - 1]! + sum)
    }
    for (let r = 0; r < rings; r++) {
      let sum = 0
      for (let i = 0; i < ring; i++) sum += apart(r * ring + i, r * ring + (i + 1) % ring)
      round = Math.max(round, sum)
    }
    // What is folded or knitted double at its end has rows of its own: with one it could but lie flat or stand as a whole.
    const extra = folded && cuff > end ? folded.rows : 0
    const tail = extra ? folded!.wide * metre : 0
    const above = clamp(Math.round((far[end]! - tail) / (round / across)) + 1, 8, 96 / each - extra)
    const rows = above + extra
    const at = Array.from({ length: rows }, (_, k) => {
      const want = k < above ? (far[end]! - tail) * k / (above - 1) : far[end]! - tail * (rows - 1 - k) / extra
      let r = 0
      while (r < end && far[r + 1]! <= want + 1e-3) r++
      return r < end && want - far[r]! > far[r + 1]! - want ? r + 1 : r
    })
    this.from = Uint32Array.from({ length: rows * across }, (_, i) => at[Math.floor(i / across)]! * ring + i % across * each)
    const first = at.findIndex(r => r >= cuff)
    this.net = { across, rows, metre, cuff: first < 0 ? rows : first, rest: gather(drawn, this.from, new Float64Array(rows * across * 3)), hold: Float64Array.from(this.from, v => hold[v]!), inside: Uint8Array.from(this.from, v => hold[v] === 2 ? 1 : 0), falls }
    this.net.hold = giving(this.net)
    this.turns = new Float64Array(rows * across * 9)
    this.part = new Float64Array(rings)
    this.turned = new Float64Array(across * 9)
    this.ring = ring
    this.takes = Float64Array.from({ length: rings }, (_, r) => 1 - smoothstep(end, band, r))
    this.gaps = Float64Array.from({ length: rings * ring }, (_, v) => v < ring ? 0 : apart(v, v - ring))
    this.column = new Float64Array(rings * 4)
    this.rows = new Uint32Array(rings * 4)
    this.down = new Float64Array(rings * 4)
    this.columns = Uint32Array.from({ length: ring * 4 }, (_, n) => (Math.floor((n >> 2) / each) + n % 4 - 1 + across) % across)
    this.aside = Float64Array.from({ length: ring * 4 }, (_, n) => curve((n >> 2) % each / each)[n % 4]!)
    this.between = new Float64Array(across * 6)
    let k = 0
    for (let r = 0; r < rings; r++) {
      while (k < rows - 2 && at[k + 1]! <= r) k++
      // Past its cloth a sleeve goes as its hem does.
      const part = this.part[r] = clamp((far[r]! - far[at[k]!]!) / (far[at[k + 1]!]! - far[at[k]!]! || 1), 0, 1)
      const down = curve(part)
      for (let a = 0; a < 4; a++) {
        this.rows[r * 4 + a] = clamp(k + a - 1, 0, rows - 1)
        this.down[r * 4 + a] = down[a]!
      }
    }
  }

  /** Has what is painted between two rows of the net keep its length: the first out of the trunk, and the last before there is cloth in folds. */
  keep(long: Float64Array, down: Float64Array): void {
    const { net: { across, rows, inside }, from, ring } = this
    const every = (r: number, is: (i: number) => boolean) => Array.from({ length: across }, (_, c) => r * across + c).every(is)
    let first = 1
    while (first < rows - 1 && !every(first, i => inside[i] === 0)) first++
    let last = first
    while (last < rows - 1 && every(last + 1, i => long[i] === down[i])) last++
    let spare = 0
    for (let i = 0; i < down.length; i++) spare += (long[i]! - down[i]!) / across
    const at = (r: number) => Math.floor(from[Math.min(r, rows - 1) * across]! / ring)
    const end = spare > 0 ? at(Math.min(this.net.cuff, rows - 1)) : at(last)
    let [painted, left] = [end, spare / COMES_OUT]
    for (; painted > at(first) + 1 && left > 0; painted--) left -= this.gaps.subarray(painted * ring, (painted + 1) * ring).reduce((a, b) => a + b, 0) / ring
    this.evens = [at(first), at(last), painted, end]
  }

  /** Slides each vertex along its column, on the cloth as it lies, to where what is painted on it is as long as it was drawn. */
  private even(points: Float32Array): void {
    const { gaps, column: at, ring, evens: [first, folds, painted, end] } = this
    if (end <= first + 1) return
    for (let c = 0; c < ring; c++) {
      let [long, drawn, by, upTo] = [0, 0, 1, 0]
      for (let r = first; r <= end; r++) {
        const o = (r * ring + c) * 3
        const k = r * 4
        for (let z = 0; z < 3; z++) at[k + z] = points[o + z]!
        if (r > first) {
          long += length(at[k]! - at[k - 4]!, at[k + 1]! - at[k - 3]!, at[k + 2]! - at[k - 2]!)
          drawn += gaps[r * ring + c]!
        }
        at[k + 3] = long
        if (r === folds) by = long / (drawn || 1)
        if (r === painted) upTo = drawn
      }
      const rest = Math.max(0, long - upTo * by) / (drawn - upTo || 1)
      let [want, r] = [0, first]
      for (let to = first + 1; to < end; to++) {
        want += gaps[to * ring + c]! * (to <= painted ? by : rest)
        while (r < end - 1 && at[r * 4 + 7]! < want) r++
        const share = clamp((want - at[r * 4 + 3]!) / (at[r * 4 + 7]! - at[r * 4 + 3]! || 1), 0, 1)
        for (let z = 0; z < 3; z++) points[(to * ring + c) * 3 + z] = at[r * 4 + z]! + (at[r * 4 + 4 + z]! - at[r * 4 + z]!) * share
      }
    }
  }

  /** Takes the surface at `points`, where the arm alone has it, on to where the net has gone, `moved` from `goal`. */
  lay(points: Float32Array, goal: Float64Array, moved: Float64Array): void {
    const { rows: at, down, columns, aside, between, turns, turned, part, blends, ring, net: { across, rows } } = this
    turnedNet({ rest: goal, across, rows, closed: true }, moved, turns)
    for (let r = 0, v = 0; r < at.length / 4; r++) {
      const takes = this.takes[r]!
      if (takes === 0) {
        v += ring
        continue
      }
      between.fill(0)
      for (let k = r * 4; k < r * 4 + 4; k++) {
        const s = down[k]!
        if (s === 0) continue
        for (let c = 0, o = at[k]! * across * 3; c < across * 6; c += 6, o += 3) {
          between[c] = between[c]! + s * moved[o]!
          between[c + 1] = between[c + 1]! + s * moved[o + 1]!
          between[c + 2] = between[c + 2]! + s * moved[o + 2]!
          between[c + 3] = between[c + 3]! + s * goal[o]!
          between[c + 4] = between[c + 4]! + s * goal[o + 1]!
          between[c + 5] = between[c + 5]! + s * goal[o + 2]!
        }
      }
      if (blends) {
        const [up, low, s] = [at[r * 4 + 1]! * across * 9, at[r * 4 + 2]! * across * 9, part[r]!]
        for (let k = 0; k < turned.length; k++) turned[k] = turns[up + k]! * (1 - s) + turns[low + k]! * s
      }
      for (let i = 0; i < ring; i++, v++) {
        const o = v * 3
        let x = 0
        let y = 0
        let z = 0
        let a = points[o]!
        let b = points[o + 1]!
        let c = points[o + 2]!
        for (let k = i * 4; k < i * 4 + 4; k++) {
          const s = aside[k]!
          if (s === 0) continue
          const n = columns[k]! * 6
          x += s * between[n]!
          y += s * between[n + 1]!
          z += s * between[n + 2]!
          a -= s * between[n + 3]!
          b -= s * between[n + 4]!
          c -= s * between[n + 5]!
        }
        if (takes !== 1) {
          x *= takes
          y *= takes
          z *= takes
          a *= takes
          b *= takes
          c *= takes
        }
        // What the net is too coarse for is turned as the four points round it are: by one alone it would be torn from one cell to the next.
        if (blends) {
          const q = columns[i * 4 + 1]! * 9
          const n = columns[i * 4 + 2]! * 9
          const s = i % this.each / this.each
          const m = 1 - s
          points[o] = points[o]! + x + (turned[q]! * m + turned[n]! * s) * a + (turned[q + 1]! * m + turned[n + 1]! * s) * b + (turned[q + 2]! * m + turned[n + 2]! * s) * c
          points[o + 1] = points[o + 1]! + y + (turned[q + 3]! * m + turned[n + 3]! * s) * a + (turned[q + 4]! * m + turned[n + 4]! * s) * b + (turned[q + 5]! * m + turned[n + 5]! * s) * c
          points[o + 2] = points[o + 2]! + z + (turned[q + 6]! * m + turned[n + 6]! * s) * a + (turned[q + 7]! * m + turned[n + 7]! * s) * b + (turned[q + 8]! * m + turned[n + 8]! * s) * c
          continue
        }
        const q = (at[r * 4 + 1]! * across + columns[i * 4 + 1]!) * 9
        points[o] = points[o]! + x + turns[q]! * a + turns[q + 1]! * b + turns[q + 2]! * c
        points[o + 1] = points[o + 1]! + y + turns[q + 3]! * a + turns[q + 4]! * b + turns[q + 5]! * c
        points[o + 2] = points[o + 2]! + z + turns[q + 6]! * a + turns[q + 7]! * b + turns[q + 8]! * c
      }
    }
    this.even(points)
  }
}

export function gather(points: Float32Array, from: Uint32Array, out: Float64Array): Float64Array {
  for (let i = 0; i < from.length; i++) {
    for (let z = 0; z < 3; z++) out[i * 3 + z] = points[from[i]! * 3 + z]!
  }
  return out
}

/** The shares of four points in a smooth curve through them, `t` of the way from the second to the third. */
function curve(t: number): [number, number, number, number] {
  return [(-t + 2 * t * t - t * t * t) / 2, (2 - 5 * t * t + 3 * t * t * t) / 2, (t + 4 * t * t - 3 * t * t * t) / 2, (-t * t + t * t * t) / 2]
}

function length(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z)
}
