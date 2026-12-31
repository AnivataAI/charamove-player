// Cloth so stiff for how close its net is that a step is far too long for what bends it: a ribbon, a collar. What pulls it
// back is found from where the step ends, not where it begins; for all of a thread at once, down the net and then round.

import type { ClothNet } from './cloth'
import type { Made } from './fabric'

/** Bent fast it takes more to bend, as threads that rub do: as much again as at rest where it bends all of its way in this long, in seconds. */
const SLOWS = 0.004

/** Three points of a thread, by how much each tells in how it is bent there, and by what that pulls. */
export interface Bend { at: [number, number, number], by: [number, number, number], pull: number }

/** All threads one way, each a band of three to either side of its middle, as solved. */
export class Threads {
  private readonly own: Float64Array
  private readonly next: Float64Array
  private readonly over: Float64Array

  constructor(private readonly threads: readonly Int32Array[], bends: readonly Bend[], weighs: Float64Array, extra: Float64Array | null, squared: number) {
    const count = weighs.length
    const own = this.own = new Float64Array(count)
    const next = this.next = new Float64Array(count)
    const over = this.over = new Float64Array(count)
    for (const thread of threads) {
      for (const i of thread) own[i] = weighs[i]! + squared * (extra ? extra[i]! : 0)
    }
    for (const { at: [a, b, c], by: [x, y, z], pull } of bends) {
      const k = pull * squared
      own[a] = own[a]! + k * x * x
      own[b] = own[b]! + k * y * y
      own[c] = own[c]! + k * z * z
      next[a] = next[a]! + k * x * y
      next[b] = next[b]! + k * y * z
      over[a] = over[a]! + k * x * z
    }
    for (const thread of threads) {
      for (let n = 0; n < thread.length; n++) {
        const i = thread[n]!
        const [h, g] = [n > 0 ? thread[n - 1]! : -1, n > 1 ? thread[n - 2]! : -1]
        if (h >= 0) own[i] = own[i]! - next[h]! * next[h]! * own[h]!
        if (g >= 0) own[i] = own[i]! - over[g]! * over[g]! * own[g]!
        if (h >= 0) next[i] = next[i]! - next[h]! * over[h]! * own[h]!
        next[i] = next[i]! / own[i]!
        over[i] = over[i]! / own[i]!
      }
    }
  }

  solve(p: Float64Array): void {
    const { threads, own, next, over } = this
    for (const thread of threads) {
      const last = thread.length - 1
      for (let z = 0; z < 3; z++) {
        for (let n = 0; n <= last; n++) {
          const i = thread[n]!
          let v = p[i * 3 + z]!
          if (n > 0) v -= next[thread[n - 1]!]! * p[thread[n - 1]! * 3 + z]!
          if (n > 1) v -= over[thread[n - 2]!]! * p[thread[n - 2]! * 3 + z]!
          p[i * 3 + z] = v
        }
        for (let n = last; n >= 0; n--) {
          const i = thread[n]!
          let v = p[i * 3 + z]! / own[i]!
          if (n < last) v -= next[i]! * p[thread[n + 1]! * 3 + z]!
          if (n + 1 < last) v -= over[i]! * p[thread[n + 2]! * 3 + z]!
          p[i * 3 + z] = v
        }
      }
    }
  }
}

export class Bending {
  private readonly bends: Bend[] = []
  private readonly first: number
  private readonly weighs: Float64Array
  private readonly down: Threads
  private readonly round: Threads | Rings
  private readonly top: Float64Array
  private readonly on: number

  constructor({ across, rows, closed, metre }: ClothNet, m: Made, down: ArrayLike<number>, round: ArrayLike<number>, step: number) {
    this.on = step + SLOWS
    const count = across * rows
    this.first = across
    this.top = m.top
    this.weighs = Float64Array.from(m.light, light => 1 / light)
    const [drops, rounds]: [Bend[], Bend[]] = [[], []]
    for (let i = 2 * across; i < count; i++) {
      const by = down[i]! / down[i - across]!
      const pull = m.below[i]! * (1 + m.sticks[i]!)
      drops.push({ at: [i - 2 * across, i - across, i], by: [by, -1 - by, 1], pull })
    }
    for (let i = across; i < count; i++) {
      const [starts, ends] = [i % across === 0, (i + 1) % across === 0]
      if ((starts || ends) && !closed) continue
      const [from, to] = [starts ? i - 1 + across : i - 1, ends ? i + 1 - across : i + 1]
      const [l1, l2] = [round[from]! / metre, round[i]! / metre]
      rounds.push({ at: [from, i, to], by: [1 / l1, -1 / l1 - 1 / l2, 1 / l2], pull: m.ahead[i]! * l2 * (1 + m.sticksRound[i]!) })
    }
    this.bends = [...drops, ...rounds]
    const squared = step * this.on
    // The first row goes where it is taken.
    const own = drops.map(({ at, by, pull }): Bend => at[0] < across ? { at: [at[1], at[2], at[2]], by: [by[1], by[2], 0], pull } : { at, by, pull })
    this.down = new Threads(Array.from({ length: across }, (_, c) => Int32Array.from({ length: rows - 1 }, (_, r) => (r + 1) * across + c)), own, this.weighs, m.top, squared)
    this.round = closed ? new Rings(across, 1, rows, this.weighs, rounds, squared) : new Threads(Array.from({ length: rows - 1 }, (_, r) => Int32Array.from({ length: across }, (_, c) => (r + 1) * across + c)), rounds, this.weighs, null, squared)
  }

  /** Has `pull`, as worked out from where the points are, going by `speed`, be what tells over the step. */
  ease(pull: Float64Array, speed: Float64Array): void {
    const { bends, first, weighs, on, top } = this
    for (const { at: [a, b, c], by: [x, y, z], pull: k } of bends) {
      for (let n = 0; n < 3; n++) {
        const by = on * k * (x * speed[a * 3 + n]! + y * speed[b * 3 + n]! + z * speed[c * 3 + n]!)
        pull[a * 3 + n] = pull[a * 3 + n]! - x * by
        pull[b * 3 + n] = pull[b * 3 + n]! - y * by
        pull[c * 3 + n] = pull[c * 3 + n]! - z * by
      }
    }
    for (let o = first * 3; o < first * 6; o++) pull[o] = pull[o]! - on * top[Math.floor(o / 3)]! * (speed[o]! - speed[o - first * 3]!)
    this.down.solve(pull)
    for (let o = first * 3; o < pull.length; o++) pull[o] = pull[o]! * weighs[Math.floor(o / 3)]!
    this.round.solve(pull)
    for (let o = first * 3; o < pull.length; o++) pull[o] = pull[o]! * weighs[Math.floor(o / 3)]!
  }
}

/** All threads round a net that has no sides, from one row to another. Of each ring the last two points are found first, from all the others, and those then as of a thread between them. */
class Rings {
  private readonly inner: Threads
  private readonly rings: { ends: [number, number], rest: Int32Array, by: Float64Array, own: [number, number, number] }[] = []

  constructor(across: number, from: number, rows: number, weighs: Float64Array, round: readonly Bend[], squared: number) {
    const of = (i: number) => i % across
    const free = (i: number) => of(i) < across - 2
    const within = round.filter(({ at }) => at.every(free) && of(at[0]) < of(at[1]) && of(at[1]) < of(at[2]))
    const others = round.filter(bend => !within.includes(bend))
    // What bends over the ends tells in the points between them too, of which it has one, or two next to each other.
    for (const { at, by, pull } of others) {
      const told = [0, 1, 2].filter(n => free(at[n]!)).sort((a, b) => at[a]! - at[b]!)
      if (told.length === 0) continue
      const [a, b] = [told[0]!, told.at(-1)!]
      within.push({ at: [at[a]!, at[b]!, at[b]!], by: [by[a]!, a === b ? 0 : by[b]!, 0], pull })
    }
    const sides = new Map<number, Float64Array>()
    const ends = new Map<number, [number, number, number]>()
    for (let r = from; r < rows; r++) {
      sides.set(r, new Float64Array(across * 2))
      ends.set(r, [weighs[(r + 1) * across - 2]!, 0, weighs[(r + 1) * across - 1]!])
    }
    for (const { at, by, pull } of others) {
      const r = Math.floor(at[0] / across)
      const side = sides.get(r)!
      const own = ends.get(r)!
      for (let a = 0; a < 3; a++) {
        for (let b = 0; b < 3; b++) {
          const k = squared * pull * by[a]! * by[b]!
          const [i, j] = [of(at[a]!), of(at[b]!)]
          if (i < across - 2 && j < across - 2) continue
          if (i < across - 2) side[i * 2 + j - across + 2] = side[i * 2 + j - across + 2]! + k
          else if (j >= i) own[i - across + 2 + j - across + 2] = own[i - across + 2 + j - across + 2]! + k
        }
      }
    }
    this.inner = new Threads(Array.from({ length: rows - from }, (_, r) => Int32Array.from({ length: across - 2 }, (_, c) => (r + from) * across + c)), within, weighs, null, squared)
    const solved = new Float64Array(weighs.length * 3)
    for (let r = from; r < rows; r++) {
      for (let c = 0; c < across - 2; c++) {
        solved[(r * across + c) * 3] = sides.get(r)![c * 2]!
        solved[(r * across + c) * 3 + 1] = sides.get(r)![c * 2 + 1]!
      }
    }
    this.inner.solve(solved)
    for (let r = from; r < rows; r++) {
      const [side, own] = [sides.get(r)!, ends.get(r)!]
      const by = new Float64Array(across * 2 - 4)
      for (let c = 0; c < across - 2; c++) {
        const [x, y] = [solved[(r * across + c) * 3]!, solved[(r * across + c) * 3 + 1]!]
        by[c * 2] = x
        by[c * 2 + 1] = y
        own[0] -= side[c * 2]! * x
        own[1] -= side[c * 2]! * y
        own[2] -= side[c * 2 + 1]! * y
      }
      const size = own[0] * own[2] - own[1] * own[1]
      this.rings.push({ ends: [(r + 1) * across - 2, (r + 1) * across - 1], rest: Int32Array.from({ length: across - 2 }, (_, c) => r * across + c), by, own: [own[2] / size, -own[1] / size, own[0] / size] })
    }
  }

  solve(pull: Float64Array): void {
    const { rings } = this
    for (const { ends: [e, f], rest, by, own } of rings) {
      for (let w = 0; w < 3; w++) {
        let x = pull[e * 3 + w]!
        let y = pull[f * 3 + w]!
        for (let c = 0; c < rest.length; c++) {
          const v = pull[rest[c]! * 3 + w]!
          x -= by[c * 2]! * v
          y -= by[c * 2 + 1]! * v
        }
        pull[e * 3 + w] = own[0] * x + own[1] * y
        pull[f * 3 + w] = own[1] * x + own[2] * y
      }
    }
    this.inner.solve(pull)
    for (const { ends: [e, f], rest, by } of rings) {
      for (let c = 0; c < rest.length; c++) {
        for (let w = 0; w < 3; w++) pull[rest[c]! * 3 + w] = pull[rest[c]! * 3 + w]! - by[c * 2]! * pull[e * 3 + w]! - by[c * 2 + 1]! * pull[f * 3 + w]!
      }
    }
  }
}

/** The same of a tube: its rings have no ends. */
export class TubeBending {
  private readonly bends: Bend[] = []
  private readonly first: Threads
  private readonly rings: Rings

  /** `fixed` says which points go where they are taken. */
  constructor({ across, rows }: { across: number, rows: number }, private readonly weighs: Float64Array, private readonly fixed: Uint8Array, down: readonly Bend[], round: readonly Bend[], squared: number) {
    const heavy = weighs.map((w, i) => fixed[i] ? w * FIXED : w)
    this.bends = [...down, ...round]
    this.first = new Threads(Array.from({ length: across }, (_, c) => Int32Array.from({ length: rows }, (_, r) => r * across + c)), down, heavy, null, squared)
    this.rings = new Rings(across, 0, rows, heavy, round, squared)
  }

  /** As Bending's, with `pull` told as how fast it makes each point go, and `speed` as against what it is bent from. */
  ease(pull: Float64Array, speed: Float64Array, told: (n: number) => number, step: number): void {
    const { bends, weighs, fixed } = this
    for (let i = 0; i < weighs.length; i++) {
      for (let z = i * 3; z < i * 3 + 3; z++) pull[z] = fixed[i] ? 0 : pull[z]! * weighs[i]!
    }
    for (let n = 0; n < bends.length; n++) {
      const { at: [a, b, c], by: [x, y, z] } = bends[n]!
      const k = told(n) * step
      for (let w = 0; w < 3; w++) {
        const by = k * (x * speed[a * 3 + w]! + y * speed[b * 3 + w]! + z * speed[c * 3 + w]!)
        pull[a * 3 + w] = pull[a * 3 + w]! - x * by
        pull[b * 3 + w] = pull[b * 3 + w]! - y * by
        pull[c * 3 + w] = pull[c * 3 + w]! - z * by
      }
    }
    this.first.solve(pull)
    for (let o = 0; o < pull.length; o++) pull[o] = pull[o]! * weighs[Math.floor(o / 3)]!
    this.rings.solve(pull)
  }
}
/** What is taken along weighs so many times more, for what bends the cloth next to it. */
const FIXED = 1e9
