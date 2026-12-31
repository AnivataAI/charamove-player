// The viewer's lens. A figure is drawn at eye level all the way down, while the viewer stands at the height of its chest:
// seen from there whatever stands out to the front would come out lower than it was drawn, and a sole or a hem would lie
// askew. So from the waist to a little below the crotch the lens gives up its perspective in height; across it keeps it.
// It goes by the place in space alone. A figure without legs keeps the whole of it.

import type { VnextManifest } from './format'
import type { VnextFigure } from './load'
import { smoothstep } from './math'

/** How far below the crotch the perspective in height has gone, in heights from waist to crotch. */
const GONE_BY = 0.25
/** Rounds that find the height that comes out where a point was drawn. */
const ROUNDS = 9
/** Above its beginning by this much the lens is the plain one wherever a point may lie. */
const WELL_ABOVE = 60

/** From where to where, in shares of its breadth, a hem is read at its sides; and so far in it may be lowest. */
const SIDES = [0.02, 0.07] as const
const LOWEST = 0.9

/**
 * How much of the perspective in height a skirt was drawn with after all, 0 to 1: a hem that is level comes out lower
 * before the figure than at its sides if so. It was then drawn into where the hem lies, and as the figure turns that
 * has to go on being as the viewer sees it, or the hem bows up at the side she shows. Told only of a skirt that is painted
 * all the way round: one that is not is seen from no further than where that is hardly to be seen.
 */
export function keptInHeight({ manifest: { drawing }, surfaces }: Pick<VnextFigure, 'manifest' | 'surfaces'>): number {
  const { part, heights, positions } = surfaces.find(({ part }) => part.role === 'skirt') ?? {}
  const hem = heights?.[0]
  if (!part?.behind || !part.picture || !positions || !hem || hem.length < 40) return 0
  const at = (from: number, to: number) => [...hem.slice(Math.floor(from * hem.length), Math.ceil(to * hem.length))].sort((a, b) => a - b)
  const middle = (all: number[]) => all[all.length >> 1]!
  const side = (middle(at(...SIDES)) + middle(at(1 - SIDES[1], 1 - SIDES[0]))) / 2
  const before = at(SIDES[1], 1 - SIDES[1])
  const low = before[Math.floor(LOWEST * (before.length - 1))]!
  let deep = 0
  for (let v = 0; v < positions.length; v += 3) { if (Math.abs(-positions[v + 1]! - side) < 40) deep = Math.max(deep, positions[v + 2]!)
}
  const whole = (low - drawing.center[1]) * deep / drawing.distance
  return whole > 4 ? Math.min(1, Math.max(0, (low - side) / whole)) : 0
}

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

  /** How far a point goes across and up, in figure x and y, with each step toward the viewer, to be seen from the front where it was. */
  along(x: number, y: number, z: number): [number, number] {
    const [cx, cy] = this.center
    const near = 1 / (this.distance - z)
    const gone = this.gone(-y)
    return [(cx - x) * near, (-y - cy) * (near - gone / (this.distance - gone * z))]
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
