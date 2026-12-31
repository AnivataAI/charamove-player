// A hanging arm makes way for what swings out beside it. A skirt that comes nearer to it than it was drawn, with a coat
// between the two, would hold that fast against the sleeve: so the arm goes out from the shoulder as
// the skirt comes. As drawn it stays where it is.

import { clamp } from './math'

/** At most so far, as an angle. */
const MOST = 0.09
/** What the skirt may come nearer before the arm goes, in shares of the way down to there. */
const LETS = 0.002
/** For each bit the skirt comes nearer so much: the coat between them goes out with it, and once it stirs lies further off it than it was drawn. */
const TAKES = 2
/** How soon it is there, a second: as an arm that is pushed goes, and not past it. */
const SOON = 14
const STEPS = 4
/** Between two points of the skirt round it is looked at so many times. */
const BETWEEN = 4

export class MakesWay {
  /** How far out it is, as an angle, and how fast it goes. */
  private out = 0
  private going = 0
  private readonly wide: number
  private readonly drawn: number
  private readonly line = new Float32Array(6)

  /** `ends` are the middles of its sleeve's uppermost ring and of its last on the arm as drawn, `at` in the figure; `round` that sleeve's half width there. */
  constructor(private readonly ends: Float32Array, at: Float32Array, round: number, private readonly net: { across: number, rows: number }, skirt: ArrayLike<number>) {
    this.wide = round
    this.drawn = this.nearest(at, skirt)
  }

  get fickle(): object[] { return [this] }

  reset(): void { this.out = this.going = 0 }

  /** The angle it is out by now. */
  get angle(): number { return this.out }

  /** On by `seconds`, the skirt's cloth being at `skirt`. `carry` puts what is on the arm into the figure; `near` is how nearly it hangs as drawn. */
  advance(skirt: ArrayLike<number>, carry: (points: Float32Array) => void, near: number, seconds: number): void {
    if (seconds <= 0) return
    this.line.set(this.ends)
    carry(this.line)
    const to = near <= 0 ? 0 : clamp((this.nearest(this.line, skirt) - this.drawn - LETS) * TAKES, 0, MOST) * near * near
    const h = seconds / STEPS
    for (let n = 0; n < STEPS; n++) {
      this.going = (this.going + SOON * SOON * h * (to - this.out)) / (1 + 2 * SOON * h + SOON * SOON * h * h)
      this.out += this.going * h
    }
    if (to === 0 && this.out < 1e-5 && this.going > -1e-4) this.reset()
  }

  /** How far out of its line, `ends`, the sleeve has to be to lie on the skirt, in shares of the way down to there: less than 0 as long as it is clear of it. */
  private nearest(ends: Float32Array, skirt: ArrayLike<number>): number {
    const { net: { across, rows }, wide } = this
    let most = -Infinity
    for (let r = 0; r < rows; r++) {
      let x = 0
      let y = 0
      let z = 0
      for (let o = r * across * 3; o < (r + 1) * across * 3; o += 3) {
        x += skirt[o]! / across
        y += skirt[o + 1]! / across
        z += skirt[o + 2]! / across
      }
      const down = ends[1]! - y
      const share = down / (ends[1]! - ends[4]!)
      if (share <= 0 || share > 1.15) continue
      const ax = ends[0]! + (ends[3]! - ends[0]!) * share
      const az = ends[2]! + (ends[5]! - ends[2]!) * share
      const far = Math.sqrt((ax - x) * (ax - x) + (az - z) * (az - z))
      if (far < 1e-6) continue
      const u = (ax - x) / far
      const w = (az - z) / far
      for (let i = r * across; i < (r + 1) * across; i++) {
        const a = i * 3
        const b = ((i + 1) % across ? i + 1 : i + 1 - across) * 3
        for (let k = 0; k < BETWEEN; k++) {
          const t = k / BETWEEN
          const px = skirt[a]! + (skirt[b]! - skirt[a]!) * t - ax
          const pz = skirt[a + 2]! + (skirt[b + 2]! - skirt[a + 2]!) * t - az
          const aside = pz * u - px * w
          if (aside >= wide || aside <= -wide) continue
          most = Math.max(most, (px * u + pz * w + Math.sqrt(wide * wide - aside * aside)) / down)
        }
      }
    }
    return most
  }
}
