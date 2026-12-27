// A vNext figure on a canvas. Used as FigurePlayer is: the page loads, sizes, sets values and calls tick().

import type { VnextFigure, VnextHand } from './load'
import type { LooseState } from './motion'
import type { VnextPose, VnextPosePatch } from './pose'
import type { VnextView } from './renderer'
import { FigureError } from '../package/errors'
import { checkHandFits } from './load'
import { FigureMotion } from './motion'
import { checkPose, easeVnextPose, patchPose, standingPose } from './pose'
import { VnextRenderer } from './renderer'
import { STEP } from './strand'

/** A breath, in seconds, as FigurePlayer's. */
const BREATH = 3.4
/** How soon a value asked for is half way there, in seconds. */
const EASE_HALF = 0.09
/** The longest gap between frames that is caught up on. */
const LONGEST_GAP = 0.25

/** The time gone by as the player takes it: none for what is no number or runs backwards, and never a long gap. */
function secondsOf(delta: number): number {
  return Number.isFinite(delta) ? Math.min(LONGEST_GAP, Math.max(0, delta)) : 0
}

/** A frame as data: what renderPose() draws again exactly, on the same figure. */
export interface VnextFrame {
  version: 1
  pose: VnextPose
  /** Where what hangs loose had got to. */
  loose: LooseState
}

export interface VnextPlayerOptions {
  /** Samples a pixel each way, 1…4; 2 unless told. */
  samples?: number
}

/**
 * Nothing is drawn until resize() has given the canvas its size. Each animation frame the page calls tick() with the
 * seconds since the last one. The canvas is clear where the figure is not, its colours premultiplied. dispose() lets the
 * graphics card's part go; the figure and hand stay whole for other players (closeVnext lets their pictures go).
 */
export class VnextPlayer {
  private readonly gl: WebGL2RenderingContext
  private readonly samples: number
  private figure: VnextFigure
  private motion: FigureMotion
  private renderer: VnextRenderer | null
  private target = standingPose()
  private current = standingPose()
  private drawn: VnextFrame | null = null
  private breathing = true
  private breathTime = 0
  /** Time not yet gone on by, less than a step of what hangs loose. */
  private left = 0
  private view: VnextView | null = null
  private pixelRatio = 1
  private disposed = false

  /** Throws a FigureError without WebGL2, a VnextPackageError for a figure made for another hand. */
  constructor(private readonly canvas: HTMLCanvasElement | OffscreenCanvas, figure: VnextFigure, private readonly hand: VnextHand, options: VnextPlayerOptions = {}) {
    checkHandFits(figure.surfaces, hand)
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false }) as WebGL2RenderingContext | null
    if (!gl) throw new FigureError('anime25dWebglFailed')
    this.gl = gl
    this.samples = Math.min(4, Math.max(1, options.samples ?? 2))
    this.figure = figure
    this.motion = new FigureMotion(figure.manifest, figure.surfaces, hand)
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

  /** Another figure in this one's place, in the same pose and drawn at once; this one stays if the other cannot be drawn. */
  replaceFigure(figure: VnextFigure): void {
    if (this.disposed) return
    checkHandFits(figure.surfaces, this.hand)
    const motion = new FigureMotion(figure.manifest, figure.surfaces, this.hand)
    const renderer = this.gl.isContextLost() ? null : new VnextRenderer(this.gl, figure, this.hand, motion)
    this.renderer?.dispose()
    this.figure = figure
    this.motion = motion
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
   * writes. What hangs loose goes on from where it was; with `cut` it hangs still, as after a change of shot.
   */
  drawPose(pose: Readonly<VnextPose>, deltaSeconds: number, options: { cut?: boolean } = {}): void {
    if (this.disposed) return
    checkPose(pose)
    if (options.cut) {
      this.motion.settle()
      this.left = 0
    }
    this.current = structuredClone(pose)
    this.go(this.current, secondsOf(deltaSeconds))
  }

  private go(pose: VnextPose, seconds: number): void {
    // A hair over, so that a frame of six steps does not come out as five and the rest.
    this.left += seconds
    const steps = Math.floor(this.left / STEP + 1e-6)
    this.left = Math.max(0, this.left - steps * STEP)
    this.motion.update(pose, steps)
    this.drawn = { version: 1, pose: structuredClone(pose), loose: this.motion.looseState() }
    this.paint()
  }

  /** The frame drawn last, as data; null until one is drawn. */
  getPose(): VnextFrame | null {
    return structuredClone(this.drawn)
  }

  /** Draws a stored frame again; false for one of a figure with other loose parts, or broken. The next tick goes on from there. */
  renderPose(frame: Readonly<VnextFrame>): boolean {
    if (this.disposed || frame.version !== 1 || !this.motion.fits(frame.loose)) return false
    checkPose(frame.pose)
    this.current = structuredClone(frame.pose)
    this.motion.restore(this.current, frame.loose)
    this.drawn = structuredClone(frame) as VnextFrame
    this.paint()
    return true
  }

  private paint(): void {
    if (!this.renderer || !this.drawn) return
    this.renderer.draw(this.motion, this.viewNow(), this.drawn.pose.blood, this.samples)
  }

  private viewNow(): VnextView {
    if (this.view) return { ...this.view, scale: this.view.scale * this.pixelRatio }
    const { arms, drawing: { height, offsetX, center: [x] } } = this.figure.manifest
    // As high as the drawing, and as wide as the figure stands with its arms down.
    const half = Math.max(...arms.map(arm => x - offsetX - arm.wrist[0] + 150 * arm.scale))
    return { x, y: height / 2, scale: Math.min(this.canvas.height / height, this.canvas.width / 2 / half) }
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.canvas.removeEventListener('webglcontextlost', this.lost)
    this.canvas.removeEventListener('webglcontextrestored', this.restored)
    this.renderer?.dispose()
    this.renderer = null
  }
}
