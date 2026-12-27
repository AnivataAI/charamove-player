// The page's side of scripts/vnext-check-gl.ts, bundled into the page as `VnextGl`: draws the made-up figure of
// src/vnext/figure.test-support.ts with a vNext player on a real WebGL2, and tells how its frames differ.

import type { VnextFigure, VnextHand, VnextPosePatch } from '../src/vnext/index'
import { BROAD, madeFigure, madeHand, madePicture, SLIGHT } from '../src/vnext/figure.test-support'
import { patchPose, standingPose, VNEXT_HAND_SHAPES, VnextPlayer } from '../src/vnext/index'
import { readHandMesh, readSurfaces } from '../src/vnext/load'

const WIDTH = 420
const HEIGHT = 480

export interface VnextGlReport {
  renderer: string
  /** What did not hold. */
  failures: string[]
  /** Pixels the figure covers, or changes in, in each frame. */
  counts: Record<string, number>
}

async function figureOf(build: typeof SLIGHT): Promise<VnextFigure> {
  const { manifest, geometry } = madeFigure(build)
  const picture = (bloody: boolean) => createImageBitmap(new ImageData(madePicture(manifest, bloody), manifest.atlas.width, manifest.atlas.height), { premultiplyAlpha: 'none' })
  return { manifest, surfaces: readSurfaces(manifest, geometry.buffer), atlas: await picture(false), blood: await picture(true) }
}
async function handOf(): Promise<VnextHand> {
  const { manifest, geometry } = madeHand()
  const picture = () => createImageBitmap(new ImageData(new Uint8ClampedArray(16 * 16 * 4).fill(200), 16, 16), { premultiplyAlpha: 'none' })
  return { ...readHandMesh(manifest, geometry.buffer), front: await picture(), back: await picture() }
}

export async function run(): Promise<VnextGlReport> {
  const [slight, broad, hand] = await Promise.all([figureOf(SLIGHT), figureOf(BROAD), handOf()])
  const failures: string[] = []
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
      player.replaceFigure(broad)
      changed('another figure', stand, draw('the broad figure', {}), true)
    }
    player.dispose()
    if (samples !== 2) gl.getExtension('WEBGL_lose_context')?.loseContext()
  }
  return { renderer, failures, counts }
}
