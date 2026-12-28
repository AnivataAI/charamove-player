// Where a painted head has taken the places its ornaments were painted at: each goes with the layer that showed it, but
// glasses, which turn as the eyes behind them do.

import type { BoundTurnKeyform } from '../head/turnKeyforms'
import type { Anime25DPlayback, Anime25DPlaybackLayer } from '../package/types'
import type { Held } from './face'
import type { VnextHeadManifest, VnextHeadOrnament } from './head'
import { bindTurnKeyform, turnKeyformOffset } from '../head/turnKeyforms'
import { clamp } from './math'

/** Of a layer of the other player's stage, what is read here: poseStage() hands over the stage's own, but tells less of them. */
export interface StagedLayer {
  packageName?: string
  source: Pick<Anime25DPlaybackLayer, 'name'>
  /** Two to a vertex, on the package's canvas: as drawn, and as moved before the layer's own turn, which is three columns of three. */
  rest: ArrayLike<number>
  deformed: ArrayLike<number>
  indices: ArrayLike<number>
  layerTransform: ArrayLike<number>
  /** Above 0 for an ear-ring on the ear that is turned away. */
  behindFace?: number
}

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

/** No pair of glasses is turned further on, or less far, than the head by more than this at its full turn. */
const MOST_ROUND = 0.35

/** What the keys of the head's turn do to a point of a layer: to the vertices it is told by, as the layer's mesh has it. */
interface Turning extends Point { bound: BoundTurnKeyform }

function turningOf(layers: readonly StagedLayer[], { layers: named, turnKeyforms }: Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>, name: string, [x, y]: readonly [number, number]): Turning | null {
  const layer = named.find(each => each.name === name)
  const point = pointIn(layers, name, x, y)
  if (!layer || !point) return null
  const { rest } = layers[point.layer]!
  const bound = bindTurnKeyform(turnKeyforms, layer, Float32Array.from(point.corners.flatMap(v => [rest[v * 2]!, rest[v * 2 + 1]!])))
  return bound && { ...point, bound }
}

/** How far that takes each of the vertices, two numbers each, with the head at `yaw` of its full turn and `pitch` of its full nod, up above 0. */
function turnedBy({ bound, corners }: Turning, yaw: number, pitch: number): number[] {
  const by = { x: 0, y: 0 }
  return corners.flatMap((_, v) => {
    turnKeyformOffset(bound, v, yaw, by, pitch)
    return [by.x, by.y]
  })
}

/** The mean of places, two numbers each, by `shares`. */
const mean = (places: ArrayLike<number>, shares: readonly number[]): [number, number] => [0, 1].map(c => shares.reduce((sum, share, v) => sum + share * places[v * 2 + c]!, 0)) as [number, number]

/** What glasses go by: at each eye what turns that, and the face there; and at the full turn to either side how much further round they are than the head. */
interface Worn { eyes: { eye: Turning, face: Turning }[], round: { plus: number, minus: number } }

/**
 * Null where the package has no keys to tell how the eyes turn: it goes with its own layer then. The eyes are painted
 * nearer to each other in a turned head, and so much further on glasses are turned. That fits at the full turn: on the way
 * there they are a little wider than the eyes, since by the angle that fits everywhere they would jerk as the head sets off.
 */
function wornOf({ at, by = [] }: VnextHeadOrnament, layers: readonly StagedLayer[], playback: Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>, fullTurn: number): Worn | null {
  const skin = playback.layers.find(({ role }) => role === 'face')
  const eyes = by.flatMap((name, i) => {
    const [eye, face] = [name, skin?.name ?? ''].map(each => turningOf(layers, playback, each, at[i]!))
    return eye && face?.corners.length === 3 ? [{ eye, face }] : []
  })
  if (eyes.length !== 2) return null
  const apart = (yaw: number) => {
    const [from, to] = eyes.map(({ eye }, i) => mean(turnedBy(eye, yaw, 0), eye.shares).map((v, c) => v + at[i]![c]!)) as [number[], number[]]
    return Math.hypot(to[0]! - from[0]!, to[1]! - from[1]!)
  }
  if (!(apart(0) > 0)) return null
  const round = (side: number) => clamp(Math.acos(Math.min(1, apart(side) / apart(0))) - fullTurn, -MOST_ROUND, MOST_ROUND)
  return { eyes, round: { plus: round(1), minus: round(-1) } }
}

export class Holding {
  private readonly points: { key: string, behind: boolean, at: VnextHeadOrnament['at'], points: (Point | null)[], worn: Worn | null }[]

  /** `fullTurn` is how far the head goes to a side, in radians. */
  constructor(private readonly layers: readonly StagedLayer[], { ornaments = [] }: VnextHeadManifest, playback: Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>, fullTurn: number) {
    this.points = ornaments.map(ornament => ({ key: ornament.key, behind: ornament.behind ?? false, at: ornament.at, points: ornament.at.map(([x, y]) => pointIn(layers, ornament.layer, x, y)), worn: wornOf(ornament, layers, playback, fullTurn) }))
  }

  /**
   * How far each point has been taken from where it was painted, on the package's canvas times `scale`, `up` of it told as
   * none. The head stands at `yaw` of its full turn and `pitch` of its full nod, up above 0.
   */
  read(scale: number, up: number, yaw: number, pitch: number): Held[] {
    return this.points.map(({ key, behind, at, points, worn }) => ({
      key,
      // What hangs behind the figure is behind the face as it is.
      past: !behind && (this.layers[points[0]?.layer ?? -1]?.behindFace ?? 0) > 0,
      ...(worn && { round: (yaw >= 0 ? worn.round.plus : worn.round.minus) * yaw }),
      moved: worn
        ? worn.eyes.map((each, k): [number, number] => this.before(each, at[k]!, yaw, pitch).map((v, c) => (v - at[k]![c]! + c * up) * scale) as [number, number])
        : points.map((point): [number, number] => {
            if (!point) return [0, 0]
            const { rest, deformed, layerTransform: t } = this.layers[point.layer]!
            let [across, down] = [0, 0]
            point.corners.forEach((v, i) => {
              const [x, y] = [deformed[v * 2]!, deformed[v * 2 + 1]!]
              across += (t[0]! * x + t[3]! * y + t[6]! - rest[v * 2]!) * point.shares[i]!
              down += (t[1]! * x + t[4]! * y + t[7]! - rest[v * 2 + 1]!) * point.shares[i]!
            })
            return [across * scale, (down + up) * scale]
          }),
    }))
  }

  /** Where the place `at` before an eye is: turned as the eye, and then moved as the face there is by all else. A blink or a glance moves the eye and not what is worn before it. */
  private before({ eye, face }: Worn['eyes'][number], at: readonly [number, number], yaw: number, pitch: number): [number, number] {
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
