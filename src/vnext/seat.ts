// Where something is that is sewn to a mesh, wherever that has gone and however it is turned there: a pocket on a coat,
// a flap on a sleeve. It goes as what is about the place it is sewn on by does, as one, and is not drawn out of shape.

/** What is about a place is told by so many of the mesh's vertices next to it. */
const ABOUT = 32
/** One way across them is as good as another, once they reach this share as far that way as any. */
const BROAD = 0.3

/** Places of a mesh, each with what is about it: its middle, two ways across it, and how it all lay as drawn. */
export class Seats {
  private readonly count: number
  private readonly about: number
  private readonly on: Uint32Array
  private readonly share: Float64Array
  /** How far each is along either way, from the middle. */
  private readonly along: Float64Array
  /** The middle and the three ways that are square to each other, as drawn and now. */
  private readonly drawn: Float64Array
  private readonly now: Float64Array

  /** `rest` is the mesh as drawn, `places` where on it something is sewn, three to each. */
  constructor(rest: ArrayLike<number>, places: ArrayLike<number>) {
    const count = this.count = places.length / 3
    const about = this.about = Math.min(ABOUT, rest.length / 3)
    this.on = new Uint32Array(count * about)
    this.share = new Float64Array(count * about)
    this.along = new Float64Array(count * about * 2)
    for (let n = 0; n < count; n++) {
      const near: [far: number, v: number][] = []
      for (let v = 0; v < rest.length / 3; v++) {
        const far = (rest[v * 3]! - places[n * 3]!) ** 2 + (rest[v * 3 + 1]! - places[n * 3 + 1]!) ** 2 + (rest[v * 3 + 2]! - places[n * 3 + 2]!) ** 2
        if (near.length === about && far >= near[about - 1]![0]) continue
        let i = near.length
        while (i > 0 && near[i - 1]![0] > far) i--
        near.splice(i, 0, [far, v])
        near.length = Math.min(near.length, about)
      }
      // The furthest tells nothing any more: so the next place, that has another there, goes as this one does.
      const wide = near.at(-1)![0] * 1.0001 || 1
      const each = near.map(([far]) => (1 - far / wide) ** 2)
      const sum = each.reduce((a, b) => a + b)
      near.forEach(([, v], k) => {
        this.on[n * about + k] = v * 3
        this.share[n * about + k] = each[k]! / sum
      })
      const middle = [0, 1, 2].map(z => near.reduce((all, [, v], k) => all + rest[v * 3 + z]! * each[k]! / sum, 0))
      const off = near.map(([, v]) => [0, 1, 2].map(z => rest[v * 3 + z]! - middle[z]!) as [number, number, number])
      const long = (p: readonly number[]) => Math.sqrt(p[0]! * p[0]! + p[1]! * p[1]! + p[2]! * p[2]!)
      const first = off.reduce((a, b) => long(b) > long(a) ? b : a)
      const [x, y, z] = first.map(v => v / (long(first) || 1)) as [number, number, number]
      const aside = off.map((p) => {
        const by = p[0] * x + p[1] * y + p[2] * z
        return [p[0] - by * x, p[1] - by * y, p[2] - by * z] as [number, number, number]
      })
      // Of what lies to that side, the first that is far enough off the line: which it is does not hang on the last bit.
      const most = Math.max(...aside.map(long))
      const second = aside.find(p => long(p) >= Math.max(BROAD * most, most * 0.999)) ?? aside[0]!
      const [u, v, w] = second.map(s => s / (long(second) || 1)) as [number, number, number]
      off.forEach((p, k) => {
        this.along[(n * about + k) * 2] = p[0] * x + p[1] * y + p[2] * z
        this.along[(n * about + k) * 2 + 1] = p[0] * u + p[1] * v + p[2] * w
      })
    }
    this.drawn = new Float64Array(count * 12)
    this.now = new Float64Array(count * 12)
    this.told(rest, this.drawn)
    this.now.set(this.drawn)
  }

  private told(p: ArrayLike<number>, to: Float64Array): void {
    const { count, about, on, share, along } = this
    for (let n = 0; n < count; n++) {
      let [mx, my, mz, ax, ay, az, bx, by, bz] = [0, 0, 0, 0, 0, 0, 0, 0, 0]
      for (let k = n * about; k < n * about + about; k++) {
        const o = on[k]!
        const s = share[k]!
        const [x, y, z] = [p[o]! * s, p[o + 1]! * s, p[o + 2]! * s]
        const [a, b] = [along[k * 2]!, along[k * 2 + 1]!]
        mx += x
        my += y
        mz += z
        ax += x * a
        ay += y * a
        az += z * a
        bx += x * b
        by += y * b
        bz += z * b
      }
      const l = 1 / Math.sqrt(ax * ax + ay * ay + az * az || 1)
      ax *= l
      ay *= l
      az *= l
      const s = ax * bx + ay * by + az * bz
      bx -= s * ax
      by -= s * ay
      bz -= s * az
      const m = 1 / Math.sqrt(bx * bx + by * by + bz * bz || 1)
      bx *= m
      by *= m
      bz *= m
      to.set([mx, my, mz, ax, ay, az, bx, by, bz, ay * bz - az * by, az * bx - ax * bz, ax * by - ay * bx], n * 12)
    }
  }

  /** The mesh has gone to `points`. */
  gone(points: ArrayLike<number>): void {
    this.told(points, this.now)
  }

  /** Adds to `way` at `o`, by `share`, how far what was drawn at `p` there has gone with the place `n`: nothing at all where that stands as drawn. */
  add(n: number, p: ArrayLike<number>, way: Float32Array | Float64Array, o: number, share: number): void {
    const { drawn: a, now: b } = this
    const i = n * 12
    const [x, y, z] = [p[o]! - a[i]!, p[o + 1]! - a[i + 1]!, p[o + 2]! - a[i + 2]!]
    for (let c = 0; c < 3; c++) {
      let by = b[i + c]! - a[i + c]!
      for (let k = i + 3; k < i + 12; k += 3) by += (b[k + c]! - a[k + c]!) * (x * a[k]! + y * a[k + 1]! + z * a[k + 2]!)
      way[o + c] = way[o + c]! + by * share
    }
  }
}
