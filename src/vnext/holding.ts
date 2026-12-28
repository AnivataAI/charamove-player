// Where a painted head has taken the places its ornaments were painted at: each goes with the layer that showed it.

import type { Anime25DPlaybackLayer } from '../package/types'
import type { Held } from './face'
import type { VnextHeadManifest } from './head'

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

export class Holding {
  private readonly points: { key: string, behind: boolean, points: (Point | null)[] }[]

  constructor(private readonly layers: readonly StagedLayer[], { ornaments = [] }: VnextHeadManifest) {
    this.points = ornaments.map(({ key, layer, at, behind = false }) => ({ key, behind, points: at.map(([x, y]) => pointIn(layers, layer, x, y)) }))
  }

  /** How far each point has been taken from where it was painted, on the package's canvas times `scale`, `up` of it told as none. */
  read(scale: number, up: number): Held[] {
    return this.points.map(({ key, behind, points }) => ({
      key,
      // What hangs behind the figure is behind the face as it is.
      past: !behind && (this.layers[points[0]?.layer ?? -1]?.behindFace ?? 0) > 0,
      moved: points.map((point): [number, number] => {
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
}
