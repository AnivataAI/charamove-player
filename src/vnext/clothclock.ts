// When cloth goes on. Folds are fickle: told of an arm's way at other moments they fall otherwise. So it goes on from
// one tick to the next only, as the figure stood at those, and what is drawn between two is tried on from the last tick
// and taken back. However often a figure is drawn, at a tick its cloth is the same.

/** Seconds from tick to tick: a frame at 30, every second at 60, every third at 90, every fourth at 120. */
export const TICK = 1 / 30
/** As near as this to a frame, in shares of it, a tick is that frame: no screen is quite even. */
const AT = 0.25

/** Whatever has cloth names what of it changes from step to step. */
export interface Fickle { readonly fickle: readonly object[] }

type State = [object: Record<string, unknown>, key: string, value: unknown, held: Float64Array | Int32Array | Uint8Array | null][]

/** Everything `of` holds that a step may change. */
function stateOf(of: readonly object[]): State {
  return of.flatMap(object => Object.entries(object).flatMap(([key, value]): State => {
    if (value instanceof Float64Array || value instanceof Int32Array || value instanceof Uint8Array) return [[object as Record<string, unknown>, key, value, value.slice()]]
    return typeof value === 'number' || typeof value === 'boolean' || value === null ? [[object as Record<string, unknown>, key, value, null]] : []
  }))
}

export class ClothClock {
  /** Since the last tick. */
  private since = 0
  private kept: State | null = null
  private started = false

  constructor(private readonly cloths: readonly Fickle[]) {}

  /** Lets the next frame be the first. */
  reset(): void {
    this.since = 0
    this.kept = null
    this.started = false
  }

  /** Has the next frame go on from how everything is now, as if this were a tick. */
  holds(): void {
    this.since = 0
    this.kept = null
    this.started = true
  }

  /**
   * Goes on by `seconds`. `place` puts the figure `share` of the way from the last frame to this one, a `part` of the
   * frame after it was last put anywhere, and has its cloth go on by `cloth` seconds.
   */
  go(seconds: number, place: (share: number, part: number, cloth: number) => void): void {
    if (!this.started) {
      this.started = true
      place(1, 1, 0)
      return
    }
    let done = 0
    const at = AT * Math.min(seconds, TICK)
    this.since += seconds
    while (this.since >= TICK - at) {
      this.since -= TICK
      if (Math.abs(this.since) <= at) {
        // The rest is kept, or a clock that is a hair off would lose it.
        this.back()
        place(1, 1 - done, TICK)
        return
      }
      const share = Math.max(done, 1 - this.since / seconds)
      this.back()
      place(share, share - done, TICK)
      done = share
    }
    this.back()
    this.kept = stateOf(this.cloths.flatMap(cloth => cloth.fickle))
    place(1, 1 - done, Math.max(0, this.since))
  }

  /** Has the cloth be as it was at the last tick. */
  private back(): void {
    for (const [object, key, value, held] of this.kept ?? []) {
      if (held) (value as Float64Array).set(held)
      object[key] = value
    }
    this.kept = null
  }
}
