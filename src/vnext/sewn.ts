// A bow or a tassel on a sleeve is sewn to its cloth, not to the arm in it: it goes where that place of the sleeve goes,
// and lies on it however far that puffs out.

import type { VnextPart } from './format'

interface Worn { part: VnextPart, points: Float32Array }
/** The place of a sleeve or a cape a strand's top is sewn to: a vertex, and where that was drawn. */
export interface Sewn { on: Worn, vertex: number, drawn: [number, number, number] }

/** What is worn is told in squares of so many pixels, and a strand lies so many before it. */
const CELL = 12
const BEFORE = 5

/**
 * Where a strand from an arm is sewn on, and its line brought before what it was drawn over. `worn` is what is on that arm,
 * as drawn. Null where nothing is. One drawn behind the sleeve stays there.
 */
export function sewOn(part: VnextPart, across: Float32Array, worn: readonly Worn[], offsetX: number): { sewn: Sewn, part: VnextPart } | null {
  const strand = part.strand!
  const { line, rows, columns } = strand
  const front = new Map<string, number>()
  const cell = (x: number, y: number) => `${Math.floor(x / CELL)},${Math.floor(y / CELL)}`
  for (const { points } of worn) {
    for (let o = 0; o < points.length; o += 3) {
      const at = cell(points[o]!, -points[o + 1]!)
      front.set(at, Math.max(front.get(at) ?? -Infinity, points[o + 2]!))
    }
  }
  const [x0, y0, z0] = [line[0]![0] + offsetX, line[0]![1], line[0]![2]]
  const lifted = line.map(([x, y, z]) => [x, y, z] as [number, number, number])
  for (let i = 0; i < (z0 < 0 ? 0 : rows); i++) {
    const [x, y, z] = line[i]!
    let least = i > 0 ? lifted[i - 1]![2] + Math.min(0, z - line[i - 1]![2]) : z
    for (let c = 0; c < columns; c++) {
      const near = front.get(cell(x + offsetX + across[(i * columns + c) * 3]!, y))
      if (near !== undefined) least = Math.max(least, near + BEFORE)
    }
    lifted[i]![2] = Math.max(z, least)
  }
  let best = Infinity
  let sewn: Sewn | null = null
  for (const on of worn) {
    for (let v = 0; v < on.points.length / 3; v++) {
      const [x, y, z] = [on.points[v * 3]!, on.points[v * 3 + 1]!, on.points[v * 3 + 2]!]
      const far = (x - x0) ** 2 + (y + y0) ** 2 + (z - lifted[0]![2]) ** 2
      if (far >= best) continue
      best = far
      sewn = { on, vertex: v, drawn: [x, y, z] }
    }
  }
  return sewn && { sewn, part: { ...part, strand: { ...strand, line: lifted } } }
}
