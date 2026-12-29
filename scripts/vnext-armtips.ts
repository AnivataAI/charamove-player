// Where the end of an arm of glasses shows again beside the hair, it was painted on the ear, and stays there when a turned
// head shows the arm itself. The scene has what the ear looks like without it; here that is laid on the head's own ears.

import type { Anime25DPlaybackLayer } from '../src/package/types'
import type { VnextHeadTip } from '../src/vnext/head'
import type { Pixels, Place } from './vnext-align'
import { Buffer } from 'node:buffer'

/** The ear without an arm's end, by the drawing: opaque where that was, `fine` texels to a drawing pixel, whose edges `x` and `y` are. */
export interface ArmTip { x: number, y: number, fine: number, pixels: Pixels }

/** What a texel has of the tip is taken over so many places in it each way. */
const PLACES = 4

/** The tip's colour and alpha over a stretch of the drawing. */
function over({ x, y, fine, pixels: { width, height, rgba } }: ArmTip, left: number, top: number, wide: number, high: number): number[] {
  const sum = [0, 0, 0, 0]
  for (let j = 0; j < PLACES; j++) {
    for (let i = 0; i < PLACES; i++) {
      const u = Math.floor((left + (i + 0.5) / PLACES * wide - x) * fine)
      const v = Math.floor((top + (j + 0.5) / PLACES * high - y) * fine)
      if (u < 0 || v < 0 || u >= width || v >= height) continue
      const at = (v * width + u) * 4
      for (let c = 0; c < 3; c++) sum[c]! += rgba[at + c]! * rgba[at + 3]!
      sum[3]! += rgba[at + 3]!
    }
  }
  return [...sum.slice(0, 3).map(v => sum[3]! > 0 ? Math.round(v / sum[3]!) : 0), Math.round(sum[3]! / PLACES ** 2)]
}

/** The tip as it goes on each of the head's ears that have something there. */
export function tipsOnEars(layers: readonly Anime25DPlaybackLayer[], { width: across, height: down, rgba }: Pixels, place: Place, tip: ArmTip): VnextHeadTip[] {
  return layers.filter(({ role }) => role === 'ears').flatMap((layer) => {
    const [left, top, wide, high] = [layer.atlas.x * across, layer.atlas.y * down, layer.atlas.w * across, layer.atlas.h * down].map(Math.round) as [number, number, number, number]
    // A texel in the drawing, whose pixels have their middles at whole numbers as `place` has it, and their edges as the tip has.
    const [sx, sy] = [layer.w / wide * place.scale, layer.h / high * place.scale]
    const [x0, y0] = [layer.x * place.scale + place.x + 0.5, layer.y * place.scale + place.y + 0.5]
    const within = (at: number, most: number) => Math.max(0, Math.min(most, at))
    const [u0, v0] = [within(Math.floor((tip.x - x0) / sx), wide), within(Math.floor((tip.y - y0) / sy), high)]
    const [u1, v1] = [within(Math.ceil((tip.x + tip.pixels.width / tip.fine - x0) / sx), wide), within(Math.ceil((tip.y + tip.pixels.height / tip.fine - y0) / sy), high)]
    const texels = new Map<string, number[]>()
    let [l, t, r, b] = [Infinity, Infinity, -Infinity, -Infinity]
    for (let v = v0; v < v1; v++) {
      for (let u = u0; u < u1; u++) {
        const color = over(tip, x0 + u * sx, y0 + v * sy, sx, sy)
        if (color[3] === 0 || rgba[((top + v) * across + left + u) * 4 + 3] === 0) continue
        texels.set(`${u},${v}`, color)
        ;[l, t, r, b] = [Math.min(l, u), Math.min(t, v), Math.max(r, u + 1), Math.max(b, v + 1)]
      }
    }
    if (texels.size === 0) return []
    const [w, h] = [r - l, b - t]
    const out = new Uint8Array(w * h * 4)
    for (let i = 0; i < w * h; i++) out.set(texels.get(`${l + i % w},${t + Math.floor(i / w)}`) ?? [0, 0, 0, 0], i * 4)
    return [{ layer: layer.name, u: l, v: t, w, h, rgba: Buffer.from(out).toString('base64') }]
  })
}
