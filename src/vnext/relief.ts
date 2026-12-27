// How deep a painted head lies, place by place, so that a hand goes before the face or behind the head, and hair that
// falls on the chest lies over the clothes: read from the figure's own head, and held clear of what the neck and the
// clothes do in each pose.

import type { Region } from './face'
import type { VnextManifest } from './format'
import type { VnextSurface } from './load'
import type { TrunkMotion } from './trunk'

export const RELIEF_COLUMNS = 40
export const RELIEF_ROWS = 48
const RIMMED = RELIEF_COLUMNS + 2
/** How far the head stands off what it lies on. */
const CLEAR = 5
/** How far what hangs behind the figure stands off its back. */
const BACK_CLEAR = 30
/** How deep a head without any surface of its own is taken to be, and how high above the chin its middle. */
const UNKNOWN = 40
const MIDDLE = 150

/** A surface as it stands in the pose. */
export interface Standing {
  surface: VnextSurface
  points: Float32Array
}

export class HeadRelief {
  /** The front's and the back's depth now, two to a cell, rows from the top. */
  readonly depths = new Float32Array(RELIEF_COLUMNS * RELIEF_ROWS * 2)
  private readonly rest = new Float32Array(this.depths.length)
  /** The nearest and the deepest there is in each cell, and in a rim of cells round them. */
  private readonly nearest = new Float32Array(RIMMED * (RELIEF_ROWS + 2))
  private readonly deepest = new Float32Array(RIMMED * (RELIEF_ROWS + 2))
  /** The drawing's height of the head's middle. */
  private readonly middle: number

  constructor(private readonly manifest: VnextManifest, surfaces: readonly VnextSurface[], readonly region: Readonly<Region>) {
    const { offsetX } = manifest.drawing
    const front = new Float64Array(RELIEF_COLUMNS * RELIEF_ROWS).fill(Number.NaN)
    // In each column the lowest row the head is in.
    const lowest = new Int32Array(RELIEF_COLUMNS).fill(-1)
    const back = new Float64Array(RELIEF_ROWS).fill(Number.NaN)
    let heights = 0
    let count = 0
    for (const { part, positions } of surfaces) {
      const ofHead = part.role === 'head' || part.role === 'backHair'
      if (!ofHead && part.role !== 'body' && part.role !== 'trunk') continue
      for (let o = 0; o < positions.length; o += 3) {
        const y = -positions[o + 1]!
        const z = positions[o + 2]!
        if (part.role === 'head') {
          heights += y
          count++
        }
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
    this.middle = count > 0 ? heights / count : manifest.landmarks.chin - MIDDLE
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
   * Takes the depths to where the head is in the pose the trunk is set to. `pivot` is the point it turns about, in the
   * drawing, and `nod` how far it is drawn face down. A head is round: turned, it is as deep where it is seen as
   * before, so that it is only moved, with the neck and forward as it nods.
   *
   * `place` is where its pictures lie as the viewer sees them. Whatever the pose, the front lies before the skin, and
   * before what is worn below the chin; and the back behind all of it.
   */
  carry(trunk: TrunkMotion, pivot: readonly [number, number], nod: number, place: Readonly<Region>, standing: readonly Standing[]): void {
    const { rest, depths, manifest: { drawing: { center: [cx, cy], distance, offsetX }, landmarks: { chin } } } = this
    const held = Float64Array.of(pivot[0] + offsetX, -pivot[1], 0)
    trunk.carry(held, 0)
    const moved = held[2]! + (pivot[1] - this.middle) * Math.sin(nod)
    const { nearest, deepest } = this
    nearest.fill(-Infinity)
    deepest.fill(Infinity)
    for (const { surface: { part, positions }, points } of standing) {
      const skin = part.role === 'body'
      if (!skin && part.role !== 'trunk' && part.role !== 'charm') continue
      for (let o = 0; o < points.length; o += 3) {
        const z = points[o + 2]!
        const near = distance / (distance - z)
        const column = Math.floor(((points[o]! - cx) * near + cx - place.x) / place.w * RELIEF_COLUMNS)
        const row = Math.floor(((-points[o + 1]! - cy) * near + cy - place.y) / place.h * RELIEF_ROWS)
        if (!(column >= -1 && column <= RELIEF_COLUMNS && row >= -1 && row <= RELIEF_ROWS)) continue
        const at = (row + 1) * RIMMED + column + 1
        const depth = z + part.bias
        // A collar that stands up before the chin stays before it.
        if (depth > nearest[at]! && (skin || -positions[o + 1]! >= chin)) nearest[at] = depth
        if (depth < deepest[at]! && part.role !== 'charm') deepest[at] = depth
      }
    }

    // The cells about it too: between two of them the depth is read on the line.
    for (let row = 0, i = 0; row < RELIEF_ROWS; row++) {
      for (let column = 0; column < RELIEF_COLUMNS; column++, i += 2) {
        let front = rest[i]! + moved
        let back = rest[i + 1]! + moved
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
