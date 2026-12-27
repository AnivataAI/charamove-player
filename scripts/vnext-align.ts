// Finds where a head package of the other player lies in a vNext figure's drawing: both were cut from one picture, so a
// scale and a shift take one to the other. They are found from the two heads as painted, and checked place by place.

import type { Anime25DPlayback } from '../src/package/types'
import { headLayers } from '../src/vnext/head'

export interface Pixels { width: number, height: number, rgba: Uint8Array }

/** A premultiplied picture, 0…1 a channel, whose texel (0, 0) has its middle at (x, y). */
export interface Painted { x: number, y: number, width: number, height: number, texels: Float32Array }

export interface Place { scale: number, x: number, y: number }

export interface Alignment {
  place: Place
  /**
   * How far the two heads still lie apart, in drawing pixels, over the places that look alike: the middle one, and 19
   * in 20. `unlike` is the share of all `places` looked at that do not, wherever they are put: some, where the two were
   * painted over differently; most, where they are not of one picture.
   */
  error: { median: number, most: number, places: number, unlike: number }
}

/** What a head shows at rest: open eyes and a closed mouth. */
const SHOWN = new Set([null, undefined, 'eyeOpen', 'mouthClose'])
/** What a texel may cost at most, so that what one of the two alone has does not pull. */
const MOST_COST = 0.3
/** Places are alike that differ less than this. */
const ALIKE = MOST_COST / 2
/** A place checked for itself: its side, and how far about it is looked, in drawing pixels. */
const PLACE = 40
const LOOK = 3
/** The least mean change from texel to texel that tells where a place lies. */
const LEAST_DETAIL = 0.02

/** The part of an atlas a picture is in, its middle texels at whole numbers from (x, y). */
export function painted({ width, rgba }: Pixels, cut: { u: number, v: number, w: number, h: number }, x: number, y: number): Painted {
  const [w, h] = [Math.round(cut.w), Math.round(cut.h)]
  const texels = new Float32Array(w * h * 4)
  for (let i = 0; i < w * h; i++) {
    const at = ((Math.round(cut.v) + Math.floor(i / w)) * width + Math.round(cut.u) + i % w) * 4
    const alpha = rgba[at + 3]! / 255
    for (let c = 0; c < 3; c++) texels[i * 4 + c] = rgba[at + c]! / 255 * alpha
    texels[i * 4 + 3] = alpha
  }
  return { x, y, width: w, height: h, texels }
}

function sample({ x, y, width, height, texels }: Painted, atX: number, atY: number, out: Float64Array): void {
  const u = atX - x
  const v = atY - y
  const column = Math.floor(u)
  const row = Math.floor(v)
  out.fill(0)
  for (let k = 0; k < 4; k++) {
    const i = column + (k & 1)
    const j = row + (k >> 1)
    if (i < 0 || j < 0 || i >= width || j >= height) continue
    const share = (k & 1 ? u - column : 1 - u + column) * (k >> 1 ? v - row : 1 - v + row)
    for (let c = 0; c < 4; c++) out[c]! += texels[(j * width + i) * 4 + c]! * share
  }
}

/** The head at rest as the other player lays it, layer over layer, but for the layers behind the body. */
export function paintedHead(playback: Pick<Anime25DPlayback, 'layers'>, atlas: Pixels, behind: ReadonlySet<string>): Painted {
  const layers = headLayers(playback).filter(l => SHOWN.has(l.fade) && !behind.has(l.name))
  const x = Math.floor(Math.min(...layers.map(l => l.x)))
  const y = Math.floor(Math.min(...layers.map(l => l.y)))
  const width = Math.ceil(Math.max(...layers.map(l => l.x + l.w))) - x
  const height = Math.ceil(Math.max(...layers.map(l => l.y + l.h))) - y
  const texels = new Float32Array(width * height * 4)
  const over = new Float64Array(4)
  for (const layer of layers) {
    const cut = painted(atlas, { u: layer.atlas.x * atlas.width, v: layer.atlas.y * atlas.height, w: layer.atlas.w * atlas.width, h: layer.atlas.h * atlas.height }, 0, 0)
    const [across, down] = [cut.width / layer.w, cut.height / layer.h]
    for (let row = Math.floor(layer.y - y); row < Math.min(height, Math.ceil(layer.y + layer.h - y)); row++) {
      for (let column = Math.floor(layer.x - x); column < Math.min(width, Math.ceil(layer.x + layer.w - x)); column++) {
        sample(cut, (column + x + 0.5 - layer.x) * across - 0.5, (row + y + 0.5 - layer.y) * down - 0.5, over)
        const at = (row * width + column) * 4
        for (let c = 0; c < 4; c++) texels[at + c] = over[c]! + texels[at + c]! * (1 - over[3]!)
      }
    }
  }
  return { x: x + 0.5, y: y + 0.5, width, height, texels }
}

/** `size` texels each way averaged into each, so that reading one in `size` misses nothing. */
function softened(picture: Painted, size: number): Painted {
  let { texels } = picture
  const { width, height } = picture
  const reach = (size - 1) / 2
  const whole = Math.ceil(reach)
  const edge = whole === reach ? 1 : reach - whole + 1
  for (const step of [1, width]) {
    const out = new Float32Array(texels.length)
    const count = step === 1 ? width : height
    for (let i = 0; i < width * height; i++) {
      const along = step === 1 ? i % width : Math.floor(i / width)
      for (let k = -whole; k <= whole; k++) {
        if (along + k < 0 || along + k >= count) continue
        const share = (Math.abs(k) === whole ? edge : 1) / size
        for (let c = 0; c < 4; c++) out[i * 4 + c]! += texels[(i + k * step) * 4 + c]! * share
      }
    }
    texels = out
  }
  return { ...picture, texels }
}

/** The outline's box: left, top, right, bottom. */
function box({ x, y, width, height, texels }: Painted): [number, number, number, number] {
  const out: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < width * height; i++) {
    if (texels[i * 4 + 3]! < 0.5) continue
    const [px, py] = [x + i % width, y + Math.floor(i / width)]
    out[0] = Math.min(out[0], px)
    out[1] = Math.min(out[1], py)
    out[2] = Math.max(out[2], px)
    out[3] = Math.max(out[3], py)
  }
  return out
}

/** Where `head` lies in the drawing `target` is a cut of. Throws when one of the two shows nothing. */
export function align(head: Painted, target: Painted): Alignment {
  const own = box(head)
  const there = box(target)
  if (!own.every(Number.isFinite) || !there.every(Number.isFinite)) throw new Error('there is no head to align')
  const scale = Math.sqrt((there[2] - there[0]) * (there[3] - there[1]) / ((own[2] - own[0]) * (own[3] - own[1])))
  let place: Place = { scale, x: (there[0] + there[2] - scale * (own[0] + own[2])) / 2, y: (there[1] + there[3] - scale * (own[1] + own[3])) / 2 }
  const source = softened(head, Math.max(1, 1 / scale))
  const a = new Float64Array(4)

  // The head's own box in its texels, and a little round it.
  const rim = PLACE / 2
  const whole = [
    Math.max(0, Math.floor(there[0] - target.x) - rim),
    Math.max(0, Math.floor(there[1] - target.y) - rim),
    Math.min(target.width, Math.ceil(there[2] - target.x) + rim),
    Math.min(target.height, Math.ceil(there[3] - target.y) + rim),
  ]

  /** The mean difference over a part of the target, one texel in `stride` each way, `source` put `dx`, `dy` aside. */
  const cost = (p: Place, stride: number, [left, top, right, bottom] = whole, dx = 0, dy = 0) => {
    let sum = 0
    let count = 0
    for (let row = top!; row < bottom!; row += stride) {
      for (let column = left!; column < right!; column += stride) {
        sample(source, (target.x + column - p.x - dx) / p.scale, (target.y + row - p.y - dy) / p.scale, a)
        const at = (row * target.width + column) * 4
        let apart = 0
        for (let c = 0; c < 4; c++) apart += Math.abs(a[c]! - target.texels[at + c]!)
        sum += Math.min(MOST_COST, apart)
        count++
      }
    }
    return sum / count
  }

  const middle = [(own[0] + own[2]) / 2, (own[1] + own[3]) / 2] as const
  const span = own[3] - own[1]
  for (const [first, last, stride] of [[8, 1, 4], [1, 0.1, 2], [0.1, 0.01, 1]] as const) {
    let least = cost(place, stride)
    for (let step = first; step >= last;) {
      // A change of scale holds the head's middle where it is, and moves its ends by `step`.
      const grown = 2 * step / span
      const tried = [[step, 0, 0], [-step, 0, 0], [0, step, 0], [0, -step, 0], [0, 0, grown], [0, 0, -grown]].map(([x, y, s]): Place => ({ scale: place.scale + s!, x: place.x + x! - s! * middle[0], y: place.y + y! - s! * middle[1] }))
      const costs = tried.map(p => cost(p, stride))
      const best = Math.min(...costs)
      if (best < least) {
        least = best
        place = tried[costs.indexOf(best)]!
      }
      else {
        step /= 2
      }
    }
  }

  const apart: number[] = []
  let places = 0
  for (let top = whole[1]!; top + PLACE <= whole[3]!; top += PLACE) {
    for (let left = whole[0]!; left + PLACE <= whole[2]!; left += PLACE) {
      const part = [left, top, left + PLACE, top + PLACE]
      if (detail(target, part) < LEAST_DETAIL) continue
      let [x, y] = [0, 0]
      let least = cost(place, 2, part)
      for (let step = LOOK / 2; step >= 0.05; step /= 2) {
        for (const [dx, dy] of [[step, 0], [-step, 0], [0, step], [0, -step], [step, step], [-step, step], [step, -step], [-step, -step]] as const) {
          const tried = cost(place, 2, part, x + dx, y + dy)
          if (tried < least) [least, x, y] = [tried, x + dx, y + dy]
        }
      }
      places++
      if (least < ALIKE) apart.push(Math.hypot(x, y))
    }
  }
  if (places === 0) throw new Error('the figure’s head has nothing to align by')
  apart.sort((p, q) => p - q)
  return { place, error: { median: apart[apart.length >> 1] ?? Infinity, most: apart[Math.floor((apart.length - 1) * 0.95)] ?? Infinity, places, unlike: 1 - apart.length / places } }
}

/** The mean change from a texel to the next in a part, the lesser of across and down: a straight edge alone tells only half. */
function detail({ width, height, texels }: Painted, [left, top, right, bottom]: number[]): number {
  const sums = [0, 0]
  for (let row = top!; row < Math.min(bottom!, height - 1); row++) {
    for (let column = left!; column < Math.min(right!, width - 1); column++) {
      const at = (row * width + column) * 4
      for (let c = 0; c < 4; c++) {
        sums[0]! += Math.abs(texels[at + 4 + c]! - texels[at + c]!)
        sums[1]! += Math.abs(texels[at + width * 4 + c]! - texels[at + c]!)
      }
    }
  }
  return Math.min(...sums) / PLACE ** 2
}
