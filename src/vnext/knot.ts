// What is tied at a knot is gathered there to next to nothing: as a whole it swings about the knot, over what its cloth
// bends by itself. How fast is told by how long it hangs, how stiff its cloth stands and what it weighs.
//
// Nothing here but adding, taking off, multiplying, dividing and square roots, in 64 bits, at even steps: so it comes
// out the same in every language, and however often she is drawn.

import type { Material } from './fabric'

const RATE = 480
const H = 1 / RATE
const EARTH = 9.8
/** What the air that goes along weighs, in kilograms a square metre. */
const AIR = 0.048
/** The first way a strip held at one end swings of its own stiffness: its bending over its weight and the fourth power of its length, times this. */
const FIRST = 12.36
/** All its weight at its middle would fall, and be left behind, so much more than as a rod held at its end. */
const ROD = 0.75
/** Of what would just let it swing no more. Reckoned, not measured: air and the rub of its threads come to about half of it, what it lies on takes more; with so much the second swing after a stop is less than two fifths of the first. */
const LOSES = 0.3
/** And however long it is, what it has left of a swing after two seconds is a fiftieth: by so much a second. */
const CALMS = 1.96
/** No further than this, as below: more softly the nearer it is. */
const MOST = 0.7
/** Nearer than this to where it is to hang, as below, and what it hangs on stands: there it is. */
const THERE = 1e-4

/** Twice the tangent of half the angle from `a` to `b`, seen from in front: near enough the angle. */
export function leans([a, b]: readonly number[], [c, d]: readonly number[]): number {
  const long = Math.sqrt((a! * a! + b! * b!) * (c! * c! + d! * d!))
  return long === 0 ? 0 : 2 * (a! * d! - b! * c!) / (long + a! * c! + b! * d!)
}

/**
 * One piece tied on, as a rod held at its end, that swings across as seen. Off her it is its cloth alone that goes, with
 * what it lies on under it.
 */
export class Knotted {
  private readonly long: number
  private readonly pulls: number
  private readonly falls: number
  private readonly rest: readonly [number, number]
  /** Where its weight is across, as far as the knot takes that along; how fast it goes; where the knot was, and how far off that it was to hang. */
  private at = 0
  private speed = 0
  private was = 0
  private hung = 0
  private started = false
  /** What of the time told is no whole step yet. */
  private left = 0
  /** How far it is turned about the knot: twice the tangent of half the angle. */
  turned = 0

  /** `middle` is where its weight is from the knot, as drawn, in pixels; `whole` how long all of it is, in metres. */
  constructor(middle: readonly [number, number], whole: number, metre: number, of: Material, stands: number, private readonly feels: number) {
    this.long = Math.sqrt(middle[0] * middle[0] + middle[1] * middle[1])
    this.rest = [middle[0] / this.long, middle[1] / this.long]
    const all = of.weight + AIR
    this.falls = EARTH * Math.max(0, -this.rest[1]) * ROD / (this.long / metre) * of.weight / all
    this.pulls = FIRST * of.bendDown * (stands * stands * stands) / (all * (whole * whole) * (whole * whole))
  }

  /** How often it swings to and fro, a second. */
  get beats(): number { return Math.sqrt(this.falls + this.pulls) / (2 * Math.PI) }

  reset(): void { this.started = false }

  /** The knot is at `x`, `y`, and what it is tied on leans by `lean` from how it was drawn. It is taken to have gone there evenly; or, if it `leapt`, all at once, and it hangs as it did. */
  advance(x: number, y: number, lean: number, seconds: number, leapt = false): void {
    const { was, hung, rest: [a, b], falls, pulls, long } = this
    // Square to the way it hangs.
    const now = ROD * (y * a - x * b)
    const all = falls + pulls
    const hangs = -lean * falls / all * long
    if (!this.started) {
      this.started = true
      this.left = 0
      this.at = now + hangs
      this.speed = 0
    }
    else if (leapt) {
      this.at = this.at + (now + hangs - was - hung)
    }
    else {
      const before = this.left
      this.left += seconds
      const count = Math.floor(this.left * RATE + 1e-6)
      this.left = Math.max(0, this.left - count * H)
      const loses = 2 * Math.max(CALMS, LOSES * Math.sqrt(all))
      const each = seconds > 0 ? 1 / seconds : 0
      const goes = (now - was) * each
      for (let s = 1; s <= count; s++) {
        const share = Math.min(1, Math.max(0, (s * H - before) * each))
        const goal = was + (now - was) * share + hung + (hangs - hung) * share
        this.speed = (this.speed + H * (all * (goal - this.at) + loses * goes)) / (1 + H * loses)
        this.at = this.at + H * this.speed
      }
      // It never quite comes to hang by itself: so near it does.
      const far = this.at - now - hangs
      const near = THERE * long
      if (now === was && hangs === hung && far * far * all + this.speed * this.speed < near * near * all) {
        this.at = now + hangs
        this.speed = 0
      }
    }
    this.was = now
    this.hung = hangs
    const v = (this.at - now) / long * this.feels
    this.turned = MOST * v / Math.sqrt(MOST * MOST + v * v)
  }

  /** Turns the points `p` about the knot at `x`, `y`. */
  swing(p: Float32Array | Float64Array, x: number, y: number): void {
    const t = this.turned / 2
    const [c, s] = [(1 - t * t) / (1 + t * t), 2 * t / (1 + t * t)]
    for (let o = 0; o < p.length; o += 3) {
      const [a, b] = [p[o]! - x, p[o + 1]! - y]
      p[o] = x + (a * c - b * s)
      p[o + 1] = y + (a * s + b * c)
    }
  }
}
