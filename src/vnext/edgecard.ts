// Draws how thick garments are where they end (edge.ts), with what else the figure is made of: as more of the same part,
// so that there is no line between the two. A garment close before another has none but the one painted on its edge; so
// the strip has its own, at its far side, and where next to nothing of it is to be seen that is all there is.

import type { Program } from './card'
import type { EdgeMarks, MarkedEdge } from './edgemarks'
import type { VnextManifest } from './format'
import type { VnextEdge } from './garment'
import type { FigureMotion, PosedSurface } from './motion'
import { makeProgram } from './card'
import { EdgeStrip, UNDER } from './edge'
import { CORNER, markEdges } from './edgemarks'
import { GarmentMesh } from './edgepath'
import { thickAt } from './garment'
import { HEAD, HELD_VERTEX, KIND, PLACE, SURFACE_VERTEX, TAG } from './shaders'

/** What light there is on the strip, a row each from its front to its back: it looks down, or to the side, and away. */
const LIGHTS = [0.97, 0.93, 0.93, 0.97]
/** How far through its depth each row is: less than nothing under the garment's own edge, and from 1 on it is what lies behind it. */
const THROUGH = [-1, 0, 1, 2]
/** The line at the far side of the strip is so much of the drawing's own width: as wide as that, the two next to each other look like a seam. */
const FAR_LINE = 2 / 3
/** From when it is so many times as wide as that line some of its cloth is seen beside it, and from when all. */
const CLOTH_SHOWS = ['1.5', '4.0']
/** How a line is told from what it goes round, and how wide it is, where the package does not say. */
const INK = { tone: [0.62, 0.5, 0.62], width: 1 } as const
/** A line can be told from its cloth if no more than so bright beside it. */
const PLAINLY_DARKER = 0.72

function edgeFragment(steady: boolean): string {
  return `${HEAD}${TAG}${PLACE}${/* glsl */`
in vec3 v_drawn;   // its colour
in vec2 v_light;   // and how far through its depth
in float v_depth;
uniform vec3 u_shadeTone;
uniform ivec2 u_tag;
uniform vec4 u_line; // the line's colour, and 1; or what share of the cloth's it has, and 0
uniform float u_pen; // its width in samples
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
layout(location = 2) out uint o_place;
void main() {
  float each = max(length(vec2(dFdx(v_light.y), dFdy(v_light.y))), 1e-6);
  // Under the garment's own line it is a line too: that one is often cut out with gaps.
  // What is seen of its back beyond the line, a sliver as it goes in again, is no wider than a sample: line as well.
  float line = v_light.y > 1.0 ? 1.0 - step(1.0, (v_light.y - 1.0) / each) : v_light.y < 0.0 ? 1.0 : 1.0 - smoothstep(u_pen - 0.5, u_pen + 0.5, (1.0 - v_light.y) / each);${steady ? `
  // As it comes out it is all line, and only by and by is its cloth seen in that: else there is a bright hair, or bits of one, from one moment to the next.
  line = max(line, 1.0 - smoothstep(u_pen * ${CLOTH_SHOWS[0]}, u_pen * ${CLOTH_SHOWS[1]}, 1.0 / each));` : ''}
  o_color = vec4(mix(v_drawn * pow(vec3(v_light.x), u_shadeTone), mix(v_drawn, vec3(1.0), u_line.a) * u_line.rgb, line), 1.0);
  o_tag = packTag(u_tag.x, u_tag.y, v_depth);
  o_place = NOWHERE_DRAWN;
}
`}`
}

const rgb = (hex: string) => [1, 3, 5].map(at => Number.parseInt(hex.slice(at, at + 2), 16) / 255) as [number, number, number]
const brightness = ([r, g, b]: readonly [number, number, number]) => 0.3 * r + 0.59 * g + 0.11 * b

interface Strip { edge: VnextEdge, posed: PosedSurface, bias: number, tag: [number, number], strip: EdgeStrip, vao: WebGLVertexArrayObject, points: WebGLBuffer, comes: WebGLBuffer, buffers: WebGLBuffer[] }

/** Which of an edge's ends, its first and its last, are at no other's: there nothing says that it goes on, or how it ends. */
export function endsAlone(edge: VnextEdge, all: readonly VnextEdge[]): [boolean, boolean] {
  const ends = (one: VnextEdge) => [0, one.line.length - 1].map(i => [...one.line[i]!, one.far[i]!] as const)
  return ends(edge).map(([x, y, far]) => !edge.closed && all.every(one => one === edge || one.part !== edge.part || one.closed || ends(one).every(([p, q, back]) => back !== far || (p - x) ** 2 + (q - y) ** 2 > CORNER ** 2))) as [boolean, boolean]
}

/** Where it ends once it is lifted, for a sleeve that is painted anew then, down to other heights: hanging, next to nothing is seen of the strip. */
export function endsAt({ line, far }: VnextEdge, heights: readonly Float32Array[] | null | undefined): VnextEdge['line'] {
  return heights ? line.map(([x, y], i) => [x, heights[far[i]!]?.[Math.round(x)] ?? y] as const) : line
}

export class EdgeCard {
  readonly program: Program
  private readonly strips: Strip[] = []
  private readonly ink: { tone: readonly [number, number, number], width: number }
  /** Where the garments end that it draws a strip of. */
  readonly marks: EdgeMarks

  /** One for a figure whose package tells of its garments' edges and how large it is drawn; else none. */
  static of(gl: WebGL2RenderingContext, manifest: VnextManifest, motion: FigureMotion): EdgeCard | null {
    return manifest.edges?.length && manifest.drawing.pixelsPerMm ? new EdgeCard(gl, manifest, motion) : null
  }

  private constructor(private readonly gl: WebGL2RenderingContext, { edges, drawing, parts, garmentsOnTrial }: VnextManifest, motion: FigureMotion) {
    const steady = !!garmentsOnTrial
    this.program = makeProgram(gl, steady ? HELD_VERTEX : SURFACE_VERTEX, edgeFragment(steady))
    this.ink = drawing.ink?.cloth ?? INK
    const meshes = new Map<PosedSurface, GarmentMesh>()
    const marked: MarkedEdge[] = []
    for (const edge of edges!) {
      const i = parts.findIndex(p => p.name === edge.part)
      const posed = motion.surfaces[i]!
      const thick = thickAt(edge.fabric, edge.make) * drawing.pixelsPerMm!
      // What is no thicker than the lines of the drawing is hidden by the one along it. What the card carries with the trunk stays as it was drawn.
      if (thick <= this.ink.width || posed.restNormal) continue
      if (!meshes.has(posed)) meshes.set(posed, new GarmentMesh(posed.surface.drawn, posed.triangles, posed.asDrawn ?? posed.points))
      const line = endsAt(edge, parts[i]!.raised && posed.surface.heights)
      // One that is painted anew once it is lifted ends in the one place and in the other.
      const cloth = rgb(typeof edge.color === 'string' ? edge.color : edge.color[edge.color.length >> 1]!)
      const ink = edge.lineColor ? rgb(edge.lineColor) : cloth.map((c, k) => c * this.ink.tone[k]!) as [number, number, number]
      marked.push({ part: i + 1, kind: edge.kind, ink: brightness(ink) < PLAINLY_DARKER * brightness(cloth) ? ink : null, lines: line === edge.line ? [line] : [edge.line, line], closed: edge.closed })
      this.strips.push(this.load(posed, parts[i]!.bias, [i + 1, KIND[parts[i]!.material]], new EdgeStrip({ ...edge, line }, meshes.get(posed)!, thick, endsAlone(edge, edges!), steady), edge))
    }
    this.marks = markEdges(marked)
  }

  private load(posed: PosedSurface, bias: number, tag: [number, number], strip: EdgeStrip, edge: VnextEdge): Strip {
    const { gl } = this
    const { color } = edge
    const { of } = strip
    const count = of.length
    const vao = gl.createVertexArray()
    gl.bindVertexArray(vao)
    const rows = LIGHTS.length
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
    const points = attribute(0, 3, strip.points.byteLength)
    attribute(1, 1, Float32Array.from({ length: count * rows }, (_, v) => LIGHTS[v % rows]!))
    attribute(2, 3, Float32Array.from(Array.from({ length: count * rows }, (_, v) => rgb(typeof color === 'string' ? color : color[of[Math.floor(v / rows)]!]!)).flat()))
    attribute(3, 1, Float32Array.from({ length: count * rows }, (_, v) => THROUGH[v % rows]!))
    const comes = attribute(8, 1, strip.comes.byteLength)
    const indices = gl.createBuffer()
    buffers.push(indices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, strip.triangles, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    return { edge, posed, bias, tag, strip, vao, points, comes, buffers }
  }

  /** How wide the line at the far side of a strip is, at `scale` samples to a drawing pixel. */
  pen(scale: number): number {
    return Math.max(1, this.ink.width * scale * FAR_LINE)
  }

  /** Draws those that are to be seen, at `scale` samples to a drawing pixel; what else the program is told of the view is told already. */
  draw(scale: number, whole: readonly [number, number], shade: readonly [number, number, number], kept: number): void {
    const { gl, program: { program, at } } = this
    gl.useProgram(program)
    gl.uniform1i(at.u_carried!, 0)
    gl.uniform3f(at.u_shadeTone!, ...shade)
    gl.uniform1f(at.u_pen!, this.pen(scale))
    for (const { edge, posed, bias, tag, strip, vao, points, comes } of this.strips) {
      if (!strip.place(posed.points, whole)) continue
      gl.uniform1f(at.u_bias!, bias)
      gl.uniform1f(at.u_kept!, ['skirt', 'trunk'].includes(posed.surface.part.role) ? kept : 0)
      gl.uniform2f(at.u_armBias!, -strip.thick * (1 - UNDER), -strip.thick)
      gl.uniform2i(at.u_tag!, ...tag)
      gl.uniform4f(at.u_line!, ...(edge.lineColor ? rgb(edge.lineColor) : this.ink.tone), Number(!!edge.lineColor))
      gl.bindVertexArray(vao)
      gl.bindBuffer(gl.ARRAY_BUFFER, points)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, strip.points)
      gl.bindBuffer(gl.ARRAY_BUFFER, comes)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, strip.comes)
      gl.drawElements(gl.TRIANGLES, strip.triangles.length, gl.UNSIGNED_INT, 0)
    }
  }

  dispose(): void {
    const { gl } = this
    for (const { vao, buffers } of this.strips) {
      gl.deleteVertexArray(vao)
      for (const buffer of buffers) gl.deleteBuffer(buffer)
    }
    this.strips.length = 0
    gl.deleteProgram(this.program.program)
  }
}
