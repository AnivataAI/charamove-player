// A stiff charm on its pin: a weight that hangs, and lags as its pin is taken along or held up. It goes as far as the
// pin's own gathering or losing of speed sends it, whichever way that is, and what it hangs before stops it behind,
// or what it hangs beside on that side.

import type { Fickle } from './clothclock'
import type { VnextManifest } from './format'
import { tall } from './garment'
import { goRound, MOST_SWUNG, swingOf } from './lively'

/** The earth's pull, in metres a second and second. */
const EARTH = 9.8
const ARM = 0.5
/** A bar hung by its end swings as a weight at this share of its length. */
const SWINGS_AT = 2 / 3
/** What it loses in its ring, of what would let it only just swing: it swings past once, and next to nothing after. */
const RUBS = 0.3
/** Swung so far (radians) its ring binds, and holds it back twice as much as its weight does. */
const BINDS = 0.3
/** What is gone on by at once, in seconds. */
const H = 1 / 240

/** Pixels to a metre of such a figure. */
export function metreOf({ landmarks, legs, arms, garmentsOnTrial }: Pick<VnextManifest, 'landmarks' | 'legs' | 'arms' | 'garmentsOnTrial'>): number {
  return legs ? ((legs.bones[0].ankle[1] + legs.bones[1].ankle[1]) / 2 - landmarks.chin) / tall(!!garmentsOnTrial) : 1000 * arms[0].scale / ARM
}

type Way = readonly [number, number, number]

export class CharmMotion implements Fickle {
  /** Radians, across what it hangs before and away from that. */
  across = 0
  out = 0
  private acrossSpeed = 0
  private outSpeed = 0
  /** Where the pin was last, and how fast it went, a second. */
  private readonly pin = new Float64Array(3)
  private readonly speed = new Float64Array(3)
  private readonly round = new Float64Array(3)
  /** How long it went on by last, in seconds. */
  private last = 0
  private placed = false
  /** How long it swings, in pixels, and how strongly its weight brings it back. */
  private readonly long: number
  private readonly pull: number
  /** How much harder than it is it is thrown, what it loses, and where its ring binds. */
  private readonly thrown: number
  private readonly rubs: number
  private readonly binds: number
  readonly fickle = [this]

  /**
   * `drawn` is the charm as drawn, hanging from `pin`: before what it hangs from or, with `beside`, at its side, 1 at
   * the one x grows to and -1 at the other. There it swings to and fro along it, and across only away from it.
   */
  constructor(manifest: Pick<VnextManifest, 'landmarks' | 'legs' | 'arms'>, pin: Way, drawn: ArrayLike<number>, private readonly beside: -1 | 0 | 1 = 0, lively = 1) {
    let far = 0
    for (let o = 0; o < drawn.length; o += 3) far = Math.max(far, Math.hypot(drawn[o]! - pin[0], drawn[o + 1]! - pin[1], drawn[o + 2]! - pin[2]))
    this.long = Math.max(1, SWINGS_AT * far)
    const { pull, thrown, rubs } = swingOf(EARTH * metreOf(manifest), this.long, lively, RUBS)
    this.pull = pull
    this.thrown = thrown
    this.rubs = rubs
    this.binds = lively > 1 ? MOST_SWUNG : BINDS
  }

  reset(): void {
    this.across = this.out = this.acrossSpeed = this.outSpeed = 0
    this.speed.fill(0)
    this.last = 0
    this.placed = false
  }

  place(across: number, out: number): void {
    this.reset()
    this.across = across
    this.out = out
  }

  /** Goes on by `seconds`, its pin now at `at`, across what it hangs before being the way `x` and off it the way `z`, and she turned whole by `turn` about the upright line at `middle`. */
  advance(at: ArrayLike<number>, x: Way, z: Way, seconds: number, turn = 0, middle = 0): void {
    const { pin, speed, long, pull, round } = this
    goRound(round, at[0]!, at[2]!, turn, middle, !this.placed)
    const goes = [at[0]! + round[1]!, at[1]!, at[2]! + round[2]!]
    if (!this.placed) {
      for (let i = 0; i < 3; i++) pin[i] = goes[i]!
    }
    this.placed = true
    if (seconds <= 0) return
    let aside = 0
    let off = 0
    for (let i = 0; i < 3; i++) {
      const now = (goes[i]! - pin[i]!) / seconds
      // The speeds are those in the middle of what it went on by last and of this.
      const gathers = (now - speed[i]!) * 2 / (seconds + (this.last || seconds)) / long * this.thrown
      aside += gathers * x[i]!
      off += gathers * z[i]!
      speed[i] = now
      pin[i] = goes[i]!
    }
    this.last = seconds
    const ticks = Math.max(1, Math.round(seconds / H))
    const h = seconds / ticks
    const rubs = 1 / (1 + 2 * this.rubs * Math.sqrt(pull) * h)
    for (let i = 0; i < ticks; i++) {
      const bound = 1 + (this.across * this.across + this.out * this.out) / (this.binds * this.binds)
      this.acrossSpeed = (this.acrossSpeed - (pull * bound * this.across + aside) * h) * rubs
      this.outSpeed = (this.outSpeed - (pull * bound * this.out + off) * h) * rubs
      this.across += this.acrossSpeed * h
      this.out += this.outSpeed * h
      if (this.beside === 0) {
        if (this.out < 0) this.out = this.outSpeed = 0
      }
      else if (this.across * this.beside < 0) {
        this.across = this.acrossSpeed = 0
      }
    }
  }
}
