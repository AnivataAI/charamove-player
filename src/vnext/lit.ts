// What light does to what a figure is made of. A drawing has its light already: what is told here is only by how much a
// surface that has turned is lighter or darker than it was drawn, as its cloth takes light, and within what the drawing
// itself has of the same garment. Where nothing has turned nothing changes.

import type { VnextManifest, VnextPart } from './format'
import type { Vec3 } from './math'
import { LIGHT } from './mesh'

/** How a kind of thing takes light, whoever wears it. */
export interface Takes {
  /** Over how much of a turn from the light its shade comes, to either side of its middle: little for a hard edge. */
  soft: number
  /** How much lighter the nap at its outline is. */
  nap: number
  /** How much of the way to the lightest the drawing has of it its gloss goes, over how much of a turn, and how far that is drawn out across its threads, 0…1. */
  gloss: number
  sharp: number
  threads: number
  /** How round each small piece of it is, as the package tells which way its pieces lean: 0 for what lies flat or is folds alone. */
  round: number
  /** Its shade goes by what is wider than this many millimetres, and by what stands out of that as a fold; what is narrower than a fold keeps so much of its own. */
  broad: number
  keeps: number
}

function takes(soft: number, broad: number, keeps: number, [gloss = 0, sharp = 0.1, threads = 0]: readonly number[] = [], nap = 0, round = 0): Takes {
  return { soft, nap, gloss, sharp, threads, round, broad, keeps }
}

/** By the names of fabric.ts, and what is not cloth. */
export const TAKES: Readonly<Record<string, Takes>> = {
  shirting_plain: takes(0.4, 28, 0.35),
  thin_cotton: takes(0.4, 24, 0.4),
  skirt_twill: takes(0.2, 32, 0.35, [], 0, 0.5),
  knit_fine: takes(0.55, 55, 0.1, [], 0.08),
  knit_rib: takes(0.5, 50, 0.15, [], 0.07),
  ribbon_satin: takes(0.28, 12, 0.7, [1, 0.07, 0.4], 0, 0.75),
  taffeta: takes(0.2, 14, 0.7, [0.8, 0.04], 0, 0.6),
  chiffon: takes(0.6, 20, 0.4),
  tulle: takes(0.6, 20, 0.4),
  denim: takes(0.4, 36, 0.3),
  trench_cotton: takes(0.4, 40, 0.25),
  coat_wool: takes(0.5, 55, 0.15, [], 0.04),
  leather: takes(0.26, 20, 0.6, [0.6, 0.04], 0, 0.45),
  kimono_silk: takes(0.26, 18, 0.5, [0.5, 0.08, 0.5], 0, 0.4),
  kimono_cotton: takes(0.4, 32, 0.35),
  hosiery_opaque: takes(0.5, 30, 0.3, [0.2, 0.14]),
  stretch_knit: takes(0.5, 40, 0.2, [], 0.02),
  lining: takes(0.35, 20, 0.5, [0.2, 0.14]),
  metal: takes(0.16, 8, 0.8, [1, 0.03], 0, 0.9),
  gem: takes(0.16, 8, 0.8, [1, 0.025], 0, 0.8),
  horn: takes(0.3, 8, 0.8, [0.4, 0.05], 0, 0.5),
}

/** One garment as the drawing has it lit, each against its own middle tone: the tone of its shade and of its light, and the darkest and the lightest there is of it. */
export interface VnextLitGarment {
  id: string
  /** Of TAKES. */
  kind: string
  /** How light its middle tone is, 0…1. */
  base: number
  dark: number
  light: number
  least: number
  most: number
  /** How dark its deepest fold is, no line and nothing on it counted: as `least`, that is of folds with a breadth of their own. */
  deepest?: number
  /** How red, green and blue go down with it. */
  tone: [number, number, number]
  /** Its own colour at its middle tone, 0…1 each. */
  color?: [number, number, number]
}

/** A line the drawing has where one garment lies on another, by the parts' names: its colour, how wide it is, and which of the two it is drawn on and how far from its edge, in drawing pixels. */
export interface VnextSeam { between: [string, string], color: [number, number, number], width: number, on: string, inside: number }

export interface VnextLight {
  /** Where the drawing's light comes from, in figure space, a unit long. */
  from: [number, number, number]
  garments?: VnextLitGarment[]
  /** Which of them each place of the atlas is of, half as fine as that: 0 where it is of none told, else its place in `garments` from 1 on, and MARK_SKIN on her skin. */
  marks?: { file: string, width: number, height: number }
  /** Which way each small piece leans, across in red and up in green from 0 for −1 to 255 for 1, a quarter as fine as the atlas. */
  shape?: { file: string, width: number, height: number }
  /** Of what garments lie one on the other, those with a line between them as she was drawn: where they have moved it is drawn on. */
  seams?: VnextSeam[]
  /** By the parts' names, the garments each is of, the one that most of it is first. */
  of?: Record<string, string[]>
}

/** What is no cloth and has an edge of its own. */
export const HARD: ReadonlySet<string> = new Set(['metal', 'gem', 'horn'])

export const MARK_SKIN = 255
/** As many garments as the card is told of, and how many numbers of each. */
export const MOST_LIT = 16
/** Of so many pairs of garments it is told what line the drawing has between them. */
export const MOST_SEAMS = 16
const NUMBERS = 16

/** Of what the drawing's light tone adds, so much is there for what merely faces the light: the rest is its painted folds. */
export const FACING = 0.4

/** What the card is told of the garments. */
export function litTable(garments: readonly VnextLitGarment[]): Float32Array {
  const table = new Float32Array(MOST_LIT * NUMBERS)
  garments.forEach(({ kind, base, dark, light, least, most, tone }, i) => {
    const { soft, nap, gloss, sharp, threads, round } = TAKES[kind]!
    table.set([
      1 - Math.min(1, dark), Math.max(0, light - 1) * FACING, least, most,
      ...tone, base,
      soft, nap, gloss * Math.max(0, most - 1), sharp,
      threads, round, Number(HARD.has(kind)), 0,
    ], i * NUMBERS)
  })
  return table
}

/** What the finish is told of each cloth to tell what a place on another is most like: its colour and how light that is, how it goes darker and how dark it is in shade, and the lightest there is of it and how dark its deepest fold is. Then 1 if it is metal or stone. All 0 for none. */
export const RAMP = 3
export function rampTable(garments: readonly VnextLitGarment[]): Float32Array {
  const table = new Float32Array(MOST_LIT * RAMP * 4)
  garments.forEach(({ kind, base, least, most, deepest = least, tone, color }, i) => {
    if (color) table.set([...color, base, ...tone, least, most, deepest, HARD.has(kind) ? 1 : 0], i * RAMP * 4)
  })
  return table
}

/** Which way the light falls on a part. A head is painted with its own for each way it turns; and skin, with the head on it, keeps to that, but for legs in a garment. */
export function lightFor({ light }: Pick<VnextManifest, 'light'>, { material, name }: Pick<VnextPart, 'material' | 'name'>): Readonly<Vec3> {
  return !light || material === 'hand' || material === 'head' || material === 'lock' || material === 'skin' && !light.of?.[name] ? LIGHT : light.from
}

/**
 * So many numbers of four a card has to take for what light does to each garment. WebGL2 promises 224, and the programs
 * that finish a picture with it need some 315.
 */
const UNIFORMS = 320
/** What a card that takes `uniforms` can be told of a package's light: at the least where it comes from. */
export function lightWithin(light: VnextLight | undefined, uniforms: number): VnextLight | undefined {
  return light?.garments && uniforms < UNIFORMS ? { from: light.from } : light
}

/** The garment most of a part is of, by its place in the list; −1 where none is told. */
export function garmentOf({ light }: Pick<VnextManifest, 'light'>, { name }: Pick<VnextPart, 'name'>): number {
  const id = light?.of?.[name]?.[0]
  return id === undefined ? -1 : light!.garments!.findIndex(g => g.id === id)
}

/** How all that a part is of takes light, the garment that most of it is first. */
export function takesOf({ light }: Pick<VnextManifest, 'light'>, { name }: Pick<VnextPart, 'name'>): Takes[] {
  return (light?.of?.[name] ?? []).map(id => TAKES[light!.garments!.find(g => g.id === id)!.kind]!)
}

/** A box with less of a vertex than this is left out for it: nothing is seen of that. */
const LEAST_SHARE = 0.04

/** From her chin to her ankles, or to her waist, in millimetres, for how large she is drawn where the package does not say. */
const TO_ANKLES = 1580
const TO_WAIST = 420
export function pixelsToMm({ drawing, landmarks, legs }: Pick<VnextManifest, 'drawing' | 'landmarks' | 'legs'>): number {
  return drawing.pixelsPerMm ?? (legs ? ((legs.bones[0].ankle[1] + legs.bones[1].ankle[1]) / 2 - landmarks.chin) / TO_ANKLES : (landmarks.waist - landmarks.chin) / TO_WAIST)
}

/** A fold is as wide as this share of what the shade of its cloth goes by; and it has to turn from the light by so much more than what lies round it to be one, and not a ripple. */
const FOLD = 0.36
const RIPPLE = 0.13
/** And so much more is made of the side of one in shade, and of the one in the light: few folds are drawn, but those plainly, and by their shade. */
const PLAINLY = [3.2, 1.5] as const

/** Boxes with points in them, and between which of them, by what shares, each of some places lies. */
function boxed(points: Float32Array, wide: number, places = points) {
  const key = (x: number, y: number, z: number) => `${x},${y},${z}`
  const boxes = new Map<string, number>()
  const box = new Uint32Array(points.length / 3)
  for (let v = 0; v < box.length; v++) {
    const own = key(Math.floor(points[v * 3]! / wide), Math.floor(points[v * 3 + 1]! / wide), Math.floor(points[v * 3 + 2]! / wide))
    const at = boxes.get(own) ?? boxes.size
    boxes.set(own, at)
    box[v] = at
  }
  const to = new Uint32Array(places.length / 3)
  const [from, shares]: [number[], number[]] = [[], []]
  for (let v = 0; v < to.length; v++) {
    const at = [0, 1, 2].map(c => places[v * 3 + c]! / wide - 0.5)
    const low = at.map(Math.floor)
    let all = 0
    const first = from.length
    for (let k = 0; k < 8; k++) {
      const side = [k & 1, k >> 1 & 1, k >> 2]
      const one = boxes.get(key(low[0]! + side[0]!, low[1]! + side[1]!, low[2]! + side[2]!))
      const share = side.reduce((by, s, c) => by * (s ? at[c]! - low[c]! : 1 - at[c]! + low[c]!), 1)
      if (one === undefined || share < LEAST_SHARE) continue
      from.push(one)
      shares.push(share)
      all += share
    }
    for (let k = first; k < shares.length; k++) shares[k]! /= all
    to[v] = from.length
  }
  return { count: boxes.size, box, to, from: Uint32Array.from(from), share: Float32Array.from(shares) }
}

/**
 * Has what light has changed on a surface go by its broad shape and its folds. A drawing gives thick cloth few and large
 * shades, however it is creased; so what has changed is told for boxes as wide as its cloth asks, and what boxes as wide as
 * a fold have besides only where it is more than a ripple. Between their middles it goes evenly from one to the next.
 * Where nothing has changed nothing does here.
 */
export class Broadly {
  private readonly fine: ReturnType<typeof boxed>
  /** The boxes wide apart, of the middles of the narrow ones. */
  private readonly wide: ReturnType<typeof boxed>
  private readonly many: Float32Array
  private readonly sum: Float32Array
  private readonly told: Float32Array
  private readonly sums: Float32Array
  private readonly manies: Float32Array

  /** `points` as drawn; `wide` in the same units. */
  constructor(points: Float32Array, wide: number, private readonly keeps: number) {
    this.fine = boxed(points, wide * FOLD)
    const { count, box } = this.fine
    this.many = new Float32Array(count)
    const middles = new Float32Array(count * 3)
    box.forEach((b, v) => {
      this.many[b]!++
      for (let c = 0; c < 3; c++) middles[b * 3 + c]! += points[v * 3 + c]!
    })
    for (let b = 0; b < count * 3; b++) middles[b]! /= this.many[Math.floor(b / 3)]!
    this.wide = boxed(middles, wide)
    this.sum = new Float32Array(count * 2)
    this.told = new Float32Array(count * 2)
    this.sums = new Float32Array(this.wide.count * 2)
    this.manies = new Float32Array(this.wide.count)
    this.wide.box.forEach((b, i) => this.manies[b]! += this.many[i]!)
  }

  /** `now` as it is told so, that was `rest` as drawn; and another with it, that costs little more so. */
  go(now: Float32Array, rest: Float32Array, other?: Float32Array, otherRest?: Float32Array): void {
    const { fine: { to, from, share }, keeps, told } = this
    const count = to.length
    if (!other || !otherRest) {
      this.mix(now, rest)
      for (let v = 0, k = 0; v < count; v++) {
        let by = 0
        for (const end = to[v]!; k < end; k++) by += told[from[k]!]! * share[k]!
        const was = rest[v]!
        now[v] = was + by + (now[v]! - was) * keeps
      }
      return
    }
    this.mixBoth(now, rest, other, otherRest)
    for (let v = 0, k = 0; v < count; v++) {
      let by = 0
      let byOther = 0
      for (const end = to[v]!; k < end; k++) {
        const at = from[k]! * 2
        const much = share[k]!
        by += told[at]! * much
        byOther += told[at + 1]! * much
      }
      const was = rest[v]!
      const wasOther = otherRest[v]!
      now[v] = was + by + (now[v]! - was) * keeps
      other[v] = wasOther + byOther + (other[v]! - wasOther) * keeps
    }
  }

  /** What each narrow box adds, less what is kept of its own. */
  private mix(now: Float32Array, rest: Float32Array): void {
    const { fine: { box }, wide, many, sum, sums, manies, told, keeps } = this
    sum.fill(0)
    sums.fill(0)
    for (let v = 0; v < box.length; v++) sum[box[v]!]! += now[v]! - rest[v]!
    for (let b = 0; b < many.length; b++) {
      sums[wide.box[b]!]! += sum[b]!
      sum[b]! /= many[b]!
    }
    for (let b = 0; b < manies.length; b++) sums[b]! /= manies[b]!
    for (let b = 0, k = 0; b < many.length; b++) {
      let broad = 0
      for (const end = wide.to[b]!; k < end; k++) broad += sums[wide.from[k]!]! * wide.share[k]!
      told[b] = broad + folded(sum[b]! - broad) - sum[b]! * keeps
    }
  }

  /** The same of two at once, that lie side by side in the arrays: most of the time goes into fetching. */
  private mixBoth(now: Float32Array, rest: Float32Array, other: Float32Array, otherRest: Float32Array): void {
    const { fine: { box }, wide, many, sum, sums, manies, told, keeps } = this
    sum.fill(0)
    sums.fill(0)
    for (let v = 0; v < box.length; v++) {
      const at = box[v]! * 2
      sum[at]! += now[v]! - rest[v]!
      sum[at + 1]! += other[v]! - otherRest[v]!
    }
    for (let b = 0; b < many.length; b++) {
      const at = wide.box[b]! * 2
      sums[at]! += sum[b * 2]!
      sums[at + 1]! += sum[b * 2 + 1]!
      sum[b * 2]! /= many[b]!
      sum[b * 2 + 1]! /= many[b]!
    }
    for (let b = 0; b < sums.length; b++) sums[b]! /= manies[b >> 1]!
    for (let b = 0, k = 0; b < many.length; b++) {
      let broad = 0
      let broadOther = 0
      for (const end = wide.to[b]!; k < end; k++) {
        const at = wide.from[k]! * 2
        const much = wide.share[k]!
        broad += sums[at]! * much
        broadOther += sums[at + 1]! * much
      }
      const own = sum[b * 2]!
      const ownOther = sum[b * 2 + 1]!
      told[b * 2] = broad + folded(own - broad) - own * keeps
      told[b * 2 + 1] = broadOther + folded(ownOther - broadOther) - ownOther * keeps
    }
  }
}

/** What is made of a fold. As a ripple grows into one it comes in from nothing. */
function folded(fold: number): number {
  return PLAINLY[fold < 0 ? 0 : 1] * fold * fold * fold / (fold * fold + RIPPLE * RIPPLE)
}
