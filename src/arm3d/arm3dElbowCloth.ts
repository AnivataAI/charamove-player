// The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the forearm's sleeve, short of its cuff.
import type { Arm3DPose, Arm3DShape } from './arm3dMotion'
import { arm3DBareFromElbow, sleeveAside, sleeveRadius } from './arm3dMesh'

/** How far up the forearm (elbow 0, wrist 1) the elbow's undrawn cloth is taken from, first to last. */
const ELBOW_FROM = [0.45, 0.3, 0.6] as const
// The sleeve's rows looked at, a step apart, from a little up the upper arm's side of the elbow; and across each.
const STEP = 0.01
const ELBOW_ROWS = 10
const ACROSS = 7
// The cuff's own colour is that of the rows this far short of the sleeve's end (its mouth's shaded lining left out, and what
// lies past it: the arm's skin).
const CUFF_ROWS = [0.15, 0.03] as const
// A cuff no further off the elbow's cloth than this (the three channels, 0–255, taken together as a distance) is the same cloth.
const APART = 60
// How much of a row may look like the cuff and be the sleeve still (a fold's light, a stitch).
const STRAY = 0.1
// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a row is.
const LINE = 6
const MOSTLY = 0.5
// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
const LONGEST = 0.5
// Its edge runs aslant, over this many rows at most (what goes on past them is the sleeve's: a fold's light along it), and
// its outline is short of it.
const ASLANT = 8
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
  const end = shape.cuff - CUFF_ROWS[1]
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
  const cuffRow = Math.ceil((shape.cuff - CUFF_ROWS[0]) / STEP - 1e-6) + ELBOW_ROWS
  const elbow = mean(rows.slice(0, 2 * ELBOW_ROWS + 1))
  const cuff = mean(rows.slice(Math.max(0, cuffRow)))
  if (!elbow || !cuff || apart(cuff, elbow, 0) < APART * APART) return end
  // (The cuff's colours at the elbow too: a pattern, no cuff to stop at.)
  if (cuffShare(rows.slice(0, 2 * ELBOW_ROWS + 1).flat(), elbow, cuff) > 2 * STRAY) return end
  let from = Math.max(0, cuffRow)
  for (let i = from - 1; i >= 0 && from - i <= LINE + 1; i -= 1) {
    if (cuffShare(rows[i], elbow, cuff) > MOSTLY) from = i
  }
  for (let n = 0; n < ASLANT && from > 0 && cuffShare(rows[from - 1], elbow, cuff) > STRAY; n += 1) from -= 1
  const start = (from - ELBOW_ROWS) * STEP
  return shape.cuff - start > LONGEST ? end : start - SHORT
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

/** The mean colour of `rows`; none with too little drawn there to say. */
function mean(rows: number[][]): [number, number, number] | null {
  const sum: [number, number, number] = [0, 0, 0]
  let n = 0
  for (const row of rows) {
    for (let k = 0; k < row.length; k += 3) {
      sum[0] += row[k]
      sum[1] += row[k + 1]
      sum[2] += row[k + 2]
      n += 1
    }
  }
  return n < 20 ? null : [sum[0] / n, sum[1] / n, sum[2] / n]
}

/** How far the colour at `at` of `a` and `b` are apart, squared. */
function apart(a: readonly number[], b: readonly number[], at: number): number {
  return (a[at] - b[0]) * (a[at] - b[0]) + (a[at + 1] - b[1]) * (a[at + 1] - b[1]) + (a[at + 2] - b[2]) * (a[at + 2] - b[2])
}

/** How much of `row` is nearer the cuff's colour than the elbow's (nothing drawn there: all, as the row past it). */
function cuffShare(row: number[], elbow: [number, number, number], cuff: [number, number, number]): number {
  if (row.length === 0) return 1
  let n = 0
  for (let k = 0; k < row.length; k += 3) n += apart(row, cuff, k) < apart(row, elbow, k) ? 1 : 0
  return n / (row.length / 3)
}
