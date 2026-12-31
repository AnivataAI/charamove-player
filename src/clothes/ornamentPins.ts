import type { Anime25DGpuLayer } from '../bind/layerGpuBinding'
import type { HairCarryFrame, HairHang } from '../hair/hairHang'
import type { MovedPoint } from '../mesh/attachmentMesh'
import type { Anime25DPlaybackAnchors } from '../package/types'
import type { Anime25DSecondaryDeformationFrame } from '../stage/secondaryDeformation'
import { hairHangOffset, hangAlike, writeHairHang } from '../hair/hairHang'
import { turnOf } from '../mesh/attachmentMesh'
import { DEFAULT_FRONT_HAIR_SWAY, DEFAULT_REAR_HAIR_SWAY } from '../motion/driver'

/** A point of an ornament as it is drawn (its key laid), where it goes, and how the hair it is seen on there hangs back from a tilt. */
export interface HairPin extends MovedPoint {
  restX: number
  restY: number
  front: boolean
  hang: HairHang | null
}

/** Where an ornament is seen on what hair, and how the back hair that carries it hangs back from a tilt. */
export interface PinnedHair {
  back: HairHang | null
  pins: readonly HairPin[]
  /** The ornament's vertex nearest to each pin, of the mesh they were looked up on. */
  near?: { rest: Float32Array; vertices: Uint32Array }
}

const hangPoint = { x: 0, y: 0 }

/** Moves `point` by how hair at rest height `y` hangs back, `sign` times. */
export function hangMove(hang: Readonly<HairHang> | null, front: boolean, frame: Readonly<Anime25DSecondaryDeformationFrame>, y: number, sign: number, point: { x: number; y: number }): void {
  if (!hang) return
  hairHangOffset(hang, y, hangPoint)
  const sway = front ? frame.expression.fhAmp / DEFAULT_FRONT_HAIR_SWAY : frame.expression.rearHairSway / DEFAULT_REAR_HAIR_SWAY
  point.x += sign * hangPoint.x * sway
  point.y += sign * hangPoint.y * sway
}

/** Whether any of it hangs back this frame: upright nothing does. */
export function hangsPinned({ back, pins }: Readonly<PinnedHair>, frame: Readonly<Anime25DSecondaryDeformationFrame>): boolean {
  const hung = (hang: Readonly<HairHang> | null) => !!hang && (hang.x[hang.x.length - 1] !== 0 || hang.y[hang.y.length - 1] !== 0)
  return Boolean(frame.expression.physics) && (hung(back) || pins.some((pin) => hung(pin.hang)))
}

const pinPoint = { x: 0, y: 0 }
const pinnedCentre = { x: 0, y: 0, toX: 0, toY: 0 }

/** An ornament's vertices at rest and as its own key of the turn lays them, before its carry. */
export interface KeyedVertices { rest: Float32Array; laid: Float32Array }

/** Lays the pins as the ornament's own key has laid the vertex nearest to each. */
function layPins(pinnedTo: PinnedHair, keyed: Readonly<KeyedVertices> | null): void {
  const { pins } = pinnedTo
  if (keyed && pinnedTo.near?.rest !== keyed.rest) {
    const { rest } = keyed
    const vertices = Uint32Array.from(pins, ({ restX, restY }) => {
      let nearest = 0
      let least = Infinity
      for (let i = 0; i < rest.length; i += 2) {
        const away = Math.hypot(rest[i] - restX, rest[i + 1] - restY)
        if (away < least) { least = away; nearest = i }
      }
      return nearest
    })
    pinnedTo.near = { rest, vertices }
  }
  for (let k = 0; k < pins.length; k++) {
    const pin = pins[k]
    const i = keyed ? pinnedTo.near!.vertices[k] : 0
    pin.x = pin.restX + (keyed ? keyed.laid[i] - keyed.rest[i] : 0)
    pin.y = pin.restY + (keyed ? keyed.laid[i + 1] - keyed.rest[i + 1] : 0)
  }
}

/**
 * Hangs an ornament with the hair it is seen on. `turn` and `origin` are its carry by the back hair with that hair's own
 * hang left out; each of its points then hangs as the hair there does, and it goes, stiff, as near to them all as it can.
 */
export function hangPinned(pinnedTo: PinnedHair, attachment: Readonly<{ x: number; y: number }>, frame: Readonly<Anime25DSecondaryDeformationFrame>, origin: { x: number; y: number }, turn: { cosine: number; sine: number }, keyed: Readonly<KeyedVertices> | null): void {
  const { pins } = pinnedTo
  layPins(pinnedTo, keyed)
  const { cosine, sine } = turn
  const centre = pinnedCentre
  centre.x = centre.y = centre.toX = centre.toY = 0
  for (const pin of pins) {
    const x = pin.x - attachment.x
    const y = pin.y - attachment.y
    pinPoint.x = origin.x + cosine * x - sine * y
    pinPoint.y = origin.y + sine * x + cosine * y
    hangMove(pin.hang, pin.front, frame, pin.restY, 1, pinPoint)
    pin.toX = pinPoint.x
    pin.toY = pinPoint.y
    centre.x += pin.x / pins.length
    centre.y += pin.y / pins.length
    centre.toX += pin.toX / pins.length
    centre.toY += pin.toY / pins.length
  }
  turnOf(pins, turn)
  const x = attachment.x - centre.x
  const y = attachment.y - centre.y
  origin.x = centre.toX + turn.cosine * x - turn.sine * y
  origin.y = centre.toY + turn.sine * x + turn.cosine * y
}

/** An ornament is on two hairs at once when at least this share of it is seen on each. */
const ON_BOTH = 0.15
/** The tilt it is judged at, radians, and how far off the hair under it, in face heights, half of it may come there. */
const JUDGED_AT = Math.PI / 12
const MAY_SLIP = 0.0115

/**
 * How much of its hang the back hair can keep with this ornament on it. A drawing that is stiff and lies on both the
 * front hair and the back hair slips on them where the two hang back by different amounts: the back hair then hangs back
 * less, the less the more it would slip. 1 for any other. (Judged as if none of it were kept beside the face, `most`, which
 * differs from side to side.)
 */
export function hangKept({ pins }: Readonly<PinnedHair>, faceHeight: number, neck: Readonly<Pick<HairCarryFrame, 'neckPivotY' | 'neckBottom'>>): number {
  const front = pins.filter((pin) => pin.front).length / pins.length
  if (!(Math.min(front, 1 - front) >= ON_BOTH)) return 1
  const hung = new Map<HairHang, HairHang>()
  const tilted = (hang: HairHang): HairHang => {
    let copy = hung.get(hang)
    if (!copy) {
      copy = { ...hang, most: [Infinity, Infinity], kept: 1, roll: { at: 0, speed: 0 }, lean: { at: 0, speed: 0 }, settled: false, x: hang.x.slice(), y: hang.y.slice() }
      writeHairHang(copy, { ...neck, headRollAngle: JUDGED_AT }, 0)
      hung.set(hang, copy)
    }
    return copy
  }
  const [cosine, sine] = [Math.cos(JUDGED_AT), Math.sin(JUDGED_AT)]
  const points = pins.map(({ restX: x, restY: y, hang }) => {
    const off = hang ? hairHangOffset(tilted(hang), y, { x: 0, y: 0 }) : { x: 0, y: 0 }
    return { x, y, toX: cosine * x - sine * y + off.x, toY: sine * x + cosine * y + off.y }
  })
  const turn = { cosine: 1, sine: 0 }
  turnOf(points, turn)
  const mean = (key: 'x' | 'y' | 'toX' | 'toY') => points.reduce((sum, point) => sum + point[key], 0) / points.length
  const [x, y, toX, toY] = [mean('x'), mean('y'), mean('toX'), mean('toY')]
  const off = points.map((point) => Math.hypot(
    toX + turn.cosine * (point.x - x) - turn.sine * (point.y - y) - point.toX,
    toY + turn.sine * (point.x - x) + turn.cosine * (point.y - y) - point.toY,
  )).sort((a, b) => a - b)
  return Math.min(1, MAY_SLIP * faceHeight / Math.max(1e-6, off[off.length >> 1]))
}

/**
 * Fits the hangs of a figure's hair to one another, once its ornaments are bound: all front hair comes to hang at one
 * rate, the slowest of them, so that a fringe and the locks beside it stay together meanwhile; short back hair, if it is
 * to go as `one` with them, hangs as the freest of those does (hangAlike); and all back hair hangs back only as far as the ornaments lying on both can follow. Done again it starts from the hair as it was bound.
 */
export function alignHairHangs(layers: readonly Pick<Anime25DGpuLayer, 'source' | 'attachment' | 'secondaryDeformation'>[], anchors: Readonly<Anime25DPlaybackAnchors>, one = false): void {
  const { face, neckPivot, neckBottom } = anchors
  const hangs = (role: string) => layers.flatMap(({ source, secondaryDeformation: { hairHang } }) => source.role === role && hairHang ? [hairHang] : [])
  const front = hangs('front-hair')
  const rate = Math.min(...front.map((hang) => hang.rate))
  for (const hang of front) hang.rate = rate
  const total = (hang: HairHang) => hang.free.reduce((sum, share) => sum + share, 0)
  const side = front.reduce<HairHang | null>((most, hang) => most && total(most) >= total(hang) ? most : hang, null)
  if (one && side) {
    for (const hang of hangs('back-hair')) hangAlike(hang, side)
  }
  const kept = Math.min(1, ...layers.map(({ attachment }) =>
    attachment?.pinnedTo ? hangKept(attachment.pinnedTo, face.y1 - face.y0, { neckPivotY: neckPivot.y, neckBottom }) : 1))
  for (const hang of hangs('back-hair')) hang.kept = kept
}
