// coatinside.ts: what of a coat of cloth is seen from within, past the edge of its front.
import { clamp } from './math'

/** So far within the outer edge of a front, in drawing pixels, what is behind it is not seen beside it. */
const WITHIN = 2
/** An arm goes behind so far past that edge too: over more than one of its sleeve's triangles, or it would come through that where it is on its way back. */
const PAST = 20
/** And so far above its hem. */
const ABOVE_HEM = 2

/**
 * A coat hangs a little wider behind than in front, so that a sliver of its back is seen beside its front from outside,
 * and that is no inside. The inside is what is seen between the outer edges of its two fronts.
 */
export class CoatInside {
  /** Two numbers to a vertex: how far behind her side it is, 0 to 1 right behind her; and how far between the outer edges of the fronts it is seen, in drawing pixels. */
  readonly told: Float32Array
  /** Of each ring below the armpit, as last looked at, the outer edges of its fronts, left and right: their height, how far across they are seen, and how near. */
  private readonly edges: Float64Array
  private readonly first: number
  /** Which vertices are where there is none of it. */
  private readonly none: Uint8Array
  /** The height of each ring as drawn. */
  private readonly heights: Float64Array

  /**
   * `points` is the coat as drawn, built of rings of `ring` from the top down, `drawn` its places in the drawing, their
   * third above a half behind her, `hem` how far down each of its columns goes, and `open` where in one there is none of it.
   */
  constructor(points: Float32Array, private readonly drawn: Float32Array, private readonly ring: number, armpit: number, private readonly hem: readonly number[], open: readonly (readonly [number, number, number])[] = []) {
    let far = 0
    for (let o = 0; o < points.length; o += 3) {
      if (points[o + 1]! < -armpit) far = Math.max(far, -points[o + 2]!)
    }
    this.told = new Float32Array(points.length / 3 * 2)
    for (let v = 0; v < points.length / 3; v++) this.told[v * 2] = clamp(-points[v * 3 + 2]! / (far || 1), 0, 1)
    this.heights = Float64Array.from({ length: points.length / 3 / ring }, (_, r) => points[r * ring * 3 + 1]!)
    this.none = new Uint8Array(points.length / 3)
    for (const [c, from, to] of open) {
      for (let v = c; v < this.none.length; v += ring) {
        const y = points[v * 3 + 1]!
        if (y < from && y > to) this.none[v] = 1
      }
    }
    let first = 0
    while (first < points.length / 3 - ring && points[first * 3 + 1]! > -armpit) first += ring
    this.first = first / ring
    this.edges = new Float64Array((points.length / 3 / ring - this.first) * 6)
  }

  /** `cos` and `sin` are of the whole figure's turn. */
  look(points: Float32Array, [cos, sin]: readonly [number, number]): void {
    const { drawn, ring, told, edges, first, hem, heights, none } = this
    for (let row = 0; row < told.length / 2; row += ring) {
      let left = Infinity
      let right = -Infinity
      // Its columns end at heights of their own: the edges are of those there still are.
      const down = heights[row / ring]! - ABOVE_HEM
      let a = -1
      let b = -1
      for (let v = row; v < row + ring; v++) {
        const x = points[v * 3]! * cos + points[v * 3 + 2]! * sin
        told[v * 2 + 1] = x
        if (drawn[v * 3 + 2]! > 0.5) continue
        left = Math.min(left, x)
        right = Math.max(right, x)
        if (down < hem[v - row]! || none[v]) continue
        if (a < 0 || x < told[a * 2 + 1]!) a = v
        if (b < 0 || x > told[b * 2 + 1]!) b = v
      }
      const at = (row / ring - first) * 6
      if (at >= 0) {
        ;[a, b].forEach((v, side) => {
          const o = Math.max(v, row) * 3
          // From its hem down there is none of it for anything to be behind.
          edges.set([points[o + 1]!, v < 0 ? NaN : told[v * 2 + 1]!, v < 0 ? NaN : points[o + 2]! * cos - points[o]! * sin], at + side * 3)
        })
      }
      for (let v = row; v < row + ring; v++) told[v * 2 + 1] = Math.min(told[v * 2 + 1]! - left, right - told[v * 2 + 1]!)
    }
  }

  /**
   * Which of `points`, those of the sleeve at `side`, are behind the front of the coat and within its outer edge, as 1 in
   * `out`, the others 0: wherever the sleeve swings, from before her one sees the inside of the coat there, never the sleeve.
   * Of the arm in it, whose points are at `heights` along it, all goes back that may be in what does of the sleeve, down to its wrist.
   * With `all` it is known to be behind, and only looked at where it is seen.
   */
  hide(points: Float32Array, [cos, sin]: readonly [number, number], side: 0 | 1, out: Float32Array, heights?: Float32Array, all = false): void {
    const { edges } = this
    const rows = edges.length / 6
    const within = heights ? WITHIN - PAST : WITHIN
    let row = 0
    for (let v = 0; v < out.length; v++) {
      const px = points[v * 3]!
      const y = points[v * 3 + 1]!
      const pz = points[v * 3 + 2]!
      out[v] = 0
      if (heights && heights[v]! > 0) continue
      // From one point of a sleeve to the next it is seldom more than a ring or two.
      while (row > 0 && edges[row * 6 + side * 3]! < y) row--
      while (row < rows - 2 && edges[(row + 1) * 6 + side * 3]! > y) row++
      const a = row * 6 + side * 3
      const b = (row + 1) * 6 + side * 3
      if (y > edges[a]! || y < edges[b]!) continue
      const t = (edges[a]! - y) / (edges[a]! - edges[b]! || 1)
      const x = px * cos + pz * sin
      const edge = edges[a + 1]! + (edges[b + 1]! - edges[a + 1]!) * t
      const near = edges[a + 2]! + (edges[b + 2]! - edges[a + 2]!) * t
      if ((side === 0 ? x - edge : edge - x) > within && (all || pz * cos - px * sin < near)) out[v] = 1
    }
  }
}
