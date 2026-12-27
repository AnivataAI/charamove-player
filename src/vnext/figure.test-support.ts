// A small made-up figure and hand, for tests and scripts/vnext-check-gl.ts: a trunk, a head, two arms with a sleeve
// each, a band, loose ends, a lock of hair, a charm and a hand of six tubes. Every part shows one picture, as large as
// the drawing (madePicture).

import type { VnextHandManifest, VnextManifest, VnextMaterial, VnextPart, VnextPicture, VnextSide } from './format'
import { VNEXT_FORMAT, VNEXT_HAND_FORMAT, VNEXT_VERSION } from './format'
import { GeometryWriter } from './geometry'

const RING = 24

export interface MadeFigure { manifest: VnextManifest, geometry: Uint8Array<ArrayBuffer> }
export interface MadeHand { manifest: VnextHandManifest, geometry: Uint8Array<ArrayBuffer> }

/** Everything about the figure that may differ from one to the next. */
export interface Build { height: number, armScale: number, sleeveWidth: number, offsetX: number }
export const SLIGHT: Build = { height: 1200, armScale: 0.55, sleeveWidth: 1.15, offsetX: 40 }
export const BROAD: Build = { height: 1500, armScale: 0.75, sleeveWidth: 2.4, offsetX: 0 }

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
  const picture = (): VnextPicture => ({ x: 0, y: 0, w: WIDTH, h: height, u: 0, v: 0 })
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

  const neck = [0, 1, 2, 3].map((i): [number, number, number] => [landmarks.chin + 5 + i * 10, middle - offsetX - half * 0.4, middle - offsetX + half * 0.4])
  add({ name: 'skin', role: 'body', material: 'skin', bias: 0, neck }, front(landmarks.chin - 10, landmarks.waist, half * 0.94, depth * 0.9))
  add({ name: 'cloth', role: 'trunk', material: 'cloth', bias: 0 }, front(landmarks.waist - 20, height, half, depth))
  for (const side of [0, 1] as const) {
    add({ name: `arm${side}`, role: 'arm', material: 'skin', side, ring: RING, bias: 20 }, round(side, -950, 0, 42))
    parts.push({ name: `hand${side}`, role: 'hand', material: 'hand', side, bias: 20 })
  }
  add({ name: 'band', role: 'band', material: 'band', side: 0, ring: RING, bias: 21 }, round(0, -300, -200, 46))
  add({ name: 'coat', role: 'trunk', material: 'garment', bias: 6 }, front(landmarks.collar, landmarks.waist + 20, half * 1.04, depth * 1.1))
  for (const side of [0, 1] as const) add({ name: `sleeve${side}`, role: 'sleeve', material: 'garment', side, ring: RING, bias: 26 }, round(side, -960, -330, 46 * sleeveWidth))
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
      geometry: { file: 'geometry.bin', bytes: bytes.length },
      atlas: { file: 'atlas.png', width: WIDTH, height },
      blood: { file: 'blood.png', width: WIDTH, height },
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
