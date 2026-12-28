// The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the forearm's sleeve, short of its cuff.
import type { Arm3DPose, Arm3DShape } from './arm3dMotion'
import { arm3DBareFromElbow, sleeveAside, sleeveRadius } from './arm3dMesh'

/** How far up the forearm (elbow 0, wrist 1) the elbow's undrawn cloth is taken from, first to last. */
const ELBOW_FROM = [0.45, 0.3, 0.6] as const
// The sleeve's rows looked at, a step apart, from a little up the upper arm's side of the elbow; and across each.
const STEP = 0.01
const ELBOW_ROWS = 10
const ACROSS = 7
// Short of the sleeve's end by this much: its mouth's shaded lining, and past it the arm's skin.
const MOUTH = 0.03
// Colours are counted in boxes this wide (0–255), each shared between the boxes nearest it.
const BOX = 20
// What of either side of a cuff's edge must be drawn, at the least: two rows of it, near enough.
const FEWEST = 20
// How well the sleeve's colours to one side of an edge must tell from those to the other (0 not at all, 1 wholly) for it to
// be a cuff's: less is the folds and the print of one cloth.
const TOLD = 0.15
// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
const LONGEST = 0.5
// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a row is.
const LINE = 6
const MOSTLY = 0.5
// A cuff's edge runs aslant, over this many rows at most, down to where no more of a row than this
// is the cuff's (what goes on past them is the sleeve's: a fold's light along it); and its outline is short of it.
const ASLANT = 8
const STRAY = 0.1
const SHORT = 0.02

/** Where a bust's elbow takes the cloth its picture does not show: how far off each piece reads it (the picture's pixels), and the line none is read past (`x * upTo[0] + y * upTo[1] <= upTo[2]`). */
export interface Arm3DElbowCloth { shifts: Array<[number, number]>; upTo?: [number, number, number] }

/**
 * How far along the forearm (elbow 0, wrist 1) its sleeve is the cloth it is at the elbow: to where a cuff of another
 * colour begins, or with none to its end (Infinity for an elbow drawn bare: its skin goes on to the wrist). Read off `arm`, the
 * gesture's arm alone (straight RGBA, `width` × `height`), where `toArm` puts the picture's points.
 */
export function arm3DPlainSleeve(arm: Uint8ClampedArray, width: number, height: number, shape: Arm3DShape, pose: Arm3DPose, toArm: (x: number, y: number) => [number, number]): number {
  if (shape.shortSleeve !== undefined || arm3DBareFromElbow(shape)) return Infinity
  const fx = pose.w[0] - pose.e[0]
  const fy = pose.w[1] - pose.e[1]
  const seen = Math.hypot(fx, fy)
  if (seen < 1e-6) return Infinity
  const drawn = shape.drawnRadius ? { ...shape, radius: shape.drawnRadius } : shape
  const end = shape.cuff - MOUTH
  const rows: number[][] = []
  const last = Math.floor(end / STEP + 1e-6)
  for (let i = -ELBOW_ROWS; i <= last; i += 1) {
    const t = i * STEP
    const v = 0.5 + 0.5 * Math.min(1, Math.max(0, t) / shape.cuff)
    const r = sleeveRadius(drawn, v)
    const [ax, ay] = sleeveAside(drawn, pose, v, 0)
    const row: number[] = []
    for (let j = -ACROSS; j <= ACROSS; j += 1) {
      const off = 0.1 * j * r
      const [x, y] = toArm(pose.e[0] + fx * t + ax - fy / seen * off, pose.e[1] + fy * t + ay + fx / seen * off)
      const px = Math.floor(x)
      const py = Math.floor(y)
      if (px < 0 || py < 0 || px >= width || py >= height) continue
      const o = (py * width + px) * 4
      if (arm[o + 3] >= 128) row.push(arm[o], arm[o + 1], arm[o + 2])
    }
    rows.push(row)
  }
  const from = cuffFrom(rows, Math.ceil((shape.cuff - LONGEST) / STEP - 1e-6) + ELBOW_ROWS)
  return from === null ? end : (from - ELBOW_ROWS) * STEP - SHORT
}

/**
 * The row of `rows` (the elbow's first) a cuff begins at: where the colours below and those above tell best from each other,
 * whatever they are, a narrow trim's as a wide cuff's, of the places from `least` up; then down its lines and its slant.
 * Null with no such place.
 */
function cuffFrom(rows: number[][], least: number): number | null {
  const { shares, boxes } = boxed(rows)
  const all = new Float64Array(boxes)
  for (const [box, share] of shares.flat()) all[box] += share
  const total = count(rows)
  const whole = known(all, total)
  const below = new Float64Array(boxes)
  let found: number | null = null
  let best = 0
  let under = 0
  for (let from = 1; from < rows.length; from += 1) {
    for (const [box, share] of shares[from - 1]) below[box] += share
    under += rows[from - 1].length / 3
    const over = total - under
    if (from < least || under < FEWEST || over < FEWEST) continue
    // (What is known of a colour by the side it is on, of what there is to know: the sides' information.)
    const gain = known(below, under) + known(all.map((share, box) => Math.max(0, share - below[box])), over) - whole
    const told = gain / -(under * Math.log(under / total) + over * Math.log(over / total))
    // (As good as the best is the lower one's, whichever way its last digit fell.)
    if (told < TOLD || gain * told <= best * (1 + 1e-9)) continue
    const edge = edgeFrom(from, least, (row) => {
      let n = 0
      let sum = 0
      for (const [box, share] of shares[row]) {
        sum += share
        if ((all[box] - below[box]) * under > below[box] * over) n += share
      }
      return sum === 0 ? 0 : n / sum
    })
    if (edge === null) continue
    best = gain * told
    found = edge
  }
  return found
}

/** Where the cuff that tells best from row `from` begins, `cuffs` how much of a row is likelier its than the sleeve's; null when it is none. */
function edgeFrom(from: number, least: number, cuffs: (row: number) => number): number | null {
  let edge = from
  for (let i = from - 1; i >= Math.max(0, least) && edge - i <= LINE + 1; i -= 1) {
    if (cuffs(i) > MOSTLY) edge = i
  }
  for (let n = 0; n < ASLANT && edge > 0 && cuffs(edge - 1) > STRAY; n += 1) edge -= 1
  // (The cuff's still, past all that: no edge of it, but shade going on down the sleeve.)
  return edge > 0 && cuffs(edge - 1) > MOSTLY ? null : edge
}

/** Where the elbow's cloth is taken from: as far up the forearm as `ELBOW_FROM` says, nearer where the sleeve is its own cloth only to `plain`. */
export function arm3DElbowCloth(shape: Arm3DShape, pose: Arm3DPose, plain: number): Arm3DElbowCloth {
  const fx = pose.w[0] - pose.e[0]
  const fy = pose.w[1] - pose.e[1]
  const seen = Math.max(1e-6, Math.hypot(fx, fy))
  // All of the elbow, as wide as it is, taken from short of there: the folds in one piece.
  const whole = Math.max(0, plain - sleeveRadius(shape, 0.5) / seen)
  const from = whole < ELBOW_FROM[0] ? [whole, ...ELBOW_FROM] : ELBOW_FROM
  return {
    shifts: from.map((along) => {
      const [ax, ay] = sleeveAside(shape, pose, 0.5 + 0.5 * Math.min(1, along / Math.max(1e-6, shape.cuff)), 0)
      return [fx * along + ax, fy * along + ay]
    }),
    ...(plain === Infinity ? {} : { upTo: [fx / seen, fy / seen, (pose.e[0] * fx + pose.e[1] * fy) / seen + plain * seen] as [number, number, number] }),
  }
}

/** How many colours `rows` hold. */
function count(rows: number[][]): number {
  return rows.reduce((n, row) => n + row.length / 3, 0)
}

/** Each row's colours as shares of the boxes they lie in (every colour one, shared between the eight nearest it), and how many boxes there are. */
function boxed(rows: number[][]): { shares: Array<Array<[number, number]>>, boxes: number } {
  const side = Math.ceil(256 / BOX) + 1
  const found = new Map<number, number>()
  const shares = rows.map((row) => {
    const held: Array<[number, number]> = []
    for (let k = 0; k < row.length; k += 3) {
      for (let corner = 0; corner < 8; corner += 1) {
        let share = 1
        let key = 0
        for (let c = 0; c < 3; c += 1) {
          const v = row[k + c] / BOX
          const low = Math.floor(v)
          const high = (corner >> c) & 1
          share *= high ? v - low : 1 - (v - low)
          key = key * side + low + high
        }
        if (share <= 0) continue
        let box = found.get(key)
        if (box === undefined) found.set(key, box = found.size)
        held.push([box, share])
      }
    }
    return held
  })
  return { shares, boxes: found.size }
}

/** The sum over the boxes of share · ln(share / n), `n` colours in all: 0 with all in one box, the less the more they are spread. */
function known(shares: Float64Array, n: number): number {
  let sum = 0
  for (const share of shares) sum += share > 0 ? share * Math.log(share / n) : 0
  return sum
}
