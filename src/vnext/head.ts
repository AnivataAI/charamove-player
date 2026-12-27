// A head painted in layers for a vNext figure: a package of the player of src/index.ts, of which only the head is
// drawn, by that player's own stage and driving. The figure's pose turns it; its face, blinks and hair are that
// player's. Nothing of that player is changed for it.

import type { Anime25DBasicFigure } from '../motion/basicDriving'
import type { Anime25DPlayback, Anime25DPlaybackDocument, Anime25DPlaybackLayer } from '../package/types'
import type { Anime25DPose } from '../pose/pose'
import type { HeadPainter, HeadPicture, HeadTurn, Region, VnextFace, VnextHead } from './face'
import { HEAD_NOD_RADIANS, headTurnRadians } from '../head/headTurn'
import { HEAD_TILT_RADIANS, headRollForRadians } from '../head/poseScale'
import { Anime25DBasicDriving } from '../motion/basicDriving'
import { sanitizeDriverPatch } from '../motion/driver'
import { readAnime25DPlayback } from '../package/packageFormat'
import { Anime25DStage } from '../stage/stage'
import { VnextPackageError } from './format'
import { clamp } from './math'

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
}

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
  /** What the face eases to, and, over it, what is to be drawn as it is. */
  asked: Partial<VnextFace> = {}
  written: Partial<VnextFace> | null = null
  /** While the head comes to rest: no breeze and no blink, and the time till the next one stands still. */
  settling = false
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

class StagePainter implements HeadPainter {
  private readonly canvas = document.createElement('canvas')
  private readonly driving: HeadDriving
  private stage: Anime25DStage<Anime25DBasicFigure> | null = null
  private stored: Anime25DPose | null = null
  private scale = 1
  private covered: Region
  /** The stage still being made. */
  private making: Anime25DStage<Anime25DBasicFigure> | null = null
  /** What is hidden for each of its pictures. */
  private readonly hidden: Partial<Record<HeadPicture, readonly string[]>>
  /** The picture the canvas holds, and whether it is as the head stands now. */
  private showing: HeadPicture = 'front'
  private fresh = false
  readonly pivot: readonly [number, number]
  private readonly fullTurn: number

  constructor(private readonly manifest: VnextHeadManifest, private readonly playback: Anime25DPlayback, private readonly atlas: string, private readonly changed: () => void) {
    // Blinks come as if by chance, but in the same places each time a film is made.
    this.driving = new HeadDriving(numbers(playback.layers.reduce((sum, l) => Math.imul(sum, 31) + Math.round(l.x + l.y * 7 + l.w * 13), 1)))
    const names = headLayers(playback).map(layer => layer.name)
    const never = playback.layers.filter(layer => layer.group !== 'head').map(layer => layer.name)
    const behind = new Set(manifest.back)
    this.hidden = { front: [...never, ...names.filter(name => behind.has(name))] }
    if (behind.size > 0) Object.assign(this.hidden, { back: [...never, ...names.filter(name => !behind.has(name))], whole: never })
    const { neckPivot } = playback.anchors
    this.pivot = [neckPivot.x * manifest.place.scale + manifest.place.x, neckPivot.y * manifest.place.scale + manifest.place.y]
    this.fullTurn = headTurnRadians(Boolean(playback.turnKeyforms))
    this.covered = headRegion(playback, manifest.place)
    this.canvas.addEventListener('webglcontextlost', this.lost)
    this.canvas.addEventListener('webglcontextrestored', this.restored)
  }

  /** Makes the stage; false if it is no longer wanted by the time it is there. */
  async start(): Promise<boolean> {
    const stage = new Anime25DStage(this.canvas, this.playback, undefined, this.driving, this.driving.shared)
    this.making = stage
    try {
      await stage.loadAtlas(this.atlas)
    }
    catch (error) {
      stage.dispose()
      if (this.making !== stage) return false
      this.making = null
      throw error
    }
    // One let go of meanwhile is disposed of already.
    if (this.making !== stage) return false
    this.making = null
    this.stage = stage
    stage.previewEdits({ hidden: this.hidden[this.showing] })
    this.resize(this.scale)
    stage.tick(NO_TIME)
    return true
  }

  /** Lets go of the stage, and of one still being made, which would go on drawing on the same canvas. */
  private drop(): void {
    this.making?.dispose()
    this.stage?.dispose()
    this.making = this.stage = this.stored = null
  }

  private readonly lost = (event: Event): void => {
    event.preventDefault()
    const { stage } = this
    const stood = this.state()
    this.drop()
    this.stored = stood
    if (stage) this.changed()
  }

  private readonly restored = (): void => {
    this.start().then((there) => {
      if (!there) return
      // As it stood; or, moved on meanwhile, at rest where it is to be now.
      if (this.stored && this.stage!.renderPose(this.stored)) this.fresh = false
      else this.settle()
      this.changed()
    }, error => console.warn('[vnext] a painted head whose context was lost could not be made again', error))
  }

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
    const [wholeWidth, wholeHeight] = [this.canvas.width, this.canvas.height]
    this.canvas.width = right - left
    this.canvas.height = bottom - top
    this.canvas.getContext('webgl2')!.viewport(-left, bottom - wholeHeight, wholeWidth, wholeHeight)
    this.fresh = false
    this.covered = {
      x: left / across * place.scale + place.x,
      y: (top / down + HELD_BREATH * this.playback.anchors.faceScale) * place.scale + place.y,
      w: (right - left) / across * place.scale,
      h: (bottom - top) / down * place.scale,
    }
  }

  region(): Region {
    return this.covered
  }

  update({ yaw, nod, roll }: HeadTurn, seconds: number, { cut, face, wind = 0 }: { cut?: boolean, face?: Partial<VnextFace>, wind?: number }): void {
    this.stored = null
    const { turn } = this.driving
    turn.headYaw = clamp(yaw / this.fullTurn, -1, 1)
    turn.headPitch = clamp(-nod / HEAD_NOD_RADIANS, -1, 1)
    turn.headRoll = clamp(headRollForRadians(-roll), -1, 1)
    this.driving.written = face ? bounded(face) : null
    if (cut) return this.settle()
    this.stage?.blowHair(clamp(wind * GUST, -MOST_GUST, MOST_GUST))
    this.stage?.tick(Math.max(NO_TIME, seconds))
    this.fresh = true
  }

  /** The jaw and the lids come round in their own time, and the hair swings till it hangs: they are given it. */
  private settle(): void {
    this.stored = null
    this.driving.settling = true
    this.stage?.blowHair(0)
    for (let i = 0; i < SETTLING; i++) this.stage?.tick(SETTLING_STEP)
    this.driving.settling = false
    this.fresh = true
  }

  setFace(face: Partial<VnextFace>, immediate: boolean): void {
    Object.assign(this.driving.asked, bounded(face))
    if (immediate) this.driving.jump(bounded(face))
  }

  pictures(take: (which: HeadPicture, canvas: HTMLCanvasElement) => void): boolean {
    if (!this.stage) return false
    // The one the canvas holds already comes first.
    const all = (Object.keys(this.hidden) as HeadPicture[]).sort((a, b) => Number(b === this.showing) - Number(a === this.showing))
    for (const which of all) {
      if (!this.fresh || which !== this.showing) {
        this.stage.previewEdits({ hidden: this.hidden[which] })
        if (this.stored) this.stage.renderPose(this.stored)
      }
      this.showing = which
      this.fresh = true
      take(which, this.canvas)
    }
    return true
  }

  state(): Anime25DPose | null {
    return this.stored ?? this.stage?.getPose() ?? null
  }

  restore(state: unknown): boolean {
    const pose = state as Anime25DPose
    // Without a stage it is seen when there is one again whether it is of this head.
    if (this.stage && !this.stage.renderPose(pose)) return false
    this.stored = pose
    this.fresh = false
    return true
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.drop()
    // A page may hold only so many contexts, and lets go of one only when it is collected.
    this.canvas.getContext('webgl2')?.getExtension('WEBGL_lose_context')?.loseContext()
  }
}

/** A face's values, each in its range, and nothing that is the figure's. */
function bounded(face: Partial<VnextFace>): Partial<VnextFace> {
  return Object.fromEntries(Object.entries(sanitizeDriverPatch(face)).filter(([key]) => !(key in STILL) && !TURNED.has(key))) as Partial<VnextFace>
}

/** A head from its manifest, the package it names, and where that package's atlas is. */
export function makeVnextHead(manifest: VnextHeadManifest, document: Anime25DPlaybackDocument, atlas: string): VnextHead {
  const whole = readAnime25DPlayback(document)
  const playback = { ...whole, layers: stagedLayers(whole) }
  if (!playback.layers.some(layer => layer.role === 'face')) throw new VnextPackageError('playback', 'This head package has no face')
  return {
    async open(changed) {
      const painter = new StagePainter(manifest, playback, atlas, changed)
      try {
        await painter.start()
      }
      catch (error) {
        painter.dispose()
        throw error
      }
      return painter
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
  const manifest = readVnextHeadManifest(await json(at))
  return makeVnextHead(manifest, await json(new URL(manifest.playback, at)) as Anime25DPlaybackDocument, new URL(manifest.atlas, at).href)
}
