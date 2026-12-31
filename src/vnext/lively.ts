// What hangs small from her swings, by its true size, too little to be seen. A package may tell how many times further
// than that it is to swing: some of that by swinging slower, the rest by being thrown harder.

import { shorterWay } from './math'

/** It swings no slower for it than this, in seconds there and back. */
const SLOWEST = 0.9
/** The livelier, the more is lost, up to this share of what would let it only just swing: past once, and then it hangs. */
const MOST_RUBS = 0.7
/** It swings no further than this to either side, in radians: more softly the nearer it is. */
export const MOST_SWUNG = 0.5

/** Of something that hangs so long, by the earth's pull `g`: its own pull back, how much harder than it is it is thrown, and what it loses. */
export function swingOf(g: number, long: number, lively: number, rubs: number): { pull: number, thrown: number, rubs: number } {
  const real = g / long
  const pull = lively > 1 ? Math.min(real, Math.max(real / lively, (2 * Math.PI / SLOWEST) ** 2)) : real
  return { pull, thrown: lively * pull / real, rubs: lively > 1 ? Math.max(rubs, MOST_RUBS) : rubs }
}

export function soft(v: number, most = MOST_SWUNG): number {
  return most * Math.tanh(v / most)
}

/**
 * All that hangs is told as seen from her, and her whole turn comes only after: where it hangs goes round with her all
 * the same. `round` is her turn as it was last, and how far that has taken the place aside and away since it was put there.
 */
export function goRound(round: Float64Array, x: number, z: number, turn: number, middle: number, anew = false): void {
  if (anew) round.set([turn, 0, 0])
  const by = shorterWay(turn - round[0]!)
  round[0] = turn
  round[1]! += z * by
  round[2]! -= (x - middle) * by
}
