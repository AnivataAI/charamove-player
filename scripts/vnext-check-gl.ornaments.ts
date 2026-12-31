// Of scripts/vnext-check-gl.page.ts: what is modelled of the things worn on a head, on the figure's own and on a painted one.

import type { Anime25DPlayback, Anime25DPlaybackDocument } from '../src/package/types'
import type { VnextOrnament } from '../src/vnext/format'
import type { VnextHeadManifest, VnextHeadOrnament } from '../src/vnext/head'
import type { VnextFigure, VnextHand, VnextPosePatch, VnextView } from '../src/vnext/index'
import { layersBehind, makeVnextHead, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from '../src/vnext/head'
import { patchPose, standingPose, VnextPlayer } from '../src/vnext/index'
import { atlasBitmap } from '../src/vnext/load'

const [WIDTH, HEIGHT] = [420, 480]
/** The layer of an ear-ring, which the made-up head has none of. */
const EAR = 'ear-ring'
/** And its ear, and the lock beside it. */
const LOBE = 'ear'
const LOCK = 'lock'
/** And a strand within that. */
const STRAND = 'a strand'

/** Pixels that differ, those in `only` where it is given. */
function differing(a: Uint8Array, b: Uint8Array, by = 3): number {
  let count = 0
  for (let i = 0; i < a.length; i += 4) count += Number([0, 1, 2, 3].some(c => Math.abs(a[i + c]! - b[i + c]!) > by))
  return count
}

/** The mean column and row of the pixels that differ. */
function middleOf(a: Uint8Array, b: Uint8Array): [number, number] {
  let [x, y, count] = [0, 0, 0]
  for (let i = 0; i < a.length; i += 4) {
    if (![0, 1, 2].some(c => Math.abs(a[i + c]! - b[i + c]!) > 8)) continue
    x += i / 4 % WIDTH
    y += HEIGHT - Math.floor(i / 4 / WIDTH)
    count++
  }
  return [x / count, y / count]
}

/** `figure` with all that is worn on its head in one colour as clear as `alpha` says, without the parts named, and with hair over the right half of `halved`. */
async function worn(figure: VnextFigure, alpha: number, without: readonly string[] = [], halved: string | null = null): Promise<VnextFigure> {
  const { width, height } = figure.manifest.atlas
  const data = new Uint8ClampedArray(width * height * 4).fill(160)
  for (let i = 3; i < data.length; i += 4) data[i] = 255
  // Their pictures are in the drawing's upper corner, which nothing else shows.
  let u = 0
  const surfaces = figure.surfaces.filter(s => !without.includes(s.part.name)).map((surface) => {
    const { ornament } = surface.part
    if (!ornament) return surface
    const [x0, y0, x1, y1] = ornament.box
    const picture = { x: x0 - 20, y: y0 - 20, w: x1 - x0 + 40, h: y1 - y0 + 40, u, v: 0 }
    u += picture.w
    for (let y = 0; y < picture.h; y++) {
      for (let x = picture.u; x < u; x++) data.set([20, 230, 40, Math.round(255 * alpha)], (y * width + x) * 4)
    }
    if (surface.part.name !== halved) return { ...surface, part: { ...surface.part, picture } }
    const window = { ...picture, u }
    u += window.w
    for (let y = 0; y < window.h; y++) {
      for (let x = 0; x < window.w; x++) data.set([0, 0, 0, x < window.w / 2 ? 255 : 0], (y * width + window.u + x) * 4)
    }
    return { ...surface, part: { ...surface.part, picture, ornament: { ...ornament, window } } }
  })
  return { ...figure, atlas: await atlasBitmap(new ImageData(data, width, height)), blood: null, surfaces } as VnextFigure
}

/** `figure`, all worn on its head in one colour (`worn`), with a second picture of `name` in red right below its own, for a turned head. */
async function turnedAside(figure: VnextFigure, name: string): Promise<VnextFigure> {
  const { width, height } = figure.manifest.atlas
  const canvas = new OffscreenCanvas(width, height)
  const context = canvas.getContext('2d')!
  context.drawImage(figure.atlas, 0, 0)
  const surfaces = figure.surfaces.map((surface) => {
    if (surface.part.name !== name) return surface
    const { ornament, picture } = surface.part
    const { u, v, w, h } = picture!
    context.fillStyle = 'rgb(230 20 40)'
    context.fillRect(u, v + h, w, h)
    return { ...surface, part: { ...surface.part, picture: { ...picture!, h: 2 * h }, ornament: { ...ornament!, ownPicture: true, turned: h / ornament!.fine } } }
  })
  return { ...figure, atlas: await createImageBitmap(canvas), surfaces }
}

/** The made-up head with an ear-ring beside its face, to the picture's right; or with an ear there under the face as well, and a lock over all of it. */
function ringed(head: Anime25DPlaybackDocument, eared = false): Anime25DPlaybackDocument {
  const made = structuredClone(head)
  const { layers, anchors: { face } } = made as unknown as Anime25DPlayback
  const hair = layers.find(({ role }) => role === 'front-hair')!
  // Of one of its texels, all of it opaque.
  const beside = { ...hair, x: face.x1, y: face.y0, w: 120, h: 120, atlas: { ...hair.atlas, x: hair.atlas.x + hair.atlas.w / 2, y: hair.atlas.y + hair.atlas.h / 4, w: 1 / 256, h: 1 / 256 } }
  layers.push({ ...hair, name: EAR, role: 'earwear', x: face.x1 + 4, y: face.cy, w: 10, h: 50 })
  if (!eared) return made
  layers.push({ ...beside, name: LOCK }, { ...beside, name: STRAND, x: face.x1 + 25, w: 20 })
  layers.splice(layers.findIndex(({ role }) => role === 'face'), 0, { ...beside, name: LOBE, role: 'ears' })
  return made
}

export async function ornaments(figure: VnextFigure, hand: VnextHand, plainHead: Anime25DPlaybackDocument, picture: string, counts: Record<string, number>): Promise<string[]> {
  const [document_, eared] = [ringed(plainHead), ringed(plainHead, true)]
  const failures: string[] = []
  const tell = (what: string, count: number, right: boolean) => {
    counts[what] = Math.round(count)
    if (!right) failures.push(`${what}: ${count}`)
  }
  const NAMES = ['pin', 'drop', 'clasp']
  const [full, half, clear, none, noDrop] = await Promise.all([worn(figure, 1), worn(figure, 0.5), worn(figure, 0), worn(figure, 1, NAMES), worn(figure, 1, ['drop'])])
  const { drawing: { center: [middle, cy], distance, offsetX }, landmarks: { chin } } = figure.manifest
  const view: VnextView = { x: middle, y: chin * 0.6, scale: 2.4 }
  // However many heads it is given, a player draws them on the same few canvases.
  const { getContext } = HTMLCanvasElement.prototype
  const drawnOn = new Set<HTMLCanvasElement>()
  HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, ...args: unknown[]) {
    if (args[0] === 'webgl2') drawnOn.add(this)
    return (getContext as (...args: unknown[]) => unknown).apply(this, args)
  } as typeof getContext
  const canvas = document.createElement('canvas')
  const player = new VnextPlayer(canvas, full!, hand, { samples: 2 })
  const gl = canvas.getContext('webgl2')!
  player.setBreathing(false)
  player.resize(WIDTH, HEIGHT, 1)
  player.setView(view)
  const read = (): Uint8Array => {
    const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
    gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
    const error = gl.getError()
    if (error !== gl.NO_ERROR) failures.push(`ornaments: the context reports ${error}`)
    for (let i = 0; i < pixels.length; i += 4) {
      if (Math.max(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!) <= pixels[i + 3]! + 1) continue
      failures.push('ornaments: a pixel brighter than premultiplied colours can be')
      break
    }
    return pixels
  }
  /** As each figure is drawn in one pose, the head it is given on it; what was asked before is not drawn again. */
  const drawn = new Map<VnextFigure, Map<string, Uint8Array>>()
  const draw = async (of: VnextFigure, patch: VnextPosePatch, head: Partial<VnextHeadManifest> | null = null, scale = view.scale): Promise<Uint8Array> => {
    const known = drawn.get(of) ?? drawn.set(of, new Map()).get(of)!
    const asked = JSON.stringify([patch, head, scale])
    if (!known.has(asked)) known.set(asked, await drawAnew(of, patch, head, scale))
    return known.get(asked)!
  }
  const drawAnew = async (of: VnextFigure, patch: VnextPosePatch, head: Partial<VnextHeadManifest> | null = null, scale = view.scale): Promise<Uint8Array> => {
    player.replaceFigure(of)
    player.setView({ ...view, scale })
    if (head) await player.setHead(makeVnextHead({ ...manifest, ...head }, head.hidden ? eared : document_, picture))
    player.drawPose(patchPose(standingPose(), patch), 0, { cut: true, face: { autoBlink: false, hairWind: false } })
    return read()
  }

  // On the figure's own head.
  const [bare, stand] = [await draw(none!, {}), await draw(full!, {})]
  const all = differing(bare, stand)
  tell('ornaments on the figure’s own head', all, all > 1500)
  tell('clear ornaments', differing(bare, await draw(clear!, {})), differing(bare, await draw(clear!, {})) === 0)
  // Half clear they let half of what is behind them through, and the figure stays opaque there.
  const thin = await draw(half!, {})
  let [mixed, see] = [0, 0]
  for (let i = 0; i < bare.length; i += 4) {
    if (Math.abs(stand[i]! - bare[i]!) < 60) continue
    see++
    const share = (thin[i]! - bare[i]!) / (stand[i]! - bare[i]!)
    // What is behind it, its own far side too, shows through.
    mixed += Number(thin[i + 3] === 255 && share > 0.25 && share < 0.95)
  }
  tell('half clear ornaments, of their pixels', mixed, see > 800 && mixed > see * 0.85)
  // The clasp on the back of the head shows from behind alone.
  const noClasp = await worn(figure, 1, ['clasp'])
  tell('a clasp behind the head', differing(await draw(noClasp, {}), stand), differing(await draw(noClasp, {}), stand) === 0)

  // Swinging, and a stored frame of it.
  await drawAnew(full!, {})
  for (let k = 1; k <= 7; k++) player.drawPose(patchPose(standingPose(), { side: 8 * Math.sin(k), head: { yaw: 20 * Math.sin(k) } }), 1 / 24)
  const [swung, stored] = [read(), structuredClone(player.getPose()!)]
  for (let k = 1; k <= 5; k++) player.drawPose(patchPose(standingPose(), { side: -8 * Math.sin(k) }), 1 / 24)
  if (!player.renderPose(stored)) failures.push('a stored frame of ornaments is refused')
  tell('a stored frame of ornaments again', differing(swung, read(), 0), differing(swung, read(), 0) === 0)
  player.replaceFigure(noDrop!)
  if (player.renderPose(stored)) failures.push('a stored frame of a figure with another ornament is drawn')

  // On a painted head.
  const playback = document_ as unknown as { anchors: { face: { cx: number, cy: number, x0: number, x1: number, y1: number } }, layers: Parameters<typeof layersBehind>[0]['layers'] }
  const scale = figure.manifest.drawing.height / 1100
  const place = { scale, x: middle - offsetX - playback.anchors.face.cx * scale, y: chin - playback.anchors.face.y1 * scale }
  const manifest: VnextHeadManifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place, back: layersBehind(playback), hidden: [EAR] }
  const seatOf = ({ seat: { at: [x, y, z] } }: VnextOrnament): [number, number] => {
    const near = distance / (distance - z)
    return [((x - middle) * near + middle - offsetX - place.x) / scale, ((-y - cy) * near + cy - place.y) / scale]
  }
  const held = (name: string, layer: string, more: Partial<VnextHeadOrnament> = {}): VnextHeadOrnament => ({ key: name, layer, at: [seatOf(figure.surfaces.find(s => s.part.name === name)!.part.ornament!)], ...more })
  const [front, back] = ['front-hair', manifest.back[0]!]
  const before = { ornaments: [held('pin', front), held('drop', front)] }
  const [plain, shown] = [await draw(none!, {}, before), await draw(full!, {}, before)]
  const count = differing(plain, shown)
  tell('ornaments on a painted head', count, count > 1500)
  tell('ornaments it does not hold', differing(plain, await draw(full!, {}, {})), differing(plain, await draw(full!, {}, {})) === 0)
  const [a, b] = [middleOf(bare, stand), middleOf(plain, shown)]
  const off = Math.hypot(a[0] - b[0], a[1] - b[1])
  tell('how far they are from where the own head has them', off, off < 6)
  // They go with it, and stay before it.
  for (const [what, patch] of Object.entries({ 'to the left': { head: { yaw: -20 } }, 'to the right': { head: { yaw: 20 } }, 'and leaned': { side: 6, head: { yaw: 10, nod: 8, roll: 14 } } })) {
    const [without, turned] = [await draw(none!, patch, before), await draw(full!, patch, before)]
    const seen = differing(without, turned)
    const [x, y] = middleOf(without, turned)
    tell(`ornaments on a painted head turned ${what}`, seen, seen > count * 0.5 && Math.hypot(x - b[0], y - b[1]) > 4)
  }
  // One with a second picture below its own has that once the head is turned, to either side, and nothing of it before.
  const aside = await turnedAside(full!, 'pin')
  const red = async (yaw: number) => {
    const [as, to] = [await draw(full!, { head: { yaw } }, before), await draw(aside, { head: { yaw } }, before)]
    let [most, less, clear] = [0, 0, 0]
    for (let i = 0; i < to.length; i += 4) {
      most += Number(to[i]! - as[i]! > 120)
      less += Number(to[i]! - as[i]! > 30 && to[i]! - as[i]! <= 120)
      clear += Number(to[i + 3] !== as[i + 3])
    }
    return [most, less, clear, differing(as, to, 0)] as const
  }
  const [ahead, half_, right, left] = [await red(0), await red(5), await red(20), await red(-20)]
  tell('the picture of a turned head, straight on', ahead[3], ahead[3] === 0)
  tell('on its way there', half_[1], half_[1] > 200 && half_[0] === 0 && half_[2] === 0)
  tell('turned to the right', right[0], right[0] > 200 && right[2] === 0)
  tell('turned to the left', left[0], left[0] > 200 && left[2] === 0)
  // What hangs on an ear goes behind the face as that ear turns away, and only then.
  // One layer may show the rings of both ears: which ear it is, is told by the place.
  const { face } = playback.anchors
  for (const [ear, at, turned] of [['right', face.x1 + 9, 20], ['left', face.x0 - 9, -20]] as const) {
    const onEar = { ornaments: ['pin', 'drop'].map(name => held(name, EAR, { at: [[at, face.cy + 10]] })) }
    const seenAt = async (yaw: number) => differing(await draw(none!, { head: { yaw } }, onEar), await draw(full!, { head: { yaw } }, onEar))
    const [away, toward] = [await seenAt(turned), await seenAt(-turned)]
    tell(`ornaments on the ${ear} ear turned away, behind the face`, away, away < toward * 0.5)
    tell(`ornaments on the ${ear} ear turned to the viewer`, toward, toward > count * 0.5)
  }
  // Hair that is in no layer of its own leaves half of it to be seen, and goes with the head.
  // It lies well before the place it is held at, as what hangs on an ear does.
  const nearer = (of: VnextFigure): VnextFigure => ({ ...of, surfaces: of.surfaces.map(s => s.part.name === 'pin' ? { ...s, positions: s.positions.map((v, o) => o % 3 === 2 ? v + 25 : v) } : s) })
  const [alone, halved] = [nearer(await worn(figure, 1, ['drop', 'clasp'])), nearer(await worn(figure, 1, ['drop', 'clasp'], 'pin'))]
  for (const yaw of [-30, 0, 30]) {
    const [nothing, whole, half] = [await draw(none!, { head: { yaw } }, before), await draw(alone, { head: { yaw } }, before), await draw(halved, { head: { yaw } }, before)]
    const share = differing(nothing, half) / differing(nothing, whole)
    tell(`of an ornament half hidden in hair, turned ${yaw}°, in hundredths`, share * 100, share > 0.35 && share < 0.65 && middleOf(nothing, half)[0] < middleOf(nothing, whole)[0] - 5)
  }
  // Under the hair less of them shows, behind the figure none.
  const covered = (over: string[]) => ({ ornaments: [held('pin', 'face', { over }), held('drop', 'face', { over })] })
  const underHair = await draw(full!, {}, covered([front]))
  const uncovered = differing(plain, underHair)
  tell('ornaments under the hair', uncovered, uncovered < count * 0.8)
  // Of two each has its own hair over it.
  const apart = await draw(full!, {}, { ornaments: [held('pin', 'face', { over: [front] }), held('drop', 'face', { over: ['nose'] })] })
  const [drop, pin] = [differing(apart, underHair), differing(apart, shown)]
  tell('one of two ornaments no longer under the hair', drop, drop > 50)
  tell('the other still under it', pin, pin > 1000)
  // What goes on back along the head, as the arms of glasses do, goes behind the ear there, and before a lock if it is to.
  const DEEP = -160
  // The pin made a flat strip, which from the middle on lies a little further back than what counts as before the head.
  const armed = (back = -8): VnextFigure => ({ ...alone, surfaces: alone.surfaces.map((s) => {
    if (s.part.name !== 'pin') return s
    const { ornament } = s.part
    const { at } = ornament!.seat
    const positions = s.positions.map((v, o, all) => {
      const right = all[o - o % 3]! > at[0]
      return o % 3 === 1 ? v : at[o % 3]! + (o % 3 === 0 ? (right ? 130 : -20) : right ? back : 0)
    })
    return { ...s, positions, part: { ...s.part, ornament: { ...ornament!, seat: { ...ornament!.seat, out: [0, 0, 1] as [number, number, number] } } } }
  }) })
  const seatAt = seatOf(figure.surfaces.find(s => s.part.name === 'pin')!.part.ornament!)
  const arms = async (hidden: string[], yaw: number, more: Partial<VnextHeadOrnament>, back?: number) => {
    const on = { hidden: [EAR, STRAND, ...hidden], ornaments: [held('pin', front, { at: [seatAt, seatAt], ...more })] }
    return differing(await draw(none!, { head: { yaw } }, on, 1.2), await draw(armed(back), { head: { yaw } }, on, 1.2))
  }
  const by = ['eyewhite-L', 'eyewhite-R']
  const [arm, behindEar] = [await arms([LOBE, LOCK], 0, { by }), await arms([LOCK], 0, { by })]
  tell('an arm of glasses', arm, arm > 1000)
  tell('behind the ear', behindEar, behindEar > 100 && behindEar < arm * 0.7)
  tell('what is no arm, before the ear', await arms([LOCK], 0, {}), await arms([LOCK], 0, {}) > arm * 0.9)
  const under = { by, over: [LOCK] }
  for (const [what, yaw, before, seen] of [['under a lock', -25, [true, false], false], ['before it once turned', -25, [false, true], true], ['under it till then', 0, [false, true], false], ['and turned the other way', 25, [false, true], false]] as const) {
    const [open, shown] = [await arms([LOBE], yaw, { by }), await arms([LOBE], yaw, { ...under, arms: [...before] })]
    tell(`an arm of glasses ${what}`, shown, seen ? shown > open * 0.9 : shown < open * 0.7)
    // It goes on back into the head there, as arms do that have the hair's lock before them.
    if (!seen) continue
    const [into, cut] = [await arms([LOBE], yaw, { ...under, arms: [...before] }, DEEP), await arms([LOBE], yaw, { by }, DEEP)]
    tell('all of one that goes on back into the head', into, into > cut * 1.3)
  }
  // What goes all round the head has its far half behind that, on whichever side of it the head is turned to be seen.
  const ringOf = (goesRound: boolean, half: 'both' | 'near' | 'far', size = 1): VnextFigure => ({ ...alone, surfaces: alone.surfaces.map((s) => {
    if (s.part.name !== 'pin') return s
    const { ornament } = s.part
    const [wide, deep, y] = [(face.x1 - face.x0) * 0.55 * scale * size, (face.x1 - face.x0) * 0.45 * scale * size, ornament!.seat.at[1]]
    const [positions, drawn, triangles]: [number[], number[], number[]] = [[], [], []]
    for (let i = 0; i <= 72; i++) {
      const turn = 2 * Math.PI * i / 72
      for (const up of [6, -6]) positions.push(middle + wide * Math.sin(turn), y + up, deep * Math.cos(turn))
      drawn.push(...s.drawn.subarray(0, 3), ...s.drawn.subarray(0, 3))
      if (i > 0 && (half === 'both' || (half === 'near') === (i <= 18 || i > 54))) triangles.push(...[-2, -1, 0, 0, -1, 1].map(v => i * 2 + v))
    }
    const seat = { at: [middle, y, deep], out: [0, 0, 1], up: [0, 1, 0] } as VnextOrnament['seat']
    return { ...s, positions: Float32Array.from(positions), drawn: Float32Array.from(drawn), triangles: Uint16Array.from(triangles), part: { ...s.part, ornament: { ...ornament!, seat, goesRound } } }
  }) })
  /** The ring with a stone on it so far round from the middle of its front, a part of its own on the same key and in another colour; or that alone. */
  const stoned = (ring: VnextFigure, turn: number, bare = false): VnextFigure => {
    const band = ring.surfaces.find(s => s.part.name === 'pin')!
    const { goesRound: _, ...ornament } = band.part.ornament!
    const [wide, deep, y] = [(face.x1 - face.x0) * 0.55 * scale, ornament.seat.at[2], ornament.seat.at[1]]
    const z = (deep + 3) * Math.cos(turn)
    const positions = Float32Array.from([[-12, 14], [12, 14], [-12, -14], [12, -14]].flatMap(([a, b]) => [middle + wide * Math.sin(turn) + a!, y + b!, z]))
    // Below all the pictures the atlas is of one grey.
    const picture = { ...band.part.picture!, v: figure.manifest.atlas.height - band.part.picture!.h }
    const stone = { ...band, positions, drawn: band.drawn.slice(0, 12), triangles: Uint16Array.of(0, 2, 1, 1, 2, 3), part: { ...band.part, name: 'stone', picture, ornament } }
    return { ...ring, surfaces: [...ring.surfaces.map(s => s === band && bare ? { ...s, triangles: Uint16Array.from(s.triangles, () => 0) } : s), stone] }
  }
  const round = { hidden: [EAR], ornaments: [held('pin', front)] }
  const [ring, near, far, stiff] = [ringOf(true, 'both'), ringOf(true, 'near'), ringOf(true, 'far'), ringOf(false, 'far')]
  for (const [what, head] of Object.entries({ 'as it is': {}, 'nodded': { nod: 11 }, 'raised': { nod: -11 }, 'turned': { yaw: 11, nod: 8 } })) {
    const bald = await draw(none!, { head }, round)
    const seenOf = async (of: VnextFigure) => differing(bald, await draw(of, { head }, round))
    const [whole, before, behind, over] = [await seenOf(ring), await seenOf(near), await seenOf(far), await seenOf(stiff)]
    tell(`what goes round the head, ${what}`, before, before > 800 && whole >= before)
    tell(`its far half, ${what}`, behind, behind < before * 0.1)
    if (what === 'nodded') tell('a far half that is not told to go round', over, over > 100 && behind < over * 0.3)
    // What is on it goes with it: a stone before the band, or behind the head with that.
    const alone = await seenOf(stoned(ringOf(true, 'both'), 0, true))
    const stone = differing(await draw(ring, { head }, round), await draw(stoned(ringOf(true, 'both'), 0), { head }, round))
    tell(`a stone on it, ${what}`, stone, stone > 1000 && stone > alone * 0.9)
    let [hidden, seen] = [0, 0]
    for (const turn of [1.9, 2.1, 2.3, -1.9, -2.1, -2.3]) {
      hidden += await seenOf(stoned(ringOf(true, 'both'), turn, true))
      seen += await seenOf(stoned(ringOf(false, 'both'), turn, true))
    }
    tell(`stones behind the head on it, ${what}`, hidden, hidden < 100)
    if (what === 'nodded') tell('stones on one that is not told to go round', seen, seen > 100 && hidden < seen * 0.3)
  }
  // What hangs from it is not cut in two where the head leans and that does not: all of it is before the head, or behind that.
  const dropped = await worn(figure, 1, ['clasp'])
  const hung = (turn: number): VnextFigure => ({ ...dropped, surfaces: dropped.surfaces.map((s) => {
    const { ornament } = s.part
    if (!ornament) return s
    const band = ring.surfaces.find(each => each.part.name === 'pin')!
    if (s.part.name === 'pin') return { ...band, triangles: Uint16Array.from(band.triangles, () => 0) }
    const { seat } = band.part.ornament!
    const { swing } = ornament
    const [x, y, z] = swing!.joints[0]!
    const by = [middle + (face.x1 - face.x0) * 0.55 * scale * Math.sin(turn) - x, seat.at[1] - y, seat.at[2] * Math.cos(turn) - z]
    const joints = swing!.joints.map(joint => joint.map((v, i) => v + by[i]!) as [number, number, number])
    return { ...s, positions: s.positions.map((v, o) => v + by[o % 3]!), part: { ...s.part, ornament: { ...ornament, seat, swing: { ...swing!, joints, solids: [] } } } }
  }) })
  const both = { hidden: [EAR], ornaments: [held('pin', front), held('drop', front)] }
  // From further off: at the side of the head it would hang half out of the picture.
  const hangs = async (turn: number, nod: number) => differing(await draw(none!, { head: { nod } }, both, 1.4), await draw(hung(turn), { head: { nod } }, both, 1.4))
  const upright = await hangs(0.3, 0)
  for (const [what, nod] of [['as it is', 0], ['raised', -11], ['nodded', 11]] as const) {
    const [beside, past] = [await hangs(1.4, nod), await hangs(2.3, nod)]
    tell(`what hangs from its side, ${what}`, beside, beside > upright * 0.7)
    tell(`what hangs from it behind the head, ${what}`, past, past < upright * 0.1)
  }
  // One so wide that it stands off the head is seen beside that all the way round.
  const loose = differing(await draw(none!, { head: { nod: 11 } }, round), await draw(ringOf(true, 'far', 3), { head: { nod: 11 } }, round))
  tell('the far half of one that stands off the head', loose, loose > 100)
  // Its front comes before the lock without a turn, and what is behind that stays under it: one that slopes back in steps.
  const COLUMNS = 30
  const strip = (armFronts?: [number, number], deep = 0, across = false): VnextFigure => ({ ...alone, surfaces: alone.surfaces.map((s) => {
    if (s.part.name !== 'pin') return s
    const { ornament } = s.part
    const [x, y, z] = ornament!.seat.at
    // Across the face, to the left and lower, and well before that.
    const at: [number, number, number] = across ? [x, y - 70, z + 90] : [x, y, z]
    const to = across ? -1 : 1
    const [positions, drawn, triangles]: [number[], number[], number[]] = [[], [], []]
    for (let i = 0; i <= COLUMNS; i++) {
      for (const up of [20, -20]) positions.push(at[0] + to * (i * 150 / COLUMNS - 20), at[1] + up, at[2] - (i * 150 / COLUMNS > 20 ? 8 + i + deep : 0))
      drawn.push(...s.drawn.subarray(0, 3), ...s.drawn.subarray(0, 3))
      if (i > 0) triangles.push(...(across ? [-1, -2, 0, -1, 0, 1] : [-2, -1, 0, 0, -1, 1]).map(v => i * 2 + v))
    }
    const its = { ...ornament!, seat: { ...ornament!.seat, at, out: [0, 0, 1] as [number, number, number] }, ...(armFronts && { armFronts }) }
    return { ...s, positions: Float32Array.from(positions), drawn: Float32Array.from(drawn), triangles: Uint16Array.from(triangles), part: { ...s.part, ornament: its } }
  }) })
  const stripes = async (yaw: number, more: Partial<VnextHeadOrnament>, armFronts?: [number, number], deep?: number, hidden = [STRAND], across?: boolean) => {
    const on = { hidden: [EAR, LOBE, ...hidden], ornaments: [held('pin', front, { at: [seatAt, seatAt], ...more })] }
    return [await draw(none!, { head: { yaw } }, on, 1.2), await draw(strip(armFronts, deep, across), { head: { yaw } }, on, 1.2)] as const
  }
  const striped = async (...told: Parameters<typeof stripes>) => differing(...await stripes(...told))
  const [open, hid] = [await striped(0, { by }), await striped(0, under)]
  const [noFront, halfFront, allFront, otherFront] = [await striped(0, under, [0, 0]), await striped(0, under, [0, 0.5]), await striped(0, under, [0, 1]), await striped(0, under, [1, 0])]
  tell('an arm of glasses open to be seen, to go by', open, open > hid * 1.5)
  tell('with none of it to come before the lock', noFront, noFront === hid)
  tell('with its front half before the lock', halfFront, halfFront > hid + (open - hid) * 0.2 && halfFront < hid + (open - hid) * 0.8)
  tell('with all of it before the lock', allFront, allFront > open * 0.9)
  tell('with the other arm’s front before it', otherFront, otherFront === hid)
  // Where it goes into the head it is brought before it, but for its hinge alone on the side turned away; and the two stretches leave nothing out between them.
  for (const [what, yaw] of [['on the side turned to the viewer', -25], ['on the side turned away', 25]] as const) {
    const [into, brought] = [await striped(yaw, { by }, undefined, -DEEP), await striped(yaw, { by }, [0, 1], -DEEP)]
    tell(`the front of an arm that goes into the head, ${what}`, brought - into, yaw < 0 ? brought > into * 1.3 : brought - into < 1200)
  }
  const [whole, joined] = [await striped(-10, { by }, [0, 0]), await striped(-10, { by }, [0, 0.5])]
  tell('an arm drawn in two stretches, against one drawn whole', joined - whole, joined === whole)
  // Under a strand alone it goes in under that at one side and comes out at the other, over the lock as well.
  const columns = ([without, shown]: readonly [Uint8Array, Uint8Array]) => {
    const seen = new Set<number>()
    for (let i = 0; i < shown.length; i += 4) {
      if ([0, 1, 2].some(c => Math.abs(shown[i + c]! - without[i + c]!) > 8)) seen.add(i / 4 % WIDTH)
    }
    const [first, last] = [Math.min(...seen), Math.max(...seen)]
    return [last - first + 1, last - first + 1 - seen.size] as const
  }
  // Straight on no more of it is out than its front, and from there on it comes out little by little as the head turns to show it.
  const told = { by, over: [LOCK], armsUnder: [null, []] as [null, string[]] }
  for (const front of [undefined, [0, 0.3]] as const) {
    const its = front && [...front] as [number, number]
    const [asDrawn, straight, away] = [await striped(0, { by, over: [LOCK] }, its), await striped(0, told, its), [await striped(20, { by, over: [LOCK] }, its), await striped(20, told, its)] as const]
    const name = `an arm told what it goes under, its front ${front?.[1] ?? 0}`
    tell(`${name}, straight on`, straight, straight === asDrawn)
    tell(`${name}, turned away`, away[1], away[1] === away[0])
    const barely = await striped(-0.1, told, its)
    tell(`${name}, hardly turned to, against straight on`, barely - straight, Math.abs(barely - straight) < 60)
    const turned = [straight]
    for (let yaw = -1; yaw >= -11; yaw--) turned.push(await striped(yaw, told, its))
    const most = turned.at(-1)!
    const steps = turned.slice(1).map((v, i) => v - turned[i]!)
    tell(`${name}, turned to, all of it out`, most, most > straight * 1.3 && most === await striped(-11, told, [0, 1]))
    tell(`${name}, most more of it at a degree`, Math.max(...steps), Math.max(...steps) < (most - straight) * 0.3 && Math.min(...steps) > (straight - most) * 0.05)
  }
  // Its hinge is as near as without being told, and lies over the same of what is beside it.
  const hinged = [undefined, null].map(under => ({ hidden: [EAR, LOBE, STRAND], ornaments: [held('pin', front, { at: [seatAt, seatAt], by, over: [LOCK], ...(under === null && { armsUnder: [null, []] as [null, string[]] }) })] }))
  const hinges: number[] = []
  for (const yaw of [0, 20]) hinges.push(differing(await draw(strip([0, 0.3], 40), { head: { yaw } }, hinged[0]!, 1.2), await draw(strip([0, 0.3], 40), { head: { yaw } }, hinged[1]!, 1.2)))
  tell('an arm told what it goes under against one that is not, straight on and turned away', hinges[0]! + hinges[1]!, hinges[0]! + hinges[1]! === 0)
  // The end of an arm painted on the ear goes as the head turns to show the arm, and is there again when it is back.
  const sheet = await createImageBitmap(await (await fetch(picture)).blob())
  const [w, h] = [Math.round(sheet.width / 256), Math.round(sheet.height / 256)]
  const blue = btoa(String.fromCharCode(...Array.from({ length: w * h }, () => [0, 0, 255, 255]).flat()))
  const tipped = (tips: boolean, side = 1, armsUnder: [string[] | null, string[] | null] = [[], []]) => ({ hidden: [EAR, LOCK, STRAND], ornaments: [held('pin', front, { at: [seatAt, seatAt], by, armsUnder, ...(tips && { armTips: [0, 1].map(i => i === side ? [{ layer: LOBE, u: 0, v: 0, w, h, rgba: blue }] : null) as VnextHeadOrnament['armTips'] }) })] })
  const tips = async (yaw: number, side?: number) => differing(await draw(none!, { head: { yaw } }, tipped(false), 1.2), await draw(none!, { head: { yaw } }, tipped(true, side), 1.2))
  tell('the end of an arm on an ear, straight on', await tips(0), await tips(0) === 0)
  tell('turned away', await tips(20), await tips(20) === 0)
  tell('turned to', await tips(-20), await tips(-20) > 500)
  tell('that of the other arm, turned to that', await tips(20, 0), await tips(20, 0) > 500 && await tips(-20, 0) === 0)
  const stays = differing(await draw(none!, { head: { yaw: -20 } }, tipped(false, 1, [null, null]), 1.2), await draw(none!, { head: { yaw: -20 } }, tipped(true, 1, [null, null]), 1.2))
  tell('that of an arm that never comes out', stays, stays === 0)
  const turnedTo = await draw(none!, { head: { yaw: -20 } }, tipped(true), 1.2)
  await drawAnew(none!, {}, tipped(true), 1.2)
  const pose = (yaw: number, cut = false) => player.drawPose(patchPose(standingPose(), { head: { yaw } }), 1 / 24, { cut, face: { autoBlink: false, hairWind: false } })
  pose(-20, true)
  const there = read()
  const storedTo = structuredClone(player.getPose()!)
  tell('the end of an arm, the head turned on the way', differing(there, turnedTo), differing(there, turnedTo) === 0)
  pose(0, true)
  const back_ = differing(read(), await draw(none!, {}, tipped(false), 1.2))
  tell('and back again', back_, back_ === 0)
  await drawAnew(none!, {}, tipped(true), 1.2)
  if (!player.renderPose(storedTo)) failures.push('a stored frame of a head without the end of an arm is refused')
  const storedAgain = differing(read(), there)
  tell('and in a stored frame', storedAgain, storedAgain === 0)
  for (const yaw of [-11, -20]) {
    const passing = (over: string[], armsUnder: [null, string[]], hidden: string[]) => stripes(yaw, { by, over, armsUnder }, undefined, undefined, hidden)
    const [free, passed, overLock] = [columns(await passing([STRAND], [null, []], [LOCK])), columns(await passing([STRAND], [null, [STRAND]], [LOCK])), columns(await passing([LOCK, STRAND], [null, [STRAND]], []))]
    tell(`an arm of glasses over all of the hair, turned ${yaw}°, across`, free[0], free[0] > 40 && free[1] === 0)
    tell(`of one that goes under a strand, turned ${yaw}°, hidden across`, passed[1], passed[0] === free[0] && passed[1] > 5 && passed[1] < free[0] / 2)
    tell(`and over a lock at the same time, turned ${yaw}°`, overLock[1], overLock[0] === passed[0] && overLock[1] === passed[1])
  }
  // One that lies across the face, well before it, goes but for its hinge on the side turned away, though a head without keys for its turn turns but a little.
  const [nearSide, farSide] = [differing(...await stripes(25, { by }, undefined, 0, undefined, true), 48), differing(...await stripes(-25, { by }, undefined, 0, undefined, true), 48)]
  tell('an arm of glasses across the face, on the side turned to the viewer', nearSide, nearSide > 3000)
  tell('and on the side turned away', farSide, farSide < nearSide * 0.6)
  const onBack = { ornaments: [held('clasp', back, { behind: true })] }
  tell('a clasp on the hair behind', differing(await draw(none!, {}, onBack), await draw(full!, {}, onBack)), differing(await draw(none!, {}, onBack), await draw(full!, {}, onBack)) < 20)
  // One wide enough shows on both sides of the head, and nowhere before it.
  const wide = (of: VnextFigure): VnextFigure => ({ ...of, surfaces: of.surfaces.map(s => s.part.name === 'clasp' ? { ...s, positions: s.positions.map((v, o) => o % 3 === 0 ? middle + (v - middle) * 11 : v) } : s) })
  const [without, beside] = [await draw(none!, {}, onBack, 1), await draw(wide(await worn(figure, 1, ['pin', 'drop'])), {}, onBack, 1)]
  const sides = [0, 0, 0]
  for (let i = 0; i < beside.length; i += 4) {
    if (Math.abs(beside[i + 1]! - without[i + 1]!) > 8) sides[Math.floor(i / 4 % WIDTH / WIDTH * 3)]!++
  }
  tell('a wide clasp on the hair behind, to the left', sides[0]!, sides[0]! > 100)
  tell('a wide clasp on the hair behind, before the head', sides[1]!, sides[1]! < 20)
  tell('a wide clasp on the hair behind, to the right', sides[2]!, sides[2]! > 100)

  // A stored frame has them where the head had them.
  await drawAnew(full!, {}, before)
  for (let k = 1; k <= 7; k++) player.drawPose(patchPose(standingPose(), { side: 8 * Math.sin(k), head: { yaw: 20 * Math.sin(k), roll: 10 * Math.cos(k) } }), 1 / 24, { face: { autoBlink: false, hairWind: false } })
  const [last, frame] = [read(), structuredClone(player.getPose()!)]
  for (let k = 1; k <= 5; k++) player.drawPose(patchPose(standingPose(), { head: { yaw: -20 * Math.sin(k) } }), 1 / 24)
  if (!player.renderPose(frame)) failures.push('a stored frame of ornaments on a painted head is refused')
  const again = read()
  tell('a stored frame of them again', differing(last, again, 0), differing(last, again, 0) === 0)

  player.dispose()
  gl.getExtension('WEBGL_lose_context')?.loseContext()
  HTMLCanvasElement.prototype.getContext = getContext
  tell('contexts of a player and all its heads', drawnOn.size, drawnOn.size <= 3)
  return failures
}
