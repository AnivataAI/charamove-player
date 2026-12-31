// Packs a figure of the layered-surface pipeline into a vNext package (docs/vnext-format.md), or the hand all of them share:
//
//   tsx scripts/vnext-pack.ts figure <scene dir> <out dir> [--webp QUALITY]
//   tsx scripts/vnext-pack.ts hand <hand dir> <out dir> [--webp QUALITY]
//   tsx scripts/vnext-pack.ts head <rig dir> <figure package> <out dir> [--jaw-as-drawn] [--webp QUALITY]
//
// <scene dir> holds the pipeline's scene.json and scene.bin; <hand dir> its hand.json, hand.v, hand.t, hand-front.png
// and hand-back.png. Pictures are written as PNG, or as WebP with cwebp (which must be installed): a QUALITY of 100 is
// lossless, less is not. A figure drawn down to its feet has legs.json and legs.bin there too. <rig dir> holds a package of the player of src/index.ts, manifest.json and atlas.png, made from
// the same picture as the figure; its head is found in the figure's drawing (vnext-align.ts), and by how much the two
// still differ is told. With --jaw-as-drawn its jaw, raised, is taken from the package's key nearly as it is: only for
// one that was fitted clean, since it shows the corners of another.

import type { Anime25DPlaybackDocument } from '../src/package/types'
import type { VnextArm, VnextHandManifest, VnextLeg, VnextManifest, VnextMaterial, VnextPart, VnextPicture, VnextRole, VnextSide } from '../src/vnext/format'
import type { VnextHeadManifest } from '../src/vnext/head'
import type { Pixels } from './vnext-align'
import type { SceneOrnament } from './vnext-ornaments'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'
import { anime25DLayerUsesFaceSurface } from '../src/package/anime25dLayerSemantics'
import { readAnime25DPlayback } from '../src/package/packageFormat'
import { readVnextHandManifest, readVnextManifest, VNEXT_FORMAT, VNEXT_HAND_FORMAT, VNEXT_VERSION } from '../src/vnext/format'
import { GeometryWriter } from '../src/vnext/geometry'
import { layersBehind, readVnextHeadManifest, VNEXT_HEAD_FORMAT, VNEXT_HEAD_VERSION } from '../src/vnext/head'
import { Lens } from '../src/vnext/lens'
import { readSurfaces } from '../src/vnext/load'
import { align, painted, paintedHead } from './vnext-align'
import { headAlone } from './vnext-headatlas'
import { outlineOf, shadeUnderJaw } from './vnext-neck'
import { castOnFace } from './vnext-onface'
import { ornamentOf, ornamentPictures, takeOff } from './vnext-ornaments'
import { turnReport } from './vnext-turns'

const USAGE = 'usage: vnext-pack figure|hand <in dir> <out dir> [--webp QUALITY]\n       vnext-pack head <rig dir> <figure package> <out dir> [--jaw-as-drawn] [--webp QUALITY]'

/** The pipeline's scene.json, as far as it is read here. Offsets are bytes into scene.bin. */
interface SceneImage { x: number, y: number, w: number, h: number, a: number, b: number }
/** `round` and `under` tell other things of a sleeve and an arm than of an ornament. */
interface ScenePart extends Omit<SceneOrnament, 'tex' | 'window' | 'round' | 'under'> {
  nv: number
  nt: number
  v: number
  t: number
  kind: string
  cls: number
  tex: SceneImage | null
  window?: SceneImage
  plain?: SceneImage
  back?: SceneImage
  /** Of a sleeve that is cloth all the way round: its front once the arm is raised, the colour of its inside, and by the drawing's columns its two edges. */
  round?: number
  up?: SceneImage
  /** Of a skirt that is open in front: what its far side looks like from the inside. */
  inner?: SceneImage
  /** The back of a coat goes all the way across. */
  wholeBack?: boolean
  /** Of such a one, where in the file is told how its back goes on round to the front: two to a vertex. */
  aroundBack?: number
  /** Its far side from without. */
  outer?: SceneImage
  /** Of a skirt: where in that its sides are laid out flat. */
  flanks?: { left: number, right: number, radian: number, until: number }
  lining?: [number, number, number] | null
  /** The garment on the trunk that the sleeves come out of. */
  coat?: boolean
  near?: number[]
  far?: number[]
  /** Of an arm: by the drawing's columns down to where a sleeve covers it, and from where, if that is not all the way up. */
  under?: number[] | null
  over?: number[] | null
  order?: number
  /** Of what is worn on the trunk: the parts it lies on. */
  lies?: string[]
  ring?: number
  front?: number
  fore?: number
  mid?: number
  hand?: number
  palm?: number
  neck?: [number, number, number][]
  pin?: [number, number, number]
  nr?: number
  nc?: number
  line?: [number, number, number][]
  on?: string
  /** Of the legs, and lies on one. */
  low?: boolean
  bow?: number
  open?: number
  gaps?: number
  /** Of the legs: `plain` goes round the sides and the back once, laid out flat. */
  once?: number
}
/** A mask, or a picture, as large as the drawing. */
interface Sheet { w: number, h: number, a: number }
interface SceneLegs {
  h: number
  waist: number
  crotch: number
  trousers: boolean
  /** The height a dress's own upper half is drawn down to, if it is one with the skirt. */
  dress?: number | null
  bone: { hip: number[], knee: number[], ankle: number[], w: [number, number, number], thigh: number[] }[]
  /** Where the drawing shows something of the upper half's; where it shows the skirt itself; what is the end of a belt; the drawing itself. */
  beside: Sheet
  mine?: Sheet
  ends?: Sheet
  trim?: Sheet
  parts: ScenePart[]
}
interface SceneArm { S: [number, number, number], k: number, E: [number, number], W: [number, number], wide: number, hole: [number, number][] }
interface Scene {
  dx: number
  cy: number
  lm: Record<'chin' | 'base' | 'sh' | 'pit' | 'waist' | 'h', number>
  trunk: number[][]
  cloth: number[][]
  arm: Record<'0' | '1', SceneArm>
  hand: { up?: [number, number, number], tone?: [number, number, number], len: number, wrist: number, broad: number, thin?: number, hanging?: { length: number, wrist: number, breadth: number, reach: [number, number], out: number, thin?: number } }[]
  tone: [number, number, number]
  metre?: number
  hang?: [number, number]
  lean?: [[number, number], [number, number]]
  curl?: [number[][] | null, number[][] | null]
  /** The line the drawing has round things. */
  ink?: VnextManifest['drawing']['ink']
  parts: ScenePart[]
}

/** The pipeline's own middle of the picture and distance of the viewer: every figure is set on them. */
const MIDDLE = 585.5
const DISTANCE = 2800
/** Vertices of the shared arm's mesh below this height are the hand's. */
const HAND_FROM = -62
/** Numbers to a vertex of the hand's file: place, normal, five fingers, fifteen joints, what it is. */
const HAND_STRIDE = 27
/** Vertices to a ring of a surface round an arm. */
const RING = 56
/** The hand's pictures cover this much of the shared arm's space: left, bottom, width, height. */
const SHEET = [-200, -1010, 400, 1370] as const
const MATERIALS: Record<number, VnextMaterial> = { 1: 'skin', 2: 'cloth', 3: 'band', 4: 'garment', 5: 'ornament', 6: 'head', 7: 'hand', 11: 'lock' }

/** An 8-bit PNG with alpha, or without, as straight RGBA. */
export function readPng(path: string): Pixels {
  const file = readFileSync(path)
  const width = file.readUInt32BE(16)
  const height = file.readUInt32BE(20)
  const channels = ({ 2: 3, 6: 4 } as Record<number, number>)[file[25]!]
  if (file[24] !== 8 || !channels || file[28] !== 0) throw new Error(`${path}: not an 8-bit RGB or RGBA PNG`)
  const data: Buffer[] = []
  for (let at = 8; at < file.length;) {
    const length = file.readUInt32BE(at)
    if (file.toString('latin1', at + 4, at + 8) === 'IDAT') data.push(file.subarray(at + 8, at + 8 + length))
    at += 12 + length
  }
  const raw = inflateSync(Buffer.concat(data))
  const row = width * channels
  const out = new Uint8Array(row * height)
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (row + 1)]
    for (let x = 0; x < row; x++) {
      const left = x >= channels ? out[y * row + x - channels]! : 0
      const above = y > 0 ? out[(y - 1) * row + x]! : 0
      const corner = x >= channels && y > 0 ? out[(y - 1) * row + x - channels]! : 0
      const guess = left + above - corner
      const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - above), Math.abs(guess - corner)]
      const predicted = [0, left, above, (left + above) >> 1, a <= b && a <= c ? left : b <= c ? above : corner][filter!]!
      out[y * row + x] = raw[y * (row + 1) + 1 + x]! + predicted
    }
  }
  if (channels === 4) return { width, height, rgba: out }
  const rgba = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) rgba.set([out[i * 3]!, out[i * 3 + 1]!, out[i * 3 + 2]!, 255], i * 4)
  return { width, height, rgba }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  for (let k = 0; k < 8; k++) n = n & 1 ? 0xEDB88320 ^ (n >>> 1) : n >>> 1
  return n
})
function chunk(type: string, data: Uint8Array): Buffer {
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data])
  let crc = 0xFFFFFFFF
  for (const byte of body) crc = CRC[(crc ^ byte) & 0xFF]! ^ (crc >>> 8)
  const out = Buffer.alloc(body.length + 8)
  out.writeUInt32BE(data.length, 0)
  body.copy(out, 4)
  out.writeUInt32BE((crc ^ 0xFFFFFFFF) >>> 0, body.length + 4)
  return out
}

/** A PNG with each row filtered the way that leaves the least. */
export function writePng(path: string, { width, height, rgba }: Pixels): void {
  const row = width * 4
  const raw = Buffer.alloc((row + 1) * height)
  const tries = Array.from({ length: 5 }, () => new Uint8Array(row))
  for (let y = 0; y < height; y++) {
    const sums = [0, 0, 0, 0, 0]
    for (let x = 0; x < row; x++) {
      const value = rgba[y * row + x]!
      const left = x >= 4 ? rgba[y * row + x - 4]! : 0
      const above = y > 0 ? rgba[(y - 1) * row + x]! : 0
      const corner = x >= 4 && y > 0 ? rgba[(y - 1) * row + x - 4]! : 0
      const guess = left + above - corner
      const [a, b, c] = [Math.abs(guess - left), Math.abs(guess - above), Math.abs(guess - corner)]
      const predictions = [0, left, above, (left + above) >> 1, a <= b && a <= c ? left : b <= c ? above : corner]
      for (let f = 0; f < 5; f++) {
        const rest = (value - predictions[f]!) & 0xFF
        tries[f]![x] = rest
        sums[f]! += rest < 128 ? rest : 256 - rest
      }
    }
    const best = sums.indexOf(Math.min(...sums))
    raw[y * (row + 1)] = best
    raw.set(tries[best]!, y * (row + 1) + 1)
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6, 0, 0, 0], 8)
  writeFileSync(path, Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]), chunk('IHDR', header), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]))
}

/** Writes the geometry file; returns its size. */
function writeGeometry(dir: string, geometry: GeometryWriter): number {
  const bytes = geometry.bytes()
  writeFileSync(join(dir, 'geometry.bin'), bytes)
  return bytes.length
}

/** Writes a picture as PNG, or as WebP that keeps the colour under clear texels; returns the file's name. */
function writePicture(dir: string, name: string, pixels: Pixels, webp: number | null): string {
  const png = join(dir, `${name}.png`)
  writePng(png, pixels)
  if (webp === null) return `${name}.png`
  execFileSync('cwebp', ['-quiet', '-exact', '-m', '6', ...(webp >= 100 ? ['-lossless'] : ['-q', String(webp), '-alpha_q', '100', '-sharp_yuv']), png, '-o', join(dir, `${name}.webp`)])
  rmSync(png)
  return `${name}.webp`
}

/** The least rectangle that holds every texel that is not clear, and a clear one round it. */
function trimmed(image: SceneImage, clear: (x: number, y: number) => boolean): { x: number, y: number, w: number, h: number } {
  let [left, top, right, bottom] = [image.w, image.h, -1, -1]
  for (let y = 0; y < image.h; y++) {
    for (let x = 0; x < image.w; x++) {
      if (clear(x, y)) continue
      left = Math.min(left, x)
      right = Math.max(right, x)
      top = Math.min(top, y)
      bottom = Math.max(bottom, y)
    }
  }
  if (right < 0) return { x: 0, y: 0, w: 1, h: 1 }
  left = Math.max(0, left - 1)
  top = Math.max(0, top - 1)
  return { x: left, y: top, w: Math.min(image.w, right + 2) - left, h: Math.min(image.h, bottom + 2) - top }
}

function whole({ w, h }: SceneImage): { x: number, y: number, w: number, h: number } {
  return { x: 0, y: 0, w, h }
}

const MOST_ACROSS = 4096

/** Lays `places` in rows of `width`, each as tall as its first; how far down they go. */
function inRows(places: readonly VnextPicture[], width: number): number {
  let [x, y, row] = [0, 0, 0]
  for (const place of places) {
    if (x + place.w > width) {
      x = 0
      y += row
      row = 0
    }
    place.u = x
    place.v = y
    x += place.w
    row = Math.max(row, place.h)
  }
  return y + row
}

/** Lays each of `places` as high up in `width` as there is room from `from` down, none under another; how far down they go. */
function asHighUp(places: readonly VnextPicture[], width: number, from: number): number {
  // How far down each column is taken.
  const taken = new Uint32Array(width).fill(from)
  let low = from
  for (const place of places) {
    let [u, v] = [0, Infinity]
    for (let x = 0; x + place.w <= width; x++) {
      // A place begins where another ends: at the left, or where the columns change their depth.
      if (x > 0 && taken[x] === taken[x - 1]) continue
      let top = 0
      for (let c = x; c < x + place.w && top < v; c++) top = Math.max(top, taken[c]!)
      if (top < v) [u, v] = [x, top]
    }
    place.u = u
    place.v = v
    taken.fill(v + place.h, u, u + place.w)
    low = Math.max(low, v + place.h)
  }
  return low
}

/** Every picture of a figure in one atlas, and again with its blood on in another of the same layout. */
class Atlas {
  private readonly pictures: { place: VnextPicture, image: SceneImage, from: { x: number, y: number }, late: boolean }[] = []
  /** Whether what is added now is laid below all else: what is made anew to go round her does not then move the drawing's own pictures, and she stands to the last bit as before. */
  late = false
  constructor(private readonly file: Uint8Array) {}

  add(image: SceneImage, keep = this.shown(image)): VnextPicture {
    const place = { x: image.x + keep.x, y: image.y + keep.y, w: keep.w, h: keep.h, u: 0, v: 0 }
    this.pictures.push({ place, image, from: keep, late: this.late })
    return place
  }

  /** What of `image` shows anything, or of one that lies as it does: a collar may go further down the back than in front. */
  shown(image: SceneImage, other?: SceneImage): { x: number, y: number, w: number, h: number } {
    const too = other && other.x === image.x && other.y === image.y && other.w === image.w && other.h === image.h ? [other] : []
    return trimmed(image, (x, y) => [image, ...too].every(({ a, w }) => this.file[a + (y * w + x) * 4 + 3] === 0))
  }

  /** The part of `image` that covers `picture`, when the one is read wherever the other shows. */
  addLike(image: SceneImage, picture: VnextPicture): VnextPicture {
    return this.add(image, { x: picture.x - image.x, y: picture.y - image.y, w: picture.w, h: picture.h })
  }

  /**
   * Puts the pictures in rows, tallest first, in the narrowest width that is no narrower than the whole is tall; and
   * what is late below them, each as high up as it goes. Where rows leave too much empty, all of them go so, in the first of a few orders that fits.
   */
  private layOut(): { width: number, height: number } {
    const order = this.pictures.toSorted((a, b) => Number(a.late) - Number(b.late) || b.place.h - a.place.h || b.place.w - a.place.w)
    const own = order.filter(each => !each.late).map(({ place }) => place)
    const late = order.filter(each => each.late).map(({ place }) => place)
    for (let width = 512; width <= MOST_ACROSS; width += 256) {
      if (order.some(({ place }) => place.w > width)) continue
      const rows = inRows(own, width)
      if (rows > width) continue
      const height = asHighUp(late, width, rows)
      if (height <= (late.length > 0 ? MOST_ACROSS : width)) return { width, height }
    }
    const orders = [
      (a: VnextPicture, b: VnextPicture) => b.h - a.h || b.w - a.w,
      (a: VnextPicture, b: VnextPicture) => b.w - a.w || b.h - a.h,
      (a: VnextPicture, b: VnextPicture) => b.w * b.h - a.w * a.h,
      (a: VnextPicture, b: VnextPicture) => Math.max(b.w, b.h) - Math.max(a.w, a.h) || b.w * b.h - a.w * a.h,
    ]
    for (const first of orders) {
      const height = asHighUp([...own, ...late].toSorted(first), MOST_ACROSS, 0)
      if (height <= MOST_ACROSS) return { width: MOST_ACROSS, height }
    }
    throw new Error(`the pictures do not fit an atlas of ${MOST_ACROSS} by ${MOST_ACROSS}`)
  }

  paint(): { atlas: Pixels, blood: Pixels | null } {
    const { width, height } = this.layOut()
    const atlas = { width, height, rgba: new Uint8Array(width * height * 4) }
    const blood = { width, height, rgba: new Uint8Array(width * height * 4) }
    let bloody = false
    for (const { place, image, from } of this.pictures) {
      const plainAt = (x: number, y: number) => image.a + ((from.y + y) * image.w + from.x + x) * 4
      const bloodless = image.b < 0
      const bloodAt = (x: number, y: number) => image.b + ((from.y + y) * image.w + from.x + x) * 3
      const changed = (x: number, y: number) => {
        if (bloodless || x < 0 || y < 0 || x >= place.w || y >= place.h) return false
        const a = plainAt(x, y)
        const b = bloodAt(x, y)
        return this.file[a] !== this.file[b] || this.file[a + 1] !== this.file[b + 1] || this.file[a + 2] !== this.file[b + 2]
      }
      for (let y = 0; y < place.h; y++) {
        for (let x = 0; x < place.w; x++) {
          const a = plainAt(x, y)
          const to = ((place.v + y) * width + place.u + x) * 4
          atlas.rgba.set(this.file.subarray(a, a + 4), to)
          // One texel round what changed too, so that reading between texels mixes with the right colour.
          let near = false
          for (let j = -1; j <= 1 && !near; j++) {
            for (let i = -1; i <= 1 && !near; i++) near = changed(x + i, y + j)
          }
          if (!near) continue
          bloody = true
          const b = bloodAt(x, y)
          blood.rgba.set([this.file[b]!, this.file[b + 1]!, this.file[b + 2]!, 255], to)
        }
      }
    }
    return { atlas, blood: bloody ? blood : null }
  }
}

function roleOf(p: ScenePart): VnextRole {
  if (p.low) return p.kind.startsWith('leg') ? p.bow ? 'onLeg' : 'leg' : p.kind.startsWith('foot') ? p.bow ? 'onFoot' : 'foot' : p.kind as 'pelvis' | 'skirt'
  if (p.kind === 'strip') return 'strand'
  if (p.kind === 'charm') return 'charm'
  if (p.kind === 'orn') return 'ornament'
  if (p.kind === 'trunk') return p.key === 'skin' ? 'body' : p.key === 'head' || p.key === 'beard' ? 'head' : p.key === 'hairback' ? 'backHair' : 'trunk'
  if (p.hand) return 'hand'
  if (p.palm) return 'palm'
  return /^arm\d$/.test(p.key) ? 'arm' : p.key.startsWith('sleeve') ? 'sleeve' : p.key.startsWith('cape') ? 'cape' : 'band'
}

/** How far in front of where it lies a part is drawn: an arm before the trunk, and layer over layer. */
function biasOf(p: ScenePart, legs: SceneLegs | null): number {
  // What is under a skirt stays under it; and a belt's ends are of the legs, before which its cloth lies.
  if (p.kind === 'pelvis') return !legs!.trousers && legs!.parts.some(each => each.kind === 'skirt') ? -130 : 0
  if (p.key === 'cloth' && legs?.ends) return 30
  const layer = p.cls === 3 ? (p.order ?? 0) * 0.45 : p.cls === 4 ? 6 : p.cls === 5 ? 10 : 0
  return (p.kind.startsWith('arm') ? 20 : 0) + layer
}

/** How far in front each part is drawn, once what lies on a part that is drawn further in front than itself, as a collar on what the arms carry over the shoulders, is brought before that. */
export function leadsOf(parts: readonly Pick<ScenePart, 'key' | 'lies'>[], own: (part: number) => number): number[] {
  const leads = parts.map((_, i) => own(i))
  const at = new Map(parts.map((p, i) => [p.key, i]))
  for (let round = 0; ; round++) {
    let moved = false
    for (const [i, p] of parts.entries()) {
      for (const key of p.lies ?? []) {
        const below = at.get(key)
        if (below === undefined) throw new Error(`${p.key} lies on ${key}, which there is not`)
        if (leads[below]! < leads[i]!) continue
        leads[i] = leads[below]! + 0.5
        moved = true
      }
    }
    if (!moved) return leads
    if (round > parts.length) throw new Error('what lies on what goes round in a circle')
  }
}

/** Which of the shared hand's vertices each of a palm's is, by its place. */
function handVertices(palm: Float32Array, stride: number, hand: Float32Array): number[] {
  const key = (v: Float32Array, o: number) => `${v[o]},${v[o + 1]},${v[o + 2]}`
  const known = new Map<string, number>()
  for (let i = 0; i < hand.length / 3; i++) known.set(key(hand, i * 3), i)
  return Array.from({ length: palm.length / stride }, (_, i) => {
    const at = known.get(key(palm, i * stride))
    if (at === undefined) throw new Error('a palm has a vertex the shared hand does not')
    return at
  })
}

/** Vertices to a ring of the legs. */
const LOW_RING = 48
/** A height above every drawing. */
const UNCOVERED = -1000
/** Cloth counts as such from this alpha on. */
const CLOTH = 200

/** The scene's file with the legs' behind it, and the legs with their offsets into that; null for a figure without. */
function readLegs(from: string, scene: Buffer): { file: Uint8Array, legs: SceneLegs | null } {
  if (!existsSync(join(from, 'legs.json'))) return { file: new Uint8Array(scene), legs: null }
  const legs = JSON.parse(readFileSync(join(from, 'legs.json'), 'utf8')) as SceneLegs
  const base = Math.ceil(scene.length / 4) * 4
  const own = readFileSync(join(from, 'legs.bin'))
  const file = new Uint8Array(base + own.length)
  file.set(scene)
  file.set(own, base)
  for (const sheet of [legs.beside, legs.mine, legs.ends, legs.trim]) {
    if (sheet) sheet.a += base
  }
  for (const p of legs.parts) {
    p.low = true
    p.ring ??= LOW_RING
    p.v += base
    p.t += base
    for (const image of [p.tex, p.plain, p.inner, p.outer]) {
      // There is no blood on them: with it on they are as without.
      if (image) Object.assign(image, { a: image.a + base, b: -1 })
    }
  }
  return { file, legs }
}

/**
 * Of what the drawing shows below the waist each thing is to be there once: what the upper half's surfaces have of the
 * skirt or the legs is cut out of them, and what the skirt has of the drawing is given the drawing's own colours.
 */
export function partAtWaist(file: Uint8Array, scene: Scene, legs: SceneLegs): void {
  const cloth = scene.parts.find(p => p.key === 'cloth')
  const coat = scene.parts.find(p => p.key === 'coat')
  const skirt = legs.parts.find(p => p.kind === 'skirt')
  const { beside, mine, ends, trim } = legs
  const pictures = (p: ScenePart) => [p.tex, p.plain, p.back].filter(t => t) as SceneImage[]
  /** A back that goes all the way across has places of its own, not those of the drawing. */
  const asDrawn = (p: ScenePart): ScenePart => p.wholeBack ? { ...p, back: undefined } : p
  /** Clears what of a part's pictures is not to be there, told by its place in the drawing. */
  const clear = (p: ScenePart, away: (x: number, y: number) => boolean): void => {
    for (const t of pictures(p)) {
      for (let y = 0; y < t.h; y++) {
        for (let x = 0; x < t.w; x++) {
          const at = t.a + (y * t.w + x) * 4 + 3
          if (file[at] !== 0 && away(x + t.x, y + t.y)) file[at] = 0
        }
      }
    }
  }
  /** What a sheet of the drawing says at a place; `beyond` for one past its edge. */
  const says = (sheet: Sheet, x: number, y: number, beyond: boolean) => x < 0 || y < 0 || x >= sheet.w || y >= sheet.h ? beyond : file[sheet.a + y * sheet.w + x] !== 0
  const cloaked = (x: number, y: number) => {
    const t = coat!.tex!
    const [across, down] = [x - t.x, y - t.y]
    return across >= 0 && down >= 0 && across < t.w && down < t.h && file[t.a + (down * t.w + across) * 4 + 3]! > CLOTH
  }

  if (cloth && skirt && trim) {
    // The upper half's cloth was cut out of the same drawing: where it shows that, it is the skirt's.
    const same = new Uint8Array(trim.w * trim.h)
    const t = cloth.tex!
    for (let y = 1; y < trim.h - 1; y++) {
      for (let x = 1; x < trim.w - 1; x++) {
        const drawn = trim.a + (y * trim.w + x) * 4
        const [across, down] = [x - t.x, y - t.y]
        if (file[drawn + 3] === 0 || across < 0 || down < 0 || across >= t.w || down >= t.h) continue
        const own = t.a + (down * t.w + across) * 4
        if (file[own + 3]! > CLOTH && [0, 1, 2].every(z => Math.abs(file[own + z]! - file[drawn + z]!) < 25)) same[y * trim.w + x] = 1
      }
    }
    for (const s of pictures(skirt)) {
      for (let v = 0; v < s.h; v++) {
        for (let u = 0; u < s.w; u++) {
          const [x, y] = [u + s.x, v + s.y]
          if (x < 1 || y < 1 || x >= trim.w - 1 || y >= trim.h - 1) continue
          let near = 0
          for (let j = -1; j <= 1; j++) {
            for (let i = -1; i <= 1; i++) near += same[(y + j) * trim.w + x + i]!
          }
          const drawn = trim.a + (y * trim.w + x) * 4
          if (near >= 5) file.copyWithin(s.a + (v * s.w + u) * 4, drawn, drawn + 3)
        }
      }
    }
  }
  if (cloth) {
    clear(cloth, (x, y) => !says(beside, x, y, true))
    // A coat goes with the skirt; what the cloth still shows of it would stay behind.
    if (coat) clear(cloth, (x, y) => cloaked(x, y) || cloaked(x - 3, y) || cloaked(x + 3, y) || cloaked(x, y - 3) || cloaked(x, y + 3))
  }
  if (skirt) {
    // From the waist down the skirt alone shows what of the drawing is skirt.
    for (const p of scene.parts) {
      if (!/^(?:skin|coat|inner)/.test(p.key)) continue
      const from = legs.waist + 2
      if (p.key === 'coat') clear(asDrawn(p), (x, y) => y >= from && !!mine && says(mine, x, y, false))
      else clear(p, (x, y) => y >= from && x >= 0 && x < beside.w && y < beside.h && (!says(beside, x, y, true) || (!!coat && cloaked(x, y))))
    }
  }
  for (const p of scene.parts) {
    if (p.kind !== 'trunk') continue
    if (ends && p.cls !== 6) clear(asDrawn(p), (x, y) => says(ends, x, y, false))
    if (legs.dress && /^(?:skin|coat|inner)/.test(p.key)) clear(p, (_, y) => y > legs.dress! + 3)
  }
}

/** The drawing y of a skirt's lower edge at each column of its plain picture, and how uneven it may be to keep to it. */
function hemOf(file: Uint8Array, { x, y, w, h, a }: SceneImage, waist: number): { heights: number[], even: number } {
  const lowest = Array.from({ length: w }, (_, column) => {
    for (let row = h - 1; row >= 0; row--) {
      if (file[a + (row * w + column) * 4 + 3]! > 128) return row + y
    }
    return Number.NaN
  })
  const first = lowest.findIndex(v => !Number.isNaN(v))
  if (first < 0) throw new Error(`a skirt at ${x}, ${y} has no cloth`)
  const last = lowest.findLastIndex(v => !Number.isNaN(v))
  const heights: number[] = []
  for (let column = 0; column < w; column++) heights.push(column < first ? lowest[first]! : column > last ? lowest[last]! : Number.isNaN(lowest[column]) ? heights[column - 1]! : lowest[column]!)
  const jumps = heights.slice(first + 1, last + 1).map((v, i) => Math.abs(v - heights[first + i]!))
  const long = Math.max(...heights) - waist
  // Where it hangs in points and tassels there is no one line to keep to.
  return { heights, even: Math.max(0, ...jumps) < 0.05 * long ? 0.12 * long : 0 }
}

function packFigure(from: string, out: string, webp: number | null): void {
  const scene = JSON.parse(readFileSync(join(from, 'scene.json'), 'utf8')) as Scene
  const { file, legs: low } = readLegs(from, readFileSync(join(from, 'scene.bin')))
  const point = (at: number[]) => at.slice(0, 2) as [number, number]
  const legs = low && {
    height: low.h,
    waist: low.waist,
    crotch: low.crotch,
    trousers: low.trousers,
    bones: low.bone.map((b): VnextLeg => ({ hip: point(b.hip), knee: point(b.knee), ankle: point(b.ankle), widths: b.w, thigh: b.thigh })) as [VnextLeg, VnextLeg],
  }
  const drawing: VnextManifest['drawing'] = { height: scene.lm.h, offsetX: scene.dx, center: [MIDDLE, scene.cy], distance: DISTANCE, ...(scene.ink && { ink: scene.ink }) }
  const lens = new Lens({ drawing, ...(legs && { legs }) })
  if (low) partAtWaist(file, scene, low)
  shadeUnderJaw(file, scene.parts, scene.lm.chin)
  const geometry = new GeometryWriter()
  const atlas = new Atlas(file)
  const floats = (at: number, count: number) => new Float32Array(file.buffer, file.byteOffset + at, count)
  const garments = scene.parts.filter(p => p.cls === 4 && roleOf(p) === 'trunk')
  if (garments.length > 1 && !garments.some(p => p.coat)) throw new Error(`more than one garment on the trunk (${garments.map(p => p.key).join(', ')}) and none of them is marked as the coat`)
  const handPart = scene.parts.find(p => p.hand)
  if (!handPart) throw new Error('the scene has no hand')
  const pick = (values: Float32Array, stride: number, columns: number[]) => {
    const picked = new Float32Array(values.length / stride * columns.length)
    for (let i = 0; i < picked.length; i++) picked[i] = values[Math.floor(i / columns.length) * stride + columns[i % columns.length]!]!
    return picked
  }
  const hand = pick(floats(handPart.v, handPart.nv * 30), 30, [0, 1, 2])

  const worn = [...low?.parts ?? [], ...scene.parts]
  const leads = leadsOf(worn, i => biasOf(worn[i]!, low))
  const parts = worn.map((p, index): VnextPart => {
    const role = roleOf(p)
    const material = MATERIALS[p.cls]
    if (!material) throw new Error(`${p.key}: no material ${p.cls}`)
    const sided = /^(?:arm|leg|foot)/.test(p.kind) ? p.kind : p.on && p.on !== 'trunk' && p.on !== 'head' ? p.on : null
    const part: VnextPart = { name: p.key, role, material, bias: leads[index]! }
    if (sided) part.side = Number(sided.at(-1)) as VnextSide
    if (role === 'charm' && sided) part.from = sided.startsWith('foot') ? 'foot' : 'leg'
    if (role === 'hand') return part
    const stride = p.stride ?? (p.kind === 'strip' ? 4 : p.kind.startsWith('arm') ? 30 : 6)
    const vertices = floats(p.v, p.nv * stride)
    const triangles = new Uint32Array(file.buffer, file.byteOffset + p.t, p.nt * 3)
    if (role === 'ornament') {
      const made = ornamentOf(p as SceneOrnament, scene.parts as SceneOrnament[], vertices, drawing, lens, scene.metre, geometry, tip => atlas.add({ ...tip, b: -1 }, whole(tip)))
      // A head has no blood on it, and what hangs there does not say so.
      for (const image of [p.tex!, p.window]) {
        if (image) image.b = -1
      }
      const picture = atlas.add(p.tex!, ...(p.stride || made.part.ornament?.turned ? [whole(p.tex!)] : []))
      // The atlas keeps the same object, to say later where in it the picture is.
      Object.assign(picture, made.place(picture))
      if (p.window) {
        const window = atlas.add(p.window, whole(p.window))
        made.part.ornament!.window = Object.assign(window, made.place(window))
      }
      // What else its scene says of it is for making it, some of it in words that mean another thing of a sleeve.
      return { ...part, ...made.part, material: 'ornament', bias: 0, triangles: geometry.indices(triangles, 3), picture }
    }
    if (role === 'strand') {
      const { nr: rows, nc: columns, line } = p
      part.strand = { rows: rows!, columns: columns!, line: line!, from: p.key.startsWith('lock') ? 'head' : p.on === 'trunk' ? 'trunk' : 'arm' }
      const across = pick(vertices, 4, [0, 0, 3])
      const drawn = pick(vertices, 4, [0, 1, 1])
      for (let v = 0; v < p.nv; v++) {
        across[v * 3]! -= line![Math.floor(v / columns!)]![0]
        across[v * 3 + 1] = 0
        drawn[v * 3 + 2] = 0
      }
      part.positions = geometry.floats(across, 3)
      part.drawn = geometry.floats(drawn, 3)
    }
    else {
      const places = pick(vertices, stride, [0, 1, 2])
      if (stride === 6) {
        // Where a vertex is so that the lens shows it where it was drawn; the legs' are told by the drawing.
        for (let o = 0; o < places.length; o += 3) {
          if (p.low) places.set(lens.place(places[o]! + scene.dx, places[o + 1]!, places[o + 2]!), o)
          else places[o + 1] = lens.height(places[o + 1]!, places[o + 2]!)
        }
      }
      if (role === 'palm') part.handVertices = geometry.indices(handVertices(vertices, stride, hand), 1)
      else part.positions = geometry.floats(places, 3)
      part.drawn = geometry.floats(pick(vertices, stride, stride === 30 ? [27, 28, 29] : [3, 4, 5]), 3)
    }
    part.triangles = geometry.indices(triangles, 3)
    // The legs' are kept as they are: their sides are painted past where their own shows, as far as the picture goes.
    atlas.late = !!p.low && !!p.bow || p.key.startsWith('pendant')
    part.picture = atlas.add(p.tex!, ...(p.low || p.round || p.wholeBack ? [whole(p.tex!)] : [atlas.shown(p.tex!, p.back)]))
    atlas.late ||= !!p.low
    // A ring's plain picture is read elsewhere than its own, so it is kept whole; others only where their own shows.
    if (p.plain && role !== 'skirt') part.plain = p.ring ? atlas.add(p.plain) : atlas.addLike(p.plain, part.picture)
    if (p.round) {
      // Read past where its own shows, as far as each goes.
      part.back = atlas.add(p.back!, whole(p.back!))
      part.raised = {
        picture: atlas.add(p.up!, whole(p.up!)),
        ...(p.lining && { lining: p.lining }),
        edges: geometry.floats(p.near!.flatMap((y, x) => [y, p.far![x]!]), 2),
      }
    }
    else if (p.back) {
      part.back = atlas.addLike(p.back, part.picture)
    }
    if (p.lining && !p.round) part.lining = p.lining
    if (p.aroundBack !== undefined) part.aroundBack = geometry.floats(floats(p.aroundBack, p.nv * 2), 2)
    if (p.coat) part.coat = true
    if (p.under) part.covered = geometry.floats(p.under.flatMap((y, x) => [p.over ? p.over[x]! : UNCOVERED, y]), 2)
    if (p.low) part.ring = p.ring!
    else if (p.ring || role === 'arm') part.ring = RING
    if (p.open) part.open = true
    if (p.once) part.once = true
    if (p.gaps) part.gaps = true
    if (role === 'skirt') {
      const { heights, even } = hemOf(file, p.plain!, low!.waist)
      part.plain = atlas.add(p.plain!, whole(p.plain!))
      part.hem = geometry.floats(heights, 1)
      if (even > 0) part.hemEven = even
      if (p.inner) part.back = atlas.add(p.inner, whole(p.inner))
    }
    if (p.outer) part.behind = atlas.add(p.outer, whole(p.outer))
    if (p.outer && p.flanks) part.flanks = p.flanks
    if (p.front) part.frontOnly = true
    if (p.fore) part.marked = true
    if (p.mid !== undefined) part.split = p.mid
    if (p.neck?.length) part.neck = p.neck
    if (p.pin) part.pin = [p.pin[0], lens.height(p.pin[1], p.pin[2]), p.pin[2]]
    atlas.late = false
    return part
  })
  const arms = ([0, 1] as const).map((side): VnextArm => {
    const a = scene.arm[side]
    const h = scene.hand[side]!
    const tone = h.tone ?? scene.tone
    return {
      shoulder: a.S,
      elbow: a.E,
      wrist: a.W,
      scale: a.k,
      width: a.wide,
      opening: a.hole,
      hang: scene.hang?.[side] ?? 38,
      lean: scene.lean?.[side] ?? [0, 0],
      ...(scene.curl?.[side] && { curl: scene.curl[side] }),
      hand: { length: h.len, wrist: h.wrist, breadth: h.broad, ...(h.thin && { thin: h.thin }), ...(h.hanging && { hanging: h.hanging }), tone, wristTone: h.up ?? tone },
    }
  }) as [VnextArm, VnextArm]

  mkdirSync(out, { recursive: true })
  const { atlas: picture, blood } = atlas.paint()
  const row = (r: number[]) => r.slice(0, 4) as [number, number, number, number]
  const manifest: VnextManifest = {
    format: VNEXT_FORMAT,
    version: VNEXT_VERSION,
    drawing,
    landmarks: { chin: scene.lm.chin, collar: scene.lm.base, shoulder: scene.lm.sh, armpit: scene.lm.pit, waist: scene.lm.waist },
    outline: { trunk: scene.trunk.map(row), lower: scene.cloth.map(row) },
    arms,
    ...(legs && { legs }),
    geometry: { file: 'geometry.bin', bytes: writeGeometry(out, geometry) },
    atlas: { file: writePicture(out, 'atlas', picture, webp), width: picture.width, height: picture.height },
    ...(blood && { blood: { file: writePicture(out, 'blood', blood, webp), width: blood.width, height: blood.height } }),
    parts,
  }
  writeFileSync(join(out, 'figure.json'), JSON.stringify(readVnextManifest(manifest)))
}

function packHand(from: string, out: string, webp: number | null): void {
  const source = JSON.parse(readFileSync(join(from, 'hand.json'), 'utf8')) as { joints: [number, number, number][][], radii: number[][] }
  const bytes = readFileSync(join(from, 'hand.v'))
  const v = new Float32Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length))
  const t = readFileSync(join(from, 'hand.t'))
  const all = new Uint32Array(t.buffer.slice(t.byteOffset, t.byteOffset + t.length))
  const kept: number[] = []
  const renumbered = new Map<number, number>()
  for (let i = 0; i < v.length / HAND_STRIDE; i++) {
    if (v[i * HAND_STRIDE + 1]! <= HAND_FROM) continue
    renumbered.set(i, kept.length)
    kept.push(i)
  }
  const triangles: number[] = []
  for (let i = 0; i < all.length; i += 3) {
    const corners = [all[i]!, all[i + 1]!, all[i + 2]!].map(c => renumbered.get(c))
    if (corners.every(c => c !== undefined)) triangles.push(...corners as number[])
  }

  const front = readPng(join(from, 'hand-front.png'))
  const back = readPng(join(from, 'hand-back.png'))
  if (front.width !== back.width || front.height !== back.height) throw new Error('the hand’s two pictures are of different sizes')
  const painted = kept.map(i => paintedAt(v, i * HAND_STRIDE, source.radii))
  // Only the rows the hand reaches; the sheets go on up the forearm.
  const height = Math.min(front.height, Math.ceil(Math.max(...painted.map(p => p[1])) * front.height) + 4)
  const cut = (p: Pixels): Pixels => ({ width: p.width, height, rgba: p.rgba.subarray(0, p.width * height * 4) })
  for (const p of painted) p[1] *= front.height / height

  const geometry = new GeometryWriter()
  mkdirSync(out, { recursive: true })
  const columns = (list: number[]) => Float32Array.from(kept.flatMap(i => list.map(c => v[i * HAND_STRIDE + c]!)))
  const positions = geometry.floats(columns([0, 1, 2]), 3)
  const weights = geometry.floats(columns(Array.from({ length: 20 }, (_, i) => 6 + i)), 20)
  const manifest: VnextHandManifest = {
    format: VNEXT_HAND_FORMAT,
    version: VNEXT_VERSION,
    joints: source.joints,
    tone: middleTone(back),
    positions,
    weights,
    painted: geometry.floats(painted.flat(), 3),
    triangles: geometry.indices(triangles, 3),
    geometry: { file: 'geometry.bin', bytes: writeGeometry(out, geometry) },
    front: writePicture(out, 'front', cut(front), webp),
    back: writePicture(out, 'back', cut(back), webp),
  }
  writeFileSync(join(out, 'hand.json'), JSON.stringify(readVnextHandManifest(manifest)))
}

/** Heads that lie further apart than this from place to place, in drawing pixels, are not of one picture. */
const FAR_APART = 2
/** And so are not two that look otherwise in more places than this. */
const UNLIKE = 0.5

/**
 * What is painted on a face, its brows, eyes, nose and mouth and what an expression adds to them, is drawn over it. A
 * picture taken apart may have some of them under the face, which then hides them: those go to just over it, in the
 * order they were in, and so under what else lies over the face, the front hair too. All the others stay as they are,
 * and a document with none is given back. So does skin that an ear lies on: it was laid behind the ear, and over the
 * face it would lie on the ear.
 */
export function featuresOverFace<Of extends Pick<Anime25DPlaybackDocument, 'layers'>>(document: Of): Of {
  const { layers } = document
  // Of two, the first is the face to the player as well.
  const face = layers.findIndex(layer => layer.group === 'head' && layer.role === 'face')
  const under = layers.slice(0, Math.max(0, face))
  const hidden = under.filter((layer, i) => layer.role !== 'face' && anime25DLayerUsesFaceSurface(layer) && !(layer.role === 'facedetail' && under.slice(i + 1).some(over => over.group === 'head' && over.role === 'ears' && overlap(layer, over))))
  if (hidden.length === 0) return document
  // The others' z is left alone: by it they are compared with one another, and it sets off how each of them sways.
  const z = layers[face]!.z
  const moved = hidden.map((layer, i) => ({ ...layer, ...(z !== undefined && { z: z + (i + 1) / (hidden.length + 1) }) }))
  return { ...document, layers: [...layers.slice(0, face + 1).filter(layer => !hidden.includes(layer)), ...moved, ...layers.slice(face + 1)] }
}

/** Whether two layers have any place in common, by their boxes. */
const overlap = (a: Anime25DPlaybackDocument['layers'][number], b: Anime25DPlaybackDocument['layers'][number]) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h

/** What stands in for an eye while an expression lasts; an iris-silly lies on its eye-silly-white. */
const isExpressionEye = ({ role }: { role: string }) => role.startsWith('eye-') || role === 'iris-silly'

/**
 * An eye shut or crossed or in tears stands where the open one does, under the hair that falls over it. A picture may
 * have the lashes alone over the hair, as the ink there shows through it, and the drawings of an expression, put in by
 * the last lash, with them: those go to just over the eye itself, in the order they were in. Where the whole eye lies
 * over the hair they stay, and a document with nothing to move is given back.
 */
export function expressionEyesWithEye<Of extends Pick<Anime25DPlaybackDocument, 'layers'>>(document: Of): Of {
  const { layers } = document
  const hair = layers.findIndex(layer => layer.group === 'head' && layer.role === 'front-hair')
  const eye = layers.findLastIndex(layer => layer.group === 'head' && (layer.role === 'eyewhite' || layer.role === 'irides'))
  if (eye < 0 || eye > hair) return document
  const over = layers.slice(hair).filter(layer => layer.group === 'head' && isExpressionEye(layer))
  // After those that are under the hair already.
  const last = Math.max(eye, layers.slice(0, hair).findLastIndex(layer => layer.group === 'head' && isExpressionEye(layer)))
  if (over.length === 0) return document
  const [from, to] = [layers[last]!.z, layers[last + 1]!.z]
  const moved = over.map((layer, i) => ({ ...layer, ...(from !== undefined && to !== undefined && { z: from + (to - from) * (i + 1) / (over.length + 1) }) }))
  return { ...document, layers: [...layers.slice(0, last + 1), ...moved, ...layers.slice(last + 1).filter(layer => !over.includes(layer))] }
}

function packHead(rig: string, figure: string, out: string, jawAsDrawn: boolean, webp: number | null): void {
  const file = JSON.parse(readFileSync(join(rig, 'manifest.json'), 'utf8')) as { anime25dPlayback?: Anime25DPlaybackDocument }
  const given = file.anime25dPlayback ?? file as Anime25DPlaybackDocument
  readAnime25DPlayback(given)
  const faced = featuresOverFace(given)
  const eyed = expressionEyesWithEye(faced)
  const { document, cast } = castOnFace(eyed)
  const playback = readAnime25DPlayback(document)
  const turning = turnReport(playback)
  if (turning) console.log(turning)
  const moved = (before: Anime25DPlaybackDocument, after: Anime25DPlaybackDocument) => before.layers.filter(layer => !after.layers.includes(layer)).map(layer => layer.name).join(', ')
  if (faced !== given) console.log(`put over the face, which hid them: ${moved(given, faced)}`)
  if (eyed !== faced) console.log(`put with the eye, under the hair: ${moved(faced, eyed)}`)
  if (cast.length > 0) console.log(`cast on the face, and shown nowhere else: ${cast.join(', ')}`)
  const its = readVnextManifest(JSON.parse(readFileSync(join(figure, 'figure.json'), 'utf8')))
  const { parts, atlas } = its
  const picture = parts.find(p => p.role === 'head')?.picture
  if (!picture) throw new Error('the figure has no head to put this one in place of')
  if (!atlas.file.endsWith('.png')) throw new Error('the figure’s atlas is not a PNG: pack it without --webp to align a head to it')
  const back = layersBehind(playback)
  const [own, figures] = [readPng(join(rig, 'atlas.png')), readPng(join(figure, atlas.file))]
  const { place, error } = align(paintedHead(playback, own, new Set(back)), painted(figures, picture, picture.x, picture.y))
  console.log(`scale ${place.scale.toFixed(5)}, x ${place.x.toFixed(2)}, y ${place.y.toFixed(2)}; of ${error.places} places ${Math.round(error.unlike * 100)}% look otherwise, the others are apart by ${error.median.toFixed(2)} px in the middle, ${error.most.toFixed(2)} px at most in 19 of 20`)
  if (error.unlike > UNLIKE || error.median > FAR_APART) throw new Error('the two heads are not of the same picture')
  const pictures = ornamentPictures(its, figures, () => readSurfaces(its, Uint8Array.from(readFileSync(join(figure, its.geometry.file))).buffer))
  const off = pictures.length > 0 ? takeOff(playback, own, place, back, pictures) : null
  for (const line of off?.report ?? []) console.log(line)
  const ink = outlineOf(playback, own)
  const whole = off && off.ornaments.length > 0 ? off.atlas : own
  const alone = headAlone(document, whole)
  console.log(alone
    ? `the head's layers alone: a picture of ${alone.atlas.width} × ${alone.atlas.height}, from ${whole.width} × ${whole.height}`
    : 'the package is kept whole: its picture gets no smaller, or something in it goes by a layer that is not the head\'s')
  mkdirSync(out, { recursive: true })
  const drawn = writePicture(out, 'atlas', alone?.atlas ?? whole, webp)
  const manifest: VnextHeadManifest = { format: VNEXT_HEAD_FORMAT, version: VNEXT_HEAD_VERSION, playback: 'playback.json', atlas: drawn, place, back, ...(ink && { ink }), ...(jawAsDrawn && { jawAsDrawn }), ...(!playback.turnKeyforms && { plainTurn: true }), ...(off && { ornaments: off.ornaments, hidden: off.hidden }) }
  writeFileSync(join(out, 'head.json'), JSON.stringify(readVnextHeadManifest(manifest)))
  writeFileSync(join(out, 'playback.json'), JSON.stringify(alone?.document ?? document))
}

/** Where a vertex of the hand is on its two pictures, and how far it faces the viewer. Round the sides the picture is spread out as the skin goes round. */
function paintedAt(v: Float32Array, o: number, radii: number[][]): [number, number, number] {
  const [nx, ny, nz] = [v[o + 3]!, v[o + 4]!, v[o + 5]!]
  const l = Math.hypot(nx, ny, nz) || 1
  const angle = Math.acos(Math.min(1, Math.abs(nz) / l))
  const across = Math.max(Math.hypot(nx, ny), 1e-4)
  const out = radiusAt(v, o, radii) * (angle - Math.sin(angle)) / across
  return [(v[o]! + nx * out - SHEET[0]) / SHEET[2], 1 - (v[o + 1]! + ny * out - SHEET[1]) / SHEET[3], nz / l]
}

/** How thick the hand is about a vertex: its fingers' own radii, by how far it goes with each. */
function radiusAt(v: Float32Array, o: number, radii: number[][]): number {
  if (v[o + 26] === 20) {
    const t = Math.min(1, Math.max(0, (v[o + 1]! + 120) / -180))
    return 30 + 18 * t * t * (3 - 2 * t)
  }
  let sum = 0
  let shares = 0
  for (let f = 0; f < 5; f++) {
    const share = v[o + 6 + f]!
    const along = v[o + 11 + f * 3]! + v[o + 12 + f * 3]! + v[o + 13 + f * 3]!
    sum += share * (along <= 0 ? 16 : radii[f]![Math.min(3, Math.floor(along))]!)
    shares += share
  }
  return sum / shares
}

/** The middle of the opaque texels' colours, a channel at a time, of one in every 37. */
function middleTone({ rgba }: Pixels): [number, number, number] {
  const channels: number[][] = [[], [], []]
  for (let i = 0; i < rgba.length; i += 4 * 37) {
    if (rgba[i + 3]! > 250) channels.forEach((c, z) => c.push(rgba[i + z]!))
  }
  return channels.map(c => c.sort((a, b) => a - b)[c.length >> 1]!) as [number, number, number]
}

function main(): void {
  const argv = process.argv.slice(2)
  const at = argv.indexOf('--webp')
  const webp = at < 0 ? null : Number(argv[at + 1])
  const [what, from, to, ...rest] = at < 0 ? argv : argv.toSpliced(at, 2)
  const jawAsDrawn = rest[1] === '--jaw-as-drawn'
  if (what === 'head' && from && to && rest.length === (jawAsDrawn ? 2 : 1) && (webp === null || (webp >= 0 && webp <= 100))) {
    const made = resolve(rest[0]!)
    if (existsSync(made)) throw new Error(`${made} already exists`)
    return packHead(resolve(from), resolve(to), made, jawAsDrawn, webp)
  }
  if ((what !== 'figure' && what !== 'hand') || !from || !to || rest.length > 0 || (webp !== null && !(webp >= 0 && webp <= 100))) throw new Error(USAGE)
  const out = resolve(to)
  if (existsSync(out)) throw new Error(`${out} already exists`)
  if (what === 'figure') packFigure(resolve(from), out, webp)
  else packHand(resolve(from), out, webp)
  const names = what === 'figure' ? ['figure.json', 'geometry.bin', 'atlas', 'blood'] : ['hand.json', 'geometry.bin', 'front', 'back']
  let total = 0
  for (const name of names.flatMap(n => n.includes('.') ? [n] : [`${n}.png`, `${n}.webp`])) {
    if (!existsSync(join(out, name))) continue
    const size = statSync(join(out, name)).size
    total += size
    console.log(`${name.padEnd(14)} ${(size / 1024).toFixed(0).padStart(6)} KB`)
  }
  console.log(`${'total'.padEnd(14)} ${(total / 1024).toFixed(0).padStart(6)} KB`)
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main()
