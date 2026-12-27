// The page's side of scripts/vnext-check-gl.ts, bundled into the page as `VnextGl`: draws the made-up figure of
// src/vnext/figure.test-support.ts with a vNext player on a real WebGL2, and tells how its frames differ.

import type { VnextFigure, VnextHand, VnextPosePatch } from '../src/vnext/index'
import { BROAD, madeFigure, madeHand, madePicture, SLIGHT } from '../src/vnext/figure.test-support'
import { patchPose, standingPose, VNEXT_HAND_SHAPES, VnextPlayer } from '../src/vnext/index'
import { atlasBitmap, bloodBitmap, readHandMesh, readSurfaces } from '../src/vnext/load'

const WIDTH = 420
const HEIGHT = 480

export interface VnextGlReport {
  renderer: string
  /** What did not hold. */
  failures: string[]
  /** Pixels the figure covers, or changes in, in each frame. */
  counts: Record<string, number>
}

/** With `clear`, the blood's picture has its colours but is clear all over. */
async function figureOf(build: typeof SLIGHT, clear = false): Promise<VnextFigure> {
  const { manifest, geometry } = madeFigure(build)
  const picture = (bloody: boolean) => new ImageData(madePicture(manifest, bloody), manifest.atlas.width, manifest.atlas.height)
  const blood = picture(true)
  if (clear) {
    for (let i = 3; i < blood.data.length; i += 4) blood.data[i] = 0
  }
  return { manifest, surfaces: readSurfaces(manifest, geometry.buffer), atlas: await atlasBitmap(picture(false)), blood: await bloodBitmap(blood) }
}
async function handOf(): Promise<VnextHand> {
  const { manifest, geometry } = madeHand()
  const picture = () => atlasBitmap(new ImageData(new Uint8ClampedArray(16 * 16 * 4).fill(200), 16, 16))
  return { ...readHandMesh(manifest, geometry.buffer), front: await picture(), back: await picture() }
}

const KINDS = ['Program', 'Texture', 'Buffer', 'VertexArray', 'Framebuffer', 'Renderbuffer', 'Shader'] as const

/** Counts what a context makes less what it lets go; read it as [kind, count] of what is left. */
function counting(gl: WebGL2RenderingContext): () => string[] {
  const left = new Map<string, Set<unknown>>()
  for (const kind of KINDS) {
    const live = new Set<unknown>()
    left.set(kind, live)
    const [make, drop] = [`create${kind}`, `delete${kind}`] as const
    const own = gl as unknown as Record<string, (...args: unknown[]) => unknown>
    const [made, dropped] = [own[make]!.bind(gl), own[drop]!.bind(gl)]
    own[make] = (...args) => {
      const one = made(...args)
      live.add(one)
      return one
    }
    own[drop] = (one) => {
      live.delete(one)
      return dropped(one)
    }
  }
  return () => [...left].flatMap(([kind, live]) => live.size > 0 ? [`${live.size} ${kind}`] : [])
}

/** What a player does on wrong turns: nothing is left on the card, and nothing sticks. */
function wrongTurns(slight: VnextFigure, broad: VnextFigure, hand: VnextHand): string[] {
  const failures: string[] = []
  const canvas = document.createElement('canvas')
  const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false })!
  const left = counting(gl)
  const tooLarge = { ...broad, atlas: { width: 1e6, height: 8 } as ImageBitmap }
  const refused = (what: string, act: () => void) => {
    try {
      act()
      failures.push(`${what} is not refused`)
    }
    catch {}
  }
  refused('a figure too large for the card', () => new VnextPlayer(canvas, tooLarge, hand))
  if (left().length > 0) failures.push(`a player that could not be made leaves ${left().join(', ')}`)

  const player = new VnextPlayer(canvas, slight, hand, { samples: 1 })
  player.resize(WIDTH, HEIGHT, 1)
  player.drawPose(standingPose(), 0)
  const before = left().join(', ')
  refused('another figure too large for the card', () => player.replaceFigure(tooLarge))
  if (left().join(', ') !== before) failures.push(`a figure refused leaves ${left().join(', ')}, not ${before}`)

  // A time that is no number holds nothing up.
  const end = () => player.getPose()!.loose.strands[0]!.join()
  player.drawPose(standingPose(), Number.NaN)
  const still = end()
  for (let i = 0; i < 12; i++) player.drawPose({ ...standingPose(), wind: 1 }, 1 / 24)
  if (end() === still) failures.push('what hangs loose stands still after a time that is no number')
  const broken = player.getPose()!
  broken.loose.strands[0]![5] = Number.NaN
  if (player.renderPose(broken)) failures.push('a stored frame with no number in it is drawn')

  // Another figure, and a new size before the next frame.
  player.replaceFigure(broad)
  player.resize(WIDTH / 2, HEIGHT / 2, 1)
  const middle = new Uint8Array(4)
  gl.readPixels(WIDTH / 4, HEIGHT / 4, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, middle)
  if (middle[3] !== 255) failures.push('another figure is not there after a new size')

  player.dispose()
  player.replaceFigure(slight)
  player.dispose()
  if (left().length > 0) failures.push(`a player let go leaves ${left().join(', ')}`)
  return failures
}

export async function run(): Promise<VnextGlReport> {
  const [slight, broad, clear, hand] = await Promise.all([figureOf(SLIGHT), figureOf(BROAD), figureOf(SLIGHT, true), handOf()])
  const failures = wrongTurns(slight, broad, hand)
  const counts: Record<string, number> = {}
  let renderer = ''
  const canvas = document.createElement('canvas')
  for (const samples of [1, 2, 3, 4]) {
    const own = samples === 2 ? canvas : document.createElement('canvas')
    const player = new VnextPlayer(own, slight, hand, { samples })
    const gl = own.getContext('webgl2')!
    const info = gl.getExtension('WEBGL_debug_renderer_info')
    renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER))
    player.setBreathing(false)
    player.resize(WIDTH, HEIGHT, 1)

    const read = (name: string): Uint8Array => {
      const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
      gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const error = gl.getError()
      if (error !== gl.NO_ERROR) failures.push(`${name}: the context reports ${error}`)
      return pixels
    }
    const draw = (name: string, patch: VnextPosePatch): Uint8Array => {
      player.drawPose(patchPose(standingPose(), patch), 1 / 24)
      const pixels = read(name)
      let covered = 0
      let over = 0
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i + 3]! > 0) covered++
        if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) > pixels[i + 3]! + 1) over++
      }
      counts[`${name}, ${samples} samples`] = covered
      if (covered < WIDTH * HEIGHT * 0.1 || covered > WIDTH * HEIGHT * 0.9) failures.push(`${name}, ${samples} samples: ${covered} pixels drawn`)
      if (over > 0) failures.push(`${name}, ${samples} samples: ${over} pixels brighter than premultiplied colours can be`)
      if (pixels[3] !== 0) failures.push(`${name}, ${samples} samples: the corner is not clear`)
      return pixels
    }
    const changed = (name: string, a: Uint8Array, b: Uint8Array, expected: boolean) => {
      let count = 0
      for (let i = 0; i < a.length; i += 4) {
        if ([0, 1, 2, 3].some(c => Math.abs(a[i + c]! - b[i + c]!) > 2)) count++
      }
      counts[`${name}, ${samples} samples`] = count
      if (expected ? count < 500 : count > 0) failures.push(`${name}, ${samples} samples: ${count} pixels changed`)
    }

    const stand = draw('standing', {})
    const stored = player.getPose()!
    changed('blood shown', stand, draw('with blood', { blood: 1 }), true)
    const raised = { elbow: [0.55, 0.75, -0.35] as [number, number, number], forearm: [28, 0, -3] as [number, number, number], twist: 0, fingers: VNEXT_HAND_SHAPES.open.map(f => [...f]) }
    changed('an arm raised', stand, draw('raised', { left: raised }), true)
    changed('a turn', stand, draw('turned', { yaw: 18, head: { yaw: 12 } }), true)
    if (!player.renderPose(stored)) failures.push('a stored frame is refused')
    changed('a stored frame again', stand, read('stored'), false)

    if (samples === 2) {
      // The context taken away and given back: the same frame, with nothing asked of the host.
      const lose = gl.getExtension('WEBGL_lose_context')
      if (lose) {
        const event = (name: string) => new Promise(resolve => own.addEventListener(name, resolve, { once: true }))
        const lost = event('webglcontextlost')
        lose.loseContext()
        await lost
        player.tick(1 / 60)
        player.renderPose(stored)
        const back = event('webglcontextrestored')
        setTimeout(() => lose.restoreContext(), 0)
        await back
        changed('after the context came back', stand, read('restored'), false)
      }
      player.replaceFigure(clear)
      changed('blood that is clear', stand, draw('with clear blood', { blood: 1 }), false)
      player.replaceFigure(broad)
      changed('another figure', stand, draw('the broad figure', {}), true)
    }
    player.dispose()
    if (samples !== 2) gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return { renderer, failures, counts }
}
