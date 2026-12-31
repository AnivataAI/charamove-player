// turnedpicture.ts: which of a part's two pictures is painted, that of its front or that of its side.

import { clamp, smoothstep } from './math'

/**
 * A part turns so far, in degrees, for its side's picture to be painted, and back to so far for that of its front.
 * Turned `all` that far it is its side's alone, however fast it came there.
 */
export interface Turning { over: number, back: number, all: number }

/** Past 5 degrees the picture of the front is drawn out to teeth along its outline. */
export const OF_LEGS: Turning = { over: 5, back: 3, all: 11 }

/** How long the one takes to give way to the other, in seconds. */
export const GIVES_WAY = 0.25

/**
 * The two are never painted half and half for longer than it takes to go from one to the other, however long the part
 * stays turned a little. Between `back` and `over` the one stays that was there.
 */
export class TurnedPicture {
  private side = false
  /** How far it has got from the front's to the side's, evenly in time. */
  private at = 0
  /** How far the part was turned, in degrees, when last asked; NaN before it was. */
  private last = Number.NaN

  constructor(private readonly turning: Turning) {}

  /** Lets the next turn be the first: what is painted then is whichever is nearer. */
  reset(): void {
    this.last = Number.NaN
  }

  /** How much of the side's picture is painted, 0 to 1, with the part turned `angle` degrees `seconds` later. */
  turn(angle: number, seconds: number): number {
    const { turning: { over, back, all }, last } = this
    if (Number.isNaN(last)) {
      this.side = angle > (over + back) / 2
      this.at = Number(this.side)
    }
    else {
      const passes = this.side ? back : over
      // When between the two it passed, so that it is no other time at another number of frames a second.
      const passed = (this.side ? angle < passes : angle > passes) && angle !== last ? clamp((passes - last) / (angle - last), 0, 1) : 1
      this.go(seconds * passed)
      if (this.side ? angle < passes : angle > passes) {
        this.side = !this.side
        this.go(seconds * (1 - passed))
      }
    }
    this.last = angle
    return Math.max(smoothstep(0, 1, this.at), this.side ? smoothstep(over, all, angle) : 0)
  }

  private go(seconds: number): void {
    this.at = clamp(this.at + (this.side ? seconds : -seconds) / GIVES_WAY, 0, 1)
  }

  get state(): number[] {
    return [Number(this.side), this.at, this.last]
  }

  set state([side, at, last]: readonly number[]) {
    this.side = side === 1
    this.at = at!
    this.last = last!
  }
}
