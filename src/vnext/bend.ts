// A painted head drawn from one side is bent to be seen from a little beside that: a grid over its picture tells, for some
// turns, which place of the picture is seen at each of its points, and between two of them it is told by both.

import { VnextPackageError } from './format'
import { clamp } from './math'

/** What a head package has of it (docs/vnext-format.md). */
export interface VnextHeadBend {
  /** Points of the grid, across and down, at least two each way. */
  columns: number
  rows: number
  /** The part of the package's canvas its first and last points are at the corners of. */
  x: number
  y: number
  w: number
  h: number
  /** The turns it tells of, in degrees to the picture's right, in order, at least one. */
  yaws: number[]
  /** For each of those the grid a row after another: how far right and down of a point what is seen there was drawn, in sixteenths of a unit of the canvas; base64 of whole numbers of 16 bits, the low byte first. */
  by: string
  /** Where the head then has each of its ornaments, by its key: for each turn how far right and down each of its points is of where the front has it, in units of the canvas; null where it has gone behind the head. */
  held?: Record<string, ([number, number][] | null)[]>
  /** Those of them that hang behind the head from this side. */
  behind?: string[]
}

/** The grid at one turn: how far to go from each point to where it was drawn, two numbers to a point. */
export interface Bent {
  columns: number
  rows: number
  x: number
  y: number
  w: number
  h: number
  by: Float32Array
  /** The furthest it goes, either way. */
  most: number
}

const MOST_POINTS = 128
const MOST_YAWS = 64
const FINE = 16

export function readVnextHeadBend(value: unknown, field: string): VnextHeadBend {
  const b = (value ?? {}) as Partial<VnextHeadBend>
  const whole = (n: unknown) => Number.isInteger(n) && (n as number) >= 2 && (n as number) <= MOST_POINTS
  const wrong = !whole(b.columns) || !whole(b.rows)
    || ![b.x, b.y, b.w, b.h].every(n => Number.isFinite(n) && Math.abs(n!) <= 1e6) || !(b.w! > 0) || !(b.h! > 0)
    || !Array.isArray(b.yaws) || b.yaws.length < 1 || b.yaws.length > MOST_YAWS || !b.yaws.every((yaw, i) => Number.isFinite(yaw) && (i === 0 || yaw > b.yaws![i - 1]!))
    || typeof b.by !== 'string' || !/^[A-Z\d+/]*={0,2}$/i.test(b.by) || b.by.length !== Math.ceil(b.columns! * b.rows! * b.yaws.length * 4 / 3) * 4
    || atob(b.by).length !== b.columns! * b.rows! * b.yaws.length * 4
  const places = (at: unknown) => at === null || (Array.isArray(at) && at.length > 0 && at.every(by => Array.isArray(by) && by.length === 2 && by.every(Number.isFinite)))
  const held = b.held === undefined || (typeof b.held === 'object' && b.held !== null
    && Object.values(b.held).every(turns => Array.isArray(turns) && turns.length === b.yaws?.length && turns.every(places) && new Set(turns.flatMap(at => at?.length ?? [])).size < 2))
  const behind = b.behind === undefined || (Array.isArray(b.behind) && b.behind.every(key => typeof key === 'string'))
  if (wrong || !held || !behind) throw new VnextPackageError(field, 'This head package has a malformed bend')
  return value as VnextHeadBend
}

export class HeadBend {
  private readonly keys: Float32Array
  private readonly bent: Bent

  constructor(private readonly of: VnextHeadBend) {
    const bytes = Uint8Array.from(atob(of.by), character => character.charCodeAt(0))
    const view = new DataView(bytes.buffer)
    this.keys = Float32Array.from({ length: bytes.length / 2 }, (_, i) => view.getInt16(i * 2, true) / FINE)
    const { columns, rows, x, y, w, h } = of
    this.bent = { columns, rows, x, y, w, h, by: new Float32Array(columns * rows * 2), most: 0 }
  }

  /** The two of its turns that `yaw` is between, and how far from the one to the other. */
  private between(yaw: number): [number, number, number] {
    const { yaws } = this.of
    let last = 1
    while (last < yaws.length - 1 && yaws[last]! < yaw) last++
    last = Math.min(last, yaws.length - 1)
    const before = Math.max(0, last - 1)
    const [from, to] = [yaws[before]!, yaws[last]!]
    return [before, last, to > from ? clamp((yaw - from) / (to - from), 0, 1) : 0]
  }

  hangsBehind(key: string): boolean {
    return this.of.behind?.includes(key) ?? false
  }

  /** How far the points of an ornament are from where the front has them, in units of the canvas; null for one behind the head, and for one it tells nothing of. */
  heldAt(key: string, yaw: number): [number, number][] | null {
    const turns = this.of.held?.[key]
    const [before, last, share] = this.between(yaw)
    const [a, b] = [turns?.[before], turns?.[last]]
    return a && b ? a.map((by, k) => [0, 1].map(i => by[i]! * (1 - share) + b[k]![i]! * share) as [number, number]) : null
  }

  /** The grid with the head turned by `yaw` degrees, no further than the turns it tells of; the same object each time. */
  at(yaw: number): Bent {
    const { keys, bent } = this
    const { by } = bent
    const [before, last, share] = this.between(yaw)
    const [a, b] = [before * by.length, last * by.length]
    let most = 0
    for (let i = 0; i < by.length; i++) {
      by[i] = keys[a + i]! * (1 - share) + keys[b + i]! * share
      most = Math.max(most, Math.abs(by[i]!))
    }
    bent.most = most
    return bent
  }
}

/** How far from a point of the canvas what is seen there was drawn. */
export function bentAt({ columns, rows, x, y, w, h, by }: Readonly<Bent>, px: number, py: number): [number, number] {
  const u = clamp((px - x) / w, 0, 1) * (columns - 1)
  const v = clamp((py - y) / h, 0, 1) * (rows - 1)
  const [i, j] = [Math.min(columns - 2, Math.floor(u)), Math.min(rows - 2, Math.floor(v))]
  const [s, t] = [u - i, v - j]
  const at = (k: 0 | 1) => {
    const o = (j * columns + i) * 2 + k
    return (by[o]! * (1 - s) + by[o + 2]! * s) * (1 - t) + (by[o + columns * 2]! * (1 - s) + by[o + columns * 2 + 2]! * s) * t
  }
  return [at(0), at(1)]
}
