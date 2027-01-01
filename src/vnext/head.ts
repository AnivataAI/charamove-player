// A head painted in layers for a vNext figure: a package of the player of src/index.ts, of which only the head is
// drawn, by that player's own stage and driving. The figure's pose turns it; its face, blinks and hair are that
// player's. Nothing that player itself draws is changed for it.

import type { Anime25DEditPreview } from '../edit/editPreview'
import type { Anime25DBasicFigure } from '../motion/basicDriving'
import type { Anime25DDirectedBodyControl } from '../motion/driving'
import type { Anime25DPlayback, Anime25DPlaybackDocument, Anime25DPlaybackLayer } from '../package/types'
import type { Anime25DPose } from '../pose/pose'
import type { AtlasBlend } from '../render/atlasBlend'
import type { VnextHeadBend } from './bend'
import type { HeadPainter, HeadPicture, HeadTurn, Held, HeldOrnament, Region, VnextFace, VnextHead } from './face'
import type { Box } from './headbox'
import type { StagedLayer } from './holding'
import type { SidePainter } from './sides'
import { MAX_REACH } from '../clothes/accessoryGlint'
import { jawAsDrawn } from '../head/evenedKey'
import { HEAD_NOD_RADIANS, headTurnRadians } from '../head/headTurn'
import { HEAD_TILT_RADIANS, headRollForRadians, headRollRadians } from '../head/poseScale'
import { Anime25DBasicDriving } from '../motion/basicDriving'
import { sanitizeDriverPatch } from '../motion/driver'
import { readAnime25DPlayback } from '../package/packageFormat'
import { HAIR_AS_ONE } from '../package/types'
import { poseFromJSON, poseToJSON } from '../pose/pose'
import { Anime25DStage } from '../stage/stage'
import { HeadBend, readVnextHeadBend } from './bend'
import { VnextPackageError } from './format'
import { tipsGone } from './glasses'
import { boxAbout, boxOf, keptOf, pixelsOf } from './headbox'
import { HEAD_CANVASES } from './headcanvases'
import { Holding } from './holding'
import { clamp } from './math'
import { SidedPainter } from './sides'

export const VNEXT_HEAD_FORMAT = 'charamove-vnext-head'
export const VNEXT_HEAD_VERSION = 1

export interface VnextHeadManifest {
  format: typeof VNEXT_HEAD_FORMAT
  version: number
  /** The other player's package: its playback document, and its atlas. */
  playback: string
  atlas: string
  /** A point of that package's canvas in the figure's drawing: `scale` times it, and `x` and `y` on. */
  place: { scale: number, x: number, y: number }
  /** The layers that hang behind the figure; the others are drawn before it. */
  back: string[]
  /** The colour the face is outlined with, 0…255: the line the player draws round the neck has it too. */
  ink?: [number, number, number]
  /**
   * The package's keys for a raised and a turned face are clean fits: raised straight, the jaw is drawn as wide and flat as
   * it is there, and turned, the chin goes as far. Without it both are evened as in the other player.
   */
  jawAsDrawn?: boolean
  /** The package has no keys for a turned head. Told for who looks into it: the player goes by the playback document. */
  plainTurn?: boolean
  /** The ornaments that are gone from the package's pictures and are the figure's own surfaces now. */
  ornaments?: VnextHeadOrnament[]
  /** The layers that showed nothing but those: they move as ever, and are not drawn. */
  hidden?: string[]
  /** The same head drawn from other sides, for when it is turned further than the package turns by itself. */
  sides?: VnextHeadSide[]
}

/** A head as drawn from one side. */
export interface VnextHeadSide {
  /** From which turn to which it is seen, in degrees to the picture's right. */
  from: number
  to: number
  /** The manifest of a head of its own, on the same canvas and in the same place, without sides; and how it is bent (bend.ts). Its files are beside it. */
  head: string
  bend: string
}

/** An ornament a painted head holds in place of having it painted on. */
export interface VnextHeadOrnament {
  /** What the figure's parts call it. */
  key: string
  /** The layer that showed it, or the ear it is worn on: it goes where that goes. One held by an ear, or by a layer of ear-rings, goes behind the face as the head turns its side away. */
  layer: string
  /** Points of the package's canvas it is held by, the first where it is fixed; or, with `by`, one for each of those. */
  at: [number, number][]
  /** It hangs behind the figure, with the hair there. */
  behind?: boolean
  /** The layers of hair that lie over it. */
  over?: string[]
  /** The two layers its two points turn as, in place of `layer`: for glasses the eyes. */
  by?: string[]
  /** With `by`: whether the left arm in the picture, and the right, comes before the hair as the head turns to show it. */
  arms?: [boolean, boolean]
  /** With `by`: for the left arm in the picture, and the right, the layers of hair it goes under, before all others, the more of it the more the head is turned to show it, in place of `over` and `arms`; null for one that goes by those. */
  armsUnder?: [string[] | null, string[] | null]
  /** With `by`: where the left arm's end in the picture, and the right one's, was painted on an ear, that without it. Straight on it is as painted; the more of the arm itself the turned head shows, the more it is as here. */
  armTips?: [VnextHeadTip[] | null, VnextHeadTip[] | null]
  /** With `by`: where the left arm in the picture, and the right one, lies on an ear, a point of the canvas, and that ear's layer; null for one that lies on none. */
  rests?: [VnextHeadRest | null, VnextHeadRest | null]
}

/** A place on a layer that something lies on. */
export interface VnextHeadRest { layer: string, at: [number, number] }

/** Other colours for a part of a layer's picture. */
export interface VnextHeadTip {
  layer: string
  /** Texels of the atlas, from the left and the top of the layer's own part of that. */
  u: number
  v: number
  w: number
  h: number
  /** Straight colours, a row after another from the top, and as alpha how much of each goes over the layer's own, whose alpha stays: base64 of w · h · 4 bytes. */
  rgba: string
}

/** No side of a tip has more texels. */
const MOST_TIP = 512
/** Sides at most: each keeps a context of its own, of which a page has few. */
const MOST_SIDES = 4
/** Pictures of hair over ornaments at most: each is the head drawn once more in every frame. */
export const MOST_OVER = 4
/** Without breath the other player holds the head half a breath up: 0.5 of 1.6 times its face's scale. */
const HELD_BREATH = 0.8
/** How far past its layers' own rectangles a head may move, in widths of its face. */
const ROOM = 0.35
/** Pixels to a unit of the package's canvas at most: as the other player has it. */
const FINEST = 2
/** The other player's canvas is as large as its element to this power (resolveAnime25DRenderSurface). */
const BACKING_POWER = 0.85
/**
 * What a wind of 1 is to the other player's hair, whose own breeze comes to 2.8 at most (breezeAt), and the most it is
 * blown by. It is little: a head with nothing painted behind the ear shows a slit there in the breeze already. This
 * more than doubles it, to about 2 units of the drawing on average, and a stronger push opens it further still.
 */
const GUST = 1.5
const MOST_GUST = 1.8
/** The least time a stage goes on by. */
const NO_TIME = 0.001

/** What a head is let go on by to stand still in a new pose: so many frames of so many seconds, the longest a stage goes on by at once. */
const SETTLING = 20
const SETTLING_STEP = 0.25
/** What a face goes on by at once to be where it was asked to be. */
const EASING = 60
const EASING_STEP = 0.05

/** What the driving is never asked for here: the figure under the head is another's. */
const STILL = { bodyLean: 0, torsoFollow: 0, torsoTurn: 0, bodyLift: 0, bodyPitch: 0, breathing: false, torsoBreath: false, idleSway: false, followPointer: false, thinking: false, singing: false, talking: false } as const

/** What the figure's pose gives. */
const TURNED: ReadonlySet<string> = new Set(['headYaw', 'headPitch', 'headRoll'])

function isTip(tip: Partial<VnextHeadTip> | null): boolean {
  const { layer, u, v, w, h, rgba } = tip ?? {}
  return typeof layer === 'string' && [u, v].every(n => Number.isInteger(n) && n! >= 0) && [w, h].every(n => Number.isInteger(n) && n! > 0 && n! <= MOST_TIP)
    && typeof rgba === 'string' && /^[A-Z\d+/]*={0,2}$/i.test(rgba) && rgba.length === Math.ceil(w! * h! * 4 / 3) * 4 && texelsOf(rgba).length === w! * h! * 4
}

function texelsOf(base64: string): Uint8ClampedArray {
  return Uint8ClampedArray.from(atob(base64), character => character.charCodeAt(0))
}

/** Where on an atlas of that size a tip lies. */
export function tipOnAtlas({ u, v, w, h, layer, rgba }: VnextHeadTip, { atlas }: Pick<Anime25DPlaybackLayer, 'atlas'>, width: number, height: number): { x: number, y: number, width: number, height: number, pixels: Uint8ClampedArray } {
  // Where a layer's part begins is told as a share, and may be a hair off a whole texel.
  const [left, top] = [Math.round(atlas.x * width), Math.round(atlas.y * height)]
  if (u + w > Math.round(atlas.w * width) || v + h > Math.round(atlas.h * height)) throw new VnextPackageError('ornaments', `This head package has the tip of an arm beside the layer ${layer}`)
  return { x: left + u, y: top + v, width: w, height: h, pixels: texelsOf(rgba) }
}

export function readVnextHeadManifest(value: unknown): VnextHeadManifest {
  const wrong = (field: string): never => {
    throw new VnextPackageError(field, 'This head package is malformed')
  }
  if (typeof value !== 'object' || value === null) return wrong('manifest')
  const m = value as Record<string, unknown>
  if (m.format !== VNEXT_HEAD_FORMAT) throw new VnextPackageError('format', `This is not a ${VNEXT_HEAD_FORMAT} package`)
  if (m.version !== VNEXT_HEAD_VERSION) throw new VnextPackageError('version', `This player reads version ${VNEXT_HEAD_VERSION} of ${VNEXT_HEAD_FORMAT}, not ${String(m.version)}`)
  for (const field of ['playback', 'atlas']) {
    if (typeof m[field] !== 'string' || !/^\w[\w.-]*$/.test(m[field])) wrong(field)
  }
  const place = m.place as Record<string, unknown> | undefined
  if (![place?.scale, place?.x, place?.y].every(n => Number.isFinite(n) && Math.abs(n as number) <= 1e6) || !((place!.scale as number) >= 1e-3)) wrong('place')
  if (!Array.isArray(m.back) || !m.back.every(name => typeof name === 'string')) wrong('back')
  if (m.ink !== undefined && !(Array.isArray(m.ink) && m.ink.length === 3 && m.ink.every(n => typeof n === 'number' && n >= 0 && n <= 255))) wrong('ink')
  if (m.jawAsDrawn !== undefined && typeof m.jawAsDrawn !== 'boolean') wrong('jawAsDrawn')
  if (m.plainTurn !== undefined && typeof m.plainTurn !== 'boolean') wrong('plainTurn')
  if (m.hidden !== undefined && !(Array.isArray(m.hidden) && m.hidden.every(name => typeof name === 'string'))) wrong('hidden')
  if (m.sides !== undefined) {
    if (!Array.isArray(m.sides) || m.sides.length > MOST_SIDES) wrong('sides')
    for (const [i, side] of (m.sides as Partial<VnextHeadSide>[]).entries()) {
      const files = [side?.head, side?.bend].every(name => typeof name === 'string' && /^\w[\w.-]*(?:\/\w[\w.-]*)?$/.test(name))
      if (!files || ![side.from, side.to].every(n => Number.isFinite(n) && Math.abs(n!) <= 180) || !(side.to! > side.from!) || !(side.from! > 0 || side.to! < 0)) wrong(`sides[${i}]`)
    }
    // To each hand they go on from one another, so that there is one for every turn.
    for (const way of [1, -1]) {
      const ends = (m.sides as VnextHeadSide[]).filter(({ from }) => from * way > 0).map(({ from, to }) => [from * way, to * way].sort((a, b) => a - b)).sort((a, b) => a[0]! - b[0]!)
      if (ends.some(([from], i) => i > 0 && from !== ends[i - 1]![1])) wrong('sides')
    }
  }
  if (m.ornaments !== undefined) {
    if (!Array.isArray(m.ornaments)) wrong('ornaments')
    const keys = new Set<unknown>()
    const laid: VnextHeadTip[] = []
    for (const [i, ornament] of (m.ornaments as Partial<VnextHeadOrnament>[]).entries()) {
      const point = (at: unknown) => Array.isArray(at) && at.length === 2 && at.every(n => Number.isFinite(n) && Math.abs(n as number) <= 1e6)
      const names = (list: unknown) => Array.isArray(list) && list.every(name => typeof name === 'string')
      const fixed = typeof ornament?.key === 'string' && !keys.has(ornament.key) && typeof ornament.layer === 'string' && Array.isArray(ornament.at) && ornament.at.length > 0 && ornament.at.every(point)
      if (!fixed || !['undefined', 'boolean'].includes(typeof ornament.behind) || (ornament.over !== undefined && !names(ornament.over))) wrong(`ornaments[${i}]`)
      const { at, by, arms, armsUnder } = ornament as VnextHeadOrnament
      if (by !== undefined && !(names(by) && by.length === 2 && at.length === 2)) wrong(`ornaments[${i}]`)
      if (arms !== undefined && !(by && Array.isArray(arms) && arms.length === 2 && arms.every(arm => typeof arm === 'boolean'))) wrong(`ornaments[${i}]`)
      if (armsUnder !== undefined && !(by && Array.isArray(armsUnder) && armsUnder.length === 2 && armsUnder.every(under => under === null || names(under)))) wrong(`ornaments[${i}]`)
      const { armTips, rests } = ornament as VnextHeadOrnament
      if (rests !== undefined && !(by && Array.isArray(rests) && rests.length === 2 && rests.every(rest => rest === null || (typeof rest?.layer === 'string' && point(rest.at))))) wrong(`ornaments[${i}]`)
      const apart = (a: VnextHeadTip, b: VnextHeadTip) => a.layer !== b.layer || a.u + a.w <= b.u || b.u + b.w <= a.u || a.v + a.h <= b.v || b.v + b.h <= a.v
      if (armTips !== undefined && !(by && Array.isArray(armTips) && armTips.length === 2 && armTips.every(tips => tips === null || (Array.isArray(tips) && tips.every(isTip))))) wrong(`ornaments[${i}]`)
      // Each is laid on the layer as that came, so none may take another's texels back.
      for (const tip of (armTips ?? []).flatMap(tips => tips ?? [])) {
        if (!laid.every(other => apart(tip, other))) wrong(`ornaments[${i}].armTips`)
        laid.push(tip)
      }
      keys.add(ornament!.key)
    }
    if (hairOver(m.ornaments as VnextHeadOrnament[]).length > MOST_OVER) wrong('ornaments')
  }
  return value as VnextHeadManifest
}

/** The layers of a package's head. */
export function headLayers(playback: Pick<Anime25DPlayback, 'layers'>): Anime25DPlaybackLayer[] {
  return playback.layers.filter(layer => layer.group === 'head')
}

/**
 * What the other player's stage is given: the head, and the neck, which is never drawn but by which that player
 * shades the hair behind it. A collar is left out, since with one it would turn part of a nod into a lean of its body.
 */
export function stagedLayers(playback: Pick<Anime25DPlayback, 'layers'>): Anime25DPlaybackLayer[] {
  return playback.layers.filter(layer => layer.group === 'head' || layer.role === 'neck')
}

/** Of a package's head, the layers that lie under all of its body. */
export function layersBehind(playback: Pick<Anime25DPlayback, 'layers'>): string[] {
  const body = playback.layers.findIndex(layer => layer.group !== 'head' && (layer.role === 'neck' || layer.role === 'topwear'))
  return headLayers({ layers: playback.layers.slice(0, Math.max(0, body)) }).map(layer => layer.name)
}

/** The part of the drawing a head can come to be in. */
export function headRegion(playback: Pick<Anime25DPlayback, 'layers' | 'anchors'>, { scale, x, y }: VnextHeadManifest['place']): Region {
  const layers = headLayers(playback)
  const { face, neckPivot } = playback.anchors
  const room = (face.x1 - face.x0) * ROOM
  // Every corner, upright and leaning as far as a head goes to either side.
  const corners = layers.flatMap(({ x, y, w, h }) => [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]).flatMap(([x, y]) =>
    [-HEAD_TILT_RADIANS, 0, HEAD_TILT_RADIANS].map((roll) => {
      const [across, down] = [x! - neckPivot.x, y! - neckPivot.y]
      return [neckPivot.x + across * Math.cos(roll) - down * Math.sin(roll), neckPivot.y + across * Math.sin(roll) + down * Math.cos(roll)] as const
    }))
  const left = Math.min(...corners.map(([x]) => x)) - room
  const top = Math.min(...corners.map(([, y]) => y)) - room
  const right = Math.max(...corners.map(([x]) => x)) + room
  const bottom = Math.max(...corners.map(([, y]) => y)) + room
  return { x: left * scale + x, y: top * scale + y, w: (right - left) * scale, h: (bottom - top) * scale }
}

/** Numbers from 0 to 1, the same ones each time for one `seed`. */
function numbers(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

/** The other player's driving, but for the head's turn, which is the figure's, and a face written out frame by frame. */
class HeadDriving extends Anime25DBasicDriving {
  readonly turn = { headYaw: 0, headPitch: 0, headRoll: 0 }
  /** A bust's shoulders rise and lean with its nod, and its head on them; this one is on a figure's, which do not. */
  override readonly directedBodyWeight = (control: Anime25DDirectedBodyControl): number => Number(control === 'torsoRise' || control === 'torsoPitch')
  /** What the face eases to, and, over it, what is to be drawn as it is. */
  asked: Partial<VnextFace> = {}
  written: Partial<VnextFace> | null = null
  /** While the head comes to rest: no breeze and no blink, and the time till the next one stands still. */
  settling = false
  /** While a side that is not seen moves on: the face is another's. */
  held = false
  private clock = 0
  private readonly plain = { ...this.target }

  constructor(random: () => number) {
    super(random)
    // The neck is where the pose has it at once, so the turn is too: that player's own ease and weight do not hold it back.
    const { turn } = this
    for (const key of Object.keys(turn) as (keyof typeof turn)[]) {
      Object.defineProperty(this.shared.current, key, { enumerable: true, get: () => turn[key], set: () => {} })
    }
  }

  override step(dt: number, _time?: number): void {
    const { settling } = this
    if (this.held) return
    Object.assign(this.target, this.plain, this.asked, this.written, STILL, this.turn, settling && { autoBlink: false, hairWind: false })
    if (!settling) this.clock += dt
    super.step(dt, this.clock)
    Object.assign(this.shared.current, this.written, settling && { autoBlink: false, hairWind: false })
  }

  /** Has the face be at once where `face` asks, which is part of what is asked; the rest stays, but for the other lid, which gets where it was going. */
  jump(face: Partial<VnextFace>): void {
    const { current } = this.shared
    const before = { ...current }
    this.settling = true
    // The lids are eased from where they were before the blink, which only that player knows: so they are led there.
    if ('lidL' in face || 'lidR' in face) {
      for (let i = 0; i < EASING; i++) this.step(EASING_STEP)
    }
    this.settling = false
    Object.assign(current, before, face)
  }
}

/** What state() gives, there with the pose as JSON: the other player's pose, and what of it only its living stage tells. */
interface HeadState {
  pose: Anime25DPose
  turn: HeadTurn
  held: Held[]
  /** Where it was on the package's canvas. */
  box?: Box
}

/** A part of a canvas, in its pixels. */
interface Part { left: number, top: number, width: number, height: number }

/** What tells apart the hair over one ornament from that over another; null for one with none. */
const overOf = ({ behind, over = [] }: Pick<VnextHeadOrnament, 'behind' | 'over'>) => behind || over.length === 0 ? null : JSON.stringify([...new Set(over)].sort())

/** The hair over all of an ornament, and over either arm that has its own. */
const oversOf = (ornament: VnextHeadOrnament) => [overOf(ornament), ...(ornament.armsUnder ?? []).map(over => over && overOf({ over }))]

/** The hair that lies over ornaments, each set of layers once. */
function hairOver(ornaments: readonly VnextHeadOrnament[]): string[] {
  return [...new Set(ornaments.flatMap(oversOf).filter(over => over !== null))]
}

/** The ears an ornament's arms go behind: of glasses, those the face is painted over. */
function earsOver({ by }: VnextHeadOrnament, layers: readonly Anime25DPlaybackLayer[]): string[] {
  return by ? layers.slice(0, Math.max(0, layers.findIndex(({ role }) => role === 'face'))).filter(({ role }) => role === 'ears').map(({ name }) => name) : []
}

/** What of the other player's layers each picture is without, and which of those show through the top of its face. */
function hiding({ back, hidden = [], ornaments = [] }: VnextHeadManifest, playback: Anime25DPlayback): Partial<Record<HeadPicture, Pick<Anime25DEditPreview, 'hidden' | 'crown'>>> {
  const layers = headLayers(playback)
  const but = (shown: (layer: Anime25DPlaybackLayer) => boolean) => ({ hidden: [
    ...playback.layers.filter(layer => layer.group !== 'head').map(layer => layer.name),
    ...layers.filter(layer => hidden.includes(layer.name) || !shown(layer)).map(layer => layer.name),
  ] })
  const ears = new Set(ornaments.flatMap(ornament => earsOver(ornament, layers)))
  return {
    front: { ...but(layer => !back.includes(layer.name)), crown: back.filter(name => !hidden.includes(name)) },
    ...(back.length > 0 && { back: but(layer => back.includes(layer.name)) }),
    ...(ears.size > 0 && { ears: but(layer => ears.has(layer.name)) }),
    ...(ornaments.length > 0 && { face: but(layer => layer.role === 'face') }),
    ...Object.fromEntries(hairOver(ornaments).map((over, i) => [`over${i}`, but(layer => (JSON.parse(over) as string[]).includes(layer.name))])),
  }
}

/** How the other player's canvas is laid out for a size, pixels to a unit of the package, and where on it the head can be. */
interface Laid { across: number, down: number, left: number, top: number, right: number, bottom: number, wholeWidth: number, wholeHeight: number }

/** The roles of a head's layers that are hair. */
export const HAIR = /hair/

/** Blinks come as if by chance, but in the same places each time a film is made. */
function drivingOf({ layers }: Anime25DPlayback): HeadDriving {
  return new HeadDriving(numbers(layers.reduce((sum, l) => Math.imul(sum, 31) + Math.round(l.x + l.y * 7 + l.w * 13), 1)))
}

class StagePainter implements SidePainter {
  private readonly canvas: HTMLCanvasElement
  /** Whether a stage was made on the canvas, that the next head can have made on it as well. */
  private staged = false
  private disposed = false
  private stage: Anime25DStage<Anime25DBasicFigure> | null = null
  private stored: HeadState | null = null
  private scale = 1
  private covered: Region
  /** What of the canvas as it is laid out for the whole region is kept, in its pixels from its left and top: the region, and the part of it that can be seen. */
  private laid: Laid | null = null
  private part: Part = { left: 0, top: 0, width: 0, height: 0 }
  /** The stage still being made. */
  private making: Anime25DStage<Anime25DBasicFigure> | null = null
  /** What each of its pictures is without. */
  private readonly hidden: ReturnType<typeof hiding>
  /** The other player's names of all that any of them shows. */
  private readonly drawn: ReadonlySet<string>
  /** Where each of those is on the package's canvas, by its name; null while the stage does not tell. */
  private boxes: (readonly [string, Box])[] | null = null
  /** And all of them together, as the head was when it was last asked for a frame; null once it has moved on. */
  private box: Box | null = null
  /** The picture the canvas holds, and whether it is as the head stands now. */
  private showing: HeadPicture = 'front'
  private fresh = false
  readonly pivot: readonly [number, number]
  readonly ink?: readonly [number, number, number]
  readonly ornaments: readonly HeldOrnament[]
  private readonly fullTurn: number
  private places: Holding | null = null
  /** The ends of the arms of glasses that were painted on the ears, going, and how far each is with the head turned so; null for a head with none. */
  private tips: { blend: AtlasBlend, gone: ((yaw: number) => number)[] } | null = null
  /** What holding() tells: read off the stage once a frame, since it has none of it to tell while it shows a stored one. */
  private held: { turn: HeadTurn, ornaments: Held[] }

  constructor(private readonly manifest: VnextHeadManifest, private readonly playback: Anime25DPlayback, private readonly atlas: string, private readonly changed: () => void, private readonly driving = drivingOf(playback)) {
    this.hidden = hiding(manifest, playback)
    this.drawn = new Set(headLayers(playback).map(layer => layer.name).filter(name => !manifest.hidden?.includes(name)))
    const { ornaments = [], place } = manifest
    const hair = hairOver(ornaments)
    const pictureOf = (over: string | null) => over === null ? null : `over${hair.indexOf(over)}` as const
    const underOf = (under: string[] | null) => under !== null && pictureOf(overOf({ over: under }))
    const seen = ([x, y]: readonly [number, number]) => [x * place.scale + place.x, y * place.scale + place.y] as const
    this.ornaments = ornaments.map(ornament => ({ key: ornament.key, behind: ornament.behind ?? false, over: pictureOf(overOf(ornament)), ears: earsOver(ornament, headLayers(playback)).length > 0, arms: ornament.arms ?? [false, false], glasses: !!ornament.by && !ornament.behind, under: (ornament.armsUnder ?? [null, null]).map(underOf) as [HeadPicture | null | false, HeadPicture | null | false], at: ornament.at.map(seen), ...(ornament.rests && { rests: ornament.rests.map(rest => rest && seen(rest.at)) as [readonly [number, number] | null, readonly [number, number] | null] }) }))
    this.held = { turn: { yaw: 0, nod: 0, roll: 0 }, ornaments: ornaments.map(({ key, at }) => ({ key, moved: at.map(() => [0, 0]), past: false })) }
    const { neckPivot } = playback.anchors
    this.pivot = [neckPivot.x * manifest.place.scale + manifest.place.x, neckPivot.y * manifest.place.scale + manifest.place.y]
    if (manifest.ink) this.ink = manifest.ink
    this.fullTurn = headTurnRadians(Boolean(playback.turnKeyforms))
    this.covered = headRegion(playback, manifest.place)
    this.canvas = HEAD_CANVASES.take()
    this.canvas.addEventListener('webglcontextlost', this.lost)
    this.canvas.addEventListener('webglcontextrestored', this.restored)
  }

  /** Makes the stage; false if it is no longer wanted by the time it is there. */
  async start(): Promise<boolean> {
    const stage = new Anime25DStage(this.canvas, this.playback, undefined, this.driving, this.driving.shared)
    this.making = stage
    this.staged = true
    try {
      await stage.loadAtlas(this.atlas)
    }
    catch (error) {
      stage.dispose({ keepContext: true })
      if (this.making !== stage) return false
      this.making = null
      throw error
    }
    // One let go of meanwhile is disposed of already.
    if (this.making !== stage) return false
    this.making = null
    this.stage = stage
    this.tips = this.tipsOf(stage)
    stage.previewEdits(this.hidden[this.showing]!)
    this.resize(this.scale)
    stage.tick(NO_TIME)
    this.places = this.ornaments.length > 0 ? new Holding(stage.poseStage()!.layers as unknown as StagedLayer[], this.manifest, this.playback) : null
    this.look()
    return true
  }

  private tipsOf(stage: Anime25DStage<Anime25DBasicFigure>): StagePainter['tips'] {
    const all = (this.manifest.ornaments ?? []).flatMap(({ armTips = [], arms, armsUnder }) => armTips.flatMap((tips, side) => (tips ?? []).map(tip => ({ tip, gone: (yaw: number) => tipsGone(arms, armsUnder, yaw)[side]! }))))
    if (all.length === 0) return null
    const layers = new Map(this.playback.layers.map(layer => [layer.name, layer]))
    const blend = stage.blendAtlas((width, height) => all.map(({ tip }) => tipOnAtlas(tip, layers.get(tip.layer)!, width, height)))
    return blend && { blend, gone: all.map(({ gone }) => gone) }
  }

  /** Has the ears be with as much of the arms' painted ends as the head turned so shows; before it is drawn so. */
  private turnTips(yaw: number): void {
    this.tips?.blend.set(this.tips.gone.map(gone => gone(yaw)))
  }

  /** Lets go of the stage, and of one still being made, which would go on drawing on the same canvas. */
  private drop(): void {
    this.making?.dispose({ keepContext: true })
    this.stage?.dispose({ keepContext: true })
    this.making = this.stage = this.stored = this.places = this.tips = null
  }

  private readonly lost = (event: Event): void => {
    event.preventDefault()
    const { stage } = this
    const stood = this.stands()
    this.drop()
    this.stored = stood
    if (stage) this.changed()
  }

  private readonly restored = (): void => {
    this.start().then((there) => {
      if (!there) return
      this.driving.held = !this.seen
      // As it stood; or, moved on meanwhile, at rest where it is to be now.
      if (this.stored && this.show(this.stored)) this.fresh = false
      else this.settle()
      this.driving.held = false
      this.changed()
    }, error => console.warn('[vnext] a painted head whose context was lost could not be made again', error))
  }

  seen = true

  ready(): boolean {
    return this.stage !== null
  }

  resize(scale: number): void {
    this.scale = scale
    if (!this.stage) return
    const { pixelCanvas: { width, height } } = this.playback
    const { place } = this.manifest
    const wanted = clamp(scale * place.scale, 0.02, FINEST)
    const element = Math.min(1, wanted) ** (1 / BACKING_POWER)
    this.stage.resize(width * element, height * element, Math.max(1, wanted))
    // The whole canvas is laid out as ever, so that the head is what it is there; only the part it is in is kept.
    const [across, down] = [this.canvas.width / width, this.canvas.height / height]
    const region = headRegion(this.playback, place)
    const left = Math.floor((region.x - place.x) / place.scale * across)
    const top = Math.floor((region.y - place.y) / place.scale * down)
    const right = Math.ceil((region.x + region.w - place.x) / place.scale * across)
    const bottom = Math.ceil((region.y + region.h - place.y) / place.scale * down)
    this.laid = { across, down, left, top, right, bottom, wholeWidth: this.canvas.width, wholeHeight: this.canvas.height }
    this.keep({ left, top, width: right - left, height: bottom - top })
    this.covered = this.pictured()
  }

  region(): Region {
    return this.covered
  }

  /** Has the canvas hold that part of the layout, each of whose pixels stays what it is there. */
  private keep(part: Part): void {
    const { canvas, laid } = this
    const { wholeWidth, wholeHeight } = laid!
    if (canvas.width !== part.width) canvas.width = part.width
    if (canvas.height !== part.height) canvas.height = part.height
    canvas.getContext('webgl2')!.viewport(-part.left, part.top + part.height - wholeHeight, wholeWidth, wholeHeight)
    this.part = part
    this.fresh = false
  }

  frame(seen: Readonly<Region>): void {
    if (!this.stage || !this.laid) return
    const { covered, laid, part } = this
    const [across, down] = [(laid.right - laid.left) / covered.w, (laid.bottom - laid.top) / covered.h]
    const { face } = this.playback.anchors
    const glint = MAX_REACH * (face.x1 - face.x0)
    // The stage does not tell where a stored one is.
    const layers = this.stage.poseStage()?.layers as readonly StagedLayer[] | undefined
    this.boxes = layers ? layers.map(layer => [layer.packageName ?? layer.source.name, boxOf(layer, glint)] as const).filter(([name]) => this.drawn.has(name)) : null
    this.box = this.boxes ? boxAbout(this.boxes.map(([, box]) => box)) : this.stored?.box ?? null
    const box = this.box ?? [-Infinity, -Infinity, Infinity, Infinity] as const
    const [left, width] = keptOf([laid.left, laid.right],
      Math.max(laid.left + (seen.x - covered.x) * across, box[0] * laid.across),
      Math.min(laid.left + (seen.x + seen.w - covered.x) * across, box[2] * laid.across))
    const [top, height] = keptOf([laid.top, laid.bottom],
      Math.max(laid.top + (seen.y - covered.y) * down, box[1] * laid.down),
      Math.min(laid.top + (seen.y + seen.h - covered.y) * down, box[3] * laid.down))
    if (left !== part.left || top !== part.top || width !== part.width || height !== part.height) this.keep({ left, top, width, height })
  }

  pictured(): Region {
    if (!this.laid) return this.covered
    const { part: { left, top, width, height }, laid: { across, down }, manifest: { place } } = this
    return {
      x: left / across * place.scale + place.x,
      y: (top / down + HELD_BREATH * this.playback.anchors.faceScale) * place.scale + place.y,
      w: width / across * place.scale,
      h: height / down * place.scale,
    }
  }

  update({ yaw, nod, roll }: HeadTurn, seconds: number, { cut, face, wind = 0 }: { cut?: boolean, face?: Partial<VnextFace>, wind?: number }): void {
    this.stored = this.box = this.boxes = null
    const { turn } = this.driving
    turn.headYaw = clamp(yaw / this.fullTurn, -1, 1)
    turn.headPitch = clamp(-nod / HEAD_NOD_RADIANS, -1, 1)
    turn.headRoll = clamp(headRollForRadians(-roll), -1, 1)
    this.driving.written = face ? bounded(face) : null
    this.turnTips(turn.headYaw * this.fullTurn)
    if (cut) return this.settle()
    this.stage?.blowHair(clamp(wind * GUST, -MOST_GUST, MOST_GUST))
    this.stage?.tick(Math.max(NO_TIME, seconds))
    this.fresh = true
    this.look()
  }

  get place(): VnextHeadManifest['place'] {
    return this.manifest.place
  }

  warm(turn: HeadTurn, seconds: number, still: boolean): void {
    const { driving } = this
    const before = { ...driving.turn }
    driving.held = true
    this.update(turn, seconds, { cut: still })
    driving.held = false
    Object.assign(driving.turn, before)
  }

  /** Reads off the stage how the head stands. */
  private look(): void {
    const { turn } = this.driving
    const { place } = this.manifest
    this.held = {
      turn: { yaw: turn.headYaw * this.fullTurn, nod: -turn.headPitch * HEAD_NOD_RADIANS, roll: -headRollRadians(turn.headRoll) },
      ornaments: this.places?.read(place.scale, HELD_BREATH * this.playback.anchors.faceScale, turn.headYaw, turn.headPitch) ?? this.held.ornaments,
    }
  }

  holding(): { turn: HeadTurn, ornaments: readonly Held[] } {
    return this.held
  }

  /** The jaw and the lids come round in their own time, and the hair swings till it hangs: they are given it. */
  private settle(): void {
    this.stored = this.box = this.boxes = null
    this.driving.settling = true
    this.turnTips(this.driving.turn.headYaw * this.fullTurn)
    this.stage?.blowHair(0)
    for (let i = 0; i < SETTLING; i++) this.stage?.tick(SETTLING_STEP)
    this.driving.settling = false
    this.places?.forget()
    this.fresh = true
    this.look()
  }

  setFace(face: Partial<VnextFace>, immediate: boolean): void {
    Object.assign(this.driving.asked, bounded(face))
    if (immediate) this.driving.jump(bounded(face))
  }

  pictures(take: Parameters<HeadPainter["pictures"]>[0]): boolean {
    if (!this.stage) return false
    // The one the canvas holds already comes first.
    const all = (Object.keys(this.hidden) as HeadPicture[]).sort((a, b) => Number(b === this.showing) - Number(a === this.showing))
    const faced = this.held.ornaments.some(ornament => ornament.past) || this.ornaments.some(ornament => ornament.ears)
    for (const which of all) {
      if (which === 'face' && !faced) continue
      if (!this.fresh || which !== this.showing) {
        this.stage.previewEdits(this.hidden[which]!)
        if (this.stored) this.stage.renderPose(this.stored.pose)
      }
      this.showing = which
      this.fresh = true
      take(which, this.canvas, this.within(which))
    }
    return true
  }

  /** Where on the canvas one of the pictures is. */
  private within(which: HeadPicture): Box {
    const { boxes, canvas, laid, part } = this
    if (!boxes) return [0, 0, canvas.width, canvas.height]
    const { across, down } = laid!
    const box = boxAbout(boxes.filter(([name]) => !this.hidden[which]!.hidden!.includes(name)).map(([, box]) => box))
    return pixelsOf([box[0] * across - part.left, box[1] * down - part.top, box[2] * across - part.left, box[3] * down - part.top], canvas)
  }

  state(): unknown {
    const stood = this.stands()
    // Its many numbers written out: a frame is put into JSON as it is.
    return stood && { ...stood, pose: poseToJSON(stood.pose) }
  }

  private stands(): HeadState | null {
    if (this.stored) return this.stored
    const pose = this.stage?.getPose()
    const { box } = this
    return pose ? { pose, turn: this.held.turn, held: this.held.ornaments, ...(box && { box }) } satisfies HeadState : null
  }

  /** Shows a stored state; false for one of another head. */
  private show({ pose, turn, held }: HeadState): boolean {
    this.turnTips(turn.yaw)
    if (!this.stage!.renderPose(pose)) {
      this.turnTips(this.held.turn.yaw)
      return false
    }
    this.held = { turn, ornaments: held }
    return true
  }

  restore(given: unknown): boolean {
    const state = readState(given)
    if (!isState(state, this.ornaments)) return false
    // Without a stage it is seen when there is one again whether it is of this head.
    if (this.stage && !this.show(state)) return false
    this.stored = state
    this.fresh = false
    return true
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.drop()
    HEAD_CANVASES.giveBack(this.canvas, this.staged)
  }
}

/** What state() gave, its pose read again; null for one that is none. */
function readState(given: unknown): unknown {
  const { pose } = (given ?? {}) as { pose?: unknown }
  if (typeof pose !== 'string') return given
  try {
    return { ...given as object, pose: poseFromJSON(pose) }
  }
  catch {
    return null
  }
}

const isMove = (by: unknown) => Array.isArray(by) && by.length === 2 && by.every(Number.isFinite)

/** Whether `state` is one state() gave of a head with these ornaments; its pose is told by the other player. */
function isState(state: unknown, ornaments: readonly HeldOrnament[]): state is HeadState {
  const { pose, turn, held, box } = (state ?? {}) as Partial<HeadState>
  if (box !== undefined && !(Array.isArray(box) && box.length === 4 && box.every(Number.isFinite))) return false
  return !!pose && !!turn && [turn.yaw, turn.nod, turn.roll].every(Number.isFinite) && Array.isArray(held) && held.length === ornaments.length
    && held.every((each, i) => each?.key === ornaments[i]!.key && typeof each.past === 'boolean' && (each.fit === undefined || (each.fit === true && ornaments[i]!.at.length === 2)) && Array.isArray(each.moved) && each.moved.length === ornaments[i]!.at.length && each.moved.every(isMove)
      // Where the arms of glasses lie goes with the eyes: without it they would stand off the ears.
      && (each.fit && ornaments[i]!.rests ? Array.isArray(each.rests) && each.rests.length === 2 && each.rests.every((by, k) => ornaments[i]!.rests![k] ? isMove(by) : by === null) : each.rests === undefined))
}

/** A face's values, each in its range, and nothing that is the figure's. */
function bounded(face: Partial<VnextFace>): Partial<VnextFace> {
  return Object.fromEntries(Object.entries(sanitizeDriverPatch(face)).filter(([key]) => !(key in STILL) && !TURNED.has(key))) as Partial<VnextFace>
}

/** The head's package as it is played: its layers in the order they are drawn, and its jaw as the head has it. */
export function playedAs(manifest: Pick<VnextHeadManifest, 'jawAsDrawn'>, document: Anime25DPlaybackDocument): Anime25DPlayback {
  const whole = readAnime25DPlayback(document)
  const { turnKeyforms } = whole
  return { ...whole, layers: stagedLayers(whole), ...(manifest.jawAsDrawn && turnKeyforms && { turnKeyforms: jawAsDrawn(turnKeyforms) }) }
}

/** A head as it is loaded: its manifest, the package that names, and where that package's atlas is. */
export interface VnextHeadFiles { manifest: VnextHeadManifest, document: Anime25DPlaybackDocument, atlas: string }

/** The package of a head's manifest as it is played. */
function playable({ manifest, document }: VnextHeadFiles): Anime25DPlayback {
  const playback: Anime25DPlayback = { ...playedAs(manifest, document), [HAIR_AS_ONE]: true }
  if (!playback.layers.some(layer => layer.role === 'face')) throw new VnextPackageError('playback', 'This head package has no face')
  const names = new Set(headLayers(playback).map(({ name }) => name))
  for (const [i, { layer, over = [], by = [], armsUnder = [], armTips = [], rests = [] }] of (manifest.ornaments ?? []).entries()) {
    if (!names.has(layer)) throw new VnextPackageError(`ornaments[${i}].layer`, 'This head package has an ornament on a layer it does not have')
    if (!over.every(name => names.has(name))) throw new VnextPackageError(`ornaments[${i}].over`, 'This head package has an ornament under a layer it does not have')
    if (!armsUnder.every(under => !under || under.every(name => names.has(name)))) throw new VnextPackageError(`ornaments[${i}].armsUnder`, 'This head package has an ornament under a layer it does not have')
    if (!armTips.every(tips => !tips || tips.every(tip => names.has(tip.layer)))) throw new VnextPackageError(`ornaments[${i}].armTips`, 'This head package has the tip of an arm on a layer it does not have')
    if (!rests.every(rest => !rest || names.has(rest.layer))) throw new VnextPackageError(`ornaments[${i}].rests`, 'This head package has an arm lie on a layer it does not have')
    if (!by.every(name => names.has(name))) throw new VnextPackageError(`ornaments[${i}].by`, 'This head package has an ornament go by a layer it does not have')
  }
  return playback
}

/** A head from its manifest, the package it names, and where that package's atlas is; and of each of its sides, in the manifest's order, the same and how it is bent. */
export function makeVnextHead(manifest: VnextHeadManifest, document: Anime25DPlaybackDocument, atlas: string, sides: readonly (VnextHeadFiles & { bend: VnextHeadBend })[] = []): VnextHead {
  const playback = playable({ manifest, document, atlas })
  if (sides.length !== (manifest.sides?.length ?? 0)) throw new VnextPackageError('sides', 'This head package is without some of its sides')
  const aside = sides.map((side, i) => {
    const { from, to } = manifest.sides![i]!
    const wrong = (field: string) => new VnextPackageError(`sides[${i}].${field}`, 'This head package has a side that is not the same head')
    const { place, sides: more, back, ornaments } = side.manifest
    if (more?.length || back.length > 0 || ornaments?.length) throw wrong('head')
    const own = playable(side)
    const [a, b] = [playback, own].map(({ anchors: { neckPivot } }) => neckPivot) as [typeof playback.anchors.neckPivot, typeof playback.anchors.neckPivot]
    if ((['scale', 'x', 'y'] as const).some(key => Math.abs(place[key] - manifest.place[key]) > 1e-6)) throw wrong('place')
    if (Math.hypot(a.x - b.x, a.y - b.y) > 0.5) throw wrong('neckPivot')
    return { ...side, playback: own, from, to, bend: new HeadBend(readVnextHeadBend(side.bend, `sides[${i}].bend`)) }
  })
  return {
    async open(changed) {
      HEAD_CANVASES.expect(aside.length + 1)
      const driving = drivingOf(playback)
      const front = new StagePainter(manifest, playback, atlas, changed, driving)
      const painters = [front, ...aside.map(side => new StagePainter(side.manifest, side.playback, side.atlas, changed, driving))]
      try {
        for (const painter of painters) await painter.start()
      }
      catch (error) {
        for (const painter of painters) painter.dispose()
        throw error
      }
      if (aside.length === 0) return front
      const ends = (way: 1 | -1) => Math.min(...aside.map(({ from, to }) => way > 0 ? from : -to).filter(end => end > 0), 180)
      return new SidedPainter([
        { painter: front, from: -ends(-1), to: ends(1), bend: null },
        ...aside.map(({ from, to, bend }, i) => ({ painter: painters[i + 1]!, from, to, bend })),
      ])
    },
  }
}

/** Loads the head whose `head.json` is at `url`; its other files are beside it. */
export async function loadVnextHead(url: string | URL, options: { signal?: AbortSignal } = {}): Promise<VnextHead> {
  const at = new URL(url, globalThis.location?.href)
  const json = async (from: URL): Promise<unknown> => {
    const response = await fetch(from, { signal: options.signal })
    if (!response.ok) throw new Error(`${from.pathname}: ${response.status}`)
    return response.json()
  }
  const files = async (from: URL): Promise<VnextHeadFiles> => {
    const manifest = readVnextHeadManifest(await json(from))
    return { manifest, document: await json(new URL(manifest.playback, from)) as Anime25DPlaybackDocument, atlas: new URL(manifest.atlas, from).href }
  }
  const { manifest, document, atlas } = await files(at)
  const sides = await Promise.all((manifest.sides ?? []).map(async ({ head, bend }, i) => {
    const side = await files(new URL(head, at))
    return { ...side, bend: readVnextHeadBend(await json(new URL(bend, at)), `sides[${i}].bend`) }
  }))
  return makeVnextHead(manifest, document, atlas, sides)
}
