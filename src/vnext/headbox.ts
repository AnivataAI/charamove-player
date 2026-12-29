// Where on its canvas a painted head is as it stands: the pictures of it need hold no more.

import type { StagedLayer } from './holding'
import { clamp } from './math'

/** How many pixels about what is drawn are taken with it: its edges are soft. */
const ABOUT = 3

/** A part of a canvas, from its left and top to its right and bottom. */
export type Box = [number, number, number, number]

/** What a layer covers as it has been moved, and as much more each way as `reach` of a glint on it. */
export function boxOf({ deformed, layerTransform: m, followers }: Pick<StagedLayer, 'deformed' | 'layerTransform' | 'followers'>, reach = 0): Box {
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  const [ax, ay, bx, by, cx, cy] = [m[0]!, m[1]!, m[3]!, m[4]!, m[6]!, m[7]!]
  for (let i = 0; i < deformed.length; i += 2) {
    const x = ax * deformed[i]! + bx * deformed[i + 1]! + cx
    const y = ay * deformed[i]! + by * deformed[i + 1]! + cy
    if (x < left) left = x
    if (x > right) right = x
    if (y < top) top = y
    if (y > bottom) bottom = y
  }
  const more = followers?.length ? reach : 0
  return [left - more, top - more, right + more, bottom + more]
}

/** What all of them cover together; of none, nothing. */
export function boxAbout(boxes: Iterable<Readonly<Box>>): Box {
  const all: Box = [Infinity, Infinity, -Infinity, -Infinity]
  for (const box of boxes) {
    for (let i = 0; i < 4; i++) all[i] = i < 2 ? Math.min(all[i]!, box[i]!) : Math.max(all[i]!, box[i]!)
  }
  return all
}

/** The whole pixels of a canvas that hold a box on it, and a few about it. */
export function pixelsOf([left, top, right, bottom]: Readonly<Box>, { width, height }: { width: number, height: number }): Box {
  return [clamp(Math.floor(left) - ABOUT, 0, width), clamp(Math.floor(top) - ABOUT, 0, height), clamp(Math.ceil(right) + ABOUT, 0, width), clamp(Math.ceil(bottom) + ABOUT, 0, height)]
}

/** By how much what is kept of a head's canvas grows at once, and the least that is kept about what is seen, in pixels: a moving head does not have it made anew each frame. */
const KEPT_STEP = 128
const KEPT_ABOUT = 16

/** From where on, and how much, of a canvas's pixels to keep one way: at least those from `from` to `to`; `now` as long as that does and is not much more. */
export function keptOf([low, high]: readonly [number, number], from: number, to: number, now: readonly [number, number]): readonly [number, number] {
  const first = clamp(Math.floor(from) - 2, low, high - 1)
  const last = clamp(Math.ceil(to) + 2, first + 1, high)
  const size = Math.min(high - low, Math.ceil((last - first + 2 * KEPT_ABOUT) / KEPT_STEP) * KEPT_STEP)
  if (now[0] <= first && now[0] + now[1] >= last && now[1] <= size + KEPT_STEP) return now
  return [clamp(Math.floor((first + last - size) / 2), low, high - size), size]
}
