// The graphics card's half of a vNext frame: draws a FigureMotion's surfaces (shaders.ts tells how).

import type { Program } from './card'
import type { VnextManifest, VnextPart, VnextPicture } from './format'
import type { HeadSheet } from './headcard'
import type { VnextFigure, VnextHand } from './load'
import type { Vec3 } from './math'
import type { FigureMotion, PosedSurface } from './motion'
import type { Axis } from './round'
import { FigureError } from '../package/errors'
import { bindPicture, makeProgram, sampling } from './card'
import { isLow, isOfHead, isOnArm } from './format'
import { alongHead, armsAway, armsNear, armsOf, armsOut, armsShown, asked, beforeHead, frontsOf, upTo, wayBack } from './glasses'
import { HeadCard } from './headcard'
import { Lens } from './lens'
import { clamp, onLine, smoothstep, transform } from './math'
import { holderOf, overDrawing } from './neck'
import { axisOf, onNearHalf, takenAlong } from './round'
import { BEHIND_ALL, finishFragment, handFragment, KIND, linesFragment, ornamentFragment, SQUARE, squaresFragment, SURFACE_VERTEX, surfaceFragment, TRAIT, WHOLE_VERTEX } from './shaders'

/** Where the canvas looks: the drawing's point at its middle (figure x, drawing y), and canvas pixels to a drawing unit. */
export interface VnextView { x: number, y: number, scale: number }

/** Half a ring's front is what the drawing shows; from here on round, in radians from facing the viewer, it is painted anew. */
const RING_FRONT = Math.PI / 3

/** Half a line's width at most, in samples: every sample looks this far about it, so a view very close up has finer lines. */
const WIDEST_PEN = 10

/** The trunk's table stays bound here; the pictures go by the ones before it. */
const TRUNK_UNIT = 3
/** And the heights told by the drawing's columns here (load.ts). */
const HEIGHTS_UNIT = 4
/** And, while what is worn on a painted head is drawn, that head's ears. */
const EARS_UNIT = 5
/** The hair the left arm of glasses goes under, and after it the right one's. */
const UNDER_UNIT = 6

interface Drawn {
  posed: PosedSurface
  part: VnextPart
  vao: WebGLVertexArrayObject
  points: WebGLBuffer
  /** None for one the card carries, whose buffers all stay as they are. */
  light: WebGLBuffer | null
  buffers: WebGLBuffer[]
  tag: [number, number]
  /** Its first row in the table of heights, and how many columns that has. */
  heights: [number, number]
  /** Of an ornament, where in its points the vertices are that are seen to lie before the head. */
  before?: Uint32Array
  /** Of one that goes all round the head: what it goes round, and where in its points vertices all along it are. */
  round?: { axis: Axis, of: Uint32Array }
  /** And those of what goes on back along it, on the left and on the right. */
  arms?: [Uint32Array, Uint32Array]
  /** How far back its vertices are along its arms, and those of so much of both as is drawn apart straight on, and at most. */
  way?: { of: Float32Array, shares: string, front: [Uint32Array, Uint32Array], apart: [Uint32Array, Uint32Array] }
  /** Of one half hidden in hair, which places of the drawing its vertices are over, and the card's buffer of them. */
  over?: { buffer: WebGLBuffer, places: Float32Array }
}
interface Target { width: number, height: number, color: WebGLTexture, tags: WebGLTexture, lines: WebGLTexture, squares: WebGLTexture, depth: WebGLRenderbuffer, frame: WebGLFramebuffer, lineFrame: WebGLFramebuffer, squareFrame: WebGLFramebuffer }

export class VnextRenderer {
  private readonly surface: Program
  private readonly hand: Program
  /** What is worn on the head is drawn with, on a figure that has any. */
  private readonly ornament: Program | null = null
  /** What a painted head is drawn with, once there is one. */
  private sheet: HeadCard | null = null
  private readonly lines: Program
  private readonly squares: Program
  private readonly finish: Program
  private readonly textures: WebGLTexture[] = []
  private readonly atlas: WebGLTexture
  private readonly blood: WebGLTexture | null
  private readonly handFront: WebGLTexture
  private readonly handBack: WebGLTexture
  private readonly drawn: Drawn[] = []
  /** How the trunk carries what is on it (trunk.ts forCard), for the card. */
  private readonly trunk: WebGLTexture
  private readonly table: Float32Array
  private readonly lens: Lens
  private heights: WebGLTexture | null = null
  private readonly whole: WebGLVertexArrayObject
  /** What each part is to the search for lines (shaders.ts TRAIT), by its number in a tag. */
  private readonly traits = new Uint32Array(256)
  private readonly most: number
  private target: Target | null = null

  /** Throws a FigureError when the card refuses any of it; nothing is left behind then. */
  constructor(private readonly gl: WebGL2RenderingContext, private readonly figure: VnextFigure, private readonly sharedHand: VnextHand, motion: FigureMotion) {
    this.lens = new Lens(figure.manifest)
    this.most = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number)
    try {
      this.surface = makeProgram(gl, SURFACE_VERTEX, surfaceFragment)
      this.hand = makeProgram(gl, SURFACE_VERTEX, handFragment)
      if (motion.surfaces.some(s => s.ornament)) this.ornament = makeProgram(gl, SURFACE_VERTEX, ornamentFragment)
      this.lines = makeProgram(gl, WHOLE_VERTEX, linesFragment)
      this.squares = makeProgram(gl, WHOLE_VERTEX, squaresFragment)
      this.finish = makeProgram(gl, WHOLE_VERTEX, finishFragment)
      this.whole = gl.createVertexArray()!
      this.atlas = this.texture(figure.atlas)
      this.blood = figure.blood && this.texture(figure.blood)
      this.handFront = this.texture(sharedHand.front)
      this.handBack = this.texture(sharedHand.back)
      this.table = new Float32Array(motion.trunk.cardRows * 16)
      this.trunk = this.numbers(gl.RGBA32F, 4, motion.trunk.cardRows)
      const heights = figure.surfaces.flatMap(s => s.heights ?? [])
      if (heights.length > 0) {
        this.heights = this.numbers(gl.R32F, Math.max(...heights.map(row => row.length)), heights.length)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        heights.forEach((row, i) => gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, i, row.length, 1, gl.RED, gl.FLOAT, row))
      }
      motion.surfaces.forEach((posed, i) => {
        this.drawn.push(this.load(posed, i))
        this.traits[i + 1] = traitsOf(posed.surface.part, figure.manifest)
      })
      if (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()) throw new FigureError('anime25dPlaybackFailed')
    }
    catch (error) {
      this.dispose()
      throw error
    }
  }

  private texture(source: ImageBitmap): WebGLTexture {
    const { gl } = this
    if (source.width > this.most || source.height > this.most) throw new FigureError('anime25dPlaybackFailed')
    const texture = gl.createTexture()
    this.textures.push(texture)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    // Its colours as the bitmap has them (load.ts); these settings tell only for other sources than bitmaps.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, source)
    sampling(gl, gl.LINEAR)
    return texture
  }

  /** A table of numbers for the card, bound to be filled. */
  private numbers(format: number, columns: number, rows: number): WebGLTexture {
    const { gl } = this
    if (Math.max(rows, columns) > this.most) throw new FigureError('anime25dPlaybackFailed')
    const texture = gl.createTexture()
    this.textures.push(texture)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, columns, rows)
    sampling(gl, gl.NEAREST)
    return texture
  }

  /** A surface's buffers. Where its vertices are and their light change each frame, unless the card carries it; the rest never. */
  private load(posed: PosedSurface, i: number): Drawn {
    const { gl } = this
    const { part, drawn, handVertices } = posed.surface
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const buffers: WebGLBuffer[] = []
    const attribute = (at: number, size: number, data: Float32Array | number) => {
      const buffer = gl.createBuffer()
      buffers.push(buffer)
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      if (typeof data === 'number') gl.bufferData(gl.ARRAY_BUFFER, data, gl.STREAM_DRAW)
      else gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW)
      gl.enableVertexAttribArray(at)
      gl.vertexAttribPointer(at, size, gl.FLOAT, false, 0, 0)
      return buffer
    }
    const isHand = part.role === 'hand'
    const { restNormal } = posed
    const points = attribute(0, 3, restNormal ? posed.surface.positions : posed.points.byteLength)
    const light = restNormal ? null : attribute(1, 1, posed.light.byteLength)
    if (restNormal) attribute(5, 3, restNormal)
    attribute(2, 3, isHand ? this.sharedHand.painted : drawn)
    attribute(3, 1, posed.restLight)
    if (hasSides(part)) {
      const { around, side } = sidesOf(drawn, part.ring!, part.role === 'foot')
      attribute(4, 2, around)
      attribute(6, 1, side)
    }
    else {
      const more = isHand ? Float32Array.from({ length: posed.light.length * 2 }, (_, k) => k % 2 === 0 ? this.sharedHand.positions[k / 2 * 3 + 1]! : 0)
        : posed.surface.sides ?? (part.ring && isWorn(part) && !handVertices ? repainted(drawn, part.ring) : part.neck && neckWithin(drawn, part.neck))
      if (more) attribute(4, 2, more)
    }
    const along = part.ornament && alongHead(posed.surface.positions, part.ornament)
    if (along) attribute(8, 1, along)
    const way = along?.some(Boolean) && wayBack(posed.surface.positions, posed.triangles, along, part.ornament!)
    if (way) attribute(9, 1, way)
    const over = part.ornament?.window && { buffer: attribute(7, 2, posed.points.length / 3 * 8), places: new Float32Array(posed.points.length / 3 * 2) }
    const indices = gl.createBuffer()
    buffers.push(indices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, posed.triangles, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const above = this.figure.surfaces.slice(0, i).reduce((sum, s) => sum + (s.heights?.length ?? 0), 0)
    const kind = part.role === 'strand' && part.material !== 'lock' ? KIND.looseBand : KIND[part.material]
    return { ...(along && { before: beforeHead(posed.surface.positions, part.ornament!), arms: armsOf(along) }), ...(way && { way: { of: way, shares: '', front: [Uint32Array.of(), Uint32Array.of()], apart: [Uint32Array.of(), Uint32Array.of()] } }), ...(over && { over }), ...(part.ornament?.goesRound && { round: { axis: axisOf(posed.surface.positions, part.ornament), of: asked(posed.points.length / 3, () => true, ASKED_ROUND) } }), posed, part, vao, points, light, buffers, tag: [i + 1, kind], heights: [above, posed.surface.heights?.[0]?.length ?? 0] }
  }

  private sized(width: number, height: number): Target {
    const { gl } = this
    if (this.target?.width === width && this.target.height === height) return this.target
    this.dropTarget()
    const texture = (format: number, [across, down] = [width, height]) => {
      const made = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, made)
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, across!, down!)
      sampling(gl, gl.NEAREST)
      return made
    }
    const color = texture(gl.RGBA8)
    const tags = texture(gl.R32UI)
    const lines = texture(gl.R8)
    const squares = texture(gl.R8, [Math.ceil(width / SQUARE), Math.ceil(height / SQUARE)])
    const depth = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tags, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    const lineFrame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, lineFrame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lines, 0)
    const squareFrame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, squareFrame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, squares, 0)
    this.target = { width, height, color, tags, lines, squares, depth, frame, lineFrame, squareFrame }
    return this.target
  }

  /** How many samples a pixel gets each way at a canvas size, no more than `asked` nor than the card holds. */
  samplesFor(asked: number): number {
    const { canvas } = this.gl
    return Math.max(1, Math.min(Math.round(asked), Math.floor(this.most / Math.max(canvas.width, canvas.height, 1))))
  }

  /** Draws the surfaces as they are now, premultiplied, over nothing; `blood` is how much of it shows. */
  draw(motion: FigureMotion, view: Readonly<VnextView>, blood: number, asked: number, head: HeadSheet | null = null): void {
    const { gl } = this
    const { width, height } = gl.canvas
    if (width === 0 || height === 0 || gl.isContextLost()) return
    const samples = this.samplesFor(asked)
    const target = this.sized(width * samples, height * samples)
    const scale = view.scale * samples

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame)
    gl.viewport(0, 0, target.width, target.height)
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LESS)
    gl.depthMask(true)
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
    gl.clearBufferuiv(gl.COLOR, 1, [0, 0, 0, 0])
    gl.clearBufferfv(gl.DEPTH, 0, [1])
    const { center: [cx, cy], distance } = this.figure.manifest.drawing
    for (const program of [this.surface, this.hand]) {
      gl.useProgram(program.program)
      gl.uniform3f(program.at.u_eye!, cx, cy, distance)
      gl.uniform4f(program.at.u_view!, view.x - width / 2 / view.scale, view.y - height / 2 / view.scale, scale, scale)
      gl.uniform2f(program.at.u_size!, target.width, target.height)
      gl.uniform1f(program.at.u_middle!, motion.trunk.middle)
      gl.uniform2f(program.at.u_whole!, ...motion.trunk.whole)
      gl.uniform2f(program.at.u_lens!, this.lens.from, this.lens.to)
      this.bind(TRUNK_UNIT, this.trunk, program.at.u_trunk!)
    }
    motion.trunk.forCard(this.table)
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, this.table.length / 16, gl.RGBA, gl.FLOAT, this.table)
    this.useAtlas(this.blood ? blood : 0)
    let current: Program | null = null
    for (const drawn of this.drawn) {
      if (drawn.posed.ornament || (head && isOfHead(drawn.part))) continue
      const program = drawn.part.role === 'hand' ? this.hand : this.surface
      if (program !== current) gl.useProgram(program.program)
      if (program !== current && program === this.hand) this.useHand()
      else if (program !== current) this.useAtlas(this.blood ? blood : 0)
      current = program
      this.setPart(program, drawn, motion)
      gl.bindVertexArray(drawn.vao)
      this.fill(drawn)
      gl.drawElements(gl.TRIANGLES, drawn.posed.triangles.length, gl.UNSIGNED_SHORT, 0)
    }

    const looking = [view.x - width / 2 / view.scale, view.y - height / 2 / view.scale, scale, scale] as const
    if (head) {
      const card = this.sheet ??= new HeadCard(gl)
      card.take(head.painter)
      card.lay('back', head, looking, target)
      this.drawOrnaments(looking, target, head, true)
      card.lay('front', head, looking, target)
    }
    this.drawOrnaments(looking, target, head, false)

    gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(this.whole)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.lineFrame)
    gl.useProgram(this.lines.program)
    this.bind(0, target.tags, this.lines.at.u_tags!)
    this.bind(1, target.color, this.lines.at.u_colors!)
    gl.uniform4uiv(this.lines.at['u_traits[0]']!, this.traits)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.squareFrame)
    gl.viewport(0, 0, Math.ceil(target.width / SQUARE), Math.ceil(target.height / SQUARE))
    gl.useProgram(this.squares.program)
    this.bind(0, target.lines, this.squares.at.u_lines!)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.finish.program)
    this.bind(0, target.tags, this.finish.at.u_tags!)
    this.bind(1, target.color, this.finish.at.u_colors!)
    this.bind(2, target.lines, this.finish.at.u_lines!)
    this.bind(3, target.squares, this.finish.at.u_squares!)
    gl.uniform4uiv(this.finish.at['u_traits[0]']!, this.traits)
    gl.uniform1i(this.finish.at.u_samples!, samples)
    gl.uniform1i(this.finish.at.u_pen!, Math.min(WIDEST_PEN, Math.max(1, Math.round(0.62 * scale))))
    this.inkNeck(head, looking)
    const reach = Math.round(3.2 * scale)
    gl.uniform4i(this.finish.at.u_shade!, Math.round(-0.5 * reach), Math.round(-reach), Math.round(-reach), Math.round(-1.6 * reach))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  /** The line round the neck under a painted head goes on from the one round its face, in the same colour; further down it is as everywhere. */
  private inkNeck(head: HeadSheet | null, [left, top, scale]: readonly [number, number, number, number]): void {
    const { gl, finish: { at } } = this
    const ink = head?.painter.ink
    gl.uniform4f(at.u_neckInk!, ...(ink ? [ink[0] / 255, ink[1] / 255, ink[2] / 255] as const : [0, 0, 0] as const), Number(!!ink))
    if (!head || !ink) return
    const { chin, shoulder } = this.figure.manifest.landmarks
    const region = head.painter.region()
    const [x, y] = [0, 1].map(i => head.place[i === 0 ? 'x' : 'y'] + (head.painter.pivot[i]! - region[i === 0 ? 'x' : 'y']) / region.w * head.place.w) as [number, number]
    gl.uniform3f(at.u_neck!, (x - left) * scale, (y - top) * scale, (shoulder - chin) * head.place.w / region.w * scale)
  }

  /** Hands the card where a surface's vertices are and their light, unless it carries it itself. */
  private fill({ light, points, posed }: Drawn, at = posed.points): void {
    const { gl } = this
    if (!light) return
    gl.bindBuffer(gl.ARRAY_BUFFER, points)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, at)
    gl.bindBuffer(gl.ARRAY_BUFFER, light)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.light)
  }

  /**
   * Draws what is worn on the head, over all that is there already. A painted head is as deep as a figure's roughly is:
   * what it holds is brought before it, but for what has turned away from the viewer; and what hangs behind the figure
   * (`behind`) is laid flat on the hair there.
   */
  private drawOrnaments(looking: readonly [number, number, number, number], { width, height }: Target, head: HeadSheet | null, behind: boolean): void {
    const { gl, ornament: program } = this
    if (!program) return
    const { at } = program
    const { center: [cx, cy], distance } = this.figure.manifest.drawing
    gl.useProgram(program.program)
    gl.uniform3f(at.u_eye!, cx, cy, distance)
    gl.uniform4f(at.u_view!, ...looking)
    gl.uniform2f(at.u_size!, width, height)
    // They are as the viewer sees them already.
    gl.uniform2f(at.u_whole!, 1, 0)
    gl.uniform1f(at.u_middle!, 0)
    gl.uniform2f(at.u_lens!, this.lens.from, this.lens.to)
    gl.uniform1i(at.u_carried!, 0)
    this.bind(TRUNK_UNIT, this.trunk, at.u_trunk!)
    this.bind(0, this.atlas, at.u_atlas!)
    gl.enable(gl.BLEND)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    const lifts = new Map<Drawn, number>()
    for (const drawn of this.drawn) {
      const { part: { ornament, picture }, posed } = drawn
      if (!ornament || !posed.ornament!.shown) continue
      const held = head?.painter.ornaments.find(({ key }) => key === ornament.key)
      if ((held?.behind ?? false) !== behind) continue
      const { x, y, w, h } = head?.pictured ?? { x: 0, y: 0, w: 1, h: 1 }
      const over = held?.over ? this.sheet?.picture(held.over) : null
      const face = !behind && head?.painter.holding().ornaments[holderOf(head.painter.ornaments, ornament)]?.past ? this.sheet?.picture('face') : null
      const ears = held?.ears ? this.sheet?.picture('ears') : null
      this.bind(1, over ?? this.atlas, at.u_over!)
      this.bind(2, face ?? (ears && this.sheet?.picture('face')) ?? this.atlas, at.u_face!)
      this.bind(EARS_UNIT, ears ?? this.atlas, at.u_ears!)
      gl.uniform3i(at.u_covered!, Number(!!over), Number(!!face), Number(!!ears))
      // An arm told what hair it goes under comes out by that alone.
      const under = held && !behind ? held.under : [false, false] as const
      const told = under.map(which => which !== false)
      const [left, right, ends] = held ? armsShown(held.arms.map((shown, i) => shown && !told[i]), head!.painter.holding().turn) : [0, 0, 0]
      const onEars = !!posed.ornament!.hold.arms?.every(Boolean)
      // Of ends that lie on the ears the bend alone goes: the rest does not hang free.
      gl.uniform4f(at.u_arms!, left, right, ends, onEars ? 1.8 : 1)
      const away = armsAway(held?.glasses ? head!.painter.holding().turn.yaw : 0)
      gl.uniform4f(at.u_away!, ...away)
      gl.uniform4f(at.u_headPlace!, x, y, w, h)
      gl.uniform4f(at['u_picture.place']!, picture!.x, picture!.y, picture!.w, picture!.h)
      gl.uniform2f(at['u_picture.at']!, picture!.u, picture!.v)
      gl.uniform1f(at.u_fine!, ornament.fine)
      const { window, windowFine = ornament.fine } = ornament
      gl.uniform1i(at.u_windowed!, Number(!!window))
      if (window) {
        const { buffer, places } = drawn.over!
        overDrawing(posed.ornament!.hold, posed.points, this.figure.manifest.drawing, places, posed.ornament!.rests?.shares)
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, places)
        gl.uniform4f(at['u_window.place']!, window.x, window.y, window.w, window.h)
        gl.uniform2f(at['u_window.at']!, window.u, window.v)
        gl.uniform1f(at.u_windowFine!, windowFine)
      }
      gl.uniform1f(at.u_sided!, posed.ornament!.sided)
      gl.uniform2f(at.u_turned!, ornament.turned ?? 0, ornament.turned && head ? smoothstep(0, 0.18, Math.abs(head.painter.holding().turn.yaw)) : 0)
      gl.uniform2i(at.u_tag!, drawn.tag[0], onEars ? KIND.resting : drawn.tag[1])
      // What is on a thing that goes round the head goes behind that where the thing does, and is as much nearer before it.
      const ring = behind ? undefined : this.drawn.find(({ round, part, posed }) => round && posed.ornament!.shown && (part.ornament!.key === ornament.key || part.ornament!.key === ornament.from))
      const round = ring ? takenAlong(ring.round!.axis, ring.posed.ornament!.hold) : null
      const eye: Vec3 = [cx, -cy, distance]
      const lift = (points: Float32Array, of: Uint32Array) => head && !behind ? head.relief.lift(head.place, points, of) : 0
      const nearer = (of: Uint32Array) => lift(posed.points, of) * smoothstep(...AWAY, posed.ornament!.facing)
      let bias = nearer(drawn.before!)
      if (ring && round) {
        // Of what goes round there is always a half before the head, wherever it was drawn.
        if (!lifts.has(ring)) lifts.set(ring, lift(ring.posed.points, onNearHalf(ring.posed.points, ring.round!.of, round, eye)))
        // What hangs from it hangs down on one side of the head, however that leans: all of it goes with its pin.
        const pin = ornament.swing && Float32Array.from(transform(posed.ornament!.hold, ...ornament.swing.joints[0]!))
        const over = pin ? drawn.before! : onNearHalf(posed.points, drawn.before!, round, eye)
        bias = pin && onNearHalf(pin, Uint32Array.of(0), round, eye).length === 0 ? -BEHIND_ALL : Math.max(lifts.get(ring)!, ring === drawn ? 0 : lift(posed.points, over))
      }
      const halved = !ornament.swing && round
      gl.uniform1i(at.u_round!, Number(!!halved))
      if (halved) {
        gl.uniform3f(at.u_roundMiddle!, ...halved.middle)
        gl.uniform3f(at.u_roundUp!, ...halved.up)
      }
      gl.uniform1f(at.u_bias!, bias)
      // An arm that comes before the hair is before the head there too: what of the ear it goes behind is painted over it.
      const [onLeft, onRight] = drawn.arms!.map((of, i) => [left, right][i]! > 0 ? Math.max(0, nearer(of) - bias) : 0) as [number, number]
      gl.uniform2f(at.u_armBias!, onLeft, onRight)
      gl.bindVertexArray(drawn.vao)
      this.fill(drawn, behind ? head!.relief.flat(head!.place, posed.points) : posed.points)
      const { armFronts = [0, 0] } = ornament
      const shares = armsOut(armFronts, told, held && !behind ? head!.painter.holding().turn.yaw : 0)
      const { way } = drawn
      const apart = !!way && !!held && !behind && shares.some(share => share > 0)
      gl.uniform2f(at.u_fronts!, upTo(armFronts[0]!), upTo(armFronts[1]!))
      gl.uniform3f(at.u_apart!, apart ? upTo(shares[0]) : 0, apart ? upTo(shares[1]) : 0, 0)
      gl.uniform2f(at.u_ends!, ...shares.map((share, i) => told[i] ? 1 + share : 0) as [number, number])
      gl.uniform2f(at.u_frontBias!, 0, 0)
      under.forEach((which, i) => this.bind(UNDER_UNIT + i, (which && this.sheet?.picture(which)) || this.atlas, at[i === 0 ? 'u_leftUnder' : 'u_rightUnder']!))
      gl.drawElements(gl.TRIANGLES, posed.triangles.length, gl.UNSIGNED_SHORT, 0)
      if (!apart) continue
      // So much of its arms as comes before some of the hair once more by itself, as near as that is to be.
      // One that comes out as the head turns is soon as near as all of it is to be, or its front would come nearer in steps.
      const lifted = armFronts.map((share, i) => told[i] ? 1 : share) as [number, number]
      if (way.shares !== lifted.join()) Object.assign(way, { shares: lifted.join(), front: frontsOf(way.of, posed.triangles, armFronts), apart: frontsOf(way.of, posed.triangles, lifted) })
      const near = armsNear(told, head!.painter.holding().turn.yaw)
      gl.uniform3f(at.u_apart!, upTo(shares[0]), upTo(shares[1]), 1)
      gl.uniform2i(at.u_under!, Number(!!under[0]), Number(!!under[1]))
      gl.uniform2f(at.u_armBias!, 0, 0)
      gl.uniform2f(at.u_frontBias!, ...way.front.map((of, i) => {
        const front = Math.max(0, nearer(of) - bias)
        return near[i]! > 0 ? front + (Math.max(0, nearer(way.apart[i]!) - bias) - front) * near[i]! : front
      }) as [number, number])
      gl.drawElements(gl.TRIANGLES, posed.triangles.length, gl.UNSIGNED_SHORT, 0)
    }
    gl.disable(gl.BLEND)
  }

  /** Lets go of what a painted head was drawn with. */
  dropHead(): void {
    this.sheet?.dispose()
    this.sheet = null
  }

  private bind(unit: number, texture: WebGLTexture, at: WebGLUniformLocation): void {
    bindPicture(this.gl, unit, texture, at)
  }

  private useAtlas(blood: number): void {
    const { gl } = this
    gl.useProgram(this.surface.program)
    this.bind(0, this.atlas, this.surface.at.u_atlas!)
    this.bind(1, this.blood ?? this.atlas, this.surface.at.u_blood!)
    this.bind(HEIGHTS_UNIT, this.heights ?? this.trunk, this.surface.at.u_heights!)
    gl.uniform1f(this.surface.at.u_bloodShare!, blood)
  }

  private useHand(): void {
    const { gl } = this
    this.bind(0, this.handFront, this.hand.at.u_front!)
    this.bind(1, this.handBack, this.hand.at.u_behind!)
    const [r, g, b] = this.sharedHand.tone
    gl.uniform3f(this.hand.at.u_handTone!, r / 255, g / 255, b / 255)
  }

  private setPart(program: Program, { part, tag, light, heights, posed: { away, facing } }: Drawn, { near, turned, nodded }: FigureMotion): void {
    const { gl } = this
    const { at } = program
    gl.uniform2i(at.u_tag!, ...tag)
    gl.uniform1f(at.u_bias!, part.bias)
    gl.uniform1i(at.u_carried!, Number(!light))
    if (part.role === 'hand') {
      const { tone, wristTone } = this.figure.manifest.arms[part.side!].hand
      gl.uniform3f(at.u_tone!, tone[0] / 255, tone[1] / 255, tone[2] / 255)
      gl.uniform3f(at.u_wristTone!, wristTone[0] / 255, wristTone[1] / 255, wristTone[2] / 255)
      return
    }
    const picture = (name: string, p: VnextPicture | undefined) => {
      if (!p) return
      gl.uniform4f(at[`${name}.place`]!, p.x, p.y, p.w, p.h)
      gl.uniform2f(at[`${name}.at`]!, p.u, p.v)
    }
    picture('u_picture', part.picture)
    picture('u_plain', part.plain)
    picture('u_back', part.back)
    picture('u_raised', part.raised?.picture)
    const lining = part.raised?.lining
    gl.uniform4f(at.u_lining!, (lining?.[0] ?? 0) / 255, (lining?.[1] ?? 0) / 255, (lining?.[2] ?? 0) / 255, lining ? facing : 0)
    gl.uniform2i(at.u_worn!, Number(!!part.raised), Number(!!part.covered))
    gl.uniform2i(at.u_table!, ...heights)
    const rings = part.ring !== undefined && isWorn(part)
    gl.uniform3i(at.u_has!, Number(!!part.plain), Number(!!part.back), Number(rings))
    gl.uniform4f(at.u_lifted!, 1 - near[0], 1 - near[1], part.split ?? -1, isOnArm(part.role) ? 1 - near[part.side!] : 0)
    const skin = part.material === 'skin'
    // Between the folds of cloth with gaps, what is all but clear shows once it has turned.
    const least = (part.gaps ? 120 - 113 * Math.min(1, 1.5 * away) : 120) / 255
    gl.uniform3f(at.u_cut!, skin ? 100 / 255 : least, skin || part.plain ? 0 : 205 / 255, skin ? 0.15 : 0.42)
    gl.uniform1i(at.u_frontOnly!, Number(!!part.frontOnly))
    // Nodding shows no more of its sides than are above the chin.
    if (part.neck) gl.uniform4f(at.u_neck!, smoothstep(3, 16, turned), part.neck.at(-1)![0], smoothstep(2, 9, nodded), part.neck[0]![0] + 14)
    else gl.uniform4f(at.u_neck!, 0, 0, 0, 0)
    gl.uniform3i(at.u_low!, Number(hasSides(part)), Number(part.role === 'skirt'), Number(!!part.open))
    gl.uniform4f(at.u_sides!, away, least, this.lens.from, part.hemEven ?? 0)
    gl.uniform2f(at.u_join!, ...joinOf(part, this.figure.manifest))
  }

  private dropTarget(): void {
    const { gl, target } = this
    if (!target) return
    for (const texture of [target.color, target.tags, target.lines, target.squares]) gl.deleteTexture(texture)
    gl.deleteRenderbuffer(target.depth)
    gl.deleteFramebuffer(target.frame)
    gl.deleteFramebuffer(target.lineFrame)
    gl.deleteFramebuffer(target.squareFrame)
    this.target = null
  }

  dispose(): void {
    const { gl } = this
    this.dropTarget()
    this.dropHead()
    for (const { vao, buffers } of this.drawn) {
      gl.deleteVertexArray(vao)
      for (const buffer of buffers) gl.deleteBuffer(buffer)
    }
    this.drawn.length = 0
    for (const texture of this.textures) gl.deleteTexture(texture)
    this.textures.length = 0
    for (const made of [this.surface, this.hand, this.ornament, this.lines, this.squares, this.finish]) {
      if (made) gl.deleteProgram(made.program)
    }
    if (this.whole) gl.deleteVertexArray(this.whole)
  }
}

/** Of how many vertices of what goes round the head it is asked how far each is behind the front there: those at its sides, where that changes fastest, are to be among them. */
const ASKED_ROUND = 4000
/** From facing the viewer this much to this much, what is worn on the head is behind it once it has turned away. */
const AWAY = [-0.3, -0.1] as const

/** Whether a part of the legs is painted anew round its sides. */
function hasSides({ role }: VnextPart): boolean {
  return isLow(role) && role !== 'onLeg' && role !== 'onFoot'
}

/** Whether a surface of rings is worn on an arm, and painted anew round its far side. */
function isWorn({ role }: VnextPart): boolean {
  return isOnArm(role) && role !== 'arm'
}

/** Where along a pair of trousers its light tells: the seat and the two legs are one cloth, with no jump in it where they meet. */
function joinOf({ role }: VnextPart, { legs }: VnextManifest): [number, number] {
  if (!legs?.trousers || (role !== 'pelvis' && role !== 'leg')) return [0, 0]
  const { waist, crotch, bones: [left, right] } = legs
  const apart = right.hip[0] - left.hip[0]
  return role === 'leg' ? [crotch, crotch + 0.6 * apart] : [Math.max(crotch - 0.55 * apart, waist + 20), waist]
}

function traitsOf({ role, material }: VnextPart, { legs }: VnextManifest): number {
  if (role === 'body') return TRAIT.body | TRAIT.above
  if (role === 'trunk' && material === 'cloth') return TRAIT.above
  if (role === 'pelvis' || role === 'skirt') return TRAIT.below | (legs!.trousers ? TRAIT.trousers : 0) | (role === 'pelvis' ? TRAIT.pelvis : 0)
  return role === 'trunk' && (material === 'band' || material === 'garment' || material === 'ornament') ? TRAIT.worn : 0
}

/** The neck's own colour is taken a little inside of where it was measured: this much of its width. */
const NECK_MARGIN = 0.05

/** For each vertex of the body, from which drawing x to which the neck's own colour goes at its height. */
export function neckWithin(drawn: Float32Array, neck: [number, number, number][]): Float32Array {
  const [heights, lefts, rights] = [0, 1, 2].map(i => neck.map(row => row[i]!)) as [number[], number[], number[]]
  const out = new Float32Array(drawn.length / 3 * 2)
  for (let v = 0; v < out.length / 2; v++) {
    const y = clamp(drawn[v * 3 + 1]!, heights[0]!, heights.at(-1)!)
    const left = onLine(heights, lefts, y)
    const right = onLine(heights, rights, y)
    out[v * 2] = left + (right - left) * NECK_MARGIN
    out[v * 2 + 1] = right - (right - left) * NECK_MARGIN
  }
  return out
}

/**
 * For each vertex of a ring, the drawing x it is painted from once the arm is lifted, and how much: nothing over the
 * front, all of it past the front's edge, and even at rest (2) behind, which was never drawn.
 */
export function repainted(drawn: Float32Array, ring: number): Float32Array {
  const out = new Float32Array(drawn.length / 3 * 2)
  const edge = Math.sin(RING_FRONT)
  for (let r = 0; r < out.length / 2; r += ring) {
    let low = Infinity
    let high = -Infinity
    for (let i = r; i < r + ring; i++) {
      low = Math.min(low, drawn[i * 3]!)
      high = Math.max(high, drawn[i * 3]!)
    }
    for (let i = 0; i < ring; i++) {
      const round = 2 * Math.PI * i / ring
      const angle = Math.atan2(Math.cos(round), Math.sin(round))
      const away = Math.abs(angle)
      // Past the edge the drawing is read back inward, and forth again.
      let across = away <= RING_FRONT ? Math.sin(away) : edge - (away - RING_FRONT)
      if (across < -edge) across = -2 * edge - across
      out[(r + i) * 2] = (low + high) / 2 + (angle < 0 ? -1 : 1) * across * (high - low) / 2
      out[(r + i) * 2 + 1] = Math.min(1, Math.max(0, (away - RING_FRONT) / 0.12)) + (away > Math.PI / 2 ? 1 : 0)
    }
  }
  return out
}

/**
 * For each vertex of a ring of the legs, the drawing x it is painted from once it has turned and how much, as
 * repainted(); and how far round to the side it is: 0 where the front ends, 1 at the outline, 10 and on behind.
 */
export function sidesOf(drawn: Float32Array, ring: number, foot: boolean): { around: Float32Array, side: Float32Array } {
  const around = repainted(drawn, ring)
  const side = new Float32Array(drawn.length / 3)
  const edge = Math.sin(RING_FRONT)
  for (let i = 0; i < ring; i++) {
    const round = 2 * Math.PI * i / ring
    const angle = Math.atan2(Math.cos(round), Math.sin(round))
    const away = Math.abs(angle)
    const behind = away > Math.PI / 2 + 0.01
    for (let v = i; v < side.length; v += ring) {
      side[v] = behind ? 10 + (away - Math.PI / 2) / (Math.PI / 2) : (away - RING_FRONT) / (Math.PI / 2 - RING_FRONT)
      around[v * 2 + 1] = Math.min(1, Math.max(0, (away - RING_FRONT) / 0.12)) + (behind ? 1 : 0)
      if (!foot || away <= RING_FRONT) continue
      // A shoe has its buckle once: what stands at its edge is carried back, not the whole of it folded.
      const first = v - i
      let [low, high] = [Infinity, -Infinity]
      for (let o = first; o < first + ring; o++) {
        low = Math.min(low, drawn[o * 3]!)
        high = Math.max(high, drawn[o * 3]!)
      }
      around[v * 2] = (low + high) / 2 + Math.sign(angle) * (edge + (0.95 - edge) * Math.min(1, (away - RING_FRONT) / RING_FRONT)) * (high - low) / 2
    }
  }
  return { around, side }
}
