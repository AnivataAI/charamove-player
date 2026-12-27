// How deep a painted head lies, place by place, so that a hand goes before the face or behind the head, and hair that
// falls on the chest lies over the clothes: read from the figure's own surfaces, and carried as they are.

import type { Region } from './face'
import type { VnextManifest } from './format'
import type { VnextSurface } from './load'
import type { TrunkMotion } from './trunk'

export const RELIEF_COLUMNS = 40
export const RELIEF_ROWS = 48
/** How far the head stands off what it lies on. */
const CLEAR = 5
/** How far what hangs behind the figure stands off its back: a neck that turns comes round so far. */
const BACK_CLEAR = 30
/** How deep a head without any surface of its own is taken to be. */
const UNKNOWN = 40

export class HeadRelief {
  /** The front's and the back's depth now, two to a cell, rows from the top. */
  readonly depths = new Float32Array(RELIEF_COLUMNS * RELIEF_ROWS * 2)
  private readonly rest = new Float32Array(this.depths.length)

  constructor(private readonly manifest: VnextManifest, surfaces: readonly VnextSurface[], readonly region: Readonly<Region>) {
    const { offsetX } = manifest.drawing
    const { chin } = manifest.landmarks
    const front = new Float64Array(RELIEF_COLUMNS * RELIEF_ROWS).fill(Number.NaN)
    // The nearest of the head alone, and in each column the lowest row it is in.
    const lowest = new Int32Array(RELIEF_COLUMNS).fill(-1)
    const back = new Float64Array(RELIEF_ROWS).fill(Number.NaN)
    for (const { part, positions } of surfaces) {
      const ofHead = part.role === 'head' || part.role === 'backHair'
      if (!ofHead && part.role !== 'body' && part.role !== 'trunk' && part.role !== 'charm') continue
      for (let o = 0; o < positions.length; o += 3) {
        const y = -positions[o + 1]!
        const z = positions[o + 2]!
        const column = Math.floor((positions[o]! - offsetX - region.x) / region.w * RELIEF_COLUMNS)
        const row = Math.floor((y - region.y) / region.h * RELIEF_ROWS)
        if (row < 0 || row >= RELIEF_ROWS) continue
        if (part.role !== 'charm' && !(back[row]! < z)) back[row] = z
        // Above the chin the neck lies inside the head.
        if (column < 0 || column >= RELIEF_COLUMNS || part.role === 'backHair' || (!ofHead && y < chin)) continue
        const cell = row * RELIEF_COLUMNS + column
        // As near as it is drawn: a collar's or a pendant's bias counts.
        if (!(front[cell]! > z + part.bias)) front[cell] = z + part.bias
        if (ofHead) lowest[column] = Math.max(lowest[column]!, row)
      }
    }
    // A chin that goes down goes before the neck, and so does hair: below the head nothing of it is deeper than its edge.
    for (let cell = RELIEF_COLUMNS; cell < front.length; cell++) {
      const column = cell % RELIEF_COLUMNS
      if (lowest[column]! < 0 || Math.floor(cell / RELIEF_COLUMNS) <= lowest[column]!) continue
      front[cell] = Math.max(front[lowest[column]! * RELIEF_COLUMNS + column]!, Number.isNaN(front[cell]!) ? -Infinity : front[cell]!)
    }
    filled(front, RELIEF_COLUMNS)
    filled(back, 1)
    for (let cell = 0; cell < front.length; cell++) {
      this.rest[cell * 2] = front[cell]! + CLEAR
      this.rest[cell * 2 + 1] = back[Math.floor(cell / RELIEF_COLUMNS)]! - BACK_CLEAR
    }
  }

  /** Takes the depths to where the trunk, its pose set, and the head carry them. */
  carry(trunk: TrunkMotion): void {
    const { rest, depths, region } = this
    const { offsetX } = this.manifest.drawing
    const point = new Float64Array(3)
    for (let row = 0; row < RELIEF_ROWS; row++) {
      const y = region.y + (row + 0.5) / RELIEF_ROWS * region.h
      const share = y < this.manifest.landmarks.chin ? 1 : trunk.headShare(y, 'hair')
      for (let column = 0; column < RELIEF_COLUMNS; column++) {
        const x = region.x + (column + 0.5) / RELIEF_COLUMNS * region.w + offsetX
        for (let half = 0; half < 2; half++) {
          const at = (row * RELIEF_COLUMNS + column) * 2 + half
          point[0] = x
          point[1] = -y
          point[2] = rest[at]!
          if (share > 0) trunk.turnHead(point, 0, share)
          trunk.carry(point, 0)
          depths[at] = point[2]!
        }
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
