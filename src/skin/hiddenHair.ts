import type { Anime25DPlaybackLayer } from '../package/types'
import type { CroppedLayerPixels } from '../render/webglRuntime'
import { maskInsideDistance } from './pixelMasks'

type Box = Pick<Anime25DPlaybackLayer, 'x' | 'y' | 'w' | 'h'>

export interface HairCover {
  layer: Box
  image: CroppedLayerPixels
}

const COVERED = 230
/** The inside of the hair behind the head takes the hair's shadow: this band of its tones, darkest first. */
const SHADOW_FROM = 0.05
const SHADOW_TO = 0.15
/** The shadow is read by height, in this many bands down the hair, each from the hair that shows within `REACH` of it. */
const BANDS = 48
const REACH = 3
/** A band with less of the hair in reach than this share of all that is read, or 200 pixels, reaches further. */
const ENOUGH = 0.02
/** What lies within this many canvas pixels of where the hair ends is its outline, not its shadow: thin locks are full of it. */
const OUTLINE = 4
/** The shade blends into what was there over this many canvas pixels inside the covered part. */
const FEATHER = 8
/** The shadow deepens over this share of the widest of what covers the hair, her face's: at its edge it is the tone of the hair beside it. */
const DEEPENS = 0.25
/** Less hair in reach than this share of the square of that is counted for the less: a strand alone does not colour what is about it. */
const BESIDE = 0.1

/**
 * Behind the head the back hair is the inside of the hair, in its own
 * shadow: a rigger paints it in the hair's dark tone, so a
 * turning face uncovers the back of the coiffure, not a stain. A
 * decomposition paints there whatever it guessed, often a pale wash. What the
 * face, ears and neck cover takes that dark tone, read at its own height (hair
 * dyed dark above and light below is light behind the neck). It comes to it from
 * the tone of the hair that shows beside it: hair hanging from a far tilt bares
 * a strip there, which in the shadow alone is a hard dark patch by the ear. What
 * only the fringe covers is the top of the head and keeps its hair. Nothing that
 * shows at rest changes. Null when nothing is covered or too little hair shows to
 * read its colour.
 */
export function shadeHiddenBackHair(
  hair: Box,
  image: CroppedLayerPixels,
  head: readonly HairCover[],
): CroppedLayerPixels | null {
  const { width, height, pixels } = image
  if (width < 4 || height < 4 || pixels.length !== width * height * 4) return null
  const pixelX = hair.w / width
  const pixelY = hair.h / height
  const covered = new Uint8Array(width * height)
  for (const { layer, image: art } of head) {
    if (art.pixels.length !== art.width * art.height * 4) continue
    for (let y = 0; y < height; y++) {
      const ay = Math.floor((((hair.y + (y + 0.5) * pixelY) - layer.y) / layer.h) * art.height)
      if (ay < 0 || ay >= art.height) continue
      for (let x = 0; x < width; x++) {
        const ax = Math.floor((((hair.x + (x + 0.5) * pixelX) - layer.x) / layer.w) * art.width)
        if (ax < 0 || ax >= art.width) continue
        if (art.pixels[(ay * art.width + ax) * 4 + 3] >= COVERED) covered[y * width + x] = 1
      }
    }
  }
  // The hair's own shadow, read from what shows: its darker tones, as drawn.
  const tones = Array.from({ length: BANDS }, () => new Float64Array(256 * 4))
  const shows = new Float64Array(BANDS)
  const solid = new Uint8Array(width * height)
  for (let p = 0; p < width * height; p++) solid[p] = pixels[p * 4 + 3] >= 250 ? 1 : 0
  const inside = maskInsideDistance(solid, width, height)
  let [hidden, all, within] = [0, 0, 0]
  for (let p = 0; p < width * height; p++) {
    if (!solid[p]) continue
    if (covered[p]) {
      hidden++
      continue
    }
    all++
    if (inside[p] > OUTLINE / pixelX) within++
  }
  if (hidden === 0 || all < 200) return null
  // Hair that is thin all over is read outline and all.
  const outline = within < 200 ? 0 : OUTLINE / pixelX
  for (let p = 0; p < width * height; p++) {
    if (!solid[p] || covered[p] || inside[p] <= outline) continue
    const [r, g, b] = [pixels[p * 4], pixels[p * 4 + 1], pixels[p * 4 + 2]]
    const band = Math.floor((Math.floor(p / width) * BANDS) / height)
    const tone = Math.floor(r * 0.299 + g * 0.587 + b * 0.114) * 4
    tones[band][tone]++
    tones[band][tone + 1] += r
    tones[band][tone + 2] += g
    tones[band][tone + 3] += b
    shows[band]++
  }
  const shadows = smooth(tones.map((_, band) => shadowNear(tones, shows, band, Math.max(200, (outline > 0 ? within : all) * ENOUGH))))
  const distance = maskInsideDistance(covered, width, height)
  const feather = Math.max(1, FEATHER / pixelX)
  const deepens = Math.max(1, Math.round((Math.max(...head.map(({ layer }) => layer.w)) * DEEPENS) / pixelX))
  const read = new Uint8Array(width * height)
  for (let p = 0; p < width * height; p++) read[p] = solid[p] && !covered[p] && inside[p] > outline ? 1 : 0
  const beside = new Float64Array(width * 4)
  const tonesBeside = tonesAround(pixels, read, width, height, deepens)
  const out = new Uint8ClampedArray(pixels)
  for (let y = 0; y < height; y++) {
    // Between the middles of two bands, between their tones.
    const at = Math.min(BANDS - 1, Math.max(0, ((y + 0.5) * BANDS) / height - 0.5))
    const above = Math.min(BANDS - 2, Math.floor(at))
    const inner = shadows[above].map((tone, channel) => tone + (shadows[above + 1][channel] - tone) * (at - above))
    tonesBeside(y, beside)
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (!covered[p] || pixels[p * 4 + 3] === 0) continue
      const weight = Math.min(1, distance[p] / feather)
      const count = beside[x * 4 + 3]
      const deep = 1 - (1 - smoothstep(distance[p] / deepens)) * Math.min(1, count / (BESIDE * deepens * deepens))
      for (let channel = 0; channel < 3; channel++) {
        const tone = deep < 1 ? (beside[x * 4 + channel] / count) * (1 - deep) + inner[channel] * deep : inner[channel]
        out[p * 4 + channel] = Math.round(pixels[p * 4 + channel] * (1 - weight) + tone * weight)
      }
    }
  }
  return { pixels: out, width, height }
}

/**
 * Sums the colours of the pixels `read` marks in the square reaching `reach` pixels about each pixel of a row, and how
 * many there are, four numbers a pixel. The rows are to be asked for in turn from the first: each takes on from the last.
 */
function tonesAround(pixels: ArrayLike<number>, read: Uint8Array, width: number, height: number, reach: number): (y: number, out: Float64Array) => void {
  const columns = new Float64Array(width * 4)
  const take = (y: number, sign: number) => {
    if (y < 0 || y >= height) return
    for (let x = 0; x < width; x++) {
      const p = y * width + x
      if (!read[p]) continue
      for (let channel = 0; channel < 3; channel++) columns[x * 4 + channel] += sign * pixels[p * 4 + channel]
      columns[x * 4 + 3] += sign
    }
  }
  for (let y = 0; y < reach; y++) take(y, 1)
  return (y, out) => {
    take(y + reach, 1)
    take(y - reach - 1, -1)
    for (let channel = 0; channel < 4; channel++) {
      let sum = 0
      for (let x = 0; x < Math.min(reach, width); x++) sum += columns[x * 4 + channel]
      for (let x = 0; x < width; x++) {
        if (x + reach < width) sum += columns[(x + reach) * 4 + channel]
        if (x - reach - 1 >= 0) sum -= columns[(x - reach - 1) * 4 + channel]
        out[x * 4 + channel] = sum
      }
    }
  }
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}

/**
 * The mean colour of the hair's shadow near a band: of the hair that shows within reach of it, the darkest but for the
 * very darkest. `tones` holds, by band and lightness, how many pixels show and the sums of their channels.
 */
function shadowNear(tones: readonly Float64Array[], shows: Float64Array, band: number, enough: number): number[] {
  let [from, to, count] = [band, band, 0]
  for (let reach = REACH; reach < BANDS * 2; reach++) {
    from = Math.max(0, band - reach)
    to = Math.min(BANDS - 1, band + reach)
    count = 0
    for (let near = from; near <= to; near++) count += shows[near]
    if (count >= enough) break
  }
  const sums = [0, 0, 0]
  let [below, taken] = [0, 0]
  for (let tone = 0; tone < 256 * 4; tone += 4) {
    const here = [0, 0, 0, 0]
    for (let near = from; near <= to; near++) {
      for (let k = 0; k < 4; k++) here[k] += tones[near][tone + k]
    }
    if (here[0] === 0) continue
    // The share of these pixels that lies in the shadow's part of the order.
    const part = Math.min(below + here[0], count * SHADOW_TO) - Math.max(below, count * SHADOW_FROM)
    below += here[0]
    if (part <= 0) continue
    for (let channel = 0; channel < 3; channel++) sums[channel] += (here[channel + 1] / here[0]) * part
    taken += part
  }
  return sums.map(sum => sum / taken)
}

/** Each band's tone with its neighbours', so that no step shows where one reaches further than the next. */
function smooth(shadows: readonly number[][]): number[][] {
  return shadows.map((tone, band) => {
    const above = shadows[Math.max(0, band - 1)]
    const under = shadows[Math.min(BANDS - 1, band + 1)]
    return tone.map((value, channel) => (above[channel] + value * 2 + under[channel]) / 4)
  })
}
