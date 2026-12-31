// A coat over a skirt: what of it hangs below the waist lies on the skirt.

import type { VnextManifest } from './format'
import type { Hips } from './legs'
import type { Vec3 } from './math'
import { ringAt, ringHeights } from './legs'
import { Lens } from './lens'
import { smoothstep } from './math'

/** How many points of the skirt a point of a coat over it goes with, and how far off they stop to count each its own. */
const NEAREST = 10
const NEAR = 300

/** Behind the middle by this much, a vertex is of the back: a coat's edge at the side lies on the middle, and comes back from the package a little to either side of it. */
const BEHIND = -0.01

/** At her side a coat's back begins where its front ends, and is lifted off the skirt as that is there; so far behind the middle it is as its own place has it. */
const SEAM = 40

/** How far behind the middle a ring of the skirt reaches at `x`; nothing where it does not come out so far to the side. */
function depthBehind(skirt: Float32Array, ring: number, r: number, x: number): number {
  let depth = 0
  for (let i = 0; i < ring; i += 2) {
    const a = (r * ring + i) * 3
    const b = (r * ring + (i + 2) % ring) * 3
    const wide = skirt[b]! - skirt[a]!
    const share = wide === 0 ? 0 : (x - skirt[a]!) / wide
    if (share < 0 || share > 1 || (wide === 0 && x !== skirt[a]!)) continue
    depth = Math.min(depth, skirt[a + 2]! + (skirt[b + 2]! - skirt[a + 2]!) * share)
  }
  return -depth
}

/** A coat worn over the skirt: below the waist it lies on the skirt and goes where the skirt goes. */
export class OverSkirt {
  private readonly vertices: number[] = []
  private readonly nearest: Uint16Array
  private readonly weights: Float32Array
  /** How much of the skirt's way each vertex goes, and how far off the skirt it is lifted to lie over it. */
  private readonly share: Float32Array
  private readonly off: Float32Array
  /** How far across and up it goes with each step forward: along the line it is seen by from the front, so that lifted it lies where it was drawn. */
  private readonly along: Float32Array
  /** How far each point of the skirt is from where the hips alone would have it. */
  private readonly away: Float32Array

  constructor(manifest: VnextManifest, positions: Float32Array, private readonly skirt: Float32Array, ring: number, round = false) {
    const lens = new Lens(manifest)
    const along: number[] = []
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
    // Every other vertex of the skirt that is on the same side of it, front or back; a ring too far up or down has none.
    const nearestTo = (x: number, y: number, behind: boolean) => {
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
      return found
    }
    const lifted = (found: [far: number, vertex: number][], z: number) => {
      const each = found.map(([far]) => 1 / (far + NEAR))
      const sum = each.reduce((a, b) => a + b, 0)
      const depth = found.reduce((all, [, u], i) => all + Math.abs(skirt[u * 3 + 2]!) * each[i]! / sum, 0)
      return Math.max(0, depth + 9 - Math.abs(z)) * (1 - smoothstep(20, 60, Math.sqrt(found[0]![0])))
    }
    for (let v = 0; v < positions.length / 3; v++) {
      const [x, y, z] = positions.subarray(v * 3, v * 3 + 3) as unknown as Vec3
      if (y > from) continue
      const behind = z < BEHIND
      const found = nearestTo(x, y, behind)
      if (found.length < NEAREST) continue
      const each = found.map(([far]) => 1 / (far + NEAR))
      const sum = each.reduce((a, b) => a + b, 0)
      this.vertices.push(v)
      found.forEach(([, u], i) => {
        nearest.push(u)
        weights.push(each[i]! / sum)
      })
      const taken = smoothstep(from, from - 54, y)
      share.push(taken)
      let lift = lifted(found, z) * (behind ? -1 : 1)
      if (behind && round) {
        // The skirt's points nearest to its edge at the side are much further back than that edge: told by them, a back that goes on from the front would be torn off it.
        const [r, past] = ringAt(heights, y)
        const share = Math.min(1, Math.max(0, past))
        const next = Math.min(heights.length - 1, r + 1)
        const depth = depthBehind(skirt, ring, r, x) * (1 - share) + depthBehind(skirt, ring, next, x) * share
        const front = nearestTo(x, y, false)
        const own = smoothstep(0, SEAM, -z)
        lift = -Math.max(0, depth + 9 * smoothstep(0, 20, depth) + z) * own + (front.length < NEAREST ? 0 : lifted(front, z) * (1 - own))
      }
      off.push(lift * smoothstep(0, 0.15, taken))
      // At her sides, where it ends as she is seen, it goes on standing out by as much as it did: her outline is drawn within it.
      const before = round ? smoothstep(0, SEAM, Math.abs(z)) : 0
      along.push(...lens.along(x, y, z).map(a => a * before))
    }
    this.nearest = Uint16Array.from(nearest)
    this.weights = Float32Array.from(weights)
    this.share = Float32Array.from(share)
    this.off = Float32Array.from(off)
    this.along = Float32Array.from(along)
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
      const across = this.along[v * 2]! * off
      const up = this.along[v * 2 + 1]! * off
      points[o]! += x * share + a! * across + b! * up + c! * off
      points[o + 1]! += y * share + e! * across + f! * up + g! * off
      points[o + 2]! += z * share + i! * across + j! * up + k! * off
    }
  }
}
