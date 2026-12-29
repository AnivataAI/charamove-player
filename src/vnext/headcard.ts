// A painted head on the graphics card: its pictures laid over the figure on a sheet as deep as the head is (relief.ts).

import type { HeadPainter, HeadPicture, Region } from './face'
import type { Box } from './headbox'
import type { HeadRelief } from './relief'
import { bindPicture, makeProgram, sampling } from './card'
import { boxAbout } from './headbox'
import { RELIEF_COLUMNS, RELIEF_ROWS } from './relief'
import { HEAD_VERTEX, headFragment } from './shaders'

/** A painted head as it is to be drawn: where its pictures lie as the viewer sees them, and how deep. */
export interface HeadSheet {
  painter: HeadPainter
  relief: HeadRelief
  place: Readonly<Region>
  /** And where the part of it lies that they cover. */
  pictured: Readonly<Region>
}

/** A picture as it is kept: how large, and which of its pixels anything is in. */
interface Kept { texture: WebGLTexture, width: number, height: number, within: Readonly<Box> }

export class HeadCard {
  private readonly program
  private readonly vao: WebGLVertexArrayObject
  private readonly depths: WebGLBuffer
  private readonly buffers: WebGLBuffer[]
  /** How many corners its triangles have. */
  private readonly count: number
  private readonly textures = new Map<HeadPicture, Kept>()
  /** The pictures the head as taken last has. */
  private has: ReadonlySet<HeadPicture> = new Set()
  /** Where one of the two that are drawn on can be left as it is without drawing on others, for which a card would put both by and take them up again. */
  private readonly apart: OES_draw_buffers_indexed | null

  /** A grid with a vertex in the middle of each cell of the relief, stretched to its edges. */
  constructor(private readonly gl: WebGL2RenderingContext) {
    this.program = makeProgram(gl, HEAD_VERTEX, headFragment)
    this.apart = gl.getExtension('OES_draw_buffers_indexed')
    this.vao = gl.createVertexArray()
    gl.bindVertexArray(this.vao)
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
    this.depths = buffer(gl.ARRAY_BUFFER, cells * 8, gl.STREAM_DRAW)
    gl.enableVertexAttribArray(1)
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 0, 0)
    const triangles: number[] = []
    for (let row = 0; row < RELIEF_ROWS - 1; row++) {
      for (let column = 0; column < RELIEF_COLUMNS - 1; column++) {
        const a = row * RELIEF_COLUMNS + column
        triangles.push(a, a + 1, a + RELIEF_COLUMNS, a + 1, a + RELIEF_COLUMNS + 1, a + RELIEF_COLUMNS)
      }
    }
    this.count = triangles.length
    this.buffers = [places, this.depths, buffer(gl.ELEMENT_ARRAY_BUFFER, Uint16Array.from(triangles), gl.STATIC_DRAW)]
    gl.bindVertexArray(null)
  }

  /** Keeps a picture, of which nothing is outside `within`. */
  private keep(which: HeadPicture, canvas: HTMLCanvasElement, within: Readonly<Box>): void {
    const { gl, textures } = this
    const { width, height } = canvas
    const last = textures.get(which)
    const texture = last?.texture ?? gl.createTexture()
    textures.set(which, { texture, width, height, within })
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    if (!last) sampling(gl, gl.LINEAR)
    if (last?.width !== width || last.height !== height) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
      return
    }
    // Where it was before too, which it may have left.
    const [left, top, right, bottom] = boxAbout([last.within, within])
    if (left >= right || top >= bottom) return
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, width)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, left)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, top)
    gl.texSubImage2D(gl.TEXTURE_2D, 0, left, top, right - left, bottom - top, gl.RGBA, gl.UNSIGNED_BYTE, canvas)
    gl.pixelStorei(gl.UNPACK_ROW_LENGTH, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_PIXELS, 0)
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0)
  }

  /** Has the head draw its pictures, and takes them. */
  take(painter: HeadPainter): void {
    const { gl } = this
    const has = this.has = new Set<HeadPicture>()
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    painter.pictures((which, canvas, within = [0, 0, canvas.width, canvas.height]) => {
      this.keep(which, canvas, within)
      has.add(which)
    })
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
  }

  /** One of its pictures, if the head as taken last has it. */
  picture(which: HeadPicture): WebGLTexture | null {
    return this.has.has(which) ? this.textures.get(which)!.texture : null
  }

  /** Lays what hangs behind the figure, or the rest, over what is there where it is nearer. */
  lay(half: 'back' | 'front', { relief, place, pictured }: HeadSheet, view: readonly [number, number, number, number], size: { width: number, height: number }): void {
    const { gl, program: { program, at } } = this
    const picture = this.picture(half)
    if (!picture) return
    const { width, height, within } = this.textures.get(half)!
    const [left, right] = [within[0], within[2]].map(x => (pictured.x + x / width * pictured.w - view[0]) * view[2]) as [number, number]
    const [top, bottom] = [within[1], within[3]].map(y => (pictured.y + y / height * pictured.h - view[1]) * view[3]) as [number, number]
    const [across, down] = [Math.floor(left) - 1, Math.floor(top) - 1]
    gl.enable(gl.SCISSOR_TEST)
    gl.scissor(across, down, Math.max(0, Math.ceil(right) + 1 - across), Math.max(0, Math.ceil(bottom) + 1 - down))
    gl.useProgram(program)
    gl.uniform4f(at.u_place!, place.x, place.y, place.w, place.h)
    gl.uniform4f(at.u_pictured!, pictured.x, pictured.y, pictured.w, pictured.h)
    gl.uniform4f(at.u_view!, ...view)
    gl.uniform2f(at.u_size!, size.width, size.height)
    gl.bindVertexArray(this.vao)
    gl.bindBuffer(gl.ARRAY_BUFFER, this.depths)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, relief.depths)
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA)
    bindPicture(gl, 0, picture, at.u_head!)
    gl.uniform1f(at.u_back!, half === 'back' ? 1 : 0)
    gl.uniform1i(at.u_tagging!, 0)
    this.only(0)
    gl.enable(gl.BLEND)
    gl.depthMask(false)
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0)
    gl.uniform1i(at.u_tagging!, 1)
    this.only(1)
    gl.disable(gl.BLEND)
    gl.depthMask(true)
    gl.drawElements(gl.TRIANGLES, this.count, gl.UNSIGNED_SHORT, 0)
    this.only(null)
    gl.disable(gl.SCISSOR_TEST)
  }

  /** Draws from now on on the colours alone (0), the tags alone (1), or both. */
  private only(which: 0 | 1 | null): void {
    const { gl, apart } = this
    const on = [which !== 1, which !== 0]
    if (apart) on.forEach((it, i) => apart.colorMaskiOES(i, it, it, it, it))
    else gl.drawBuffers([on[0] ? gl.COLOR_ATTACHMENT0 : gl.NONE, on[1] ? gl.COLOR_ATTACHMENT1 : gl.NONE])
  }

  dispose(): void {
    const { gl } = this
    gl.deleteProgram(this.program.program)
    gl.deleteVertexArray(this.vao)
    for (const buffer of this.buffers) gl.deleteBuffer(buffer)
    for (const { texture } of this.textures.values()) gl.deleteTexture(texture)
  }
}
