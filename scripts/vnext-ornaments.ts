// What of the pipeline's ornaments goes into a figure's package, and what then goes out of its painted head.
//
// The head's half takes what a figure has modelled of its head's ornaments off a painted head, which shows them too: finds the layers
// that draw them by their pixels, clears those, and closes what then shows through the hair. Told besides is what the
// player needs to hold a modelled one there: which layer drew it, and whether it hangs behind or hair lies over it.

import type { Anime25DPlayback, Anime25DPlaybackLayer } from '../src/package/types'
import type { VnextArmTip, VnextManifest, VnextOrnament, VnextOutline, VnextPart, VnextPicture } from '../src/vnext/format'
import type { GeometryWriter } from '../src/vnext/geometry'
import type { VnextHeadOrnament } from '../src/vnext/head'
import type { Lens } from '../src/vnext/lens'
import type { VnextSurface } from '../src/vnext/load'
import type { Pixels, Place } from './vnext-align'
import type { ArmTip } from './vnext-armtips'
import { isDeepStrictEqual } from 'node:util'
import { drawingOf } from '../src/package/drawing'
import { HAIR, headLayers, MOST_OVER } from '../src/vnext/head'
import { SHOWN } from './vnext-align'
import { tipsOnEars } from './vnext-armtips'
import { asDrawn, boxAbout, scraps, seenAt } from './vnext-asdrawn'

type Point = [number, number, number]

/** A part of the pipeline's scene that is worn on the head, as far as it is read here. */
export interface SceneOrnament {
  key: string
  shape?: string
  where?: string
  /** The key of the head's part it lies on. */
  ride?: string
  /** The key of the one it hangs on. */
  next?: string | null
  /** Numbers to a vertex: 6, or 8 for one that hangs or is of wire. */
  stride?: number
  seat?: { at: Point, out: Point, up: Point }
  box?: [number, number, number, number]
  joints?: Point[]
  mass?: number[]
  rad?: number[]
  /** 1 for a piece alike all round. */
  round?: number[]
  /** What of the hair is under each joint of one that lies on hair. */
  under?: { at: Point, out: Point }[] | null
  solid?: ({ on: 'head' | 'trunk', at: Point, r: Point } | Outline)[]
  /**
   * With `f` texels to a drawing pixel its place is in drawing pixels; without, it and the vertices' are in texels, however
   * fine. At 0, 0 and with an `f` of 1 it is a picture of its own, not cut from the drawing: the vertices tell places in it.
   */
  tex: { x: number, y: number, w: number, h: number, f?: number } | null
  /**
   * Of glasses: where in the drawing each is hinged; how much of it from there on comes before all of the hair; and the
   * layers of the rig's hair it goes under, before the others. And where its end was painted on the ear, the ear without
   * it, told as `window` is: `x` and `y` in the drawing, `f` texels to a pixel of that, opaque where the end is.
   */
  arms?: { x: number, front?: number, under?: string[], tip?: ArmImage, ear?: Point | null }[]
  /** Of glasses: degrees they are nodded with the head all the way up, and down. */
  nods?: [number, number]
  /** Rows of `tex` below which it is as the head turned aside has it. */
  asideRows?: number
  /** Where the hair leaves one that is half hidden in it to be seen: told as `tex` is, but always by the drawing. */
  window?: { x: number, y: number, w: number, h: number, f?: number }
}

/** A picture of the scene, its pixels at `a` in scene.bin. */
interface ArmImage { x: number, y: number, w: number, h: number, f?: number, a: number }

/** The trunk's outline as the pipeline tells it: `gap` for each piece at its middle and at its lower end. */
interface Outline { on: 'trunk', at: Point, top: number, step: number, rows: [number, number, number, number][], gap: [number, number][] }

/** Units of the drawing to a metre, where the scene does not say. */
const METRE = 1100

/** No picture is finer than this many texels to a drawing pixel. */
const FINEST = 4

/** Texels to a drawing pixel of a surface that does not say, from its first vertex: where it is seen against where it is painted from. */
function finenessOf([, y, z, , painted]: Float32Array, { center: [, cy], distance }: VnextManifest['drawing']): number {
  const near = distance / (distance - z!)
  // Both have a pixel's middle at whole numbers.
  return Math.min(FINEST, Math.max(1, Math.round((painted! + 0.5) / Math.max(1, (-y! - cy) * near + cy + 0.5))))
}

/** The rows of an outline that a thing hung from the first of `joints` may come to, wherever the head takes that. */
function within({ on, at, top, step, rows, gap }: Outline, joints: readonly Point[]): VnextOutline {
  const [[x, y, z]] = joints as [Point]
  const long = joints.slice(1).reduce((sum, joint, i) => sum + Math.hypot(...joint.map((v, c) => v - joints[i]![c]!)), 0)
  // Leaned all the way over, it is as much lower as it is beside the neck now.
  const lowest = y - long - Math.hypot(x - at[0], z - at[2])
  return { on, at, top, step, rows: rows.slice(0, Math.max(2, Math.ceil((at[1] + top - lowest) / step) + 1)), gaps: gap }
}

/** An ornament's fields and its numbers a vertex as the package has them, from its vertices in the scene; and where its picture is. */
export function ornamentOf(p: SceneOrnament, all: readonly SceneOrnament[], vertices: Float32Array, drawing: VnextManifest['drawing'], lens: Lens, metre: number | undefined, geometry: GeometryWriter, pack?: (image: ArmImage) => VnextPicture): { part: Pick<VnextPart, 'ornament' | 'positions' | 'drawn'>, place: (picture: VnextPicture) => VnextPicture } {
  const { stride = 6, tex, joints } = p
  const fine = tex!.f ?? finenessOf(vertices, drawing)
  const count = vertices.length / stride
  const high = ([x, y, z]: Point): Point => [x, lens.height(y, z), z]
  // It goes where the one it hangs on goes; one that is not there leaves it to hang by itself.
  const holder = all.find(each => each.key === p.next && each !== p)
  const seat = holder?.seat ?? p.seat
  if (!seat) throw new Error(`${p.key}: an ornament without a seat`)
  const column = (from: number[]) => Float32Array.from({ length: count * from.length }, (_, i) => vertices[Math.floor(i / from.length) * stride + from[i % from.length]!]!)
  const positions = column([0, 1, 2])
  for (let o = 0; o < positions.length; o += 3) positions[o + 1] = lens.height(positions[o + 1]!, positions[o + 2]!)
  // A drawing's pixels have their middles at whole numbers. Told in texels, those have; told with `f`, the pixels have their edges there.
  const at = (v: number) => tex!.f === undefined ? (v + 0.5) / fine - 0.5 : v - 0.5
  const drawn = column([3, 4, 4]).map(at)
  for (let v = 0; v < count; v++) drawn[v * 3 + 2] = joints ? vertices[v * stride + stride - 1]! : 0
  const sides = joints && column([5, 6])
  if (sides) {
    for (let v = 0; v < count; v++) sides[v * 2] = at(sides[v * 2]!)
  }
  const own = tex!.f === 1 && tex!.x === 0 && tex!.y === 0
  const place = tex!.f === undefined ? { x: tex!.x / fine, y: tex!.y / fine } : tex!
  const box = p.box ?? (own ? boxAbout(seenAt(positions, drawing)) : [place.x, place.y, place.x + tex!.w / fine, place.y + tex!.h / fine] as [number, number, number, number])
  const fronts: [number, number] = [0, 0]
  const unders: [string[] | null, string[] | null] = [null, null]
  const tips: [VnextArmTip | null, VnextArmTip | null] = [null, null]
  const rests: [Point | null, Point | null] = [null, null]
  const told = [false, false]
  for (const { x, front = 0, under, tip, ear } of p.arms ?? []) {
    if (front === 0 && !under && !tip && !ear) continue
    const side = (Math.sign(x - (box[0] + box[2]) / 2) + 1) / 2
    if (!(front >= 0 && front <= 1) || told[side] !== false) throw new Error(`${p.key}: the front of an arm at ${x}, ${front} of it, is of neither arm or not from 0 to 1`)
    told[side] = true
    fronts[side] = front
    unders[side] = under ?? null
    rests[side] = ear ?? null
    if (!tip || !pack) continue
    if (!(tip.f! > 0)) throw new Error(`${p.key}: the ear without the end of an arm, and not how fine`)
    // The atlas keeps the same object, to say later where in it the picture is.
    tips[side] = Object.assign(pack(tip), { fine: tip.f! })
  }
  if (p.asideRows !== undefined && !own) throw new Error(`${p.key}: how it looks once turned, in a picture that is not its own`)
  const ornament: VnextOrnament = {
    key: p.key,
    seat: { at: high(seat.at), out: seat.out, up: seat.up },
    ...(holder && { from: holder.key }),
    ...((holder ?? p).ride === 'hairback' && { onBackHair: true }),
    ...(p.where === 'ear' && { onEar: true }),
    ...(p.shape === 'ring' && p.where !== 'ear' && { goesRound: true }),
    box,
    fine,
    ...(own && { ownPicture: true }),
    ...(fronts.some(share => share > 0) && { armFronts: fronts }),
    ...(unders.some(Boolean) && { armsUnder: unders }),
    ...(tips.some(Boolean) && { armTips: tips }),
    ...(p.arms?.some(({ ear }) => ear !== undefined) && { armRests: rests }),
    ...(p.nods && { nods: p.nods.map(nod => nod * Math.PI / 180) as [number, number] }),
    ...(p.asideRows !== undefined && { turned: p.asideRows }),
    ...(p.window?.f !== undefined && p.window.f !== fine && { windowFine: p.window.f }),
    ...(joints && {
      swing: {
        joints: joints.map(high),
        masses: p.mass!,
        radii: p.rad!,
        metre: metre ?? METRE,
        solids: (p.solid ?? []).map(solid => 'rows' in solid ? within(solid, joints) : { on: solid.on, at: high(solid.at), radii: solid.r }),
        // Where it is not told what hair is under it, that is the plane it is fixed on.
        ...(p.where === 'hair' && { lies: joints.map((_, i) => p.under?.[i] ?? { at: joints[0]!, out: seat.out }).map(({ at, out }) => ({ at: high(at), out })) }),
        ...(p.round?.some(Boolean) && { round: p.round.map(Boolean) }),
      },
      sides: geometry.floats(sides!, 2),
    }),
  }
  return {
    part: { ornament, positions: geometry.floats(positions, 3), drawn: geometry.floats(drawn, 3) },
    place: picture => tex!.f === undefined ? { ...picture, x: picture.x / fine, y: picture.y / fine } : picture,
  }
}

/** The ornaments of a packed figure as its atlas shows them, each with all of its parts. */
export function ornamentPictures({ parts, drawing }: VnextManifest, atlas: Pixels, surfaces: () => readonly VnextSurface[]): OrnamentPicture[] {
  const { center: [cx, cy], distance, offsetX } = drawing
  const all = parts.flatMap(({ ornament, picture }, i) => {
    if (!ornament || !picture) return []
    if (!ornament.ownPicture) return [{ ...ornament, picture, from: atlas }]
    // It is not a part of the drawing, so what is looked for is what the surface looks like there.
    const shown = asDrawn(surfaces()[i]!, drawing, atlas, ornament.box, FINEST)
    return [{ ...ornament, fine: FINEST, picture: { x: ornament.box[0], y: ornament.box[1], w: shown.width, h: shown.height, u: 0, v: 0 }, from: shown }]
  })
  return [...new Set(all.map(({ key }) => key))].map((key) => {
    const its = all.filter(each => each.key === key)
    const [x0, y0] = [0, 1].map(i => Math.min(...its.map(({ box }) => box[i]!))) as [number, number]
    const [x1, y1] = [2, 3].map(i => Math.max(...its.map(({ box }) => box[i]!))) as [number, number]
    const fine = Math.max(...its.map(each => each.fine))
    const [width, height] = [Math.round((x1 - x0) * fine), Math.round((y1 - y0) * fine)]
    const rgba = new Uint8Array(width * height * 4)
    for (const { box, picture, fine: own, from: { width: across, rgba: texels } } of its) {
      for (let v = 0; v < height; v++) {
        for (let u = 0; u < width; u++) {
          const [x, y] = [x0 + (u + 0.5) / fine, y0 + (v + 0.5) / fine]
          if (x < box[0] || y < box[1] || x >= box[2] || y >= box[3]) continue
          const [column, row] = [Math.floor((x - picture.x) * own), Math.floor((y - picture.y) * own)]
          if (column < 0 || row < 0 || column >= picture.w || row >= picture.h) continue
          const from = ((picture.v + row) * across + picture.u + column) * 4
          const to = (v * width + u) * 4
          if (texels[from + 3]! > rgba[to + 3]!) rgba.set(texels.subarray(from, from + 4), to)
        }
      }
    }
    const ends: { least: number, at: [number, number] }[] = [0, 1, 2, 3].map(() => ({ least: Infinity, at: [0, 0] }))
    for (let i = 0; i < width * height; i++) {
      if (rgba[i * 4 + 3]! < OPAQUE) continue
      const at: [number, number] = [x0 + (i % width + 0.5) / fine - 0.5, y0 + (Math.floor(i / width) + 0.5) / fine - 0.5]
      ends.forEach((end, k) => {
        const off = [at[0], -at[0], at[1], -at[1]][k]!
        if (off < end.least) Object.assign(end, { least: off, at })
      })
    }
    const { seat: { at: [x, y, z] }, swing } = its[0]!
    const armsUnder = [0, 1].map((side) => {
      const lists = its.flatMap(each => each.armsUnder?.[side] ? [each.armsUnder[side]] : [])
      if (new Set(lists.map(asList)).size > 1) throw new Error(`${key}: its parts say different things of the hair one arm goes under`)
      return lists[0] ?? null
    }) as [string[] | null, string[] | null]
    const armTips = [0, 1].map((side) => {
      const tips = its.flatMap(each => each.armTips?.[side] ? [each.armTips[side]] : [])
      const [tip, ...more] = tips.map(tip => ({ x: tip.x, y: tip.y, fine: tip.fine, pixels: cutOut(atlas, tip) }))
      if (more.some(other => !isDeepStrictEqual(other, tip))) throw new Error(`${key}: its parts say different things of the ear without the end of one arm`)
      return tip ?? null
    }) as [ArmTip | null, ArmTip | null]
    const rests = its.find(each => each.armRests)?.armRests?.map(rest => rest && [rest[0], rest[1]]) as OrnamentPicture['armRests']
    const near = distance / (distance - z)
    const seat: [number, number] = [(x - cx) * near + cx - offsetX, (-y - cy) * near + cy]
    // A stiff one is held by its ends too: what it was painted on may not go quite as one.
    return { key, box: [x0, y0, x1, y1], pixels: { width, height, rgba }, at: [seat, ...(swing ? [] : ends.filter(end => end.least < Infinity).map(end => end.at))], ...(its.some(({ onEar }) => onEar) && { onEar: true }), ...(armsUnder.some(Boolean) && { armsUnder }), ...(armTips.some(Boolean) && { armTips }), ...(rests?.some(Boolean) && { armRests: rests }) }
  })
}

function cutOut(atlas: Pixels, { u, v, w, h }: VnextPicture): Pixels {
  const rgba = new Uint8Array(w * h * 4)
  for (let row = 0; row < h; row++) rgba.set(atlas.rgba.subarray(((v + row) * atlas.width + u) * 4, ((v + row) * atlas.width + u + w) * 4), row * w * 4)
  return { width: w, height: h, rgba }
}

/** One ornament as it was cut out of the drawing. */
export interface OrnamentPicture {
  key: string
  /** Where it lies in the drawing: left, top, right, bottom. */
  box: [number, number, number, number]
  /** Straight colours, any whole number of texels to a drawing pixel. */
  pixels: Pixels
  /** Points of the drawing it is held by, the first where it is fixed. */
  at: [number, number][]
  /** It is worn on an ear. */
  onEar?: boolean
  /** The layers of hair its arms go under (format.ts). */
  armsUnder?: [string[] | null, string[] | null]
  /** The ear without the end of the left arm, and of the right one. */
  armTips?: [ArmTip | null, ArmTip | null]
  /** Where in the drawing its left arm lies on an ear, and its right one. */
  armRests?: [[number, number] | null, [number, number] | null]
}

export interface TakenOff {
  atlas: Pixels
  ornaments: VnextHeadOrnament[]
  /** The layers nothing else is in: they are not shown, and keep their picture. */
  hidden: string[]
  /** For each ornament, the share of it each layer that drew it shows, and how many places were filled where it had been. */
  report: string[]
}

/** Alpha from which a texel is there, and from which it is opaque. */
const THERE = 40
const OPAQUE = 200
/** Two colours are one that differ by no more than this in every channel: the two pictures were cut and scaled apart. */
const SAME = 40
/**
 * A layer draws an ornament if it shows this much of it: less for one that has only ornaments, whose rest another layer
 * may have, and more for hair where such a one shows it already, since hair may be of an ornament's colour.
 */
const DRAWS = { worn: 0.08, alone: 0.35, too: 0.55 }
/** Once some layer draws it, one that has only ornaments and this much of it of that one goes with it, however little it is: a scrap of a clasp may have a layer to itself. */
const MOSTLY = 0.5
/** How far round an ornament its soft edge is taken with it, in drawing pixels. */
const RIM = 3.5
/** A layer with less than this much left of it is not drawn at all. */
const LEFT_OVER = 0.03
/** How far off hair is looked for round a hole, in drawing pixels, and in how many of eight directions it is to be. */
const LOOK = 45
const ROUND = 6
/** Hair no wider than this, in drawing pixels, is a loose strand and is the edge of no hole. */
const STRAND = 5
/** Looked for at this many places to a drawing pixel. */
const GRID = 2
/** How far two layers of hair that go on under an ornament lie over each other where they meet, in drawing pixels. */
const LAPPED = 2
/** An ornament lies under hair that covers this much of it and what is right beside it. */
const UNDER = 0.02
/** Rounds in which a hole's edge is evened out. */
const SMOOTHED = 8
/** Rounds in which a hole's colours are evened out, and by how much more than the mean about it each is moved. */
const EVENED = 300
const EAGER = 1.8

const WORN = /headwear|earwear|eyewear/

/** A layer's own part of the atlas in whole texels, and texels to a unit of the canvas. */
interface Cut { left: number, top: number, width: number, height: number, across: number, down: number }

function cutOf(layer: Anime25DPlaybackLayer, atlas: Pixels): Cut {
  const [left, top] = [Math.round(layer.atlas.x * atlas.width), Math.round(layer.atlas.y * atlas.height)]
  const [width, height] = [Math.round(layer.atlas.w * atlas.width), Math.round(layer.atlas.h * atlas.height)]
  return { left, top, width, height, across: width / layer.w, down: height / layer.h }
}

/** The texel of a layer at a point of the canvas, as an offset into the atlas; −1 outside of it. */
function texelAt(layer: Anime25DPlaybackLayer, cut: Cut, atlas: Pixels, x: number, y: number): number {
  const u = Math.floor((x - layer.x) * cut.across)
  const v = Math.floor((y - layer.y) * cut.down)
  return u < 0 || v < 0 || u >= cut.width || v >= cut.height ? -1 : ((cut.top + v) * atlas.width + cut.left + u) * 4
}

/** Calls `each` for the layer's texels in a part of the drawing, with their place there. */
function overTexels(layer: Anime25DPlaybackLayer, cut: Cut, atlas: Pixels, place: Place, [x0, y0, x1, y1]: readonly number[], each: (at: number, x: number, y: number) => void): void {
  const column = (x: number) => ((x - place.x) / place.scale - layer.x) * cut.across
  const row = (y: number) => ((y - place.y) / place.scale - layer.y) * cut.down
  for (let v = Math.max(0, Math.floor(row(y0!))); v < Math.min(cut.height, Math.ceil(row(y1!))); v++) {
    for (let u = Math.max(0, Math.floor(column(x0!))); u < Math.min(cut.width, Math.ceil(column(x1!))); u++) {
      each(((cut.top + v) * atlas.width + cut.left + u) * 4, (layer.x + (u + 0.5) / cut.across) * place.scale + place.x, (layer.y + (v + 0.5) / cut.down) * place.scale + place.y)
    }
  }
}

/** The same picture with a rim round it: 1 where the ornament is or is near. */
function withRim({ box, pixels }: OrnamentPicture): (x: number, y: number) => boolean {
  const fine = pixels.width / (box[2] - box[0])
  const pad = Math.ceil(RIM * fine)
  const width = pixels.width + 2 * pad
  const height = pixels.height + 2 * pad
  const near = new Uint8Array(width * height)
  for (let i = 0; i < pixels.width * pixels.height; i++) {
    if (pixels.rgba[i * 4 + 3]! < THERE) continue
    const x = i % pixels.width + pad
    const y = Math.floor(i / pixels.width) + pad
    for (let j = -pad; j <= pad; j++) {
      for (let k = -pad; k <= pad; k++) {
        if (j * j + k * k <= pad * pad) near[(y + j) * width + x + k] = 1
      }
    }
  }
  return (x, y) => {
    const u = Math.floor((x - box[0] + 0.5) * fine) + pad
    const v = Math.floor((y - box[1] + 0.5) * fine) + pad
    return u >= 0 && v >= 0 && u < width && v < height && near[v * width + u] === 1
  }
}

const differs = (a: Uint8Array, i: number, b: Uint8Array, j: number) => Math.max(Math.abs(a[i]! - b[j]!), Math.abs(a[i + 1]! - b[j + 1]!), Math.abs(a[i + 2]! - b[j + 2]!))

type Solid = (x: number, y: number) => boolean

/** How far off `solid` is met from a place in each of eight directions it is met in, where it goes on for `deep`. */
function met(solid: Solid, x: number, y: number, deep = 0): number[] {
  const steps = Array.from({ length: Math.ceil(deep) + 1 }, (_, i) => Math.min(i, deep))
  return Array.from({ length: 8 }, (_, d) => {
    const [dx, dy] = [Math.cos(d * Math.PI / 4), Math.sin(d * Math.PI / 4)]
    for (let r = 1; r <= LOOK; r += 1.5) {
      if (steps.every(step => solid(x + dx * (r + step), y + dy * (r + step)))) return r
    }
    return Infinity
  }).filter(r => r < Infinity)
}

/** Whether `solid` is met in most directions from a place: a hole in it, and not a place beside it, where a loose strand goes by. */
const enclosed = (solid: Solid, x: number, y: number, round = ROUND) => met(solid, x, y, STRAND).length >= round

const nearest = (solid: Solid, x: number, y: number) => Math.min(...met(solid, x, y))

/** What tells one list of layers from another. */
const asList = (names: Iterable<string>) => JSON.stringify([...new Set(names)].sort())

/**
 * Leaves the ornaments no more than `most` different lists of hair over them, with those in `stay`: the two that differ in the least hair that
 * is seen over them are made one, of what both have, until there are.
 */
function fewer(lists: Map<string, number>[], most: number, stay: ReadonlySet<string>): number {
  let lost = 0
  for (;;) {
    const kinds = [...new Map(lists.filter(({ size }) => size > 0).map(list => [asList(list.keys()), list.keys().toArray()])).values()]
    const drawn = (of: Iterable<string>[]) => new Set([...of.map(asList), ...stay]).size
    const now = drawn(kinds)
    if (now <= most) return lost
    const pairs = kinds.flatMap((a, i) => (kinds.length > 1 ? kinds.slice(i + 1) : [[]]).map((b: string[]) => {
      const kept = new Set(a.filter(name => b.includes(name)))
      const of = lists.filter(list => [a, b].some(kind => kind.length === list.size && kind.every(name => list.has(name))))
      const cost = of.reduce((sum, list) => sum + [...list].reduce((all, [name, seen]) => all + (kept.has(name) ? 0 : seen), 0), 0)
      // One of those that stay is drawn all the same, so that making less of it may spare nothing.
      const spares = drawn([...kinds.filter(kind => kind !== a && kind !== b), ...(kept.size > 0 ? [kept] : [])]) < now
      return { kept, of, cost: spares ? cost : Infinity, loses: cost }
    }))
    const { kept, of, loses } = pairs.reduce((best, pair) => pair.cost < best.cost ? pair : best)
    lost += loses
    for (const list of of) {
      for (const name of [...list.keys()]) {
        if (!kept.has(name)) list.delete(name)
      }
    }
  }
}

/** Of the texels in `free` those that are to be filled: `holes`, but each as most of what is about it is, so that they have a smooth edge and no specks. */
function smooth(atlas: Pixels, cut: Cut, free: ReadonlySet<number>, holes: ReadonlySet<number>): Set<number> {
  const { rgba, width } = atlas
  let now = new Set(holes)
  for (let round = 0; round < SMOOTHED; round++) {
    const next = new Set<number>()
    for (const at of free) {
      const [column, line] = [at / 4 % width - cut.left, Math.floor(at / 4 / width) - cut.top]
      let [there, all] = [0, 0]
      for (let v = Math.max(0, line - 2); v <= Math.min(cut.height - 1, line + 2); v++) {
        for (let u = Math.max(0, column - 2); u <= Math.min(cut.width - 1, column + 2); u++) {
          const other = ((cut.top + v) * width + cut.left + u) * 4
          all++
          there += Number(now.has(other) || (!free.has(other) && rgba[other + 3]! >= OPAQUE))
        }
      }
      if (there * 2 > all) next.add(at)
    }
    now = next
  }
  return now
}

/**
 * Gives the texels of a layer in `holes` (offsets into the atlas) colours that go evenly from one edge to the other,
 * and makes them opaque.
 */
function fill(atlas: Pixels, cut: Cut, holes: ReadonlySet<number>): void {
  const { rgba, width } = atlas
  const row = width * 4
  const inside = (at: number) => {
    const column = at / 4 % width
    const line = Math.floor(at / row)
    return column >= cut.left && column < cut.left + cut.width && line >= cut.top && line < cut.top + cut.height
  }
  const about = (at: number) => [at - 4, at + 4, at - row, at + row].filter(inside)
  const places = [...holes]
  const index = new Map(places.map((at, i) => [at, i]))
  const beside = places.map(about)
  const colors = new Float64Array(places.length * 3)
  const known = new Uint8Array(places.length)
  // Outward in first, so that the evening out begins near where it ends.
  for (let open = places.map((_, i) => i); open.length > 0;) {
    const done = open.flatMap((i) => {
      const near = beside[i]!.flatMap((at) => {
        const k = index.get(at)
        if (k !== undefined) return known[k] ? [[colors[k * 3]!, colors[k * 3 + 1]!, colors[k * 3 + 2]!]] : []
        return rgba[at + 3]! >= OPAQUE ? [[rgba[at]!, rgba[at + 1]!, rgba[at + 2]!]] : []
      })
      return near.length > 0 ? [[i, [0, 1, 2].map(c => near.reduce((sum, color) => sum + color[c]!, 0) / near.length)] as const] : []
    })
    if (done.length === 0) break
    for (const [i, color] of done) {
      colors.set(color, i * 3)
      known[i] = 1
    }
    open = open.filter(i => !known[i])
  }
  for (let round = 0; round < EVENED; round++) {
    places.forEach((_, i) => {
      if (!known[i]) return
      const near = beside[i]!.flatMap((at) => {
        const k = index.get(at)
        if (k !== undefined) return known[k] ? [[colors, k * 3] as const] : []
        return rgba[at + 3]! >= OPAQUE ? [[rgba, at] as const] : []
      })
      if (near.length === 0) return
      for (let c = 0; c < 3; c++) {
        const mean = near.reduce((sum, [from, at]) => sum + from[at + c]!, 0) / near.length
        colors[i * 3 + c]! += (mean - colors[i * 3 + c]!) * EAGER
      }
    })
  }
  places.forEach((at, i) => {
    if (known[i]) rgba.set([Math.round(colors[i * 3]!), Math.round(colors[i * 3 + 1]!), Math.round(colors[i * 3 + 2]!), 255], at)
  })
}

/** The whites of both eyes, the left one in the picture first, with their middles, if those lie in a part of the canvas: what is worn there is worn before the eyes. */
function eyesBehind({ layers }: Pick<Anime25DPlayback, 'layers'>, [x0, y0, x1, y1]: readonly number[]): { name: string, at: [number, number] }[] | null {
  const eyes = ['L', 'R'].flatMap(side => layers.find(({ group, role, side: its }) => group === 'head' && role === 'eyewhite' && its === side) ?? [])
    .map(({ name, x, y, w, h }) => ({ name, at: [x + w / 2, y + h / 2] as [number, number] }))
    .filter(({ at: [x, y] }) => x >= x0! && x <= x1! && y >= y0! && y <= y1!)
  return eyes.length === 2 ? eyes.sort((a, b) => a.at[0] - b.at[0]) : null
}

/** What is worn on an ear is fixed no further from it than this, in widths of the face. */
const ON_EAR = 0.15

/** The ear a point of the canvas is on, or the nearest one to it by what is drawn of each; null with none so near. */
function earAt(layers: readonly { layer: Anime25DPlaybackLayer, cut: Cut }[], { rgba, width }: Pixels, x: number, y: number): string | null {
  let ear: string | null = null
  let least = ON_EAR * (layers.find(({ layer }) => layer.role === 'face')?.layer.w ?? 0)
  for (const { layer, cut } of layers) {
    if (layer.role !== 'ears') continue
    for (let v = 0; v < cut.height; v++) {
      for (let u = 0; u < cut.width; u++) {
        if (rgba[((cut.top + v) * width + cut.left + u) * 4 + 3]! < OPAQUE) continue
        const off = Math.hypot(layer.x + (u + 0.5) / cut.across - x, layer.y + (v + 0.5) / cut.down - y)
        if (off < least) [ear, least] = [layer.name, off]
      }
    }
  }
  return ear
}

/** Of an ear not hidden by the face, this much is to be seen past the hair for that to be tucked behind it. */
const TUCKED = 0.5

/**
 * Which arms of glasses, the left one in the picture first, go before the hair: those to an ear that is seen, since the
 * hair by it goes under them. `hair` and `ear` tell where the two are to be seen on the canvas.
 */
function armsBefore({ layers }: Pick<Anime25DPlayback, 'layers'>, middle: number, seen: (ear: Anime25DPlaybackLayer) => { all: number, free: number }): [boolean, boolean] {
  const face = layers.findIndex(({ group, role }) => group === 'head' && role === 'face')
  const ears = layers.slice(0, Math.max(0, face)).filter(({ group, role }) => group === 'head' && role === 'ears')
  return [-1, 1].map((side) => {
    const its = ears.filter(({ x, w }) => (x + w / 2 - middle) * side > 0).map(seen)
    const [all, free] = [its.reduce((sum, ear) => sum + ear.all, 0), its.reduce((sum, ear) => sum + ear.free, 0)]
    return all > 0 && free >= all * TUCKED
  }) as [boolean, boolean]
}

export function takeOff(playback: Pick<Anime25DPlayback, 'layers'>, source: Pixels, place: Place, back: readonly string[], ornaments: readonly OrnamentPicture[]): TakenOff {
  const atlas: Pixels = { ...source, rgba: source.rgba.slice() }
  const { rgba } = atlas
  const layers = headLayers(playback).filter(layer => SHOWN.has(layer.fade)).map(layer => ({ layer, cut: cutOf(layer, atlas) }))
  const canvas = (x: number, y: number) => [(x - place.x) / place.scale, (y - place.y) / place.scale] as const
  /** Whether some of these layers is opaque at a place in or about a part of the drawing, as they now are. */
  const solid = (among: typeof layers, [x0, y0, x1, y1]: readonly number[]) => {
    const [left, top] = [x0! - LOOK - 1, y0! - LOOK - 1]
    const width = Math.ceil((x1! - x0! + 2 * LOOK + 2) * GRID)
    const height = Math.ceil((y1! - y0! + 2 * LOOK + 2) * GRID)
    const there = new Uint8Array(width * height)
    for (const { layer, cut } of among) {
      for (let i = 0; i < there.length; i++) {
        const at = texelAt(layer, cut, atlas, ...canvas(left + (i % width + 0.5) / GRID, top + (Math.floor(i / width) + 0.5) / GRID))
        if (at >= 0 && rgba[at + 3]! >= OPAQUE) there[i] = 1
      }
    }
    return (x: number, y: number) => {
      const u = Math.floor((x - left) * GRID)
      const v = Math.floor((y - top) * GRID)
      return u >= 0 && v >= 0 && u < width && v < height && there[v * width + u] === 1
    }
  }
  const opaqueIn = (cut: Cut, least = THERE) => {
    let sum = 0
    for (let v = 0; v < cut.height; v++) {
      for (let u = 0; u < cut.width; u++) sum += Number(rgba[((cut.top + v) * atlas.width + cut.left + u) * 4 + 3]! >= least)
    }
    return sum
  }
  const before = new Map(layers.filter(({ layer }) => WORN.test(layer.role)).map(({ layer, cut }) => [layer, opaqueIn(cut)]))
  const report: string[] = []
  const held: VnextHeadOrnament[] = []
  const overs: Map<string, number>[] = []
  /** The texels each took out of what is worn. */
  const taken: [Cut, Set<number>][] = []

  for (const ornament of ornaments) {
    const { key, pixels, box } = ornament
    const fine = pixels.width / (box[2] - box[0])
    let area = 0
    const shown = new Map(layers.map(each => [each, 0]))
    for (let i = 0; i < pixels.width * pixels.height; i++) {
      if (pixels.rgba[i * 4 + 3]! < OPAQUE) continue
      area++
      const [x, y] = canvas(box[0] + (i % pixels.width + 0.5) / fine - 0.5, box[1] + (Math.floor(i / pixels.width) + 0.5) / fine - 0.5)
      for (const [each, sum] of shown) {
        const at = texelAt(each.layer, each.cut, atlas, x, y)
        if (at >= 0 && rgba[at + 3]! >= OPAQUE && differs(rgba, at, pixels.rgba, i * 4) <= SAME) shown.set(each, sum + 1)
      }
    }
    const shares = [...shown].map(([each, sum]) => ({ ...each, share: sum / Math.max(1, area) }))
    const texels = (fine * place.scale) ** 2
    const mostly = ({ cut, share }: typeof shares[number]) => share * area * cut.across * cut.down >= texels * opaqueIn(cut, OPAQUE) * MOSTLY
    const worn = shares.filter(({ layer, share }) => WORN.test(layer.role) && share >= DRAWS.worn)
    const drawing = shares.filter(each => worn.includes(each) || (!WORN.test(each.layer.role) && each.share >= (worn.length > 0 ? DRAWS.too : DRAWS.alone)))
    if (drawing.length === 0) {
      report.push(`${key}: no layer of the head shows it, so it is not held there`)
      continue
    }
    const scrap = shares.filter(each => WORN.test(each.layer.role) && each.share > 0 && !drawing.includes(each) && mostly(each))
    const own = drawing.toSorted((a, b) => Number(WORN.test(b.layer.role)) - Number(WORN.test(a.layer.role)) || b.share - a.share)[0]!
    const behind = back.includes(own.layer.name)
    // Hair drawn after it covers it wherever the two meet; what lay under the hair may have been left out of its picture, which ends beside the hair then.
    const later = layers.slice(layers.findIndex(({ layer }) => layer === own.layer) + 1).filter(({ layer }) => !behind && HAIR.test(layer.role) && !drawing.some(each => each.layer === layer))
    const near = withRim(ornament)
    const reach = [box[0] - RIM - 1, box[1] - RIM - 1, box[2] + RIM + 1, box[3] + RIM + 1]
    const covers = (over: Solid) => {
      let covered = 0
      for (let y = Math.floor(reach[1]!); y < reach[3]!; y++) {
        for (let x = Math.floor(reach[0]!); x < reach[2]!; x++) covered += Number(near(x, y) && over(x, y))
      }
      return covered
    }
    const under = covers(solid(later, reach)) * fine * fine >= area * UNDER
    overs.push(new Map(under ? later.map(each => [each.layer.name, covers(solid([each], reach))]) : []))
    let filled = 0
    for (const { layer, cut } of [...drawing, ...scrap]) {
      const gone = new Set<number>()
      overTexels(layer, cut, atlas, place, reach, (at, x, y) => {
        if (rgba[at + 3]! > 0 && near(x, y)) gone.add(at)
      })
      for (const at of gone) rgba[at + 3] = 0
      if (WORN.test(layer.role)) {
        taken.push([cut, gone])
        continue
      }
      // It was painted into the hair: the hair goes on under it, but not past its own edge.
      const holes = new Set<number>()
      const hair = solid([{ layer, cut }], reach)
      overTexels(layer, cut, atlas, place, reach, (at, x, y) => {
        if (gone.has(at) && enclosed(hair, x, y)) holes.add(at)
      })
      const whole = smooth(atlas, cut, gone, holes)
      fill(atlas, cut, whole)
      filled += whole.size
    }
    // What nothing is behind now is a hole if there is hair about it. One worn on the front hair, with that all about it, had
    // it under it too: the face that is painted on behind, and the hair behind the face, are not to show there.
    const cutTo = drawingOf(playback as Anime25DPlayback)?.clips?.flatMap(({ layers, inside }) => inside ? layers : []) // Which show only where those are.
    const all = solid(layers.filter(({ layer }) => !cutTo?.includes(layer.name)), reach)
    const strands = layers.filter(({ layer }) => HAIR.test(layer.role))
    const faces = layers.filter(({ layer }) => layer.role === 'face')
    const front = strands.filter(each => layers.indexOf(each) > layers.indexOf(faces.at(-1)!))
    const [hair, fringe, skin] = [strands, front, faces].map(among => solid(among, reach)) as [Solid, Solid, Solid]
    const onHair = /headwear/.test(own.layer.role) && !behind
    const open = (x: number, y: number) => {
      if (!near(x, y)) return null
      if (!all(x, y)) return enclosed(hair, x, y) ? strands : null
      return onHair && skin(x, y) && !fringe(x, y) && enclosed(fringe, x, y, 8) ? front : null
    }
    // Each of the layers there goes on to where it meets the next.
    const each = new Map(strands.map(one => [one, { one: solid([one], reach), free: new Set<number>(), holes: new Set<number>() }]))
    for (const [{ layer, cut }, { one, free, holes }] of each) {
      overTexels(layer, cut, atlas, place, reach, (at, x, y) => {
        if (near(x, y) && rgba[at + 3]! < OPAQUE) free.add(at)
        const among = open(x, y)
        if (!among?.some(other => other.layer === layer)) return
        const off = nearest(one, x, y)
        if (off < Infinity && among.every(other => nearest(each.get(other)!.one, x, y) >= off - LAPPED)) holes.add(at)
      })
    }
    for (const [{ cut }, { free, holes }] of each) {
      if (holes.size === 0) continue
      const whole = smooth(atlas, cut, free, holes)
      fill(atlas, cut, whole)
      filled += whole.size
    }

    const eyes = own.layer.role === 'eyewear' ? eyesBehind(playback, box.map((v, i) => (v - (i % 2 === 0 ? place.x : place.y)) / place.scale)) : null
    const arms = eyes && armsBefore(playback, (eyes[0]!.at[0] + eyes[1]!.at[0]) / 2, (ear) => {
      const at = [ear.x, ear.y, ear.x + ear.w, ear.y + ear.h].map((v, i) => v * place.scale + (i % 2 === 0 ? place.x : place.y))
      const [own, skin, hair] = [layers.filter(({ layer }) => layer.name === ear.name), layers.filter(({ layer }) => layer.role === 'face'), later].map(among => solid(among, at)) as [Solid, Solid, Solid]
      let [all, free] = [0, 0]
      for (let y = at[1]!; y < at[3]!; y++) {
        for (let x = at[0]!; x < at[2]!; x++) {
          if (!own(x, y) || skin(x, y)) continue
          all++
          free += Number(!hair(x, y))
        }
      }
      return { all, free }
    })
    const { armsUnder } = ornament
    const missing = armsUnder?.flatMap(under => under ?? []).filter(name => !front.some(({ layer }) => layer.name === name && !back.includes(name)))
    if (missing?.length) throw new Error(`${key}: the head has no layers of hair before the face called ${missing.join(', ')} for an arm to go under`)
    if (armsUnder && !eyes) report.push(`${key}: it is not worn before both eyes, so its arms go under all of the hair or none`)
    if (ornament.armTips && !eyes) report.push(`${key}: it is not worn before both eyes, so the ends of its arms stay on the ears`)
    const points = eyes?.map(({ at }) => at) ?? ornament.at.map(([x, y]) => canvas(x, y))
    // It goes with the ear itself: its layer may show the rings of both, or it was painted into the hair.
    const ear = ornament.onEar && !behind ? earAt(layers, source, ...points[0]!) : null
    if (ornament.onEar && !ear) report.push(`${key}: it is worn on an ear, but ${behind ? 'painted behind the figure, and goes with the hair there' : 'the head has none there to hold it by'}`)
    const rests = eyes && ornament.armRests?.map((rest, i) => {
      if (!rest) return null
      const at = canvas(...rest)
      const layer = earAt(layers, source, ...at)
      if (!layer) report.push(`${key}: the head has no ear there for its ${i === 0 ? 'left' : 'right'} arm to lie on`)
      return layer && { layer, at: at.map(v => Math.round(v * 100) / 100) }
    }) as VnextHeadOrnament['rests']
    held.push({
      key,
      layer: ear ?? own.layer.name,
      at: points.map(at => at.map(v => Math.round(v * 100) / 100) as [number, number]),
      ...(eyes && { by: eyes.map(({ name }) => name) }),
      ...(arms?.some(Boolean) && { arms }),
      ...(eyes && armsUnder && { armsUnder }),
      ...(rests?.some(Boolean) && { rests }),
      ...(behind && { behind }),
    })
    report.push(`${key}: ${[...drawing, ...scrap].map(({ layer, share }) => `${layer.name} ${Math.round(share * 100)}%`).join(', ')}${behind ? ', behind the figure' : ''}${eyes ? ', held by both eyes' : ear ? `, held by ${ear}` : ''}${arms?.some(Boolean) ? `, ${arms.every(Boolean) ? 'both arms' : `its ${arms[0] ? 'left' : 'right'} arm`} before the hair once turned` : ''}${under ? ', under hair' : ''}${filled > 0 ? `, ${filled} texels filled` : ''}`)
  }
  // Only now: what is beside one may be the next.
  for (const [cut, gone] of taken) scraps(atlas, cut, gone).forEach(at => rgba[at + 3] = 0)
  // Those an arm goes under are drawn as well.
  const unders = new Set(held.flatMap(({ armsUnder = [] }) => armsUnder.flatMap(under => under?.length ? asList(under) : [])))
  if (unders.size > MOST_OVER) throw new Error(`arms go under ${unders.size} different lists of layers of hair, and a head may have ${MOST_OVER}`)
  const lost = fewer(overs, MOST_OVER, unders)
  if (lost > 0) report.push(`too many different layers of hair lie over the ornaments: ${lost} drawing pixels of it are drawn under them`)
  held.forEach((each, i) => {
    if (overs[i]!.size > 0) each.over = [...overs[i]!.keys()]
  })
  // With the ears as they are in the end.
  for (const each of held) {
    const { armTips } = ornaments.find(({ key }) => key === each.key)!
    if (!armTips || !each.by) continue
    const tips = armTips.map((tip, i) => {
      if (!tip) return null
      if (!each.arms?.[i] && !each.armsUnder?.[i]) report.push(`${each.key}: its ${i === 0 ? 'left' : 'right'} arm never comes before the hair, so the end painted on the ear stays`)
      const its = tipsOnEars(layers.map(({ layer }) => layer), atlas, place, tip)
      report.push(`${each.key}: ${its.length === 0 ? 'no ear is painted' : `${its.map(({ layer }) => layer).join(', ')} is without the end of its arm`} on the ${i === 0 ? 'left' : 'right'}${its.length === 0 ? ' where the end of its arm was' : ', once the head is turned to show that'}`)
      return its.length > 0 ? its : null
    }) as VnextHeadOrnament['armTips']
    if (tips!.some(Boolean)) each.armTips = tips
  }
  const hidden = new Set(layers.filter(({ layer, cut }) => before.has(layer) && opaqueIn(cut) < before.get(layer)! * LEFT_OVER).map(({ layer }) => layer.name))
  // By what is left of one it may tell wrong, so that is said: a pair of ear-rings of which one is modelled, say.
  for (const { layer, cut } of layers) {
    if (layer.role === 'earwear' && held.some(each => each.layer === layer.name) && !hidden.has(layer.name) && opaqueIn(cut) < before.get(layer)!) report.push(`${layer.name}: some of it is still shown, so what was taken out of it may go with the wrong ear`)
  }
  // The player still moves a layer it does not show, and tells by its picture what it is held by and how it hangs.
  for (const { layer, cut } of layers) {
    if (!hidden.has(layer.name)) continue
    for (let v = 0; v < cut.height; v++) {
      const row = ((cut.top + v) * atlas.width + cut.left) * 4
      rgba.set(source.rgba.subarray(row, row + cut.width * 4), row)
    }
  }
  return { atlas, ornaments: held, hidden: [...hidden], report }
}
