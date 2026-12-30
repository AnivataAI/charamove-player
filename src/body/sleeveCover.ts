import type { Anime25DTorsoShellProfile } from '../package/types'
import type { Anime25DTorsoShellRotation } from './torsoDeformation'
import { isAnime25DLiningPiece } from '../package/anime25dLayerSemantics'
import { anime25DTorsoShellOffsetX } from './torsoDeformation'

/**
 * What a standing figure's sleeve keeps hidden under an open garment in its turn. On the side turned away an arm
 * drawn behind the body's clothing goes round as a column of its own (figureSleeveOffsetX) while the garment over
 * it, a cardigan's front panel, is squeezed on the trunk's far side: the part of the sleeve that was painted in
 * under the panel, and never meant to be seen, would come out past its front edge over the skirt. So the sleeve
 * is drawn in under the panel, over the panel's own width and no further: what shows of it outside stays. An arm
 * that comes out past the panel's front edge as it is drawn (hands clasped, a forearm across) was meant to be seen
 * there, and is left alone.
 */

/** Read in this many rows down the arm's drawing, as its column is. */
export const SLEEVE_ROWS = 48
const ROWS = SLEEVE_ROWS
/** A pixel at least this opaque is drawn. */
const DRAWN_ALPHA = 48
/** A row is taken to be covered no further than its neighbours this many rows either way: a shirt's hem ends between two. */
const NEIGHBOURS = 2
/** The drawing in lets go over this many rows, past the last covered one and toward one it leaves alone. */
const FADE_ROWS = 6
/**
 * The sleeve is kept in from the panel's front edge by this share of the panel's width, where it was drawn so far
 * in; and it is left alone where it was drawn that far out past the edge.
 */
const INSET = 0.12

/** An arm's part under the garment over it, per vertex of its mesh (canvas x, at rest). */
export interface SleeveCoverBinding {
  /** The side of the body the arm is on: 1 toward +x. */
  side: number
  /** The garment's edge toward the body's middle, and its outer one. */
  inner: Float32Array
  outer: Float32Array
  /** The arm's own edge toward the body's middle. */
  arm: Float32Array
  /** How much of this holds at the vertex: all where it is covered. */
  share: Float32Array
}

export interface CoverLayer { name: string; role: string; x: number; y: number; w: number; h: number; z?: number }
export type CoverArt = Readonly<{ width: number; height: number; pixels: Uint8ClampedArray }> | null

/** A garment of the trunk, and how opaque it is at a point of the canvas. */
interface Garment { layer: Readonly<CoverLayer>; at: (x: number, y: number) => number }

/** The trunk's garments of those drawn over an arm. */
export function garmentsOver(layers: readonly Readonly<CoverLayer>[], art: (layer: Readonly<CoverLayer>) => CoverArt): Garment[] {
  const over: Garment[] = []
  for (const layer of layers) {
    if (layer.role !== 'topwear' || isAnime25DLiningPiece(layer.name) || !(layer.w > 1 && layer.h > 1)) continue
    const own = art(layer)
    if (!own || !(own.width > 0 && own.height > 0)) continue
    over.push({ layer, at: (x, y) => {
      const px = Math.floor(((x - layer.x) / layer.w) * own.width)
      const py = Math.floor(((y - layer.y) / layer.h) * own.height)
      return px >= 0 && py >= 0 && px < own.width && py < own.height ? own.pixels[(py * own.width + px) * 4 + 3] : 0
    } })
  }
  return over
}

/** The side of the body an arm is on, by the garments over it: 1 toward +x. */
export function sideOf(arm: Readonly<CoverLayer>, over: readonly Garment[]): number {
  let from = Infinity
  let to = -Infinity
  for (const { layer } of over) { from = Math.min(from, layer.x); to = Math.max(to, layer.x + layer.w) }
  return arm.x + arm.w / 2 >= (from + to) / 2 ? 1 : -1
}

/** The nearest row to `row` that has a value. */
export function nearestRow(values: Float64Array, row: number): number {
  for (let k = 1; k < ROWS; k += 1) {
    if (row - k >= 0 && !Number.isNaN(values[row - k])) return row - k
    if (row + k < ROWS && !Number.isNaN(values[row + k])) return row + k
  }
  return row
}

/** Reads what covers an arm drawn behind the trunk's garments, for the points in `rest`; null when nothing does. */
export function bindSleeveCover(
  rest: Float32Array,
  source: Readonly<CoverLayer>,
  layers: readonly Readonly<CoverLayer>[],
  art: (layer: Readonly<CoverLayer>) => CoverArt,
): SleeveCoverBinding | null {
  const own = art(source)
  if (!own || !(own.width > 0 && own.height > 0) || !(source.w > 1 && source.h > 1)) return null
  const over = garmentsOver(layers, art)
  if (!over.length) return null
  let from = Infinity
  let to = -Infinity
  for (const { layer } of over) { from = Math.min(from, layer.x); to = Math.max(to, layer.x + layer.w) }
  const side = sideOf(source, over)
  from = Math.floor(from)
  to = Math.ceil(to)
  // Every edge as a distance outward from the canvas's zero, so that "inner" is the smaller on either side.
  const inner = new Float64Array(ROWS).fill(Number.NaN)
  const outer = new Float64Array(ROWS).fill(Number.NaN)
  const arm = new Float64Array(ROWS).fill(Number.NaN)
  for (let row = 0; row < ROWS; row += 1) {
    const y = source.y + ((row + 0.5) / ROWS) * source.h
    const py = Math.min(own.height - 1, Math.floor(((row + 0.5) / ROWS) * own.height))
    let first = -1
    let last = -1
    for (let px = 0; px < own.width; px += 1) {
      if (own.pixels[(py * own.width + px) * 4 + 3] < DRAWN_ALPHA) continue
      if (first < 0) first = px
      last = px + 1
    }
    if (first < 0) continue
    const left = source.x + (first / own.width) * source.w
    const right = source.x + (last / own.width) * source.w
    arm[row] = side > 0 ? left : -right
    // The run of cloth across this row that covers most of the arm.
    let most = 0
    let start = Number.NaN
    for (let x = from; x <= to; x += 1) {
      const cloth = x < to && over.some((garment) => garment.at(x + 0.5, y) >= DRAWN_ALPHA)
      if (cloth && Number.isNaN(start)) start = x
      if (cloth || Number.isNaN(start)) continue
      const covered = Math.min(x, right) - Math.max(start, left)
      if (covered > most) {
        most = covered
        inner[row] = side > 0 ? start : -x
        outer[row] = side > 0 ? x : -start
      }
      start = Number.NaN
    }
  }
  const share = new Float64Array(ROWS)
  const edge = new Float64Array(ROWS)
  for (let row = 0; row < ROWS; row += 1) {
    if (Number.isNaN(inner[row])) continue
    share[row] = 1
    edge[row] = inner[row]
    for (let k = Math.max(0, row - NEIGHBOURS); k <= Math.min(ROWS - 1, row + NEIGHBOURS); k += 1) {
      // (Never past its own outer edge.)
      if (!Number.isNaN(inner[k])) edge[row] = Math.max(edge[row], Math.min(inner[k], outer[row] - 1))
    }
  }
  if (!share.includes(1)) return null
  // A row with nothing over it takes the nearest one's that has, the less the further it is; one with no arm, its neighbour's arm.
  const covered = inner.slice()
  const measured = arm.slice()
  for (let row = 0; row < ROWS; row += 1) {
    if (Number.isNaN(measured[row])) arm[row] = measured[nearestRow(measured, row)]
    if (!Number.isNaN(covered[row])) continue
    const at = nearestRow(covered, row)
    edge[row] = edge[at]
    outer[row] = outer[at]
    share[row] = Math.max(0, 1 - Math.abs(row - at) / FADE_ROWS)
  }
  for (let row = 0; row < ROWS; row += 1) share[row] *= Math.max(0, Math.min(1, 1 - (edge[row] - arm[row]) / ((outer[row] - edge[row]) * INSET)))
  // (From row to row no faster than it lets go, or the arm would be sheared there.)
  for (let row = 1; row < ROWS; row += 1) share[row] = Math.min(share[row], share[row - 1] + 1 / FADE_ROWS)
  for (let row = ROWS - 2; row >= 0; row -= 1) share[row] = Math.min(share[row], share[row + 1] + 1 / FADE_ROWS)
  const count = rest.length / 2
  const bound: SleeveCoverBinding = {
    side, inner: new Float32Array(count), outer: new Float32Array(count), arm: new Float32Array(count), share: new Float32Array(count),
  }
  for (let v = 0; v < count; v += 1) {
    const at = Math.max(0, Math.min(ROWS - 1, ((rest[v * 2 + 1] - source.y) / source.h) * ROWS - 0.5))
    const row = Math.min(ROWS - 2, Math.floor(at))
    const t = at - row
    const mix = (values: Float64Array) => values[row] + (values[row + 1] - values[row]) * t
    bound.inner[v] = side * mix(edge)
    bound.outer[v] = side * mix(outer)
    bound.arm[v] = side * mix(arm)
    bound.share[v] = mix(share)
  }
  return bound
}

/**
 * Where a covered sleeve's point drawn at `x` in the turn goes: `armOffset` is how far the turn takes the arm's
 * own inner edge there (`cover.arm`). The garment over it goes round on the trunk's cylinder.
 */
export function coveredSleeveX(
  x: number,
  vertex: number,
  cover: Readonly<SleeveCoverBinding>,
  armOffset: number,
  profile: Readonly<Anime25DTorsoShellProfile>,
  rotation: Readonly<Anime25DTorsoShellRotation>,
  blend: number,
  depthScale: number,
): number {
  const { side } = cover
  const inner = cover.inner[vertex]
  const outer = cover.outer[vertex]
  const arm = cover.arm[vertex]
  const width = side * (outer - inner)
  const edge = inner + anime25DTorsoShellOffsetX(inner, profile, rotation, blend, depthScale)
  const panel = side * (outer + anime25DTorsoShellOffsetX(outer, profile, rotation, blend, depthScale) - edge)
  if (!(width > 0 && panel > 0)) return x
  // Outward from the panel's front edge: how far in the arm's own edge is now, and how far it may be.
  const now = side * (arm + armOffset - edge)
  const kept = Math.min((side * (arm - inner) * panel) / width, panel * INSET)
  const at = side * (x - edge)
  if (now >= kept || at >= panel) return x
  const drawnIn = panel - ((panel - at) * (panel - kept)) / (panel - now)
  return x + side * (drawnIn - at) * cover.share[vertex]
}
