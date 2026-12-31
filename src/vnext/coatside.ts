// How the garment of the trunk goes along with the sleeves it is sewn to. Its cloth does not grow longer: drawn on at the
// arm's holes it comes from where it is free to, up from its hem and round from its front, held only over the shoulders.
//
// That is worked out once, on a coarse net of it, for each way a hole may go: whichever way costs the cloth least. A frame
// only adds those up.

import { clamp, smoothstep } from './math'

/** A sleeve's hole: its places, and how much each counts. */
export interface Hole { rest: Float64Array, pulls: Float64Array, cloth: { moved: Float64Array, home: boolean } }

/** Heights on the figure, and where the garment's picture ends. */
interface Held { collar: number, shoulder: number, waist: number, end: number }

/** A row and a column of the net about every so far, in metres. */
const APART = 0.022
/** What bends and shears in it, what goes in and out of it, and what lies still, next to what makes it longer. */
const BENDS = 0.03
const INTO = 0.05
const LIES = 0.0002
/** What is over the shoulders is held by so much, and what the sleeve is sewn to is drawn on by so much, up to so far (metres) from the hole. */
const HELD = 4
const DRAWS = 0.05
const NEAR = 0.05
/** A hole draws it along by never more than this, in metres. */
const FAR = 0.025
/** A garment that ends less than this below the waist, in metres, is tucked in there. */
const TUCKED = 0.05
const ROUNDS = 400

export class CoatSide {
  private readonly count: number
  /** For each hole and each of three ways it may go, where each point of the net goes. */
  private readonly ways: Float64Array[]
  private readonly now: Float64Array
  /** Four points of the net to each vertex, and their shares. */
  private readonly on: Uint32Array
  private readonly shares: Float32Array

  private constructor(drawn: Float32Array, ring: number, private readonly holes: readonly Hole[], private readonly metre: number, held: Held) {
    const rings = drawn.length / 3 / ring
    const height = Array.from({ length: rings }, (_, r) => {
      let sum = 0
      for (let i = 0; i < ring; i++) sum += drawn[(r * ring + i) * 3 + 1]! / ring
      return -sum
    })
    let girth = 0
    const mid = height.findIndex(y => y > (held.shoulder + Math.min(held.waist, held.end)) / 2)
    for (let i = 0; i < ring; i++) girth += far(drawn, mid * ring + i, drawn, mid * ring + (i + 1) % ring)
    const each = Math.max(1, Math.round(APART * metre / (girth / ring)))
    const columns = Array.from({ length: Math.ceil(ring / each) }, (_, c) => c * each)
    const across = columns.length
    const rows = [0]
    for (let r = 1; r < rings && height[r - 1]! < held.end; r++) {
      if (height[r]! - height[rows.at(-1)!]! >= APART * metre || r === rings - 1 || height[r]! >= held.end) rows.push(r)
    }
    this.count = rows.length * across
    const rest = new Float64Array(this.count * 3)
    rows.forEach((r, k) => columns.forEach((c, n) => {
      for (let z = 0; z < 3; z++) rest[(k * across + n) * 3 + z] = drawn[(r * ring + c) * 3 + z]!
    }))
    this.now = new Float64Array(rest.length)
    this.on = new Uint32Array(rings * ring * 4)
    this.shares = new Float32Array(rings * ring * 4)
    for (let r = 0, k = 0; r < rings; r++) {
      while (k < rows.length - 2 && rows[k + 1]! <= r) k++
      const t = clamp((r - rows[k]!) / (rows[k + 1]! - rows[k]!), 0, 1)
      for (let i = 0; i < ring; i++) {
        const c = Math.min(across - 1, Math.floor(i / each))
        const s = (i - columns[c]!) / ((columns[c + 1] ?? ring) - columns[c]!)
        const n = (r * ring + i) * 4
        const next = (c + 1) % across
        this.on.set([k * across + c, k * across + next, (k + 1) * across + c, (k + 1) * across + next], n)
        this.shares.set([(1 - t) * (1 - s), (1 - t) * s, t * (1 - s), t * s], n)
      }
    }
    const tucked = held.end < held.waist + TUCKED * metre
    const holds = Float64Array.from({ length: this.count }, (_, i) => {
      const y = height[rows[Math.floor(i / across)]!]!
      return LIES + HELD * (1 - smoothstep(held.collar, held.shoulder, y)) + (tucked ? HELD * smoothstep(held.end - NEAR * metre, held.end, y) : 0)
    })
    const draws = holes.map(({ rest: at, pulls }) => Float64Array.from({ length: this.count }, (_, i) => {
      let near = Infinity
      for (let j = 0; j < pulls.length; j++) {
        if (pulls[j]! > 0) near = Math.min(near, far(rest, i, at, j))
      }
      return DRAWS * (1 - smoothstep(0, NEAR * metre, near))
    }))
    this.ways = least(rest, across, holds, draws)
  }

  /** Null where nothing of it can be drawn along: `drawn` must be rows of one length, one under the other. */
  static of(drawn: Float32Array, triangles: ArrayLike<number>, holes: readonly Hole[], metre: number, held: Held): CoatSide | null {
    const ring = ringOf(triangles, drawn.length / 3)
    return ring && holes.some(h => h.pulls.some(p => p > 0)) ? new CoatSide(drawn, ring, holes, metre, held) : null
  }

  lay(points: Float32Array): void {
    const { holes, now, ways, on, shares, metre } = this
    if (holes.every(h => h.cloth.home)) return
    now.fill(0)
    holes.forEach(({ pulls, cloth: { moved, home } }, h) => {
      if (home) return
      const by = [0, 0, 0]
      for (let i = 0; i < pulls.length; i++) {
        if (pulls[i] === 0) continue
        for (let z = 0; z < 3; z++) by[z]! += moved[i * 3 + z]! * pulls[i]!
      }
      const less = 1 / Math.sqrt(1 + (by[0]! * by[0]! + by[1]! * by[1]! + by[2]! * by[2]!) / (FAR * FAR * metre * metre))
      for (let z = 0; z < 3; z++) {
        const way = ways[h * 3 + z]!
        const much = by[z]! * less
        for (let o = 0; o < now.length; o++) now[o] = now[o]! + way[o]! * much
      }
    })
    for (let v = 0; v < points.length / 3; v++) {
      const n = v * 4
      const a = on[n]! * 3
      const b = on[n + 1]! * 3
      const c = on[n + 2]! * 3
      const d = on[n + 3]! * 3
      const p = shares[n]!
      const q = shares[n + 1]!
      const r = shares[n + 2]!
      const s = shares[n + 3]!
      for (let z = 0; z < 3; z++) points[v * 3 + z] = points[v * 3 + z]! + now[a + z]! * p + now[b + z]! * q + now[c + z]! * r + now[d + z]! * s
    }
  }
}

/** For each hole and way: where the net goes when the hole goes one that way and the others stay, at the least cost. */
function least(rest: Float64Array, across: number, holds: Float64Array, draws: Float64Array[]): Float64Array[] {
  const count = holds.length
  const edges: number[] = []
  for (let i = 0; i < count; i++) {
    const next = (i + 1) % across ? i + 1 : i + 1 - across
    edges.push(i, next)
    if (i + across < count) edges.push(i, i + across, i, next + across, next, i + across)
  }
  const to = new Float64Array(edges.length / 2 * 3)
  for (let e = 0; e < edges.length / 2; e++) {
    const a = edges[e * 2]! * 3
    const b = edges[e * 2 + 1]! * 3
    const l = far(rest, edges[e * 2]!, rest, edges[e * 2 + 1]!) || 1
    for (let z = 0; z < 3; z++) to[e * 3 + z] = (rest[b + z]! - rest[a + z]!) / l
  }
  const out = new Float64Array(count * 3)
  for (let i = 0; i < count; i++) {
    const l = i % across ? i - 1 : i - 1 + across
    const r = (i + 1) % across ? i + 1 : i + 1 - across
    const u = i < across ? i : i - across
    const d = i + across < count ? i + across : i
    const side = (z: number) => rest[r * 3 + z]! - rest[l * 3 + z]!
    const down = (z: number) => rest[d * 3 + z]! - rest[u * 3 + z]!
    const n = [side(1) * down(2) - side(2) * down(1), side(2) * down(0) - side(0) * down(2), side(0) * down(1) - side(1) * down(0)]
    const s = Math.hypot(...n) || 1
    n.forEach((v, z) => out[i * 3 + z] = v / s)
  }
  const times = (x: Float64Array, y: Float64Array) => {
    for (let i = 0; i < count; i++) {
      let hold = holds[i]!
      for (const d of draws) hold += d[i]!
      const o = i * 3
      const into = INTO * (x[o]! * out[o]! + x[o + 1]! * out[o + 1]! + x[o + 2]! * out[o + 2]!)
      for (let z = 0; z < 3; z++) y[o + z] = hold * x[o + z]! + into * out[o + z]!
    }
    for (let e = 0, k = 0; e < to.length; e += 3, k += 2) {
      const a = edges[k]! * 3
      const b = edges[k + 1]! * 3
      const u = x[b]! - x[a]!
      const v = x[b + 1]! - x[a + 1]!
      const w = x[b + 2]! - x[a + 2]!
      const long = u * to[e]! + v * to[e + 1]! + w * to[e + 2]!
      const p = long * to[e]! + BENDS * u
      const q = long * to[e + 1]! + BENDS * v
      const r = long * to[e + 2]! + BENDS * w
      y[a] = y[a]! - p
      y[a + 1] = y[a + 1]! - q
      y[a + 2] = y[a + 2]! - r
      y[b] = y[b]! + p
      y[b + 1] = y[b + 1]! + q
      y[b + 2] = y[b + 2]! + r
    }
  }
  return draws.flatMap(d => [0, 1, 2].map((z) => {
    // Conjugate gradients.
    const x = new Float64Array(count * 3)
    const r = Float64Array.from(x, (_, o) => o % 3 === z ? d[(o - z) / 3]! : 0)
    const p = r.slice()
    const y = new Float64Array(count * 3)
    const dot = (a: Float64Array, b: Float64Array) => a.reduce((sum, v, o) => sum + v * b[o]!, 0)
    let left = dot(r, r)
    const enough = left * 1e-8
    for (let k = 0; k < ROUNDS && left > enough; k++) {
      times(p, y)
      const by = left / dot(p, y)
      for (let o = 0; o < x.length; o++) {
        x[o] = x[o]! + by * p[o]!
        r[o] = r[o]! - by * y[o]!
      }
      const was = left
      left = dot(r, r)
      for (let o = 0; o < p.length; o++) p[o] = r[o]! + left / was * p[o]!
    }
    return x
  }))
}

/** How many vertices a row of a net of rows has: what its triangles mostly go down by, straight or aslant; 0 for another net. */
function ringOf(triangles: ArrayLike<number>, count: number): number {
  const often = new Map<number, number>()
  for (let i = 0; i < triangles.length; i++) {
    const by = Math.abs(triangles[i]! - triangles[i % 3 === 2 ? i - 2 : i + 1]!)
    if (by > 1) often.set(by, (often.get(by) ?? 0) + 1)
  }
  const most = Math.max(...often.values())
  return [...often].find(([by, n]) => n > most / 2 && count % by === 0)?.[0] ?? 0
}

function far(p: ArrayLike<number>, i: number, q: ArrayLike<number>, j: number): number {
  return Math.hypot(p[i * 3]! - q[j * 3]!, p[i * 3 + 1]! - q[j * 3 + 1]!, p[i * 3 + 2]! - q[j * 3 + 2]!)
}
