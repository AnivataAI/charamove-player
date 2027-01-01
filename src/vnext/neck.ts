// Puts a painted head (face.ts) on a figure's neck: how far it is turned in a pose, where its pictures lie, and where
// the figure's own surfaces go that it holds.

import type { HeadPainter, HeadTurn, Region } from './face'
import type { VnextManifest, VnextOrnament } from './format'
import type { Affine, Vec3 } from './math'
import type { Hold, OrnamentShown } from './ornament'
import type { VnextPose } from './pose'
import type { TrunkMotion } from './trunk'
import { HEAD_NOD_RADIANS } from '../head/headTurn'
import { clamp, cross, DEG, dot, inOrder, minus, plus, rotation, shorterWay, transform } from './math'
import { alongArm } from './ornament'

/** Glasses are made no narrower or wider than this many times, to be as far across as the eyes. */
const MOST_FIT = 1.4

/** And their arms, once turned to the viewer, go on behind the ears by no more than this, of their size: that hides the bend at their ends. */
const BEHIND = 0.035

/** How deep in the neck the head turns: as TrunkMotion turns the figure's own. */
const PIVOT_DEPTH = 10

/** How far she has turned away from the viewer, in degrees: past her side that grows less again, so that the head, which turns only so far, is not thrown from one side to the other behind her. */
function awayFrom(turn: number): number {
  const way = shorterWay(turn, 360)
  return Math.abs(way) > 90 ? Math.sign(way) * (180 - Math.abs(way)) : way
}

/** The trunk's own turn where the head sits on it, and the head's on top of that. */
export function headTurnOn(trunk: TrunkMotion, pose: Readonly<VnextPose>, pivotY: number): HeadTurn {
  // The trunk's lean fades out only well below the neck, so that all of it is there.
  return {
    yaw: trunk.yawAt(-pivotY) + (pose.head.yaw + trunk.hipYaw + awayFrom(pose.turn)) * DEG,
    nod: (pose.forward + pose.head.nod) * DEG,
    roll: (pose.side + pose.head.roll) * DEG,
  }
}

/** Has the neck go along with a painted head as far as that has turned, which may be less than the pose asks. */
export function bendNeck(trunk: TrunkMotion, pose: Readonly<VnextPose>, painter: Pick<HeadPainter, 'pivot' | 'holding'>): void {
  const degrees = ({ yaw, nod, roll }: HeadTurn) => ({ yaw: yaw / DEG, nod: nod / DEG, roll: roll / DEG })
  trunk.holdBack(degrees(headTurnOn(trunk, pose, painter.pivot[1])), degrees(painter.holding().turn))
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
 * What is on an arm of glasses goes back along that first, as far as its one of `shares`.
 */
export function overDrawing(hold: Hold, points: Float32Array, { center: [cx, cy], distance, offsetX }: VnextManifest['drawing'], out: Float32Array, shares?: Float32Array): void {
  const [a, b, c] = [0, 1, 2].map((k): Vec3 => [hold[k]!, hold[4 + k]!, hold[8 + k]!]) as [Vec3, Vec3, Vec3]
  const size = dot(a, cross(b, c))
  const [across, up, toward] = [cross(b, c), cross(c, a), cross(a, b)].map(row => row.map(v => v / size) as Vec3) as [Vec3, Vec3, Vec3]
  for (let i = 0; i < points.length / 3; i++) {
    const [along, high] = alongArm(hold, shares?.[i] ?? 0)
    const [x, y, z] = [points[i * 3]! - along - hold[3]!, points[i * 3 + 1]! - high - hold[7]!, points[i * 3 + 2]! - hold[11]!]
    const near = distance / (distance - (toward[0] * x + toward[1] * y + toward[2] * z))
    out[i * 2] = (across[0] * x + across[1] * y + across[2] * z - cx) * near + cx - offsetX
    out[i * 2 + 1] = (-(up[0] * x + up[1] * y + up[2] * z) - cy) * near + cy
  }
}

/** `turn` about nothing in particular, moved so that it takes `from` to `to`. */
function placedAt(turn: Affine, from: Vec3, to: Vec3): Affine {
  const affine = turn.slice()
  const stood = transform(turn, ...from)
  for (const r of [0, 1, 2] as const) affine[r * 4 + 3] = turn[r * 4 + 3]! + to[r] - stood[r]
  return affine
}

/** What takes the place an ornament has on the head at rest to where the viewer sees it; null for one the head does not hold. */
export type HeadHold = (ornament: VnextOrnament) => Hold | null

/**
 * How a painted head holds the figure's ornaments, in the pose `trunk` is set to: each turned as far as the head is
 * painted turned, and so placed that it is seen where the head has taken the places it was painted at. One that hangs from
 * another goes where that goes, if the head holds that one too. Glasses are made as far across and
 * leaned as the eyes are painted (Held.fit), and nodded as far as those of `worn`, all that the figure has on, tell; and
 * those that tell where their arms lie on the ears have them there. One the head does not hold it still shows painted.
 */
export function headHold(trunk: TrunkMotion, drawing: VnextManifest['drawing'], painter: Pick<HeadPainter, 'pivot' | 'ornaments' | 'holding'>, worn: readonly Pick<OrnamentShown, 'ornament' | 'middle' | 'rests'>[] = []): HeadHold {
  const { center: [cx, cy], distance, offsetX } = drawing
  const { left, top, scale, depth } = laid(trunk, drawing, painter)
  const { turn: { yaw, nod, roll }, ornaments } = painter.holding()
  const none: Vec3 = [0, 0, 0]
  // It is painted turned, and then leaned as a picture.
  const turned = (wide: number, lean: number, more = 1, slope = 0) => inOrder(rotation(none, [0, 1, 0], yaw), rotation(none, [1, 0, 0], nod * more), Float64Array.of(wide, 0, 0, 0, -slope, 1, 0, 0, 0, 0, 1, 0), rotation(none, [0, 0, 1], lean))
  const head = turned(1, roll)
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
    const { key, at, rests } = painter.ornaments[i]!
    const { moved, fit, rests: gone, gone: behind } = ornaments[i]!
    if (behind) return null
    const told = <Field extends 'nods' | 'armRests'>(field: Field) => ornament[field] ?? worn.find(({ ornament: each }) => each.key === key && each[field])?.ornament[field]
    const z = depth + transform(head, ...minus(seat.at, pivot))[2]
    const placed = at.map(point => minus(onSeat(point, seat), seat.at))
    /** Where each of its points is to be, as deep as `turn` has it, which a lean does not change. */
    const wanted = (turn: Affine) => at.map((point, k) => {
      const near = distance / (distance - z - transform(turn, ...placed[k]!)[2])
      return [((point[0] + moved[k]![0]) * scale + left - cx) / near + cx, -(((point[1] + moved[k]![1]) * scale + top - cy) / near + cy)] as const
    })
    let turn = head
    let lean = roll
    if (fit) {
      // Narrowed across as it is turned, and then leaned: a picture's own way, which keeps its lenses as high as they are.
      // They are as far up or down as they were drawn with the head there, and what hangs from them with them.
      const nods = told('nods')
      const more = nods ? nods[nod < 0 ? 0 : 1] / HEAD_NOD_RADIANS : 1
      const upright = turned(1, 0, more)
      const [[ax, ay], [bx, by]] = wanted(upright) as [readonly [number, number], readonly [number, number]]
      const [from, to] = placed.map(point => transform(upright, ...point)) as [Vec3, Vec3]
      const [across, up] = [to[0] - from[0], to[1] - from[1]]
      if (told('armRests') && Math.abs(across) >= 1) {
        // Rims stand as the head does; that the eyes are painted more level, or less, than what is turned so would have
        // them, and nearer each other, is taken up by the picture and not by turning them askew.
        const [right, down] = transform(rotation(none, [0, 0, 1], -roll), bx - ax, by - ay, 0)
        turn = turned(clamp(right / across, 1 / MOST_FIT, MOST_FIT), roll, more, (up - down) / across)
      }
      else {
        // One point above the other tells nothing of how wide it is.
        const wide = Math.abs(across) < 1 ? 1 : clamp(Math.sqrt(Math.max(0, (bx - ax) ** 2 + (by - ay) ** 2 - up * up)) / Math.abs(across), 1 / MOST_FIT, MOST_FIT)
        lean = Math.atan2(by - ay, bx - ax) - Math.atan2(up, across * wide)
        turn = turned(wide, lean, more)
      }
    }
    // Each of its points tells where the seat would be; it goes to the middle of what they say.
    let [x, y] = [0, 0]
    wanted(turn).forEach(([across, high], k) => {
      const off = transform(turn, ...placed[k]!)
      x += (across - off[0]) / at.length
      y += (high - off[1]) / at.length
    })
    const affine: Hold = placedAt(turn, seat.at, [x, y, z])
    const holder = worn.find(({ ornament: each }) => each.key === key && each.armRests)
    const glasses = ornament.armRests ? ornament : holder?.ornament
    const arms = fit && glasses && rests && gone && glasses.armRests!.map((rest, k): [number, number] | null => {
      const [on, by] = [rests[k], gone[k]]
      if (!rest || !on || !by) return null
      // Where the lenses would have it, and where that ear has been taken, as deep.
      const drawn = distance / (distance - rest[2])
      const [across, high, deep] = transform(affine, (on[0] + offsetX - cx) / drawn + cx, -((on[1] - cy) / drawn + cy), rest[2])
      const near = distance / (distance - deep)
      const [x, y] = [((on[0] + by[0]) * scale + left - cx) / near + cx - across, -(((on[1] + by[1]) * scale + top - cy) / near + cy) - high]
      // A painted ear stays nearer the face than a turned one: as far as that has the arm shorter, it goes on behind it.
      const [side, level, tilt] = [k === 0 ? -1 : 1, Math.cos(roll), Math.sin(roll)]
      const [from, , to] = glasses.box
      const behind = side * clamp(-side * (x * level + y * tilt), 0, BEHIND * (to - from))
      return [x + behind * level, y + behind * tilt]
    }) as [[number, number] | null, [number, number] | null]
    const pin = fit && ornament.swing?.joints[0]
    if (arms && ornament.armRests) return Object.assign(affine, { arms })
    // What is fixed to an arm goes with that, as one piece.
    const fixed = pin || worn.find(each => each.ornament === ornament)?.middle
    const [along, high] = arms && fixed ? alongArm({ arms }, holder?.rests?.at(fixed) ?? 0) : [0, 0]
    affine[3]! += along
    affine[7]! += high
    // What swings from glasses is no narrower for them, and hangs from where they are.
    return pin ? placedAt(turned(1, lean), pin, transform(affine, ...pin)) : affine
  }
}
