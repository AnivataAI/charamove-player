// The hips as cloth feels them: one oval over another, measured on the pelvis's own surface, that go with the hips.

import type { Affine } from './math'

const LAYERS = 20
/** Numbers to a layer: the middle, x and z, and one over how far it reaches from there to either side, to the front and to the back. */
const OVAL = 5

export class RoundHips {
  private readonly ovals = new Float64Array(LAYERS * OVAL)
  private readonly top: number
  private readonly tall: number
  private readonly before = new Float64Array(12)
  private readonly now = new Float64Array(12)
  private readonly at = new Float64Array(12)
  /** One over how much longer each of its three ways is there, squared: a breath makes a trunk wider. */
  private readonly wider = new Float64Array(3)
  /** The oval at the height last asked for. */
  private readonly oval = new Float64Array(OVAL)

  constructor(positions: Float32Array) {
    let [low, top] = [Infinity, -Infinity]
    for (let o = 1; o < positions.length; o += 3) {
      low = Math.min(low, positions[o]!)
      top = Math.max(top, positions[o]!)
    }
    this.top = top
    this.tall = (top - low) / LAYERS
    for (let k = 0; k < LAYERS; k++) {
      let [left, right, back, front] = [Infinity, -Infinity, Infinity, -Infinity]
      for (let o = 0; o < positions.length; o += 3) {
        // Half a layer over each edge, so that none is empty.
        if (Math.abs((top - positions[o + 1]!) / this.tall - k - 0.5) > 1) continue
        left = Math.min(left, positions[o]!)
        right = Math.max(right, positions[o]!)
        back = Math.min(back, positions[o + 2]!)
        front = Math.max(front, positions[o + 2]!)
      }
      const middle = Math.min(front, Math.max(back, 0))
      if (right > left) this.ovals.set([(left + right) / 2, middle, 2 / (right - left), 1 / Math.max(1, front - middle), 1 / Math.max(1, middle - back)], k * OVAL)
    }
  }

  pose(affine: Affine): void {
    this.before.set(this.now)
    this.now.set(affine)
  }

  /** Has them stand a `share` of the way from the last pose() to this one. */
  between(share: number): void {
    const { at, before, now, wider } = this
    for (let i = 0; i < 12; i++) at[i] = before[i]! + (now[i]! - before[i]!) * share
    for (let i = 0; i < 3; i++) wider[i] = 1 / (at[i]! * at[i]! + at[i + 4]! * at[i + 4]! + at[i + 8]! * at[i + 8]!)
  }

  /**
   * Finds the oval so far down: from the middle of one layer to the middle of the next it goes over evenly, or what lies
   * there would be thrown out by the step between them as it slides past. Whether there is any.
   */
  private across(down: number): boolean {
    if (!(down >= 0 && down < LAYERS)) return false
    const { oval, ovals } = this
    const from = Math.min(LAYERS - 2, Math.max(0, Math.floor(down - 0.5)))
    const t = Math.min(1, Math.max(0, down - 0.5 - from))
    const o = from * OVAL
    oval[0] = ovals[o]! + (ovals[o + 5]! - ovals[o]!) * t
    oval[1] = ovals[o + 1]! + (ovals[o + 6]! - ovals[o + 1]!) * t
    oval[2] = ovals[o + 2]! + (ovals[o + 7]! - ovals[o + 2]!) * t
    oval[3] = ovals[o + 3]! + (ovals[o + 8]! - ovals[o + 3]!) * t
    oval[4] = ovals[o + 4]! + (ovals[o + 9]! - ovals[o + 4]!) * t
    return true
  }

  /** How far out a point that goes with the hips was drawn: 1 on them, less within, and `Infinity` above or below. */
  drawn(x: number, y: number, z: number): number {
    if (!this.across((this.top - y) / this.tall)) return Infinity
    const { oval } = this
    const u = (x - oval[0]!) * oval[2]!
    const w = z - oval[1]!
    const v = w * (w > 0 ? oval[3]! : oval[4]!)
    return Math.sqrt(u * u + v * v)
  }

  /** As drawn() tells it, how far out the point at `p[o]` is where they stand now. */
  far(p: Float64Array | Float32Array, o: number): number {
    const { at: m, wider } = this
    const x = p[o]! - m[3]!
    const y = p[o + 1]! - m[7]!
    const z = p[o + 2]! - m[11]!
    return this.drawn((m[0]! * x + m[4]! * y + m[8]! * z) * wider[0]!, (m[1]! * x + m[5]! * y + m[9]! * z) * wider[1]!, (m[2]! * x + m[6]! * y + m[10]! * z) * wider[2]!)
  }

  /** Brings the point at `p[o]` out to `least` (as drawn() tells it). Whether it was moved. */
  push(p: Float64Array | Float32Array, o: number, least: number): boolean {
    const { at: m, oval, top, tall, wider } = this
    const x = p[o]! - m[3]!
    const y = p[o + 1]! - m[7]!
    const z = p[o + 2]! - m[11]!
    if (!this.across((top - (m[1]! * x + m[5]! * y + m[9]! * z) * wider[1]!) / tall)) return false
    const u = (m[0]! * x + m[4]! * y + m[8]! * z) * wider[0]! - oval[0]!
    const w = (m[2]! * x + m[6]! * y + m[10]! * z) * wider[2]! - oval[1]!
    const us = u * oval[2]!
    const ws = w * (w > 0 ? oval[3]! : oval[4]!)
    const far = us * us + ws * ws
    if (far >= least * least || far < 1e-6) return false
    const by = least / Math.sqrt(far) - 1
    p[o] = p[o]! + (m[0]! * u + m[2]! * w) * by
    p[o + 1] = p[o + 1]! + (m[4]! * u + m[6]! * w) * by
    p[o + 2] = p[o + 2]! + (m[8]! * u + m[10]! * w) * by
    return true
  }
}
