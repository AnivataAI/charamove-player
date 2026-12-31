// What is seen of the neck once the chin lifts off it, which no drawing shows: its colour there, and that of the line
// round it, told by what the drawing does show of the neck and the face.

import type { Anime25DPlayback } from '../src/package/types'
import type { Pixels } from './vnext-align'
import { smoothstep } from '../src/vnext/math'

/** A picture in a scene's file: where it lies in the drawing, its RGBA at `a`, and its RGB with blood on at `b`, or −1. */
interface Image { x: number, y: number, w: number, h: number, a: number, b: number }
interface Part { key: string, tex: Image | null, plain?: Image, neck?: [number, number, number][] }
type Colour = [number, number, number]

/** The shadow under the jaw is looked for right below it, in a few pixels of each column over so much of the neck's middle: a collar may come soon. */
const SHADOW = { from: 2, rows: 5, across: 0.5 }
/** Within so many pixels of what the drawing shows its colour goes over into the shadow's. */
const GOES_OVER = 8
/** The shadow right under the jaw against further down the neck, and from how far above the chin it is so, in widths of the neck. */
const DEEPEST: Colour = [0.98, 0.94, 0.94]
const DEEPEST_FROM = 0.3
const OPAQUE = 200
/** Where the head's picture comes further below the chin than this it is hair, which may lie over a collar. */
const JAW_ENDS = 8
/** From here on the edge of the head's picture has run into what is under it. */
const TOUCHED = 10

const luminance = (c: ArrayLike<number>) => 0.3 * c[0]! + 0.59 * c[1]! + 0.11 * c[2]!

/** The middle of the colours, a channel at a time. */
function middle(colours: readonly Colour[]): Colour {
  return [0, 1, 2].map(c => colours.map(colour => colour[c]!).sort((a, b) => a - b)[colours.length >> 1]!) as Colour
}

/** Further up than this share of the neck's width over the chin, from here to there, the jaw hides it and what hangs beside the face is over it: there it keeps the colour it came with. */
const OWN_AGAIN = [0.4, 0.5] as const

/**
 * Paints the neck where the figure's own head hides it in the drawing with the shadow the drawing has on it right under
 * the chin, a little deeper toward the jaw. What the drawing shows stays as it is. Without a head, or a neck to be seen
 * below it, nothing is painted.
 */
export function shadeUnderJaw(file: Uint8Array, parts: readonly Part[], chin: number): void {
  const skin = parts.find(p => p.key === 'skin' && p.neck?.length)
  const head = parts.find(p => p.key === 'head')?.tex
  if (!skin?.tex || !head) return
  const covered = (x: number, y: number) => {
    const [across, down] = [x - head.x, y - head.y]
    return across >= 0 && down >= 0 && across < head.w && down < head.h ? file[head.a + (down * head.w + across) * 4 + 3]! : 0
  }
  const [, left, right] = skin.neck!.find(([y]) => y >= chin) ?? skin.neck!.at(-1)!
  const width = right - left
  const { tex } = skin
  const seen: Colour[] = []
  let below = Math.ceil(chin)
  for (let x = Math.max(tex.x, Math.round((left + right - SHADOW.across * width) / 2)); x < Math.min(tex.x + tex.w, (left + right + SHADOW.across * width) / 2); x++) {
    // The jaw's edge in this column.
    let y = Math.min(tex.y + tex.h, head.y + head.h)
    while (y > tex.y && covered(x, y - 1) <= TOUCHED) y--
    if (y === tex.y || y > chin + JAW_ENDS) continue
    below = Math.max(below, y)
    for (let row = y + SHADOW.from; row < Math.min(tex.y + tex.h, y + SHADOW.from + SHADOW.rows); row++) {
      const at = tex.a + ((row - tex.y) * tex.w + x - tex.x) * 4
      if (file[at + 3]! > OPAQUE) seen.push([file[at]!, file[at + 1]!, file[at + 2]!])
    }
  }
  if (seen.length === 0) return
  const shadow = middle(seen)
  for (const image of [tex, skin.plain]) {
    if (!image) continue
    const away = fromSeen(image, below, (x, y) => covered(x, y) <= TOUCHED && file[image.a + ((y - image.y) * image.w + x - image.x) * 4 + 3]! > OPAQUE)
    away.forEach((off, i) => {
      const a = image.a + i * 4
      const [x, y] = [image.x + i % image.w, image.y + Math.floor(i / image.w)]
      if (off === 0 || covered(x, y) <= TOUCHED || file[a + 3] === 0) return
      // What was put there is a guess as well: where it is darker than the shadow none of it is left.
      const darker = 1 - luminance(file.subarray(a, a + 3)) / luminance(shadow)
      const share = Math.max(smoothstep(0, GOES_OVER, off), smoothstep(0, 0.05, darker)) * (1 - smoothstep(OWN_AGAIN[0] * width, OWN_AGAIN[1] * width, chin - y))
      const deep = smoothstep(0, DEEPEST_FROM * width, chin - y)
      for (let c = 0; c < 3; c++) {
        const colour = shadow[c]! * (1 + (DEEPEST[c]! - 1) * deep)
        const painted = Math.round(file[a + c]! + (colour - file[a + c]!) * share)
        // A picture has the same colour with blood on where there is none.
        if (image.b >= 0 && file[image.b + i * 3 + c] === file[a + c]) file[image.b + i * 3 + c] = painted
        file[a + c] = painted
      }
    })
  }
}

/** For each texel of a picture above the row `below` how far it is from the nearest that is seen, up to where that no longer tells; 0 for one that is. */
function fromSeen({ x: left, y: top, w, h }: Image, below: number, isSeen: (x: number, y: number) => boolean): Float32Array {
  const rows = Math.min(h, Math.max(0, below - top))
  // A row more, so that what is seen there tells as well.
  const known = Math.min(h, rows + 1)
  const away = Float32Array.from({ length: w * known }, (_, i) => isSeen(left + i % w, top + Math.floor(i / w)) ? 0 : GOES_OVER)
  const pass = (order: 1 | -1) => {
    for (let k = 0; k < away.length; k++) {
      const i = order === 1 ? k : away.length - 1 - k
      const [x, y] = [i % w, Math.floor(i / w)]
      for (const [dx, dy, step] of [[-1, 0, 1], [0, -1, 1], [-1, -1, Math.SQRT2], [1, -1, Math.SQRT2]] as const) {
        const [nx, ny] = [x + dx * order, y + dy * order]
        if (nx >= 0 && nx < w && ny >= 0 && ny < known) away[i] = Math.min(away[i]!, away[ny * w + nx]! + step)
      }
    }
  }
  pass(1)
  pass(-1)
  return away.subarray(0, rows * w)
}

/** How far in from its edge a face's outline is looked for, in parts of its width, and how much darker than the skin inside it is at least. */
const OUTLINE_IN = 0.03
const OUTLINE_DARKER = 0.7

/** The colour a head's face is outlined with along the jaw; null for one without an outline. */
export function outlineOf(playback: Pick<Anime25DPlayback, 'layers'>, atlas: Pixels): Colour | null {
  const face = playback.layers.find(layer => layer.group === 'head' && layer.role === 'face')
  if (!face) return null
  const [left, top, w, h] = [face.atlas.x * atlas.width, face.atlas.y * atlas.height, face.atlas.w * atlas.width, face.atlas.h * atlas.height].map(Math.round) as [number, number, number, number]
  const at = (x: number, y: number) => ((top + y) * atlas.width + left + x) * 4
  const reach = Math.max(2, Math.round(w * OUTLINE_IN))
  const found: Colour[] = []
  let columns = 0
  for (let x = Math.round(w * 0.2); x < w * 0.8; x++) {
    let y = h - 1
    while (y > h / 2 && atlas.rgba[at(x, y) + 3]! <= OPAQUE) y--
    if (y <= h / 2 + reach * 2) continue
    columns++
    const colour = (row: number) => [...atlas.rgba.subarray(at(x, row), at(x, row) + 3)] as Colour
    const line = Array.from({ length: reach }, (_, i) => colour(y - i)).reduce((least, c) => luminance(c) < luminance(least) ? c : least)
    if (luminance(line) < OUTLINE_DARKER * luminance(colour(y - reach * 2))) found.push(line)
  }
  return found.length > columns / 2 ? middle(found) : null
}
