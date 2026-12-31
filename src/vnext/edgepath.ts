// Where on a garment's mesh the edge lies that the package tells in the drawing. At her sides a drawing says little: a
// surface that goes off to the back has a finger's breadth of it in a pixel or two, and two places of the mesh may be
// painted from one. So of what a place may be, that is taken which goes on best from the ones beside it; and where two
// that follow are far apart, the way from one to the other is walked on the mesh.

/** Corners of a triangle a place is between, each as where its first number is, and the share it has of each. */
export interface Bound { on: Uint32Array, shares: Float64Array }

type Vec = readonly [number, number, number]
interface Way { places: Place[], long: number }
interface Place { on: Vec, shares: Vec, at: Vec, triangle: number }

/** Two places are the same if no further apart than this in the drawing, and painted from the same if the mesh is no further off. */
const SAME = 0.5
/** What of the mesh is further off than this from all of an edge is not looked at. */
const NEAR = 40
/** Places further apart than this, in the figure's units, are walked between, and so far apart are those put there. */
const APART = 14
const STEP = 8
/** The way round may be so much longer than straight across, and no more: then it is no way along the edge. */
const DETOUR = 4

const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
const far = (a: Vec, b: Vec) => Math.sqrt(dot(minus(a, b), minus(a, b)))

export class GarmentMesh {
  /** Triangles by their sides: the two places that ends of each are at. */
  private readonly beside = new Map<number, number[]>()
  private readonly spot: Uint32Array

  /** The garment as it is at `points` when it hangs as drawn. */
  constructor(private readonly drawn: ArrayLike<number>, private readonly triangles: ArrayLike<number>, readonly points: ArrayLike<number>) {
    const spots = new Map<string, number>()
    this.spot = Uint32Array.from({ length: points.length / 3 }, (_, v) => {
      const key = this.corner(v * 3).join()
      if (!spots.has(key)) spots.set(key, spots.size)
      return spots.get(key)!
    })
    for (let t = 0; t < triangles.length; t += 3) {
      for (let k = 0; k < 3; k++) {
        const key = this.side(triangles[t + k]! * 3, triangles[t + (k + 1) % 3]! * 3)
        const has = this.beside.get(key)
        if (has) has.push(t)
        else this.beside.set(key, [t])
      }
    }
  }

  private corner(o: number): Vec {
    return [this.points[o]!, this.points[o + 1]!, this.points[o + 2]!]
  }

  private side(a: number, b: number): number {
    const [p, q] = [this.spot[a / 3]!, this.spot[b / 3]!]
    return Math.min(p, q) * this.spot.length + Math.max(p, q)
  }

  private place(triangle: number, on: Vec, shares: Vec): Place {
    const corners = on.map(o => this.corner(o))
    const at = [0, 1, 2].map(c => corners[0]![c]! * shares[0] + corners[1]![c]! * shares[1] + corners[2]![c]! * shares[2]) as [number, number, number]
    return { triangle, on, shares, at }
  }

  /** What each of `places` of the drawing may be, on the front of the mesh or on its back: at least the nearest there is. */
  find(places: readonly (readonly [number, number])[], back: readonly number[]): Place[][] {
    const { drawn, triangles } = this
    const reach = [0, 1].flatMap(c => [Math.min(...places.map(p => p[c]!)) - NEAR, Math.max(...places.map(p => p[c]!)) + NEAR]) as [number, number, number, number]
    const found = places.map(() => [] as { off: number, place: Place }[])
    const least = new Float64Array(places.length).fill(Infinity)
    for (let t = 0; t < triangles.length; t += 3) {
      const on = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3] as const
      const [i, j, k] = on
      const behind = drawn[i + 2]! + drawn[j + 2]! + drawn[k + 2]! > 1.5 ? 1 : 0
      const [ax, ay, bx, by, cx, cy] = [drawn[i]!, drawn[i + 1]!, drawn[j]!, drawn[j + 1]!, drawn[k]!, drawn[k + 1]!]
      if (Math.max(ax, bx, cx) < reach[0] || Math.min(ax, bx, cx) > reach[1] || Math.max(ay, by, cy) < reach[2] || Math.min(ay, by, cy) > reach[3]) continue
      const area = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
      if (Math.abs(area) < 1e-6) continue
      places.forEach(([x, y], n) => {
        if (back[n] !== behind) return
        const near = least[n]! + SAME
        if (Math.min(ax, bx, cx) - x > near || x - Math.max(ax, bx, cx) > near || Math.min(ay, by, cy) - y > near || y - Math.max(ay, by, cy) > near) return
        let v = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / area
        let w = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / area
        let off = 0
        if (v < 0 || w < 0 || v + w > 1) {
          off = Infinity
          // Out of it: the nearest place on one of its sides.
          for (const [px, py, qx, qy, at] of [[ax, ay, bx, by, 0], [bx, by, cx, cy, 1], [cx, cy, ax, ay, 2]] as const) {
            const [ex, ey] = [qx - px, qy - py]
            const s = Math.min(1, Math.max(0, ((x - px) * ex + (y - py) * ey) / (ex * ex + ey * ey || 1)))
            const d = Math.sqrt((px + ex * s - x) ** 2 + (py + ey * s - y) ** 2)
            if (d >= off) continue
            off = d
            ;[v, w] = at === 0 ? [s, 0] : at === 1 ? [1 - s, s] : [0, 1 - s]
          }
        }
        if (off > least[n]! + SAME) return
        least[n] = Math.min(least[n]!, off)
        found[n]!.push({ off, place: this.place(t, on, [1 - v - w, v, w]) })
      })
    }
    return found.map((all, n) => {
      const kept: Place[] = []
      for (const { off, place } of all.sort((a, b) => a.off - b.off)) {
        if (off <= least[n]! + SAME && kept.every(({ at }) => far(at, place.at) > 2 * SAME)) kept.push(place)
      }
      return kept
    })
  }

  /** The way on the mesh from one place to another: what sides of triangles it crosses, and its length; none if there is none, or only a long one. `inwards` is the way into the cloth from its edge there. */
  walk(from: Place, to: Place, inwards: Vec): Way | null {
    // Along the plane through both that is as square as can be to the way into the cloth.
    const across = minus(to.at, from.at)
    const by = dot(inwards, across) / (dot(across, across) || 1)
    const plane = [0, 1, 2].map(c => inwards[c]! - across[c]! * by) as [number, number, number]
    if (dot(plane, plane) < 1e-6) return null
    const most = DETOUR * far(from.at, to.at)
    let best: Way | null = null
    for (const first of this.crossings(from.triangle, from.at, plane)) {
      const places: Place[] = []
      let [here, long, triangle] = [from.at, 0, from.triangle]
      let next: { place: Place, side: number } | undefined = first
      while (next && long < most) {
        places.push(next.place)
        long += far(here, next.place.at)
        here = next.place.at
        const side: number = next.side
        const over: number | undefined = this.beside.get(side)!.find(t => t !== triangle)
        if (over === undefined) break
        triangle = over
        if (triangle === to.triangle) {
          long += far(here, to.at)
          if (long < (best?.long ?? most)) best = { places, long }
          break
        }
        next = this.crossings(triangle, from.at, plane).find(c => c.side !== side && far(c.place.at, here) > 1e-6)
      }
    }
    return best
  }

  /** Where a plane goes over the sides of a triangle. */
  private crossings(triangle: number, through: Vec, plane: Vec): { place: Place, side: number }[] {
    const on = [0, 1, 2].map(k => this.triangles[triangle + k]! * 3) as [number, number, number]
    const over = on.map(o => dot(minus(this.corner(o), through), plane))
    return [0, 1, 2].flatMap((k) => {
      const l = (k + 1) % 3
      const [p, q] = [over[k]!, over[l]!]
      if ((p >= 0) === (q >= 0)) return []
      const shares: [number, number, number] = [0, 0, 0]
      shares[l] = p / (p - q)
      shares[k] = 1 - shares[l]
      return [{ place: this.place(triangle, on, shares), side: this.side(on[k]!, on[l]!) }]
    })
  }
}

/** One for each place, so that all the way along is as short as can be. */
function smoothest(choices: readonly Place[][]): Place[] {
  let ways = choices[0]!.map(place => ({ long: 0, way: [place] }))
  for (const next of choices.slice(1)) {
    ways = next.map((place) => {
      const [first, ...others] = ways.map(({ long, way }) => ({ long: long + far(way.at(-1)!.at, place.at), way }))
      const { long, way } = others.reduce((a, b) => b.long < a.long ? b : a, first!)
      return { long, way: [...way, place] }
    })
  }
  return ways.reduce((a, b) => b.long < a.long ? b : a).way
}

const bound = (places: readonly Place[]): Bound => ({ on: Uint32Array.from(places.flatMap(p => p.on)), shares: Float64Array.from(places.flatMap(p => p.shares)) })

export interface EdgePath {
  /** Along the edge, and as far within it as asked. */
  edge: Bound
  within: Bound
  /** Which place of the line each is, or is nearest to. */
  of: number[]
  /** Whether each goes on into the next, the last into the first. */
  goesOn: boolean[]
}

type Line = readonly (readonly [number, number])[]

/**
 * The edge that is at the first of `lines` in the drawing, and what is at `inner`, on a garment's mesh. Where a mesh ends
 * right at its edge the way may leave it: then it is that of the next of the lines, just within.
 */
export function edgePath(lines: readonly Line[], inner: Line, back: readonly number[], closed: boolean, mesh: GarmentMesh): EdgePath {
  const edge = smoothest(mesh.find(lines[0]!, back))
  const beside = (line: Line) => mesh.find(line, back).map((choices, i) => choices.reduce((a, b) => far(b.at, edge[i]!.at) < far(a.at, edge[i]!.at) ? b : a))
  const within = beside(inner)
  const ways = [edge, ...lines.slice(1).map(beside), within]
  const path: { edge: Place, within: Place, of: number, goesOn: boolean }[] = []
  edge.forEach((here, i) => {
    const n = (i + 1) % edge.length
    const last = i === edge.length - 1
    const at = { edge: here, within: within[i]!, of: i, goesOn: !last || closed }
    path.push(at)
    if (!at.goesOn || far(here.at, edge[n]!.at) <= APART) return
    const inwards = [i, n].map(k => minus(within[k]!.at, edge[k]!.at)).map(v => [v, 1 / (Math.sqrt(dot(v, v)) || 1)] as const).reduce<[number, number, number]>((sum, [v, by]) => [sum[0] + v[0] * by, sum[1] + v[1] * by, sum[2] + v[2] * by], [0, 0, 0])
    const outer = ways.reduce<Way | null>((found, way) => found ?? mesh.walk(way[i]!, way[n]!, inwards), null)
    const inmost = mesh.walk(within[i]!, within[n]!, inwards)
    if (!outer || !inmost) {
      at.goesOn = false
      return
    }
    const pieces = Math.min(Math.ceil(outer.long / STEP), outer.places.length + 1)
    for (let p = 1; p < pieces; p++) {
      const share = p / pieces
      const of = ({ places }: Way) => places[Math.min(places.length - 1, Math.floor(share * places.length))]!
      if (inmost.places.length) path.push({ edge: of(outer), within: of(inmost), of: share < 0.5 ? i : n, goesOn: true })
    }
  })
  return { edge: bound(path.map(p => p.edge)), within: bound(path.map(p => p.within)), of: path.map(p => p.of), goesOn: path.map(p => p.goesOn) }
}
