import { bodyLeanShare } from '../head/poseScale'
import { hairHangRate, tiltThrowShare } from './hairPhysics'

/** Heights the hang is worked out at, from where it starts down to the layer's lowest hair. */
const HANG_STEPS = 32
/** The share of a head tilt that the lowest hair still takes. */
const HAIR_DRAPE_ROLL_FLOOR = 0.2
/** How much of its tilt rear hair hanging free gives up: a bob nearly all, hair down the back less (it rests on her). */
const REAR_SHORT = 0.96
const REAR_LONG = 0.57
/** Rear hair is a bob down to this many face heights below the top of the face, and long from there on by the second. */
const REAR_LONG_FROM = 1.2
const REAR_LONG_OVER = 0.8
/** How many times sooner hair down the back comes to hang: that slowly, it would go round with the head and show its inside. */
const REAR_LONG_SOONER = 5
/** Front hair at the lower lid, all of it alike: more, and it is drawn over the eyes. */
const BROW = 0.135
/** Front hair hanging free below the lid, and how far below it, in face heights, a lock must reach to hang so. */
const SIDE_LOCK = 0.95
const SIDE_LOCK_FROM = 0.02
const SIDE_LOCK_OVER = 0.2
/** Hair hangs free from this share of the way down from where it starts to its lowest, or from the chin if that is higher. */
const FREE_AT = 0.45
/**
 * What each gives back at a full turn away from the side the head is tilted to, where the far eye lies against hair
 * that would fall over it. Turned the other way it gives nothing back, so that a tilted head turning from side to side
 * has its hair go one way all along, not in and out again as it passes the front.
 */
const BROW_TURNED = 0.85
/** The fringe gives back all of that by this share of a full turn: the far eye is under it by then. */
const BROW_TURNED_AT = 0.5
const SIDE_LOCK_TURNED = 0.2
const REAR_TURNED = 0.35
/**
 * How far short back hair may go behind the face as it hangs, as a share of what is drawn of it beside the face:
 * hanging from a far tilt it would all go, a tail or a braid with it, and leave the hidden side of the hair bare across
 * the neck. Long hair, which hangs from its own weight below the chin, may the further the longer it is.
 */
const BEHIND_FACE = 0.4
/** The heights, from the lower lids to the chin, at which it is looked up what hair is drawn beside the face. */
const BESIDE_ROWS = 16
/** How many of them, those with the least beside the face for how far it goes there, are taken together: at one alone may be a notch in the hair's outline. */
const BESIDE_LEAST = 4
/** The tilt, radians, it may give up however little is drawn beside the face: from a slight one it hangs as any does. */
const GIVES_ANYWAY = 0.06
/** The tilt, radians, from which on it counts in full to which side the head is tilted. */
const TILTED = 0.1

/**
 * How one layer of hair hangs back from a tilt of the head, toward the vertical: gravity stays down while the head
 * tilts. What hangs back is a height's, the same all across the layer: hair side by side moves together, however high
 * each of its locks starts in the drawing (only where a package pins a hairline do the roots there hold back from it). Rear hair comes away from the skull at the top of the face; front hair lies
 * on the brow, all of its layers alike, and hangs free only below the eyes.
 */
export interface HairHang {
  /** Where it starts to hang. */
  heldY: number
  /** Between two of the heights it is worked out at. */
  stepY: number
  /** How much of its tilt the hair between two of them gives up, facing front: on the brow, and hanging free. */
  brow: Float64Array
  free: Float64Array
  /** What of the free share a full turn gives back. */
  freeTurned: number
  /** The most tilt, radians, that hair hanging free gives up as the head tilts to the left of the picture and to its right. */
  most: readonly [number, number]
  /** How much of the free share it keeps under an ornament that lies on it and on front hair (ornamentPins.ts). */
  kept: number
  /** How fast it comes to hang as the head tilts, rad/s, critically damped. All front hair goes at one rate (alignHairHangs). */
  rate: number
  /** How short it is: 1 for a bob or a fringe, 0 for hair down the back. Short back hair hangs with the locks before it (hangAlike). */
  short: number
  /** What it was bound with, before it was fitted to other hair; absent where it was not. */
  bound?: Readonly<Pick<HairHang, 'brow' | 'free' | 'freeTurned' | 'rate'>>
  /** The head's roll and the body's lean it hangs from by now, and how fast they go; `settled` false before the first. */
  roll: HangLag
  lean: HangLag
  settled: boolean
  /** This frame's offset at each of the heights, from the hair carried with the head. */
  x: Float64Array
  y: Float64Array
}

interface HangLag { at: number; speed: number }

/** What of a frame the hair's carry reads (secondaryDeformation.ts). */
export interface HairCarryFrame {
  /** How far the head is turned, as a share of its full turn. */
  expression?: { headYaw?: number }
  headRollAngle?: number
  hairDrapeLength?: number
  bodyPivotY?: number
  bodyBendHeight?: number
  neckPivotY: number
  neckBottom: number
  /** A standing figure's bones, which carry its head's layers whole; a bust has none. */
  figure?: object | null
}

/** The share of the head's roll the head's layers (`head`), or what follows the head, take at a height. */
export function headRollShare(y: number, frame: Readonly<HairCarryFrame>, head: boolean): number {
  if (!(y > frame.neckBottom)) return 1
  // Anything the canvas cuts stays on the cut, so a tilt carried below
  // the neck fades out toward it the way the torso's own lean does.
  const share = frame.bodyBendHeight ? bodyLeanShare(y, frame.bodyPivotY ?? y, frame.bodyBendHeight) : 1
  if (!head || !frame.hairDrapeLength) return share
  // Long hair hangs over the shoulders: it swings with a tilted head
  // near the neck, but its lower length rests on the body.
  const t = Math.max(0, Math.min(1, (y - frame.neckBottom) / frame.hairDrapeLength))
  return share * (1 - (1 - HAIR_DRAPE_ROLL_FLOOR) * (t * t * (3 - 2 * t)))
}

/** The lower edge of her eyes, the lower of the two; the middle of the face where the package marks none. */
export function lowerLidY(anchors: { face: { cy: number }; eyeL?: { y1: number }; eyeR?: { y1: number } }): number {
  return Math.max(anchors.eyeL?.y1 ?? anchors.face.cy, anchors.eyeR?.y1 ?? anchors.face.cy)
}

/** How far back hair is drawn out past the face on the left and right of the picture, at each of some heights; NaN where there is none. */
export interface HairBeside { y: Float64Array; left: Float64Array; right: Float64Array }

/** A drawing and its pixels, if they can be read. */
export interface PixelDrawing { source: Readonly<{ x: number; y: number; w: number; h: number }>; image: Readonly<{ pixels: ArrayLike<number>; width: number; height: number }> | null }

/** The left and right edge of what is drawn, at least half opaque, at height `y`; null where nothing is. */
function drawnAcross({ source, image }: Readonly<PixelDrawing>, y: number): [number, number] | null {
  if (!image) return null
  const row = Math.floor((y - source.y) / source.h * image.height)
  if (!(row >= 0 && row < image.height)) return null
  const drawn = (x: number) => image.pixels[(row * image.width + x) * 4 + 3] > 127
  let first = 0
  while (first < image.width && !drawn(first)) first++
  if (first === image.width) return null
  let last = image.width
  while (!drawn(last - 1)) last--
  return [source.x + first / image.width * source.w, source.x + last / image.width * source.w]
}

/** What of the back hair, all of its layers together, is drawn beside the face from the lower lids to the chin. */
export function hairBesideFace(hair: readonly Readonly<PixelDrawing>[], face: Readonly<PixelDrawing>, lidY: number, chinY: number): HairBeside {
  const y = Float64Array.from({ length: BESIDE_ROWS }, (_, row) => lidY + (chinY - lidY) * (row + 0.5) / BESIDE_ROWS)
  const left = new Float64Array(BESIDE_ROWS).fill(NaN)
  const right = new Float64Array(BESIDE_ROWS).fill(NaN)
  y.forEach((at, row) => {
    const faceAt = drawnAcross(face, at)
    const hairAt = hair.flatMap(layer => { const across = drawnAcross(layer, at); return across ? [across] : [] })
    if (!faceAt || !hairAt.length) return
    left[row] = Math.max(0, faceAt[0] - Math.min(...hairAt.map(([from]) => from)))
    right[row] = Math.max(0, Math.max(...hairAt.map(([, to]) => to)) - faceAt[1])
  })
  return { y, left, right }
}

/**
 * The hang of a layer whose lowest hair is at `bottomY` and whose locks are `lengthRatios` face heights long, the
 * lower lids being at `lidY`; null where none hangs. `beside`: the back hair drawn beside the face, which it keeps there.
 */
export function bindHairHang(
  lengthRatios: readonly number[],
  frontHair: boolean,
  face: { cy: number; y0: number; y1: number },
  bottomY: number,
  lidY = face.cy,
  beside: Readonly<HairBeside> | null = null,
): HairHang | null {
  const heldY = face.y0
  if (!lengthRatios.length || !(bottomY > heldY)) return null
  const height = Math.max(1, face.y1 - face.y0)
  const from = frontHair ? Math.max(heldY + 1, lidY) : heldY
  const freeY = Math.max(from + 1, Math.min(face.y1, from + FREE_AT * (bottomY - from)))
  const long = frontHair ? 0 : smoothstep(((bottomY - heldY) / height - REAR_LONG_FROM) / REAR_LONG_OVER)
  const share = frontHair
    ? (SIDE_LOCK - BROW) * smoothstep(((bottomY - from) / height - SIDE_LOCK_FROM) / SIDE_LOCK_OVER)
    : REAR_SHORT + (REAR_LONG - REAR_SHORT) * long
  const stepY = (bottomY - heldY) / HANG_STEPS
  const middle = (_: unknown, step: number) => heldY + stepY * (step + 0.5)
  const free = Float64Array.from({ length: HANG_STEPS }, middle).map((y) => share * smoothstep((y - from) / (freeY - from)))
  // How far it goes across, a radian given up, down to `y`.
  const across = (y: number) => {
    const steps = Math.max(0, Math.min(HANG_STEPS, (y - heldY) / stepY))
    let sum = 0
    for (let step = 0; step < steps; step++) sum += free[step] * Math.min(1, steps - step) * stepY
    return sum
  }
  const most = (side: Float64Array) => {
    if (frontHair || long >= 1 || !beside) return Infinity
    const least = side.map((room, row) => room / Math.max(1e-6, across(beside.y[row]))).filter(room => !Number.isNaN(room)).sort().subarray(0, BESIDE_LEAST)
    return least.length ? Math.max(GIVES_ANYWAY, BEHIND_FACE * least.reduce((sum, room) => sum + room, 0) / least.length) / (1 - long) : Infinity
  }
  return {
    heldY,
    stepY,
    brow: Float64Array.from({ length: HANG_STEPS }, middle).map((y) => frontHair ? BROW * smoothstep((y - heldY) / (from - heldY)) : 0),
    free,
    freeTurned: frontHair ? SIDE_LOCK_TURNED : REAR_TURNED,
    // Tilted to the right it goes behind the face from its left side.
    most: beside ? [most(beside.right), most(beside.left)] : [Infinity, Infinity],
    kept: 1,
    short: 1 - long,
    rate: hairHangRate(Math.max(...lengthRatios), frontHair) * (1 + (REAR_LONG_SOONER - 1) * long ** 3),
    roll: { at: 0, speed: 0 },
    lean: { at: 0, speed: 0 },
    settled: false,
    x: new Float64Array(HANG_STEPS + 1),
    y: new Float64Array(HANG_STEPS + 1),
  }
}

/**
 * Has back hair hang as the front hair beside it does, `front` being the lock that hangs freest, as far as it is short:
 * a bob is one head of hair, and where its sides are drawn part on one layer and part on the other, each going its own
 * way as the head tilts, they come apart along the edge between them.
 */
export function hangAlike(rear: HairHang, front: Readonly<HairHang>): void {
  const { short } = rear
  const own = rear.bound ??= { brow: rear.brow.slice(), free: rear.free.slice(), freeTurned: rear.freeTurned, rate: rear.rate }
  const at = (values: Float64Array, y: number) => values[Math.max(0, Math.min(values.length - 1, Math.floor((y - front.heldY) / front.stepY)))]!
  const mixed = (own: number, other: number) => own + (other - own) * short
  for (let step = 0; step < HANG_STEPS; step++) {
    const y = rear.heldY + rear.stepY * (step + 0.5)
    rear.brow[step] = mixed(own.brow[step]!, at(front.brow, y))
    rear.free[step] = mixed(own.free[step]!, at(front.free, y))
  }
  rear.freeTurned = mixed(own.freeTurned, front.freeTurned)
  rear.rate = mixed(own.rate, front.rate)
}

/**
 * Works out this frame's hang: down the hair from where it starts, each piece as the head's roll carries it (it takes
 * less of the roll lower down, headRollShare) turned back by its share of the tilt it is left with, so it keeps its
 * length. `bodyTilt` is what the body's lean adds to the roll: down a bust less and less of it (the shader turns the
 * layer afterwards), and all of it down a standing figure's hair, which its chest has turned already.
 *
 * The hair comes to hang over a moment: `elapsed` seconds on from the last frame it hangs from a tilt that lags the
 * head's, so that a head stopped short swings it to where it will rest, not past it; it never hangs from more of a tilt
 * than the head has. With none it hangs there at once.
 */
export function writeHairHang(hang: HairHang, frame: Readonly<HairCarryFrame>, bodyTilt: number, elapsed = 0): void {
  const roll = frame.headRollAngle ?? 0
  const at = hang.settled ? elapsed : 0
  followHang(hang.roll, roll, hang.rate, at)
  followHang(hang.lean, bodyTilt, hang.rate, at)
  hang.settled = true
  if (roll === 0 && bodyTilt === 0 && hang.roll.at === 0 && hang.lean.at === 0) {
    hang.x.fill(0)
    hang.y.fill(0)
    return
  }
  const carried = (y: number) => {
    const angle = roll * headRollShare(y, frame, true)
    return { x: -(y - frame.neckPivotY) * Math.sin(angle), y: (y - frame.neckPivotY) * Math.cos(angle) }
  }
  const standing = Boolean(frame.figure)
  const lean = (y: number) => (!standing && frame.bodyBendHeight ? bodyLeanShare(y, frame.bodyPivotY ?? y, frame.bodyBendHeight) : 1)
  const hungFrom = hang.roll.at + hang.lean.at
  const side = Math.max(-1, Math.min(1, hungFrom / TILTED))
  const away = -side * (frame.expression?.headYaw ?? 0)
  const brow = 1 - BROW_TURNED * smoothstep(away / BROW_TURNED_AT)
  const loose = hang.kept * (1 - hang.freeTurned * smoothstep(away))
  const free = loose * withinMost(Math.abs(hungFrom) * loose, hang.most[hungFrom > 0 ? 1 : 0])
  let above = carried(hang.heldY)
  let across = 0
  let down = 0
  for (let step = 1; step < hang.x.length; step++) {
    const y = hang.heldY + hang.stepY * step
    const middle = y - hang.stepY / 2
    const below = carried(y)
    const dx = below.x - above.x
    const dy = below.y - above.y
    const tilt = Math.atan2(-dx, dy) + bodyTilt * lean(middle) +
      (hang.roll.at - roll) * headRollShare(middle, frame, true) + (hang.lean.at - bodyTilt) * lean(middle)
    const turn = -tilt * (hang.brow[step - 1] * brow + hang.free[step - 1] * free)
    const sine = Math.sin(turn)
    const cosine = Math.cos(turn)
    across += dx * cosine - dy * sine - dx
    down += dx * sine + dy * cosine - dy
    // Upright it reaches lower than it did aslant: hair the canvas cuts still ends on the cut.
    hang.x[step] = standing ? across * Math.cos(bodyTilt) - down * Math.sin(bodyTilt) : across
    hang.y[step] = standing ? across * Math.sin(bodyTilt) + down * Math.cos(bodyTilt) : down * lean(y)
    above = below
  }
}

/** What to take of a tilt to give up so that it never comes past `most`: nearly all of a small one, less and less of a far one. */
function withinMost(tilt: number, most: number): number {
  if (!(tilt > 0) || most === Infinity) return 1
  const over = tilt / most
  return 1 / Math.sqrt(Math.sqrt(1 + over * over * over * over))
}

/**
 * Moves `lag` on by `elapsed` seconds toward `target`, critically damped; onto it when it is all but there, or at once
 * with none. Never past it, nor on the other side of upright: only coming to hang takes a moment. As the head goes back
 * the hang goes with it, for what was left of it would add to the way the hair is thrown just then.
 */
function followHang(lag: HangLag, target: number, rate: number, elapsed: number): void {
  const behind = lag.at - target
  if (!(elapsed > 0) || (Math.abs(behind) < 1e-6 && Math.abs(lag.speed) < 1e-5)) {
    lag.at = target
    lag.speed = 0
    return
  }
  const left = Math.exp(-rate * elapsed)
  const pull = lag.speed + rate * behind
  lag.at = target + (behind + pull * elapsed) * left
  lag.speed = (lag.speed - rate * pull * elapsed) * left
  const nearer = target > 0 ? Math.max(0, Math.min(target, lag.at)) : Math.min(0, Math.max(target, lag.at))
  if (nearer !== lag.at) {
    lag.at = nearer
    lag.speed = 0
  }
}

/**
 * Takes from each root's motion the part of a tilt's throw its lock does not feel. A tilt swings the crown a long way
 * round the neck, and hair that is falling to hang from it as it goes would fly past where it rests. A turn, a nod and
 * the body throw it as before.
 */
export function easeTiltThrow(
  springs: readonly { rootX: number; rootY: number; supportX: number; supportY: number }[],
  frontHair: boolean,
  frame: Readonly<HairCarryFrame & { neckPivotX: number }>,
): void {
  const roll = frame.headRollAngle ?? 0
  if (roll === 0) return
  const spared = 1 - tiltThrowShare(frontHair)
  for (const spring of springs) {
    const angle = roll * headRollShare(spring.rootY, frame, true)
    const x = spring.rootX - frame.neckPivotX
    const y = spring.rootY - frame.neckPivotY
    spring.supportX -= spared * (x * Math.cos(angle) - y * Math.sin(angle) - x)
    spring.supportY -= spared * (x * Math.sin(angle) + y * Math.cos(angle) - y)
  }
}

/** The hang's offset at rest height `y`. */
export function hairHangOffset(hang: Readonly<HairHang>, y: number, out: { x: number; y: number }): { x: number; y: number } {
  const last = hang.x.length - 1
  const position = Math.max(0, Math.min(last, (y - hang.heldY) / hang.stepY))
  const index = Math.min(last - 1, Math.floor(position))
  const t = position - index
  out.x = hang.x[index] + (hang.x[index + 1] - hang.x[index]) * t
  out.y = hang.y[index] + (hang.y[index + 1] - hang.y[index]) * t
  return out
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
