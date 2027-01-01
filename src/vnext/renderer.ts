// The graphics card's half of a vNext frame: draws a FigureMotion's surfaces (shaders.ts tells how).

import type { Program } from './card'
import type { VnextManifest, VnextPart, VnextPicture } from './format'
import type { HeadSheet } from './headcard'
import type { VnextLight } from './lit'
import type { VnextFigure, VnextHand } from './load'
import type { Vec3 } from './math'
import type { FigureMotion, PosedSurface } from './motion'
import type { Axis } from './round'
import type { TrunkMotion } from './trunk'
import { FigureError } from '../package/errors'
import { bindPicture, makeProgram, sampling } from './card'
import { EdgeCard } from './edgecard'
import { markEdges } from './edgemarks'
import { endsOf } from './ends'
import { isLow, isOfHead, isOnArm } from './format'
import { thickAt } from './garment'
import { alongHead, armsAway, armsNear, armsOf, armsOut, armsShown, asked, beforeHead, frontsOf, upTo, wayBack } from './glasses'
import { handPlaces, handShade } from './hand'
import { HeadCard } from './headcard'
import { keptInHeight, Lens } from './lens'
import { garmentOf, HARD, lightFor, lightWithin, litTable, MOST_SEAMS, rampTable } from './lit'
import { clamp, onLine, smoothstep, transform } from './math'
import { holderOf, overDrawing } from './neck'
import { axisOf, onNearHalf, takenAlong } from './round'
import { BEHIND_ALL, BIAS_BIT, BROAD_SQUARE, evenMarksFragment, evenSurfaceFragment, finishFragment, GEM_AHEAD, handFinishFragment, handFragment, handLinesFragment, KIND, LEAST_BIAS, linesFragment, LIT_SURFACE_VERTEX, litFinishFragment, litHandFinishFragment, litHandLinesFragment, litLinesFragment, litSquaresFragment, litSurfaceFragment, MOST_TONES, nearFragment, ornamentFragment, PAINTED_HAND_VERTEX, paintedHandFragment, SHADE_REACH, shadeFragment, SHEET_FLARES, SQUARE, squaresFragment, SURFACE_VERTEX, surfaceFragment, TRAIT, WHOLE_VERTEX } from './shaders'
import { skinOn } from './skinon'

/** Where the canvas looks: the drawing's point at its middle (figure x, drawing y), and canvas pixels to a drawing unit. */
export interface VnextView { x: number, y: number, scale: number }

/** Half a ring's front is what the drawing shows; from here on round, in radians from facing the viewer, it is painted anew. */
const RING_FRONT = Math.PI / 3
/** What is laid out flat once has the drawing's own front in it, and takes over from there sooner: what shade the drawing has at a shoe's edge is not paint. */
const ONCE_FRONT = 0.7

/** Half a line's width at most, in samples: every sample looks this far about it, so a view very close up has finer lines. */
const WIDEST_PEN = 10
/** How far in from an outline the colour of what it goes round is looked for, in the drawing's pixels. */
const INWARD = 3.5
/** How a shade goes on skin and on all else. */
const SHADE: Record<'skin' | 'cloth', [number, number, number]> = { skin: [0.5, 1.2, 1.2], cloth: [1.15, 1.15, 0.4] }

/** A line on skin, as a share of it, where the drawing's own is not known. */
const PLAIN_INK = [0.80, 0.60, 0.60] as const
/** So far to both sides of where two fingers touch the groove between them is measured, in drawing pixels. */
const GROOVE = 2.2

/** How strongly light tells on skin, and the least there is. */
const ON_SKIN = [0.15, 0.86] as const

/** Gone round an arm that hangs from so many degrees to so many, a sleeve is painted as on a lifted one: its side, as good as unseen as drawn, is in view. */
const SLEWED = [8, 30] as const
/** How strongly the light tells in cloth that has fallen into folds, and the least light in one, as dark as folds are painted (0.77 to 0.79 of the cloth beside them on the sleeves measured). */
const FOLDS = [0.38, 0.78] as const
/** By how much a sleeve may have gone through the wall of the coat it hangs outside of, and still not be seen from within, in drawing pixels. */
const THROUGH = 8
/** So far a sleeve and the coat it lies on are apart, in drawing pixels, when nothing is left of the line they had between them on the coat. */
const APART = 0.6
/** What is on an arm is so much further back where only the inside of the coat is to be seen, in drawing pixels. */
const HIDDEN = 300
/** Between how many degrees of a turn the line along its sleeves goes from the picture of a coat. */
const FADES = [3, 16] as const
/** So narrow a slit between two garments that hang edge to edge is the line between them, in drawing pixels. */
const SLIT = 1.5

/** How far what is worn at a figure y has turned: its cosine and sine. */
function yawOf(trunk: TrunkMotion, y: number): [number, number] {
  const { whole: [c, s] } = trunk
  const own = trunk.yawAt(y)
  return [c * Math.cos(own) - s * Math.sin(own), s * Math.cos(own) + c * Math.sin(own)]
}
/** No way at all: what is told of no small pieces has none. */
const NOWHERE = [0, 0] as const

/** The trunk's table stays bound here; the pictures go by the ones before it. */
const TRUNK_UNIT = 3
/** And the heights told by the drawing's columns here (load.ts). */
const HEIGHTS_UNIT = 4
/** And, while what is worn on a painted head is drawn, that head's ears. */
const EARS_UNIT = 5
/** The hair the left arm of glasses goes under, and after it the right one's. */
const UNDER_UNIT = 6
/** Where what is worn shows skin (skinon.ts). */
const SKIN_UNIT = 8
/** Which garment each place of the atlas is of (lit.ts). */
const MARKS_UNIT = 9
const ENDS_UNIT = 12
/** Which way each small piece in it leans. */
const SHAPE_UNIT = 10

interface Drawn {
  posed: PosedSurface
  part: VnextPart
  vao: WebGLVertexArrayObject
  points: WebGLBuffer
  /** None for one the card carries, whose buffers all stay as they are. */
  light: WebGLBuffer | null
  /** Of a hand painted by its shape: its normals. */
  normal?: WebGLBuffer
  /** Of a garment the package tells the light of: how far it faces the viewer, and up. None for one the card carries. */
  ways?: { buffer: WebGLBuffer, both: Float32Array }
  /** That it was drawn in, and which of an arm's it holds (PosedSurface.relit). */
  restLight: WebGLBuffer
  relit?: number
  /** Of an open sleeve that is cloth. */
  shows?: WebGLBuffer
  /** Of what is on an arm beside a coat of cloth. */
  behind?: WebGLBuffer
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
interface Target { width: number, height: number, samples: number, color: WebGLTexture, tags: WebGLTexture, lines: WebGLTexture, squares: WebGLTexture, places: WebGLTexture | null, near: WebGLTexture | null, shades: WebGLTexture | null, depth: WebGLRenderbuffer, frame: WebGLFramebuffer, lineFrame: WebGLFramebuffer, squareFrame: WebGLFramebuffer, nearFrame: WebGLFramebuffer | null, shadeFrame: WebGLFramebuffer | null }

export class VnextRenderer {
  private readonly surface: Program
  private readonly hand: Program
  /** Whether hands are painted by their shape. */
  private readonly byShape: boolean = false
  /** What is worn on the head is drawn with, on a figure that has any. */
  private readonly ornament: Program | null = null
  /** What a painted head is drawn with, once there is one. */
  private sheet: HeadCard | null = null
  /** What garments' edges are drawn with, on a figure whose package tells of any. */
  private readonly edges: EdgeCard | null = null
  /** Where in the drawing those are, on a figure whose clothes are lit. */
  private readonly edgeMarks: WebGLTexture | null = null
  /** Where in the drawing garments end (ends.ts). */
  private readonly ends: WebGLTexture | null = null
  private readonly lines: Program
  private readonly squares: Program
  /** What tells where one garment can throw a shade on another, on a figure whose clothes are lit. */
  private readonly nearLines: Program | null = null
  private readonly shades: Program | null = null
  private readonly finish: Program
  private readonly textures: WebGLTexture[] = []
  private readonly atlas: WebGLTexture
  private readonly blood: WebGLTexture | null
  private readonly marks: WebGLTexture | null
  private readonly shape: WebGLTexture | null
  /** For what is worn on the trunk and shows skin of the picture's own: where that is. */
  private readonly skinOn = new Map<VnextPart, WebGLTexture>()
  private readonly handFront: WebGLTexture
  private readonly handBack: WebGLTexture
  private readonly drawn: Drawn[] = []
  /** How the trunk carries what is on it (trunk.ts forCard), for the card. */
  private readonly trunk: WebGLTexture
  private readonly table: Float32Array
  private readonly lens: Lens
  private readonly kept: number
  private heights: WebGLTexture | null = null
  /** Half a line's width between fingers now, in samples. */
  private fingerPen = 1
  private readonly whole: WebGLVertexArrayObject
  /** What each part is to the search for lines (shaders.ts TRAIT), by its number in a tag. */
  private readonly traits = new Uint32Array(256)
  private readonly most: number
  /** What the package tells of its light, as far as the card can be told it. */
  private readonly light: VnextLight | undefined
  private readonly sleevesNearer: number
  /** Whereabouts in the drawing the figure's middle is; and whether each sleeve and the coat of cloth it lies on have come apart, 0…1. */
  private readonly middle: number
  /** Of cloth, as drawn. */
  private readonly coat: VnextPicture | undefined
  private apart: [number, number] = [0, 0]
  private target: Target | null = null

  /** Throws a FigureError when the card refuses any of it; nothing is left behind then. */
  constructor(private readonly gl: WebGL2RenderingContext, private readonly figure: VnextFigure, private readonly sharedHand: VnextHand, motion: FigureMotion) {
    this.lens = new Lens(figure.manifest)
    this.light = lightWithin(figure.manifest.light, gl.getParameter(gl.MAX_FRAGMENT_UNIFORM_VECTORS) as number)
    this.kept = keptInHeight(figure)
    this.middle = motion.trunk.middle - figure.manifest.drawing.offsetX
    this.coat = figure.surfaces.find((_, i) => motion.surfaces[i]!.inside)?.part.picture
    this.sleevesNearer = Math.max(0, ...figure.manifest.parts.filter(p => p.role === 'sleeve').map(p => p.bias))
    this.most = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE) as number, gl.getParameter(gl.MAX_RENDERBUFFER_SIZE) as number)
    try {
      const { light } = this
      if (light) gl.getExtension('EXT_conservative_depth')
      this.surface = light ? makeProgram(gl, LIT_SURFACE_VERTEX, litSurfaceFragment) : makeProgram(gl, SURFACE_VERTEX, figure.manifest.garmentsOnTrial ? evenSurfaceFragment : surfaceFragment)
      // Hands painted by their shape are drawn, and lined, by programs of their own; of any other figure all stays to the last word.
      this.byShape = figure.manifest.arms.some(({ hand }) => hand.paint)
      this.hand = this.byShape ? makeProgram(gl, PAINTED_HAND_VERTEX, paintedHandFragment) : makeProgram(gl, SURFACE_VERTEX, handFragment)
      if (motion.surfaces.some(s => s.ornament)) this.ornament = makeProgram(gl, SURFACE_VERTEX, ornamentFragment)
      this.lines = makeProgram(gl, WHOLE_VERTEX, light?.garments ? this.byShape ? litHandLinesFragment : litLinesFragment : this.byShape ? handLinesFragment : linesFragment)
      this.squares = makeProgram(gl, WHOLE_VERTEX, light?.garments ? litSquaresFragment : squaresFragment)
      if (light?.garments) {
        this.nearLines = makeProgram(gl, WHOLE_VERTEX, nearFragment)
        this.shades = makeProgram(gl, WHOLE_VERTEX, shadeFragment)
      }
      this.finish = makeProgram(gl, WHOLE_VERTEX, light?.garments ? this.byShape ? litHandFinishFragment : litFinishFragment : this.byShape ? handFinishFragment : finishFragment)
      this.whole = gl.createVertexArray()!
      this.atlas = this.texture(figure.atlas)
      this.findSkin()
      this.blood = figure.blood && this.texture(figure.blood)
      this.marks = figure.marks ? this.evenMarks(figure.marks, this.texture(figure.marks, gl.R8, gl.RED)) : null
      this.shape = figure.shape ? this.texture(figure.shape, gl.RG8, gl.RG) : null
      if (light) {
        const [x, y, z] = light.from
        const long = Math.sqrt(x * x + y * y + (z + 1) * (z + 1))
        gl.useProgram(this.surface.program)
        gl.uniform3f(this.surface.at.u_half!, 1 / long, y / long, 0)
        const { garments } = light
        if (garments) {
          gl.uniform4fv(this.surface.at['u_garments[0]']!, litTable(garments))
          const tones = new Float32Array(MOST_TONES * 4).fill(1)
          figure.manifest.parts.slice(0, MOST_TONES - 2).forEach((part, i) => {
            const of = garments[garmentOf(figure.manifest, part)]
            tones.set(of ? [...of.tone, of.base * (of.deepest ?? of.least)] : [...SHADE.cloth, 0], (i + 1) * 4)
          })
          gl.useProgram(this.finish.program)
          gl.uniform4fv(this.finish.at['u_tones[0]']!, tones)
          const ramps = rampTable(garments)
          const rampOf = new Int32Array(MOST_TONES).fill(-1)
          const atlasAt = new Float32Array(MOST_TONES * 2)
          figure.manifest.parts.slice(0, MOST_TONES - 2).forEach((part, i) => {
            const of = garmentOf(figure.manifest, part)
            if (of < 0 || !garments[of]!.color || HARD.has(garments[of]!.kind)) return
            rampOf[i + 1] = of
            if (part.picture) atlasAt.set([part.picture.u - part.picture.x, part.picture.v - part.picture.y], (i + 1) * 2)
          })
          gl.uniform4fv(this.finish.at['u_ramps[0]']!, ramps)
          gl.uniform1iv(this.finish.at['u_rampOf[0]']!, rampOf)
          gl.uniform2fv(this.finish.at['u_atlasAt[0]']!, atlasAt)
          const number = (name: string) => figure.manifest.parts.findIndex(part => part.name === name) + 1
          const between = (light.seams ?? []).flatMap(seam => seam.between.map(number).sort((a, b) => a - b))
          if (between.length > 0) gl.uniform2iv(this.finish.at['u_seamOf[0]']!, between)
          gl.useProgram(this.lines.program)
          if (between.length > 0) {
            const carried = (name: string) => figure.manifest.parts.some(part => part.name === name && part.role === 'sleeve')
            gl.uniform2iv(this.lines.at['u_seamOf[0]']!, between)
            gl.uniform1iv(this.lines.at['u_seamIn[0]']!, light.seams!.map(({ on, inside }) => Number(carried(on) && inside >= 1)))
          }
        }
      }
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
        this.traits[i + 1] = traitsOf(posed.surface.part, figure.manifest) | (Math.round(posed.surface.part.bias) + LEAST_BIAS) << BIAS_BIT
      })
      this.edges = EdgeCard.of(gl, figure.manifest, motion)
      if (light?.garments) {
        const { width, height, texels, edges } = this.edges?.marks ?? markEdges([])
        this.edgeMarks = this.numbers(gl.RG8UI, width, height)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, width, height, gl.RG_INTEGER, gl.UNSIGNED_BYTE, texels)
        const told = figure.manifest.edges ?? []
        const [wide, high] = [0, 1].map(z => 20 + Math.ceil(Math.max(0, ...told.flatMap(({ line }) => line.map(at => at[z]!)))))
        this.ends = this.numbers(gl.RGBA8UI, wide!, high!)
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, wide!, high!, gl.RGBA_INTEGER, gl.UNSIGNED_BYTE, endsOf(told, part => figure.manifest.parts.findIndex(({ name }) => name === part) + 1, wide!, high!))
        gl.useProgram(this.lines.program)
        if (edges.length > 0) {
          gl.uniform1iv(this.lines.at['u_edgeOf[0]']!, edges.map(({ part }) => part))
          gl.uniform1iv(this.lines.at['u_edgePlain[0]']!, edges.map(({ ink }) => Number(!ink)))
        }
      }
      if (gl.getError() !== gl.NO_ERROR && !gl.isContextLost()) throw new FigureError('anime25dPlaybackFailed')
    }
    catch (error) {
      this.dispose()
      throw error
    }
  }

  private texture(source: ImageBitmap, as: number = this.gl.RGBA8, of: number = this.gl.RGBA): WebGLTexture {
    const { gl } = this
    if (source.width > this.most || source.height > this.most) throw new FigureError('anime25dPlaybackFailed')
    const texture = gl.createTexture()
    this.textures.push(texture)
    gl.bindTexture(gl.TEXTURE_2D, texture)
    // Its colours as the bitmap has them (load.ts); these settings tell only for other sources than bitmaps.
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE)
    gl.texImage2D(gl.TEXTURE_2D, 0, as, of, gl.UNSIGNED_BYTE, source)
    sampling(gl, gl.LINEAR)
    return texture
  }

  private evenMarks({ width, height }: ImageBitmap, told: WebGLTexture): WebGLTexture {
    const { gl } = this
    const made = gl.createTexture()!
    this.textures.push(made)
    gl.bindTexture(gl.TEXTURE_2D, made)
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, width, height)
    sampling(gl, gl.NEAREST)
    const to = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, to)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, made, 0)
    const { program, at } = makeProgram(gl, WHOLE_VERTEX, evenMarksFragment)
    gl.disable(gl.DEPTH_TEST)
    gl.disable(gl.BLEND)
    gl.viewport(0, 0, width, height)
    gl.useProgram(program)
    this.bind(0, told, at.u_marks!)
    gl.bindVertexArray(this.whole)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(to)
    gl.deleteProgram(program)
    gl.deleteTexture(told)
    this.textures.splice(this.textures.indexOf(told), 1)
    return made
  }

  private findSkin(): void {
    const { gl, figure: { manifest: { parts, arms } } } = this
    const body = parts.find(p => p.role === 'body')?.picture
    if (!body) return
    const buffer = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.atlas, 0)
    const read = ({ x, y, w, h, u, v }: VnextPicture) => {
      const texels = new Uint8Array(w * h * 4)
      gl.readPixels(u, v, w, h, gl.RGBA, gl.UNSIGNED_BYTE, texels)
      return { x, y, w, h, texels }
    }
    const own = read(body)
    const found = parts.flatMap((part) => {
      const { role, material, picture } = part
      const at = role === 'trunk' && (material === 'garment' || material === 'cloth') && picture && skinOn(read(picture), own, arms[0].hand.wristTone)
      return at ? [{ part, w: picture.w, h: picture.h, at }] : []
    })
    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.deleteFramebuffer(buffer)
    for (const { part, w, h, at } of found) {
      const texture = this.numbers(gl.R8, w, h)
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1)
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, w, h, gl.RED, gl.UNSIGNED_BYTE, at)
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4)
      sampling(gl, gl.LINEAR)
      this.skinOn.set(part, texture)
    }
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
    const normal = posed.handNormal && attribute(5, 3, posed.handNormal.byteLength)
    if (normal) {
      const { on, nail } = handPlaces(this.sharedHand)
      attribute(14, 4, on)
      attribute(15, 3, nail)
    }
    const restLight = attribute(3, 1, posed.restLight)
    const { ways } = posed
    const inPairs = (a: Float32Array, b: Float32Array) => Float32Array.from({ length: a.length * 2 }, (_, k) => (k % 2 === 0 ? a : b)[k >> 1]!)
    if (ways) attribute(11, 2, inPairs(ways.restToward, ways.restUp))
    const both = ways && !restNormal && inPairs(ways.toward, ways.up)
    const facing = both && attribute(10, 2, both)
    const paired = both && facing && (ways.tell[0] || ways.tell[1]) && { buffer: facing, both }
    if (hasSides(part)) {
      const { around, side } = sidesOf(drawn, part.ring!, part.role === 'foot', part.once)
      if (part.flanks) laidOut(around, drawn, part.ring!, part.flanks)
      attribute(4, 2, around)
      attribute(6, 1, side)
    }
    else {
      const shade = isHand ? handShade(this.sharedHand) : null
      const more = isHand ? Float32Array.from({ length: posed.light.length * 2 }, (_, k) => k % 2 === 0 ? this.sharedHand.positions[k / 2 * 3 + 1]! : shade![k >> 1]!)
        : posed.surface.sides ?? (part.ring && isWorn(part) && !handVertices ? repainted(drawn, part.ring) : part.neck && neckWithin(drawn, part.neck))
      if (more) attribute(4, 2, more)
      if (part.raised && part.ring) attribute(6, 1, readOnce(drawn, part.ring))
      if (part.raised?.around && part.ring) attribute(12, 2, roundOf(drawn.length / 3, part.ring))
    }
    const along = part.ornament && alongHead(posed.surface.positions, part.ornament)
    if (along) attribute(8, 1, along)
    const behind = posed.behind && attribute(8, 1, posed.behind.byteLength)
    const way = along?.some(Boolean) && wayBack(posed.surface.positions, posed.triangles, along, part.ornament!)
    if (way) attribute(9, 1, way)
    const told = posed.shows ?? posed.inside?.told
    const shows = told && attribute(7, posed.shows ? 1 : 2, told.byteLength)
    const over = part.ornament?.window && { buffer: attribute(7, 2, posed.points.length / 3 * 8), places: new Float32Array(posed.points.length / 3 * 2) }
    const indices = gl.createBuffer()
    buffers.push(indices)
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indices)
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, posed.triangles, gl.STATIC_DRAW)
    gl.bindVertexArray(null)
    const above = this.figure.surfaces.slice(0, i).reduce((sum, s) => sum + (s.heights?.length ?? 0), 0)
    const kind = part.role === 'strand' && part.material !== 'lock' ? KIND.looseBand : KIND[part.material]
    return { ...(normal && { normal }), ...(behind && { behind }), ...(along && { before: beforeHead(posed.surface.positions, part.ornament!), arms: armsOf(along) }), ...(way && { way: { of: way, shares: '', front: [Uint32Array.of(), Uint32Array.of()], apart: [Uint32Array.of(), Uint32Array.of()] } }), ...(over && { over }), ...(part.ornament?.goesRound && { round: { axis: axisOf(posed.surface.positions, part.ornament), of: asked(posed.points.length / 3, () => true, ASKED_ROUND) } }), posed, part, vao, points, light, ...(paired && { ways: paired }), restLight, relit: posed.relit, ...(shows && { shows }), buffers, tag: [i + 1, kind], heights: [above, posed.surface.heights?.[0]?.length ?? 0] }
  }

  private sized(width: number, height: number, samples: number): Target {
    const { gl } = this
    if (this.target?.width === width && this.target.height === height && this.target.samples === samples) return this.target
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
    const lines = texture(this.shades ? gl.RGBA8 : gl.R8)
    const places = this.light?.garments ? texture(gl.R32UI) : null
    const near = places && texture(gl.R8, [Math.ceil(width / BROAD_SQUARE), Math.ceil(height / BROAD_SQUARE)])
    const squares = texture(places ? gl.RG8 : gl.R8, [Math.ceil(width / SQUARE), Math.ceil(height / SQUARE)])
    const depth = gl.createRenderbuffer()
    gl.bindRenderbuffer(gl.RENDERBUFFER, depth)
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, width, height)
    const frame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, color, 0)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT1, gl.TEXTURE_2D, tags, 0)
    if (places) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT2, gl.TEXTURE_2D, places, 0)
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth)
    gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1])
    const lineFrame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, lineFrame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, lines, 0)
    const squareFrame = gl.createFramebuffer()
    gl.bindFramebuffer(gl.FRAMEBUFFER, squareFrame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, squares, 0)
    const shades = places && texture(gl.RGBA8, [width / samples, height / samples])
    const [nearFrame, shadeFrame] = [near, shades].map((on) => {
      if (!on) return null
      const made = gl.createFramebuffer()
      gl.bindFramebuffer(gl.FRAMEBUFFER, made)
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, on, 0)
      return made
    }) as [WebGLFramebuffer | null, WebGLFramebuffer | null]
    this.target = { width, height, samples, color, tags, lines, squares, places, near, shades, depth, frame, lineFrame, squareFrame, nearFrame, shadeFrame }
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
    const target = this.sized(width * samples, height * samples, samples)
    const scale = view.scale * samples
    this.fingerPen = Math.min(WIDEST_PEN, Math.max(1, (this.figure.manifest.drawing.ink?.skin.width ?? 1) / 2 * scale))

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.frame)
    gl.viewport(0, 0, target.width, target.height)
    gl.disable(gl.BLEND)
    gl.disable(gl.CULL_FACE)
    gl.enable(gl.DEPTH_TEST)
    gl.depthFunc(gl.LESS)
    gl.depthMask(true)
    // Only the clothes tell which place of the drawing they show.
    const both = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]
    if (target.places) {
      gl.drawBuffers([...both, gl.COLOR_ATTACHMENT2])
      gl.clearBufferuiv(gl.COLOR, 2, [0, 0, 0, 0])
    }
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
    gl.clearBufferuiv(gl.COLOR, 1, [0, 0, 0, 0])
    gl.clearBufferfv(gl.DEPTH, 0, [1])
    const { center: [cx, cy], distance } = this.figure.manifest.drawing
    for (const program of [this.surface, this.hand, ...(this.edges ? [this.edges.program] : [])]) {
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
    this.apart = ([0, 1] as const).map(side => Math.max(1 - motion.near[side], smoothstep(0, APART, motion.apart(side)))) as [number, number]
    let current: Program | null = null
    for (const drawn of this.drawn) {
      if (drawn.posed.ornament || (head && isOfHead(drawn.part))) continue
      const program = drawn.part.role === 'hand' ? this.hand : this.surface
      if (program !== current) gl.useProgram(program.program)
      if (program !== current && target.places) gl.drawBuffers(program === this.surface ? [...both, gl.COLOR_ATTACHMENT2] : both)
      if (program !== current && program === this.hand) this.useHand()
      else if (program !== current) this.useAtlas(this.blood ? blood : 0)
      current = program
      this.setPart(program, drawn, motion)
      gl.bindVertexArray(drawn.vao)
      this.fill(drawn)
      gl.drawElements(gl.TRIANGLES, drawn.posed.triangles.length, gl.UNSIGNED_SHORT, 0)
    }
    if (target.places) gl.drawBuffers([...both, gl.COLOR_ATTACHMENT2])
    this.edges?.draw(scale, motion.trunk.whole, SHADE.cloth, this.kept)
    if (target.places) gl.drawBuffers(both)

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
    if (target.places) {
      this.bind(2, target.places, this.lines.at.u_places!)
      this.bind(3, this.edgeMarks!, this.lines.at.u_edges!)
      gl.uniform1i(this.lines.at.u_edgePen!, Math.ceil(this.edges?.pen(scale) ?? 0))
      this.tellMoved(this.lines, scale, motion)
    }
    const hangs = this.drawn.some(({ posed }) => posed.inside)
    const moved = this.drawn.some(({ part, posed }) => part.role === 'sleeve' && (posed.folds ?? 0) > 0)
    const slit = moved ? Math.round(SLIT * scale) : 0
    gl.uniform1i(this.lines.at.u_slitTo!, slit)
    if (this.byShape) gl.uniform1i(this.lines.at.u_valley!, Math.max(1, Math.round(GROOVE * scale)))
    gl.uniform1f(this.lines.at.u_atSleeve!, hangs ? smoothstep(3, 16, motion.turned) : 0)
    gl.uniform1f(this.lines.at.u_parted!, hangs ? Math.max(...this.apart) : 0)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    gl.bindFramebuffer(gl.FRAMEBUFFER, target.squareFrame)
    gl.viewport(0, 0, Math.ceil(target.width / SQUARE), Math.ceil(target.height / SQUARE))
    gl.useProgram(this.squares.program)
    this.bind(0, target.lines, this.squares.at.u_lines!)
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    if (this.nearLines && this.shades) this.shade(this.nearLines, this.shades, target, scale, motion)

    gl.bindFramebuffer(gl.FRAMEBUFFER, null)
    gl.viewport(0, 0, width, height)
    gl.useProgram(this.finish.program)
    this.bind(0, target.tags, this.finish.at.u_tags!)
    this.bind(1, target.color, this.finish.at.u_colors!)
    this.bind(2, target.lines, this.finish.at.u_lines!)
    this.bind(3, target.squares, this.finish.at.u_squares!)
    gl.uniform4uiv(this.finish.at['u_traits[0]']!, this.traits)
    gl.uniform1i(this.finish.at.u_samples!, samples)
    this.takeInk(scale)
    gl.uniform1i(this.finish.at.u_sliver!, slit)
    gl.uniform1fv(this.finish.at['u_thick[0]']!, this.thickness())
    gl.uniform1f(this.finish.at.u_onto!, Math.max(smoothstep(1, 4, motion.turned), 1 - motion.near[0], 1 - motion.near[1]))
    this.inkNeck(head, looking)
    if (this.byShape) {
      const { arms } = this.figure.manifest
      gl.uniform3fv(this.finish.at['u_handShade[0]']!, arms.flatMap(({ hand: { paint } }) => paint!.shade.map(v => v / 255)))
      gl.uniform2f(this.finish.at.u_handUnit!, arms[0].scale * scale, arms[1].scale * scale)
    }
    const reach = Math.round(3.2 * scale)
    gl.uniform1i(this.finish.at.u_cuff!, Math.round(11 * scale))
    gl.uniform2f(this.finish.at.u_carriedOff!, 1 - motion.near[0], 1 - motion.near[1])
    if (target.places) {
      this.bind(4, target.shades!, this.finish.at.u_shades!)
      this.bind(5, target.near!, this.finish.at.u_near!)
      this.bind(6, target.places!, this.finish.at.u_places!)
      this.bind(MARKS_UNIT, this.marks ?? this.atlas, this.finish.at.u_marks!)
      this.bind(ENDS_UNIT, this.ends!, this.finish.at.u_ends!)
      gl.uniform1f(this.finish.at.u_scale!, scale)
    }
    gl.uniform4i(this.finish.at.u_shade!, Math.round(-0.5 * reach), Math.round(-reach), Math.round(-reach), Math.round(-1.6 * reach))
    gl.drawArrays(gl.TRIANGLES, 0, 3)
    gl.bindVertexArray(null)
  }

  /** How thick each part is where it ends, by its number, in drawing pixels; and first of all the most of them. */
  private thickness(): Float32Array {
    const { parts, edges, drawing: { pixelsPerMm } } = this.figure.manifest
    const all = new Float32Array(MOST_TONES)
    for (const edge of pixelsPerMm ? edges ?? [] : []) {
      const i = parts.findIndex(({ name }) => name === edge.part) + 1
      if (i > 0 && i < MOST_TONES - 1) all[i] = Math.max(all[i]!, thickAt(edge.fabric, edge.make) * pixelsPerMm!)
    }
    all[0] = Math.max(...all)
    return all
  }

  /** Looks for what shade one garment throws on another, near where there is any line at all. */
  private shade(nearLines: Program, shades: Program, target: Target, scale: number, motion: FigureMotion): void {
    const { gl } = this
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.nearFrame)
    if (this.movedAtAll(motion) === 0) {
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0])
      return
    }
    gl.viewport(0, 0, Math.ceil(target.width / BROAD_SQUARE), Math.ceil(target.height / BROAD_SQUARE))
    gl.useProgram(nearLines.program)
    this.bind(0, target.squares, nearLines.at.u_squares!)
    gl.uniform1i(nearLines.at.u_reach!, Math.ceil(SHADE_REACH * scale / SQUARE))
    gl.drawArrays(gl.TRIANGLES, 0, 3)

    const { samples } = target
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.shadeFrame)
    gl.viewport(0, 0, target.width / samples, target.height / samples)
    gl.useProgram(shades.program)
    this.bind(0, target.tags, shades.at.u_tags!)
    gl.uniform1i(shades.at.u_sheets!, Number(this.figure.manifest.parts.some(isSheet)))
    this.bind(1, target.color, shades.at.u_colors!)
    this.bind(2, target.places!, shades.at.u_places!)
    this.bind(5, target.near!, shades.at.u_near!)
    gl.uniform4uiv(shades.at['u_traits[0]']!, this.traits)
    gl.uniform1i(shades.at.u_samples!, samples)
    this.tellMoved(shades, scale, motion)
    gl.drawArrays(gl.TRIANGLES, 0, 3)
  }

  /** How far she is from how she was drawn, for what lines and shade the drawing cannot have. */
  private tellMoved({ at }: Program, scale: number, { turned, near, swung }: FigureMotion): void {
    const lifted = near.map(share => smoothstep(0, 0.4, 1 - share))
    const { landmarks: { armpit }, parts } = this.figure.manifest
    const faded = parts.some(fadesBesideSleeves) ? smoothstep(...FADES, turned) : 0
    const hangs = this.drawn.some(({ part, posed }) => posed.inside && fadesBesideSleeves(part))
    this.gl.uniform2f(at.u_withdrawn!, Math.max(faded, hangs ? this.apart[0] : 1 - near[0]), Math.max(faded, hangs ? this.apart[1] : 1 - near[1]))
    this.gl.uniform1f(at.u_armpit!, armpit)
    this.gl.uniform1f(at.u_scale!, scale)
    this.gl.uniform4f(at.u_moved!, smoothstep(3, 14, turned), lifted[0]!, lifted[1]!, this.movedAtAll({ turned, near, swung }))
  }

  /** Whether anything has moved from how she was drawn, 0 to 1: so deep is the shade one garment throws on another. */
  private movedAtAll({ turned, near, swung }: Pick<FigureMotion, 'turned' | 'near' | 'swung'>): number {
    return Math.max(smoothstep(0.5, 4, turned), ...near.map(share => smoothstep(0, 0.4, 1 - share)), smoothstep(1, 4, swung))
  }

  /** How the lines are drawn: as the drawing has its own, if that is known. */
  private takeInk(scale: number): void {
    const { gl, finish: { at } } = this
    const { ink } = this.figure.manifest.drawing
    gl.uniform1i(at.u_drawnInk!, Number(!!ink))
    const pens = ink ? [ink.cloth.width, ink.skin.width, ink.skin.width / 2].map(width => Math.min(WIDEST_PEN, Math.max(1, width * scale))) as [number, number, number] : [1, 1, 1] as [number, number, number]
    const seams = (this.shades && this.light?.seams || []).flatMap(({ color, width }) => [...color, Math.min(WIDEST_PEN, Math.max(1, width * scale))])
    const edges = this.shades && this.edges?.marks.edges || []
    if (seams.length + edges.length > 0) {
      const lines = new Float32Array((MOST_SEAMS + edges.length) * 4)
      lines.set(seams)
      edges.forEach(({ ink }, i) => lines.set([...(ink ?? [0, 0, 0]), Math.min(WIDEST_PEN, this.edges!.pen(scale))], (MOST_SEAMS + i) * 4))
      gl.uniform4fv(at['u_seams[0]']!, lines)
    }
    gl.uniform1i(at.u_pen!, ink ? Math.ceil(Math.max(...pens, ...seams.filter((_, i) => i % 4 === 3).map(width => width / 2))) : Math.min(WIDEST_PEN, Math.max(1, Math.round(0.62 * scale))))
    if (!ink) return
    gl.uniform4f(at.u_pens!, ...pens, pens[this.figure.manifest.garmentsOnTrial ? 2 : 1]!)
    gl.uniform3f(at.u_clothTone!, ...ink.cloth.tone)
    gl.uniform3f(at.u_skinTone!, ...ink.skin.tone)
    gl.uniform1i(at.u_inward!, Math.round(INWARD * scale))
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
  private fill(drawn: Drawn, at = drawn.posed.points): void {
    const { gl } = this
    const { light, points, shows, behind, posed } = drawn
    if (!light) return
    if (drawn.relit !== posed.relit) {
      drawn.relit = posed.relit
      gl.bindBuffer(gl.ARRAY_BUFFER, drawn.restLight)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.restLight)
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, points)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, at)
    gl.bindBuffer(gl.ARRAY_BUFFER, light)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.light)
    if (drawn.normal) {
      gl.bindBuffer(gl.ARRAY_BUFFER, drawn.normal)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.handNormal!)
    }
    if (drawn.ways) {
      const { ways: { buffer, both } } = drawn
      const { toward, up } = posed.ways!
      for (let v = 0; v < toward.length; v++) {
        both[v * 2] = toward[v]!
        both[v * 2 + 1] = up[v]!
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, both)
    }
    if (behind) {
      gl.bindBuffer(gl.ARRAY_BUFFER, behind)
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.behind!)
    }
    if (!shows || !posed.folds && !posed.inside) return
    gl.bindBuffer(gl.ARRAY_BUFFER, shows)
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, posed.shows ?? posed.inside!.told)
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
      const now = head?.painter.holding().ornaments[holderOf(head.painter.ornaments, ornament)]
      if ((held?.behind || now?.behind || false) !== behind) continue
      const { x, y, w, h } = head?.pictured ?? { x: 0, y: 0, w: 1, h: 1 }
      const over = held?.over ? this.sheet?.picture(held.over) : null
      const face = !behind && now?.past ? this.sheet?.picture('face') : null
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
      // A head drawn from the side has no picture of that hair.
      const hair = under.map(which => Number(!!which && !!this.sheet?.picture(which))) as [number, number]
      gl.uniform2i(at.u_under!, ...hair)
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
    this.bind(SKIN_UNIT, this.atlas, this.surface.at.u_skinOn!)
    if (this.light) {
      this.bind(MARKS_UNIT, this.marks ?? this.atlas, this.surface.at.u_marks!)
      this.bind(SHAPE_UNIT, this.shape ?? this.atlas, this.surface.at.u_shape!)
    }
    gl.uniform1f(this.surface.at.u_bloodShare!, blood)
  }

  private useHand(): void {
    this.gl.uniform1f(this.hand.at.u_line!, this.fingerPen)
    const { gl } = this
    if (this.byShape) return
    this.bind(0, this.handFront, this.hand.at.u_front!)
    this.bind(1, this.handBack, this.hand.at.u_behind!)
    const [r, g, b] = this.sharedHand.tone
    gl.uniform3f(this.hand.at.u_handTone!, r / 255, g / 255, b / 255)
  }

  private setPart(program: Program, { part, tag, light, heights, posed: { away, facing, folds = 0, slewed = 0, hollow, shows, inside, behind } }: Drawn, motion: FigureMotion): void {
    const { near, ahead, shades, turned, nodded, swung, slid, trunk } = motion
    const { gl } = this
    const { at } = program
    gl.uniform2i(at.u_tag!, ...tag)
    gl.uniform1f(at.u_bias!, part.bias)
    gl.uniform1f(at.u_kept!, part.role === 'skirt' || part.role === 'trunk' ? this.kept : 0)
    gl.uniform2f(at.u_armBias!, 0, behind ? -HIDDEN : 0)
    gl.uniform1i(at.u_carried!, Number(!light))
    if (part.role === 'hand') {
      const { tone, wristTone, paint } = this.figure.manifest.arms[part.side!].hand
      if (paint) {
        for (const [name, [r, g, b]] of [['u_lit', paint.light], ['u_inShade', paint.shade], ['u_flushed', paint.flush]] as const) gl.uniform3f(at[name]!, r / 255, g / 255, b / 255)
        gl.uniform3f(at.u_ink!, ...(this.figure.manifest.drawing.ink?.skin.tone ?? PLAIN_INK) as [number, number, number])
        gl.uniform3fv(at['u_bends[0]']!, motion.fingersOf(part.side!).flatMap(([knuckle, middle, end]) => [knuckle!, middle!, end!]))
      }
      gl.uniform3f(at.u_tone!, tone[0] / 255, tone[1] / 255, tone[2] / 255)
      gl.uniform3f(at.u_wristTone!, wristTone[0] / 255, wristTone[1] / 255, wristTone[2] / 255)
      gl.uniform1f(at.u_hangs!, near[part.side!])
      gl.uniform1f(at.u_shaded!, shades[part.side!])
      gl.uniform1f(at.u_inCuff!, this.figure.manifest.parts.some(p => p.role === 'sleeve' && p.side === part.side) ? near[part.side!] : 0)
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
    picture('u_behind', part.behind)
    gl.uniform1i(at.u_seenBehind!, Number(!!part.behind))
    gl.uniform1i(at.u_flanks!, Number(!!part.flanks))
    gl.uniform1f(at.u_farOwn!, smoothstep(40, 70, turned))
    gl.uniform1f(at.u_aroundBack!, part.aroundBack ? smoothstep(6, 30, turned) : 0)
    picture('u_raised', part.raised?.picture)
    const around = part.raised?.around
    const [from, to] = [part.drawn?.min?.[1] ?? 0, part.drawn?.max?.[1] ?? 1]
    gl.uniform4f(at['u_around.place']!, from, to - from, around?.w ?? 0, around?.h ?? 0)
    gl.uniform2f(at['u_around.at']!, around?.u ?? 0, around?.v ?? 0)
    const under = part.role === 'skirt' && part.plain ? this.coat : undefined
    picture('u_coat', under)
    gl.uniform1f(at.u_aside!, under ? Math.max(smoothstep(3, 16, turned), smoothstep(0, APART, swung)) : 0)
    const lining = part.raised?.lining ?? part.lining
    gl.uniform4f(at.u_lining!, (lining?.[0] ?? 0) / 255, (lining?.[1] ?? 0) / 255, (lining?.[2] ?? 0) / 255, lining || part.role === 'skirt' && part.back ? facing : 0)
    gl.uniform1f(at.u_folded!, hollow === undefined ? 0 : facing)
    gl.uniform1i(at.u_shows!, Number(!!shows && folds > 0))
    const behindSleeve = inside ? this.sleevesNearer - part.bias + THROUGH : 0
    gl.uniform1f(at.u_behindSleeve!, behindSleeve)
    if (at.u_ahead) gl.uniform1f(at.u_ahead, Math.max(0, behindSleeve) + (part.role !== 'skirt' && part.marked ? GEM_AHEAD : 0))
    gl.uniform1f(at.u_hollow!, hollow ?? (part.picture ? part.picture.y + 0.5 * part.picture.h : 0))
    gl.uniform2i(at.u_worn!, Number(!!part.raised), Number(!!part.covered))
    // On trial with what the garments are made of: another package is drawn as before.
    if (this.figure.manifest.garmentsOnTrial && part.raised) {
      const { elbow: [, elbow], wrist: [, wrist], scale } = this.figure.manifest.arms[part.side!]
      gl.uniform3f(at.u_crease!, elbow - CROOK[0] * (wrist - elbow), CROOK[0] * (wrist - elbow), CROOK[1] * scale * Math.max(0, ahead[part.side!]) * (1 - near[part.side!]))
    }
    gl.uniform1i(at.u_sideCloth!, Number(!!this.figure.manifest.garmentsOnTrial && !!part.raised && !!part.plain))
    gl.uniform2i(at.u_table!, ...heights)
    const rings = part.ring !== undefined && isWorn(part)
    gl.uniform3i(at.u_has!, Number(!!part.plain), Number(!!part.back), Number(rings))
    // The plain picture of a coat has no line along its sleeves: turned, that would be drawn out broad.
    const fades = fadesBesideSleeves(part)
    // On the rims of what was taken apart from one drawing a dot is half the one's and half the other's. Once they have come apart, by a turn or by swinging, each has its own there.
    const faded = fades ? Math.max(smoothstep(...FADES, turned), part.hang || part.coat ? smoothstep(0, APART, slid) : 0) : 0
    // Of the line between a coat and a sleeve each has some of the dots: once the two have come apart there, the coat goes without its own.
    if (inside && fades) gl.uniform4f(at.u_lifted!, Math.max(faded, this.apart[0]), Math.max(faded, this.apart[1]), this.middle, 0)
    else gl.uniform4f(at.u_lifted!, 1 - near[0], 1 - near[1], part.split ?? -1, isOnArm(part.role) ? Math.max(1 - near[part.side!], part.raised ? smoothstep(...SLEWED, slewed) : 0) : faded)
    const ragged = part.role === 'cape' && this.figure.surfaces.some(s => s.part.side === part.side && s.part.raised?.around)
    gl.uniform1f(at.u_ragged!, ragged ? smoothstep(0, 0.3, 1 - near[part.side!]!) : 0)
    const skin = part.material === 'skin'
    // Between the folds of cloth with gaps, what is all but clear shows once it has turned.
    const least = (part.gaps ? 120 - 113 * Math.min(1, 1.5 * away) : 120) / 255
    gl.uniform4f(at.u_cut!, skin ? 100 / 255 : least, skin || part.plain ? 0 : 205 / 255, skin ? ON_SKIN[0] : 0.2 + (FOLDS[0] - 0.2) * folds, skin ? ON_SKIN[1] : 0.88 + (FOLDS[1] - 0.88) * folds)
    if (part.role === 'held') gl.uniform4f(at.u_cut!, least, 0, 0.75, 0.4)
    gl.uniform3f(at.u_shadeTone!, ...SHADE[skin ? 'skin' : 'cloth'])
    const garment = garmentOf({ light: this.light }, part)
    if (this.light) {
      gl.uniform3f(at.u_from!, ...lightFor(this.figure.manifest, part))
      gl.uniform1i(at.u_garment!, garment)
      gl.uniform1f(at.u_flares!, isSheet(part) ? SHEET_FLARES : 1)
      const [across, away] = this.shape && garment >= 0 && part.picture ? yawOf(trunk, -part.picture.y - part.picture.h / 2) : NOWHERE
      gl.uniform2f(at.u_yaw!, across, away)
      gl.uniform1f(at.u_shown!, garment < 0 ? 0 : Math.max(smoothstep(4, 20, turned), isOnArm(part.role) ? smoothstep(0, 0.5, 1 - near[part.side!]) : 0))
    }
    const showing = this.skinOn.get(part)
    gl.uniform1i(at.u_showsSkin!, Number(!!showing))
    if (showing) this.bind(SKIN_UNIT, showing, at.u_skinOn!)
    if (showing || garment >= 0) {
      gl.uniform3f(at.u_skinShade!, ...SHADE.skin)
      gl.uniform2f(at.u_skinLight!, ...ON_SKIN)
    }
    gl.uniform1i(at.u_frontOnly!, Number(!!part.frontOnly))
    // Nodding shows no more of its sides than are above the chin.
    if (part.neck) gl.uniform4f(at.u_neck!, smoothstep(3, 16, turned), part.neck.at(-1)![0], smoothstep(2, 9, nodded), part.neck[0]![0] + 14)
    else gl.uniform4f(at.u_neck!, 0, 0, 0, 0)
    gl.uniform3i(at.u_low!, Number(hasSides(part)), part.role === 'skirt' ? 1 : part.marked ? 2 : 0, Number(!!part.open))
    // The rim of a sleeve was drawn from the front too: as she turns, what is carried round comes in its place.
    gl.uniform4f(at.u_sides!, rings && !hasSides(part) ? smoothstep(3, 14, turned) : away, least, this.lens.from, part.hemEven ?? 0)
    gl.uniform2f(at.u_join!, ...joinOf(part, this.figure.manifest))
    const own = part.role === 'arm' ? this.figure.manifest.arms[part.side!].hand : null
    // A lifted forearm goes over into the hand in the hand's own light.
    const wrist = own?.paint ? own.wristTone.map((v, i) => own.paint!.light[i]! + (v - own.paint!.light[i]!) * near[part.side!]) : own?.wristTone
    gl.uniform4f(at.u_wrist!, (wrist?.[0] ?? 0) / 255, (wrist?.[1] ?? 0) / 255, (wrist?.[2] ?? 0) / 255, wrist ? 1 : 0)
  }

  private dropTarget(): void {
    const { gl, target } = this
    if (!target) return
    for (const texture of [target.color, target.tags, target.lines, target.squares, target.places, target.near, target.shades]) {
      if (texture) gl.deleteTexture(texture)
    }
    gl.deleteRenderbuffer(target.depth)
    gl.deleteFramebuffer(target.frame)
    gl.deleteFramebuffer(target.lineFrame)
    gl.deleteFramebuffer(target.squareFrame)
    gl.deleteFramebuffer(target.nearFrame)
    gl.deleteFramebuffer(target.shadeFrame)
    this.target = null
  }

  dispose(): void {
    const { gl } = this
    this.dropTarget()
    this.dropHead()
    this.edges?.dispose()
    for (const { vao, buffers } of this.drawn) {
      gl.deleteVertexArray(vao)
      for (const buffer of buffers) gl.deleteBuffer(buffer)
    }
    this.drawn.length = 0
    for (const texture of this.textures) gl.deleteTexture(texture)
    this.textures.length = 0
    for (const made of [this.surface, this.hand, this.ornament, this.lines, this.squares, this.nearLines, this.shades, this.finish]) {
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
function hasSides({ role, once }: VnextPart): boolean {
  return isLow(role) && (!!once || role !== 'onLeg' && role !== 'onFoot')
}

/** Whether a surface of rings is worn on an arm, and painted anew round its far side. */
function isWorn({ role }: VnextPart): boolean {
  return isOnArm(role) && role !== 'arm'
}

/** In the crook of an arm the cloth lies on itself: what is so far above the elbow, of the forearm, gives way to the forearm before it, by so many of the shared arm's points; less to both sides, to the elbow and as far again up. */
const CROOK = [0.4, 8] as const
/** Where the forearm goes over into the hand neither has light of its own: from here to here above the wrist, on the shared arm. */
const WRIST_PLAIN = [60, 280] as const

/** Where along a pair of trousers its light tells: the seat and the two legs are one cloth, with no jump in it where they meet. */
function joinOf({ role, side }: VnextPart, { arms, legs }: VnextManifest): [number, number] {
  if (role === 'arm') {
    const { wrist, scale } = arms[side!]
    return [wrist[1] - WRIST_PLAIN[0] * scale, wrist[1] - WRIST_PLAIN[1] * scale]
  }
  if (!legs?.trousers || (role !== 'pelvis' && role !== 'leg')) return [0, 0]
  const { waist, crotch, bones: [left, right] } = legs
  const apart = right.hip[0] - left.hip[0]
  return role === 'leg' ? [crotch, crotch + 0.6 * apart] : [Math.max(crotch - 0.55 * apart, waist + 20), waist]
}

/** Whether turned a part is painted plain, without the line it has along its sleeves. */
function fadesBesideSleeves({ role, material, plain, split }: VnextPart): boolean {
  return role === 'trunk' && material !== 'skin' && !!plain && split === undefined
}

/** Whether it was taken apart from one drawing with others and hangs on them, thin; a coat does not. */
function isSheet({ hang, coat }: Pick<VnextPart, 'hang' | 'coat'>): boolean {
  return !!hang && !coat
}

function traitsOf({ role, material, side, hang, coat }: VnextPart, { legs }: VnextManifest): number {
  if (isOnArm(role)) return (side === 0 ? TRAIT.onLeft : TRAIT.onRight) | (role === 'hand' || role === 'palm' || role === 'held' ? TRAIT.hand : 0) | (role === 'cape' ? TRAIT.cape : 0)
  if (role === 'body') return TRAIT.body | TRAIT.above
  if (role === 'trunk' && material === 'cloth') return TRAIT.above
  if (role === 'pelvis' || role === 'skirt') return TRAIT.below | (legs!.trousers ? TRAIT.trousers : 0) | (role === 'pelvis' ? TRAIT.pelvis : 0)
  if (role === 'onLeg' || role === 'onFoot') return TRAIT.onLeg
  return role === 'trunk' && (material === 'band' || material === 'garment' || material === 'ornament') ? TRAIT.worn | (isSheet({ hang, coat }) ? TRAIT.sheet : 0) : 0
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

/** Which side of the drawing a ring begins on: 1 the right, -1 the left, as the arm's on the right does, which is the other one mirrored. */
function wayRound(drawn: Float32Array, first: number, ring: number): 1 | -1 {
  return drawn[first * 3]! < drawn[(first + (ring >> 1)) * 3]! ? -1 : 1
}

/**
 * For each vertex of a ring, the drawing x it is painted from once the arm is lifted, and how much: nothing over the
 * front, all of it past the front's edge, and behind, which was never drawn, over 1 by how far round to its middle (2).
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
    const way = wayRound(drawn, r, ring)
    for (let i = 0; i < ring; i++) {
      const round = 2 * Math.PI * i / ring
      const angle = Math.atan2(Math.cos(round), Math.sin(round))
      const away = Math.abs(angle)
      // Past the edge the drawing is read back inward, and forth again.
      let across = away <= RING_FRONT ? Math.sin(away) : edge - (away - RING_FRONT)
      if (across < -edge) across = -2 * edge - across
      out[(r + i) * 2] = (low + high) / 2 + (angle < 0 ? -way : way) * across * (high - low) / 2
      out[(r + i) * 2 + 1] = Math.min(1, Math.max(0, (away - RING_FRONT) / 0.12)) + Math.max(0, away / (Math.PI / 2) - 1)
    }
  }
  return out
}

/** For each vertex of rings of so many where round its ring it is, as a cosine and a sine. */
export function roundOf(count: number, ring: number): Float32Array {
  return Float32Array.from({ length: count * 2 }, (_, k) => (k % 2 ? Math.sin : Math.cos)(2 * Math.PI * ((k >> 1) % ring) / ring))
}

/** For each vertex of a ring, the drawing x at which the picture of its back is read: once over, from the one side to the other. */
export function readOnce(drawn: Float32Array, ring: number): Float32Array {
  const out = new Float32Array(drawn.length / 3)
  for (let r = 0; r < out.length; r += ring) {
    let low = Infinity
    let high = -Infinity
    for (let i = r; i < r + ring; i++) {
      low = Math.min(low, drawn[i * 3]!)
      high = Math.max(high, drawn[i * 3]!)
    }
    const way = wayRound(drawn, r, ring)
    for (let i = 0; i < ring; i++) {
      const round = 2 * Math.PI * i / ring
      const angle = Math.atan2(Math.cos(round), Math.sin(round))
      const away = Math.abs(angle)
      const across = away <= RING_FRONT ? Math.sin(away) : Math.sin(RING_FRONT) * (Math.PI - away) / (Math.PI - RING_FRONT)
      out[r + i] = (low + high) / 2 + (angle < 0 ? -way : way) * across * (high - low) / 2
    }
  }
  return out
}

/** Rings each as wide as those about it are: an outline with steps in it would tear what is carried round its side. */
function evenRings(drawn: Float32Array, ring: number): Float32Array {
  const count = drawn.length / 3 / ring
  const ends = Array.from({ length: count }, (_, r) => {
    let [low, high] = [Infinity, -Infinity]
    for (let o = r * ring * 3; o < (r + 1) * ring * 3; o += 3) {
      low = Math.min(low, drawn[o]!)
      high = Math.max(high, drawn[o]!)
    }
    return [low, high] as const
  })
  const out = drawn.slice()
  for (let r = 0; r < count; r++) {
    // As many on either side: at the ends a slant stays a slant.
    const reach = Math.min(8, r, count - 1 - r)
    let [low, high] = [0, 0]
    for (let i = r - reach; i <= r + reach; i++) {
      low += ends[i]![0] / (2 * reach + 1)
      high += ends[i]![1] / (2 * reach + 1)
    }
    const [from, to] = ends[r]!
    const size = to - from || 1
    for (let o = r * ring * 3; o < (r + 1) * ring * 3; o += 3) out[o] = low + (drawn[o]! - from) / size * (high - low)
  }
  return out
}

/** Has the sides of a skirt read from where they are laid out flat in the picture of its far side: how much of that is painted stays as sidesOf() has it. */
function laidOut(around: Float32Array, drawn: Float32Array, ring: number, { left, right, radian, until }: NonNullable<VnextPart['flanks']>): void {
  for (let first = 0; first < drawn.length / 3; first += ring) {
    let [low, high] = [Infinity, -Infinity]
    for (let v = first; v < first + ring; v++) {
      low = Math.min(low, drawn[v * 3]!)
      high = Math.max(high, drawn[v * 3]!)
    }
    for (let i = 0; i < ring; i++) {
      const round = 2 * Math.PI * i / ring
      const out = Math.max(0, until - Math.abs(Math.atan2(Math.cos(round), Math.sin(round)))) * radian
      const v = first + i
      around[v * 2] = drawn[v * 3]! < (low + high) / 2 ? left - out : right + out
    }
  }
}

/**
 * For each vertex of a ring of the legs, the drawing x it is painted from once it has turned and how much, as
 * repainted(); and how far round to the side it is: 0 where the front ends, 1 at the outline, 10 and on behind.
 */
export function sidesOf(drawn: Float32Array, ring: number, foot: boolean, once = false): { around: Float32Array, side: Float32Array } {
  const around = repainted(foot ? drawn : evenRings(drawn, ring), ring)
  const side = new Float32Array(drawn.length / 3)
  const edge = Math.sin(RING_FRONT)
  for (let i = 0; i < ring; i++) {
    const round = 2 * Math.PI * i / ring
    const angle = Math.atan2(Math.cos(round), Math.sin(round))
    const away = Math.abs(angle)
    const behind = away > Math.PI / 2 + 0.01
    for (let v = i; v < side.length; v += ring) {
      side[v] = behind ? 10 + (away - Math.PI / 2) / (Math.PI / 2) : (away - RING_FRONT) / (Math.PI / 2 - RING_FRONT)
      around[v * 2 + 1] = Math.min(1, Math.max(0, (away - (once ? ONCE_FRONT : RING_FRONT)) / 0.12)) + (behind ? 1 : 0)
      if (!once && (!foot || away <= RING_FRONT)) continue
      // A shoe has its buckle once: what stands at its edge is carried back, not the whole of it folded.
      const first = v - i
      let [low, high] = [Infinity, -Infinity]
      for (let o = first; o < first + ring; o++) {
        low = Math.min(low, drawn[o * 3]!)
        high = Math.max(high, drawn[o * 3]!)
      }
      if (once) {
        // Laid out flat about the middle of the back, half a width to a radian: there its two sides meet, and over the front it is not read.
        around[v * 2] = (low + high) / 2 + wayRound(drawn, first, ring) * (angle < 0 ? -1 : 1) * (Math.PI - away) * (high - low) / 2
        continue
      }
      around[v * 2] = (low + high) / 2 + wayRound(drawn, first, ring) * Math.sign(angle) * (edge + (0.95 - edge) * Math.min(1, (away - RING_FRONT) / RING_FRONT)) * (high - low) / 2
    }
  }
  return { around, side }
}
