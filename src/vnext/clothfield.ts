// A net for a piece of cloth that goes round her: a collar sewn on all round the neck. It cannot be told from before, as
// what is only seen there is (hungpieces.ts). So two fields are told over the surface itself: how far along the line it
// is sewn on by a place is, and how far from there to where it is free. The net is where those are even.

import { clamp } from './math'

export interface Surface { points: Float32Array, triangles: Uint16Array }

/** `along` and `down` tell of each vertex where on the net it is, in its columns and rows. */
export interface Field { across: number, rows: number, closed: boolean, rest: Float32Array, along: Float64Array, down: Float64Array }

/** Where a line meets a surface: how far along the line, in the triangle that begins where, and the shares of its corners. */
export interface Meeting { far: number, triangle: number, shares: [number, number, number] }

/** No cell is narrower where it is sewn on than this share of an even one. */
const LEAST = 0.4
const ROUNDS = 4000
/** What is next to a place tells in where that is by no less than this. */
const TELLS = 0.02
const DONE = 1e-7
/** How deep it is is told by so many places down it, on so many threads. */
const LEVELS = 48
const THREADS = 24
/** Along where it is free, by so many places. */
const PLACES = 96
/** Vertices as near as this, in drawing pixels, are one: a piece is cut where its front and its back are painted apart. */
const ONE = 1 / 64

/** Vertices at one place are one: which of those each is, and the first of each. */
function welded(p: Float32Array): { of: Uint32Array, each: number[] } {
  const known = new Map<string, number>()
  const each: number[] = []
  const of = new Uint32Array(p.length / 3)
  for (let v = 0; v < of.length; v++) {
    const key = [0, 1, 2].map(z => Math.round(p[v * 3 + z]! / ONE)).join()
    let n = known.get(key)
    if (n === undefined) {
      known.set(key, n = each.length)
      each.push(v)
    }
    of[v] = n
  }
  return { of, each }
}

/** Which places of a surface are next to which, and in how many of its triangles; without those that are none. */
function woven({ triangles }: Surface, of: Uint32Array, count: number) {
  const faces: [number, number, number][] = []
  const next: Map<number, number>[] = Array.from({ length: count }, () => new Map())
  for (let t = 0; t < triangles.length; t += 3) {
    const f = [of[triangles[t]!]!, of[triangles[t + 1]!]!, of[triangles[t + 2]!]!] as [number, number, number]
    if (f[0] === f[1] || f[1] === f[2] || f[2] === f[0]) continue
    faces.push(f)
    for (let k = 0; k < 3; k++) {
      const [a, b] = [f[k]!, f[(k + 1) % 3]!]
      next[a]!.set(b, (next[a]!.get(b) ?? 0) + 1)
      next[b]!.set(a, (next[b]!.get(a) ?? 0) + 1)
    }
  }
  return { faces, next }
}

/** From one place to another along a surface the shortest way, without the first; null if there is none. */
function wayTo(from: number, to: number, next: readonly Map<number, number>[], far: (a: number, b: number) => number): number[] | null {
  if (from === to) return []
  if (next[from]!.has(to)) return [to]
  const reach = new Map([[from, 0]])
  const back = new Map<number, number>()
  const open = new Set([from])
  while (open.size > 0) {
    let [n, least] = [-1, Infinity]
    for (const o of open) { if (reach.get(o)! < least) [n, least] = [o, reach.get(o)!] }
    open.delete(n)
    if (n === to) break
    for (const o of next[n]!.keys()) {
      const by = least + far(n, o)
      if (by >= (reach.get(o) ?? Infinity)) continue
      reach.set(o, by)
      back.set(o, n)
      open.add(o)
    }
  }
  if (!reach.has(to)) return null
  const all = [to]
  while (back.get(all[0]!) !== from) all.unshift(back.get(all[0]!)!)
  return all
}

/**
 * The net of a surface from the line `at` to the line `free`, both of them vertices of it in order and the same way
 * round, with cells of about `cell`; round and back to where it began if both lines are. Null if it is none.
 */
export function fieldOf(surface: Surface, at: readonly number[], free: readonly number[], cell: number, most: readonly [across: number, rows: number]): Field | null {
  const { points: p } = surface
  const { of, each } = welded(p)
  const count = each.length
  const place = (n: number, z: number) => p[each[n]! * 3 + z]!
  const far = (a: number, b: number) => Math.sqrt((place(a, 0) - place(b, 0)) ** 2 + (place(a, 1) - place(b, 1)) ** 2 + (place(a, 2) - place(b, 2)) ** 2)
  const { faces, next } = woven(surface, of, count)
  const line = (told: readonly number[]): number[] | null => {
    const all = [of[told[0]!]!]
    for (const v of told.slice(1)) {
      const on = wayTo(all.at(-1)!, of[v]!, next, far)
      if (!on) return null
      all.push(...on)
    }
    return all
  }
  const [sewn, loose] = [line(at), line(free)]
  if (!sewn || !loose || sewn.length < 3 || loose.length < 3) return null
  const closed = sewn[0] === sewn.at(-1) && loose[0] === loose.at(-1)
  const lengths = (l: readonly number[]) => l.reduce<number[]>((all, v, i) => [...all, i ? all[i - 1]! + far(l[i - 1]!, v) : 0], [])
  const [farSewn, farLoose] = [lengths(sewn), lengths(loose)]
  const [wide, narrow] = [farLoose.at(-1)!, farSewn.at(-1)!]
  if (!(wide > 0) || !(narrow > 0)) return null

  // Each place where it is free hangs from the nearest where it is sewn on, but no two from one. Round and round, evenly.
  const by = Array.from({ length: PLACES + 1 }, (_, k) => {
    let i = 0
    while (i < loose.length - 2 && farLoose[i + 1]! < wide * k / PLACES) i++
    let [best, least] = [0, Infinity]
    sewn.forEach((v, j) => {
      const d = far(v, loose[i]!)
      if (d < least) [least, best] = [d, farSewn[j]! / narrow]
    })
    return best
  })
  let furthest = by[0]!
  const steps = by.slice(1).map((v) => {
    const on = v - furthest
    furthest = Math.max(furthest, v)
    return closed ? 1 / PLACES : Math.max(LEAST / PLACES, on)
  })
  const all = steps.reduce((a, b) => a + b)
  const hangs = steps.reduce<number[]>((sum, v) => [...sum, sum.at(-1)! + v / all], [0])
  /** Which share of the way along where it is free hangs from a share of the way along where it is sewn on. */
  const shareOf = (share: number) => {
    let k = 0
    while (k < PLACES - 1 && hangs[k + 1]! < share) k++
    return (k + clamp((share - hangs[k]!) / (hangs[k + 1]! - hangs[k]!), 0, 1)) / PLACES
  }

  // What is known: the two lines, and the sides between them.
  const along = new Float64Array(count).fill(Number.NaN)
  const down = new Float64Array(count).fill(Number.NaN)
  const lay = (of: readonly number[], share: (i: number) => number, d: number) => of.forEach((v, i) => {
    if (Number.isNaN(along[v]!)) [along[v], down[v]] = [share(i), d]
  })
  lay(sewn, i => shareOf(farSewn[i]! / narrow), 0)
  lay(loose, i => farLoose[i]! / wide, 1)
  const lined = Uint8Array.from(along, v => Number(!Number.isNaN(v)))
  if (!closed) {
    for (const [ends, share] of [[[sewn[0]!, loose[0]!], 0], [[sewn.at(-1)!, loose.at(-1)!], 1]] as const) {
      const open: number[] = [...ends]
      while (open.length > 0) {
        for (const [b, sides] of next[open.pop()!]!) {
          if (sides !== 1 || !Number.isNaN(along[b]!)) continue
          along[b] = share
          open.push(b)
        }
      }
    }
  }
  const fixed = Uint8Array.from(along, v => Number(!Number.isNaN(v)))
  // Each tells in the next by how the triangles beside them are shaped: else how they were cut would skew the net.
  const tells: Map<number, number>[] = next.map(n => new Map([...n.keys()].map(b => [b, 0])))
  for (const f of faces) {
    const [a, b, c] = [far(f[1], f[2]) ** 2, far(f[2], f[0]) ** 2, far(f[0], f[1]) ** 2]
    const whole = Math.sqrt(Math.max(1e-12, 2 * (a * b + b * c + c * a) - a * a - b * b - c * c))
    for (const [v, w, by] of [[f[1], f[2], b + c - a], [f[2], f[0], c + a - b], [f[0], f[1], a + b - c]] as const) {
      tells[v]!.set(w, tells[v]!.get(w)! + by / whole)
      tells[w]!.set(v, tells[w]!.get(v)! + by / whole)
    }
  }
  const near = tells.map(n => [...n].map(([b, w]) => [b, Math.max(TELLS, w)] as const))
  /** Round it `along` begins anew: `b` as told from `a`. */
  const round = (b: number, a: number) => closed ? b - Math.round(b - a) : b
  // Begun as the nearest that is known; then each as the mean of those next to it.
  const queue = Array.from({ length: count }, (_, v) => v).filter(v => fixed[v])
  for (const v of queue) {
    for (const [b] of near[v]!) {
      if (!Number.isNaN(along[b]!)) continue
      along[b] = along[v]!
      queue.push(b)
    }
  }
  for (let v = 0; v < count; v++) {
    // What hangs together with neither line is no part of it.
    if (Number.isNaN(along[v]!)) return null
    if (Number.isNaN(down[v]!)) down[v] = 0.5
  }
  for (let n = 0; n < ROUNDS; n++) {
    let most = 0
    for (let v = 0; v < count; v++) {
      if (near[v]!.length === 0 || lined[v]) continue
      let [a, d, sum] = [0, 0, 0]
      for (const [b, w] of near[v]!) {
        a += round(along[b]!, along[v]!) * w
        d += down[b]! * w
        sum += w
      }
      const x = fixed[v] ? 0 : 1.7 * (a / sum - along[v]!)
      const y = 1.7 * (d / sum - down[v]!)
      along[v] = along[v]! + x
      down[v] = down[v]! + y
      most = Math.max(most, Math.abs(x), Math.abs(y))
    }
    if (most < DONE) break
  }

  /** Where on the surface it is so far along and down. */
  const find = (a: number, d: number, to: Float64Array): boolean => {
    let [best, least] = [-1, Infinity]
    const share = [0, 0, 0]
    faces.forEach((f, n) => {
      const [y1, y2, y3] = [down[f[0]]!, down[f[1]]!, down[f[2]]!]
      if (Math.min(y1, y2, y3) > d + 1e-6 || Math.max(y1, y2, y3) < d - 1e-6) return
      const x1 = round(along[f[0]]!, a)
      const [x2, x3] = [round(along[f[1]]!, x1), round(along[f[2]]!, x1)]
      const whole = (x2 - x1) * (y3 - y1) - (x3 - x1) * (y2 - y1)
      if (Math.abs(whole) < 1e-14) return
      const v = ((a - x1) * (y3 - y1) - (x3 - x1) * (d - y1)) / whole
      const w = ((x2 - x1) * (d - y1) - (a - x1) * (y2 - y1)) / whole
      const out = Math.max(0, -v, -w, v + w - 1)
      if (out < least) [least, best, share[0], share[1], share[2]] = [out, n, 1 - v - w, v, w]
    })
    if (best < 0) return false
    const kept = share.map(s => Math.max(0, s))
    const sum = kept[0]! + kept[1]! + kept[2]!
    for (let z = 0; z < 3; z++) to[z] = faces[best]!.reduce((all, n, k) => all + place(n, z) * kept[k]!, 0) / sum
    return true
  }
  // Told so that every row is as deep as the next.
  const [one, other] = [new Float64Array(3), new Float64Array(3)]
  const deep = new Float64Array(LEVELS + 1)
  for (let k = 0; k < THREADS; k++) {
    if (!find((k + 0.5) / THREADS, 0, one)) return null
    for (let n = 1; n <= LEVELS; n++) {
      if (!find((k + 0.5) / THREADS, n / LEVELS, other)) return null
      deep[n] = deep[n]! + Math.sqrt((other[0]! - one[0]!) ** 2 + (other[1]! - one[1]!) ** 2 + (other[2]! - one[2]!) ** 2) / THREADS
      one.set(other)
    }
  }
  for (let n = 1; n <= LEVELS; n++) deep[n] = deep[n]! + deep[n - 1]!
  const tall = deep[LEVELS]!
  if (!(tall > 0)) return null
  const level = (d: number) => {
    const k = clamp(Math.floor(d * LEVELS), 0, LEVELS - 1)
    return (deep[k]! + (deep[k + 1]! - deep[k]!) * (d * LEVELS - k)) / tall
  }
  const levelAt = (share: number) => {
    let k = 0
    while (k < LEVELS - 1 && deep[k + 1]! < share * tall) k++
    return (k + (share * tall - deep[k]!) / (deep[k + 1]! - deep[k]! || 1)) / LEVELS
  }

  const cells = clamp(Math.round(wide / cell), 4, most[0])
  const across = closed ? cells : cells + 1
  const rows = clamp(Math.round(tall / cell) + 1, 5, most[1])
  const rest = new Float32Array(across * rows * 3)
  for (let i = 0; i < across * rows; i++) {
    if (!find((i % across) / cells, levelAt(Math.floor(i / across) / (rows - 1)), one)) return null
    rest.set(one, i * 3)
  }
  const told = (all: Float64Array, as: (v: number) => number) => Float64Array.from(of, n => as(all[n]!))
  return { across, rows, closed, rest, along: told(along, a => (closed ? a - Math.floor(a) : a) * cells), down: told(down, d => level(d) * (rows - 1)) }
}

/** Where a line through the point at `o` of `from`, along `way` there, meets a surface: the furthest that way that is no nearer than `low` and no further than `high`. */
export function meeting({ points: p, triangles }: Surface, from: ArrayLike<number>, way: ArrayLike<number>, o: number, low: number, high: number): Meeting | null {
  const [x, y, z] = [from[o]!, from[o + 1]!, from[o + 2]!]
  const [u, v, w] = [way[o]!, way[o + 1]!, way[o + 2]!]
  let found: Meeting | null = null
  for (let t = 0; t < triangles.length; t += 3) {
    const [a, b, c] = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3]
    const [e1, e2, e3] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
    const [f1, f2, f3] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
    const [q1, q2, q3] = [v * f3 - w * f2, w * f1 - u * f3, u * f2 - v * f1]
    const all = e1 * q1 + e2 * q2 + e3 * q3
    if (Math.abs(all) < 1e-9) continue
    const [s1, s2, s3] = [x - p[a]!, y - p[a + 1]!, z - p[a + 2]!]
    const m = (s1 * q1 + s2 * q2 + s3 * q3) / all
    if (m < -1e-9 || m > 1 + 1e-9) continue
    const [r1, r2, r3] = [s2 * e3 - s3 * e2, s3 * e1 - s1 * e3, s1 * e2 - s2 * e1]
    const n = (u * r1 + v * r2 + w * r3) / all
    if (n < -1e-9 || m + n > 1 + 1e-9) continue
    const far = (f1 * r1 + f2 * r2 + f3 * r3) / all
    if (far < low || far > high || (found && far <= found.far)) continue
    found = { far, triangle: t, shares: [1 - m - n, m, n] }
  }
  return found
}
