// Where in the drawing garments end that show how thick they are there (edgecard.ts), for the lines to be told.

import type { VnextEdge } from './garment'

/** Two edges end in the same corner if no further apart than this, in drawing pixels. */
export const CORNER = 12
/**
 * How far from an edge that has such a strip a place of the drawing is still at it, in drawing pixels. Behind a front more or
 * less of the cloth's inside is seen past it, that ends a little further on: the line there is the edge's own where that is
 * next to nothing, and turns into the one between the two garments by these steps the more it is.
 */
const AT_EDGE = { front: [8, 11, 14, 18], hem: [4], cuff: [4] } as const
/** How many steps there are. */
export const EDGE_STEPS = AT_EDGE.front.length
/** How many of those go to a texel of the marks, across and down. */
export const EDGE_TEXEL = 2
/** How many of them the marks can tell apart. */
export const MOST_EDGES = 32
/** To the number of an edge so much is added for each of those steps that a place is from it. */
export const EDGE_STEP = 64
/** An edge: the number of the part it is of, what colour its line has, if it has one that can be told from its cloth, and where in the drawing it is, as she hangs and lifted. */
export interface MarkedEdge { part: number, kind: VnextEdge['kind'], ink: readonly [number, number, number] | null, lines: readonly VnextEdge['line'][], closed: boolean }
/** Where in the drawing garments end with such a strip: at each texel the numbers of up to two of those edges, from 1 on, or 0; and by how many steps it is from it. */
export interface EdgeMarks { width: number, height: number, texels: Uint8Array, edges: readonly MarkedEdge[] }

/** Marks them, so that it does not matter whether a strip as thin as this has come out on a sample: also round the corner where two of a part's meet. */
export function markEdges(all: readonly MarkedEdge[]): EdgeMarks {
  const edges = all.slice(0, MOST_EDGES)
  const points = edges.flatMap(({ lines }) => lines.flat())
  // The outermost stay empty, for whatever lies beyond.
  const size = (at: 0 | 1) => Math.ceil((Math.max(0, ...points.map(point => point[at])) + AT_EDGE.front.at(-1)!) / EDGE_TEXEL) + 2
  // Its rows are read four bytes at a time.
  const width = size(0) + size(0) % 2
  const height = size(1)
  const texels = new Uint8Array(width * height * 2)
  const partOf = (told: number) => edges[told % EDGE_STEP - 1]!.part
  const mark = (edge: number, x: number, y: number) => {
    const steps = AT_EDGE[edges[edge - 1]!.kind]
    const reach = steps.at(-1)!
    const [left, top] = [x, y].map(at => Math.max(1, Math.floor((at - reach) / EDGE_TEXEL))) as [number, number]
    for (let row = top; row <= (y + reach) / EDGE_TEXEL; row++) {
      for (let column = left; column <= (x + reach) / EDGE_TEXEL; column++) {
        const far = Math.hypot((column + 0.5) * EDGE_TEXEL - x, (row + 0.5) * EDGE_TEXEL - y)
        const step = steps.findIndex(within => far <= within)
        if (step < 0) continue
        const at = (row * width + column) * 2
        // Of two of one part the nearer tells enough.
        const same = [at, at + 1].find(i => texels[i] === 0 || partOf(texels[i]!) === partOf(edge))
        if (same !== undefined && (texels[same] === 0 || Math.floor(texels[same]! / EDGE_STEP) > step)) texels[same] = edge + step * EDGE_STEP
      }
    }
  }
  const along = (edge: number, [x, y]: readonly [number, number], [p, q]: readonly [number, number]) => {
    const steps = Math.max(1, Math.ceil(Math.hypot(p - x, q - y)))
    for (let i = 0; i <= steps; i++) mark(edge, x + (p - x) * i / steps, y + (q - y) * i / steps)
  }
  edges.forEach(({ lines, closed }, i) => {
    for (const line of lines) line.forEach((point, k) => along(i + 1, point, line[k + 1] ?? (closed ? line[0]! : point)))
  })
  const ends = edges.flatMap(({ part, lines, closed }, i) => closed ? [] : lines.flatMap(line => line.length > 0 ? [line[0]!, line.at(-1)!] : []).map(at => ({ part, edge: i + 1, at })))
  ends.forEach(({ part, edge, at }, i) => {
    for (const other of ends.slice(i + 1)) {
      if (other.edge !== edge && other.part === part && Math.hypot(other.at[0] - at[0], other.at[1] - at[1]) <= CORNER) along(edge, at, other.at)
    }
  })
  return { width, height, texels, edges }
}
