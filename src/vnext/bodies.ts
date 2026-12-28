// The bodies that what hangs on the head stays out of: the head as a rounded one, and the neck, shoulders and chest by
// their own outline, along which it slides off.

import type { VnextOutline, VnextSolid } from './format'
import type { Vec3 } from './math'
import { dot, minus, plus, unit } from './math'

/** A body as it is in a frame: its middle and its three axes. */
export interface Body { at: Vec3, axes: [Vec3, Vec3, Vec3], solid: VnextSolid | VnextOutline }

/** A piece of what hangs: which it is, how thick, its two ends, and where on it is asked for: 1 its lower end, 0.5 its middle. */
export interface Piece { index: number, radius: number, from: Vec3, to: Vec3, along: 1 | 0.5 }

/** How square a row of an outline is: 2 would be round. */
const SQUARE = 2.3
/** Against an outline a piece keeps this much more off than its own thickness. */
const OFF = 1
/** One that lies nearly square on a surface is not flung off along it: it counts as leaning off by this share at least. */
const LEAST_SLANT = 0.2

/** As far as something is brought out at once. */
const most = (radius: number) => 3 * radius + 6

/** The way a piece is to go to come out of a body whose middle is at `middle`; null if it is not in it. */
export function outOf({ axes, solid }: Body, middle: Vec3, piece: Piece): Vec3 | null {
  const p = plus(piece.from, minus(piece.to, piece.from), piece.along)
  const from = minus(p, middle)
  const q = axes.map(axis => dot(axis, from)) as Vec3
  const inFigure = (v: Vec3): Vec3 => [0, 1, 2].map(z => axes[0][z]! * v[0] + axes[1][z]! * v[1] + axes[2][z]! * v[2]) as Vec3
  if ('rows' in solid) {
    const near = offOutline(solid, q)
    const gap = solid.gaps[piece.index]![piece.along === 1 ? 1 : 0]
    if (!near || near.by >= gap) return null
    // It is broad across but ends flat, and so needs its breadth beside it and not below; it gets no shorter where it
    // touches, and slides off square to itself.
    const out = inFigure(near.out)
    const way = unit(minus(piece.to, piece.from))
    const lean = dot(out, way)
    const slant = 1 - lean * lean
    const by = Math.min(Math.min(gap, piece.radius * Math.sqrt(Math.max(0, slant)) + OFF) - near.by, most(piece.radius))
    if (by <= 1e-9) return null
    return plus(out, way, -lean).map(v => v * by / Math.max(slant, LEAST_SLANT)) as Vec3
  }
  const wide = solid.radii.map(v => v + piece.radius)
  const far = Math.hypot(...q.map((v, z) => v / wide[z]!))
  if (far >= 1 - 1e-9) return null
  const steep = q.map((v, z) => v / wide[z]! ** 2) as Vec3
  const size = Math.hypot(...steep) || 1
  const by = Math.min((1 - far) * far / size || 0, most(piece.radius)) / size
  return inFigure(steep).map(v => v * by) as Vec3
}

/** How far a point, told along the body's own axes, is out of an outline, below 0 in it, and which way out is; null above and below it. */
export function offOutline({ rows, top, step }: VnextOutline, [x, y, z]: Vec3): { by: number, out: Vec3 } | null {
  const row = (top - y) / step
  if (!(row >= 0 && row < rows.length - 1)) return null
  const i = Math.floor(row)
  const [above, below] = [rows[i]!, rows[i + 1]!]
  const side = z >= 0 ? 2 : 3
  const at = (c: number) => above[c]! + (below[c]! - above[c]!) * (row - i)
  /** How much it gains with every unit up. */
  const slope = (c: number) => (above[c]! - below[c]!) / step
  const [half, deep] = [at(1), at(side)]
  const across = (x - at(0)) / half
  const front = z / deep
  const far = Math.sqrt(Math.max(Math.abs(across) ** SQUARE + front * front, 1e-12))
  const alongX = SQUARE * Math.abs(across) ** (SQUARE - 1) * (across > 0 ? 1 : -1) / half
  const alongZ = 2 * front / deep
  const alongY = -alongX * (slope(0) + across * slope(1)) - alongZ * front * slope(side)
  const size = Math.max(Math.hypot(alongX, alongY, alongZ), 1e-9)
  return { by: 2 * far * (far - 1) / size, out: [alongX / size, alongY / size, alongZ / size] }
}
