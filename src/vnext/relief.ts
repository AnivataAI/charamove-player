// How deep a painted head lies, place by place, so that a hand goes before the face or behind the head, and hair that
// falls on the chest lies over the clothes: read from the figure's own head, and held clear of what the neck and the
// clothes do in each pose.

import type { Region } from './face'
import type { VnextManifest } from './format'
import type { VnextSurface } from './load'
import type { Rows, TrunkMotion } from './trunk'
import { clamp, mix } from './math'

export const RELIEF_COLUMNS = 40
export const RELIEF_ROWS = 48
const RIMMED = RELIEF_COLUMNS + 2
/** How far below the head's pictures a point may lie as drawn, of their height, and still be before or behind them in some pose. */
const REACH = 0.25
/** How far the head stands off what it lies on. */
const CLEAR = 5
/** How far what hangs behind the figure stands off its back. */
const BACK_CLEAR = 30
/** How far what is worn on the head stands before it at least. */
const BEFORE = 1.5
/** How thick what hangs behind the figure is left, and how far before the hair there its middle lies. */
const FLAT = { share: 0.05, off: 2.5 }
/** How deep a head without any surface of its own is taken to be. */
const UNKNOWN = 40

/** A surface as it stands in the pose. */
export interface Standing {
  surface: VnextSurface
  points: Float32Array
}

/** Vertices that can come near the head. */
interface Near {
  /** Where they are in the surface, and whether each may bring the front nearer. */
  about: Uint32Array
  before: Uint8Array
  /** Of what is worn on the trunk, which may be left to the card (motion.ts): where they lie, and where the trunk last had them. */
  worn?: { rows: Rows, from: Float32Array, carried: Float32Array }
}

export class HeadRelief {
  /** The front's and the back's depth now, two to a cell, rows from the top. */
  readonly depths = new Float32Array(RELIEF_COLUMNS * RELIEF_ROWS * 2)
  private readonly rest = new Float32Array(this.depths.length)
  /** The nearest and the deepest there is in each cell, and in a rim of cells round them. */
  private readonly nearest = new Float32Array(RIMMED * (RELIEF_ROWS + 2))
  private readonly deepest = new Float32Array(RIMMED * (RELIEF_ROWS + 2))
  private laid = new Float32Array(0)
  private readonly corners = new Float32Array((RELIEF_COLUMNS + 1) * (RELIEF_ROWS + 1))
  private readonly point = new Float64Array(3)
  /** Those of each surface's vertices that can come near the head. */
  private readonly near = new Map<VnextSurface, Near>()

  constructor(private readonly manifest: VnextManifest, surfaces: readonly VnextSurface[], readonly region: Readonly<Region>) {
    const { offsetX } = manifest.drawing
    const front = new Float64Array(RELIEF_COLUMNS * RELIEF_ROWS).fill(Number.NaN)
    // In each column the lowest row the head is in.
    const lowest = new Int32Array(RELIEF_COLUMNS).fill(-1)
    const back = new Float64Array(RELIEF_ROWS).fill(Number.NaN)
    for (const { part, positions } of surfaces) {
      const ofHead = part.role === 'head' || part.role === 'backHair'
      if (!ofHead && part.role !== 'body' && part.role !== 'trunk') continue
      for (let o = 0; o < positions.length; o += 3) {
        const y = -positions[o + 1]!
        const z = positions[o + 2]!
        const column = Math.floor((positions[o]! - offsetX - region.x) / region.w * RELIEF_COLUMNS)
        const row = Math.floor((y - region.y) / region.h * RELIEF_ROWS)
        if (row < 0 || row >= RELIEF_ROWS) continue
        if (!(back[row]! < z)) back[row] = z
        if (part.role !== 'head' || column < 0 || column >= RELIEF_COLUMNS) continue
        const cell = row * RELIEF_COLUMNS + column
        if (!(front[cell]! > z + part.bias)) front[cell] = z + part.bias
        lowest[column] = Math.max(lowest[column]!, row)
      }
    }
    // Hair that falls below the head is as near as the edge it falls from.
    for (let cell = RELIEF_COLUMNS; cell < front.length; cell++) {
      const column = cell % RELIEF_COLUMNS
      if (lowest[column]! >= 0 && Math.floor(cell / RELIEF_COLUMNS) > lowest[column]!) front[cell] = front[lowest[column]! * RELIEF_COLUMNS + column]!
    }
    filled(front, RELIEF_COLUMNS)
    filled(back, 1)
    for (let cell = 0; cell < front.length; cell++) {
      this.rest[cell * 2] = front[cell]! + CLEAR
      this.rest[cell * 2 + 1] = back[Math.floor(cell / RELIEF_COLUMNS)]! - BACK_CLEAR
    }
  }

  /**
   * Takes the depths to where the trunk carries the head in the pose it is set to: a hand beside the face is carried so
   * too. The head's own turn does not count: a head is round, and turned on the neck as deep where it is seen as before.
   *
   * `place` is where its pictures lie as the viewer sees them. Whatever the pose, the front lies before the skin, and
   * before what is worn below the chin; and the back behind all of it.
   */
  carry(trunk: TrunkMotion, place: Readonly<Region>, standing: readonly Standing[]): void {
    const { rest, depths, region, point, manifest: { drawing: { center: [cx, cy], distance, offsetX } } } = this
    const { nearest, deepest } = this
    const { middle, whole: [cos, sin] } = trunk
    const [left, top, columns, rows] = [place.x, place.y, RELIEF_COLUMNS / place.w, RELIEF_ROWS / place.h]
    nearest.fill(-Infinity)
    deepest.fill(Infinity)
    for (const { surface, points } of standing) {
      const { role, bias } = surface.part
      if (role !== 'body' && role !== 'trunk' && role !== 'charm') continue
      const { about, before, worn } = this.about(trunk, surface)
      if (worn) trunk.carryRows(worn.rows, worn.from, worn.carried)
      const from = worn ? worn.carried : points
      const back = role !== 'charm'
      for (let i = 0; i < about.length; i++) {
        const p = worn ? i * 3 : about[i]!
        const x = from[p]! - middle
        const far = from[p + 2]!
        const z = far * cos - x * sin
        const near = distance / (distance - z)
        const column = Math.floor(((middle + x * cos + far * sin - cx) * near + cx - left) * columns)
        const row = Math.floor(((-from[p + 1]! - cy) * near + cy - top) * rows)
        if (!(column >= -1 && column <= RELIEF_COLUMNS && row >= -1 && row <= RELIEF_ROWS)) continue
        const cell = (row + 1) * RIMMED + column + 1
        const depth = z + bias
        if (before[i] === 1 && depth > nearest[cell]!) nearest[cell] = depth
        if (back && depth < deepest[cell]!) deepest[cell] = depth
      }
    }

    // The cells about it too: between two of them the depth is read on the line.
    for (let row = 0, i = 0; row < RELIEF_ROWS; row++) {
      for (let column = 0; column < RELIEF_COLUMNS; column++, i += 2) {
        for (const side of [0, 1]) {
          point[0] = region.x + (column + 0.5) / RELIEF_COLUMNS * region.w + offsetX
          point[1] = -(region.y + (row + 0.5) / RELIEF_ROWS * region.h)
          point[2] = rest[i + side]!
          trunk.carry(point, 0)
          trunk.turnWhole(point, 0)
          depths[i + side] = point[2]!
        }
        let front = depths[i]!
        let back = depths[i + 1]!
        for (let r = row; r <= row + 2; r++) {
          for (let at = r * RIMMED + column; at <= r * RIMMED + column + 2; at++) {
            if (nearest[at]! + CLEAR > front) front = nearest[at]! + CLEAR
            if (deepest[at]! - CLEAR < back) back = deepest[at]! - CLEAR
          }
        }
        depths[i] = front
        depths[i + 1] = back
      }
    }
  }

  /**
   * How much nearer than it lies something on the head is to be taken to be, so that it stands before the front where it
   * is seen: `points` are as the viewer sees them, of which the vertices at `of` count. None where it does already.
   */
  lift(place: Readonly<Region>, points: Float32Array, of: Uint32Array): number {
    const { depths } = this
    let most = 0
    for (const o of of) {
      const { x, y } = this.seen(points, o)
      const front = between((x - place.x) / place.w * RELIEF_COLUMNS - 0.5, (y - place.y) / place.h * RELIEF_ROWS - 0.5, RELIEF_COLUMNS, RELIEF_ROWS, i => depths[i * 2]!)
      most = Math.max(most, front + BEFORE - points[o + 2]!)
    }
    return most
  }

  /**
   * Points as the viewer sees them, brought along the line of sight to right before the back, all but flat: what hangs
   * behind the figure lies on the hair there wherever that is. Good until the next call.
   */
  flat(place: Readonly<Region>, points: Float32Array): Float32Array {
    const { depths, corners } = this
    const { center: [cx, cy], distance } = this.manifest.drawing
    // Where four cells meet the back is taken to be as near as the nearest of them: read between such corners it is never
    // deeper than it is drawn, and still behind the figure.
    corners.forEach((_, i) => {
      const [column, row] = [i % (RELIEF_COLUMNS + 1), Math.floor(i / (RELIEF_COLUMNS + 1))]
      const [left, right] = [Math.max(0, column - 1), Math.min(RELIEF_COLUMNS - 1, column)]
      const [upper, lower] = [Math.max(0, row - 1) * RELIEF_COLUMNS, Math.min(RELIEF_ROWS - 1, row) * RELIEF_COLUMNS]
      corners[i] = Math.max(depths[(upper + left) * 2 + 1]!, depths[(upper + right) * 2 + 1]!, depths[(lower + left) * 2 + 1]!, depths[(lower + right) * 2 + 1]!)
    })
    if (this.laid.length < points.length) this.laid = new Float32Array(points.length)
    const laid = this.laid.subarray(0, points.length)
    let middle = 0
    for (let o = 2; o < points.length; o += 3) middle += points[o]! / (points.length / 3)
    for (let o = 0; o < points.length; o += 3) {
      const { x, y } = this.seen(points, o)
      const back = between((x - place.x) / place.w * RELIEF_COLUMNS, (y - place.y) / place.h * RELIEF_ROWS, RELIEF_COLUMNS + 1, RELIEF_ROWS + 1, i => corners[i]!)
      const z = back + FLAT.off + FLAT.share * (points[o + 2]! - middle)
      const near = distance / (distance - z)
      laid[o] = (x - cx) / near + cx
      laid[o + 1] = -((y - cy) / near + cy)
      laid[o + 2] = z
    }
    return laid
  }

  /** Where the viewer sees a point. */
  private seen(points: Float32Array, o: number): { x: number, y: number } {
    const { center: [cx, cy], distance } = this.manifest.drawing
    const near = distance / (distance - points[o + 2]!)
    return { x: (points[o]! - cx) * near + cx, y: (-points[o + 1]! - cy) * near + cy }
  }

  private about(trunk: TrunkMotion, surface: VnextSurface): Near {
    let near = this.near.get(surface)
    if (!near) {
      const { part: { role }, positions } = surface
      const lowest = this.region.y + this.region.h * (1 + REACH)
      const about = Uint32Array.from({ length: positions.length / 3 }, (_, v) => v * 3).filter(o => -positions[o + 1]! < lowest)
      near = {
        about,
        // A collar that stands up before the chin stays before it.
        before: Uint8Array.from(about, o => Number(role === 'body' || -positions[o + 1]! >= this.manifest.landmarks.chin)),
      }
      if (role === 'trunk') {
        const from = Float32Array.from({ length: about.length * 3 }, (_, i) => positions[about[Math.floor(i / 3)]! + i % 3]!)
        near.worn = { rows: trunk.rowsOf(from), from, carried: from.slice() }
      }
      this.near.set(surface, near)
    }
    return near
  }
}

/** A value of a grid between the four about a place in it, held to its edge. */
function between(x: number, y: number, columns: number, rows: number, value: (i: number) => number): number {
  const [column, row] = [clamp(x, 0, columns - 1.001), clamp(y, 0, rows - 1.001)]
  const [c, r] = [Math.floor(column), Math.floor(row)]
  const at = r * columns + c
  return mix(mix(value(at), value(at + 1), column - c), mix(value(at + columns), value(at + columns + 1), column - c), row - r)
}

/** Gives every cell without a depth its neighbours' mean, going outward from those that have one. */
function filled(cells: Float64Array, columns: number): void {
  if (cells.every(Number.isNaN)) cells.fill(UNKNOWN)
  while (cells.some(Number.isNaN)) {
    const before = cells.slice()
    for (let i = 0; i < cells.length; i++) {
      if (!Number.isNaN(before[i]!)) continue
      const column = i % columns
      const near = [column > 0 ? before[i - 1] : undefined, column < columns - 1 ? before[i + 1] : undefined, before[i - columns], before[i + columns]]
        .filter((z): z is number => z !== undefined && !Number.isNaN(z))
      if (near.length > 0) cells[i] = near.reduce((sum, z) => sum + z, 0) / near.length
    }
  }
}
