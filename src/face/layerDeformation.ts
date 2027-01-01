import type { Anime25DDriver } from '../motion/driver'
import type { Anime25DEyeAnchor, Anime25DPlaybackLayer } from '../package/types'
import type { Anime25DEyeJelly, EyeJellyFrame, EyeJellyPart } from './eyeJelly'
import type { Anime25DEyeTakeoverDriver } from './eyeTakeover'
import type { KeyedGaze } from './keyedGaze'
import { anime25DLayerNameParts, canonicalAnime25DLayerName } from '../package/anime25dLayerSemantics'
import { dropQuiver, eyeJellyPart, waterBend } from './eyeJelly'
import { eyeTakeover, eyeTakeoverOpenLimit } from './eyeTakeover'
import { GAZE_REACH_X, GAZE_REACH_Y } from './keyedGaze'

export type Anime25DEyeFeatureKind =
  'eye-close' | 'eye-open-iris' | 'eye-open-highlight' | 'eye-open-part' | 'eye-open-lid' | 'eyebrow'

export interface Anime25DMutablePoint {
  x: number
  y: number
}

export type Anime25DEyeFeatureExpression = Pick<
  Anime25DDriver,
  | 'browLift'
  | 'browLiftL'
  | 'browLiftR'
  | 'browTiltL'
  | 'browTiltR'
  | 'browTilt'
  | 'eyeCAng'
  | 'eyeCY'
  | 'lidL'
  | 'lidR'
  | 'eyeScaleL'
  | 'eyeScaleR'
  | 'gazeX'
  | 'gazeY'
  | 'irisScale'
  | 'eyeSmile'
  | 'eyeWide'
> &
  // A drawn eye taking hers shuts her own first (eyeTakeover).
  Partial<Anime25DEyeTakeoverDriver>

export interface Anime25DEyeFeatureInput {
  kind: Anime25DEyeFeatureKind
  side: Anime25DPlaybackLayer['side']
  eye?: Anime25DEyeAnchor
  centerX: number
  centerY: number
  faceScale: number
  expression: Readonly<Anime25DEyeFeatureExpression>
  /** An iris of a keyed head: its gaze move this frame, kept inside the white (keyedGaze). */
  keyedGaze?: KeyedGaze
  /** An iris its own eye's lids cut all the way shut (ownEye.ts): it is not drawn together as they close. */
  ownLids?: boolean
  /** An iris's half width and half height at rest, over which its middle swells; of a layer lifted off one, that iris's. */
  irisRadiusX?: number
  irisRadiusY?: number
  /** Which layer of an eye drawn in many it is (eyeJelly.ts), and which of the small glints. */
  part?: EyeJellyPart
  spark?: number
}

/**
 * How the iris wobbles this frame (irisRebound): its scale each way, how much
 * more its middle swells, and its highlight's own move (in half the eye's
 * width) and scale.
 */
export interface Anime25DIrisReboundFrame {
  x: number
  y: number
  swell?: number
  highlightX?: number
  highlightY?: number
  highlightScale?: number
  /** The motion of eyes drawn in more layers, in place of the rest. */
  jelly?: Readonly<Pick<Anime25DEyeJelly, 'L' | 'R'>> | null
}

/** A swell is held within these, so the pupil neither turns inside out nor fills the iris. */
const SWELL_RANGE = [-0.3, 0.4] as const

/** The eye or brow deformation a layer takes, if any: the closed lids, the open lids, the irises or a brow. */
export function resolveAnime25DEyeFeature(
  source: Pick<Anime25DPlaybackLayer, 'fade' | 'role'> & { name?: string },
  hasEyeAnchor: boolean,
): Anime25DEyeFeatureKind | null {
  if (
    (source.role === 'eye-close' || source.role === 'eye-close2') &&
    hasEyeAnchor
  ) {
    return 'eye-close'
}
  if (source.fade === 'eyeOpen' && hasEyeAnchor) {
    if (source.role !== 'irides') return 'eye-open-lid'
    const part = irisPartOf(source)
    return part === 'highlight' ? 'eye-open-highlight' : part ? 'eye-open-part' : 'eye-open-iris'
  }
  if (source.role === 'eyebrow') return 'eyebrow'
  return null
}

export function bindAnime25DEyeFeature(
  source: Pick<
    Anime25DPlaybackLayer,
    'fade' | 'h' | 'role' | 'side' | 'w' | 'x' | 'y'
  > & { name?: string },
  eye: Anime25DEyeAnchor | undefined,
  faceScale: number,
  expression: Readonly<Anime25DEyeFeatureExpression>,
): Anime25DEyeFeatureInput | null {
  const kind = resolveAnime25DEyeFeature(source, Boolean(eye))
  if (!kind) return null
  return {
    kind,
    side: source.side,
    eye,
    centerX: source.x + source.w / 2,
    centerY: source.y + source.h / 2,
    faceScale,
    expression,
    ...(kind === 'eye-open-iris' ? { irisRadiusX: source.w / 2, irisRadiusY: source.h / 2 } : {}),
    ...(kind === 'eye-open-highlight' || kind === 'eye-open-part' ? { part: irisPartOf(source)!, spark: sparkOf(source) } : {}),
  }
}

export function deformAnime25DEyeFeaturePoint(
  point: Anime25DMutablePoint,
  input: Readonly<Anime25DEyeFeatureInput>,
  irisRebound?: Readonly<Anime25DIrisReboundFrame>,
): void {
  const { expression } = input
  const eyeOpen = Math.min(
    input.side === 'L' ? expression.lidL : expression.lidR,
    eyeTakeoverOpenLimit(eyeTakeover(expression)),
  )
  if (input.kind === 'eye-close') {
    const eye = input.eye!
    const scale =
      input.side === 'L' ? expression.eyeScaleL : expression.eyeScaleR
    if (scale !== 1) {
      const centerX = (eye.x0 + eye.x1) / 2
      const centerY = (eye.y0 + eye.y1) / 2
      point.x = centerX + (point.x - centerX) * scale
      point.y = centerY + (point.y - centerY) * scale
    }
    point.y -= eyeOpen * 3
    // A smiling closed eye arches up into ^: the lid line bows from its sag.
    const smile = smileAmount(expression.eyeSmile)
    if (smile > 0) {
      const halfWidth = Math.max(1, (eye.x1 - eye.x0) / 2)
      const across = (point.x - (eye.x0 + eye.x1) / 2) / halfWidth
      point.y -= smile * (eye.y1 - eye.y0) * CLOSED_SMILE_BOW * (1 - across * across)
    }
    point.y += expression.eyeCY * 14 * input.faceScale
    rotateAround(
      point,
      input.centerX,
      input.centerY,
      expression.eyeCAng * 0.3 * (input.side === 'L' ? 1 : -1),
    )
    return
  }
  if (input.kind === 'eye-open-iris' || input.kind === 'eye-open-highlight' || input.kind === 'eye-open-part') {
    const eye = input.eye!
    const jelly = irisRebound?.jelly?.[input.side === 'R' ? 'R' : 'L']
    const visible = smoothstep((eyeOpen - 0.4) / 0.6) * (jelly?.water.runs ?? 1)
    const scaleX = 1 + ((jelly?.iris.scaleX ?? irisRebound?.x ?? 1) - 1) * visible
    const scaleY = 1 + ((jelly?.iris.scaleY ?? irisRebound?.y ?? 1) - 1) * visible
    // The highlight moves on its own, then with the iris's outline, unstretched by its middle.
    if (jelly) slopPart(point, eye, input, jelly, visible)
    else if (input.kind === 'eye-open-highlight') glintHighlight(point, eye, input, irisRebound, visible)
    else if (input.kind === 'eye-open-iris') swellIris(point, eye, input, (irisRebound?.swell ?? 0) * visible)
    point.x = eye.icx + (point.x - eye.icx) * expression.irisScale * scaleX
    point.y = eye.icy + (point.y - eye.icy) * expression.irisScale * scaleY
    if (input.keyedGaze) {
      point.x += input.keyedGaze.shift.x
      point.y += input.keyedGaze.shift.y
    } else {
      point.x += expression.gazeX * GAZE_REACH_X * input.faceScale
      point.y += expression.gazeY * GAZE_REACH_Y * input.faceScale
    }
    const closing = input.ownLids ? 0 : smoothstep((0.32 - eyeOpen) / 0.32)
    point.y = eye.closeY + (point.y - eye.closeY) * (1 - 0.8 * closing)
    // The iris only rides up a little; the rising lid, not a squash, hides its lower part.
    point.y -= smileAmount(expression.eyeSmile) * (eye.y1 - eye.y0) * SMILE_IRIS_LIFT
    // Wide eyes show white all round a tightened iris.
    const wide = smileAmount(expression.eyeWide)
    if (wide > 0) {
      const tighten = 1 - WIDE_IRIS_SHRINK * wide
      point.x = eye.icx + (point.x - eye.icx) * tighten
      point.y = eye.icy + (point.y - eye.icy) * tighten
    }
    return
  }
  if (input.kind === 'eye-open-lid') {
    const eye = input.eye!
    closeLid(point, eye, 1 - 0.85 * (1 - eyeOpen))
    smileLids(point, eye, smileAmount(expression.eyeSmile))
    wideLids(point, eye, smileAmount(expression.eyeWide))
    return
  }
  point.y += (-browLiftOf(expression, input.side) * 9 + (1 - eyeOpen) * 3.5) * input.faceScale
  const rotation =
    (input.side === 'L'
      ? expression.browTiltL + expression.browTilt
      : expression.browTiltR - expression.browTilt) * 0.3
  rotateAround(point, input.centerX, input.centerY, rotation)
}

/** How far a side's brow is raised: both brows' lift and its own, together as far as one alone goes. */
export function browLiftOf(
  driver: Readonly<Pick<Anime25DDriver, 'browLift' | 'browLiftL' | 'browLiftR'>>,
  side: Anime25DPlaybackLayer['side'],
): number {
  return Math.max(-1, Math.min(1, driver.browLift + (side === 'L' ? driver.browLiftL : driver.browLiftR)))
}

/**
 * The iris's main highlight, lifted into a layer of its own by the package:
 * a layer of role `irides` named `irides-highlight` (format.md §5.3.1). A
 * player that does not know the name moves it as the iris, where it was drawn.
 */
export function isAnime25DIrisHighlight(source: { role: string; name?: string }): boolean {
  return irisPartOf(source) === 'highlight'
}

/** Which layer lifted off an iris this is; null for the iris itself, and for any other layer. */
export function irisPartOf(source: { role: string; name?: string }): EyeJellyPart | null {
  if (source.role !== 'irides' || !source.name) return null
  return eyeJellyPart(anime25DLayerNameParts(canonicalAnime25DLayerName(source.name)).base)
}

/** Whether a package's eyes are drawn in more layers than an iris and its highlight. */
export function hasLayeredEyes(layers: readonly { role: string; name?: string }[]): boolean {
  return layers.some((layer) => {
    const part = irisPartOf(layer)
    return part !== null && part !== 'highlight'
  })
}

/** Which of the small glints a layer is, from 0. */
function sparkOf(source: { name?: string }): number {
  return Math.max(0, Number(/-(\d+)/.exec(source.name ?? '')?.[1] ?? 1) - 1)
}

/** What moves is told in shares of this much of half the eye's width: about an iris's own half. */
const IRIS_REACH = 0.72

/** A layer of the iris, or the iris itself, sized about its own centre and moved, as much as the eye is open to show it. */
function slopPart(
  point: Anime25DMutablePoint,
  eye: Anime25DEyeAnchor,
  input: Readonly<Anime25DEyeFeatureInput>,
  jelly: Readonly<EyeJellyFrame>,
  visible: number,
): void {
  const reach = Math.max(1, (eye.x1 - eye.x0) / 2) * IRIS_REACH * visible
  const { part, spark: index = 0, irisRadiusX = 0, irisRadiusY = 0 } = input
  // A glint is small and stays whole: what is so for its middle is so for all of it.
  const whole = part === 'spark' || part === 'highlight'
  const u = irisRadiusX > 0 ? ((whole ? input.centerX : point.x) - eye.icx) / irisRadiusX : 0
  const v = irisRadiusY > 0 ? ((whole ? input.centerY : point.y) - eye.icy) / irisRadiusY : 0
  // (All of them go with the iris, whose own size is taken after this about its middle.)
  const atX = point.x
  const atY = point.y
  point.x += jelly.iris.x * reach
  point.y += jelly.iris.y * reach
  if (part === 'highlight') {
    // A drop upon the water: it goes where it goes, and its outline quivers.
    const { highlight, wander } = jelly
    const quiver = 1 + (dropQuiver(jelly.water, Math.atan2(atY - input.centerY, atX - input.centerX)) - 1) * visible
    const x = (atX - input.centerX) * quiver
    const y = (atY - input.centerY) * quiver
    point.x += x * (1 + (highlight.scaleX - 1) * visible) + input.centerX - atX + (wander.highlight.x + highlight.x * visible) * reach
    point.y += y * (1 + (highlight.scaleY - 1) * visible) + input.centerY - atY + (wander.highlight.y + highlight.y * visible) * reach
    return
  }
  waterBend(jelly.water, part ?? 'iris', index, u, v, bend)
  const held = Math.max(0, 1 - u * u - v * v)
  if (part === 'spark') {
    const move = jelly.sparks[index % jelly.sparks.length]!
    const drift = jelly.wander.sparks[index % jelly.wander.sparks.length]!
    const bends = Math.max(0.3, Math.sqrt(held) * (2 - Math.sqrt(held)))
    const gives = visible * Math.max(0.25, held)
    const drifts = Math.min(1, 0.35 + held)
    let dx = drift.x * drifts + bend.x * bends + move.x * gives
    let dy = drift.y * drifts + bend.y * bends + move.y * gives
    // One by the rim goes along it and inwards, never out over it, whatever moves it: the water, a glance or itself.
    const from = Math.hypot(u, v)
    const out = from > 0 ? (dx * u + dy * v) / from : 0
    const back = out > 0 ? 1.2 * smoothstep((from - 0.45) / 0.3) * out / from : 0
    dx -= back * u
    dy -= back * v
    point.x += dx * reach + (atX - input.centerX) * (move.scaleX - 1) * gives
    point.y += dy * reach + (atY - input.centerY) * (move.scaleY - 1) * gives
    return
  }
  let dx = bend.x * reach
  let dy = bend.y * reach
  if (part) {
    const move = jelly[part]
    // Water in a bowl keeps to the bottom of it: the pooled light grows from the iris's lower edge.
    const centerY = part === 'glow' || part === 'gleam' ? eye.icy + irisRadiusY : input.centerY
    // The two nets go each its own way.
    const way = part === 'gleam' && index % 2 === 1 ? -1 : 1
    const drift = jelly.wander[part]
    dx += (drift.x * way + move.x * visible) * reach + (atX - input.centerX) * (move.scaleX - 1) * visible
    dy += (drift.y + move.y * visible) * reach + (atY - centerY) * (move.scaleY - 1) * visible
  }
  // What lies in the iris gives inside it and is held by its rim: no point goes as far as the rim is from it, so none is
  // seen to slide out over the edge.
  const room = Math.max(0, 1 - Math.hypot(u, v))
  const far = Math.hypot(dx / (irisRadiusX || reach || 1), dy / (irisRadiusY || reach || 1))
  const gives = far > 0 ? room / Math.hypot(room, far) : 0
  point.x += dx * gives
  point.y += dy * gives
}

const bend = { x: 0, y: 0 }

/** The highlight scaled about its own centre and moved, as much as the eye is open to show it. */
function glintHighlight(
  point: Anime25DMutablePoint,
  eye: Anime25DEyeAnchor,
  input: Readonly<Anime25DEyeFeatureInput>,
  irisRebound: Readonly<Anime25DIrisReboundFrame> | undefined,
  visible: number,
): void {
  const scale = 1 + ((irisRebound?.highlightScale ?? 1) - 1) * visible
  const reach = Math.max(1, (eye.x1 - eye.x0) / 2) * visible
  const moveX = irisRebound?.highlightX ?? 0
  const moveY = irisRebound?.highlightY ?? 0
  if (scale === 1 && moveX === 0 && moveY === 0) return
  if (![scale, moveX, moveY].every(Number.isFinite)) return
  point.x = input.centerX + (point.x - input.centerX) * scale + moveX * reach
  point.y = input.centerY + (point.y - input.centerY) * scale + moveY * reach
}

/**
 * The middle of the iris (its pupil) swells more than its rim: a point is
 * pushed out from the iris's centre by `swell` of its distance there, less
 * the further out it lies, and the rim not at all. The falloff keeps every
 * point in its order outward for any swell in SWELL_RANGE, so the drawing
 * stretches and never folds.
 */
function swellIris(
  point: Anime25DMutablePoint,
  eye: Anime25DEyeAnchor,
  input: Readonly<Anime25DEyeFeatureInput>,
  swell: number,
): void {
  const radiusX = input.irisRadiusX ?? 0
  const radiusY = input.irisRadiusY ?? 0
  if (swell === 0 || !Number.isFinite(swell) || !(radiusX > 0) || !(radiusY > 0)) return
  const dx = point.x - eye.icx
  const dy = point.y - eye.icy
  const r2 = (dx / radiusX) ** 2 + (dy / radiusY) ** 2
  if (r2 >= 1) return
  const amount = Math.max(SWELL_RANGE[0], Math.min(SWELL_RANGE[1], swell)) * (1 - r2) ** 2
  point.x = eye.icx + dx * (1 + amount)
  point.y = eye.icy + dy * (1 + amount)
}

/**
 * The upper lid comes down hinged at the corners: below its edge (an arch
 * over the eye, at the closing line at the corners) the eye is drawn
 * together toward the closing line, `open` of its height kept; above it the
 * lashes ride down with the edge under them, keeping their thickness. The
 * corners and the lash wings beyond them stay as drawn, so a squint narrows
 * in the middle instead of flattening into a slit with blade-thin corners.
 */
function closeLid(point: Anime25DMutablePoint, eye: Anime25DEyeAnchor, open: number): void {
  const halfWidth = Math.max(1, (eye.x1 - eye.x0) / 2)
  const across = Math.min(1, Math.abs(point.x - (eye.x0 + eye.x1) / 2) / halfWidth)
  const edge = eye.closeY - (eye.closeY - eye.y0) * Math.sqrt(1 - across * across)
  if (point.y >= edge) point.y = eye.closeY + (point.y - eye.closeY) * open
  else point.y += (eye.closeY - edge) * (1 - open)
}

/**
 * At a full smile the lower lid's middle sits this share of the eye's height
 * below the eye's middle line, bowing down by `SMILE_LID_BOW` of the height
 * toward the corners until it meets the lid as drawn.
 */
const SMILE_LID_MIDDLE = 0.19
const SMILE_LID_BOW = 0.18
/** ...and the upper lid comes down this much, so the eye narrows from both sides. */
const SMILE_UPPER_DROP = 0.08
const SMILE_IRIS_LIFT = 0.06
/** A fully smiling closed lid bows up by this share of the eye's height at its middle. */
const CLOSED_SMILE_BOW = 0.22

function smileAmount(value: number): number {
  return Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : 0
}

/**
 * A smile reaching the eyes: the cheeks push the lower lid up in an arch,
 * highest in the middle, and the upper lid settles a little. The white and
 * the lower lashes move; the iris, clipped by the white, is covered from below.
 */
function smileLids(point: Anime25DMutablePoint, eye: Anime25DEyeAnchor, smile: number): void {
  if (smile <= 0) return
  const height = Math.max(1, eye.y1 - eye.y0)
  const halfWidth = Math.max(1, (eye.x1 - eye.x0) / 2)
  const middle = eye.y0 + height * 0.45
  const across = Math.min(1, Math.abs(point.x - (eye.x0 + eye.x1) / 2) / (halfWidth * 1.25))
  const arch = 1 - 0.55 * across * across
  if (point.y > middle) {
    // The lower lid rises into an upward bow, so the open eye reads as a
    // crescent: highest in the middle, easing back to the lid as drawn at the
    // corners (smoothly, or the white is left as a tooth there). Between the
    // middle line and the lid the column is drawn together; the lower lashes
    // beyond the lid ride along whole.
    const side = Math.min(1, Math.abs(point.x - (eye.x0 + eye.x1) / 2) / halfWidth)
    const drawn = (eye.y1 - middle) * Math.sqrt(1 - side * side)
    if (drawn <= 0) return
    const bowed = Math.min(drawn, height * (SMILE_LID_MIDDLE + SMILE_LID_BOW * side * side))
    const toCorner = (1 - side * side) ** 1.5
    point.y -= smile * (drawn - bowed) * toCorner * Math.min(1, (point.y - middle) / drawn)
  } else {
    const upper = smoothstep((middle - point.y) / (middle - eye.y0 + height * 0.3))
    point.y += smile * height * SMILE_UPPER_DROP * upper * arch
  }
}

/** Opened wide, the upper lid lifts this share of the eye's height, the lower drops a little. */
const WIDE_UPPER_LIFT = 0.2
const WIDE_LOWER_DROP = 0.06
const WIDE_IRIS_SHRINK = 0.12

function wideLids(point: Anime25DMutablePoint, eye: Anime25DEyeAnchor, wide: number): void {
  if (wide <= 0) return
  const height = Math.max(1, eye.y1 - eye.y0)
  const halfWidth = Math.max(1, (eye.x1 - eye.x0) / 2)
  const middle = eye.y0 + height * 0.5
  const across = Math.min(1, Math.abs(point.x - (eye.x0 + eye.x1) / 2) / (halfWidth * 1.25))
  const arch = 1 - 0.5 * across * across
  if (point.y < middle) {
    const upper = smoothstep((middle - point.y) / (middle - eye.y0 + height * 0.3))
    point.y -= wide * height * WIDE_UPPER_LIFT * upper * arch
  } else {
    const lower = smoothstep((point.y - middle) / (eye.y1 + height * 0.2 - middle))
    point.y += wide * height * WIDE_LOWER_DROP * lower * arch
  }
}

function rotateAround(
  point: Anime25DMutablePoint,
  centerX: number,
  centerY: number,
  radians: number,
): void {
  if (!radians) return
  const cosine = Math.cos(radians)
  const sine = Math.sin(radians)
  const relativeX = point.x - centerX
  const relativeY = point.y - centerY
  point.x = centerX + relativeX * cosine - relativeY * sine
  point.y = centerY + relativeX * sine + relativeY * cosine
}

function smoothstep(value: number): number {
  const bounded = value < 0 ? 0 : value > 1 ? 1 : value
  return bounded * bounded * (3 - 2 * bounded)
}
