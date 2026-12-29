// The picture a painted head's package comes with has the whole of the other player's figure in it, clothes, hands and
// legs. The vNext player draws only the head of that, so the rest is left out and what stays is put close together.

import type { Anime25DPlaybackDocument } from '../src/package/types'
import type { Pixels } from './vnext-align'
import { isAnime25DPlayback } from '../src/package/types'
import { stagedLayers } from '../src/vnext/head'

interface Cut { x: number, y: number, w: number, h: number }
/** Whole pixels, from left and top up to right and bottom. */
interface Block { left: number, top: number, right: number, bottom: number }

/** Clear pixels between two cuts (docs/format.md §7, gutters). */
const GUTTER = 8
/** A cut stays at the same place within so many pixels, so that the picture's two smaller levels are the same to the pixel. */
const LEVELS = 4
/** No side is shorter: the least a package's picture has. */
const SHORTEST = 256

const up = (value: number, by: number) => Math.ceil(value / by) * by

/** The first version whose packages have masks. */
const MASKED = 9

/** What of the document is a cut of the picture: the layers' own, and the masks over them (docs/format.md §5.14.4). */
function cutsOf({ version, layers, pieces }: Anime25DPlaybackDocument): Cut[] {
  const masked = version >= MASKED
  return [
    ...layers.map(layer => layer.atlas),
    ...masked ? layers.flatMap(layer => layer.pieceRegions ?? []).map(({ mask }) => mask) : [],
    ...masked ? (pieces?.pieces ?? []).flatMap(piece => piece.accents ?? []).map(({ mask }) => mask) : [],
  ]
}

/** What lies over one another is moved as one. */
function together(blocks: readonly Block[]): Block[] {
  const apart: Block[] = []
  for (let block of blocks) {
    for (let i = 0; i < apart.length;) {
      const other = apart[i]!
      if (other.left >= block.right || block.left >= other.right || other.top >= block.bottom || block.top >= other.bottom) {
        i++
        continue
      }
      block = { left: Math.min(block.left, other.left), top: Math.min(block.top, other.top), right: Math.max(block.right, other.right), bottom: Math.max(block.bottom, other.bottom) }
      apart.splice(i, 1)
      i = 0
    }
    apart.push(block)
  }
  return apart
}

/** Where each block goes on a picture `width` across, each as high up as it finds room, and how high that comes. */
function laid(blocks: readonly Block[], width: number): { at: [number, number][], height: number } | null {
  // How far down each stretch of LEVELS columns is taken.
  const taken = new Int32Array(width / LEVELS)
  const at: [number, number][] = []
  let height = 0
  for (const { left, top, right, bottom } of blocks) {
    // Outward to whole stretches, with the gutter round it.
    const inset = GUTTER + left % LEVELS
    const across = up(inset + right - left + GUTTER, LEVELS) / LEVELS
    let best: [number, number] | null = null
    for (let i = 0; i + across <= taken.length; i++) {
      let down = 0
      for (let k = i; k < i + across; k++) down = Math.max(down, taken[k]!)
      if (!best || down < best[1]) best = [i, down]
    }
    if (!best) return null
    const y = best[1] + GUTTER + top % LEVELS
    const end = up(y + bottom - top + GUTTER, LEVELS)
    taken.fill(end, best[0], best[0] + across)
    at.push([best[0] * LEVELS + inset, y])
    height = Math.max(height, end)
  }
  return { at, height }
}

/**
 * The document with the head's layers alone, and a picture with no more than those in it, pixel for pixel what they
 * were. Null where nothing is to be gained, or where something else in the document goes by a layer left out.
 */
export function headAlone(document: Anime25DPlaybackDocument, atlas: Pixels): { document: Anime25DPlaybackDocument, atlas: Pixels } | null {
  const staged = new Set(stagedLayers(document as Parameters<typeof stagedLayers>[0]).map(({ name }) => name))
  const kept = structuredClone({ ...document, layers: document.layers.filter(({ name }) => staged.has(name)) })
  // A mark on a layer that is left out goes with it.
  if (kept.version >= MASKED) {
    for (const piece of kept.pieces?.pieces ?? []) {
      if (piece.accents) piece.accents = piece.accents.filter(({ layer }) => staged.has(layer))
    }
  }
  const cuts = cutsOf(kept)
  const blockOf = ({ x, y, w, h }: Cut): Block => ({
    // What is a hair off a whole pixel by the way it was written is on it.
    left: Math.floor(x * atlas.width + 1e-3),
    top: Math.floor(y * atlas.height + 1e-3),
    right: Math.min(atlas.width, Math.ceil((x + w) * atlas.width - 1e-3)),
    bottom: Math.min(atlas.height, Math.ceil((y + h) * atlas.height - 1e-3)),
  })
  const blocks = together(cuts.map(blockOf)).sort((a, b) => (b.bottom - b.top) - (a.bottom - a.top) || a.left - b.left || a.top - b.top)
  let best: { at: [number, number][], width: number, height: number } | null = null
  const widest = up(Math.max(SHORTEST, ...blocks.map(({ left, right }) => right - left + 2 * GUTTER + LEVELS)), LEVELS)
  for (let width = widest; width <= Math.max(widest, atlas.width); width += 16 * LEVELS) {
    const lay = laid(blocks, width)
    if (!lay) continue
    const height = Math.max(SHORTEST, lay.height)
    // Of two as large the squarer: the longer side is what a graphics card may refuse.
    if (!best || width * height + Math.max(width, height) < best.width * best.height + Math.max(best.width, best.height)) best = { at: lay.at, width, height }
  }
  if (!best || best.width * best.height >= atlas.width * atlas.height || Math.max(best.width, best.height) > Math.max(atlas.width, atlas.height)) return null
  const { at, width, height } = best
  const rgba = new Uint8Array(width * height * 4)
  blocks.forEach(({ left, top, right, bottom }, i) => {
    const [x, y] = at[i]!
    for (let row = 0; row < bottom - top; row++) {
      const from = ((top + row) * atlas.width + left) * 4
      rgba.set(atlas.rgba.subarray(from, from + (right - left) * 4), ((y + row) * width + x) * 4)
    }
  })
  const moved = cuts.map((cut): Cut => {
    const own = blockOf(cut)
    const i = blocks.findIndex(b => b.left <= own.left && b.top <= own.top && b.right >= own.right && b.bottom >= own.bottom)
    const [x, y] = at[i]!
    return { x: (cut.x * atlas.width - blocks[i]!.left + x) / width, y: (cut.y * atlas.height - blocks[i]!.top + y) / height, w: cut.w * atlas.width / width, h: cut.h * atlas.height / height }
  })
  cuts.forEach((cut, i) => Object.assign(cut, moved[i]))
  return isAnime25DPlayback(kept) ? { document: kept, atlas: { width, height, rgba } } : null
}
