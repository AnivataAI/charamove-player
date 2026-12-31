// What hangs loose on her clothes and is no cloth: a chain, a cord, a star on it, by one end or by several. It is taken
// apart into short stiff links, each as long as it was drawn; its weight draws them taut and the air holds them back, so
// they lag behind as she moves, swing past, and come to hang as drawn. They lie on what is under them, never in it.

import type { Fickle } from './clothclock'
import type { VnextPart, VnextPlace } from './format'
import { soft, swingOf } from './lively'
import { shorterWay } from './math'
import { Seats } from './seat'

/** A mesh as it is worn: where its points are now, the same array from frame to frame. */
export interface Worn { part: VnextPart, points: Float32Array, rest: Float32Array, drawn: Float32Array, triangles: Uint16Array | Uint32Array }

/** The earth's pull, in metres a second and second: all of it, as on a real fine chain. */
export const EARTH = 9.8
/** How long a link is, in drawing pixels. */
const LINK = 9
/** What is broader than this is stiff: a star, a gem. A chain is not. */
const BROAD = 9
/** What it loses to the cloth it lies on and to the air, of what would let it only just swing: metal loses little, so it swings past and on for a while. */
const RUBS = 0.2
/** How fast what one link does against the next is lost, a second. */
const GRINDS = 20
/** Told to be livelier, the chain itself is only so many times slacker than a real one, what hangs on it does the rest; and it loses this, to go past once and then hang. */
const MOST_SLACK = 2
const MOST_RUBS = 0.55
/** Of what is told to be livelier: what is further in from its rim than this, in drawing pixels, is a thing on the chain. It swings about where it hangs, no further than this, and turns about its own upright, in radians; the chain goes along so far from it. */
const THING = 7
const MOST_TURNED = 0.8
const ALONG = 40
/** How much of its swing it turns by, and of what she turns by it stays behind. */
const TURNS = 0.8
/** A link turns no further on the next than leaves so much of what the two reach. */
const FOLDS = 0.5
/** The same, of one told to be livelier. */
const BENDS = 0.95
/** What is gone on by at once, in seconds, and how often its links are brought back to their length then. */
const H = 1 / 480
const TIMES = 20
/** How much of its way back a link goes in one step at the most. */
const STEADY = 0.1
/** The squares on which it is told how far out lies what is under it, in drawing pixels, and how far out nothing does. */
const CELL = 7
const NONE = -1e6
/** Nearer than this to how it hangs it hangs, in drawing pixels and pixels a second. */
const STILL = 1e-4

type Three = [number, number, number]
const minus = (a: ArrayLike<number>, i: number, b: ArrayLike<number>, j: number): Three => [a[i * 3]! - b[j * 3]!, a[i * 3 + 1]! - b[j * 3 + 1]!, a[i * 3 + 2]! - b[j * 3 + 2]!]
const long = (v: ArrayLike<number>) => Math.sqrt(v[0]! * v[0]! + v[1]! * v[1]! + v[2]! * v[2]!)

/** Turns `v` as `a` has to be turned the shortest way to point as `b`; both one long. */
function turnedAs(a: Three, b: Three, v: Three): Three {
  const [x, y, z] = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
  const c = a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
  const k = (x * v[0] + y * v[1] + z * v[2]) / Math.max(1 + c, 0.05)
  return [v[0] * c + y * v[2] - z * v[1] + x * k, v[1] * c + z * v[0] - x * v[2] + y * k, v[2] * c + x * v[1] - y * v[0] + z * k]
}

/** What of a mesh is about a line down it: from the places it hangs by on, in steps of a link, all that is joined at each. */
function linksOf({ rest, triangles }: Worn, held: readonly number[]): { of: Int32Array, count: number, links: [number, number][], step: number[] } {
  const count = rest.length / 3
  const next: Map<number, number>[] = Array.from({ length: count }, () => new Map())
  for (let t = 0; t < triangles.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const [a, b] = [triangles[t + k]!, triangles[t + (k + 1) % 3]!]
      const far = long(minus(rest, a, rest, b))
      next[a]!.set(b, far)
      next[b]!.set(a, far)
    }
  }
  const far = new Float64Array(count).fill(Infinity)
  const queue = [...held]
  for (const v of held) far[v] = 0
  // Few enough that they need no order.
  while (queue.length > 0) {
    const v = queue.shift()!
    for (const [w, by] of next[v]!) {
      if (far[v]! + by >= far[w]! - 1e-9) continue
      far[w] = far[v]! + by
      queue.push(w)
    }
  }
  const at = Array.from(far, v => v === Infinity ? 0 : Math.floor(v / LINK + 0.5))
  const of = new Int32Array(count).fill(-1)
  const step: number[] = []
  for (let v = 0; v < count; v++) {
    if (of[v]! >= 0) continue
    const one = step.length
    step.push(at[v]!)
    of[v] = one
    for (const all = [v]; all.length > 0;) { for (const w of next[all.pop()!]!.keys()) { if (of[w]! < 0 && at[w] === at[v]) { of[w] = one; all.push(w) }
}
}
  }
  const links = new Map<string, [number, number]>()
  next.forEach((each, v) => { for (const w of each.keys()) { if (step[of[v]!]! < step[of[w]!]!) links.set(`${of[v]} ${of[w]}`, [of[v]!, of[w]!])
} })
  return { of, count: step.length, links: [...links.values()].sort((a, b) => step[a[1]]! - step[b[1]]!), step }
}

/** How far along the mesh each point is from the nearest of `from`. */
function farFrom({ rest, triangles }: Worn, from: readonly number[]): Float64Array {
  const next: [number, number][][] = Array.from({ length: rest.length / 3 }, () => [])
  for (let t = 0; t < triangles.length; t++) {
    const [a, b] = [triangles[t]!, triangles[t % 3 === 2 ? t - 2 : t + 1]!]
    const by = long(minus(rest, a, rest, b))
    next[a]!.push([b, by])
    next[b]!.push([a, by])
  }
  const far = new Float64Array(rest.length / 3).fill(Infinity)
  for (const v of from) far[v] = 0
  for (const queue = [...from]; queue.length > 0;) {
    const v = queue.shift()!
    for (const [w, by] of next[v]!) {
      if (far[v]! + by < far[w]! - 1e-9) { far[w] = far[v]! + by; queue.push(w) }
    }
  }
  return far
}

/** The points on the outline of a mesh. */
function rimOf({ triangles }: Worn): number[] {
  const once = new Map<string, [number, number]>()
  for (let t = 0; t < triangles.length; t++) {
    const [a, b] = [triangles[t]!, triangles[t % 3 === 2 ? t - 2 : t + 1]!]
    const key = `${Math.min(a, b)} ${Math.max(a, b)}`
    if (!once.delete(key)) once.set(key, [a, b])
  }
  return [...new Set([...once.values()].flat())]
}

/** A thing on the chain: which joints it hangs between, how long it swings, and how far each point goes along. */
interface Hung { at: readonly [number, number], long: number, share: Float64Array }

/** A length of chain between two or more things: its joints, how much each goes with each of those, and how much in one bow between them. */
interface Span { joints: number[], ends: number[], goes: Float64Array[], bow: Float64Array }

/** The lengths of chain between all that is `fast`. What ends loose is none. */
function spansOf(links: readonly (readonly [a: number, b: number])[], nodes: Float64Array, fast: readonly boolean[]): Span[] {
  const next = fast.map((): [number, number][] => [])
  for (const [a, b] of links) {
    const by = 1 / (long(minus(nodes, a, nodes, b)) || 1)
    next[a]!.push([b, by])
    next[b]!.push([a, by])
  }
  const seen = new Set<number>()
  const spans: Span[] = []
  for (let n = 0; n < fast.length; n++) {
    if (fast[n] || seen.has(n)) continue
    const joints = [n]
    seen.add(n)
    for (let i = 0; i < joints.length; i++) { for (const [m] of next[joints[i]!]!) { if (!fast[m] && !seen.has(m)) { seen.add(m); joints.push(m) }
}
}
    const ends = [...new Set(joints.flatMap(m => next[m]!.flatMap(([e]) => fast[e] ? [e] : [])))]
    if (ends.length < 2) continue
    // Each lies as evenly as it can between those next to it; and for the bow is pushed aside, all of them alike.
    const settle = (end: number, push: number) => {
      const at = new Float64Array(fast.length)
      if (end >= 0) at[end] = 1
      for (let time = 0; time < 40 * joints.length; time++) {
        for (const m of joints) at[m] = next[m]!.reduce((sum, [e, by]) => sum + by * at[e]!, push) / next[m]!.reduce((sum, [, by]) => sum + by, 0)
      }
      return Float64Array.from(joints, m => at[m]!)
    }
    spans.push({ joints, ends, goes: ends.map(end => settle(end, 0)), bow: settle(-1, 1) })
  }
  return spans
}

/** The same, of what goes several ways: about places a link apart all over it, each with all that is nearest to it. */
function cellsOf(own: Worn, held: readonly number[], rings: readonly number[]): ReturnType<typeof linksOf> {
  const { rest, triangles } = own
  const count = rest.length / 3
  const from = farFrom(own, [...held, ...rings])
  const of = new Int32Array(count)
  const near = farFrom(own, held)
  const middles = [held[0]!]
  const add = (v: number) => {
    const n = middles.push(v) - 1
    farFrom(own, [v]).forEach((far, w) => { if (far < near[w]!) { near[w] = far; of[w] = n } })
  }
  rings.forEach(add)
  for (;;) {
    // What is joined to nothing that is held stays with that.
    const v = near.reduce((best, far, w) => far < Infinity && far > near[best]! ? w : best, held[0]!)
    if (near[v]! <= 0.75 * LINK) break
    add(v)
  }
  const step = middles.map((v, n) => n === 0 ? 0 : Math.max(0.5, from[v]! / LINK))
  const links = new Map<string, [number, number]>()
  for (let t = 0; t < triangles.length; t++) {
    const pair = [of[triangles[t]!]!, of[triangles[t % 3 === 2 ? t - 2 : t + 1]!]!].sort((a, b) => step[a]! - step[b]! || a - b) as [number, number]
    if (pair[0] !== pair[1]) links.set(pair.join(' '), pair)
  }
  return { of, count: middles.length, links: [...links.values()].sort((a, b) => step[a[1]]! - step[b[1]]! || a[1] - b[1]), step }
}

export class Dangle implements Fickle {
  /** What of it changes from step to step: where its joints are, how fast they go, and where the held ones were. */
  readonly state: { at: Float64Array, speed: Float64Array, pins: Float64Array, placed: boolean, swung: Float64Array, went: Float64Array, faced: Float64Array, turn: number }
  readonly fickle: readonly object[]
  private readonly nodes: Float64Array // as drawn
  private readonly count: number
  private readonly of: Int32Array
  private readonly links: [a: number, b: number, long: number, pull: number, least: boolean][]
  private readonly weight: Float64Array // one over it; 0 of what is held, by several places or by one
  private readonly heads: [from: number, to: number][] // which way each joint looks
  private readonly blend: [number, number][][]
  private readonly seats: Seats
  private readonly load: Float64Array
  private readonly g: number
  private readonly rubs: number
  private readonly floor: Float64Array
  private readonly field: { least: Three, wide: number, high: number, out: Float64Array }
  /** Which way what it hangs from faces, as drawn and now, and where it is itself. */
  private readonly face: { rest: Float64Array, now: Float64Array }

  constructor(private readonly own: Worn, host: Worn, private readonly under: readonly Worn[], held: readonly number[], rings: readonly number[], metre: number, private readonly carry?: (points: Float32Array) => void, private readonly lively = 1) {
    const { rest } = own
    const { of, count, links, step } = lively > 1 ? cellsOf(own, held, rings) : linksOf(own, held)
    this.of = of
    this.count = count
    const nodes = this.nodes = new Float64Array(count * 3)
    const size = new Float64Array(count)
    of.forEach((n, v) => { size[n]!++; for (let z = 0; z < 3; z++) nodes[n * 3 + z]! += rest[v * 3 + z]! })
    for (let n = 0; n < count; n++) {
      for (let z = 0; z < 3; z++) nodes[n * 3 + z]! /= size[n]!
    }
    const usual = size.reduce((a, b) => a + b, 0) / count
    const mass = size.map(v => Math.max(0.5, Math.min(2, v / usual)))
    this.weight = Float64Array.from(mass, (m, n) => step[n] === 0 ? 0 : 1 / m)
    // What each link holds up: all that is further down, shared among those that hold it.
    const holds = mass.slice()
    const above = links.reduce((sum, [, b]) => { sum[b]!++; return sum }, new Float64Array(count))
    const pulls = new Map<[number, number], number>()
    for (const link of links.slice().reverse()) {
      const pull = holds[link[1]]! / above[link[1]]!
      pulls.set(link, pull)
      holds[link[0]]! += pull
    }
    this.g = EARTH * metre / Math.min(lively, MOST_SLACK)
    // A link too short for what it holds up would be thrown to and fro from one step to the next: it pulls by no more than a step takes.
    this.links = links.map((link) => {
      const l = long(minus(nodes, link[0], nodes, link[1])) || 1e-6
      return [...link, l, Math.min(pulls.get(link)! * this.g, STEADY * l / (H * H * (this.weight[link[0]]! + this.weight[link[1]]! || 1))), false]
    })
    // How broad it is at a joint, across the way it goes there.
    const reach = nodes.length ? Math.max(LINK, ...step.map((s, n) => step[n] === 0 ? 0 : s * LINK)) : LINK
    this.rubs = 2 * (lively > 1 ? MOST_RUBS : RUBS) * Math.sqrt(this.g / reach)
    const up = Array.from({ length: count }, () => [] as number[])
    const down = Array.from({ length: count }, () => [] as number[])
    for (const [a, b] of links) { up[b]!.push(a); down[a]!.push(b) }
    const broad = new Float64Array(count)
    const wayOf = (n: number): Three => {
      const d = minus(nodes, down[n]![0] ?? n, nodes, up[n]![0] ?? n)
      return d.map(v => v / (long(d) || 1)) as Three
    }
    of.forEach((n, v) => {
      const d = minus(rest, v, nodes, n)
      const w = wayOf(n)
      const along = d[0] * w[0] + d[1] * w[1] + d[2] * w[2]
      broad[n] = Math.max(broad[n]!, 2 * long([d[0] - along * w[0], d[1] - along * w[1], d[2] - along * w[2]]))
    })
    const inner = lively > 1 ? farFrom(own, rimOf(own)) : null
    const deep = new Float64Array(count)
    if (inner) of.forEach((n, v) => { deep[n] = Math.max(deep[n]!, inner[v]!) })
    const stiff = broad.map((v, n) => Number((inner ? deep[n]! > THING : v > BROAD) && step[n]! > 0))
    // What is held only by way of a thing on the chain is of that thing.
    if (inner) { for (const n of step.map((_, n) => n).sort((a, b) => step[a]! - step[b]!)) {
      const by = up[n]!.reduce((best, m) => best < 0 || step[m]! < step[best]! ? m : best, -1)
      if (by >= 0 && stiff[by]) stiff[n] = 1
    }
}
    // The points of a star are of the star: what ends soon after something broad, and is no ring.
    const ringed = rings.map(v => of[v]!)
    for (let n = 0; n < count; n++) {
      if (down[n]!.length > 0 || stiff[n] || ringed.includes(n)) continue
      const tip = [n]
      while (up[tip.at(-1)!]!.length === 1 && !stiff[tip.at(-1)!]) tip.push(up[tip.at(-1)!]![0]!)
      const from = tip.pop()!
      if (stiff[from] && tip.length * LINK <= 2 * broad[from]!) {
        for (const each of tip) stiff[each] = 1
      }
    }
    const heads: [number, number][] = Array.from({ length: count }, (_, n) => [up[n]![0] ?? n, down[n]![0] ?? n])
    const seen = new Set<number>()
    const hung: Hung[] = []
    for (let n = 0; n < count; n++) {
      if (!stiff[n] || seen.has(n)) continue
      const all = [n]
      seen.add(n)
      for (let i = 0; i < all.length; i++) { for (const m of [...up[all[i]!]!, ...down[all[i]!]!]) { if (stiff[m] && !seen.has(m)) { seen.add(m); all.push(m) }
}
}
      all.sort((a, b) => step[a]! - step[b]!)
      if (inner) {
        const mine = [...of.keys()].filter(v => all.includes(of[v]!))
        const at = [up[all[0]!]![0] ?? all[0]!, all[0]!] as const
        const middle = [0, 1, 2].map(z => (nodes[at[0] * 3 + z]! + nodes[at[1] * 3 + z]!) / 2)
        const reaches = Math.max(...mine.map(v => long([0, 1, 2].map(z => rest[v * 3 + z]! - middle[z]!))))
        const pinned = new Set([...held, ...rings])
        hung.push({ at, long: Math.max(LINK, 2 / 3 * reaches), share: farFrom(own, mine).map((far, v) => pinned.has(v) ? 0 : Math.max(0, 1 - far / ALONG) ** 2) })
      }
      for (let i = 0; i < all.length; i++) {
        heads[all[i]!] = all.length > 1 ? [all[0]!, all.at(-1)!] : heads[all[i]!]!
        for (let j = i + 1; j < all.length; j++) {
          if (!links.some(([a, b]) => a === all[i] && b === all[j])) this.links.push([all[i]!, all[j]!, long(minus(nodes, all[i]!, nodes, all[j]!)), 0, false])
        }
      }
    }
    for (let n = 0; n < count; n++) {
      for (const a of up[n]!) {
        for (const b of down[n]!) {
          if (!(stiff[a] && stiff[b])) this.links.push([a, b, (inner ? BENDS : FOLDS) * long(minus(nodes, a, nodes, b)), 0, true])
        }
      }
    }
    this.heads = heads
    this.hung = hung
    this.spans = inner ? spansOf(links, nodes, Array.from(stiff, (is, n) => is > 0 || step[n] === 0 || ringed.includes(n))) : []
    // A point goes with the joint it is of and those next to that, by how near they are.
    this.blend = Array.from(of, (n, v) => {
      if (stiff[n]) return [[n, 1]]
      const each = [n, ...up[n]!, ...down[n]!].map((m): [number, number] => [m, 1 / (long(minus(rest, v, nodes, m)) + 0.5) ** 2])
      const sum = each.reduce((all, [, s]) => all + s, 0)
      return each.map(([m, s]) => [m, s / sum])
    })
    // Every joint as the cloth has it where it is held next to it; and how that is turned, by two places off it.
    const pins = Array.from({ length: count }, (_, n) => n).filter(n => step[n] === 0)
    this.pinned = Int32Array.from(pins)
    this.ringed = Int32Array.from(ringed.filter(n => step[n]! > 0))
    for (const n of this.ringed) this.weight[n] = 0
    this.seats = new Seats(host.rest, [...pins, ...this.ringed].flatMap(n => [...nodes.subarray(n * 3, n * 3 + 3)]))
    this.host = host
    this.load = new Float64Array(count * 3)
    for (const [a, b, l, pull] of this.links) {
      if (l === 0) continue
      const d = minus(nodes, b, nodes, a)
      for (let z = 0; z < 3; z++) {
        this.load[b * 3 + z]! += pull * d[z]! / l
        this.load[a * 3 + z]! -= pull * d[z]! / l
      }
    }
    const lo: Three = [0, 1, 2].map(z => Math.min(...Array.from({ length: count }, (_, n) => nodes[n * 3 + z]!)) - 60) as Three
    const hi = [0, 1].map(z => Math.max(...Array.from({ length: count }, (_, n) => nodes[n * 3 + z]!)) + 60)
    const [wide, high] = [Math.ceil((hi[0]! - lo[0]) / CELL) + 1, Math.ceil((hi[1]! - lo[1]) / CELL) + 1]
    this.field = { least: lo, wide, high, out: new Float64Array(wide * high) }
    this.face = { rest: new Float64Array(12), now: new Float64Array(12) }
    this.state = { at: nodes.slice(), speed: new Float64Array(count * 3), pins: new Float64Array((pins.length + this.ringed.length) * 3), placed: false, swung: new Float64Array(hung.length * 4), went: new Float64Array(hung.length), faced: new Float64Array(2), turn: 0 }
    this.fickle = [this.state]
    this.fast = Int32Array.from([...new Set([...held, ...Array.from(of.keys()).filter(v => this.ringed.includes(of[v]!))])])
    this.sewn = new Seats(host.rest, [...this.fast].flatMap(v => [...rest.subarray(v * 3, v * 3 + 3)]))
    this.floor = new Float64Array(count)
    const p = nodes.subarray(this.pinned[0]! * 3, this.pinned[0]! * 3 + 3)
    this.face.rest.set([...p, 1, 0, 0, 0, 1, 0, 0, 0, 1])
    this.face.now.set(this.face.rest)
    // Only what can come under it.
    this.near = under.map(({ rest }) => Int32Array.from(Array.from({ length: rest.length / 3 }, (_, v) => v * 3).filter(o => [0, 1].every(z => rest[o + z]! > lo[z]! - 30 && rest[o + z]! < hi[z]! + 30) && rest[o + 2]! > lo[2])))
    this.survey(under.map(({ rest }) => rest))
    for (let n = 0; n < count; n++) this.floor[n] = Math.min(0, this.over(nodes, n))
    this.way = Float64Array.of(1, 0)
  }

  private readonly pinned: Int32Array
  private readonly hung: readonly Hung[]
  private readonly spans: readonly Span[]
  /** The points of it that are made fast. */
  private readonly fast: Int32Array
  private readonly sewn: Seats
  private readonly ringed: Int32Array
  private readonly near: Int32Array[]
  private readonly host: Worn
  /** Which way round she stands against how she was drawn: the cosine and the sine. */
  private way: Float64Array

  reset(): void {
    this.state.placed = false
    this.state.speed.fill(0)
    this.state.swung.fill(0)
    this.state.went.fill(0)
  }

  /** Where the place it hangs by is as she carries it, and how that is turned: how a step to the side, up and out goes there now. */
  private turn(to: Float64Array): void {
    const p = this.nodes.subarray(this.pinned[0]! * 3, this.pinned[0]! * 3 + 3)
    const at = Float64Array.from([0, 0, 0, 10, 0, 0, 0, 10, 0, 0, 0, 10], (v, k) => v + p[k % 3]!)
    if (this.carry) {
      const all = Float32Array.from(at)
      this.carry(all)
      to.set(all)
    }
    else {
      const way = new Float64Array(12)
      for (let o = 0; o < 12; o += 3) this.seats.add(0, at, way, o, 1)
      for (let k = 0; k < 12; k++) to[k] = at[k]! + way[k]!
    }
    for (let o = 3; o < 12; o += 3) {
      for (let z = 0; z < 3; z++) to[o + z] = (to[o + z]! - to[z]!) / 10
    }
  }

  /** `p` told from where it hangs, sideways, up and out as drawn. */
  private told(p: ArrayLike<number>, o: number): Three {
    const { now } = this.face
    const { rest } = this.face
    const [x, y, z] = [p[o]! - now[0]!, p[o + 1]! - now[1]!, p[o + 2]! - now[2]!]
    return [3, 6, 9].map((k, i) => rest[i]! + x * now[k]! + y * now[k + 1]! + z * now[k + 2]!) as Three
  }

  /** How far out everything lies that is under it, seen from where it hangs. */
  private survey(under: readonly ArrayLike<number>[]): void {
    const { least, wide, high, out } = this.field
    out.fill(NONE)
    const { rest: a, now: b } = this.face
    for (const [n, points] of under.entries()) {
      for (const o of this.near[n]!) {
        const [px, py, pz] = [points[o]! - b[0]!, points[o + 1]! - b[1]!, points[o + 2]! - b[2]!]
        const x = a[0]! + px * b[3]! + py * b[4]! + pz * b[5]!
        const y = a[1]! + px * b[6]! + py * b[7]! + pz * b[8]!
        const z = a[2]! + px * b[9]! + py * b[10]! + pz * b[11]!
        const [i, j] = [Math.round((x - least[0]) / CELL), Math.round((y - least[1]) / CELL)]
        if (i < 0 || j < 0 || i >= wide || j >= high || z < least[2]) continue
        const k = j * wide + i
        if (z > out[k]!) out[k] = z
      }
    }
  }

  /** How far out a joint is over what is under it; far, where nothing is. */
  private over(at: ArrayLike<number>, n: number): number {
    const { least, wide, high, out } = this.field
    const [x, y, z] = this.told(at, n * 3)
    const [u, v] = [(x - least[0]) / CELL, (y - least[1]) / CELL]
    const [i, j] = [Math.floor(u), Math.floor(v)]
    if (i < 0 || j < 0 || i + 1 >= wide || j + 1 >= high) return -NONE
    let [sum, share] = [0, 0]
    for (let k = 0; k < 4; k++) {
      const h = out[(j + (k >> 1)) * wide + i + (k & 1)]!
      if (h === NONE) continue
      const by = (k & 1 ? u - i : 1 - u + i) * (k >> 1 ? v - j : 1 - v + j)
      sum += h * by
      share += by
    }
    return share > 0.05 ? z - sum / share : -NONE
  }

  /** Goes on by `seconds`, all it hangs from and lies on being where it is now, and she turned whole by `turn` (radians) about the upright line at `middle`. */
  advance(seconds: number, turn = 0, middle = 0): void {
    const { state, seats, nodes, pinned, ringed, face, count, links, weight, load, rubs, floor } = this
    seats.gone(this.host.points)
    this.sewn.gone(this.host.points)
    this.turn(face.now)
    // Which way round: how what faced the viewer does now, seen from above.
    const [c, s] = [face.now[11]!, face.now[9]!]
    const l = Math.sqrt(c * c + s * s) || 1
    this.way[0] = c / l
    this.way[1] = s / l
    const pins = new Float64Array(state.pins.length)
    // By one place alone or by several: there it is made fast.
    const all = [...pinned, ...ringed]
    all.forEach((n, k) => {
      for (let z = 0; z < 3; z++) pins[k * 3 + z] = nodes[n * 3 + z]!
      const way = new Float64Array(3)
      seats.add(k, pins.slice(k * 3, k * 3 + 3), way, 0, 1)
      for (let z = 0; z < 3; z++) pins[k * 3 + z]! += way[z]!
    })
    const { at, speed } = state
    if (!state.placed) {
      this.carried(at)
      speed.fill(0)
      state.pins.set(pins)
      state.placed = true
      state.swung.fill(0)
      state.went.fill(0)
      state.faced.set([Math.atan2(face.now[9]!, face.now[11]!) + turn, 0])
      state.turn = turn
    }
    if (seconds > 0) {
      this.survey(this.under.map(({ points }) => points))
      const ticks = Math.max(1, Math.round(seconds / H))
      const h = seconds / ticks
      const [cos, sin] = this.way as unknown as [number, number]
      const was = new Float64Array(count * 3)
      const force = new Float64Array(count * 3)
      const pushed = new Float64Array(count)
      const lost = 1 / (1 + rubs * h)
      const faces = Math.atan2(face.now[9]!, face.now[11]!) + turn
      const round = shorterWay(turn - state.turn) / ticks
      const [cr, sr] = [Math.cos(round), Math.sin(round)]
      const turns = Math.atan2(Math.sin(faces - state.faced[0]!), Math.cos(faces - state.faced[0]!)) / seconds
      const kick = (turns - state.faced[1]!) / ticks
      state.faced.set([faces, turns])
      for (let i = 1; i <= ticks; i++) {
        // She turns under it: seen from her it stays behind by as much, and has gone on from there.
        if (round !== 0) { for (let o = 0; o < at.length; o += 3) {
          const [x, z, a, b] = [at[o]! - middle, at[o + 2]!, speed[o]!, speed[o + 2]!]
          at[o] = middle + x * cr - z * sr
          at[o + 2] = z * cr + x * sr
          speed[o] = a * cr - b * sr
          speed[o + 2] = b * cr + a * sr
        }
}
        was.set(at)
        pushed.fill(0)
        for (let n = 0; n < count; n++) {
          force[n * 3] = load[n * 3]! * cos + load[n * 3 + 2]! * sin
          force[n * 3 + 1] = load[n * 3 + 1]!
          force[n * 3 + 2] = load[n * 3 + 2]! * cos - load[n * 3]! * sin
        }
        for (const [a, b, , pull] of links) {
          if (pull === 0) continue
          const d = minus(at, b, at, a)
          const by = pull / (long(d) || 1)
          for (let z = 0; z < 3; z++) {
            force[b * 3 + z]! -= by * d[z]!
            force[a * 3 + z]! += by * d[z]!
          }
        }
        for (let n = 0; n < count; n++) {
          if (weight[n] === 0) continue
          for (let z = n * 3; z < n * 3 + 3; z++) at[z]! += h * lost * (speed[z]! + h * weight[n]! * force[z]!)
        }
        all.forEach((n, k) => { for (let z = 0; z < 3; z++) at[n * 3 + z] = state.pins[k * 3 + z]! + (pins[k * 3 + z]! - state.pins[k * 3 + z]!) * i / ticks })
        for (let time = 0; time < TIMES; time++) {
          if (time === TIMES - 3) this.keepOut(at, floor, pushed)
          for (const [a, b, far, , least] of links) {
            const dx = at[b * 3]! - at[a * 3]!
            const dy = at[b * 3 + 1]! - at[a * 3 + 1]!
            const dz = at[b * 3 + 2]! - at[a * 3 + 2]!
            const now = Math.sqrt(dx * dx + dy * dy + dz * dz)
            const both = weight[a]! + weight[b]!
            if (both === 0 || now === 0 || (least && now >= far)) continue
            const by = (1 - far / now) / both
            const [ma, mb] = [by * weight[a]!, by * weight[b]!]
            at[a * 3]! += ma * dx
            at[a * 3 + 1]! += ma * dy
            at[a * 3 + 2]! += ma * dz
            at[b * 3]! -= mb * dx
            at[b * 3 + 1]! -= mb * dy
            at[b * 3 + 2]! -= mb * dz
          }
        }
        for (let z = 0; z < at.length; z++) speed[z] = (at[z]! - was[z]!) / h
        // What it lies on does not throw it off again; and its links rub on one another.
        for (let n = 0; n < count; n++) {
          if (pushed[n] === 0) continue
          const out = speed[n * 3]! * face.now[9]! + speed[n * 3 + 1]! * face.now[10]! + speed[n * 3 + 2]! * face.now[11]!
          const by = Math.max(0, Math.min(out, pushed[n]! / h))
          for (let z = 0; z < 3; z++) speed[n * 3 + z]! -= by * face.now[9 + z]!
        }
        for (const [a, b, , pull] of links) {
          if (pull === 0 || weight[a] === 0) continue
          for (let z = 0; z < 3; z++) {
            const by = (speed[b * 3 + z]! - speed[a * 3 + z]!) * GRINDS * h
            speed[a * 3 + z]! += by
            speed[b * 3 + z]! -= by
          }
        }
        this.swing(h, kick)
      }
      state.pins.set(pins)
      state.turn = turn
    }
    this.lay()
  }

  /** What hangs on the chain is left behind by where it hangs, and swings under it; as it swings, and as she turns, it turns. */
  private swing(h: number, kick: number): void {
    const { hung, state: { speed, swung, went }, face: { now } } = this
    const plumb = Math.atan2(-now[4]!, now[7]!)
    hung.forEach(({ at: [a, b], long }, k) => {
      const { pull, thrown, rubs } = swingOf(this.g * Math.min(this.lively, MOST_SLACK), long, this.lively, RUBS)
      const lost = 1 / (1 + 2 * rubs * Math.sqrt(pull) * h)
      let goes = 0
      for (let z = 0; z < 3; z++) goes += (speed[a * 3 + z]! + speed[b * 3 + z]!) / 2 * now[3 + z]!
      const o = k * 4
      swung[o + 1] = (swung[o + 1]! - pull * Math.sin(swung[o]! - plumb) * h - thrown * (goes - went[k]!) / long) * lost
      swung[o] = swung[o]! + swung[o + 1]! * h
      swung[o + 3] = (swung[o + 3]! - pull * (swung[o + 2]! - TURNS * swung[o]!) * h - TURNS * kick) * lost
      swung[o + 2] = swung[o + 2]! + swung[o + 3]! * h
      went[k] = goes
    })
  }

  private keepOut(at: Float64Array, floor: Float64Array, pushed: Float64Array): void {
    const { now } = this.face
    for (let n = 0; n < this.count; n++) {
      if (this.weight[n] === 0) continue
      const under = this.over(at, n) - floor[n]!
      if (under >= 0) continue
      pushed[n] = -under
      for (let z = 0; z < 3; z++) at[n * 3 + z]! -= under * now[9 + z]!
    }
  }

  /** Where each joint would be if it went stiffly with what it hangs from. */
  private carried(to: Float64Array): void {
    const { nodes, face: { rest, now } } = this
    for (let n = 0; n < this.count; n++) {
      const d = [0, 1, 2].map(z => nodes[n * 3 + z]! - rest[z]!)
      for (let z = 0; z < 3; z++) to[n * 3 + z] = now[z]! + d[0]! * now[3 + z]! + d[1]! * now[6 + z]! + d[2]! * now[9 + z]!
    }
  }

  /** Where its joints are; and a length of chain between two things goes from the one to the other in one bow, with no kinks. */
  private smooth(): Float64Array {
    const { state: { at }, spans, count } = this
    if (spans.length === 0) return at
    const to = at.slice()
    const as = new Float64Array(count * 3)
    this.carried(as)
    for (const { joints, ends, goes, bow } of spans) {
      const all = bow.reduce((sum, v) => sum + v * v, 0)
      for (let z = 0; z < 3; z++) {
        const even = joints.map((_, i) => ends.reduce((sum, e, k) => sum + goes[k]![i]! * (at[e * 3 + z]! - as[e * 3 + z]!), 0))
        const by = joints.reduce((sum, n, i) => sum + (at[n * 3 + z]! - as[n * 3 + z]! - even[i]!) * bow[i]!, 0) / all
        joints.forEach((n, i) => { to[n * 3 + z] = as[n * 3 + z]! + even[i]! + by * bow[i]! })
      }
    }
    return to
  }

  /** Puts its points where its joints are. */
  private lay(): void {
    const at = this.smooth()
    const { nodes, own: { rest, points }, heads, blend, count, face } = this
    let far = 0
    for (let z = 0; z < at.length; z++) far = Math.max(far, Math.abs(at[z]! - nodes[z]!))
    if (far < STILL && this.state.swung.every(v => Math.abs(v) < STILL)) {
      points.set(rest)
      return
    }
    const ways = new Float64Array(count * 9)
    for (let n = 0; n < count; n++) {
      const [a, b] = heads[n]!
      const d0 = minus(nodes, b, nodes, a)
      const d1 = minus(at, b, at, a)
      const [l0, l1] = [long(d0), long(d1)]
      const [x, y, z] = l0 ? d0.map(v => v / l0) as Three : [0, 0, 0]
      const as = [0, 1, 2].map(k => x * face.now[3 + k]! + y * face.now[6 + k]! + z * face.now[9 + k]!) as Three
      const to = l1 ? d1.map(v => v / l1) as Three : as
      for (let k = 0; k < 3; k++) {
        const v: Three = [face.now[3 + k * 3]!, face.now[4 + k * 3]!, face.now[5 + k * 3]!]
        ways.set(l0 && l1 ? turnedAs(as, to, v) : v, n * 9 + k * 3)
      }
    }
    blend.forEach((each, v) => {
      let [x, y, z] = [0, 0, 0]
      for (const [n, share] of each) {
        const [a, b, c] = minus(rest, v, nodes, n)
        const w = n * 9
        x += share * (at[n * 3]! + a * ways[w]! + b * ways[w + 3]! + c * ways[w + 6]!)
        y += share * (at[n * 3 + 1]! + a * ways[w + 1]! + b * ways[w + 4]! + c * ways[w + 7]!)
        z += share * (at[n * 3 + 2]! + a * ways[w + 2]! + b * ways[w + 5]! + c * ways[w + 8]!)
      }
      points[v * 3] = x
      points[v * 3 + 1] = y
      points[v * 3 + 2] = z
      this.hung.forEach(({ share }, k) => { if (share[v]! > 0) this.turnOne(v * 3, k, share[v]!) })
    })
    // By these it is made fast: each goes wherever its own place goes, and not with the first link.
    const way = new Float64Array(3)
    this.fast.forEach((v, k) => {
      const p = rest.subarray(v * 3, v * 3 + 3)
      way.fill(0)
      this.sewn.add(k, p, way, 0, 1)
      for (let z = 0; z < 3; z++) points[v * 3 + z] = p[z]! + way[z]!
    })
  }

  /** Turns one point about where the thing hangs that it goes along with. */
  private turnOne(o: number, k: number, share: number): void {
    const { state: { at, swung }, face: { now }, own: { points } } = this
    const [a, b] = this.hung[k]!.at
    const [roll, turn] = [share * soft(swung[k * 4]!), share * soft(swung[k * 4 + 2]!, MOST_TURNED)]
    const d = [0, 1, 2].map(z => points[o + z]! - (at[a * 3 + z]! + at[b * 3 + z]!) / 2)
    const [x, y, z] = [3, 6, 9].map(k => d[0]! * now[k]! + d[1]! * now[k + 1]! + d[2]! * now[k + 2]!) as Three
    const u = x * Math.cos(roll) - y * Math.sin(roll)
    const v = x * Math.sin(roll) + y * Math.cos(roll)
    // It lies on her: whichever side goes in as it turns, that much it comes out.
    const w = z + u * Math.sin(turn) + Math.abs(Math.sin(turn)) * this.hung[k]!.long / 2
    for (let c = 0; c < 3; c++) points[o + c]! += (u * Math.cos(turn) - x) * now[3 + c]! + (v - y) * now[6 + c]! + (w - z) * now[9 + c]!
  }

  /** How far its joints are from where they would be if it went stiffly with what it hangs from: the furthest, in drawing pixels, and which way. */
  get gone(): Three {
    const stiff = new Float64Array(this.count * 3)
    this.carried(stiff)
    let most: Three = [0, 0, 0]
    for (let n = 0; n < this.count; n++) {
      const d = minus(this.state.at, n, stiff, n)
      if (long(d) > long(most)) most = d
    }
    return most
  }

  /** How much longer or shorter than drawn its links are at the most, as a share, and how far it is in what is under it, in drawing pixels. */
  get faults(): { stretch: number, sunk: number } {
    let [stretch, sunk] = [0, 0]
    for (const [a, b, far, pull] of this.links) {
      if (pull > 0) stretch = Math.max(stretch, Math.abs(long(minus(this.state.at, b, this.state.at, a)) / far - 1))
    }
    for (let n = 0; n < this.count; n++) {
      if (this.weight[n]! > 0) sunk = Math.max(sunk, this.floor[n]! - this.over(this.state.at, n))
    }
    return { stretch, sunk }
  }

  get joints(): number { return this.count }
}

/** The vertices of a part drawn nearest to places of the drawing. */
export function drawnAt({ drawn }: Worn, places: readonly Readonly<VnextPlace>[]): number[] {
  return [...new Set(places.map((p) => {
    let [least, at] = [Infinity, 0]
    for (let v = 0; v < drawn.length / 3; v++) {
      const far = (drawn[v * 3]! - p[0]!) ** 2 + (drawn[v * 3 + 1]! - p[1]!) ** 2 + (Math.abs(drawn[v * 3 + 2]! - (p[2] ?? 0)) > 0.5 ? 1e6 : 0)
      if (far < least) [least, at] = [far, v]
    }
    return at
  }))]
}
