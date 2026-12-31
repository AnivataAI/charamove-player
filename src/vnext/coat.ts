// A coat over a skirt: what of it hangs below the waist lies on the skirt.

import type { VnextManifest } from './format'
import type { Hips } from './legs'
import type { Vec3 } from './math'
import { ringAt, ringHeights } from './legs'
import { smoothstep } from './math'

/** How many points of the skirt a point of a coat over it goes with, and how far off they stop to count each its own. */
const NEAREST = 10
const NEAR = 300

/** Behind the middle by this much, a vertex is of the back: a coat's edge at the side lies on the middle, and comes back from the package a little to either side of it. */
const BEHIND = -0.01

/** A coat worn over the skirt: below the waist it lies on the skirt and goes where the skirt goes. */
export class OverSkirt {
  private readonly vertices: number[] = []
  private readonly nearest: Uint16Array
  private readonly weights: Float32Array
  /** How much of the skirt's way each vertex goes, and how far off the skirt it is lifted to lie over it. */
  private readonly share: Float32Array
  private readonly off: Float32Array
  /** How far each point of the skirt is from where the hips alone would have it. */
  private readonly away: Float32Array

  constructor(manifest: VnextManifest, positions: Float32Array, private readonly skirt: Float32Array, ring: number) {
    const from = -manifest.legs!.waist - 6
    const nearest: number[] = []
    const weights: number[] = []
    const share: number[] = []
    const off: number[] = []
    const heights = ringHeights(skirt, ring)
    const spans = heights.map((_, r) => {
      const ys = Array.from({ length: ring / 2 }, (_, i) => skirt[(r * ring + i * 2) * 3 + 1]!)
      return [Math.min(...ys), Math.max(...ys)] as const
    })
    for (let v = 0; v < positions.length / 3; v++) {
      const [x, y, z] = positions.subarray(v * 3, v * 3 + 3) as unknown as Vec3
      if (y > from) continue
      const behind = z < BEHIND
      // Every other vertex of the skirt that is on the same side of it, front or back; a ring too far up or down has none.
      const found: [far: number, vertex: number][] = []
      // How far the last of them is, once there are enough.
      let worst = Infinity
      const [at] = ringAt(heights, y)
      for (const step of [-1, 1]) {
        for (let r = step < 0 ? at : at + 1; r >= 0 && r < spans.length; r += step) {
          const [low, high] = spans[r]!
          const least = Math.max(0, low - y, y - high) ** 2
          if (least > worst) {
            // Rings lean a little: a few further on may still reach nearer.
            if (Math.abs(heights[r]! - y) > Math.sqrt(worst) + high - low) break
            continue
          }
          for (let u = r * ring; u < (r + 1) * ring; u += 2) {
            if (skirt[u * 3 + 2]! < BEHIND !== behind) continue
            const far = (skirt[u * 3]! - x) ** 2 + (skirt[u * 3 + 1]! - y) ** 2
            if (far >= worst) continue
            let i = found.length
            while (i > 0 && found[i - 1]![0] > far) i--
            found.splice(i, 0, [far, u])
            if (found.length > NEAREST) found.pop()
            if (found.length === NEAREST) worst = found[NEAREST - 1]![0]
          }
        }
      }
      if (found.length < NEAREST) continue
      const each = found.map(([far]) => 1 / (far + NEAR))
      const sum = each.reduce((a, b) => a + b, 0)
      const depth = found.reduce((all, [, u], i) => all + Math.abs(skirt[u * 3 + 2]!) * each[i]! / sum, 0)
      this.vertices.push(v)
      found.forEach(([, u], i) => {
        nearest.push(u)
        weights.push(each[i]! / sum)
      })
      const taken = smoothstep(from, from - 54, y)
      share.push(taken)
      off.push(Math.max(0, depth + 9 - Math.abs(z)) * (behind ? -1 : 1) * (1 - smoothstep(20, 60, Math.sqrt(found[0]![0]))) * smoothstep(0, 0.15, taken))
    }
    this.nearest = Uint16Array.from(nearest)
    this.weights = Float32Array.from(weights)
    this.share = Float32Array.from(share)
    this.off = Float32Array.from(off)
    this.away = new Float32Array(skirt.length)
  }

  /** Whether there is any of it over the skirt. */
  get any(): boolean {
    return this.vertices.length > 0
  }

  /** Takes a coat that has gone with the hips to where the skirt, now at `skirt`, has it; without one, only off the hips to over the skirt as it was drawn. */
  lay(points: Float32Array, skirt: Float32Array | null, hips: Hips): void {
    const { away, nearest, weights } = this
    const [a, b, c, d, e, f, g, h, i, j, k, l] = hips.affine
    const last = skirt ? away.length : 0
    for (let o = 0; o < last; o += 3) {
      const [x, y, z] = [this.skirt[o]!, this.skirt[o + 1]!, this.skirt[o + 2]!]
      away[o] = skirt![o]! - (a! * x + b! * y + c! * z + d!)
      away[o + 1] = skirt![o + 1]! - (e! * x + f! * y + g! * z + h!)
      away[o + 2] = skirt![o + 2]! - (i! * x + j! * y + k! * z + l!)
    }
    for (let v = 0; v < this.vertices.length; v++) {
      let x = 0
      let y = 0
      let z = 0
      for (let n = v * NEAREST; n < (v + 1) * NEAREST; n++) {
        const o = nearest[n]! * 3
        const w = weights[n]!
        x += away[o]! * w
        y += away[o + 1]! * w
        z += away[o + 2]! * w
      }
      const o = this.vertices[v]! * 3
      const share = this.share[v]!
      const off = this.off[v]!
      points[o]! += x * share + c! * off
      points[o + 1]! += y * share + g! * off
      points[o + 2]! += z * share + k! * off
    }
  }
}
