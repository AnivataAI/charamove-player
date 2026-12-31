// Where a garment ends one sees how thick it is: what is turned in there, or knitted double. A drawing has that as its
// outline alone, for it was drawn from the front. So a narrow strip goes round behind each edge the package tells: from
// just within the edge over it, as deep as the cloth is thick there, and back in behind.

import type { Bound, GarmentMesh } from './edgepath'
import { edgePath } from './edgepath'
import { smoothstep } from './math'

/** An edge a garment ends at, as the drawing has it. */
export interface DrawnEdge {
  /** Along it, in drawing pixels, where the garment's part is painted from; and whether each place is on its back. */
  line: readonly (readonly [number, number])[]
  far: readonly number[]
  /** Its last place goes on into the first. */
  closed: boolean
  /** On which side of the way along it the cloth is: 1 to the right of it, as a drawing lies, -1 to the left; on its back the other way about, for that is seen from within. */
  inward: 1 | -1
}

/** So far within the edge the strip begins and ends, in drawing pixels: no gap is seen between it and the garment. */
const LAPS = 3
/** So far behind the garment's own face what laps is, of how thick it is. */
export const UNDER = 0.15
/** Where nothing tells how it ends, it thins out over so much of its way, in the figure's units. */
const THINS = 60
/** It shows by how far, in degrees, the garment has turned there from how it was drawn, the viewer's way: not a breath of it does. */
const SHOWS = [3, 9].map(by => Math.cos(by * Math.PI / 180)) as [number, number]
/** Rows of the strip: within, over the edge, behind it, and in again. */
const ROWS = 4

export class EdgeStrip {
  /** Three to a vertex, where its garment is; ROWS vertices to a place along the edge. */
  readonly points: Float32Array
  readonly triangles: Uint32Array
  /** For each vertex of one that is drawn as before, -1 where its depth goes towards the viewer: what lies close within the garment is not to be hidden by it. 1 where it begins under the garment, that may be bent there and must hide it. Of a steady one, how much further from the viewer than it is it is held. */
  readonly comes: Float32Array
  private readonly edge: Bound
  private readonly within: Bound
  private readonly outward: Float64Array
  private readonly smooth: Float64Array
  private readonly count: number
  /** Which place of the line told each is at, or nearest to. */
  readonly of: readonly number[]
  private readonly goesOn: readonly boolean[]
  private readonly side: number
  /** How much of its depth it has at each place. */
  private readonly share: Float64Array
  /** Which way was out of it as drawn. */
  private readonly drawnOut: Float64Array

  /** `mesh` is the garment as drawn; `thick` how thick it is at this edge, in its own units; `alone` whether it ends at no other edge, first and last; `steady` whether what has only begun to go back is held as far behind the garment as all of it will be: else the two are as near as each other, and bits of it come through. */
  constructor({ line, far, closed, inward }: DrawnEdge, mesh: GarmentMesh, readonly thick: number, alone: readonly [boolean, boolean] = [false, false], private readonly steady = false) {
    const places = line.length
    const inwards = (deep: number) => line.map(([x, y], i) => {
      // Not across to the other picture: there the way along it is another.
      const other = (j: number) => {
        const at = closed ? (j + places) % places : Math.min(places - 1, Math.max(0, j))
        return far[at] === far[i] ? line[at]! : line[i]!
      }
      const [a, b] = [other(i - 1), other(i + 1)]
      const [ex, ey] = [b[0] - a[0], b[1] - a[1]]
      const by = deep * inward * (far[i] ? -1 : 1) / (Math.hypot(ex, ey) || 1)
      return [x - ey * by, y + ex * by] as const
    })
    const { edge, within, of, goesOn } = edgePath([line, inwards(LAPS / 3)], inwards(LAPS), far, closed, mesh)
    this.edge = edge
    this.within = within
    this.of = of
    this.goesOn = goesOn
    const n = this.count = of.length
    this.points = new Float32Array(n * ROWS * 3)
    this.comes = Float32Array.from({ length: n * ROWS }, (_, v) => v % ROWS ? 0 : 1)
    this.outward = new Float64Array(n * 3)
    this.smooth = new Float64Array(n * 3)
    this.triangles = Uint32Array.from(goesOn.flatMap((on, i) => !on ? [] : Array.from({ length: ROWS - 1 }, (_, r) => {
      const [a, b] = [i * ROWS + r, (i + 1) % n * ROWS + r]
      return [a, b, a + 1, b, b + 1, a + 1]
    }).flat()))
    const { points } = mesh
    const at = (i: number) => [0, 1, 2].map(c => [0, 1, 2].reduce((sum, k) => sum + points[edge.on[i * 3 + k]! + c]! * edge.shares[i * 3 + k]!, 0))
    const along = new Float64Array(n)
    for (let i = 1; i < n; i++) along[i] = along[i - 1]! + Math.hypot(...at(i).map((v, c) => v - at(i - 1)[c]!))
    this.share = along.map(far => (alone[0] ? smoothstep(0, THINS, far) : 1) * (alone[1] ? smoothstep(0, THINS, along[n - 1]! - far) : 1))
    // Whichever way the garment's triangles are wound, out is to the viewer on its front.
    this.side = 1
    this.facing(mesh.points)
    let sum = 0
    for (let i = 0; i < n; i++) sum += this.outward[i * 3 + 2]! * (far[of[i]!] ? -1 : 1)
    if (sum < 0) this.side = -1
    this.facing(mesh.points)
    this.drawnOut = this.outward.slice()
  }

  /** Which way is out of the garment along the edge: of the triangles it is on, and evenly from one to the next. */
  private facing(points: ArrayLike<number>): void {
    const { count, goesOn, edge: { on }, outward: out, smooth, side } = this
    for (let i = 0; i < count; i++) {
      const [a, b, c] = [on[i * 3]!, on[i * 3 + 1]!, on[i * 3 + 2]!]
      const [x, y, z] = [points[b]! - points[a]!, points[b + 1]! - points[a + 1]!, points[b + 2]! - points[a + 2]!]
      const [u, v, w] = [points[c]! - points[a]!, points[c + 1]! - points[a + 1]!, points[c + 2]! - points[a + 2]!]
      const [p, q, r] = [y * w - z * v, z * u - x * w, x * v - y * u]
      const by = side / (Math.sqrt(p * p + q * q + r * r) || 1)
      out[i * 3] = p * by
      out[i * 3 + 1] = q * by
      out[i * 3 + 2] = r * by
    }
    for (let again = 0; again < 2; again++) {
      smooth.set(out)
      for (let i = 0; i < count; i++) {
        const before = (i + count - 1) % count
        const [a, b] = [goesOn[before] ? before : i, goesOn[i] ? (i + 1) % count : i]
        let [x, y, z] = [0, 0, 0]
        for (const j of [a, i, i, b]) {
          x += smooth[j * 3]!
          y += smooth[j * 3 + 1]!
          z += smooth[j * 3 + 2]!
        }
        const by = 1 / (Math.sqrt(x * x + y * y + z * z) || 1)
        out[i * 3] = x * by
        out[i * 3 + 1] = y * by
        out[i * 3 + 2] = z * by
      }
    }
  }

  /**
   * Lays it behind the edge of the garment as that is at `points`, on a figure that is turned as a whole by `whole`, the
   * cosine and sine of that. Whether any of it is to be seen: none is while it hangs as drawn.
   */
  place(points: ArrayLike<number>, [cos, sin]: readonly [number, number]): boolean {
    const { count, edge, within, outward: n, drawnOut: d, points: out } = this
    this.facing(points)
    let some = false
    for (let i = 0; i < count; i++) {
      const o = i * 3
      const same = d[o]! * (n[o]! * cos + n[o + 2]! * sin) + d[o + 1]! * n[o + 1]! + d[o + 2]! * (n[o + 2]! * cos - n[o]! * sin)
      const deep = this.thick * this.share[i]! * smoothstep(-SHOWS[0], -SHOWS[1], -same)
      some ||= deep > 0
      const away = n[o + 2]! * cos - n[o]! * sin < 0
      if (this.steady) {
        const yet = this.thick - deep
        this.comes[i * ROWS] = this.thick
        this.comes[i * ROWS + 1] = yet * UNDER
        this.comes.fill(away ? this.thick * (1 - UNDER) : yet, i * ROWS + 2, (i + 1) * ROWS)
      }
      else {
        this.comes.fill(away ? -1 : 0, i * ROWS + 2, (i + 1) * ROWS)
      }
      for (let c = 0; c < 3; c++) {
        let [at, inner] = [0, 0]
        for (let k = i * 3; k < i * 3 + 3; k++) {
          at += points[edge.on[k]! + c]! * edge.shares[k]!
          inner += points[within.on[k]! + c]! * within.shares[k]!
        }
        const back = n[o + c]! * deep
        const to = i * ROWS * 3 + c
        out[to] = inner - back * UNDER
        out[to + 3] = at - back * UNDER
        out[to + 6] = at - back
        out[to + 9] = inner - back
      }
    }
    return some
  }
}
