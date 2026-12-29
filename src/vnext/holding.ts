// Where a painted head has taken the places its ornaments were painted at: each goes with the layer that showed it, but
// glasses, which turn as the eyes behind them do.

import type { BoundTurnKeyform } from '../head/turnKeyforms'
import type { Anime25DPlayback, Anime25DPlaybackLayer } from '../package/types'
import type { Held } from './face'
import type { VnextHeadManifest, VnextHeadOrnament } from './head'
import { earSideOf } from '../clothes/earwearPhysics'
import { headTurnRadians } from '../head/headTurn'
import { bindTurnKeyform, turnKeyformOffset } from '../head/turnKeyforms'
import { earBehindFace } from '../stage/layerFrameDeformation'

/** Of a layer of the other player's stage, what is read here: poseStage() hands over the stage's own, but tells less of them. */
export interface StagedLayer {
  packageName?: string
  source: Pick<Anime25DPlaybackLayer, 'name'>
  /** Two to a vertex, on the package's canvas: as drawn, and as moved before the layer's own turn, which is three columns of three. */
  rest: ArrayLike<number>
  deformed: ArrayLike<number>
  indices: ArrayLike<number>
  layerTransform: ArrayLike<number>
  /** What is drawn over it just now: a glint. */
  followers?: readonly unknown[]
}

/** What is read of the package itself. */
type Package = Pick<Anime25DPlayback, 'layers' | 'turnKeyforms' | 'anchors'>

/** A point of a layer by three of its vertices. */
interface Point { layer: number, corners: readonly number[], shares: readonly number[] }

/** How much of each corner a place in or about a triangle has; null for a triangle that is none. */
function sharesOf(rest: ArrayLike<number>, corners: readonly number[], x: number, y: number): number[] | null {
  const [ax, ay, bx, by, cx, cy] = corners.flatMap(v => [rest[v * 2]!, rest[v * 2 + 1]!]) as [number, number, number, number, number, number]
  const size = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
  if (Math.abs(size) < 1e-9) return null
  const b = ((x - ax) * (cy - ay) - (cx - ax) * (y - ay)) / size
  const c = ((bx - ax) * (y - ay) - (x - ax) * (by - ay)) / size
  return [1 - b - c, b, c]
}

/** The place in a layer's mesh; in the one of its layers that has it, or by the vertex nearest to it. */
function pointIn(layers: readonly StagedLayer[], name: string, x: number, y: number): Point | null {
  let nearest: Point | null = null
  let least = Infinity
  for (const [layer, { packageName, source, rest, indices }] of layers.entries()) {
    if ((packageName ?? source.name) !== name) continue
    for (let i = 0; i < indices.length; i += 3) {
      const corners = [indices[i]!, indices[i + 1]!, indices[i + 2]!]
      const shares = sharesOf(rest, corners, x, y)
      if (shares?.every(share => share >= -1e-6)) return { layer, corners, shares }
    }
    for (let v = 0; v < rest.length / 2; v++) {
      const far = Math.hypot(rest[v * 2]! - x, rest[v * 2 + 1]! - y)
      if (far >= least) continue
      least = far
      nearest = { layer, corners: [v], shares: [1] }
    }
  }
  return nearest
}

/** What the keys of the head's turn do to a point of a layer, or to the `whole` of it: to the vertices it is told by, as the layer's mesh has it. */
interface Turning extends Point { bound: BoundTurnKeyform }

function turningOf(layers: readonly StagedLayer[], { layers: named, turnKeyforms }: Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>, name: string, [x, y]: readonly [number, number], whole: boolean): Turning | null {
  const layer = named.find(each => each.name === name)
  const found = pointIn(layers, name, x, y)
  if (!layer || !found) return null
  const { rest } = layers[found.layer]!
  const count = rest.length / 2
  const point = whole ? { layer: found.layer, corners: Array.from({ length: count }, (_, v) => v), shares: Array.from<number>({ length: count }).fill(1 / count) } : found
  const bound = bindTurnKeyform(turnKeyforms, layer, Float32Array.from(point.corners.flatMap(v => [rest[v * 2]!, rest[v * 2 + 1]!])))
  return bound && { ...point, bound }
}

/** How far that takes each of the vertices, two numbers each, with the head at `yaw` of its full turn and `pitch` of its full nod, up above 0. */
function turnedBy({ bound, corners }: Turning, yaw: number, pitch: number): number[] {
  const by = { x: 0, y: 0 }
  const places: number[] = []
  for (let v = 0; v < corners.length; v++) {
    turnKeyformOffset(bound, v, yaw, by, pitch)
    places.push(by.x, by.y)
  }
  return places
}

/** The mean of places, two numbers each, by `shares`. */
function mean(places: ArrayLike<number>, shares: readonly number[]): [number, number] {
  let [x, y] = [0, 0]
  for (let v = 0; v < shares.length; v++) {
    x += shares[v]! * places[v * 2]!
    y += shares[v]! * places[v * 2 + 1]!
  }
  return [x, y]
}

/** What glasses go by: at each eye what turns that, and the face there. */
interface Worn { eye: Turning, face: Turning }

/** Null where the package has no keys to tell how the eyes turn: it goes with its own layer then. */
function wornOf({ at, by = [] }: VnextHeadOrnament, layers: readonly StagedLayer[], playback: Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>): Worn[] | null {
  const skin = playback.layers.find(({ role }) => role === 'face')
  const eyes = by.flatMap((name, i) => {
    // The keys also bend an eye: its middle alone may rise while the eye as a whole does not.
    const eye = turningOf(layers, playback, name, at[i]!, true)
    const face = turningOf(layers, playback, skin?.name ?? '', at[i]!, false)
    return eye && face?.corners.length === 3 ? [{ eye, face }] : []
  })
  return eyes.length === 2 ? eyes : null
}

/** The roles of the layers an ear-ring is held by. */
const ON_EARS = /^(?:ears|earwear)$/

interface Holder {
  key: string
  at: VnextHeadOrnament['at']
  points: (Point | null)[]
  worn: Worn[] | null
  rests?: (Point | null)[]
  /** The side of the head the ear is on that it hangs from, 1 for the right of the picture; 0 for all else. */
  side: number
  past: boolean
}

function holderOf(ornament: VnextHeadOrnament, layers: readonly StagedLayer[], playback: Package): Holder {
  const { key, layer, at, by, behind, rests } = ornament
  const rings = !by && ON_EARS.test(playback.layers.find(({ name }) => name === layer)?.role ?? '')
  return {
    key,
    at,
    points: at.map(([x, y]) => pointIn(layers, layer, x, y)),
    worn: wornOf(ornament, layers, playback),
    ...(rests && { rests: rests.map(rest => rest && pointIn(layers, rest.layer, ...rest.at)) }),
    // What hangs behind the figure is behind the face as it is.
    side: rings && !behind ? earSideOf(at[0]![0], playback.anchors.face) : 0,
    past: false,
  }
}

export class Holding {
  private readonly holders: Holder[]
  private readonly fullTurn: number

  constructor(private readonly layers: readonly StagedLayer[], { ornaments = [] }: VnextHeadManifest, playback: Package) {
    this.holders = ornaments.map(ornament => holderOf(ornament, layers, playback))
    this.fullTurn = headTurnRadians(Boolean(playback.turnKeyforms))
  }

  /** Forgets how the head stood before: what has gone past the face stays there a little longer than it takes to go. */
  forget(): void {
    for (const holder of this.holders) holder.past = false
  }

  /**
   * How far each point has been taken from where it was painted, on the package's canvas times `scale`, `up` of it told as
   * none. The head stands at `yaw` of its full turn and `pitch` of its full nod, up above 0.
   */
  read(scale: number, up: number, yaw: number, pitch: number): Held[] {
    for (const holder of this.holders) holder.past = holder.side !== 0 && earBehindFace(holder.side, Math.sin(yaw * this.fullTurn), Number(holder.past)) > 0
    const taken = (point: Point) => this.taken(point, scale, up)
    return this.holders.map(({ key, past, at, points, worn, rests }) => ({
      key,
      past,
      ...(worn && { fit: true, ...(rests && { rests: rests.map(rest => rest && taken(rest)) as [[number, number] | null, [number, number] | null] }) }),
      moved: worn
        ? worn.map((each, k): [number, number] => this.before(each, at[k]!, yaw, pitch).map((v, c) => (v - at[k]![c]! + c * up) * scale) as [number, number])
        : points.map(point => point ? taken(point) : [0, 0]),
    }))
  }

  /** How far a point of a layer has been taken. */
  private taken({ layer, corners, shares }: Point, scale: number, up: number): [number, number] {
    const { rest, deformed, layerTransform: t } = this.layers[layer]!
    let [across, down] = [0, 0]
    corners.forEach((v, i) => {
      const [x, y] = [deformed[v * 2]!, deformed[v * 2 + 1]!]
      across += (t[0]! * x + t[3]! * y + t[6]! - rest[v * 2]!) * shares[i]!
      down += (t[1]! * x + t[4]! * y + t[7]! - rest[v * 2 + 1]!) * shares[i]!
    })
    return [across * scale, (down + up) * scale]
  }

  /** Where the place `at` before an eye is: turned as the eye, and then moved as the face there is by all else. A blink or a glance moves the eye and not what is worn before it. */
  private before({ eye, face }: Worn, at: readonly [number, number], yaw: number, pitch: number): [number, number] {
    const { rest, deformed, layerTransform: t } = this.layers[face.layer]!
    const by = mean(turnedBy(eye, yaw, pitch), eye.shares)
    const skin = turnedBy(face, yaw, pitch)
    const turned = skin.map((v, i) => v + rest[face.corners[i >> 1]! * 2 + i % 2]!)
    const moved = face.corners.flatMap((v) => {
      const [x, y] = [deformed[v * 2]!, deformed[v * 2 + 1]!]
      return [t[0]! * x + t[3]! * y + t[6]!, t[1]! * x + t[4]! * y + t[7]!]
    })
    return mean(moved, sharesOf(turned, [0, 1, 2], at[0] + by[0], at[1] + by[1]) ?? face.shares)
  }
}
