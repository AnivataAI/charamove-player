// Of scripts/vnext-check-gl.page.ts: what a lock of hair casts on the face, as the browser draws it: on the face alone, however the head is held and
// whatever the face does, and by its own key.

import type { Anime25DPlayback, Anime25DPlaybackDocument } from '../src/package/types'
import type { HeadPainter } from '../src/vnext/face'
import { layersBehind, makeVnextHead, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from '../src/vnext/head'
import { DEG } from '../src/vnext/math'
import { castOnFace } from './vnext-onface'

/** The made-up head with something cast over a half of its face and far past it, whose key takes it `by` to the right as the head turns or nods. */
function cast(head: Anime25DPlaybackDocument, by: number): Anime25DPlaybackDocument {
  const made = structuredClone(head) as unknown as Anime25DPlayback
  const { layers, anchors: { face } } = made
  const hair = layers.find(({ role }) => role === 'front-hair')!
  const at = layers.findIndex(({ role }) => role === 'face')
  const [w, h] = [face.x1 - face.x0, face.y1 - face.y0]
  // Of one of its texels, all of it opaque.
  const atlas = { ...hair.atlas, x: hair.atlas.x + hair.atlas.w / 2, y: hair.atlas.y + hair.atlas.h / 4, w: 1 / 256, h: 1 / 256 }
  layers.splice(at + 1, 0, { ...layers[at]!, name: 'facedetail-1', role: 'facedetail', x: face.x0 - w / 2, y: face.y0 - h / 2, w, h: h * 2, atlas })
  const lattice = { box: [0, 0, 4096, 4096] as [number, number, number, number], grid: 2, back: Array.from({ length: 8 }, (_, i) => i % 2 === 0 ? -by : 0) }
  made.turnKeyforms = { 'facedetail:1': { plus: lattice, minus: lattice, up: lattice, down: lattice } }
  return made as unknown as Anime25DPlaybackDocument
}

export async function onFace(document_: Anime25DPlaybackDocument, picture: string, counts: Record<string, number>): Promise<string[]> {
  const failures: string[] = []
  const tell = (what: string, count: number, right: boolean) => {
    counts[what] = count
    if (!right) failures.push(`${what}: ${count}`)
  }
  /** In degrees. */
  const POSES: [string, Parameters<HeadPainter['update']>[0], object][] = [
    ['at rest', { yaw: 0, nod: 0, roll: 0 }, {}],
    ['turned', { yaw: 25, nod: 0, roll: 0 }, {}],
    ['turned the other way', { yaw: -25, nod: 0, roll: 0 }, {}],
    ['half turned and raised', { yaw: 12, nod: -6, roll: 0 }, {}],
    ['raised', { yaw: 0, nod: -11, roll: 0 }, {}],
    ['bowed and leant', { yaw: 0, nod: 11, roll: 10 }, {}],
    ['eyes shut, talking', { yaw: -15, nod: 0, roll: 0 }, { lidL: 0, lidR: 0, jaw: 1 }],
  ]
  /** The front of the head in each of the poses, as its own picture has it: on a figure lines are drawn along its edge. */
  const drawn = async (head: Anime25DPlaybackDocument, hidden: string[] = []): Promise<Uint8Array[]> => {
    const manifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place: { scale: 1, x: 0, y: 0 }, back: layersBehind(document_ as unknown as Anime25DPlayback), hidden }
    const painter = await makeVnextHead(manifest, head, picture).open(() => {})
    painter.resize(1.5)
    const all = POSES.map(([name, turn, face]) => {
      let front = new Uint8Array()
      painter.update({ yaw: turn.yaw * DEG, nod: turn.nod * DEG, roll: turn.roll * DEG }, 0, { cut: true, face: { autoBlink: false, hairWind: false, ...face } })
      painter.pictures((which, canvas) => {
        if (which !== 'front') return
        const gl = canvas.getContext('webgl2')!
        front = new Uint8Array(canvas.width * canvas.height * 4)
        gl.bindFramebuffer(gl.FRAMEBUFFER, null)
        gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, front)
        const error = gl.getError()
        if (error !== gl.NO_ERROR) failures.push(`cast on the face, ${name}: the context reports ${error}`)
      })
      return front
    })
    painter.dispose()
    return all
  }
  const packed = castOnFace(cast(document_, 0)).document
  const uncut = { ...packed, drawing: { version: 1 } } as Anime25DPlaybackDocument
  const [shaded, spilt, further] = [await drawn(packed), await drawn(uncut), await drawn(castOnFace(cast(document_, 40)).document)]
  // The same keys and all, but for the layer itself; and the face off it, which tells where that is seen.
  const [plain, faceless] = [await drawn(packed, ['facedetail-1']), await drawn(packed, ['facedetail-1', 'face'])]
  const before = await drawn(cast(document_, 0), ['facedetail-1'])
  const unlike = (a: Uint8Array, b: Uint8Array, i: number, by: number) => [0, 1, 2, 3].some(c => Math.abs(a[i + c]! - b[i + c]!) > by)
  for (const [k, [name]] of POSES.entries()) {
    let [on, off, spills, goes, others] = [0, 0, 0, 0, 0]
    for (let i = 0; i < plain[k]!.length; i += 4) {
      const seen = unlike(plain[k]!, faceless[k]!, i, 0)
      // Where the face is all but clear, at its very edge, it is a step or two of 255 out, by the rounding.
      if (unlike(shaded[k]!, plain[k]!, i, 3)) seen ? on++ : off++
      if (!seen && unlike(spilt[k]!, plain[k]!, i, 3)) spills++
      others += Number(unlike(plain[k]!, before[k]!, i, 0))
      goes += Number(unlike(further[k]!, shaded[k]!, i, 8))
    }
    tell(`cast on the face, ${name}`, on, on > 1000)
    tell(`cast past the face, ${name}`, off, off === 0)
    // Which it would be, if it were not cut to it.
    tell(`cast past it uncut, ${name}`, spills, spills > 500)
    tell(`the rest of the head for it, ${name}`, others, others === 0)
    if (name !== 'at rest') tell(`by a key that goes further, ${name}`, goes, goes > 200)
  }
  return failures
}

/** Each of a head's pictures lies where it is told to, however the head is held: only that much of it is taken. */
export async function whereTold(document_: Anime25DPlaybackDocument, picture: string, counts: Record<string, number>): Promise<string[]> {
  const failures: string[] = []
  const manifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place: { scale: 1, x: 0, y: 0 }, back: layersBehind(document_ as unknown as Anime25DPlayback) }
  // Opaque to the edges of what it is drawn on: an edge of nothing would hide how far out that goes.
  const solid = structuredClone(document_) as unknown as Anime25DPlayback
  const { atlas } = solid.layers.find(({ role }) => role === 'front-hair')!
  for (const layer of solid.layers) {
    if (/hair|^face$/.test(layer.role)) layer.atlas = { ...layer.atlas, x: atlas.x + atlas.w / 2, y: atlas.y + atlas.h / 4, w: 1 / 256, h: 1 / 256 }
  }
  // On a body so tall that it would lift the head by more than is taken about a picture, if it still did as it nods.
  solid.anchors.bodyPivot.y += solid.pixelCanvas.height
  const painter = await makeVnextHead(manifest, solid as unknown as Anime25DPlaybackDocument, picture).open(() => {})
  painter.resize(2)
  let [out, most, taken] = [0, 0, 0]
  for (let k = 0; k <= 12; k++) {
    // On its way, and not at rest: the hair swings, and what comes round in its own time is still coming.
    const [yaw, nod, roll] = [25 * Math.sin(k * 1.1), 11 * Math.sin(k * 0.8), 10 * Math.sin(k * 0.6)]
    painter.update({ yaw: yaw * DEG, nod: nod * DEG, roll: roll * DEG }, 0.1, { wind: 0.5 })
    painter.frame(painter.region())
    painter.pictures((_, canvas, within) => {
      const [left, top, right, bottom] = within!
      const { width, height } = canvas
      const gl = canvas.getContext('webgl2')!
      const pixels = new Uint8Array(width * height * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      for (let i = 0; i < width * height; i++) {
        const [x, y] = [i % width, height - 1 - Math.floor(i / width)]
        if (pixels[i * 4 + 3]! > 0 && !(x >= left && x < right && y >= top && y < bottom)) out++
      }
      most += width * height
      taken += (right - left) * (bottom - top)
    })
  }
  // Stored before it is drawn again, it is not taken to be where it was: drawn from that, all of it is there.
  const front = () => {
    let there = 0
    painter.frame(painter.region())
    painter.pictures((which, canvas) => {
      if (which !== 'front') return
      const gl = canvas.getContext('webgl2')!
      const pixels = new Uint8Array(canvas.width * canvas.height * 4)
      gl.bindFramebuffer(gl.FRAMEBUFFER, null)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      for (let i = 3; i < pixels.length; i += 4) there += Number(pixels[i]! > 0)
    })
    return there
  }
  const lean = (roll: number) => painter.update({ yaw: 0, nod: 0, roll: roll * DEG }, 0, { cut: true, face: { autoBlink: false, hairWind: false } })
  lean(-24)
  front()
  lean(24)
  const stored: unknown = painter.state()
  const right = front()
  lean(-24)
  front()
  if (!painter.restore(stored)) failures.push('a head stored as JSON is not drawn again')
  const again = front()
  if (Math.abs(again - right) > right / 1000) failures.push(`a head stored before it was drawn has ${again} pixels of ${right}`)
  painter.dispose()
  counts['of the pictures of a head, outside where they are told to be'] = out
  if (out > 0) failures.push(`a head's pictures have ${out} pixels outside where they are told to be`)
  if (taken >= most) failures.push('a head\'s pictures are told to be all over their canvas')
  return failures
}
