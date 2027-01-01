/**
 * An eye drawn in more layers than an iris and its highlight (docs/format.md §5.3.1) is a wet one. What is drawn in the
 * iris lies under water: a slow swell runs through it all the time, the deeper a layer the more it is bent, and a
 * glance, a turn of the head or an opening lid stirs it, faster and higher, till it calms. Light gathers in a net at
 * the bottom, hardly seen while the water is calm. The highlight is a drop on the surface: it follows late, drawn out
 * along its way, and its outline quivers. The small glints twinkle, each in its own time. Every layer follows as
 * a soft thing in water does: it passes its place and comes back, twice or so, less each time.
 */

/** A layer of the iris above it, by the name its package gives it. */
export type EyeJellyPart = 'pupil' | 'core' | 'glow' | 'gleam' | 'highlight' | 'spark'

/** How a layer lies this frame: moved, in the eye's reach (a share of half its width), and scaled about its own centre. */
export interface EyeJellyMove { x: number, y: number, scaleX: number, scaleY: number }

/** A way across and down, in the eye's reach. */
export interface EyeDrift { x: number, y: number }

/** The water over an iris this frame. */
export interface EyeWater {
  /** How far its swell has run, radians. */
  phase: number
  /** How stirred it is: 0 calm to 1. */
  stir: number
  /** 0 while nothing moves in it at all, else 1. */
  runs: number
}

/** One eye this frame. */
export interface EyeJellyFrame {
  /** The whole iris, and all that lies on it. */
  iris: EyeJellyMove
  pupil: EyeJellyMove
  /** The light in the pupil. */
  core: EyeJellyMove
  glow: EyeJellyMove
  gleam: EyeJellyMove
  highlight: EyeJellyMove
  sparks: EyeJellyMove[]
  /** Where each has wandered of itself, in the eye's reach; the glints by their number. */
  wander: Record<Exclude<EyeJellyPart, 'spark'>, EyeDrift> & { sparks: EyeDrift[] }
  water: EyeWater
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

const IRIS: Gummy = { slop: { hz: 3, damping: 0.36 }, swell: { hz: 2.9, damping: 0.24 }, trail: 0.04, grow: 0.13, lift: 0, rise: 0 }
const PUPIL: Gummy = { slop: { hz: 2.6, damping: 0.3 }, swell: { hz: 2.6, damping: 0.22 }, trail: 0.12, grow: 0.36, lift: -0.05, rise: 0 }
const CORE: Gummy = { slop: { hz: 2.2, damping: 0.28 }, swell: { hz: 2.4, damping: 0.22 }, trail: 0.16, grow: 0.36, lift: -0.09, rise: 0.02 }
const GLOW: Gummy = { slop: { hz: 1.9, damping: 0.25 }, swell: { hz: 2.2, damping: 0.26 }, trail: 0.23, grow: 0.22, lift: -0.1, rise: -0.03 }
const GLEAM: Gummy = { slop: { hz: 1.25, damping: 0.32 }, swell: { hz: 1.5, damping: 0.4 }, trail: 0.3, grow: 0.12, lift: -0.16, rise: 0 }
const HIGHLIGHT: Gummy = { slop: { hz: 2.7, damping: 0.27 }, swell: { hz: 2.9, damping: 0.23 }, trail: 0.24, grow: 0.3, lift: 0.12, rise: 0.1 }
/** No two of the small glints keep time. */
const SPARKS: Gummy[] = [2.3, 1.8, 2.7, 2, 1.6].map((hz, i) => ({
  slop: { hz: hz * 1.25, damping: 0.27 },
  swell: { hz: hz * 1.25, damping: 0.24 },
  trail: 0.16 + 0.03 * (i % 3),
  grow: 0.3,
  lift: 0.08,
  rise: 0.03,
}))
const LID: Spring = { hz: 3.3, damping: 0.32 }
const TIPS: Spring = { hz: 3.8, damping: 0.27 }

/** Calm water's swell runs this fast, radians a second, and stirred water's so much faster. */
const SWELL_RUNS = 1.7
const STIRRED_RUNS = 2.6
/** What stirs it: a whole glance or half a turn of the head does, and a lid opening half of that; it calms over so many seconds. */
const STIRS = 1.15
const LID_STIRS = 0.45
const CALMS = 1.15
/** Of its own way, what the light in the pupil goes from it. */
const IN_PUPIL = 0.3
/** How far each layer is bent by it, of the eye's reach: calm, and how much more when stirred. */
const BENT: Record<'iris' | Exclude<EyeJellyPart, 'highlight'>, readonly [number, number]> = {
  iris: [0.012, 0.035],
  pupil: [0.01, 0.022],
  core: [0.013, 0.028],
  glow: [0.03, 0.075],
  gleam: [0.075, 0.13],
  spark: [0.014, 0.03],
}
/**
 * How far each layer wanders of itself, across and down, in the eye's reach: calm, how much more when stirred; and for
 * about how long it goes one way, seconds. None knows of another.
 */
const WANDERS: Record<EyeJellyPart, readonly [x: number, y: number, stirred: number, seconds: number]> = {
  pupil: [0.05, 0.045, 0.02, 1.15],
  core: [0.022, 0.03, 0.01, 0.8],
  glow: [0.1, 0.06, 0.05, 1.3],
  gleam: [0.17, 0.11, 0.08, 0.95],
  highlight: [0.1, 0.075, 0.05, 0.9],
  spark: [0.12, 0.12, 0.06, 0.7],
}
/** The drop's outline: how far it quivers of its own size, calm and stirred. */
const QUIVERS = [0.035, 0.13] as const
/** What is seen of the net of light, calm and stirred. */
const GLEAMS = [0.14, 0.6] as const
/** How far a glint goes out, calm and stirred. */
const TWINKLES = [0.18, 0.22] as const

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
const STRETCH = 0.9
const LID_BOUNCE = 0.08
const TIPS_WHIP = 0.2
/** Under this, of the eye's reach, nothing is seen to move. */
const REST = 4e-4
const LONGEST_STEP = 1 / 240
/** What another drawing takes over, or gives back, is let go of and taken up again over this long, seconds. */
const TAKES = 0.15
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
const PART = /^irides-(pupil|core|glow|gleam|highlight|spark)$/

export function eyeJellyPart(base: string): EyeJellyPart | null {
  return (PART.exec(base)?.[1] ?? null) as EyeJellyPart | null
}

/**
 * Where the water bends a point of a layer, `u`, `v` its place from the iris's middle in halves of its size, in the
 * eye's reach: a few slow waves across each other, so that no two moments look alike.
 */
export function waterBend(water: Readonly<EyeWater>, part: keyof typeof BENT, index: number, u: number, v: number, out: { x: number, y: number }): void {
  const [calm, stirred] = BENT[part]
  const far = (calm + stirred * water.stir) * water.runs
  // The two nets of light run against each other.
  const t = index % 2 === 1 && part === 'gleam' ? 2 - water.phase : water.phase
  out.x = far * (0.5 * Math.sin(3.1 * v + t) + 0.32 * Math.sin(4.7 * v - 1.6 * u + 1.63 * t + 1.7) + 0.24 * Math.sin(2.1 * u + 0.61 * t + 4))
  out.y = far * (0.45 * Math.sin(2.7 * u - 0.87 * t + 0.9) + 0.3 * Math.sin(4.3 * u + 2.2 * v + 1.41 * t + 3.1) + 0.24 * Math.sin(3.6 * v - 0.7 * t))
}

/** How much further out than drawn the drop's outline is, in the direction `angle` from its middle. */
export function dropQuiver(water: Readonly<EyeWater>, angle: number): number {
  const far = (QUIVERS[0] + QUIVERS[1] * water.stir) * water.runs
  const t = water.phase
  return 1 + far * (0.6 * Math.sin(1.37 * t) * Math.cos(2 * angle + 0.31 * t) + 0.45 * Math.sin(1.9 * t + 1) * Math.cos(3 * angle - 0.53 * t))
}

/** How much of a layer is seen for the water: the net of light and the glints come and go. */
export function waterShown(water: Readonly<EyeWater>, part: EyeJellyPart, index: number): number {
  const t = water.phase
  if (part === 'gleam') return water.runs * (GLEAMS[0] + GLEAMS[1] * water.stir) * (0.72 + 0.28 * Math.sin(0.9 * t + 2.6 * index))
  if (part !== 'spark') return 1
  const out = (TWINKLES[0] + TWINKLES[1] * water.stir) * water.runs
  return 1 - out * (0.5 + 0.5 * Math.sin((1.3 + 0.37 * index) * t + 2.1 * index)) ** 2
}

/** A number from −1 to 1 for a whole one: always the same for the same, and like no other's near it. */
function chance(seed: number, n: number): number {
  let h = Math.imul(n ^ Math.imul(seed, 0x9E3779B1), 0x85EBCA6B)
  h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35)
  return ((h ^ (h >>> 16)) >>> 0) / 0x7FFFFFFF - 1
}

/** A way without a plan: from one chance place to the next, easing through each, a smaller and quicker one laid on it. 0 at the start. */
function wandering(seed: number, t: number): number {
  const along = (own: number, at: number) => {
    const n = Math.floor(at)
    const place = (i: number) => i <= 0 ? 0 : chance(own, i)
    const f = at - n
    const [a, b, c, d] = [place(n - 1), place(n), place(n + 1), place(n + 2)]
    return b + 0.5 * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)))
  }
  return 0.8 * along(seed, t) + 0.3 * along(seed + 51, t * 2.3)
}

const stays = (): EyeDrift => ({ x: 0, y: 0 })

class Eye {
  private readonly parts = { iris: new Part(IRIS), pupil: new Part(PUPIL), core: new Part(CORE), glow: new Part(GLOW), gleam: new Part(GLEAM), highlight: new Part(HIGHLIGHT) }
  private readonly small = SPARKS.map(gummy => new Part(gummy))
  private readonly lid = new Follower(LID)
  private readonly tips = new Follower(TIPS)
  private readonly last = [Number.NaN, Number.NaN, Number.NaN]
  private stirred = 0

  /** `own` tells its glints from the other eye's. */
  constructor(private readonly own: number) {}

  readonly frame: EyeJellyFrame = {
    iris: this.parts.iris.move,
    pupil: this.parts.pupil.move,
    core: this.parts.core.move,
    glow: this.parts.glow.move,
    gleam: this.parts.gleam.move,
    highlight: this.parts.highlight.move,
    sparks: this.small.map(part => part.move),
    wander: { pupil: stays(), core: stays(), glow: stays(), gleam: stays(), highlight: stays(), sparks: SPARKS.map(stays) },
    water: { phase: 0, stir: 0, runs: 0 },
    lid: 0,
    tips: 0,
  }

  step(lid: number, drive: Readonly<EyeJellyDrive>, dt: number, taken: boolean): void {
    const { water } = this.frame
    const elapsed = Math.min(LONGEST_FRAME, Math.max(0, finite(dt)))
    water.runs = taken ? Math.max(0, water.runs - elapsed / TAKES) : Math.min(1, water.runs + elapsed / TAKES)
    // It goes on as it did until nothing is left of it to be seen.
    const held = taken && water.runs === 0
    const felt = finite(lid) + WIDE_TRAVEL * finite(drive.eyeWide)
    const tilt = HEAD_TILT * finite(drive.headRoll)
    const x = finite(drive.gazeX) + HEAD_TURN * finite(drive.headYaw) - tilt
    const y = finite(drive.gazeY) + HEAD_NOD * finite(drive.headPitch)
    const leanX = -finite(drive.gazeX)
    const leanY = -finite(drive.gazeY)
    for (const part of [...Object.values(this.parts), ...this.small]) part.step(x, y, felt, leanX, leanY, dt, held)
    // The light in the pupil stays in it, whichever way each goes.
    const { pupil, core } = this.frame
    core.x = pupil.x + (core.x - pupil.x) * IN_PUPIL
    core.y = pupil.y + (core.y - pupil.y) * IN_PUPIL
    this.lid.step(felt, dt, held)
    this.tips.step(felt, dt, held)
    const now = [x, y, felt]
    const stirs = now.map((value, i) => Math.abs(value - this.last[i]!) || 0)
    now.forEach((value, i) => { this.last[i] = value })
    this.stirred = held ? 0 : this.stirred * Math.exp(-elapsed / CALMS) + STIRS * (Math.hypot(stirs[0]!, stirs[1]!) + LID_STIRS * stirs[2]!)
    // It takes a moment to rise, as water does.
    water.stir = held ? 0 : water.stir + (Math.tanh(this.stirred) - water.stir) * (1 - Math.exp(-elapsed / 0.09))
    water.phase += held ? 0 : elapsed * (SWELL_RUNS + STIRRED_RUNS * water.stir)
    // The lid gives only past where it was going: on its way it is where the face has it.
    this.frame.lid = LID_BOUNCE * soft(this.lid.lag) * water.runs
    this.frame.tips = -TIPS_WHIP * soft(this.tips.lag) * water.runs
  }

  /** What both eyes mirror alike wanders alike, or they would squint: by one clock, `wandered`, and as far, by `stir`. */
  wander(wandered: number, stir: number): void {
    const { sparks, ...rest } = this.frame.wander
    const go = (drift: EyeDrift, part: EyeJellyPart, seed: number) => {
      const [x, y, more, seconds] = WANDERS[part]
      const t = wandered / seconds
      drift.x = (x + more * stir) * wandering(seed, t)
      drift.y = (y + more * stir) * wandering(seed + 7, t * 1.13)
    }
    ;(Object.keys(rest) as (keyof typeof rest)[]).forEach((part, i) => go(rest[part], part, 100 + 20 * i))
    sparks.forEach((drift, i) => go(drift, 'spark', this.own + 20 * i))
    rest.core.x += rest.pupil.x
    rest.core.y += rest.pupil.y
  }
}

/** Both eyes. A wink bounces the one alone. */
export class Anime25DEyeJelly {
  /** Goes up with every frame the water runs, and once as it stops. */
  revision = 0
  private readonly eyes = { L: new Eye(300), R: new Eye(600) }
  private wandered = 0
  private ran = false

  get L(): Readonly<EyeJellyFrame> { return this.eyes.L.frame }
  get R(): Readonly<EyeJellyFrame> { return this.eyes.R.frame }

  step(dt: number, drive: Readonly<EyeJellyDrive>, held: boolean): void {
    this.eyes.L.step(drive.lidL, drive, dt, held)
    this.eyes.R.step(drive.lidR, drive, dt, held)
    const { L, R } = this.eyes
    const runs = L.frame.water.runs > 0
    // A wink stirs one eye: what the two do alike goes by the calmer.
    const stir = Math.min(L.frame.water.stir, R.frame.water.stir)
    if (runs) this.wandered += Math.min(LONGEST_FRAME, Math.max(0, finite(dt))) * (1 + 0.6 * stir)
    L.wander(this.wandered, stir)
    R.wander(this.wandered, stir)
    if (runs || this.ran) this.revision += 1
    this.ran = runs
  }
}
