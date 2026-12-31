// The page's side of scripts/vnext-check-gl.ts, bundled into the page as `VnextGl`: draws the made-up figure of
// src/vnext/figure.test-support.ts with a vNext player on a real WebGL2, and tells how its frames differ.

import type { Anime25DPlaybackDocument } from '../src/package/types'
import type { HeadPainter } from '../src/vnext/face'
import type { VnextPart } from '../src/vnext/format'
import type { VnextFigure, VnextHand, VnextPosePatch, VnextView } from '../src/vnext/index'
import type { VnextSurface } from '../src/vnext/load'
import { ADORNED, BROAD, madeFigure, madeHand, madePicture, SKIRTED, SLEEVED, SLIGHT, TROUSERED } from '../src/vnext/figure.test-support'
import { layersBehind, makeVnextHead, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from '../src/vnext/head'
import { patchPose, standingPose, VNEXT_HAND_SHAPES, VnextPlayer } from '../src/vnext/index'
import { atlasBitmap, bloodBitmap, readHandMesh, readSurfaces } from '../src/vnext/load'
import { FigureMotion } from '../src/vnext/motion'
import { VnextRenderer } from '../src/vnext/renderer'
import { onFace, whereTold } from './vnext-check-gl.onface'
import { ornaments } from './vnext-check-gl.ornaments'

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
    // With the context goes all that was made in it.
    gl.canvas.addEventListener('webglcontextlost', () => live.clear())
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
function wrongTurns(canvas: HTMLCanvasElement, slight: VnextFigure, broad: VnextFigure, hand: VnextHand): string[] {
  const failures: string[] = []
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

const HAND_UP = { elbow: [0.55, 0.75, -0.35] as [number, number, number], forearm: [28, 0, -3] as [number, number, number], twist: 0, fingers: VNEXT_HAND_SHAPES.open.map(f => [...f]) }

/** What the trunk carries, carried by the card as the player has it, looks as it does carried by the processor. */
function cardAgrees(straight: VnextFigure, hand: VnextHand, counts: Record<string, number>, contexts: readonly [WebGL2RenderingContext, WebGL2RenderingContext]): string[] {
  const failures: string[] = []
  const poses: Record<string, VnextPosePatch> = {
    'standing': {},
    'breathing in': { breath: 1 },
    'turned': { yaw: 24, breath: 0.4 },
    'leaning': { yaw: -14, side: 9, forward: 10, breath: 0.7 },
    'leaning back': { yaw: 10, side: -9, forward: -9 },
  }
  const low: Record<string, VnextPosePatch> = {
    'all turned': { turn: 35, yaw: -8 },
    'on one leg': { turn: -15, hip: { x: 40, y: -20, roll: 6 }, rightFoot: { y: 200, z: 150 } },
    'squatting': { hip: { y: -160, z: -30, tilt: 12, yaw: 15 }, breath: 0.5 },
  }
  const named = [straight.manifest.drawing.height, ...straight.manifest.legs ? [straight.manifest.legs.trousers ? 'in trousers' : 'in a skirt'] : []].join(' ')
  // Its clothes hang straight down: they are made to billow, so that their normals point up and down too.
  const figure = {
    ...straight,
    surfaces: straight.surfaces.map(surface => surface.part.role !== 'trunk'
      ? surface
      : { ...surface, positions: surface.positions.map((v, o, all) => o % 3 === 2 ? v * (1 + 0.4 * Math.sin(all[o - 1]! / 60)) : v) }),
  }
  const { center: [x] } = figure.manifest.drawing
  const { height } = figure.manifest.legs ?? figure.manifest.drawing
  const [card, processor] = contexts.map((gl, i) => {
    const motion = new FigureMotion(figure.manifest, figure.surfaces, hand, i === 0)
    const renderer = new VnextRenderer(gl, figure, hand, motion)
    return {
      letGo: () => renderer.dispose(),
      draw: (pose: VnextPosePatch) => {
        motion.update(patchPose(standingPose(), pose), 0)
        renderer.draw(motion, { x, y: height / 2, scale: HEIGHT / height }, 0, 2)
        const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
        gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
        return pixels
      },
    }
  }) as [Side, Side]
  const drawn = Object.entries({ ...poses, ...figure.manifest.legs && low }).map(([name, pose]) => ({ name, on: card.draw(pose), off: processor.draw(pose) }))
  for (const { name, on, off } of drawn) {
    const apart = differing(on, off, 2)
    counts[`${named}: ${name}, card and processor apart`] = apart
    if (apart > 10) failures.push(`${name}: what the card carries is off the processor's in ${apart} pixels`)
    // Or both stand still.
    if (name !== 'standing' && differing(on, drawn[0]!.on, 8) < 500) failures.push(`${name}: the card does not carry the figure`)
  }
  for (const { letGo } of [card, processor]) letGo()
  return failures
}
interface Side { letGo: () => void, draw: (pose: VnextPosePatch) => Uint8Array }

/** How many pixels have a channel further apart than `by`. */
function differing(a: Uint8Array, b: Uint8Array, by: number): number {
  let count = 0
  for (let i = 0; i < a.length; i += 4) {
    if ([0, 1, 2, 3].some(c => Math.abs(a[i + c]! - b[i + c]!) > by)) count++
  }
  return count
}

/** A painted head on one figure and then another: put on, moved, stored, covered, drawn again after each context was lost, and taken off. */
async function paintedHead(figures: VnextFigure[], hand: VnextHand, document_: Anime25DPlaybackDocument, atlas: string, counts: Record<string, number>): Promise<string[]> {
  const failures: string[] = []
  const players = new Set<unknown>()
  const workers = new Set<Worker>()
  const { Worker } = globalThis
  globalThis.Worker = class extends Worker {
    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options)
      workers.add(this)
    }

    override terminate(): void {
      workers.delete(this)
      super.terminate()
    }
  }
  const contexts: { gl: WebGL2RenderingContext, canvas: HTMLCanvasElement, left: () => string[] }[] = []
  // The head makes its canvas for itself.
  const make = document.createElement.bind(document)
  document.createElement = ((name: string) => {
    const made = make(name)
    if (made instanceof HTMLCanvasElement) {
      const get = made.getContext.bind(made) as (...args: unknown[]) => unknown
      made.getContext = ((...args: unknown[]) => {
        const gl = get(...args)
        if (gl instanceof WebGL2RenderingContext && !contexts.some(c => c.gl === gl)) contexts.push({ gl, canvas: made, left: counting(gl) })
        return gl
      }) as typeof made.getContext
    }
    return made
  }) as typeof document.createElement
  // Its hair hangs in locks that swing.
  document_ = structuredClone(document_)
  for (const layer of (document_ as unknown as { layers: { role: string, phys: string | null, x: number, y: number, w: number, h: number, strands: object[] }[] }).layers) {
    if (!layer.role.endsWith('-hair')) continue
    layer.phys = 'hair'
    layer.strands = [0.15, 0.4, 0.65, 0.9].map(at => ({ x: layer.x + layer.w * at, rootY: layer.y + layer.h * 0.15, tipY: layer.y + layer.h * 0.95 }))
  }
  try {
    for (const [i, figure] of figures.entries()) {
      const { height, offsetX, center: [middle] } = figure.manifest.drawing
      const { chin } = figure.manifest.landmarks
      const playback = document_ as unknown as { anchors: { face: { cx: number, y1: number } }, layers: Parameters<typeof layersBehind>[0]['layers'] }
      const { cx, y1 } = playback.anchors.face
      const scale = height / 1100
      const place = { scale, x: middle - offsetX - cx * scale, y: chin - y1 * scale }
      const head = makeVnextHead({ format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: 'atlas.png', place, back: layersBehind(playback) }, document_, atlas)
      const canvas = document.createElement('canvas')
      const player = new VnextPlayer(canvas, figure, hand)
      const own = contexts.at(-1)!
      players.add(own.gl)
      player.setBreathing(false)
      player.resize(WIDTH, HEIGHT, 1)
      const read = (name: string): Uint8Array => {
        const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
        own.gl.readPixels(0, 0, WIDTH, HEIGHT, own.gl.RGBA, own.gl.UNSIGNED_BYTE, pixels)
        for (const { gl } of contexts) {
          const error = gl.isContextLost() ? 0 : gl.getError()
          if (error !== 0) failures.push(`${name}: a context reports ${error}`)
        }
        let over = 0
        for (let k = 0; k < pixels.length; k += 4) over += Number(Math.max(pixels[k]!, pixels[k + 1]!, pixels[k + 2]!) > pixels[k + 3]! + 1)
        if (over > 0) failures.push(`${name}: ${over} pixels brighter than premultiplied colours can be`)
        return pixels
      }
      const draw = (name: string, patch: VnextPosePatch, face: object = {}): Uint8Array => {
        player.drawPose(patchPose(standingPose(), patch), 1 / 24, { cut: true, face: { autoBlink: false, hairWind: false, ...face } })
        return read(name)
      }
      const differ = (what: string, a: Uint8Array, b: Uint8Array, least: number, most: number) => {
        let count = 0
        for (let k = 0; k < a.length; k += 4) count += Number([0, 1, 2, 3].some(c => Math.abs(a[k + c]! - b[k + c]!) > 2))
        const name = `figure ${i + 1}: ${what}`
        counts[name] = count
        if (count < least || count > most) failures.push(`${name}: ${count} pixels changed`)
      }
      const bare = draw('bare', {})
      const before = own.left().join()
      await player.setHead(head)
      const painted = contexts.at(-1)!
      const { painter } = (player as unknown as { head: { painter: HeadPainter } }).head
      const stand = draw('a painted head', {})
      differ('a painted head put on', bare, stand, 3000, Infinity)
      differ('its lids shut', stand, draw('lids', {}, { lidL: 0, lidR: 0 }), 60, 3000)
      differ('its mouth open', stand, draw('mouth', {}, { jaw: 1 }), 15, 1500)
      const turned = draw('turned', { yaw: 12, side: 6, forward: 8, head: { yaw: 8 } }, { jaw: 0.5 })
      const stored = structuredClone(player.getPose()!)
      differ('it turned', stand, turned, 3000, Infinity)
      // Past what it has been drawn for the head goes no further up, and the neck stays with it.
      const raised = draw('raised', { head: { nod: -26 } })
      differ('it raised', stand, raised, 3000, Infinity)
      differ('raised no further', raised, draw('raised more', { head: { nod: -30 } }), 0, 0)
      const covered = { ...HAND_UP, elbow: [0.9, -0.5, -0.3] as [number, number, number], forearm: [20, 0, -75] as [number, number, number] }
      const reached = draw('a hand before it', { left: covered })
      // As a file would keep it.
      if (!player.renderPose(JSON.parse(JSON.stringify(stored), (_key, value: unknown) => value))) failures.push('a stored frame of a painted head is refused')
      differ('a stored frame of it again', turned, read('stored'), 0, 0)
      const { pose, ...rest } = stored.head as { pose: string }
      const another = JSON.stringify({ ...JSON.parse(pose) as object, figure: 'another' })
      if (player.renderPose({ ...stored, head: { ...rest, pose: another } })) failures.push('a stored frame of another head is drawn')
      differ('after a frame that was refused', turned, read('refused'), 0, 0)

      // A cut lets everything come to rest: the frame is the same whatever was before it.
      for (let k = 1; k <= 8; k++) player.drawPose(patchPose(standingPose(), { yaw: 12 * Math.sin(k), head: { yaw: 20 * Math.sin(k), roll: 12 * Math.cos(k) } }), 1 / 24, { face: { jaw: 1 } })
      differ('swinging', stand, read('swinging'), 500, Infinity)
      differ('a cut after that', stand, draw('cut', {}), 0, 0)
      // The breeze and a blink begin after it.
      player.setFace({ autoBlink: true, hairWind: true })
      for (let k = 0; k < 6; k++) {
        player.drawPose(standingPose(), 2.3, { cut: true })
        differ(`and with a breeze, ${k + 1}`, stand, read('cut in a breeze'), 0, 0)
        player.drawPose(standingPose(), 0.2)
      }
      player.setFace({ autoBlink: false, hairWind: false }, { immediate: true })
      // The pose's wind blows its hair as well as what hangs on the figure, which goes the same way each time.
      const windy = (name: string, face: object = {}, wind = 1): Uint8Array => {
        for (let k = 0; k < 16; k++) player.drawPose({ ...standingPose(), wind }, 1 / 24, { cut: k === 0, face: { autoBlink: false, hairWind: false, ...face } })
        return read(name)
      }
      const blown = windy('in the wind')
      differ('its hair in the wind', windy('stiff in the wind', { physics: false }), blown, 100, 4000)
      differ('the same wind after a cut', blown, windy('in the wind again'), 0, 0)
      // How far to the right the wind takes the hair, as the picture's outline shows it; the body's loose ends cancel.
      const blownTo = (wind: number): number => {
        const [still, moved] = [windy('stiff', { physics: false }, wind), windy('blown', {}, wind)]
        let sum = 0
        for (let k = 0; k < still.length; k += 4) sum += (moved[k + 3]! - still[k + 3]!) / 255 * (k / 4 % WIDTH - WIDTH / 2)
        return Math.round(sum)
      }
      const [right, left, most, more] = [blownTo(1), blownTo(-1), blownTo(1.2), blownTo(3)]
      if (!(right > 100 && left < -100)) failures.push(`figure ${i + 1}: a wind to the right takes the hair by ${right}, one to the left by ${left}`)
      if (!(most > right && more === most)) failures.push(`figure ${i + 1}: a wind of 1 takes the hair by ${right}, of 1.2 by ${most}, of 3 by ${more}`)
      player.drawPose(standingPose(), 0, { cut: true })
      player.setFace({ lidL: 0, lidR: 0 }, { immediate: true })
      player.drawPose(standingPose(), 1 / 240)
      const atOnce = read('lids at once')
      differ('its lids shut at once', atOnce, draw('shut', {}, { lidL: 0, lidR: 0 }), 0, 20)
      player.setFace({ lidL: 1, lidR: 1 }, { immediate: true })

      for (const [what, lost] of [['the player’s', own], ['the head’s', painted], ['the head’s, standing still,', painted]] as const) {
        const still = what.includes('still')
        const seen = still ? draw('before', { yaw: 12, head: { yaw: 8 } }, { jaw: 0.5, lidL: 0.4 }) : stand
        const lose = lost.gl.getExtension('WEBGL_lose_context')
        if (!lose) continue
        const event = (name: string) => new Promise(resolve => lost.canvas.addEventListener(name, resolve, { once: true }))
        const gone = event('webglcontextlost')
        lose.loseContext()
        await gone
        if (!still) player.drawPose(standingPose(), 1 / 24)
        // Without its painted head the figure has its own.
        if (lost === painted && !still) {
          differ('the head’s context lost', bare, read('lost'), 0, 0)
          if (!player.renderPose(stored)) failures.push(`figure ${i + 1}: a stored frame is refused while the head’s context is lost`)
          player.drawPose(standingPose(), 1 / 24)
        }
        const back = event('webglcontextrestored')
        setTimeout(() => lose.restoreContext(), 0)
        await back
        // The head reads its atlas once more.
        for (let tries = 0; tries < 100 && !painter.ready(); tries++) await new Promise(resolve => setTimeout(resolve, 100))
        differ(`after ${what} context came back`, seen, still ? read('back') : draw('restored', {}), 0, 0)
      }

      await player.setHead(null)
      const remains = painted.left()
      if (remains.length > 0) failures.push(`a head taken off leaves ${remains.join(', ')} on its canvas`)
      differ('the head taken off', bare, draw('taken off', {}), 0, 0)
      const uncovered = draw('the hand without it', { left: covered })
      // The hand itself is the same with the head behind it.
      let hidden = 0
      let whole = 0
      const none = draw('no hand', {})
      for (let k = 0; k < bare.length; k += 4) {
        if ([0, 1, 2].every(c => Math.abs(uncovered[k + c]! - none[k + c]!) <= 40)) continue
        whole++
        hidden += Number([0, 1, 2].some(c => Math.abs(uncovered[k + c]! - reached[k + c]!) > 40))
      }
      counts[`figure ${i + 1}: of a raised arm, before a head`] = whole
      if (whole < 500 || hidden > whole * 0.12) failures.push(`figure ${i + 1}: ${hidden} of a raised arm's ${whole} pixels are behind the head`)
      if (own.left().join() !== before) failures.push(`a head taken off leaves ${own.left().join(', ')}, not ${before}`)

      // On a canvas that another head was drawn on it is what it was on a new one.
      const canvasesMade = contexts.length
      await player.setHead(head)
      if (contexts.length !== canvasesMade) failures.push('a head put on again is given a new canvas')
      differ('a head on a canvas used before', stand, draw('again', {}), 0, 0)

      // Asked for twice at once, and let go of before it is there.
      await Promise.all([player.setHead(head), player.setHead(head)])
      const late = player.setHead(head)
      player.dispose()
      await late
      if (own.left().length > 0) failures.push(`a player with a head let go leaves ${own.left().join(', ')}`)
      if (workers.size > 0) failures.push(`${workers.size} workers of heads let go still run`)
      const live = contexts.filter(({ gl }) => !players.has(gl) && !gl.isContextLost()).length
      if (live > 0) failures.push(`${live} contexts of heads let go are not given back`)
      own.gl.getExtension('WEBGL_lose_context')?.loseContext()
    }
  }
  finally {
    document.createElement = make
    globalThis.Worker = Worker
  }
  return failures
}

/** One figure after another on `canvas`, each drawn anew. */
function drawing(canvas: HTMLCanvasElement, first: VnextFigure, hand: VnextHand, failures: string[]) {
  const player = new VnextPlayer(canvas, first, hand, { samples: 2 })
  const gl = canvas.getContext('webgl2')!
  player.setBreathing(false)
  player.resize(WIDTH, HEIGHT, 1)
  return {
    draw: (figure: VnextFigure, pose: VnextPosePatch, view: VnextView): Uint8Array => {
      player.replaceFigure(figure)
      player.setView(view)
      player.drawPose(patchPose(standingPose(), pose), 0, { cut: true })
      const pixels = new Uint8Array(WIDTH * HEIGHT * 4)
      gl.readPixels(0, 0, WIDTH, HEIGHT, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      const error = gl.getError()
      if (error !== gl.NO_ERROR) failures.push(`the context reports ${error}`)
      return pixels
    },
    letGo: () => player.dispose(),
  }
}

/** The legs' sides are painted from the front once they turn, and trousers have no line where the upper half goes over into them. */
function legsAndWaist(canvas: HTMLCanvasElement, skirted: VnextFigure, trousered: VnextFigure, hand: VnextHand, counts: Record<string, number>): string[] {
  const failures: string[] = []
  const tell = (what: string, count: number, right: boolean) => {
    counts[what] = count
    if (!right) failures.push(`${what}: ${count} pixels`)
  }
  const { draw: drawAt, letGo } = drawing(canvas, skirted, hand, failures)
  const draw = (figure: VnextFigure, pose: VnextPosePatch, y: number, scale: number) => drawAt(figure, pose, { x: figure.manifest.drawing.center[0], y, scale })

  // Nothing is drawn on the outer thirds of the legs: the picture is as if cut out too narrow there.
  const { bones: [left, right] } = skirted.manifest.legs!
  const bare = (figure: VnextFigure) => figure.surfaces.filter(s => s.part.role === 'leg' || s.part.role === 'arm')
  const narrow = (figure: VnextFigure): VnextFigure => ({
    ...figure,
    surfaces: bare(figure).map((s) => {
      const picture = s.part.picture!
      const middle = (s.part.side === 0 ? left : right).knee[0]
      const from = Math.round(middle - 22)
      return s.part.role === 'leg' ? { ...s, part: { ...s.part, picture: { ...picture, x: from, u: from, w: 44 } } } : s
    }),
  })
  const [kneeY, scale] = [(left.knee[1] + left.ankle[1]) / 2, 0.8]
  const legsOnly = (pixels: Uint8Array): number => {
    let count = 0
    for (let i = 3; i < pixels.length; i += 4) count += Number(pixels[i] === 255)
    return count
  }
  const full = { ...skirted, surfaces: bare(skirted) }
  const [still, whole] = [legsOnly(draw(narrow(skirted), {}, kneeY, scale)), legsOnly(draw(full, {}, kneeY, scale))]
  tell('legs drawn too narrow, standing, of their width', still, still < whole * 0.85 && still > whole * 0.2)
  const [turned, all] = [legsOnly(draw(narrow(skirted), { turn: 40 }, kneeY, scale)), legsOnly(draw(full, { turn: 40 }, kneeY, scale))]
  tell('legs drawn too narrow, turned, short of their width', all - turned, Math.abs(all - turned) < all * 0.06)

  // How much ink there is about the waist's middle.
  const { legs: { waist }, landmarks } = trousered.manifest as typeof trousered.manifest & { legs: { waist: number } }
  const inks = (away: number): number => {
    const surfaces = trousered.surfaces.filter(s => s.part.name !== 'coat' && s.part.name !== 'end' && s.part.name !== 'charm')
      .map(s => s.part.role === 'pelvis' ? { ...s, positions: s.positions.map((v, o) => o % 3 === 2 ? v - away : v) } : s)
    const pixels = draw({ ...trousered, surfaces }, {}, waist, 1.5)
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const [column, row] = [i / 4 % WIDTH, HEIGHT - Math.floor(i / 4 / WIDTH)]
      if (Math.abs(column - WIDTH / 2) < 150 && Math.abs(row - HEIGHT / 2) < 40 && pixels[i + 3] === 255 && pixels[i]! < 70 && pixels[i + 2]! < 60) count++
    }
    return count
  }
  const [joined, apart] = [inks(0), inks(220)]
  tell('a line where trousers begin', joined, joined < 20)
  tell('a line where they are far behind', apart, apart > 150)
  if (landmarks.waist !== waist) failures.push('the made-up figure’s waist is in two places')
  letGo()
  return failures
}

/** Raised, a sleeve that is cloth all the way round ends at its own edges, shows its inside and none of what was drawn for hanging, and keeps the arm in it. */
async function raisedSleeve(canvas: HTMLCanvasElement, hand: VnextHand, counts: Record<string, number>): Promise<string[]> {
  const failures: string[] = []
  const { manifest, geometry } = madeFigure(SLEEVED)
  const { width, height } = manifest.atlas
  // The atlas twice as tall, red below: that is what the sleeves are without the hanging arm's lines.
  const pixels = new Uint8ClampedArray(width * height * 8)
  pixels.set(madePicture(manifest, false))
  for (let i = width * height; i < width * height * 2; i++) pixels.set([220, 0, 0, 255], i * 4)
  const atlas = await atlasBitmap(new ImageData(pixels, width, height * 2))
  const surfaces = readSurfaces(manifest, geometry.buffer).filter(s => s.part.role === 'sleeve' || s.part.role === 'arm')
    .map(s => s.part.plain ? { ...s, part: { ...s.part, plain: { ...s.part.plain, v: height } } } : s)
  const { blood: _, ...rest } = manifest
  const as = (change: (part: VnextPart) => Partial<VnextPart>, wide = 1): VnextFigure => ({
    manifest: { ...rest, atlas: { ...manifest.atlas, height: height * 2 } },
    atlas,
    blood: null,
    surfaces: surfaces.map(s => ({ ...s, part: { ...s.part, ...change(s.part) }, heights: s.heights?.map(row => row.slice()), positions: s.part.role === 'arm' ? s.positions.map((v, o) => o % 3 === 1 ? v : v * wide) : s.positions })),
  })
  const made = as(() => ({}))
  const { draw: drawAt, letGo } = drawing(canvas, made, hand, failures)
  const draw = (figure: VnextFigure, pose: VnextPosePatch) => drawAt(figure, pose, { x: manifest.arms[0].shoulder[0] - 60, y: manifest.landmarks.shoulder, scale: 1 })
  const count = (pixels: Uint8Array, is: (r: number, g: number, b: number) => boolean): number => {
    let sum = 0
    for (let i = 0; i < pixels.length; i += 4) sum += Number(pixels[i + 3] === 255 && is(pixels[i]!, pixels[i + 1]!, pixels[i + 2]!))
    return sum
  }
  const [red, green] = [(r: number, g: number, b: number) => r > 100 && g < 30 && b < 30, (r: number, g: number, b: number) => g > 100 && r < 40 && b < 40]
  const tell = (what: string, sum: number, right: boolean) => {
    counts[what] = sum
    if (!right) failures.push(`${what}: ${sum} pixels`)
  }
  const flat = as(() => ({ raised: undefined, covered: undefined, back: undefined }))
  const hanging = differing(draw(made, {}), draw(flat, {}), 2)
  tell('a sleeve’s raised pictures, the arm hanging', hanging, hanging === 0)
  const poses: Record<string, VnextPosePatch> = { 'up': { left: HAND_UP }, 'to the viewer': { left: { elbow: [0.2, 0.3, -0.9], forearm: [60, 0, 0], twist: 0 } }, 'away': { left: { elbow: [0.4, 0.3, 0.85], forearm: [100, 0, 0], twist: 0 } } }
  let inside = 0
  for (const [name, pose] of Object.entries(poses)) {
    const pixels = draw(made, pose)
    const [old, now] = [count(draw(flat, pose), red), count(pixels, red)]
    tell(`what was drawn for a hanging sleeve, ${name}`, now, now === 0 && old > 200)
    const lined = count(pixels, green)
    inside += lined
    // Raised beside the head it shows its outside, but for a little at its edge.
    if (name === 'up') tell('the inside of a sleeve seen from outside', lined, lined < 200)
    const unlined = count(draw(as(p => ({ raised: p.raised && { ...p.raised, lining: undefined } })), pose), green)
    tell(`the inside of a sleeve that shows none, ${name}`, unlined, unlined === 0)
  }
  tell('the inside of a sleeve', inside, inside > 200)
  // With an arm too thin to tell.
  const covers = (figure: VnextFigure) => count(draw(figure, { left: HAND_UP }), () => true)
  const shorter = as(p => p.raised ? { raised: { ...p.raised, picture: { ...p.raised.picture, h: p.raised.picture.h - 60 } }, back: { ...p.back!, h: p.back!.h - 60 } } : {}, 0.1)
  const [long, short] = [covers(as(() => ({}), 0.1)), covers(shorter)]
  tell('a sleeve’s length past its own edges', long - short, long - short > 1000)
  // An arm a little wider than its sleeve.
  const thick = differing(draw(as(() => ({}), 1.75), { left: HAND_UP }), draw(as(() => ({ covered: undefined }), 1.75), { left: HAND_UP }), 8)
  tell('an arm that comes through its sleeve', thick, thick > 500)
  // Covered only from half way down, it comes through above that.
  const half = as(() => ({}), 1.75)
  half.surfaces.filter(s => s.part.role === 'arm').forEach(s => s.heights![0]!.fill(s.heights![1]![0]! - 150))
  const above = differing(draw(half, { left: HAND_UP }), draw(as(() => ({}), 1.75), { left: HAND_UP }), 8)
  tell('an arm that comes through above where it is covered', above, above > 100 && above < thick)

  // How the edges slant tells how the cloth is carried round the side: of the front the front's own, by its slant alone.
  /** The column a sleeve's lower end is about. */
  const middleOf = ({ drawn }: VnextSurface): number => {
    const low = Array.from({ length: drawn.length / 3 }, (_, v) => v).slice(-drawn.length / 9).map(v => drawn[v * 3]!)
    return low.reduce((sum, x) => sum + x, 0) / low.length
  }
  const slanting = (row: number, by: (x: number) => number, painted = atlas): VnextFigure => {
    const figure = as(p => p.raised ? { frontOnly: true } : {})
    return { ...figure, atlas: painted, surfaces: figure.surfaces.map(s => s.part.raised ? { ...s, heights: s.heights!.map((heights, i) => i === row ? heights.map((y, x) => y + by(x - middleOf(s))) : heights) } : s) }
  }
  const front = draw(slanting(0, () => 0), poses.away!)
  const told = (row: number, by: (x: number) => number) => differing(front, draw(slanting(row, by), poses.away!), 8)
  const [shifted, others] = [told(0, () => 5), told(1, x => x / 2)]
  tell('a sleeve’s front with its edge a little lower', shifted, shifted === 0)
  tell('a sleeve’s front with the back’s edge slanting', others, others === 0)
  // The more the edge falls to both sides, the further up is what is carried round them. On cloth lighter by its height
  // that is how much darker it gets: by which way and how far it moves, not by where round the side it is read.
  const ramp = pixels.slice()
  for (const { part: { back } } of surfaces) {
    if (!back) continue
    for (let y = 0; y < back.h; y++) {
      const light = Math.max(0, 250 - 0.75 * (back.h - 1 - y))
      for (let x = 0; x < back.w; x++) ramp.set([light, light, light], ((back.v + y) * width + back.u + x) * 4)
    }
  }
  const graded = await atlasBitmap(new ImageData(ramp, width, height * 2))
  const level = draw(slanting(0, () => 0, graded), poses.away!)
  const moved = (slant: number): number => {
    const now = draw(slanting(0, x => slant * Math.abs(x), graded), poses.away!)
    return Math.round(level.reduce((sum, v, i) => sum + v - now[i]!, 0) / 3)
  }
  const SLANTS = [0, 0.25, 0.5, 1, 2]
  const follows = (sums: number[]): boolean => Math.abs(sums[0]!) < 20 && sums.every((sum, i) => i === 0 || sum - sums[i - 1]! > 100)
  const steps = SLANTS.map(moved)
  steps.forEach((sum, i) => counts[`a sleeve’s front, its edge slanting by ${SLANTS[i]}`] = sum)
  if (!follows(steps)) failures.push(`a sleeve’s front does not go with the slant of its edge: ${steps.join(', ')}`)
  // What would not go with it, or go the other way, is to be told.
  const [never, backward] = [SLANTS.map(() => moved(0)), SLANTS.map(slant => moved(-slant))]
  if (follows(never) || follows(backward)) failures.push(`a sleeve’s front that does not go with its edge is not told: ${never.join(', ')}; ${backward.join(', ')}`)
  counts['a sleeve’s front, its edge slanting the other way'] = backward.at(-1)!
  letGo()
  return failures
}

/** A ribbon that hangs before a shirt throws a narrow shade there, no deeper and no broader for being further off. */
async function sheetShade(canvas: HTMLCanvasElement, hand: VnextHand, counts: Record<string, number>): Promise<string[]> {
  const failures: string[] = []
  const { manifest, geometry } = madeFigure(SLIGHT)
  const { blood: _, ...rest } = manifest
  const { width, height } = manifest.atlas
  // White below, the ribbon purple above it.
  const pixels = new Uint8ClampedArray(width * height * 8)
  for (let i = 0; i < width * height * 2; i++) pixels.set(i < width * height ? [240, 240, 244, 255] : [110, 60, 190, 255], i * 4)
  const atlas = await atlasBitmap(new ImageData(pixels, width, height * 2))
  const surfaces = readSurfaces(manifest, geometry.buffer)
  const coat = surfaces.find(s => s.part.name === 'coat')!
  const under = surfaces.filter(s => s.part.role === 'body' || s.part.role === 'arm')
  const { center: [middle], offsetX } = manifest.drawing
  const cloth = { kind: 'shirting_plain', dark: 0.94, light: 1.05, least: 0.89, most: 1.05, deepest: 0.62, tone: [1, 1, 0.5] as [number, number, number] }
  const light = { from: [0.3, 0.4, 0.866] as [number, number, number], garments: [{ id: 'shirt', base: 0.94, color: [0.94, 0.94, 0.96] as [number, number, number], ...cloth }, { id: 'ribbon', base: 0.3, color: [0.43, 0.24, 0.75] as [number, number, number], ...cloth }], of: { shirt: ['shirt'], ribbon: ['ribbon'] } }
  const figure = (gap: number, hangs: boolean): VnextFigure => {
    const hang = hangs ? { hang: { to: 'body', at: [], free: [], layer: 1 } as unknown as NonNullable<VnextPart['hang']> } : {}
    const shirt: VnextSurface = { ...coat, part: { ...coat.part, name: 'shirt', bias: 6, ...hang } }
    // It was drawn a little beside where it lies now: it has moved.
    const ribbon: VnextSurface = {
      ...coat,
      part: { ...coat.part, name: 'ribbon', bias: 7, picture: { ...coat.part.picture!, v: coat.part.picture!.v + height }, ...hang },
      positions: coat.positions.map((v, i) => i % 3 === 2 ? v + gap : i % 3 === 0 ? middle + (v - middle) * 0.12 : v),
      drawn: coat.drawn.map((v, i) => i % 3 === 0 ? middle - offsetX + 14 + (v - middle + offsetX) * 0.12 : v),
    }
    const worn = [...under, shirt, ...gap > 0 ? [ribbon] : []]
    return { manifest: { ...rest, atlas: { ...manifest.atlas, height: height * 2 }, parts: worn.map(s => s.part), light } as VnextFigure['manifest'], atlas, blood: null, surfaces: worn }
  }
  const { draw, letGo } = drawing(canvas, figure(0, true), hand, failures)
  const { armpit, waist } = manifest.landmarks
  const look = (gap: number, hangs: boolean) => draw(figure(gap, hangs), { turn: 20 }, { x: middle - offsetX, y: (armpit + waist) / 2, scale: 2 })
  /** How much darker the shirt is right beside the ribbon, and how far from that it is any darker, in drawing pixels: of all rows about the middle. */
  const shade = (gap: number, hangs: boolean): [number, number] => {
    const [plain, now] = [look(0, hangs), look(gap, hangs)]
    const fall = Array.from({ length: 80 }, () => 0)
    for (let y = HEIGHT / 2 - 40; y < HEIGHT / 2 + 40; y++) {
      // The ribbon is far bluer than it is green.
      const own = Array.from({ length: WIDTH }, (_, x) => (y * WIDTH + x) * 4).map(i => now[i + 2]! - now[i + 1]! > 90)
      const [first, last] = [own.indexOf(true), own.lastIndexOf(true)]
      for (let k = 0; k < fall.length; k++) {
        for (const x of [first - 1 - k, last + 1 + k]) fall[k]! += (plain[(y * WIDTH + x) * 4 + 1]! - now[(y * WIDTH + x) * 4 + 1]!) / 160
      }
    }
    // Past the edge itself.
    const beside = fall.slice(2)
    return [Math.round(beside[0]!), (beside.findLastIndex(v => v > 2) + 1) / 2]
  }
  const GAPS = [2, 4, 8, 16, 32]
  const holds = (seen: [number, number][]): boolean => seen[0]![0] >= 8 && seen.at(-1)![0] <= seen[0]![0] * 0.6
    && seen.every(([deep, broad], i) => broad <= 8 && (i === 0 || deep <= seen[i - 1]![0] + 2))
  const [now, before] = [GAPS.map(gap => shade(gap, true)), GAPS.map(gap => shade(gap, false))]
  now.forEach(([deep, broad], i) => {
    counts[`the shade of a ribbon ${GAPS[i]} off, how deep`] = deep
    counts[`the shade of a ribbon ${GAPS[i]} off, how broad`] = broad
  })
  if (!holds(now)) failures.push(`the shade of a ribbon does not go as it comes off: ${now.join('; ')}`)
  // One that gets broader or deeper the further off it is, is to be told.
  if (holds(before) || holds(now.toReversed())) failures.push(`the shade of a ribbon that grows as it comes off is not told: ${before.join('; ')}`)
  counts['the shade of what is no such ribbon 32 off, how broad'] = before.at(-1)![1]
  letGo()
  return failures
}

/** The neck's sides are painted from within once the head turns; and no line is drawn where the trunk's skin comes before what it wears. */
function neckAndCollar(canvas: HTMLCanvasElement, slight: VnextFigure, hand: VnextHand, counts: Record<string, number>): string[] {
  const failures: string[] = []
  const { center: [x], offsetX } = slight.manifest.drawing
  const { chin, collar } = slight.manifest.landmarks
  const { draw: drawAt, letGo } = drawing(canvas, slight, hand, failures)
  const draw = (figure: VnextFigure, pose: VnextPosePatch) => drawAt(figure, pose, { x, y: (chin + collar) / 2, scale: 1.2 })
  const tell = (what: string, count: number, right: boolean) => {
    counts[what] = count
    if (!right) failures.push(`${what}: ${count} pixels`)
  }
  // Without its head, which hides much of the neck, and with one narrow band of colour for it.
  const bare = slight.surfaces.filter(s => s.part.role !== 'head' && s.part.role !== 'strand')
  const withNeck = (neck: VnextPart['neck']): VnextFigure => ({ ...slight, surfaces: bare.map(s => s.part.role === 'body' ? { ...s, part: { ...s.part, neck } } : s) })
  const middle = x - offsetX
  const [none, narrow] = [withNeck(undefined), withNeck([[chin, middle - 4, middle + 4], [collar + 20, middle - 4, middle + 4]])]
  const still = differing(draw(none, {}), draw(narrow, {}), 2)
  tell('the neck painted from within, standing', still, still === 0)
  const turned = differing(draw(none, { head: { yaw: 25 } }), draw(narrow, { head: { yaw: 25 } }), 8)
  tell('the neck painted from within, the head turned', turned, turned > 1000)

  // A sheet of skin well before the coat has no line about it; of cloth it has.
  const inks = (role: 'body' | 'trunk'): number => {
    const surfaces = bare.filter(s => s.part.role === 'body' || s.part.name === 'coat').map(s => s.part.role === 'body'
      ? { ...s, part: { ...s.part, role, neck: undefined }, positions: s.positions.map((v, o) => o % 3 === 2 ? 120 : o % 3 === 0 ? x + (v - x) * 0.6 : v) }
      : s)
    const pixels = draw({ ...slight, surfaces: [...surfaces, ...slight.surfaces.filter(s => s.part.role === 'arm')] }, {})
    let count = 0
    for (let i = 0; i < pixels.length; i += 4) {
      const y = HEIGHT - Math.floor(i / 4 / WIDTH)
      if (y > HEIGHT / 2 + (collar - chin) / 2 * 1.2 + 20 && Math.abs(i / 4 % WIDTH - WIDTH / 2) < 130 && pixels[i + 3] === 255 && pixels[i]! < 70 && pixels[i + 2]! < 60) count++
    }
    return count
  }
  const [skin, cloth] = [inks('body'), inks('trunk')]
  tell('a line about skin over the coat', skin, skin < 20)
  tell('a line about cloth over the coat', cloth, cloth > 150)
  letGo()
  return failures
}

/** What is worn on the head, for a page of its own. */
export async function runOrnaments(playback: Anime25DPlaybackDocument, playbackAtlas: string): Promise<Omit<VnextGlReport, 'renderer'>> {
  const counts: Record<string, number> = {}
  return { failures: await ornaments(await figureOf(ADORNED), await handOf(), playback, playbackAtlas, counts), counts }
}

/** What a lock casts on a painted head's face, likewise. */
export async function runOnFace(playback: Anime25DPlaybackDocument, playbackAtlas: string): Promise<Omit<VnextGlReport, 'renderer'>> {
  const counts: Record<string, number> = {}
  return { failures: [...await onFace(playback, playbackAtlas, counts), ...await whereTold(playback, playbackAtlas, counts)], counts }
}

export async function run(playback: Anime25DPlaybackDocument, playbackAtlas: string): Promise<VnextGlReport> {
  const [slight, broad, skirted, trousered, clear, hand] = await Promise.all([figureOf(SLIGHT), figureOf(BROAD), figureOf(SKIRTED), figureOf(TROUSERED), figureOf(SLIGHT, true), handOf()])
  // One for all that need none of their own: a browser keeps no more than 16 contexts at a time, and WebKit counts those given back until they are collected.
  const canvas = document.createElement('canvas')
  const failures = wrongTurns(canvas, slight, broad, hand)
  const counts: Record<string, number> = {}
  const [one, other] = [1, 2].map(() => {
    const canvas = document.createElement('canvas')
    canvas.width = WIDTH
    canvas.height = HEIGHT
    return canvas.getContext('webgl2', { antialias: false, depth: false })!
  }) as [WebGL2RenderingContext, WebGL2RenderingContext]
  for (const figure of [slight, broad, skirted, trousered, await figureOf(SLEEVED)]) failures.push(...cardAgrees(figure, hand, counts, [one, other]))
  for (const gl of [one, other]) gl.getExtension('WEBGL_lose_context')?.loseContext()
  failures.push(...legsAndWaist(canvas, skirted, trousered, hand, counts))
  failures.push(...await raisedSleeve(canvas, hand, counts))
  failures.push(...neckAndCollar(canvas, slight, hand, counts))
  failures.push(...await sheetShade(canvas, hand, counts))
  failures.push(...await paintedHead([slight, broad], hand, playback, playbackAtlas, counts))
  let renderer = ''
  for (const samples of [1, 2, 3, 4]) {
    const player = new VnextPlayer(canvas, slight, hand, { samples })
    const gl = canvas.getContext('webgl2')!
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
    changed('an arm raised', stand, draw('raised', { left: HAND_UP }), true)
    changed('a turn', stand, draw('turned', { yaw: 18, head: { yaw: 12 } }), true)
    if (!player.renderPose(stored)) failures.push('a stored frame is refused')
    changed('a stored frame again', stand, read('stored'), false)

    if (samples === 2) {
      // The context taken away and given back: the same frame, with nothing asked of the host.
      const lose = gl.getExtension('WEBGL_lose_context')
      if (lose) {
        const event = (name: string) => new Promise(resolve => canvas.addEventListener(name, resolve, { once: true }))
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
      player.replaceFigure(skirted)
      const down = draw('a figure in a skirt', {})
      player.drawPose(patchPose(standingPose(), { turn: 20, leftFoot: { y: 200, z: 160 } }), 1 / 24)
      const [kicking, kick] = [player.getPose()!, read('a foot lifted')]
      changed('a foot lifted', down, kick, true)
      changed('and put down', down, draw('put down', {}), true)
      if (!player.renderPose(kicking)) failures.push('a stored frame of a skirt is refused')
      changed('a stored frame of a skirt again', kick, read('stored skirt'), false)
      player.replaceFigure(trousered)
      changed('a figure in trousers', down, draw('in trousers', {}), true)
    }
    player.dispose()
  }
  return { renderer, failures, counts }
}
