// What goes all the way round the head, as a circlet does: the half of it that is turned from the viewer lies behind
// the head, wherever the head is turned.

import type { VnextOrnament } from './format'
import type { Affine, Vec3 } from './math'
import { cross, dot, minus, plus, transform, unit } from './math'

/** Where the axis it goes round lies: the middle of it, and the way up along it. */
export interface Axis { middle: Vec3, up: Vec3 }

/** The axis of an ornament as it was made, halfway between its ends to every side. */
export function axisOf(positions: Float32Array, { seat }: VnextOrnament): Axis {
  const up = unit(seat.up)
  const out = unit(plus(seat.out, up, -dot(seat.out, up)))
  let middle: Vec3 = [0, 0, 0]
  for (const way of [up, out, cross(up, out)]) {
    let [least, most] = [Infinity, -Infinity]
    for (let o = 0; o < positions.length; o += 3) {
      const far = positions[o]! * way[0] + positions[o + 1]! * way[1] + positions[o + 2]! * way[2]
      least = Math.min(least, far)
      most = Math.max(most, far)
    }
    middle = plus(middle, way, (least + most) / 2)
  }
  return { middle, up }
}

/** The axis where `hold` takes what is on the head. */
export function takenAlong({ middle, up }: Axis, hold: Affine): Axis {
  const at = transform(hold, ...middle)
  return { middle: at, up: unit(minus(transform(hold, ...plus(middle, up, 1)), at)) }
}

/** Which of the places in `points` at `of` are on the half turned to a viewer at `eye`, as the shader of what is worn on the head has it. */
export function onNearHalf(points: Float32Array, of: Uint32Array, { middle: [mx, my, mz], up: [ux, uy, uz] }: Axis, [ex, ey, ez]: Vec3): Uint32Array {
  // Of every vertex in every frame, so without a vector made for each.
  return of.filter((o) => {
    const [px, py, pz] = [points[o]!, points[o + 1]!, points[o + 2]!]
    const along = (px - mx) * ux + (py - my) * uy + (pz - mz) * uz
    return (px - mx - ux * along) * (ex - px) + (py - my - uy * along) * (ey - py) + (pz - mz - uz * along) * (ez - pz) >= 0
  })
}
