// The viewer's lens. A figure is drawn at eye level all the way down, while the viewer stands at the height of its chest:
// seen from there whatever stands out to the front would come out lower than it was drawn, and a sole or a hem would lie
// askew. So from the waist to a little below the crotch the lens gives up its perspective in height; across it keeps it.
// It goes by the place in space alone. A figure without legs keeps the whole of it.

import type { VnextManifest } from './format'
import { smoothstep } from './math'

/** How far below the crotch the perspective in height has gone, in heights from waist to crotch. */
const GONE_BY = 0.25
/** Rounds that find the height that comes out where a point was drawn. */
const ROUNDS = 9
/** Above its beginning by this much the lens is the plain one wherever a point may lie. */
const WELL_ABOVE = 60

export class Lens {
  /** The drawing heights between which the perspective in height goes; far below everything for a figure without legs. */
  readonly from: number
  readonly to: number
  private readonly center: [number, number]
  private readonly distance: number

  constructor({ drawing, legs }: Pick<VnextManifest, 'drawing' | 'legs'>) {
    this.center = drawing.center
    this.distance = drawing.distance
    this.from = legs ? legs.waist : 1e6
    this.to = legs ? legs.crotch + GONE_BY * (legs.crotch - legs.waist) : 2e6
  }

  private gone(down: number): number {
    return smoothstep(this.from, this.to, down)
  }

  /** The figure x and y of what lies at depth `z` and is seen at figure x `x` and drawing y `y`; `at` is the depth its height is read for, if another. */
  place(x: number, y: number, z: number, at = z): [number, number] {
    const [cx, cy] = this.center
    const near = this.distance / (this.distance - z)
    return [cx + (x - cx) / near, this.height(-(cy + (y - cy) / near), at)]
  }

  /** The figure y that this lens shows where a plain one shows `y`, at depth `z`. */
  height(y: number, z: number): number {
    const [, cy] = this.center
    let down = -y
    if (this.gone(down + WELL_ABOVE) === 0) return y
    for (let i = 0; i < ROUNDS; i++) down = cy + (-y - cy) / (1 - this.gone(down) * z / this.distance)
    return -down
  }
}
