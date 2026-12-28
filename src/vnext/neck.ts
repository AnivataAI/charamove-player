// Puts a painted head (face.ts) on a figure's neck: how far it is turned in a pose, where its pictures lie, and where
// the figure's own surfaces go that it holds.

import type { HeadPainter, HeadTurn, Region } from './face'
import type { VnextManifest, VnextOrnament } from './format'
import type { Affine, Vec3 } from './math'
import type { VnextPose } from './pose'
import type { TrunkMotion } from './trunk'
import { DEG, dot, inOrder, minus, plus, rotation, transform } from './math'

/** How deep in the neck the head turns: as TrunkMotion turns the figure's own. */
const PIVOT_DEPTH = 10

/** The trunk's own turn where the head sits on it, and the head's on top of that. */
export function headTurnOn(trunk: TrunkMotion, pose: Readonly<VnextPose>, pivotY: number): HeadTurn {
  // The trunk's lean fades out only well below the neck, so that all of it is there.
  return {
    yaw: trunk.yawAt(-pivotY) + (pose.head.yaw + trunk.hipYaw + pose.turn) * DEG,
    nod: (pose.forward + pose.head.nod) * DEG,
    roll: (pose.side + pose.head.roll) * DEG,
  }
}

/** How a head's drawing lies before the viewer: a point `x`, `y` of it is `scale` times it and `left` and `top` on; and how near the point is that it turns about. */
interface Laid { left: number, top: number, scale: number, depth: number }

function laid(trunk: TrunkMotion, { center: [cx, cy], distance, offsetX }: VnextManifest['drawing'], { pivot }: Pick<HeadPainter, 'pivot'>): Laid {
  // The drawing shows a point nearer the viewer larger, and further from the middle, than it is.
  const drawn = distance / (distance - PIVOT_DEPTH)
  const x = pivot[0] + offsetX
  const y = pivot[1]
  const held = Float64Array.of((x - cx) / drawn + cx, -((y - cy) / drawn + cy), PIVOT_DEPTH)
  trunk.carry(held, 0)
  trunk.turnWhole(held, 0)
  const near = distance / (distance - held[2]!)
  const scale = near / drawn
  return { left: (held[0]! - cx) * near + cx - pivot[0] * scale, top: (-held[1]! - cy) * near + cy - y * scale, scale, depth: held[2]! }
}

/** Where the head's pictures lie as the viewer sees them, the point it turns about held on the neck. */
export function headPlace(trunk: TrunkMotion, drawing: VnextManifest['drawing'], painter: Pick<HeadPainter, 'pivot'>, region: Readonly<Region>): Region {
  const { left, top, scale } = laid(trunk, drawing, painter)
  return { x: region.x * scale + left, y: region.y * scale + top, w: region.w * scale, h: region.h * scale }
}

/** Which of what the head holds an ornament goes with: what it hangs from, or it itself; −1 for one the head does not hold. */
export function holderOf(held: readonly { key: string }[], { key, from }: Pick<VnextOrnament, 'key' | 'from'>): number {
  const find = (name: string | undefined) => held.findIndex(each => each.key === name)
  const [own, holder] = [find(key), find(from)]
  return own >= 0 && holder >= 0 ? holder : own
}

/**
 * Fills in, 2 to a point, which place of the drawing each of `points` is over: where it would be seen there if the head,
 * which has taken the place it is held at along by `hold`, went back to how it was drawn and took the point with it.
 */
export function overDrawing(hold: Affine, points: Float32Array, { center: [cx, cy], distance, offsetX }: VnextManifest['drawing'], out: Float32Array): void {
  for (let i = 0; i < points.length / 3; i++) {
    const [x, y, z] = [points[i * 3]! - hold[3]!, points[i * 3 + 1]! - hold[7]!, points[i * 3 + 2]! - hold[11]!]
    // A stiff move is turned back by its own columns.
    const near = distance / (distance - (hold[2]! * x + hold[6]! * y + hold[10]! * z))
    out[i * 2] = (hold[0]! * x + hold[4]! * y + hold[8]! * z - cx) * near + cx - offsetX
    out[i * 2 + 1] = (-(hold[1]! * x + hold[5]! * y + hold[9]! * z) - cy) * near + cy
  }
}

/** What takes the place an ornament has on the head at rest to where the viewer sees it; null for one the head does not hold. */
export type HeadHold = (ornament: VnextOrnament) => Affine | null

/**
 * How a painted head holds the figure's ornaments, in the pose `trunk` is set to: each turned as far as the head is
 * painted turned, and so placed that it is seen where the head has taken the places it was painted at. One that hangs from
 * another goes where that goes, if the head holds that one too. One the head does not hold it still shows painted.
 */
export function headHold(trunk: TrunkMotion, drawing: VnextManifest['drawing'], painter: Pick<HeadPainter, 'pivot' | 'ornaments' | 'holding'>): HeadHold {
  const { center: [cx, cy], distance, offsetX } = drawing
  const { left, top, scale, depth } = laid(trunk, drawing, painter)
  const { turn: { yaw, nod, roll }, ornaments } = painter.holding()
  const none: Vec3 = [0, 0, 0]
  // It is painted turned, and then leaned as a picture.
  const turn = inOrder(rotation(none, [0, 1, 0], yaw), rotation(none, [1, 0, 0], nod), rotation(none, [0, 0, 1], roll))
  /** What the drawing shows at a place of it, as deep as the plane through `at` that faces `out`. */
  const onSeat = ([x, y]: readonly [number, number], { at, out }: VnextOrnament['seat']): Vec3 => {
    const eye: Vec3 = [cx, -cy, distance]
    const way = minus([x + offsetX, -y, 0], eye)
    const facing = dot(way, out)
    // One seen along its plane is as deep as its seat.
    const far = Math.abs(facing) > 0.2 * distance ? dot(minus(at, eye), out) / facing : (at[2] - distance) / -distance
    return plus(eye, way, far)
  }
  const pivot = onSeat(painter.pivot, { at: [0, 0, PIVOT_DEPTH], out: [0, 0, 1], up: [0, 1, 0] })
  return (ornament) => {
    const { seat } = ornament
    const i = holderOf(painter.ornaments, ornament)
    if (i < 0) return null
    const { at } = painter.ornaments[i]!
    const { moved } = ornaments[i]!
    const z = depth + transform(turn, ...minus(seat.at, pivot))[2]
    // Each of its points tells where the seat would be; it goes to the middle of what they say.
    let [x, y] = [0, 0]
    at.forEach((point, k) => {
      const off = transform(turn, ...minus(onSeat(point, seat), seat.at))
      const near = distance / (distance - z - off[2])
      const seen = [0, 1].map(c => (point[c]! + moved[k]![c]!) * scale + (c === 0 ? left : top)) as [number, number]
      x += ((seen[0] - cx) / near + cx - off[0]) / at.length
      y += (-((seen[1] - cy) / near + cy) - off[1]) / at.length
    })
    const affine = turn.slice()
    const turned = transform(turn, ...seat.at)
    affine[3] = x - turned[0]
    affine[7] = y - turned[1]
    affine[11] = z - turned[2]
    return affine
  }
}
