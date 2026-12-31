// The shared hand's fingers. Each vertex goes with one or more fingers and, down each finger, with its three joints;
// a finger bends about its joints from the tip in, and swells and closes up a little as flesh does.

import type { ResolvedArm } from './arm'
import type { VnextHand } from './load'
import type { Vec3 } from './math'
import { cross, DEG, rotation, smoothstep, unit } from './math'

const PAD = 8
const SWELL = 0.04
/** How far a bent knuckle, middle and end joint stand out. */
const KNUCKLES = [0, 3.5, 3]
const KNUCKLE_SHARE = [1, 1, 0.85, 0.45]
/** Of a hand painted by its shape, that shows how its fingers fold: the same, and over how much less its joints bend on the finger's back. What holds something, the inner side, stays. */
const SHARP_KNUCKLES = [1.2, 6.5, 4.5]
const SHARP = 0.55
/** How far each finger closes toward the others in a fist. */
const SHUT = [-11, -2, 4, 9]
/** How much thinner still a thinned finger is at its tip. */
const TAPER = 2.2
/** How far each finger's tip is bowed where a hand hangs, of its length: the first outward, those behind it in toward the palm. */
const BOWED = [-0.1, 0.05, 0.08, 0.08, 0]
/** Over how much of the shorter bone at it, on either side, a finger's middle and end joint bend: over less, a bent finger is three straight sticks. */
const ROUND = 0.45
/** Weights below this do not count. */
const LEAST = 0.002

interface Shape { positions: Float32Array, joints: Joint[][] }
interface Joint { at: Vec3, along: Vec3, axis: Vec3 }

/**
 * How a hand is shaded where it hangs, seen from its thumb: 1 on the three fingers behind the first, which lie in its
 * shade, on their backs growing to that from the knuckle down; a half on the hand itself, where the hollow of the palm does too; down to −1 toward the tips of the first finger and the thumb, which are flushed.
 */
export function handShade(hand: Pick<VnextHand, 'count' | 'weights' | 'positions' | 'joints' | 'painted'>): Float32Array {
  return Float32Array.from({ length: hand.count }, (_, v) => {
    const of = (f: number, joint: number) => hand.weights[v * 20 + f]! * hand.weights[v * 20 + 5 + f * 3 + joint]!
    /** How far down one of its bones, from its near end to its far one. */
    const along = (f: number, bone: number) => {
      const [from, to] = [hand.joints[f]![bone]!, hand.joints[f]![bone + 1]!]
      const way = [0, 1, 2].map(z => to[z]! - from[z]!)
      return way.reduce((sum, d, z) => sum + d * (hand.positions[v * 3 + z]! - from[z]!), 0) / way.reduce((sum, d) => sum + d * d, 0)
    }
    const back = 1 - smoothstep(0.2, 0.7, hand.painted[v * 3 + 2]!)
    const behind = [1, 2, 3].reduce((sum, f) => sum + of(f, 0) * (1 - 0.5 * back * (1 - smoothstep(-0.1, 0.9, along(f, 0)))), 0)
    const near = of(0, 0) + of(4, 0)
    const height = hand.positions[v * 3 + 1]!
    const hollow = 0.5 * smoothstep(20, 50, height) * Math.max(0, 1 - 1.5 * near)
    /** On its last bone, from a little before it. */
    const tip = (f: number) => of(f, 0) * smoothstep(-0.5, 0.9, along(f, 2))
    return Math.max(behind, hollow) - tip(0) - tip(4)
  })
}

/** Of a hand painted by its shape: where on it each vertex is. */
export interface HandPlaces {
  /** Four to a vertex: how far across its finger it is, of the finger's half width; how far down it, a bone to 1; which finger; and how surely it is that one's, 0 on the palm. */
  on: Float32Array
  /** Three to a vertex, on its finger's nail: across and along it, 1 at its edge, along less than none at its root; and how far it is on the finger's back, of its half thickness. */
  nail: Float32Array
}

/** The nail is so broad, of the finger, begins so far down the last bone and ends so far short of the finger's end, of what is left. */
const NAIL = { broad: 0.70, from: 0.30, to: 0.93 }
/** The same of the thumb, that is seen from its broad side. */
const THUMB_NAIL = { broad: 0.74, from: 0.36, to: 0.93 }
/** The thumb's back is where its nail is: away from where it closes to. */
const THUMB_PAD: Vec3 = unit([-0.62, 0.34, 0.70])

export function handPlaces({ count, weights, positions, joints }: Pick<VnextHand, 'count' | 'weights' | 'positions' | 'joints'>): HandPlaces {
  const [on, nail] = [new Float32Array(count * 4), new Float32Array(count * 3)]
  const bones = joints.map((points, f) => [0, 1, 2].map((i) => {
    const [a, b] = [points[i]!, points[i + 1]!]
    const way: Vec3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]]
    const along = unit(way)
    const pad: Vec3 = f < 4 ? [0, 0, 1] : THUMB_PAD
    const across = unit(cross(along, pad))
    return { a, along, size: Math.hypot(...way), across, back: unit(cross(along, across)) }
  }))
  const dot = (a: readonly number[], b: readonly number[]) => a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!
  const from = (v: number, a: readonly number[]): Vec3 => [positions[v * 3]! - a[0]!, positions[v * 3 + 1]! - a[1]!, positions[v * 3 + 2]! - a[2]!]
  /** How broad and thick each finger's last bone is, and how far its flesh goes past where it begins. */
  const ends = bones.map((each, f) => {
    const { a, along, across, back, size } = each[2]!
    let [wide, thick, far] = [1, 1, size]
    for (let v = 0; v < count; v++) {
      if (weights[v * 20 + f]! < 0.9) continue
      const e = from(v, a)
      const t = dot(e, along)
      if (t < 0) continue
      far = Math.max(far, t)
      if (t > size * 0.6) continue
      wide = Math.max(wide, Math.abs(dot(e, across)))
      thick = Math.max(thick, Math.abs(dot(e, back)))
    }
    return { wide, thick, far }
  })
  for (let v = 0; v < count; v++) {
    let f = 0
    for (let g = 1; g < 5; g++) {
      if (weights[v * 20 + g]! > weights[v * 20 + f]!) f = g
    }
    const each = bones[f]!
    let down = 0
    let bone = each[0]!
    for (let i = 0; i < 3; i++) {
      const at = dot(from(v, each[i]!.a), each[i]!.along) / each[i]!.size
      if (i > 0 && at < 0) break
      bone = each[i]!
      down = i + Math.min(i < 2 ? 1 : 2, at)
    }
    const { wide, thick, far } = ends[f]!
    on.set([dot(from(v, bone.a), bone.across) / wide, down, f, weights[v * 20 + f]! * smoothstep(0.1, 0.9, weights[v * 20 + 5 + f * 3]!)], v * 4)
    const last = each[2]!
    const e = from(v, last.a)
    const shape = f < 4 ? NAIL : THUMB_NAIL
    const [root, tip] = [shape.from * far, shape.to * far]
    nail.set([dot(e, last.across) / (shape.broad * wide), (dot(e, last.along) - (root + tip) / 2) / ((tip - root) / 2), dot(e, last.back) / thick], v * 3)
  }
  return { on, nail }
}

/** How far a point has come round a finger's joint: evenly over a length of the finger, no sooner than its weight has it begin at the knuckle. */
function bentRound(joints: readonly (readonly number[])[], j: number, p: readonly number[], weight: number, sharp: boolean): number {
  const [before, at, after] = [joints[j - 1]!, joints[j]!, joints[j + 1]!]
  const [near, far] = [Math.hypot(...at.map((v, z) => v - before[z]!)), Math.hypot(...at.map((v, z) => after[z]! - v))]
  const way = after.map((v, z) => (v - at[z]!) / far + (at[z]! - before[z]!) / near)
  const size = Math.hypot(...way)
  const down = way.reduce((sum, d, z) => sum + d / size * (p[z]! - at[z]!), 0)
  const wide = ROUND * Math.min(near, far) * (sharp ? 1 - (1 - SHARP) * smoothstep(-2, 6, at[2]! - p[2]!) : 1)
  return Math.abs(down) > wide * 1.6 ? weight : smoothstep(-wide, wide, down)
}

export class HandRig {
  /** Four numbers an entry: a finger's weight, then its joints'. An entry's vertex is in `vertex`, in rising order. */
  private readonly weights: Float32Array
  private readonly vertex: Uint16Array
  private readonly finger: Uint8Array
  private readonly joints: Joint[][]
  private readonly shapes = new Map<string, Shape>()

  constructor(private readonly hand: Omit<VnextHand, 'front' | 'back'>, private readonly sharp = false) {
    const vertex: number[] = []
    const finger: number[] = []
    const weights: number[] = []
    for (let v = 0; v < hand.count; v++) {
      for (let f = 0; f < 5; f++) {
        const share = hand.weights[v * 20 + f]!
        if (share < LEAST) continue
        vertex.push(v)
        finger.push(f)
        const w = v * 20 + 5 + f * 3
        const at = [hand.positions[v * 3]!, hand.positions[v * 3 + 1]!, hand.positions[v * 3 + 2]!]
        weights.push(share, hand.weights[w]!, bentRound(hand.joints[f]!, 1, at, hand.weights[w + 1]!, sharp && f < 4), bentRound(hand.joints[f]!, 2, at, hand.weights[w + 2]!, sharp && f < 4))
      }
    }
    this.vertex = Uint16Array.from(vertex)
    this.finger = Uint8Array.from(finger)
    this.weights = Float32Array.from(weights)
    this.joints = hand.joints.map((points, f) => [0, 1, 2].map((i) => {
      const a = points[i]!
      const b = points[i + 1]!
      const along = unit([b[0] - a[0], b[1] - a[1], b[2] - a[2]])
      // Where a pad faces: a finger's to the viewer, the thumb's across the palm.
      return { at: a, along, axis: unit(cross(along, f < 4 ? [0, 0, 1] : unit([-0.62, 0.34, 0.70]))) }
    }))
  }

  /** The whole hand's vertices with the fingers bent, three numbers each, into `out`. */
  bend(pose: ResolvedArm, out: Float32Array): void {
    const { positions: rest, joints } = this.shapeOf(pose)
    out.fill(0)
    const point = new Float64Array(3)
    /** A full bend's sine and cosine are shared by every vertex wholly past the joint. */
    const turns = pose.fingers.map((a, f) => this.turnsOf(a, joints[f]!, f))
    for (let e = 0; e < this.vertex.length; e++) {
      const v = this.vertex[e]! * 3
      const f = this.finger[e]!
      const share = this.weights[e * 4]!
      const w0 = this.weights[e * 4 + 1]!
      const w1 = this.weights[e * 4 + 2]!
      const w2 = this.weights[e * 4 + 3]!
      point[0] = rest[v]!
      point[1] = rest[v + 1]!
      point[2] = rest[v + 2]!
      if (f < 4) this.flesh(point, pose.fingers[f]!, joints[f]!, f, w0, w1, w2)
      const turn = turns[f]!
      turn[0]!(point, w2)
      turn[1]!(point, w1)
      for (let i = 2; i < turn.length; i++) turn[i]!(point, w0)
      out[v]! += share * point[0]
      out[v + 1]! += share * point[1]
      out[v + 2]! += share * point[2]
    }
    if (pose.out) {
      for (let v = 1; v < out.length; v += 3) out[v]! += pose.out * smoothstep(-60, 0, rest[v]!)
    }
  }

  /** The nearest point of a finger's bones, from joint to joint without a break, and how far down the finger that is, 0 to 1. */
  private onBones(f: number, x: number, y: number, z: number): { near: Vec3, down: number } {
    const points = this.hand.joints[f]!
    const sizes = [0, 1, 2].map(i => Math.hypot(...[0, 1, 2].map(k => points[i + 1]![k]! - points[i]![k]!)))
    const whole = sizes[0]! + sizes[1]! + sizes[2]!
    let best = Infinity
    let near: Vec3 = points[0]!
    let down = 0
    let before = 0
    for (let i = 0; i < 3; i++) {
      const [a, b] = [points[i]!, points[i + 1]!]
      const at = ((x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1]) + (z - a[2]) * (b[2] - a[2])) / sizes[i]! ** 2
      // Past either end the bones go straight on.
      const t = Math.max(i === 0 ? -1 : 0, Math.min(i === 2 ? 1.5 : 1, at))
      const here: Vec3 = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
      const far = (x - here[0]) ** 2 + (y - here[1]) ** 2 + (z - here[2]) ** 2
      if (far < best) {
        best = far
        near = here
        down = (before + t * sizes[i]!) / whole
      }
      before += sizes[i]!
    }
    return { near, down: Math.min(1.05, down) }
  }

  /** The hand unbent, its fingers and thumb as long and as thick as this figure's, and a little thinner still toward their tips: drawn ones run to a point. */
  private shapeOf({ thin, reach, near: bow }: ResolvedArm): Shape {
    if (thin === 1 && bow === 0 && reach[0] === 1 && reach[1] === 1) return { positions: this.hand.positions, joints: this.joints }
    const key = `${thin} ${reach} ${bow}`
    const known = this.shapes.get(key)
    if (known) return known
    const rest = this.hand.positions
    const out = rest.slice()
    const chains = this.hand.joints.map((points, f) => {
      const [from, to] = [points[0]!, points[3]!]
      const way = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as Vec3
      return { from, along: unit(way), size: Math.hypot(...way), more: reach[f < 4 ? 0 : 1] - 1 }
    })
    /** How much further down its finger a point goes. */
    const further = (f: number, x: number, y: number, z: number): number => {
      const { from, along, size, more } = chains[f]!
      const down = (x - from[0]) * along[0] + (y - from[1]) * along[1] + (z - from[2]) * along[2]
      return more * Math.min(size * 1.2, Math.max(0, down))
    }
    for (let e = 0; e < this.vertex.length; e++) {
      const v = this.vertex[e]! * 3
      const f = this.finger[e]!
      const { near, down } = this.onBones(f, rest[v]!, rest[v + 1]!, rest[v + 2]!)
      // The thumb is seen from its broad side and has less to lose.
      const least = f === 4 ? Math.sqrt(thin) : thin
      const share = this.weights[e * 4]!
      const less = share * (1 - least * (1 - (1 - least) * TAPER * down * down)) * smoothstep(-0.12, 0.22, down)
      const more = share * further(f, rest[v]!, rest[v + 1]!, rest[v + 2]!)
      const bend = share * bow * BOWED[f]! * chains[f]!.size * down * down
      for (let z = 0; z < 3; z++) out[v + z]! += chains[f]!.along[z]! * more - (rest[v + z]! - near[z]!) * less
      out[v + 2]! += bend
    }
    const joints = this.joints.map((finger, f) => finger.map((joint) => {
      const more = further(f, ...joint.at)
      return { ...joint, at: joint.at.map((v, z) => v + chains[f]!.along[z]! * more) as Vec3 }
    }))
    if (this.shapes.size > 40) this.shapes.clear()
    const shape = { positions: out, joints }
    this.shapes.set(key, shape)
    return shape
  }

  /** A finger's flesh as it bends: it swells about the bone, its pad and its knuckles stand out, and it closes toward the others. */
  private flesh(p: Float64Array, a: readonly number[], joints: readonly Joint[], f: number, w0: number, w1: number, w2: number): void {
    const bent = Math.min(1, (a[0]! + a[1]!) / 170)
    const x = p[0]!
    const y = p[1]!
    const z = p[2]!
    const joint = joints[w2 > 0.5 ? 2 : w1 > 0.5 ? 1 : 0]!
    const ex = x - joint.at[0]
    const ey = y - joint.at[1]
    const ez = z - joint.at[2]
    const d = ex * joint.along[0] + ey * joint.along[1] + ez * joint.along[2]
    const on = smoothstep(0.1, 0.9, w0)
    const swell = SWELL * bent * on
    p[0] = x + (ex - joint.along[0] * d) * swell + SHUT[f]! * bent * smoothstep(20, 120, y)
    p[1] = y + (ey - joint.along[1] * d) * swell
    let out = z + (ez - joint.along[2] * d) * swell * 0.6 + PAD * bent * on * Math.min(1, Math.max(0, ez / 10))
    const knuckles = this.sharp ? SHARP_KNUCKLES : KNUCKLES
    for (let i = this.sharp ? 0 : 1; i < 3; i++) {
      const w = i === 0 ? w0 : i === 1 ? w1 : w2
      const behind = Math.min(1, Math.max(0, (joints[i]!.at[2] - z + 3) / 10))
      out -= 4 * w * (1 - w) * behind * knuckles[i]! * KNUCKLE_SHARE[f]! * Math.sin(Math.max(0, a[i]!) * DEG / 2)
    }
    p[2] = out
  }

  /** A finger's turns in the order they are made: the end joint by its weight, the middle joint by its, then the rest by the knuckle's. */
  private turnsOf(a: readonly number[], joints: readonly Joint[], f: number): ((p: Float64Array, weight: number) => void)[] {
    const [base, middle, end] = joints as [Joint, Joint, Joint]
    const list = [turnAbout(end.at, end.axis, a[2]!), turnAbout(middle.at, middle.axis, a[1]!)]
    if (f < 4) {
      const shut = SHUT[f]! * Math.min(1, (a[0]! + a[1]!) / 170)
      list.push(turnAbout([base.at[0] + shut, base.at[1], base.at[2]], base.axis, a[0]!), turnAbout(base.at, [0, 0, 1], a[3]!))
    }
    else {
      list.push(
        turnAbout(base.at, base.along, a[4] ?? 0),
        turnAbout(base.at, base.axis, a[0]!),
        turnAbout(base.at, [1, 0, 0], a[3]!),
        turnAbout(base.at, [0, 1, 0], -(a[5] ?? 0)),
      )
    }
    return list
  }
}

/** Turns a point `weight` of `degrees` about the axis `k` through `o`. */
function turnAbout(o: Vec3, k: Vec3, degrees: number): (p: Float64Array, weight: number) => void {
  if (degrees === 0) return () => {}
  const angle = degrees * DEG
  const whole = rotation(o, k, angle)
  return (p, weight) => {
    if (weight === 0) return
    const x = p[0]!
    const y = p[1]!
    const z = p[2]!
    if (weight === 1) {
      p[0] = whole[0]! * x + whole[1]! * y + whole[2]! * z + whole[3]!
      p[1] = whole[4]! * x + whole[5]! * y + whole[6]! * z + whole[7]!
      p[2] = whole[8]! * x + whole[9]! * y + whole[10]! * z + whole[11]!
      return
    }
    const c = Math.cos(angle * weight)
    const s = Math.sin(angle * weight)
    const vx = x - o[0]
    const vy = y - o[1]
    const vz = z - o[2]
    const d = (k[0] * vx + k[1] * vy + k[2] * vz) * (1 - c)
    p[0] = o[0] + vx * c + (k[1] * vz - k[2] * vy) * s + k[0] * d
    p[1] = o[1] + vy * c + (k[2] * vx - k[0] * vz) * s + k[1] * d
    p[2] = o[2] + vz * c + (k[0] * vy - k[1] * vx) * s + k[2] * d
  }
}
