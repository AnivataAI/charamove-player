// A vNext figure on a canvas. Used as FigurePlayer is: the page loads, sizes, sets values and calls tick().

import type { HeadPainter, HeadTurn, VnextFace, VnextHead } from './face'
import type { HeadSheet } from './headcard'
import type { VnextFigure, VnextHand } from './load'
import type { LooseState, VnextCloth } from './motion'
import type { HeadHold } from './neck'
import type { VnextPose, VnextPosePatch } from './pose'
import type { VnextView } from './renderer'
import { FigureError } from '../package/errors'
import { HEAD_CANVASES } from './headcanvases'
import { checkHandFits } from './load'
import { ALL_CLOTH, FigureMotion } from './motion'
import { bendNeck, headHold, headPlace, headTurnOn } from './neck'
import { checkPose, easeVnextPose, patchPose, standingPose } from './pose'
import { HeadRelief } from './relief'
import { VnextRenderer } from './renderer'
import { STEP } from './strand'

/** A breath, in seconds, as FigurePlayer's. */
const BREATH = 3.4
/** How soon a value asked for is half way there, in seconds. */
const EASE_HALF = 0.09
/** The longest gap between frames that is caught up on. */
const LONGEST_GAP = 0.25
/** A painted head's pictures come in sizes this many to a doubling, so that a view closing in does not make them anew each frame. */
const HEAD_SIZES = 8
/** Samples a pixel each way that a painted head is drawn at, at most. */
const HEAD_SAMPLES = 2

/** The time gone by as the player takes it: none for what is no number or runs backwards, and never a long gap. */
function secondsOf(delta: number): number {
  return Number.isFinite(delta) ? Math.min(LONGEST_GAP, Math.max(0, delta)) : 0
}

/** A frame as data, which JSON keeps: what renderPose() draws again exactly, on the same figure. */
export interface VnextFrame {
  version: 1
  pose: VnextPose
  /** Where what hangs loose had got to. */
  loose: LooseState
  /** The painted head as it stood, for one like it; absent without one. */
  head?: unknown
}

export interface VnextPlayerOptions {
  /** Samples a pixel each way, 1…4; 2 unless told. */
  samples?: number
  /** What hangs as cloth, and of which: `true` for all that can. What the package tells of a garment goes before it. Without, a skirt goes as it always did. */
  cloth?: VnextCloth | true
}

/**
 * resize() gives the canvas its pixels, and how large it is on the page is the page's to say. Each animation frame
 * the page calls tick() with the seconds since the last one. The canvas is clear where the figure is not, its colours
 * premultiplied. dispose() lets the graphics card's part go; the figure and hand stay whole for other players
 * (closeVnext lets their pictures go).
 */
export class VnextPlayer {
  private readonly gl: WebGL2RenderingContext
  private readonly samples: number
  private readonly cloth: VnextCloth | undefined
  private figure: VnextFigure
  private motion: FigureMotion
  private renderer: VnextRenderer | null
  private target = standingPose()
  private current = standingPose()
  private drawn: VnextFrame | null = null
  private neckRaised = false
  private breathing = true
  private breathTime = 0
  private view: VnextView | null = null
  private pixelRatio = 1
  private disposed = false
  private head: { painter: HeadPainter, relief: HeadRelief | null, size: number } | null = null
  /** Counts the heads asked for, so that only the last one is put on. */
  private headsAsked = 0
  private hadHead = false

  /** Throws a FigureError without WebGL2, a VnextPackageError for a figure made for another hand. */
  constructor(private readonly canvas: HTMLCanvasElement | OffscreenCanvas, figure: VnextFigure, private readonly hand: VnextHand, options: VnextPlayerOptions = {}) {
    checkHandFits(figure.surfaces, hand)
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }) as WebGL2RenderingContext | null
    if (!gl) throw new FigureError('anime25dWebglFailed')
    this.gl = gl
    this.samples = Math.min(4, Math.max(1, options.samples ?? 2))
    this.figure = figure
    this.cloth = options.cloth === true ? ALL_CLOTH : options.cloth
    this.motion = new FigureMotion(figure.manifest, figure.surfaces, hand, true, this.cloth)
    this.neckRaised = false
    this.renderer = new VnextRenderer(gl, figure, hand, this.motion)
    canvas.addEventListener('webglcontextlost', this.lost)
    canvas.addEventListener('webglcontextrestored', this.restored)
  }

  private readonly lost = (event: Event): void => {
    event.preventDefault()
    this.renderer = null
  }

  private readonly restored = (): void => {
    if (this.disposed) return
    this.renderer = new VnextRenderer(this.gl, this.figure, this.hand, this.motion)
    this.paint()
  }

  /** Asks for some of the pose's values; the figure eases there, or is there at the next frame with `immediate`. */
  set(patch: VnextPosePatch, options: { immediate?: boolean } = {}): void {
    this.target = patchPose(this.target, patch)
    if (options.immediate) this.current = structuredClone(this.target)
  }

  /** What has been asked for, not what is drawn now (getPose). */
  get(): VnextPose {
    return structuredClone(this.target)
  }

  /**
   * Puts a painted head (head.ts) on the figure in place of its own head and hair, or with null takes it off again. The
   * pose turns it; setFace() moves its face. Resolves once it is on; the head asked for last wins.
   */
  async setHead(head: VnextHead | null): Promise<void> {
    if (this.disposed) return
    const asked = ++this.headsAsked
    if (head && !this.hadHead) {
      this.hadHead = true
      HEAD_CANVASES.enter()
    }
    const painter = head && await head.open(() => this.headChanged(painter))
    if (this.disposed || asked !== this.headsAsked) return painter?.dispose()
    this.dropHead()
    if (painter) this.head = { painter, relief: null, size: 0 }
    if (this.drawn) {
      const { pose, loose } = this.drawn
      this.motion.trunk.setPose(pose)
      painter?.update(this.headTurn(pose), 0, { cut: true })
      // Held otherwise from now on, the ornaments are let hang anew.
      this.drawn.loose = { ...loose, ...(loose.ornaments && { ornaments: loose.ornaments.map(() => []) }) }
    }
    this.headChanged(painter)
  }

  /** The painted head can be drawn, or no longer: without it the figure shows its own. */
  private headChanged(painter: HeadPainter | null): void {
    if (this.disposed || painter !== (this.head?.painter ?? null)) return
    this.neckAsHead()
    if (!this.drawn) return
    this.motion.restore(this.drawn.pose, this.drawn.loose, () => this.headHold(this.drawn!.pose))
    this.drawn.loose = this.motion.looseState()
    this.paint()
  }

  /** The neck goes on up behind a painted head, while there is one to draw: of one with several sides that may be another from frame to frame. */
  private neckAsHead(): void {
    const ready = !!this.head?.painter.ready()
    if (ready === this.neckRaised) return
    this.neckRaised = ready
    this.motion.raiseNeck(ready)
  }

  /** Asks for some of the painted head's values; they ease there, or are there at once with `immediate`. Nothing without one. */
  setFace(face: Partial<VnextFace>, options: { immediate?: boolean } = {}): void {
    this.head?.painter.setFace(face, options.immediate === true)
  }

  private dropHead(): void {
    this.head?.painter.dispose()
    this.head = null
    this.renderer?.dropHead()
  }

  private headTurn(pose: Readonly<VnextPose>): HeadTurn {
    return headTurnOn(this.motion.trunk, pose, this.head!.painter.pivot[1])
  }

  /** Bends the neck to the painted head in `pose`, and tells how that holds what the figure has modelled of its ornaments; null while the figure shows its own head. */
  private headHold(pose: Readonly<VnextPose>): HeadHold | null {
    const { head, motion: { trunk, surfaces }, figure: { manifest: { drawing } } } = this
    if (!head?.painter.ready()) return null
    bendNeck(trunk, pose, head.painter)
    return headHold(trunk, drawing, head.painter, surfaces.flatMap(({ ornament }) => ornament ?? []))
  }

  /** Whether the figure breathes by itself (as at first); off, `breath` is what set() asks. */
  setBreathing(on: boolean): void {
    this.breathing = on
  }

  /**
   * Which part of the drawing the canvas shows: the point at its middle (figure x, drawing y) and CSS pixels to a
   * drawing unit. null, as at first, fits the whole drawing.
   */
  setView(view: Readonly<VnextView> | null): void {
    this.view = view && { ...view }
  }

  resize(cssWidth: number, cssHeight: number, devicePixelRatio: number): void {
    this.pixelRatio = devicePixelRatio
    const width = Math.round(cssWidth * devicePixelRatio)
    const height = Math.round(cssHeight * devicePixelRatio)
    if (this.canvas.width !== width) this.canvas.width = width
    if (this.canvas.height !== height) this.canvas.height = height
    this.paint()
  }

  /**
   * Another figure in this one's place, in the same pose and drawn at once; this one stays if the other cannot be drawn.
   * A painted head is one figure's: it goes, and the new figure is given its own by setHead().
   */
  replaceFigure(figure: VnextFigure): void {
    if (this.disposed) return
    checkHandFits(figure.surfaces, this.hand)
    const motion = new FigureMotion(figure.manifest, figure.surfaces, this.hand, true, this.cloth)
    const renderer = this.gl.isContextLost() ? null : new VnextRenderer(this.gl, figure, this.hand, motion)
    this.headsAsked++
    this.dropHead()
    this.renderer?.dispose()
    this.figure = figure
    this.motion = motion
    this.neckRaised = false
    this.renderer = renderer
    if (this.drawn) this.go(this.current, 0)
  }

  /** Moves the figure on by `deltaSeconds` and draws it. */
  tick(deltaSeconds: number): void {
    if (this.disposed) return
    const seconds = secondsOf(deltaSeconds)
    this.current = easeVnextPose(this.current, this.target, 1 - 2 ** (-seconds / EASE_HALF))
    if (this.breathing) {
      this.breathTime = (this.breathTime + seconds) % BREATH
      this.current.breath = 0.5 - 0.5 * Math.cos(this.breathTime / BREATH * 2 * Math.PI)
    }
    this.go(this.current, seconds)
  }

  /**
   * Draws the figure in `pose` exactly, `deltaSeconds` after the last frame: for a film whose every frame the host
   * writes. What hangs loose goes on from where it was; with `cut` it hangs still, as after a change of shot. `face`
   * is drawn exactly too, on a painted head; without it the face eases to what setFace() asked.
   */
  drawPose(pose: Readonly<VnextPose>, deltaSeconds: number, options: { cut?: boolean, face?: Partial<VnextFace>, unseen?: boolean } = {}): void {
    if (this.disposed) return
    checkPose(pose)
    if (options.cut) this.motion.settle()
    this.current = structuredClone(pose)
    this.go(this.current, secondsOf(deltaSeconds), options)
  }

  private go(pose: VnextPose, seconds: number, options: { cut?: boolean, face?: Partial<VnextFace>, unseen?: boolean } = {}): void {
    this.neckAsHead()
    this.motion.update(pose, seconds / STEP, () => {
      this.head?.painter.update(this.headTurn(pose), seconds, { ...options, wind: pose.wind })
      return this.headHold(pose)
    })
    this.drawn = { version: 1, pose: structuredClone(pose), loose: this.motion.looseState() }
    if (!options.unseen) this.paint()
  }

  /** The frame drawn last, as data; null until one is drawn. */
  getPose(): VnextFrame | null {
    if (!this.drawn) return null
    const head = this.head?.painter.state()
    return structuredClone(head ? { ...this.drawn, head } : this.drawn)
  }

  /**
   * Draws a stored frame again; false for one of a figure with other loose parts, or of another painted head, or broken.
   * The next tick goes on from there with the body, but with a painted head's face and hair from where they were before. One stored without a painted head is drawn with the head turned as it says.
   */
  renderPose(frame: Readonly<VnextFrame>): boolean {
    if (this.disposed || frame.version !== 1 || !this.motion.fits(frame.loose)) return false
    checkPose(frame.pose)
    const painter = this.head?.painter
    // Kept by the head from here on: not the caller's own.
    const head = structuredClone(frame.head)
    if (painter?.ready() && head !== undefined && !painter.restore(head)) return false
    this.current = structuredClone(frame.pose)
    this.neckAsHead()
    this.motion.restore(this.current, frame.loose, () => {
      if (painter && (head === undefined || !painter.ready())) painter.update(this.headTurn(this.current), 0, { cut: true })
      return this.headHold(this.current)
    })
    // One that cannot be drawn now shows it when it is back.
    if (painter && head !== undefined && !painter.ready()) painter.restore(head)
    this.drawn = structuredClone({ version: 1, pose: frame.pose, loose: frame.loose })
    this.paint()
    return true
  }

  private paint(): void {
    if (!this.renderer || !this.drawn) return
    const view = this.viewNow()
    this.renderer.draw(this.motion, view, this.drawn.pose.blood, this.samples, this.headSheet(view))
  }

  /** The painted head where the figure as posed holds it. */
  private headSheet(view: Readonly<VnextView>): HeadSheet | null {
    const { head, figure: { manifest, surfaces }, motion, motion: { trunk } } = this
    if (!head?.painter.ready() || view.scale <= 0) return null
    const { painter } = head
    const size = 2 ** (Math.ceil(Math.log2(view.scale * Math.min(HEAD_SAMPLES, this.samples)) * HEAD_SIZES) / HEAD_SIZES)
    if (size !== head.size) {
      head.size = size
      painter.resize(size)
      head.relief = null
    }
    const relief = head.relief ??= new HeadRelief(manifest, surfaces, painter.region())
    const place = headPlace(trunk, manifest.drawing, painter, relief.region)
    relief.carry(trunk, place, motion.surfaces)
    const { region } = relief
    const times = place.w / region.w
    const [across, down] = [this.canvas.width / view.scale, this.canvas.height / view.scale]
    painter.frame({ x: (view.x - across / 2 - place.x) / times + region.x, y: (view.y - down / 2 - place.y) / times + region.y, w: across / times, h: down / times })
    return { painter, relief, place, pictured: headPlace(trunk, manifest.drawing, painter, painter.pictured()) }
  }

  private viewNow(): VnextView {
    if (this.view) return { ...this.view, scale: this.view.scale * this.pixelRatio }
    const { arms, legs, parts, drawing: { height: trunk, offsetX, center: [x] } } = this.figure.manifest
    const height = legs?.height ?? trunk
    // As high as the drawing, and as wide as the figure stands with its arms down, and its skirt.
    const skirts = parts.flatMap(p => p.role === 'skirt' ? [x - offsetX - p.plain!.x, p.plain!.x + p.plain!.w + offsetX - x] : [])
    const half = Math.max(...arms.map(arm => x - offsetX - arm.wrist[0] + 150 * arm.scale), ...skirts)
    return { x, y: height / 2, scale: Math.min(this.canvas.height / height, this.canvas.width / 2 / half) }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.dropHead()
    if (this.hadHead) HEAD_CANVASES.leave()
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.renderer?.dispose()
    this.renderer = null
  }
}
