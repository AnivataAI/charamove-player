import type { CoverArt, CoverLayer } from './sleeveCover'
import { garmentsOver, nearestRow, sideOf, SLEEVE_ROWS } from './sleeveCover'

/**
 * A standing figure's sleeve and the garment it hangs behind. The two were cut from one picture and may meet edge to
 * edge with nothing painted under. On the side turned toward the viewer the garment rounds the chest as well as the
 * trunk, and the arm, a coarser mesh and a little behind it in a quick turn, does not follow it to the pixel: they part,
 * and what is behind her shows through at the armpit. So wherever the arm's inner edge would part from the garment it is
 * drawn in under it, the rest of the sleeve following the less the further out, and its outer edge not at all. (By how
 * far they part, not by the way she faces, so nothing snaps as she turns through the front with her arm still behind.
 * What the garment hides of a sleeve on the side turned away is sleeveCover's.)
 */

/** A pixel at least this opaque lets nothing behind it through to speak of. */
const SOLID_ALPHA = 224
/** The two meet in a row where they are no further apart than this share of the sleeve's width, its widest. */
const TOUCH = 0.02
/**
 * How far in under the garment the arm's edge is kept on the side turned toward the viewer, times the turn's sine: the first share of that width, but no
 * more than the second of its width there, or its narrow top would be bent at the shoulder.
 */
const LAP = [0.2, 0.25] as const
/** It is drawn in by no more than this share of the sleeve's width there. */
const MOST = 0.5
/** It lets go over this many rows, past the last that meet. */
const FADE_ROWS = 6

/** Where an arm meets the garment over it, per vertex of its mesh (canvas x, at rest). */
export interface SleeveSeamBinding {
  /** The side of the body the arm is on: 1 toward +x. */
  side: number
  /** The sleeve's width at its widest. */
  widest: number
  /** The garment's outer edge, where it is solid. */
  garment: Float32Array
  /** The arm's edge toward the body's middle, where it is solid, and its outer one. */
  arm: Float32Array
  far: Float32Array
  /** How much of this holds at the vertex: all where the two meet. */
  share: Float32Array
}

/** Reads where an arm drawn behind the trunk's garments meets them, for the points in `rest`; null where it does not. */
export function bindSleeveSeam(
  rest: Float32Array,
  source: Readonly<CoverLayer>,
  layers: readonly Readonly<CoverLayer>[],
  art: (layer: Readonly<CoverLayer>) => CoverArt,
): SleeveSeamBinding | null {
  const own = art(source)
  if (!own || !(own.width > 0 && own.height > 0) || !(source.w > 1 && source.h > 1)) return null
  const over = garmentsOver(layers, art)
  if (!over.length) return null
  const side = sideOf(source, over)
  // Every edge as a distance outward from the canvas's zero.
  const arm = new Float64Array(SLEEVE_ROWS).fill(Number.NaN)
  const far = new Float64Array(SLEEVE_ROWS).fill(Number.NaN)
  const garment = new Float64Array(SLEEVE_ROWS).fill(Number.NaN)
  const share = new Float64Array(SLEEVE_ROWS)
  let widest = 0
  for (let row = 0; row < SLEEVE_ROWS; row += 1) {
    const py = Math.min(own.height - 1, Math.floor(((row + 0.5) / SLEEVE_ROWS) * own.height))
    let first = -1
    let last = -1
    for (let px = 0; px < own.width; px += 1) {
      if (own.pixels[(py * own.width + px) * 4 + 3] < SOLID_ALPHA) continue
      if (first < 0) first = px
      last = px + 1
    }
    if (first < 0) continue
    const left = source.x + (first / own.width) * source.w
    const right = source.x + (last / own.width) * source.w
    arm[row] = side > 0 ? left : -right
    far[row] = side > 0 ? right : -left
    widest = Math.max(widest, right - left)
  }
  for (let row = 0; row < SLEEVE_ROWS; row += 1) {
    if (Number.isNaN(arm[row])) continue
    const y = source.y + ((row + 0.5) / SLEEVE_ROWS) * source.h
    // The outermost solid pixel of the garments over the arm's inner edge, or as near inward of it as counts as meeting it.
    const reach = Math.ceil(widest * TOUCH)
    let edge = Number.NaN
    for (let out = -reach; out <= far[row] - arm[row]; out += 1) {
      if (over.some((entry) => entry.at(side * (arm[row] + out + 0.5), y) >= SOLID_ALPHA)) edge = arm[row] + out + 1
      else if (out >= 0) break
    }
    if (Number.isNaN(edge)) continue
    garment[row] = edge
    share[row] = 1
  }
  if (!share.includes(1)) return null
  // A row where they do not meet takes the nearest one's garment that does, the less the further it is; one with no arm, its neighbour's arm.
  const met = garment.slice()
  const measured = arm.slice()
  for (let row = 0; row < SLEEVE_ROWS; row += 1) {
    if (Number.isNaN(measured[row])) {
      const at = nearestRow(measured, row)
      arm[row] = measured[at]
      far[row] = far[at]
    }
    if (!Number.isNaN(met[row])) continue
    const at = nearestRow(met, row)
    garment[row] = met[at]
    share[row] = Math.max(0, 1 - Math.abs(row - at) / FADE_ROWS)
  }
  const count = rest.length / 2
  const bound: SleeveSeamBinding = {
    side, widest, garment: new Float32Array(count), arm: new Float32Array(count), far: new Float32Array(count), share: new Float32Array(count),
  }
  for (let v = 0; v < count; v += 1) {
    const at = Math.max(0, Math.min(SLEEVE_ROWS - 1, ((rest[v * 2 + 1] - source.y) / source.h) * SLEEVE_ROWS - 0.5))
    const row = Math.min(SLEEVE_ROWS - 2, Math.floor(at))
    const t = at - row
    const mix = (values: Float64Array) => values[row] + (values[row + 1] - values[row]) * t
    bound.garment[v] = side * mix(garment)
    bound.arm[v] = side * mix(arm)
    bound.far[v] = side * mix(far)
    bound.share[v] = mix(share)
  }
  return bound
}

/**
 * Where a sleeve's point drawn at `x` in the turn goes to keep it joined to the garment: `armOffset` is how far the turn
 * takes the arm's own inner edge there (`seam.arm`), `turned` where it takes the garment's edge (`seam.garment`), and
 * `amount` the turn's sine as far as it is shown.
 */
export function joinedSleeveX(
  x: number,
  vertex: number,
  seam: Readonly<SleeveSeamBinding>,
  armOffset: number,
  turned: number,
  amount: number,
): number {
  const { side } = seam
  const arm = seam.arm[vertex]
  const width = side * (seam.far[vertex] - arm)
  if (!(width > 0)) return x
  // Outward from the garment's edge: where the arm's own is now, and where it may be at most.
  const edge = arm + armOffset
  const now = side * (edge - turned)
  const kept = Math.max(0, side * (arm - seam.garment[vertex])) - Math.min(LAP[0] * seam.widest, LAP[1] * width) * Math.max(0, -side * amount)
  if (now <= kept) return x
  // (On past its inner edge as well, or in a mesh cell across that edge it would be drawn in too little.)
  const out = Math.max(-1, Math.min(1, (side * (x - edge)) / width))
  return x - side * Math.min(now - kept, width * MOST) * (1 - out) * seam.share[vertex]
}
