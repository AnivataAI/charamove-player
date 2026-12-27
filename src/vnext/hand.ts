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
/** How far each finger closes toward the others in a fist. */
const SHUT = [-11, -2, 4, 9]
/** Weights below this do not count. */
const LEAST = 0.002

interface Joint { at: Vec3, along: Vec3, axis: Vec3 }

export class HandRig {
  /** Four numbers an entry: a finger's weight, then its joints'. An entry's vertex is in `vertex`, in rising order. */
  private readonly weights: Float32Array
  private readonly vertex: Uint16Array
  private readonly finger: Uint8Array
  private readonly joints: Joint[][]

  constructor(private readonly hand: Omit<VnextHand, 'front' | 'back'>) {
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
        weights.push(share, hand.weights[w]!, hand.weights[w + 1]!, hand.weights[w + 2]!)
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
    const rest = this.hand.positions
    out.fill(0)
    const point = new Float64Array(3)
    /** A full bend's sine and cosine are shared by every vertex wholly past the joint. */
    const turns = pose.fingers.map((a, f) => this.turnsOf(a, f))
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
      if (f < 4) this.flesh(point, pose.fingers[f]!, f, w0, w1, w2)
      const turn = turns[f]!
      turn[0]!(point, w2)
      turn[1]!(point, w1)
      for (let i = 2; i < turn.length; i++) turn[i]!(point, w0)
      out[v]! += share * point[0]
      out[v + 1]! += share * point[1]
      out[v + 2]! += share * point[2]
    }
  }

  /** A finger's flesh as it bends: it swells about the bone, its pad and its knuckles stand out, and it closes toward the others. */
  private flesh(p: Float64Array, a: readonly number[], f: number, w0: number, w1: number, w2: number): void {
    const bent = Math.min(1, (a[0]! + a[1]!) / 170)
    const x = p[0]!
    const y = p[1]!
    const z = p[2]!
    const joint = this.joints[f]![w2 > 0.5 ? 2 : w1 > 0.5 ? 1 : 0]!
    const ex = x - joint.at[0]
    const ey = y - joint.at[1]
    const ez = z - joint.at[2]
    const d = ex * joint.along[0] + ey * joint.along[1] + ez * joint.along[2]
    const on = smoothstep(0.1, 0.9, w0)
    const swell = SWELL * bent * on
    p[0] = x + (ex - joint.along[0] * d) * swell + SHUT[f]! * bent * smoothstep(20, 120, y)
    p[1] = y + (ey - joint.along[1] * d) * swell
    let out = z + (ez - joint.along[2] * d) * swell * 0.6 + PAD * bent * on * Math.min(1, Math.max(0, ez / 10))
    for (let i = 1; i < 3; i++) {
      const w = i === 1 ? w1 : w2
      const behind = Math.min(1, Math.max(0, (this.joints[f]![i]!.at[2] - z + 3) / 10))
      out -= 4 * w * (1 - w) * behind * KNUCKLES[i]! * KNUCKLE_SHARE[f]! * Math.sin(Math.max(0, a[i]!) * DEG / 2)
    }
    p[2] = out
  }

  /** A finger's turns in the order they are made: the end joint by its weight, the middle joint by its, then the rest by the knuckle's. */
  private turnsOf(a: readonly number[], f: number): ((p: Float64Array, weight: number) => void)[] {
    const [base, middle, end] = this.joints[f] as [Joint, Joint, Joint]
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
