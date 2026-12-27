// The graphics card's half of a vNext frame: draws a FigureMotion's surfaces (shaders.ts tells how).

import type { HeadPainter, HeadPicture, Region } from './face'
import type { VnextManifest, VnextPart, VnextPicture } from './format'
import type { VnextFigure, VnextHand } from './load'
import type { FigureMotion, PosedSurface } from './motion'
import type { HeadRelief } from './relief'
import { FigureError } from '../package/errors'
import { isLow, isOfHead, isOnArm } from './format'
import { Lens } from './lens'
import { clamp, onLine, smoothstep } from './math'
import { RELIEF_COLUMNS, RELIEF_ROWS } from './relief'
import { finishFragment, handFragment, HEAD_VERTEX, headFragment, KIND, linesFragment, SURFACE_VERTEX, surfaceFragment, TRAIT, WHOLE_VERTEX } from './shaders'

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

interface Program { program: WebGLProgram, at: Record<string, WebGLUniformLocation | null> }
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
}
interface Sheet { program: Program, vao: WebGLVertexArrayObject, depths: WebGLBuffer, buffers: WebGLBuffer[], count: number, textures: Record<HeadPicture, WebGLTexture> }
interface Target { width: number, height: number, color: WebGLTexture, tags: WebGLTexture, lines: WebGLTexture, depth: WebGLRenderbuffer, frame: WebGLFramebuffer, lineFrame: WebGLFramebuffer }

/** A painted head as it is to be drawn: where its pictures lie as the viewer sees them, and how deep. */
export interface HeadSheet {
  painter: HeadPainter
  relief: HeadRelief
  place: Readonly<Region>
}

export class VnextRenderer {
  private readonly surface: Program
  private readonly hand: Program
  /** What a painted head is drawn with, once there is one. */
  private sheet: Sheet | null = null
  private readonly lines: Program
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
      this.surface = this.program(SURFACE_VERTEX, surfaceFragment)
      this.hand = this.program(SURFACE_VERTEX, handFragment)
      this.lines = this.program(WHOLE_VERTEX, linesFragment)
      this.finish = this.program(WHOLE_VERTEX, finishFragment)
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

  private program(vertex: string, fragment: string): Program {
    const { gl } = this
    const program = gl.createProgram()
    for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!
      gl.shaderSource(shader, source)
      gl.compileShader(shader)
      gl.attachShader(program, shader)
      gl.deleteShader(shader)
    }
    gl.linkProgram(program)
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) {
      const why = [...gl.getAttachedShaders(program) ?? []].map(s => gl.getShaderInfoLog(s)).join('\n') || gl.getProgramInfoLog(program)
      gl.deleteProgram(program)
      throw new FigureError('anime25dPlaybackFailed', { reason: why ?? '' })
    }
    const at: Program['at'] = {}
    const count = gl.isContextLost() ? 0 : gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS) as number
    for (let i = 0; i < count; i++) {
      const { name } = gl.getActiveUniform(program, i)!
      at[name] = gl.getUniformLocation(program, name)
    }
    return { program, at }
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
    this.sampling(gl.LINEAR)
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
    this.sampling(gl.NEAREST)
    return texture
  }

  private sampling(filter: number): void {
    const { gl } = this
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE)
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE)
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
    if (isHand) { attribute(4, 2, Float32Array.from({ length: posed.light.length * 2 }, (_, k) => k % 2 === 0 ? this.sharedHand.positions[k / 2 * 3 + 1]! : 0))
}
    else if (hasSides(part)) {
      const { around, side } = sidesOf(drawn, part.ring!, part.role === 'foot')
      attribute(4, 2, around)
      attribute(6, 1, side)
    }
    else if (part.ring && isWorn(part) && !handVertices) { attribute(4, 2, repainted(drawn, part.ring))
}
    else if (part.neck) { attribute(4, 2, neckWithin(drawn, part.neck))
}
    const indices = gl.createBuffer()
    buffers.push(indices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, posed.triangles, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const above = this.figure.surfaces.slice(0, i).reduce((sum, s) => sum + (s.heights?.length ?? 0), 0)
    const kind = part.role === 'strand' && part.material !== 'lock' ? KIND.looseBand : KIND[part.material]
    return { posed, part, vao, points, light, buffers, tag: [i + 1, kind], heights: [above, posed.surface.heights?.[0]?.length ?? 0] }
  }

  private sized(width: number, height: number): Target {
    const { gl } = this
    if (this.target?.width === width && this.target.height === height) return this.target
    this.dropTarget()
    const texture = (format: number) => {
      const made = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, made)
      gl.texStorage2D(gl.TEXTURE_2D, 1, format, width, height)
      this.sampling(gl.NEAREST)
      return made
    }
    const color = texture(gl.RGBA8)
    const tags = texture(gl.R32UI)
    const lines = texture(gl.R8)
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
    this.target = { width, height, color, tags, lines, depth, frame, lineFrame }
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
      if (head && isOfHead(drawn.part)) continue
      const program = drawn.part.role === 'hand' ? this.hand : this.surface
      if (program !== current) gl.useProgram(program.program)
      if (program !== current && program === this.hand) this.useHand()
      else if (program !== current) this.useAtlas(this.blood ? blood : 0)
      current = program
      this.setPart(program, drawn, motion)
      gl.bindVertexArray(drawn.vao)
      if (drawn.light) {
        gl.bindBuffer(gl.ARRAY_BUFFER, drawn.points)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, drawn.posed.points)
        gl.bindBuffer(gl.ARRAY_BUFFER, drawn.light)
        gl.bufferSubData(gl.ARRAY_BUFFER, 0, drawn.posed.light)
      }
      gl.drawElements(gl.TRIANGLES, drawn.posed.triangles.length, gl.UNSIGNED_SHORT, 0)
    }

    if (head) this.drawHead(head, [view.x - width / 2 / view.scale, view.y - height / 2 / view.scale, scale, scale], target)

    gl.disable(gl.DEPTH_TEST)
    gl.bindVertexArray(this.whole)
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.lineFrame)
    gl.useProgram(this.lines.program)
    this.bind(0, target.tags, this.lines.at.u_tags!)
    this.bind(1, target.color, this.lines.at.u_colors!)
    gl.uniform4uiv(this.lines.at['u_traits[0]']!, this.traits)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.finish.program)
    this.bind(0, target.tags, this.finish.at.u_tags!)
    this.bind(1, target.color, this.finish.at.u_colors!)
    this.bind(2, target.lines, this.finish.at.u_lines!)
    gl.uniform4uiv(this.finish.at['u_traits[0]']!, this.traits)
    gl.uniform1i(this.finish.at.u_samples!, samples)
    gl.uniform1i(this.finish.at.u_pen!, Math.min(WIDEST_PEN, Math.max(1, Math.round(0.62 * scale))))
    const reach = Math.round(3.2 * scale)
    gl.uniform4i(this.finish.at.u_shade!, Math.round(-0.5 * reach), Math.round(-reach), Math.round(-reach), Math.round(-1.6 * reach))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  /** The sheet a painted head is drawn on: a grid with a vertex in the middle of each cell of its relief, stretched to its edges. */
  private makeSheet(): Sheet {
    const { gl } = this
    const program = this.program(HEAD_VERTEX, headFragment)
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const buffer = (kind: number, data: BufferSource | number, usage: number) => {
      const made = gl.createBuffer()
      gl.bindBuffer(kind, made)
      gl.bufferData(kind, data as BufferSource, usage)
      return made
    }
    const across = (i: number, count: number) => i === 0 ? 0 : i === count - 1 ? 1 : (i + 0.5) / count
    const cells = RELIEF_COLUMNS * RELIEF_ROWS
    const places = buffer(gl.ARRAY_BUFFER, Float32Array.from({ length: cells * 2 }, (_, i) => i % 2 === 0 ? across((i / 2) % RELIEF_COLUMNS, RELIEF_COLUMNS) : across(Math.floor(i / 2 / RELIEF_COLUMNS), RELIEF_ROWS)), gl.STATIC_DRAW)
    gl.enableVertexAttribArray(0)
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0)
    const depths = buffer(gl.ARRAY_BUFFER, cells * 8, gl.STREAM_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0)
    const triangles: number[] = []
    for (let row = 0; row < RELIEF_ROWS - 1; row++) {
      for (let column = 0; column < RELIEF_COLUMNS - 1; column++) {
        const a = row * RELIEF_COLUMNS + column
        triangles.push(a, a + 1, a + RELIEF_COLUMNS, a + 1, a + RELIEF_COLUMNS + 1, a + RELIEF_COLUMNS)
      }
    }
    const indices = buffer(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(triangles), gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const texture = () => {
      const made = gl.createTexture()
      gl.bindTexture(gl.TEXTURE_2D, made)
      this.sampling(gl.LINEAR)
      return made
    }
    return { program, vao, depths, buffers: [places, depths, indices], count: triangles.length, textures: { back: texture(), front: texture(), whole: texture() } }
  }

  /** Lays the head's pictures over the figure where they are nearer: first what hangs behind it, then the rest. */
  private drawHead({ painter, relief, place }: HeadSheet, view: [number, number, number, number], target: Target): void {
    const { gl } = this
    const sheet = this.sheet ??= this.makeSheet()
    const has = { back: false, front: false, whole: false }
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    painter.pictures((which, canvas) => {
      gl.activeTexture(gl.TEXTURE0)
      gl.bindTexture(gl.TEXTURE_2D, sheet.textures[which])
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
      has[which] = true
    })
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    const { program, at } = sheet.program
    gl.useProgram(program)
    gl.uniform4f(at.u_place!, place.x, place.y, place.w, place.h)
    gl.uniform4f(at.u_view!, ...view)
    gl.uniform2f(at.u_size!, target.width, target.height)
    gl.bindVertexArray(sheet.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, sheet.depths)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, relief.depths)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    for (const half of ['back', 'front'] as const) {
      if (!has[half]) continue
      this.bind(0, sheet.textures[half], at.u_head!)
      this.bind(1, sheet.textures[half === 'front' && has.whole ? 'whole' : half], at.u_whole!)
      gl.uniform1f(at.u_back!, half === 'back' ? 1 : 0)
      gl.uniform1i(at.u_tagging!, 0)
      gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE])
      gl.enable(gl.BLEND)
      gl.depthMask(false)
      gl.drawElements(gl.TRIANGLES, sheet.count, gl.UNSIGNED_SHORT, 0)
      gl.uniform1i(at.u_tagging!, 1)
      gl.drawBuffers([gl.NONE, gl.COLOR_ATTACHMENT1])
      gl.disable(gl.BLEND)
      gl.depthMask(true)
      gl.drawElements(gl.TRIANGLES, sheet.count, gl.UNSIGNED_SHORT, 0)
    }
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
  }

  /** Lets go of what a painted head was drawn with. */
  dropHead(): void {
    const { gl, sheet } = this
    if (!sheet) return
    gl.deleteProgram(sheet.program.program)
    gl.deleteVertexArray(sheet.vao)
    for (const buffer of sheet.buffers) gl.deleteBuffer(buffer)
    for (const texture of Object.values(sheet.textures)) gl.deleteTexture(texture)
    this.sheet = null
  }

  private bind(unit: number, texture: WebGLTexture, at: WebGLUniformLocation): void {
    const { gl } = this
    gl.activeTexture(gl.TEXTURE0 + unit)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    gl.uniform1i(at, unit)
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

  private setPart(program: Program, { part, tag, light, heights, posed: { away, facing } }: Drawn, { near, turned }: FigureMotion): void {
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
    gl.uniform2f(at.u_neck!, part.neck ? smoothstep(3, 16, turned) : 0, part.neck?.at(-1)![0] ?? 0)
    gl.uniform3i(at.u_low!, Number(hasSides(part)), Number(part.role === 'skirt'), Number(!!part.open))
    gl.uniform4f(at.u_sides!, away, least, this.lens.from, part.hemEven ?? 0)
    gl.uniform2f(at.u_join!, ...joinOf(part, this.figure.manifest))
  }

  private dropTarget(): void {
    const { gl, target } = this
    if (!target) return
    for (const texture of [target.color, target.tags, target.lines]) gl.deleteTexture(texture)
    gl.deleteRenderbuffer(target.depth)
    gl.deleteFramebuffer(target.frame)
    gl.deleteFramebuffer(target.lineFrame)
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
    for (const made of [this.surface, this.hand, this.lines, this.finish]) {
      if (made) gl.deleteProgram(made.program)
    }
    if (this.whole) gl.deleteVertexArray(this.whole)
  }
}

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
