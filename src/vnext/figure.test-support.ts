// A small made-up figure and hand, for tests and scripts/vnext-check-gl.ts: a trunk, a head, two arms with a sleeve
// each, a band, loose ends, a lock of hair, a charm and a hand of six tubes. Every part shows one picture, as large as
// the drawing (madePicture). If asked for, it has legs too, in a skirt or in trousers.

import type { VnextHandManifest, VnextLegs, VnextManifest, VnextMaterial, VnextPart, VnextPicture, VnextSide } from './format'
import { VNEXT_FORMAT, VNEXT_HAND_FORMAT, VNEXT_VERSION } from './format'
import { GeometryWriter } from './geometry'
import { Lens } from './lens'

const RING = 24

export interface MadeFigure { manifest: VnextManifest, geometry: Uint8Array<ArrayBuffer> }
export interface MadeHand { manifest: VnextHandManifest, geometry: Uint8Array<ArrayBuffer> }

/** Everything about the figure that may differ from one to the next. */
export interface Build { height: number, armScale: number, sleeveWidth: number, offsetX: number, legs?: 'skirt' | 'trousers', raised?: boolean, adorned?: boolean, dangling?: boolean }
export const SLIGHT: Build = { height: 1200, armScale: 0.55, sleeveWidth: 1.15, offsetX: 40 }
export const BROAD: Build = { height: 1500, armScale: 0.75, sleeveWidth: 2.4, offsetX: 0 }
export const SKIRTED: Build = { ...SLIGHT, legs: 'skirt' }
/** Its sleeves are cloth all the way round, green inside. */
export const SLEEVED: Build = { ...SLIGHT, sleeveWidth: 1.5, raised: true }
export const TROUSERED: Build = { ...BROAD, legs: 'trousers' }
/** It wears a pin on the side of its head, from which a drop of two pieces hangs, and a clasp on the hair behind. */
export const ADORNED: Build = { ...SLIGHT, adorned: true }

interface Mesh { points: number[], drawn: number[], triangles: number[] }

/** Quads between rows of `columns` vertices, closed round or not. */
function grid(rows: number, columns: number, closed: boolean): number[] {
  const out: number[] = []
  for (let r = 0; r < rows - 1; r++) {
    for (let c = 0; c < (closed ? columns : columns - 1); c++) {
      const a = r * columns + c
      const b = r * columns + (c + 1) % columns
      out.push(a, b, a + columns, b, b + columns, a + columns)
    }
  }
  return out
}

/** How wide the drawing is. */
const WIDTH = 1200

/** The figure's one picture, or what it is with blood on: squares of colour, all of it opaque. */
export function madePicture(manifest: VnextManifest, bloody: boolean): Uint8ClampedArray<ArrayBuffer> {
  const { width, height } = manifest.atlas
  const out = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i++) {
    const square = (Math.floor(i % width / 40) + Math.floor(i / width / 40)) % 2
    out.set(bloody ? [150, 10, 10, 255] : [200 - square * 60, 150, 110 + square * 50, 255], i * 4)
  }
  return out
}

export function madeFigure(build: Build = SLIGHT): MadeFigure {
  const { height, armScale, sleeveWidth, offsetX } = build
  /** The height of the picture, down to the feet of a figure that has them. */
  const whole = build.legs ? Math.round(1.9 * height) : height
  const middle = 600
  const distance = Math.max(2800, height)
  const eyeY = height / 2
  const at = (share: number) => share * height
  const landmarks = { chin: at(0.24), collar: at(0.28), shoulder: at(0.36), armpit: at(0.48), waist: at(0.64) }
  const half = 0.13 * height
  const depth = 0.05 * height
  const shoulder: [number, number, number] = [middle - half - 60 * armScale, -(landmarks.shoulder + 10), 0]
  const elbow: [number, number] = [shoulder[0] - offsetX - 0.14 * 500 * armScale, landmarks.shoulder + 10 + 495 * armScale]
  const wrist: [number, number] = [elbow[0] - 0.12 * 429 * armScale, elbow[1] + 425 * armScale]
  const seen = (z: number) => distance / (distance - z)
  /** Where a figure's point is in the drawing. */
  const draw = (x: number, y: number, z: number): [number, number] => [(x - middle) * seen(z) + middle - offsetX, (-y - eyeY) * seen(z) + eyeY]

  const geometry = new GeometryWriter()
  const parts: VnextPart[] = []
  const picture = (): VnextPicture => ({ x: 0, y: 0, w: WIDTH, h: whole, u: 0, v: 0 })
  const add = (part: Omit<VnextPart, 'positions' | 'drawn' | 'triangles' | 'picture'>, mesh: Mesh) => {
    parts.push({ ...part, positions: geometry.floats(mesh.points, 3), drawn: geometry.floats(mesh.drawn, 3), triangles: geometry.indices(mesh.triangles, 3), picture: picture() })
  }

  /** The front half of a trunk or head: rows down, columns across. */
  const front = (top: number, bottom: number, wide: number, deep: number): Mesh => {
    const mesh: Mesh = { points: [], drawn: [], triangles: grid(12, 13, false) }
    for (let r = 0; r < 12; r++) {
      for (let c = 0; c < 13; c++) {
        const turn = (c / 12 - 0.5) * Math.PI
        const [x, y, z] = [middle + wide * Math.sin(turn), -(top + (bottom - top) * r / 11), deep * Math.cos(turn)]
        mesh.points.push(x, y, z)
        mesh.drawn.push(...draw(x, y, z), 0)
      }
    }
    return mesh
  }
  /** Rings round an arm from one height of the shared arm to another. */
  const round = (side: VnextSide, from: number, to: number, radius: number): Mesh => {
    const rows = Math.round((to - from) / 25) + 1
    const mesh: Mesh = { points: [], drawn: [], triangles: grid(rows, RING, true) }
    for (let r = 0; r < rows; r++) {
      const y = from + (to - from) * r / (rows - 1)
      const [a, b, t] = y < -429 ? [[shoulder[0] - offsetX, -shoulder[1]], elbow, (y + 929) / 500] : [elbow, wrist, (y + 429) / 429]
      for (let i = 0; i < RING; i++) {
        const turn = 2 * Math.PI * i / RING
        const [x, z] = [radius * Math.cos(turn), radius * Math.sin(turn)]
        mesh.points.push(x, y, -z)
        const own = a[0]! + (b[0]! - a[0]!) * t + x * armScale + offsetX
        mesh.drawn.push(...draw(side === 0 ? own : 2 * middle - own, -(a[1]! + (b[1]! - a[1]!) * t), z * armScale), z < 0 ? 1 : 0)
      }
    }
    return mesh
  }

  /** Where the front of a sleeve ends in the drawing, a little above the end of its rings; pictures down to there; and two heights at every column. */
  const edge = Math.round(landmarks.shoulder + 10 + 550 * armScale)
  const down = (y: number): VnextPicture => ({ ...picture(), h: y })
  const heights = (from: number, to: number) => geometry.floats(Array.from({ length: WIDTH }, () => [from, to]).flat(), 2)

  const neck = [0, 1, 2, 3].map((i): [number, number, number] => [landmarks.chin + 5 + i * 10, middle - offsetX - half * 0.4, middle - offsetX + half * 0.4])
  add({ name: 'skin', role: 'body', material: 'skin', bias: 0, neck }, front(landmarks.chin - 10, landmarks.waist, half * 0.94, depth * 0.9))
  add({ name: 'cloth', role: 'trunk', material: 'cloth', bias: 0 }, front(landmarks.waist - 20, build.legs ? landmarks.waist + 10 : height, half, depth))
  for (const side of [0, 1] as const) {
    add({ name: `arm${side}`, role: 'arm', material: 'skin', side, ring: RING, bias: 20, ...(build.raised && { covered: heights(-1000, edge - 20) }) }, round(side, -950, 0, 42))
    parts.push({ name: `hand${side}`, role: 'hand', material: 'hand', side, bias: 20 })
  }
  add({ name: 'band', role: 'band', material: 'band', side: 0, ring: RING, bias: 21 }, round(0, -300, -200, 46))
  add({ name: 'coat', role: 'trunk', material: 'garment', bias: 6 }, front(landmarks.collar, landmarks.waist + 20, half * 1.04, depth * 1.1))
  for (const side of [0, 1] as const) add({ name: `sleeve${side}`, role: 'sleeve', material: 'garment', side, ring: RING, bias: 26, ...(build.raised && { plain: down(edge + 60), back: down(edge + 40), raised: { picture: down(edge), lining: [0, 200, 0] as [number, number, number], edges: heights(edge, edge + 40) } }) }, round(side, -960, -330, 46 * sleeveWidth))
  add({ name: 'head', role: 'head', material: 'head', bias: 0 }, front(0.03 * height, landmarks.chin, half * 0.5, depth))

  const strand = (name: string, material: VnextMaterial, from: 'trunk' | 'head' | 'arm', x: number, top: number, long: number, rows: number, z: number, side?: VnextSide) => {
    const line = Array.from({ length: rows }, (_, i): [number, number, number] => [x, top + long * i / (rows - 1), z])
    const mesh: Mesh = { points: [], drawn: [], triangles: grid(rows, 3, false) }
    for (const [, y] of line) {
      for (const across of [-8, 0, 8]) {
        mesh.points.push(across, 0, 0)
        mesh.drawn.push(x + across, y, 0)
      }
    }
    add({ name, role: 'strand', material, bias: 1, ...(side !== undefined && { side }), strand: { rows, columns: 3, line, from } }, mesh)
  }
  strand('end', 'band', 'trunk', middle - offsetX + 20, landmarks.waist - 40, 200, 16, depth * 1.3)
  strand('tail', 'band', 'arm', wrist[0] + 10, wrist[1] - 20, 120, 16, 12, 0)
  strand('lock', 'lock', 'head', middle - offsetX - half * 0.4, 0.12 * height, 0.3 * height, 20, depth * 1.3)
  const pin: [number, number, number] = [middle, -landmarks.armpit, depth * 1.3]
  const plate: Mesh = { points: [], drawn: [], triangles: grid(2, 2, false) }
  for (const [x, y] of [[-10, 0], [10, 0], [-10, -40], [10, -40]] as const) {
    plate.points.push(pin[0] + x, pin[1] + y, pin[2])
    plate.drawn.push(...draw(pin[0] + x, pin[1] + y, pin[2]), 0)
  }
  add({ name: 'charm', role: 'charm', material: 'ornament', bias: 10, pin }, plate)

  if (build.adorned) {
    /** A closed box round (x, y, z), `piece` told of each of its rows of corners from the top. */
    const box = ([x, y, z]: readonly number[], [wide, high, deep]: readonly number[], piece: readonly [number, number]): Mesh => {
      const mesh: Mesh = { points: [], drawn: [], triangles: [] }
      for (let i = 0; i < 8; i++) {
        const point = [x! + (i & 1 ? wide! : -wide!), y! + (i & 2 ? high! : -high!), z! + (i & 4 ? deep! : -deep!)] as const
        mesh.points.push(...point)
        mesh.drawn.push(...draw(...point), piece[i & 2 ? 0 : 1])
      }
      for (const [a, b, c, d] of [[4, 5, 7, 6], [1, 0, 2, 3], [5, 1, 3, 7], [0, 4, 6, 2], [6, 7, 3, 2], [0, 1, 5, 4]] as const) mesh.triangles.push(a, b, c, a, c, d)
      return mesh
    }
    const turn = 0.6
    const [out, up] = [[Math.sin(turn), 0, Math.cos(turn)], [0, 1, 0]] as [[number, number, number], [number, number, number]]
    const seat = { at: [middle + half * 0.5 * Math.sin(turn), -0.12 * height, depth * Math.cos(turn)] as [number, number, number], out, up }
    const [x, y, z] = seat.at
    const seen = ([left, top]: readonly number[], [right, bottom]: readonly number[]): [number, number, number, number] => [...draw(left!, top!, z), ...draw(right!, bottom!, z)].map(Math.round) as [number, number, number, number]
    add({ name: 'pin', role: 'ornament', material: 'ornament', bias: 0, ornament: { key: 'pin', seat, box: seen([x - 20, y + 20], [x + 20, y - 20]), fine: 1 } }, box([x, y, z + 6], [20, 20, 6], [0, 0]))
    const joints = [0, 30, 60].map((down): [number, number, number] => [x, y - 15 - down, z + 10])
    const pieces = joints.slice(1).map(([a, b, c], i) => box([a, b + 14, c], [8, 13, 4], [i, i]))
    const drop: Mesh = { points: pieces.flatMap(piece => piece.points), drawn: pieces.flatMap(piece => piece.drawn), triangles: pieces.flatMap((piece, i) => piece.triangles.map(v => v + i * 8)) }
    const sides = geometry.floats(drop.drawn.flatMap((v, i) => i % 3 === 0 ? [v, 1] : []), 2)
    const swing = { joints, masses: [1, 2], radii: [6, 6], metre: 1100, solids: [{ on: 'head' as const, at: [middle, -0.13 * height, 0] as [number, number, number], radii: [half * 0.4, 0.1 * height, depth * 0.8] as [number, number, number] }] }
    add({ name: 'drop', role: 'ornament', material: 'ornament', bias: 0, ornament: { key: 'drop', seat, from: 'pin', box: seen([x - 8, y - 16], [x + 8, y - 75]), fine: 1, swing, sides } }, drop)
    const behind = { at: [middle, -0.1 * height, -depth] as [number, number, number], out: [0, 0, -1] as [number, number, number], up }
    add({ name: 'clasp', role: 'ornament', material: 'ornament', bias: 0, ornament: { key: 'clasp', seat: behind, onBackHair: true, box: seen([middle - 15, -0.1 * height + 15], [middle + 15, -0.1 * height - 15]), fine: 1 } }, box([middle, -0.1 * height, -depth - 4], [15, 15, 4], [0, 0]))
  }

  let legs: VnextLegs | undefined
  if (build.legs) {
    const { waist } = landmarks
    const down = (share: number) => waist + share * (whole - waist)
    const crotch = down(0.16)
    const bones = ([-1, 1] as const).map(side => ({
      hip: [middle - offsetX + side * half * 0.45, down(0.1)] as [number, number],
      knee: [middle - offsetX + side * half * 0.5, down(0.52)] as [number, number],
      ankle: [middle - offsetX + side * half * 0.48, down(0.9)] as [number, number],
      widths: [half * 0.42, half * 0.26, half * 0.16] as [number, number, number],
      thigh: [0.42, 0.38, 0.32, 0.26].map(v => v * half),
    }))
    legs = { height: whole, waist, crotch, trousers: build.legs === 'trousers', bones: bones as VnextLegs['bones'] }
    const lens = new Lens({ drawing: { height, offsetX, center: [middle, eyeY], distance }, legs })
    /** Rings from one drawing y down to another, each about `at`'s middle and as wide as it says, seen where they are drawn. */
    const rings = (from: number, to: number, rows: number, at: (y: number) => [middle: number, wide: number, deep: number]): Mesh => {
      const mesh: Mesh = { points: [], drawn: [], triangles: grid(rows, RING, true) }
      for (let r = 0; r < rows; r++) {
        const y = from + (to - from) * r / (rows - 1)
        const [x, wide, deep] = at(y)
        for (let i = 0; i < RING; i++) {
          const turn = 2 * Math.PI * i / RING
          const [across, z] = [x + wide * Math.cos(turn), deep * Math.sin(turn)]
          mesh.points.push(...lens.place(across + offsetX, y, z), z)
          mesh.drawn.push(across, y, z < -1e-9 ? 1 : 0)
        }
      }
      return mesh
    }
    const between = (a: readonly number[], b: readonly number[], y: number) => a[0]! + (b[0]! - a[0]!) * (y - a[1]!) / (b[1]! - a[1]!)
    const skirted = build.legs === 'skirt'
    add({ name: 'pelvis', role: 'pelvis', material: 'cloth', ring: RING, bias: skirted ? -130 : 0 }, rings(waist, crotch, 8, () => [middle - offsetX, half * 0.88, depth * 0.8]))
    for (const side of [0, 1] as const) {
      const { hip, knee, ankle, widths: [atHip, atKnee, atAnkle] } = bones[side]!
      add({ name: `leg${side}`, role: 'leg', material: skirted ? 'skin' : 'cloth', side, ring: RING, bias: 0 }, rings(hip[1] + 5, ankle[1] + 5, 40, (y) => {
        const upper = y < knee[1]
        const wide = upper ? between([atHip, hip[1]], [atKnee, knee[1]], y) : between([atKnee, knee[1]], [atAnkle, ankle[1]], y)
        return [upper ? between(hip, knee, y) : between(knee, ankle, y), wide, wide]
      }))
      add({ name: `foot${side}`, role: 'foot', material: 'garment', side, ring: RING, bias: 6 }, rings(ankle[1] - 20, whole - 10, 8, () => [ankle[0], atAnkle * 1.3, atAnkle * 1.6]))
    }
    if (build.dangling) {
      for (const [side, from, up] of [[0, 'foot', 10], [1, 'foot', 10], [1, 'leg', 120]] as const) {
        const { ankle } = bones[side]!
        const away = side === 0 ? -1 : 1
        const mesh: Mesh = { points: [], drawn: [], triangles: grid(2, 2, false) }
        const at = (x: number, y: number) => [ankle[0] + away * half * 0.22 + x, ankle[1] - up + y] as const
        for (const [x, y] of [[-6, 0], [6, 0], [-6, 60], [6, 60]] as const) {
          const [across, down] = at(x, y)
          mesh.points.push(...lens.place(across + offsetX, down, 4), 4)
          mesh.drawn.push(across, down, 0)
        }
        const [x, y] = at(0, 0)
        add({ name: `${from}${side}star`, role: 'charm', material: 'ornament', side, from, bias: 10, pin: [...lens.place(x + offsetX, y, 4), 4] }, mesh)
      }
    }
    if (skirted) {
      const hem = down(0.42)
      add({ name: 'skirt', role: 'skirt', material: 'cloth', ring: RING, bias: 0, plain: picture(), hem: geometry.floats(Array.from({ length: WIDTH }).fill(hem) as number[], 1), hemEven: 40 }, rings(waist - 5, hem, 24, y => [middle - offsetX, half * between([1, waist], [1.4, hem], y), depth * between([1, waist], [2.4, hem], y)]))
    }
  }

  const bytes = geometry.bytes()
  const arm = { shoulder, elbow, wrist, scale: armScale, width: 84 * armScale, opening: [[shoulder[0] - offsetX + 30 * armScale, landmarks.shoulder - 10], [shoulder[0] - offsetX + 40 * armScale, landmarks.armpit]] as [number, number][], hang: 50, lean: [3, 2] as [number, number], hand: { length: 1.1, wrist: 0.95, breadth: 1, tone: [220, 180, 160] as [number, number, number], wristTone: [215, 175, 155] as [number, number, number] } }
  const outline = (wide: number, deep: number, from: number, to: number) => [from, to].map((y): [number, number, number, number] => [y, middle - offsetX - wide, middle - offsetX + wide, deep])
  return {
    manifest: {
      format: VNEXT_FORMAT,
      version: VNEXT_VERSION,
      drawing: { height, offsetX, center: [middle, eyeY], distance },
      landmarks,
      outline: { trunk: outline(half, depth, landmarks.chin, landmarks.waist), lower: outline(half, depth, landmarks.waist, height) },
      arms: [arm, structuredClone(arm)],
      ...(legs && { legs }),
      geometry: { file: 'geometry.bin', bytes: bytes.length },
      atlas: { file: 'atlas.png', width: WIDTH, height: whole },
      blood: { file: 'blood.png', width: WIDTH, height: whole },
      parts,
    },
    geometry: bytes,
  }
}

/** A palm and five straight fingers, each a tube of eight sides. */
export function madeHand(): MadeHand {
  const joints = [-30, -10, 10, 30, 50].map((x, f): [number, number, number][] => f < 4
    ? [[x * -1, 110, 0], [x * -1, 180, 0], [x * -1, 225, 0], [x * -1, 265, 0]]
    : [[45, 20, 5], [65, 75, 5], [80, 120, 5], [95, 160, 5]])
  const [points, weights, painted, triangles]: number[][] = [[], [], [], []]
  const tube = (rows: { at: readonly number[], wide: number, weights: number[] }[], flat: number) => {
    const first = points!.length / 3
    for (const row of rows) {
      for (let i = 0; i < 8; i++) {
        const turn = 2 * Math.PI * i / 8
        const [x, z] = [Math.cos(turn), Math.sin(turn)]
        points!.push(row.at[0]! + x * row.wide, row.at[1]!, row.at[2]! - z * row.wide * flat)
        weights!.push(...row.weights)
        painted!.push(0.5, 0.5, -z)
      }
    }
    triangles!.push(...grid(rows.length, 8, true).map(i => i + first))
  }
  const share = (finger: number, bent: [number, number, number]) => Array.from({ length: 20 }, (_, i) => i < 5 ? Number(i === finger) : i >= 5 + finger * 3 && i < 8 + finger * 3 ? bent[i - 5 - finger * 3]! : 0)
  tube([-60, -20, 20, 60, 110].map(y => ({ at: [0, y, 0], wide: 42, weights: share(1, [0, 0, 0]) })), 0.4)
  joints.forEach((finger, f) => {
    const between = (a: number, b: number) => finger[a]!.map((v, z) => (v + finger[b]![z]!) / 2)
    tube([
      { at: finger[0]!, wide: 9, weights: share(f, [0.5, 0, 0]) },
      { at: between(0, 1), wide: 9, weights: share(f, [1, 0, 0]) },
      { at: between(1, 2), wide: 8, weights: share(f, [1, 1, 0]) },
      { at: finger[3]!, wide: 7, weights: share(f, [1, 1, 1]) },
    ], 1)
  })
  const geometry = new GeometryWriter()
  const accessors = { positions: geometry.floats(points!, 3), weights: geometry.floats(weights!, 20), painted: geometry.floats(painted!, 3), triangles: geometry.indices(triangles!, 3) }
  const bytes = geometry.bytes()
  return { manifest: { format: VNEXT_HAND_FORMAT, version: VNEXT_VERSION, joints, tone: [200, 160, 140], ...accessors, geometry: { file: 'geometry.bin', bytes: bytes.length }, front: 'front.png', back: 'back.png' }, geometry: bytes }
}
