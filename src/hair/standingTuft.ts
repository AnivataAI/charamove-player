/**
 * A tuft that stands up off the head and bows over (an ahoge). It does not hang from its root like other hair: it is held
 * there, its bow is what sways, and its end lies on the hair beside it and hardly moves. So the bow is a weight on a
 * spring, carried by the head: it comes after the head as that sets off, goes past as that stops, and rocks till it is still.
 */

export interface StandingTuft {
  /** How far its bow is from where the head holds it, in canvas pixels, and how fast that changes. */
  x: number
  y: number
  vx: number
  vy: number
  /** Where the head held it last. */
  heldX: number
  heldY: number
  heldVX: number
  heldVY: number
  settled: boolean
  /** The furthest the bow is ever drawn from there. */
  most: number
}

/** A point of the tuft on the canvas, and what share of its sway it has there. */
export type TuftPoint = [x: number, y: number, share: number]

/** How fast it rocks, rad/s, and how soon that dies down: some three times to and fro. */
const OMEGA = 10.5
const DAMPING = 0.14
/** How many times as hard as it would by its weight alone the head's going throws it: so little hair is to be seen to sway. */
const THROWN = 1.5
/** The furthest it sways, in heights of the face. */
const MOST = 0.085
/** How far each unit of wind holds it aside, in face-scale pixels. */
const WIND_SWAY = 2.6
/** How near a point of the tuft a vertex is that goes by it, in heights of the face. */
const NEAR = 0.03
const LONGEST_STEP = 1 / 240
const LONGEST = 0.05
/** Held somewhere else at once, further than this many times the most it sways: it was put there. */
const PUT = 6

export function bindStandingTuft(faceHeight: number): StandingTuft {
  return { x: 0, y: 0, vx: 0, vy: 0, heldX: 0, heldY: 0, heldVX: 0, heldVY: 0, settled: false, most: MOST * faceHeight }
}

/** What share of the sway each vertex has: that of the tuft's points about it. */
export function tuftShares(rest: Float32Array, points: readonly TuftPoint[], faceHeight: number): Float32Array {
  const near = NEAR * faceHeight
  return Float32Array.from({ length: rest.length / 2 }, (_, v) => {
    const away = points.map(([x, y]) => Math.hypot(rest[v * 2]! - x, rest[v * 2 + 1]! - y))
    const nearest = Math.min(...away)
    let sum = 0
    let total = 0
    points.forEach(([, , share], i) => {
      const weight = Math.exp(-((away[i]! - nearest) * (away[i]! + nearest)) / (near * near))
      sum += weight * share
      total += weight
    })
    return total > 0 ? sum / total : 0
  })
}

/** Goes on by `elapsed` seconds, the head by then holding it at `heldX`, `heldY`. */
export function stepStandingTuft(tuft: StandingTuft, heldX: number, heldY: number, wind: number, faceScale: number, elapsed: number): void {
  if (!Number.isFinite(heldX) || !Number.isFinite(heldY)) return
  if (!tuft.settled || Math.hypot(heldX - tuft.heldX, heldY - tuft.heldY) > tuft.most * PUT) {
    Object.assign(tuft, { x: 0, y: 0, vx: 0, vy: 0, heldX, heldY, heldVX: 0, heldVY: 0, settled: true })
    return
  }
  if (!(elapsed > 0)) return
  const seconds = Math.min(elapsed, LONGEST)
  const [toVX, toVY] = [(heldX - tuft.heldX) / seconds, (heldY - tuft.heldY) / seconds]
  // As the head's own speed changes over the frame, the bow is left behind by it.
  const [pushX, pushY] = [THROWN * (toVX - tuft.heldVX) / seconds, THROWN * (toVY - tuft.heldVY) / seconds]
  const blown = wind * WIND_SWAY * faceScale
  const steps = Math.ceil(seconds / LONGEST_STEP)
  const h = seconds / steps
  for (let step = 0; step < steps; step++) {
    tuft.vx += (OMEGA * OMEGA * (blown - tuft.x) - 2 * DAMPING * OMEGA * tuft.vx - pushX) * h
    tuft.vy += (-OMEGA * OMEGA * tuft.y - 2 * DAMPING * OMEGA * tuft.vy - pushY) * h
    tuft.x += tuft.vx * h
    tuft.y += tuft.vy * h
  }
  Object.assign(tuft, { heldX, heldY, heldVX: toVX, heldVY: toVY })
  if (![tuft.x, tuft.y, tuft.vx, tuft.vy].every(Number.isFinite)) tuft.settled = false
}

/** How far the bow is drawn from where it is held: nearly as far as it is, but never past the most. */
export function tuftSway({ x, y, most }: Readonly<StandingTuft>, out: { x: number, y: number }): { x: number, y: number } {
  const far = Math.hypot(x, y)
  const share = far > 1e-9 ? most * Math.tanh(far / most) / far : 1
  out.x = x * share
  out.y = y * share
  return out
}
