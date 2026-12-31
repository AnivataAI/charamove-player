/**
 * An eye drawn in more layers than an iris and its highlight (docs/format.md §5.3.1) is a gummy one: each layer hangs
 * on a spring of its own. The iris swells as the lid snaps open; the pupil gives most and overshoots; the light pooled
 * at its lower edge slops after the gaze and the head like water in a bowl; the small glints and the highlight, lying
 * on the wet surface, trail and twinkle; the lid opens a hair too far and comes back, and the lashes' tips whip after
 * it. At rest nothing is moved: the eye is as it was drawn.
 */

/** A layer of the iris above it, by the name its package gives it. */
export type EyeJellyPart = 'pupil' | 'glow' | 'highlight' | 'spark'

/** How a layer lies this frame: moved, in the eye's reach (a share of half its width), and scaled about its own centre. */
export interface EyeJellyMove { x: number, y: number, scaleX: number, scaleY: number }

/** One eye this frame. */
export interface EyeJellyFrame {
  /** The whole iris, and all that lies on it. */
  iris: EyeJellyMove
  pupil: EyeJellyMove
  glow: EyeJellyMove
  highlight: EyeJellyMove
  sparks: EyeJellyMove[]
  /** How much further than drawn the upper lid is open, of the eye's height. */
  lid: number
  /** How far the lashes' tips are thrown up, of the eye's height. */
  tips: number
}

/** What the eyes and the head under them do this frame. */
export interface EyeJellyDrive {
  lidL: number
  lidR: number
  eyeWide: number
  gazeX: number
  gazeY: number
  headYaw: number
  headPitch: number
  headRoll: number
}

interface Spring { hz: number, damping: number }

/** What a layer does: its two springs, and how much of each is seen. */
interface Gummy {
  /** Across and down, after the gaze and the head. */
  slop: Spring
  /** Its size, after the lid. */
  swell: Spring
  trail: number
  grow: number
  /** How far it lies above the iris (+) or under it (−): it goes that much of the gaze further, and with the head's turn. */
  lift: number
  /** How far it rises as it grows. */
  rise: number
}

const IRIS: Gummy = { slop: { hz: 3.6, damping: 0.2 }, swell: { hz: 3.3, damping: 0.17 }, trail: 0.055, grow: 0.16, lift: 0, rise: 0 }
const PUPIL: Gummy = { slop: { hz: 3.2, damping: 0.16 }, swell: { hz: 3, damping: 0.14 }, trail: 0.18, grow: 0.42, lift: -0.04, rise: 0 }
const GLOW: Gummy = { slop: { hz: 2.4, damping: 0.13 }, swell: { hz: 2.7, damping: 0.13 }, trail: 0.26, grow: 0.3, lift: -0.08, rise: -0.05 }
const HIGHLIGHT: Gummy = { slop: { hz: 4.2, damping: 0.17 }, swell: { hz: 3.8, damping: 0.15 }, trail: 0.24, grow: 0.46, lift: 0.09, rise: 0.16 }
/** No two of the small glints keep time. */
const SPARKS: Gummy[] = [4.6, 5.7, 3.9].map((hz, i) => ({
  slop: { hz, damping: 0.14 },
  swell: { hz: hz * 0.9, damping: 0.12 },
  trail: 0.2 + 0.03 * i,
  grow: 0.6,
  lift: 0.05,
  rise: 0.08,
}))
const LID: Spring = { hz: 3.7, damping: 0.24 }
const TIPS: Spring = { hz: 4.4, damping: 0.2 }

/** The head's turn, nod and tilt against the gaze's, as what slops an eye. */
const HEAD_TURN = 0.9
const HEAD_NOD = 0.7
const HEAD_TILT = 0.5
/** Eyes going wide are felt as a lid opening this much further. */
const WIDE_TRAVEL = 0.55
/** Nothing trails or swells past this, of what it does for a whole gaze or a whole blink. */
const MOST = 0.8
/** It dips less than it swells. */
const DIP = 0.55
/** A thing that swells across gives a little of it down, and the other way round. */
const ACROSS = 0.8
const DOWN = 1.15
/** What the slop stretches along its way, of what it moves. */
const STRETCH = 0.35
const LID_BOUNCE = 0.1
const TIPS_WHIP = 0.24
/** Under this, of the eye's reach, nothing is seen to move. */
const REST = 4e-4
const LONGEST_STEP = 1 / 240
/** A longer frame is a pause, not a motion. */
const LONGEST_FRAME = 0.1

/** A value on a spring behind another; `lag` is how far it is past it (−: behind). */
class Follower {
  lag = 0
  private at = Number.NaN
  private speed = 0
  private last = Number.NaN

  constructor(private readonly spring: Readonly<Spring>) {}

  step(target: number, dt: number, still: boolean): void {
    if (still || !Number.isFinite(target) || Number.isNaN(this.at)) {
      this.at = Number.isFinite(target) ? target : Number.NaN
      this.last = this.at
      this.speed = 0
      this.lag = 0
      return
    }
    const elapsed = Math.min(LONGEST_FRAME, dt)
    if (!(elapsed > 0)) return
    const steps = Math.ceil(elapsed / LONGEST_STEP)
    const h = elapsed / steps
    const omega = 2 * Math.PI * this.spring.hz
    for (let i = 1; i <= steps; i++) {
      // The target's own way within the frame, or a slower screen would see another bounce.
      const now = this.last + (target - this.last) * i / steps
      this.speed += (omega * omega * (now - this.at) - 2 * this.spring.damping * omega * this.speed) * h
      this.at += this.speed * h
    }
    this.last = target
    this.lag = this.at - target
    if (Math.abs(this.lag) < REST && Math.abs(this.speed) < REST * omega) {
      this.lag = 0
      this.speed = 0
      this.at = target
    }
  }
}

const soft = (value: number) => MOST * Math.tanh(value / MOST)
const finite = (value: number) => Number.isFinite(value) ? value : 0
const still = (): EyeJellyMove => ({ x: 0, y: 0, scaleX: 1, scaleY: 1 })

class Part {
  readonly move = still()
  private readonly across: Follower
  private readonly down: Follower
  private readonly size: Follower

  constructor(private readonly gummy: Readonly<Gummy>) {
    this.across = new Follower(gummy.slop)
    this.down = new Follower(gummy.slop)
    this.size = new Follower(gummy.swell)
  }

  step(x: number, y: number, lid: number, leanX: number, leanY: number, dt: number, held: boolean): void {
    const { gummy, move } = this
    this.across.step(x, dt, held)
    this.down.step(y, dt, held)
    this.size.step(lid, dt, held)
    const sx = soft(this.across.lag)
    const sy = soft(this.down.lag)
    const swell = soft(this.size.lag) * (this.size.lag < 0 ? DIP : 1) * gummy.grow
    const stretch = (Math.abs(sx) - Math.abs(sy)) * gummy.trail * STRETCH
    move.x = held ? 0 : gummy.trail * sx + gummy.lift * leanX
    move.y = held ? 0 : gummy.trail * sy + gummy.lift * leanY - gummy.rise * swell / gummy.grow
    move.scaleX = (1 + ACROSS * swell) * (1 + stretch)
    move.scaleY = (1 + DOWN * swell) / (1 + stretch)
  }
}

/** The name of a layer of an iris lifted off it, after its side is taken away: which part it is. */
const PART = /^irides-(pupil|glow|highlight|spark)$/

export function eyeJellyPart(base: string): EyeJellyPart | null {
  return (PART.exec(base)?.[1] ?? null) as EyeJellyPart | null
}

class Eye {
  private readonly parts = { iris: new Part(IRIS), pupil: new Part(PUPIL), glow: new Part(GLOW), highlight: new Part(HIGHLIGHT) }
  private readonly small = SPARKS.map(gummy => new Part(gummy))
  private readonly lid = new Follower(LID)
  private readonly tips = new Follower(TIPS)
  readonly frame: EyeJellyFrame = {
    iris: this.parts.iris.move,
    pupil: this.parts.pupil.move,
    glow: this.parts.glow.move,
    highlight: this.parts.highlight.move,
    sparks: this.small.map(part => part.move),
    lid: 0,
    tips: 0,
  }

  step(lid: number, drive: Readonly<EyeJellyDrive>, dt: number, held: boolean): void {
    const felt = finite(lid) + WIDE_TRAVEL * finite(drive.eyeWide)
    const tilt = HEAD_TILT * finite(drive.headRoll)
    const x = finite(drive.gazeX) + HEAD_TURN * finite(drive.headYaw) - tilt
    const y = finite(drive.gazeY) + HEAD_NOD * finite(drive.headPitch)
    const leanX = -finite(drive.gazeX)
    const leanY = -finite(drive.gazeY)
    for (const part of [...Object.values(this.parts), ...this.small]) part.step(x, y, felt, leanX, leanY, dt, held)
    this.lid.step(felt, dt, held)
    this.tips.step(felt, dt, held)
    // The lid gives only past where it was going: on its way it is where the face has it.
    this.frame.lid = LID_BOUNCE * soft(this.lid.lag)
    this.frame.tips = -TIPS_WHIP * soft(this.tips.lag)
  }
}

/** Both eyes. A wink bounces the one alone. */
export class Anime25DEyeJelly {
  /** Goes up whenever an eye is no longer as it was the frame before. */
  revision = 0
  private readonly eyes = { L: new Eye(), R: new Eye() }
  private readonly seen: number[] = []

  get L(): Readonly<EyeJellyFrame> { return this.eyes.L.frame }
  get R(): Readonly<EyeJellyFrame> { return this.eyes.R.frame }

  step(dt: number, drive: Readonly<EyeJellyDrive>, held: boolean): void {
    this.eyes.L.step(drive.lidL, drive, dt, held)
    this.eyes.R.step(drive.lidR, drive, dt, held)
    let i = 0
    let moved = false
    const look = (value: number) => {
      if (this.seen[i] !== value) moved = true
      this.seen[i++] = value
    }
    for (const { frame } of [this.eyes.L, this.eyes.R]) {
      look(frame.lid)
      look(frame.tips)
      for (const { x, y, scaleX, scaleY } of [frame.iris, frame.pupil, frame.glow, frame.highlight, ...frame.sparks]) {
        look(x)
        look(y)
        look(scaleX)
        look(scaleY)
      }
    }
    if (moved) this.revision += 1
  }
}
