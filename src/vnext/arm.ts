// The shared arm: every figure's arms are posed in its measure, the wrist at the origin, the elbow at ELBOW and the
// shoulder 500 further up, and set on the figure's own shoulder afterwards. Skin, sleeves and bands round an arm are
// all turned by the same bones; the hand's fingers are in hand.ts.

import type { VnextArm, VnextManifest, VnextSide } from './format'
import type { Affine, Frame, Vec3 } from './math'
import type { VnextArmPose } from './pose'
import { clamp, compose, cross, DEG, identity, inOrder, mix, onLine, rotate, rotation, smoothstep, transform, unit } from './math'
import { VNEXT_HAND_SHAPES } from './pose'

export const ELBOW: Vec3 = [5, -429, 0]
const UPPER_ARM = 500
/** How the shared arm hangs. */
const HANG = { elbow: [0.1225, 0.9925] as const, forearmZ: -6.6, twist: 38 }
/** How the shared hand's fingers lie as it hangs: a figure's own (`curl`) are told from there. */
const RELAXED: readonly (readonly number[])[] = VNEXT_HAND_SHAPES.relaxed
const X: Vec3 = [1, 0, 0]
const Y: Vec3 = [0, 1, 0]
const Z: Vec3 = [0, 0, 1]
const ORIGIN: Vec3 = [0, 0, 0]
/** The forearm's own axis, from the elbow to the wrist: a hand turns about it. */
const FOREARM_AXIS = unit([-ELBOW[0], -ELBOW[1], -ELBOW[2]])
/** Which way the forearm points from the elbow, of a figure's own arm: out to its side, up, to the viewer. */
export function forearmWay({ forearm: [x, y, z] }: Pick<ResolvedArm, 'forearm'>): Vec3 {
  return rotate(rotate(rotate(FOREARM_AXIS, ORIGIN, X, x * DEG), ORIGIN, Y, y * DEG), ORIGIN, Z, z * DEG)
}
/** How far each side of the elbow the bend is spread. */
const BEND_REACH = 52
/** The elbow's point is as big as the bone makes it, however wide the cloth over it: past this much of it, it stands out no further. */
const POINT_MOST = 1.2
/**
 * The skin's own elbow. Turned about the middle of the arm alone it would be a ball as thick as the arm; a bent elbow
 * comes to a blunt point. How bent it is before it has one and by when it has all of it, degrees; how far from the
 * elbow, along the arm, its back leaves the straight for it; how far the point stands out, of the arm there; how far
 * toward the forearm it lies, of the bend; and how blunt it is, of the way to it.
 */
const POINTED = [18, 60] as const
const POINT_FROM = 85
const POINT_OUT = [0.98, 1.1] as const
const POINT_TO_FOREARM = 0.1
const POINT_BLUNT = [1.25, 0.55] as const
/** Folded right up (from here to here, degrees) the lines of the arm's back would cross far out: the tip is taken in, and is a small round. How far out it stands then and how blunt it is, as above. */
const FOLDS = [100, 145] as const
const FOLDED_OUT = 0.4
const FOLDED_BLUNT = 0.9
/** The point is narrower than the arm, across it too: by this much of it, and how far along the arm that goes. The inside of the bend stays as broad. */
const POINT_NARROW = 0.55
const POINT_NARROW_OVER = 45
/** A little bent it is round still: from here to here, degrees, it comes to its point. */
const SHARPENS = [45, 115] as const
/** An arm lifted so far that its skin is wrung shows its elbow from the side: by so many degrees of that it is as round as this, how far out it stands and how blunt it is. */
const EASED = 30
const EASED_OUT = 0.9
const EASED_BLUNT = 1
/** From the point the back of the arm runs straight, to the wrist and up to here: what flesh stands out past that goes round to the inside. */
const STRAIGHT_TO = [-790, -40] as const
const STRAIGHT = [0.75, 0.95] as const

/** In how many directions round it is told how far an arm reaches, and how far apart those are. */
const WAYS = 48
const WAY = 2 * Math.PI / WAYS

/** How far an arm's skin reaches from its middle, to the side and to the front, and in each direction round it, by height. */
export interface ArmReach { heights: number[], side: number[], front: number[], round: number[][] }

export function armReach(positions: Float32Array, ring: number): ArmReach {
  const reach: ArmReach = { heights: [], side: [], front: [], round: [] }
  for (let r = 0; r < positions.length / 3; r += ring) {
    const y = positions[r * 3 + 1]!
    let side = 0
    let front = 0
    for (let i = r; i < r + ring; i++) {
      side = Math.max(side, Math.abs(positions[i * 3]! - middleOf(y)))
      front = Math.max(front, Math.abs(positions[i * 3 + 2]!))
    }
    reach.heights.push(y)
    reach.side.push(side)
    reach.front.push(front)
    reach.round.push(Array.from({ length: WAYS }, (_, w) => {
      const [c, s] = [Math.cos(w * WAY), Math.sin(w * WAY)]
      let far = 0
      for (let i = r; i < r + ring; i++) far = Math.max(far, (positions[i * 3]! - middleOf(y)) * c + positions[i * 3 + 2]! * s)
      return far
    }))
  }
  return reach
}

/**
 * An arm turned further about its own length than the shoulder takes: by how much; how the upper arm lies for all that; and at a
 * height how much of it is not yet in the arm, and how much of the arm's shape stays where it was. The skin is turned within its
 * own flesh, before the bent elbow shapes it: turned after, its straight back would come round to another side as the arm goes
 * up, and the arm break off at the elbow.
 */
export interface Wring { by: number, upper: Frame, held: (y: number) => number, kept: (y: number) => number }

/** The arm's middle at a height: the elbow lies a little aside of the line from the shoulder to the wrist. */
const middleOf = (y: number) => ELBOW[0] * clamp(y / ELBOW[1], 0, 1)

/** On a curve from `a` to `b` that leaves and comes in as `u` and `v`. */
function curve(a: number, b: number, u: number, v: number, f: number): number {
  const g = f * f * (3 - 2 * f)
  return a + (b - a) * g + u * f * (1 - f) * (1 - f) - v * f * f * (1 - f)
}

/** An arm's pose worked out for one figure's arm: what its bones are turned by. */
export interface ResolvedArm {
  elbow: Vec3
  forearm: Vec3
  /** The hand's turn about the forearm; and that of what is worn on the arm, which was drawn with the hand hanging. */
  twist: number
  wornTwist: number
  wrist: [number, number]
  fingers: readonly (readonly number[])[]
  /** 1 while the arm hangs as it was drawn, 0 once it is well away from that. */
  near: number
  /** The same for how the hand is shaded, which goes little by little all the way up. */
  shade: number
  /** How thick the fingers are, of the shared hand's. */
  thin: number
  /** How long and broad the hand is, and how broad its wrist, of the shared one's. */
  size: { length: number, wrist: number, breadth: number }
  /** How long the fingers and the thumb are, of the shared hand's. */
  reach: readonly [number, number]
  /** How far down out of the sleeve the hand hangs. */
  out: number
}

/**
 * The pose on this figure's arm. Near hanging, the arm goes to exactly where it was drawn: its own upper arm's and
 * forearm's slant, its own wrist's bend, the hand turned and the fingers lying as its own.
 */
export function resolveArm(manifest: VnextManifest, side: VnextSide, pose: Readonly<VnextArmPose>): ResolvedArm {
  const arm = manifest.arms[side]
  const [sx, sy] = [arm.shoulder[0] - manifest.drawing.offsetX, -arm.shoulder[1]]
  const upperSlant = Math.atan2(sx - arm.elbow[0], arm.elbow[1] - sy)
  const foreSlant = Math.atan2(arm.elbow[0] - arm.wrist[0], arm.wrist[1] - arm.elbow[1])
  let elbow = unit(pose.elbow)
  const away = Math.acos(clamp(elbow[0] * HANG.elbow[0] + elbow[1] * HANG.elbow[1], -1, 1)) / DEG
  const near = (1 - smoothstep(4, 45, away)) * (1 - smoothstep(5, 60, Math.abs(180 - pose.forearm[0])))
  const drawn = arm.hand.hanging ?? arm.hand
  elbow = rotate(elbow, ORIGIN, Z, -(upperSlant - Math.asin(HANG.elbow[0])) * near)
  return {
    elbow,
    forearm: [pose.forearm[0], pose.forearm[1], pose.forearm[2] + (-foreSlant / DEG - HANG.forearmZ) * near],
    twist: pose.twist + near * (arm.hang - HANG.twist),
    wornTwist: pose.twist - HANG.twist,
    wrist: [pose.wrist[0] + near * arm.lean[0], pose.wrist[1] + near * arm.lean[1]],
    fingers: arm.curl && near > 0 ? pose.fingers.map((finger, f) => finger.map((v, i) => v + near * ((arm.curl![f]![i] ?? 0) - (RELAXED[f]![i] ?? 0)))) : pose.fingers,
    near,
    shade: 1 - smoothstep(0, 1, Math.max(away / 75, Math.abs(180 - pose.forearm[0]) / 150)),
    thin: mix(arm.hand.thin ?? 1, arm.hand.hanging?.thin ?? arm.hand.thin ?? 1, near),
    size: {
      length: mix(arm.hand.length, drawn.length, near),
      wrist: mix(arm.hand.wrist, drawn.wrist, near),
      breadth: mix(arm.hand.breadth, drawn.breadth, near),
    },
    reach: arm.hand.hanging ? [mix(arm.hand.reach?.[0] ?? 1, arm.hand.hanging.reach[0], near), mix(arm.hand.reach?.[1] ?? 1, arm.hand.hanging.reach[1], near)] : arm.hand.reach ?? [1, 1],
    out: near * (arm.hand.hanging?.out ?? 0),
  }
}

/** An arm's turn at one height: before the elbow's bend, how far its point stands out, and the bend and after; and how far along each is there. */
interface BoneTurn { before: Affine, bulge: number, after: Affine, reach: number, out: number, along: number, back: number, narrow: number, twisted: number, wrist: number, held: number, bent: number }

/** Numbers to a height in an ArmBones' table: the turn before the bend, the elbow's bulge, the turn of the bend and after. */
const ROW = 30
/** Heights between a table's rows; between two it is read on the line. */
const ROW_STEP = 2

/**
 * The turn of an arm's bones along its length, for a whole mesh at a time. The skin and what is worn (`worn`) twist
 * from how they were drawn; the hand (`hand`) also bends at the wrist.
 */
export class ArmBones {
  private readonly axis: Vec3
  private readonly angle: number
  private readonly last: Affine
  private readonly bulgeX: number
  private readonly bulgeZ: number
  private from = 0
  private rows = 0
  private table = new Float64Array(0)
  /** The table read at one height: a whole ring lies at the same. */
  private readonly here = new Float64Array(ROW)
  private hereAt = Number.NaN
  /** Each row's run of rows that are all turned the same, but for the bulge, or −1 where the next is turned otherwise; and the run `here` is of. */
  private runs = new Int32Array(0)
  private hereRun = -1

  /** Of the skin: how bent the elbow is, 0…1, and how far out its back lies there and at both ends of its straight run. */
  private readonly pointy: number = 0
  private readonly pointed: number = 0
  private readonly eased: number = 0
  private readonly backAt: number[] = []

  constructor(private readonly pose: ResolvedArm, private readonly what: 'worn' | 'hand' | 'skin', private readonly reach?: ArmReach, readonly wring?: Wring) {
    const [x, y, z] = pose.forearm
    let v = rotate(pose.elbow, ORIGIN, Z, -z * DEG)
    v = rotate(v, ORIGIN, Y, -y * DEG)
    v = rotate(v, ORIGIN, X, -x * DEG)
    const k = cross([0, -1, 0], v)
    this.axis = unit(k)
    this.angle = Math.atan2(Math.hypot(...k), -v[1])
    this.bulgeX = -this.axis[2]
    this.bulgeZ = this.axis[0]
    const place = identity()
    place[3] = -ELBOW[0] - UPPER_ARM * pose.elbow[0]
    place[7] = -ELBOW[1] - UPPER_ARM * pose.elbow[1]
    place[11] = -UPPER_ARM * pose.elbow[2]
    this.last = inOrder(rotation(ELBOW, X, x * DEG), rotation(ELBOW, Y, y * DEG), rotation(ELBOW, Z, z * DEG), place)
    if (what === 'skin') {
      if (wring) this.eased = smoothstep(0, EASED, Math.abs(wring.by) / DEG) * (1 - smoothstep(...FOLDS, this.angle / DEG))
      this.pointy = smoothstep(...POINTED, this.angle / DEG)
      this.pointed = POINT_NARROW * smoothstep(...SHARPENS, this.angle / DEG)
      this.backAt = [STRAIGHT_TO[0], ELBOW[1], STRAIGHT_TO[1]].map(y => this.reachAt(y))
    }
  }

  /** How far the skin reaches toward the elbow's point from its middle, at a height. */
  private reachAt(y: number): number {
    const { heights, side, front } = this.reach!
    const turn = -this.pose.wornTwist * DEG * smoothstep(-420, -30, y)
    const at = clamp(y, heights[0]!, heights.at(-1)!)
    const [sides, fronts] = [onLine(heights, side, at), onLine(heights, front, at)]
    const reach = (by: number) => {
      const [c, s] = [Math.cos(by), Math.sin(by)]
      const [x, z] = [c * this.bulgeX + s * this.bulgeZ, c * this.bulgeZ - s * this.bulgeX]
      const even = Math.hypot(sides * x, fronts * z)
      return this.eased > 0 ? mix(even, this.reachToward(at, Math.atan2(z, x)), this.eased) : even
    }
    const { wring } = this
    return wring && wring.held(y) !== 0 ? mix(reach(turn - wring.held(y)), reach(turn), wring.kept(y)) : reach(turn)
  }

  /** How far the arm as it is reaches in a direction round it: it may lie more to one side of its bones than to the other. */
  private reachToward(y: number, angle: number): number {
    const { heights, round } = this.reach!
    let j = 1
    while (j < heights.length - 1 && heights[j]! < y) j++
    const at = angle / WAY + WAYS
    const w = Math.floor(at)
    const on = (r: number) => mix(round[r]![w % WAYS]!, round[r]![(w + 1) % WAYS]!, at - w)
    return mix(on(j - 1), on(j), clamp((y - heights[j - 1]!) / (heights[j]! - heights[j - 1]! || 1), 0, 1))
  }

  /** The skin's elbow at a height: how far it reaches there; how much further out and along the arm its back goes, to the point; and how far the arm goes in to keep its back straight. */
  private skinAt(y: number, bent: number): [number, number, number, number] {
    if (this.pointy === 0) return [1, 0, 0, 0]
    const reach = this.reachAt(y)
    const back = this.backTo(y, reach)
    const s = y - ELBOW[1]
    if (Math.abs(s) >= POINT_FROM) return [reach, 0, 0, back]
    // In the plane of the bend, half way between the two bones: x out, y toward the forearm.
    const half = this.angle / 2
    const side = s < 0 ? -1 : 1
    const end = ELBOW[1] + side * POINT_FROM
    const far = this.reachAt(end)
    const wide = far - this.backTo(end, far)
    const [c, d] = [Math.cos(half), Math.sin(half)]
    const [qx, qy] = [wide * c - POINT_FROM * d, side * (wide * d + POINT_FROM * c)]
    const sharp = smoothstep(...SHARPENS, this.angle / DEG)
    const folded = smoothstep(...FOLDS, this.angle / DEG)
    const { eased } = this
    const drawnBlunt = mix(mix(...POINT_BLUNT, sharp), FOLDED_BLUNT, folded)
    const blunt = mix(drawnBlunt, Math.max(drawnBlunt, EASED_BLUNT), eased)
    const at = this.angle * POINT_TO_FOREARM * sharp
    const drawnTip = mix(mix(...POINT_OUT, sharp), FOLDED_OUT, folded) * this.backAt[1]!
    const tip = eased > 0 ? mix(drawnTip, Math.min(drawnTip, EASED_OUT * this.besideElbow()), eased) : drawnTip
    const [tx, ty] = [tip * Math.cos(at), tip * Math.sin(at)]
    const way = Math.hypot(qx - tx, qy - ty)
    const f = Math.abs(s) / POINT_FROM
    const x = curve(tx, qx, -Math.sin(at) * side * blunt * way, -d * way, f)
    const z = curve(ty, qy, Math.cos(at) * side * blunt * way, side * c * way, f)
    const phi = this.angle * (0.5 - bent)
    const [n, m] = [Math.cos(phi), Math.sin(phi)]
    return [reach, (x * n + z * m - reach + back) * this.pointy, (z * n - x * m - s) * this.pointy, back]
  }

  /** How far out the arm's back lies at its elbow, or where the point begins on both sides of that if it is less: an elbow broader than the arm would be a corner. */
  private besideElbow(): number {
    const [above, below] = [-1, 1].map((side) => {
      const y = ELBOW[1] + side * POINT_FROM
      const reach = this.reachAt(y)
      return reach - this.backTo(y, reach)
    })
    return Math.min(this.backAt[1]!, (above! + below!) / 2)
  }

  private backTo(y: number, reach: number): number {
    const [top, elbow, wrist] = this.backAt as [number, number, number]
    const down = y > ELBOW[1] ? 1 : 0
    const f = clamp((y - ELBOW[1]) / (STRAIGHT_TO[down] - ELBOW[1]), 0, 1)
    return Math.max(0, reach - mix(elbow, down ? wrist : top, f)) * STRAIGHT[down] * this.pointy
  }

  /** The bones' turn at one height of the arm; `near` is that at another, whose parts are taken where they are the same. */
  private at(y: number, near?: BoneTurn): BoneTurn {
    const twisted = smoothstep(-420, -30, y)
    const wrist = this.what === 'hand' ? smoothstep(-30, 26, y) : 0
    const held = this.wring?.held(y) ?? 0
    const bent = 1 - smoothstep(ELBOW[1] - BEND_REACH, ELBOW[1] + BEND_REACH, y)
    let before = near?.before
    if (!before || near!.twisted !== twisted || near!.wrist !== wrist || near!.held !== held) {
      before = rotation(ORIGIN, FOREARM_AXIS, (this.what === 'hand' ? this.pose.twist : this.pose.wornTwist) * DEG * twisted)
      if (this.what === 'hand') before = inOrder(rotation(ORIGIN, X, this.pose.wrist[0] * DEG * wrist), rotation(ORIGIN, Z, this.pose.wrist[1] * DEG * wrist), before)
      if (held !== 0) before = inOrder(rotation(ELBOW, Y, held), before)
    }
    const [reach, out, along, back] = this.what === 'skin' ? this.skinAt(y, bent) : [1, 0, 0, 0]
    return {
      twisted,
      wrist,
      held,
      bent,
      before,
      reach,
      out,
      along,
      back,
      narrow: this.pointed * Math.exp(-(((y - ELBOW[1]) / POINT_NARROW_OVER) ** 2)),
      // The elbow's point stands out as it bends.
      bulge: Math.exp(-(((y - ELBOW[1]) / 27) ** 2)) * 27 * Math.sin(this.angle / 2) * (1 - this.pointy),
      after: near?.bent === bent ? near.after : compose(this.last, rotation(ELBOW, this.axis, this.angle * bent)),
    }
  }

  /** One point of the arm, turned. */
  point(x: number, y: number, z: number): Vec3 {
    const { before, bulge, after, reach, out, along, back, narrow } = this.at(y)
    const p = transform(before, x, y, z)
    const aside = (p[0] - ELBOW[0]) * this.bulgeX + p[2] * this.bulgeZ
    const h = clamp(aside / 45, 0, POINT_MOST)
    const atBack = clamp(aside / reach, 0, 1) ** 2
    const far = bulge * h * h + out * atBack - back
    const across = ((p[0] - ELBOW[0]) * this.bulgeZ - p[2] * this.bulgeX) * narrow * smoothstep(-1, 1, aside / reach)
    return transform(after, p[0] + this.bulgeX * far - this.bulgeZ * across, p[1] + along * atBack, p[2] + this.bulgeZ * far + this.bulgeX * across)
  }

  /** How the bone lies at a height of the arm. */
  frame(y: number): Frame {
    const o = this.point(0, y, 0)
    const along = (x: number, up: number, z: number): Vec3 => {
      const p = this.point(x, y + up, z)
      return [(p[0] - o[0]) / 50, (p[1] - o[1]) / 50, (p[2] - o[2]) / 50]
    }
    return [along(50, 0, 0), along(0, 50, 0), along(0, 0, 50)]
  }

  /** Works the turns out for heights `low`…`high`, for apply(). */
  prepare(low: number, high: number): this {
    this.from = Math.floor(low)
    this.rows = Math.ceil((high - this.from) / ROW_STEP) + 2
    this.table = new Float64Array(this.rows * ROW)
    this.runs = new Int32Array(this.rows).fill(-1)
    let turn: BoneTurn | undefined
    for (let r = 0, run = 0; r < this.rows; r++) {
      const last = turn
      turn = this.at(this.from + r * ROW_STEP, last)
      if (last && turn.before === last.before && turn.after === last.after && turn.out === last.out && turn.along === last.along && turn.back === last.back && turn.narrow === last.narrow) this.runs[r - 1] = run
      else run++
      this.table.set(turn.before, r * ROW)
      this.table[r * ROW + 12] = turn.bulge
      this.table.set(turn.after, r * ROW + 13)
      this.table[r * ROW + 25] = turn.reach
      this.table[r * ROW + 26] = turn.out
      this.table[r * ROW + 27] = turn.along
      this.table[r * ROW + 28] = turn.back
      this.table[r * ROW + 29] = turn.narrow
    }
    return this
  }

  private read(y: number): void {
    this.hereAt = y
    const { table, here } = this
    const at = Math.min(this.rows - 1 - 1e-6, Math.max(0, (y - this.from) / ROW_STEP))
    const row = Math.floor(at)
    const a = row * ROW
    const run = this.runs[row]!
    if (run >= 0 && run === this.hereRun) {
      here[12] = table[a + 12]! + (table[a + ROW + 12]! - table[a + 12]!) * (at - row)
      return
    }
    this.hereRun = run
    for (let i = 0; i < ROW; i++) here[i] = table[a + i]! + (table[a + ROW + i]! - table[a + i]!) * (at - row)
  }

  /** Turns the point at `out[o]` by the bones at height `y`, which is where it lay on the arm before its finger bent. */
  apply(out: Float32Array, o: number, y: number): void {
    if (y !== this.hereAt) this.read(y)
    const m = this.here
    const x = out[o]!
    const v = out[o + 1]!
    const z = out[o + 2]!
    let px = m[0]! * x + m[1]! * v + m[2]! * z + m[3]!
    let py = m[4]! * x + m[5]! * v + m[6]! * z + m[7]!
    let pz = m[8]! * x + m[9]! * v + m[10]! * z + m[11]!
    const aside = (px - ELBOW[0]) * this.bulgeX + pz * this.bulgeZ
    const h = clamp(aside / 45, 0, POINT_MOST)
    const atBack = clamp(aside / m[25]!, 0, 1) ** 2
    const far = m[12]! * h * h + m[26]! * atBack - m[28]!
    const across = m[29]! === 0 ? 0 : ((px - ELBOW[0]) * this.bulgeZ - pz * this.bulgeX) * m[29]! * smoothstep(-1, 1, aside / m[25]!)
    px += this.bulgeX * far - this.bulgeZ * across
    pz += this.bulgeZ * far + this.bulgeX * across
    py += m[27]! * atBack
    out[o] = m[13]! * px + m[14]! * py + m[15]! * pz + m[16]!
    out[o + 1] = m[17]! * px + m[18]! * py + m[19]! * pz + m[20]!
    out[o + 2] = m[21]! * px + m[22]! * py + m[23]! * pz + m[24]!
  }
}

/** From the shared arm's space to the figure's, before the trunk carries it. */
export function armPlacement(manifest: VnextManifest, side: VnextSide): Affine {
  const arm: VnextArm = manifest.arms[side]
  const middle = manifest.drawing.center[0]
  const mirror = side === 0 ? 1 : -1
  return Float64Array.of(
    mirror * arm.scale, 0, 0, middle + mirror * (arm.shoulder[0] - middle),
    0, arm.scale, 0, arm.shoulder[1],
    0, 0, arm.scale, arm.shoulder[2],
  )
}
