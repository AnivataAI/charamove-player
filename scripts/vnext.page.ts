// The page scripts/vnext-compare.ts draws on: a vNext player for frames written out one by one.

import type { VnextFigure, VnextPose } from '../src/vnext/index'
import type { VnextView } from '../src/vnext/renderer'
import { loadVnextFigure, loadVnextHand, VnextPlayer } from '../src/vnext/index'

let player: VnextPlayer
let canvas: HTMLCanvasElement
let figure: VnextFigure

export async function open(figureUrl: string, handUrl: string, width: number, height: number, view: VnextView, samples: number): Promise<{ renderer: string, loadMs: number, openMs: number }> {
  const start = performance.now()
  const [loaded, hand] = await Promise.all([loadVnextFigure(figureUrl), loadVnextHand(handUrl)])
  const read = performance.now()
  figure = loaded
  canvas = document.createElement('canvas')
  document.body.append(canvas)
  try {
    player = new VnextPlayer(canvas, figure, hand, { samples })
  }
  catch (error) {
    throw new Error(`${String(error)} ${JSON.stringify((error as { params?: unknown }).params ?? '')}`)
  }
  player.resize(width, height, 1)
  player.setView(view)
  const gl = canvas.getContext('webgl2')!
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  return { renderer: String(info && gl.getParameter(info.UNMASKED_RENDERER_WEBGL)), loadMs: read - start, openMs: performance.now() - read }
}

/** Draws a frame and gives its pixels, premultiplied RGBA from the top left, in base64. */
export function frame(pose: VnextPose, seconds: number, cut: boolean): string {
  player.drawPose(pose, seconds, { cut })
  const gl = canvas.getContext('webgl2')!
  const { width, height } = canvas
  const pixels = new Uint8Array(width * height * 4)
  gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
  if (gl.getError() !== gl.NO_ERROR) throw new Error('WebGL reports an error')
  let text = ''
  for (let y = height - 1; y >= 0; y--) {
    const row = pixels.subarray(y * width * 4, (y + 1) * width * 4)
    for (let i = 0; i < row.length; i += 4096) text += String.fromCharCode(...row.subarray(i, i + 4096))
  }
  return btoa(text)
}

/** Milliseconds a frame: worked out on the processor, and whole, waiting for the card, over the poses in turn. */
export function bench(poses: VnextPose[], rounds: number): { processor: number[], whole: number[] } {
  const gl = canvas.getContext('webgl2')!
  const wait = new Uint8Array(4)
  const processor: number[] = []
  const whole: number[] = []
  for (let r = 0; r < rounds; r++) {
    for (const pose of poses) {
      const start = performance.now()
      player.drawPose(pose, 1 / 60)
      processor.push(performance.now() - start)
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, wait)
      whole.push(performance.now() - start)
    }
  }
  return { processor, whole }
}
