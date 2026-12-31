// Cloth that hangs from a line: a net of threads down and round. It does not grow longer; it bends, swings and comes
// after what it hangs from, from the top down. It weighs something, and what it was drawn like is where that weight is borne.
//
// Everything goes on by steps of one length, whatever the frames are, and is worked out with + - * / and square roots
// alone, in 64 bits, so that the same poses give the same numbers everywhere.

import type { Made, Material } from './fabric'
import { Bending } from './bending'
import { furthest, goesBack, hardlyMoves, WIDE } from './clothskin'
import { LIVELY, make, SHEARS, standing, STANDS } from './fabric'
import { shorterWay } from './math'

/** Steps a second. */
export const CLOTH_RATE = 480
const H = 1 / CLOTH_RATE
/** The earth's pull, in metres a second and second. */
const EARTH = 9.8
/** What a cubic metre of air weighs, in kilograms; and how deep a layer of it goes along with cloth, in metres. */
const AIR = 1.2
const LAYER = 0.04
/** Below this speed (metres a second) and this far (metres) from how it was drawn, for this many steps, cloth has come to rest. */
const QUIET = 0.012
const NEAR = 0.003
const QUIET_STEPS = CLOTH_RATE * 0.2
/** What is left to how it was drawn it goes back at most this far a step, in metres: slower than one sees. */
const BACK = 1e-5
/** Lengths and legs are gone over again till no fold is wider than it may be by more than this share, and nothing was in a leg by more than this, in metres; at most so many times. */
const LOOSE = 0.0015
const DEEP = 0.0001
const ROUNDS = 48
/** A fold too wide is drawn in by a bit more than it is over (0.5 each side would be just that): so all of them get there sooner. */
const OVER = 0.8
/** Going slower than this, in metres a step, for QUIET_STEPS, it lies where it will stay, on a leg or wherever the hips hold it. */
const STILL = 8e-8
/** Cloth as measured catches as its threads rub: slower than this (metres a second), and no further off than CAUGHT of its length, it goes back from there; from any further only where what it hangs on is as drawn, for leant over it is to hang otherwise. */
const STUCK = 0.01
/** Or if it has kept as near as this (metres) to where it was as it first did so, for each HANGS_ON that what it hangs on has stood: a tremble in one place, as so few goes over its threads leave in narrow cells, is no way of going, and does not end of itself. */
const TREMBLES = 0.0003
/** Threads aslant are gone over so many times a step. */
const LEANS = 3
const CAUGHT = 0.03
/** What a breath moves the chest by from how it was drawn, in metres, is no leaning, however short the piece on it. */
const BREATHES = 0.01
/** So much of what they pulled by in the last step they pull by at the start of the next. */
const WARM = 0.9
/** Of a small stiff piece less: with that much it would pull after what it should, and swing ever wider of itself. */
const WARM_STIFF = 0.5
/** From when what it hangs on stands it stays for so long at least, and till it has been at rest for a while; then goes back in so long, in steps: too slowly to be seen to. */
const HANGS_ON = CLOTH_RATE
const GOES_HOME = CLOTH_RATE * 2.2
/** A small stiff piece, on which one sees the least jerk, no faster than this (metres a second), however long that takes. */
const UNSEEN = 0.002
/** Woken, cloth hangs by itself, a little off how it was drawn: it is seen to come to that over so long, or sooner by as many times as what it hangs on goes faster than HIDES (metres a second), in which one does not see it. */
const WAKES = CLOTH_RATE * 0.6
const HIDES = 0.03
/** What is left of its speed as it does, a step. */
const RUNS_OUT = 0.98
/** Pulls stiffer than this, a second and second for each unit of way, are not to be gone by in steps so long. */
const MOST_STIFF = 16000
/** Steps in which it is let hang once, to learn how far it hangs from how it was drawn. */
const LEARN = CLOTH_RATE * 2

/** How a kind of cloth goes. How fast it swings is told by its length alone; this is how it loses that again, and what it bears. */
export interface Fabric {
  /** Kilograms a square metre: the lighter, the more the air holds it back. */
  weight: number
  /** How much of the air it takes on, moving square to itself and along itself. */
  airAcross: number
  airAlong: number
  /** What it loses to the air it drags about, however slowly it goes, a second for each unit of speed. */
  airSlow: number
  /** What it loses in bending, against its neighbours above and below, a second for each unit of speed. */
  inner: number
  /** What rubs in it as it is bent, however slowly, in metres a second and second: a small swing dies of it. */
  dry: number
  /** Against being bent, down its threads, from the bend it was drawn with; and against its threads being pushed aslant: a pull a second and second for each unit of way. */
  bend: number
  /** The same round it, from how what it hangs on has it: a knitted front keeps its edge from turning over. Pleats fold as they will. */
  bendRound?: number
  shear: number
  /** Its folds: how far one may open and close at the hem, in shares of its drawn width, and how it is drawn back to that. */
  opens: number
  closes: number
  fold: number
  /** Back to how it was drawn, at the very top, where it is sewn on; it falls off with the cube and is none at the hem. */
  sewn: number
  /** How much of what presses it on a leg holds it there. */
  rub: number
  /** How much of what the body does it feels, else as LIVELY has it. */
  feels?: number
  /** How many times its own bending length it has, if not STANDS. */
  stands?: number
  /** What it is as measured (fabric.ts): then all of the above but the air's shares is worked out from that. */
  of?: Material
  /** To try another cloth than the package tells: this one goes before it. Else what the package tells does. */
  tried?: boolean
  /** It is so stiff for how close its net is that what bends it is found from where each step ends: all of it tells then. */
  stiff?: boolean
  /** What it is sewn to is turned over with an arm or a leg: what bears it is told as it was drawn, not as it is held there, so that it falls from it. */
  drops?: boolean
  /** On the way there, for trying one thing at a time: only its bending (and, `aslant`, its shear) is worked out from that, the rest is as told above. */
  only?: { aslant: boolean }
}

/** A piece of a cloth as measured. */
export function fabricOf(of: Material): Fabric {
  return { weight: of.weight, airAcross: 3, airAlong: 2, airSlow: 0, inner: 0, dry: 0, bend: 0, shear: 0, opens: of.opens, closes: 0, fold: 0, sewn: 0, rub: of.rub, of }
}

/** A pleated skirt. What its folds hide was never drawn, so they hardly open. */
export const PLEATED: Fabric = { weight: 0.2, airAcross: 3, airAlong: 2, airSlow: 1.6, inner: 9, dry: 0.12, bend: 700, shear: 60, opens: 0.005, closes: 0.3, fold: 160, sewn: 300, rub: 0.25 }

/** What it must stay out of: `at` puts that where it is a share of the way from the last pose to this, `push` brings the point at `o` out of it. */
export interface Solid {
  /** `share` of the way to where it is next, where the net as drawn is at `goal`. */
  at: (share: number, goal: Float64Array) => void
  /** Till the next step it is asked of where all of it was drawn, not of where it is. */
  drawn?: () => void
  push: (points: Float64Array, o: number, i: number) => boolean
}

/** What a piece of cloth hangs on in a pose. */
export interface ClothDrive {
  /** Every point of the net as it was drawn, gone with what it hangs on. */
  goal: Float64Array
  /** The whole figure's turn (radians) about the upright line at x `middle`, z 0. The net does not turn with it: it lags. */
  turn: number
  middle: number
  /** A wind across, in pixels a second. */
  wind: number
  /** What it lies on has moved, though what it hangs on may not have. */
  stirred?: boolean
  /** How much of each point something hanging beside it lies on, 0 to 1: that goes with it, not after it. */
  leans?: Float64Array
}

/** What lies on it holds cloth to where it was drawn by so much a second and second for each unit of way. */
export const CLINGS = 1000
/** And as measured, a second for each unit of speed. */
const LEANED = 20
/** But by no more than what presses there rubs: a sleeve that hangs beside it leans on it with so much of what as much of its own cloth weighs. Not measured. */
export const PRESSES = 0.2
/** And has it rub so many times more. */
const RUBS_ON = 3

export interface ClothNet {
  across: number
  rows: number
  /** Whether the last of a row is next to its first. */
  closed: boolean
  rest: Float64Array
  /** Pixels to a metre. */
  metre: number
}

export class HangingCloth {
  readonly points: Float64Array
  /** How far each is from where it was drawn, in the drive's space: nothing at rest. */
  readonly moved: Float64Array
  /** At rest, and nothing left to work out. */
  asleep = true
  /** At rest just as it was drawn; else it may rest on a leg. */
  home = true
  /** Steps gone since the start. */
  steps = 0

  private readonly speed: Float64Array
  private readonly from: Float64Array
  private readonly goal: Float64Array
  private readonly goalLast: Float64Array
  private readonly goalNow: Float64Array
  private readonly goalWas: Float64Array
  /** What bears the cloth's weight where it was drawn: a pull on each point, that goes with what it hangs on. */
  private readonly bears: Float64Array
  private leans: Float64Array | null = null
  /** What hangs on each thread, in newtons. */
  private readonly load: Float64Array
  /** What the middle point weighs: so the shares are about 1. */
  private unit: number
  /** From the top to the hem, in metres. */
  private readonly tall: number
  /** How fast each point would go if it were stiff on what it hangs on. */
  private readonly stiff: Float64Array
  /** Where it comes to hang by itself, from how it was drawn: a hair. */
  readonly hangs: Float64Array
  private readonly down: Float64Array
  private readonly round: Float64Array
  /** The same, where what it is sewn to is just then wider than drawn, as a chest that breathes in: so wide it is held there. */
  private readonly wide: Float64Array
  private readonly slant: Float64Array
  /** Each point's place from the one above it, told by the piece above and the way round. */
  private readonly bent: Float64Array
  private readonly pull: Float64Array
  private readonly normal: Float64Array
  // One column's threads: their ways, and what they pull by.
  private readonly way: Float64Array
  private readonly line: Float64Array
  private readonly rhs: Float64Array
  private readonly weight: number
  private readonly frame = new Float64Array(9)
  private turn = 0
  private left = 0
  private quiet = 0
  /** For how many steps what it hangs on has stood, and how many it has gone back. */
  private stood = 0
  private homeward = 0
  private takes = GOES_HOME
  private lying = 0
  /** For how many steps it has been awake; where it was seen as it woke, and where it hangs by itself, off how it was drawn. */
  private woken = WAKES
  private readonly woke: Float64Array
  private readonly loose: Float64Array
  /** How far each point was pushed out of the body in this step, and which are near enough to it to be looked at again. */
  private readonly out: Float64Array
  private readonly near: Uint8Array
  private readonly was: Float64Array
  /** Where all of it was when it last left where it had been, and for how many steps it has kept there. */
  private readonly calmed: Float64Array
  private kept = 0
  /** Whether what it hangs on stands, and as drawn: so it is to come to hang as drawn. */
  settles = false
  private started = false
  /** What a cloth as measured goes by; the frame at each point; how it was bent round, told by that; and by how much its threads have slid. */
  private readonly made: Made | null
  /** The same, if all of it goes by that. */
  private readonly full: Made | null
  private readonly bendAt: Float64Array | null = null
  private readonly bendRoundAt: Float64Array | null = null
  private readonly frames: Float64Array
  private readonly curl: Float64Array
  private readonly slid: Float64Array
  private readonly slidRound: Float64Array
  private readonly slidAslant: Float64Array
  /** What each thread aslant has pulled by in this step. */
  private readonly pulled: Float64Array
  /** Whether it may go back to how it was drawn from where it caught: nothing is in the way. */
  private readonly aside: Float64Array
  private readonly nowBent: Float64Array

  constructor(readonly net: ClothNet, readonly fabric: Fabric, private readonly solid: Solid | null) {
    const { across, rows, rest, metre } = net
    this.feels = fabric.feels ?? (fabric.of ? LIVELY.body : 1)
    const size = across * rows * 3
    this.points = new Float64Array(size)
    this.moved = new Float64Array(size)
    this.woke = new Float64Array(size)
    this.loose = new Float64Array(size)
    this.speed = new Float64Array(size)
    this.from = new Float64Array(size)
    this.whose = new Uint8Array(size / 3)
    this.heldWas = new Float64Array(size)
    this.heldNow = new Float64Array(size)
    this.goal = new Float64Array(size)
    this.goalLast = new Float64Array(size)
    this.goalNow = new Float64Array(size)
    this.goalWas = new Float64Array(size)
    this.stiff = new Float64Array(size)
    this.bears = new Float64Array(size)
    this.hangs = new Float64Array(size)
    this.pull = new Float64Array(size)
    this.normal = new Float64Array(size)
    this.out = new Float64Array(size)
    this.was = new Float64Array(size)
    this.calmed = new Float64Array(size)
    this.near = new Uint8Array(across * rows)
    this.bent = new Float64Array(size)
    this.way = new Float64Array(rows * 3)
    this.line = new Float64Array(rows)
    this.rhs = new Float64Array(rows)
    this.weight = EARTH * metre * fabric.weight / (fabric.weight + AIR * LAYER)
    const apart = (i: number, j: number) => length(rest[i * 3]! - rest[j * 3]!, rest[i * 3 + 1]! - rest[j * 3 + 1]!, rest[i * 3 + 2]! - rest[j * 3 + 2]!)
    this.down = Float64Array.from({ length: across * rows }, (_, i) => i < across ? 0 : apart(i, i - across))
    this.round = Float64Array.from({ length: across * rows }, (_, i) => this.next(i) < 0 ? 0 : apart(i, this.next(i)))
    this.wide = this.round.slice()
    this.slant = Float64Array.from({ length: across * rows * 2 }, (_, n) => {
      const i = n >> 1
      const j = this.next(i)
      return i < across || j < 0 ? 0 : n % 2 === 0 ? apart(i, j - across) : apart(j, i - across)
    })
    for (let i = 2 * across; i < across * rows; i++) {
      if (!this.framed(rest, i - 2 * across, i - across)) continue
      const f = this.frame
      const [x, y, z] = [0, 1, 2].map(c => rest[i * 3 + c]! - rest[(i - across) * 3 + c]!) as [number, number, number]
      for (let c = 0; c < 3; c++) this.bent[i * 3 + c] = f[c * 3]! * x + f[c * 3 + 1]! * y + f[c * 3 + 2]! * z
    }
    this.load = new Float64Array(across * rows)
    this.unit = 1
    let tall = 0
    for (let i = across; i < across * rows; i++) tall += this.down[i]! / across / metre
    this.tall = tall
    this.made = fabric.of ? make(standing(fabric.of, fabric.stands ?? STANDS), net, CLOTH_RATE, fabric.of, false, fabric.stiff) : null
    this.full = fabric.only ? null : this.made
    if (fabric.of && fabric.only) {
      const m = this.made!
      const mass = fabric.of.weight * (fabric.of.pleat ? 1 + 2 * fabric.of.pleat.deep / fabric.of.pleat.wide : 1) + AIR * LAYER
      this.bendAt = Float64Array.from({ length: across * rows }, (_, i) => i < 2 * across ? 0 : Math.min(MOST_STIFF, m.stiffDown[i]! / (mass * ((this.down[i]! + this.down[i - across]!) / 2 / metre) ** 4)))
      this.bendRoundAt = Float64Array.from({ length: across * rows }, (_, i) => this.next(i) < 0 || this.last(i) < 0 ? 0 : Math.min(MOST_STIFF, m.stiffRound[i]! / (mass * ((this.round[i]! + this.round[this.last(i)]!) / 2 / metre) ** 4)) * 2)
    }
    const more = this.made ? 1 : 0
    this.frames = new Float64Array(more * across * rows * 9)
    this.curl = new Float64Array(more * size)
    this.slid = new Float64Array(more * size)
    this.slidRound = new Float64Array(more * size)
    this.slidAslant = new Float64Array(more * across * rows * 2)
    this.pulled = new Float64Array(more * across * rows * 2)
    this.aside = new Float64Array(more * size)
    this.nowBent = new Float64Array(more * size)
    if (this.full) {
      this.unit = 1 / this.full.light[across * (rows >> 1) + (across >> 1)]!
      this.framing(rest)
      for (let i = across; i < across * rows; i++) this.bentRound(rest, i, this.curl)
    }
    this.slants = !!this.made && (!fabric.only || fabric.only.aslant)
    if (this.full && fabric.stiff) this.bends = new Bending(net, this.full, this.down, this.round, H)
    this.learn()
  }

  private readonly slants: boolean
  private readonly bends: Bending | null = null
  private readonly feels: number

  private next(i: number): number {
    const { across, closed } = this.net
    return (i + 1) % across !== 0 ? i + 1 : closed ? i + 1 - across : -1
  }

  private last(i: number): number {
    const { across, closed } = this.net
    return i % across !== 0 ? i - 1 : closed ? i - 1 + across : -1
  }

  /** Which hand's fingers hold each point, 1 or 2, or 0 for none; where they had it at the last pose, and have it at this one. */
  private readonly whose: Uint8Array
  private readonly heldWas: Float64Array
  private readonly heldNow: Float64Array
  /** Where between its finger tips each hand has what it holds; and how much of this pose has gone by in a step. */
  private readonly tips = new Float64Array(6)
  private by = 1

  /** How many points the hand at `side` holds. */
  holds(side: 0 | 1): number {
    return this.whose.reduce((n, v) => n + Number(v === side + 1), 0)
  }

  /** How far `at` is from the nearest point that can be held: what it hangs by cannot. */
  nearest(at: readonly number[]): number {
    let least = Infinity
    for (let o = this.net.across * 3; o < this.points.length; o += 3) least = Math.min(least, length(this.points[o]! - at[0]!, this.points[o + 1]! - at[1]!, this.points[o + 2]! - at[2]!))
    return least
  }

  /** The hand at `side` takes what is within `reach` of `at`, between its finger tips; or, with some of it already, has that go along to there. */
  hold(side: 0 | 1, at: readonly number[], reach: number): void {
    const { whose, heldWas: was, heldNow: now, points, tips } = this
    const own = side + 1
    const some = this.holds(side) > 0
    for (let i = this.net.across; i < whose.length; i++) {
      const o = i * 3
      if (some ? whose[i] !== own : whose[i]! > 0 || length(points[o]! - at[0]!, points[o + 1]! - at[1]!, points[o + 2]! - at[2]!) > reach) continue
      whose[i] = own
      for (let z = 0; z < 3; z++) {
        was[o + z] = some ? now[o + z]! : points[o + z]!
        now[o + z] = some ? now[o + z]! + at[z]! - tips[side * 3 + z]! : points[o + z]!
      }
    }
    tips.set(at, side * 3)
  }

  /** The hand at `side` lets go. */
  letGo(side: 0 | 1): void {
    for (let i = 0; i < this.whose.length; i++) {
      if (this.whose[i] === side + 1) this.whose[i] = 0
    }
  }

  /** Lets it hang where it is next asked to. */
  reset(): void {
    this.whose.fill(0)
    this.started = false
  }

  /** Goes on by `seconds`. The drive is taken to go evenly from the last one to this. */
  advance(drive: ClothDrive, seconds: number): void {
    const { points, speed, goal, goalLast, goalNow, hangs, moved } = this
    if (!this.started) {
      this.started = true
      goalLast.set(drive.goal)
      this.stand(drive)
      this.left = 0
      this.solid?.at(1, drive.goal)
      return
    }
    const turned = shorterWay(drive.turn - this.turn)
    const stands = drive.wind === 0 && hardlyMoves(goalLast, drive.goal, turned, seconds, this.net.metre)
    const still = stands && !drive.stirred && !this.whose.some(v => v > 0)
    this.turn = drive.turn
    this.leans = drive.leans ?? null
    const before = this.left
    this.left += seconds
    // A hair over, so that a frame of four steps does not come out as three and the rest.
    const count = Math.floor(this.left * CLOTH_RATE + 1e-6)
    this.left = Math.max(0, this.left - count * H)
    this.steps += count
    if (this.asleep && still) {
      for (let o = 0; o < points.length; o++) points[o] = drive.goal[o]! + hangs[o]! + moved[o]!
      goalLast.set(drive.goal)
      this.goalWas.set(drive.goal)
      return
    }
    if (!still) {
      // Not what goes round her: her legs go in that by themselves.
      if (this.full && (!this.net.closed || this.bends) && (this.home || this.homeward > 0)) {
        this.woke.set(moved)
        this.woken = 0
      }
      this.asleep = false
      this.home = false
      this.quiet = this.homeward = 0
      if (!stands) this.stood = 0
      this.kept = 0
      this.lying = 0
    }
    this.widen(drive.goal)
    const each = seconds > 0 ? H / seconds : 0
    let gone = 0
    for (let s = 1; s <= count; s++) {
      const share = Math.min(1, Math.max(0, (s * H - before) / seconds))
      for (let o = 0; o < goal.length; o++) goalNow[o] = goalLast[o]! + (drive.goal[o]! - goalLast[o]!) * share
      if (still) {
        for (let o = 0; o < goal.length; o++) points[o] = points[o]! + (drive.goal[o]! - goalLast[o]!) * (share - gone)
        this.goalWas.set(goalNow)
      }
      gone = share
      this.by = share
      this.solid?.at(share, goalNow)
      if (stands) this.stood++
      if (s === 1) this.settles = this.full !== null && stands && this.upright()
      if (still && this.full && (this.homeward > 0 || (this.quiet >= QUIET_STEPS && this.stood >= HANGS_ON && this.woken === WAKES))) {
        if (!this.goesHome(++this.homeward)) continue
        this.stand(drive)
        break
      }
      if (still && !this.full && this.quiet >= QUIET_STEPS) {
        this.quiet++
        if (goesBack(points, speed, goalNow, hangs, H, BACK * this.net.metre, this.quiet - QUIET_STEPS) >= 0.01) continue
        this.stand(drive)
        break
      }
      if (!still || s === 1) this.bearing()
      this.step(still ? 0 : turned * each, drive.middle, drive.wind)
      if (!still) continue
      const calm = this.calm()
      if (this.woken === WAKES && this.lies() && !(this.full && calm)) break
      this.asleep = false
      this.quiet = calm ? this.quiet + 1 : 0
    }
    const went = this.woken < WAKES ? furthest(goalLast, drive.goal, turned * WIDE * this.net.metre) : 0
    goalLast.set(drive.goal)
    if (this.home || count === 0) return
    if (this.woken < WAKES) this.woken = Math.min(WAKES, this.woken + count * (1 + went / (HIDES * this.net.metre * seconds)))
    const u = this.woken / WAKES
    const share = u * u * (3 - 2 * u)
    for (let o = 0; o < moved.length; o++) {
      const off = points[o]! - goalNow[o]! - hangs[o]!
      this.loose[o] = off
      moved[o] = share === 1 ? off : this.woke[o]! + (off - this.woke[o]!) * share
    }
  }

  /** On from where it caught to how it was drawn, step `n` of that: slowly off, slowly in. Whether it is there. */
  private goesHome(n: number): boolean {
    const { points, speed, goalNow, hangs, aside } = this
    if (n === 1) {
      for (let o = 0; o < points.length; o++) aside[o] = points[o]! - goalNow[o]! - hangs[o]!
    }
    // How fast a small stiff piece is by then is a tremble of its threads, that leads nowhere.
    if (n === 1) this.takes = GOES_HOME
    if (n === 1 && this.bends) {
      speed.fill(0)
      let far = 0
      for (let o = 0; o < points.length; o += 3) far = Math.max(far, length(aside[o]!, aside[o + 1]!, aside[o + 2]!))
      // Half way there it goes 15/8 as fast as if evenly.
      this.takes = Math.max(GOES_HOME, Math.ceil(1.875 * far / (UNSEEN * this.net.metre) * CLOTH_RATE))
    }
    const u = Math.min(1, n / this.takes)
    const left = 1 - u * u * u * (u * (6 * u - 15) + 10)
    for (let o = 0; o < points.length; o++) {
      aside[o] = aside[o]! + speed[o]! * H
      speed[o] = speed[o]! * RUNS_OUT
      points[o] = goalNow[o]! + hangs[o]! + aside[o]! * left
    }
    return n >= this.takes
  }

  /** Whether it is on its way home, so slowly that nothing that lies on it is stirred. */
  get going(): boolean {
    return this.homeward > 0
  }

  /** Hangs, at rest, as it did, from where that has gone to all at once. */
  leap(drive: ClothDrive): void {
    const { woken } = this
    this.restore(drive, (woken < WAKES ? this.loose : this.moved).map((v, o) => drive.goal[o]! + this.hangs[o]! + v))
    this.woken = woken
  }

  /** Puts it where it was, as told by `points`, at rest there. */
  restore(drive: ClothDrive, stored: ArrayLike<number>): void {
    this.stand(drive)
    this.points.set(stored)
    this.started = true
    this.asleep = false
    this.home = false
    this.quiet = this.stood = this.homeward = 0
    this.lying = 0
    this.left = 0
    this.goalLast.set(drive.goal)
    for (let o = 0; o < this.moved.length; o++) this.moved[o] = this.points[o]! - drive.goal[o]! - this.hangs[o]!
    this.solid?.at(1, drive.goal)
  }

  private stand(drive: ClothDrive): void {
    this.turn = drive.turn
    for (let o = 0; o < this.points.length; o++) this.points[o] = drive.goal[o]! + this.hangs[o]!
    this.goalWas.set(drive.goal)
    this.speed.fill(0)
    this.moved.fill(0)
    this.woken = WAKES
    this.slid.fill(0)
    this.slidRound.fill(0)
    this.slidAslant.fill(0)
    this.pulled.fill(0)
    this.asleep = true
    this.home = true
    this.quiet = this.stood = this.homeward = 0
    this.lying = 0
  }

  /** Whether it has come to lie where it stays, though not as it was drawn: then it sleeps there. */
  private lies(): boolean {
    const { points, was, speed, net: { metre } } = this
    let most = 0
    for (let o = 0; o < points.length; o++) {
      const d = points[o]! - was[o]!
      most = Math.max(most, d < 0 ? -d : d)
    }
    was.set(points)
    this.lying = most < STILL * metre ? this.lying + 1 : 0
    // Or it only trembles, and has long enough.
    if (this.lying < QUIET_STEPS && (!this.full || this.kept < GOES_HOME)) return false
    speed.fill(0)
    this.asleep = true
    return true
  }

  private calm(): boolean {
    const { points, speed, goalNow, hangs, net: { metre } } = this
    // Real cloth stays off where its threads have caught, or it has on a sleeve; from there it goes back as well, if nothing is where it was drawn.
    if (this.full && this.stays() && (this.hardlyOff(CAUGHT) || this.upright()) && this.free()) return true
    const quiet = (QUIET * metre) ** 2
    const near = (NEAR * metre) ** 2
    for (let o = 0; o < points.length; o += 3) {
      if (speed[o]! ** 2 + speed[o + 1]! ** 2 + speed[o + 2]! ** 2 > quiet) return false
      if ((points[o]! - goalNow[o]! - hangs[o]!) ** 2 + (points[o + 1]! - goalNow[o + 1]! - hangs[o + 1]!) ** 2 + (points[o + 2]! - goalNow[o + 2]! - hangs[o + 2]!) ** 2 > near) return false
    }
    return true
  }

  /** Whether every point is as good as where it was: slow, or trembling in one place. */
  private stays(): boolean {
    const { points, speed, calmed, net: { metre } } = this
    const fast = (STUCK * metre) ** 2
    const far = (TREMBLES * metre * this.stood / HANGS_ON) ** 2
    let leaves = false
    let goes = false
    for (let o = 0; o < points.length; o += 3) {
      if ((points[o]! - calmed[o]!) ** 2 + (points[o + 1]! - calmed[o + 1]!) ** 2 + (points[o + 2]! - calmed[o + 2]!) ** 2 <= far) continue
      leaves = true
      if (speed[o]! ** 2 + speed[o + 1]! ** 2 + speed[o + 2]! ** 2 > fast) goes = true
    }
    this.kept = leaves ? 0 : this.kept + 1
    if (leaves) calmed.set(points)
    return !goes
  }

  /** Whether no point is further from how it was drawn than that share of its length. */
  private hardlyOff(share: number): boolean {
    const { points, goalNow, hangs, tall, net: { metre } } = this
    const far = (share * tall * metre) ** 2
    for (let o = 0; o < points.length; o += 3) {
      if ((points[o]! - goalNow[o]! - hangs[o]!) ** 2 + (points[o + 1]! - goalNow[o + 1]! - hangs[o + 1]!) ** 2 + (points[o + 2]! - goalNow[o + 2]! - hangs[o + 2]!) ** 2 > far) return false
    }
    return true
  }

  /** Whether what it hangs on stands as drawn, wherever that is. */
  private upright(): boolean {
    const { goalNow, tall, net: { rest, metre } } = this
    const far = Math.max(CAUGHT * tall, BREATHES) * metre
    for (let o = 0; o < rest.length; o++) {
      const off = goalNow[o]! - rest[o]! - goalNow[o % 3]! + rest[o % 3]!
      if (off > far || off < -far) return false
    }
    return true
  }

  /** Whether where it was drawn is out of the body as that stands. */
  private free(): boolean {
    const { aside, goalNow, hangs, solid, net: { across, rows, metre } } = this
    if (!solid) return true
    solid.drawn?.()
    for (let i = across; i < across * rows; i++) {
      const o = i * 3
      for (let c = o; c < o + 3; c++) aside[c] = goalNow[c]! + hangs[c]!
      const x = aside[o]!
      const y = aside[o + 1]!
      const z = aside[o + 2]!
      if (solid.push(aside, o, i) && length(aside[o]! - x, aside[o + 1]! - y, aside[o + 2]! - z) > NEAR * metre) return false
    }
    return true
  }

  /** How far apart what it is sewn to has any two that are next to each other round, from the last pose to this one. */
  private widen(goal: Float64Array): void {
    const { goalLast: g, round, wide } = this
    for (let i = 0; i < round.length; i++) {
      const j = this.next(i)
      if (j < 0) continue
      const a = i * 3
      const b = j * 3
      wide[i] = Math.max(round[i]!, length(goal[b]! - goal[a]!, goal[b + 1]! - goal[a + 1]!, goal[b + 2]! - goal[a + 2]!), length(g[b]! - g[a]!, g[b + 1]! - g[a + 1]!, g[b + 2]! - g[a + 2]!))
    }
  }

  /**
   * What each thread carries where it was drawn is all that hangs below, along the thread. What the threads leave over
   * there, the outward push that keeps a skirt from falling in, is what the folds and the seams bear.
   */
  private bearing(): void {
    if (this.full) return this.bearingMade(this.full)
    const { net: { across, rows }, goalNow: g, bears, weight, down } = this
    for (let i = across; i < across * rows; i++) {
      const a = i * 3
      const below = rows - Math.floor(i / across)
      const pull = (j: number, n: number, sign: number) => {
        const l = down[j]!
        if (l < 1e-6) return
        const x = g[j * 3]! - g[(j - across) * 3]!
        const y = g[j * 3 + 1]! - g[(j - across) * 3 + 1]!
        const z = g[j * 3 + 2]! - g[(j - across) * 3 + 2]!
        // One that lies nearly flat bears no more than thrice what hangs on it.
        const by = sign * n * weight / Math.max(l / 3, -y)
        bears[a] = bears[a]! + x * by
        bears[a + 1] = bears[a + 1]! + y * by
        bears[a + 2] = bears[a + 2]! + z * by
      }
      bears[a] = 0
      bears[a + 1] = weight
      bears[a + 2] = 0
      pull(i, below, 1)
      if (below > 1) pull(i + across, below - 1, -1)
    }
  }

  /** The same of cloth as measured: each point weighs what it weighs. */
  private bearingMade({ light, falls, heavy }: Made): void {
    const { net: { across, rows, metre, rest }, bears, down, load } = this
    const g = this.fabric.drops ? rest : this.goalNow
    for (let i = across * rows - 1; i >= across; i--) load[i] = heavy[i]! + (i + across < across * rows ? load[i + across]! : 0)
    for (let i = across; i < across * rows; i++) {
      const a = i * 3
      bears[a] = 0
      bears[a + 1] = falls[i]! * metre
      bears[a + 2] = 0
      for (let j = i, sign = 1; j <= i + across && j < across * rows; j += across, sign = -1) {
        const l = down[j]!
        if (l < 1e-6) continue
        const x = g[j * 3]! - g[(j - across) * 3]!
        const y = g[j * 3 + 1]! - g[(j - across) * 3 + 1]!
        const z = g[j * 3 + 2]! - g[(j - across) * 3 + 2]!
        const by = sign * load[j]! * light[i]! * metre / Math.max(l / 3, -y)
        bears[a] = bears[a]! + x * by
        bears[a + 1] = bears[a + 1]! + y * by
        bears[a + 2] = bears[a + 2]! + z * by
      }
    }
  }

  private learn(): void {
    const { net: { rest }, points, goalNow, goalLast, hangs, speed } = this
    goalNow.set(rest)
    goalLast.set(rest)
    this.goalWas.set(rest)
    points.set(rest)
    this.solid?.at(1, goalNow)
    this.bearing()
    for (let s = 0; s < LEARN; s++) {
      this.step(0, 0, 0)
      for (let o = 0; o < speed.length; o++) speed[o] = speed[o]! * 0.985
    }
    for (let o = 0; o < hangs.length; o++) hangs[o] = points[o]! - rest[o]!
  }

  /** The frame of the cloth at `b`: the way down to it from `a`, the way round square to that, and the way out. */
  private framed(p: Float64Array, a: number, b: number): boolean {
    const f = this.frame
    let x = p[b * 3]! - p[a * 3]!
    let y = p[b * 3 + 1]! - p[a * 3 + 1]!
    let z = p[b * 3 + 2]! - p[a * 3 + 2]!
    let l = length(x, y, z)
    if (l < 1e-6) return false
    x /= l
    y /= l
    z /= l
    const n = this.next(b) < 0 ? b : this.next(b)
    const m = this.last(b) < 0 ? b : this.last(b)
    let u = p[n * 3]! - p[m * 3]!
    let v = p[n * 3 + 1]! - p[m * 3 + 1]!
    let w = p[n * 3 + 2]! - p[m * 3 + 2]!
    const d = u * x + v * y + w * z
    u -= d * x
    v -= d * y
    w -= d * z
    l = length(u, v, w)
    if (l < 1e-6) return false
    u /= l
    v /= l
    w /= l
    f[0] = x
    f[1] = y
    f[2] = z
    f[3] = u
    f[4] = v
    f[5] = w
    f[6] = y * w - z * v
    f[7] = z * u - x * w
    f[8] = x * v - y * u
    return true
  }

  private step(whole: number, middle: number, wind: number): void {
    const turned = whole * this.feels
    const { points: p, speed: v, from, goalNow, net: { across, rows, metre } } = this
    const count = across * rows
    this.stiffly(turned, middle)
    // The figure turns under it: seen from the figure, the cloth stays behind by as much. The half angle's tangent makes that a true turn.
    if (turned !== 0) {
      const t = turned / 2
      const c = (1 - t * t) / (1 + t * t)
      const s = 2 * t / (1 + t * t)
      for (let o = 0; o < count * 3; o += 3) {
        const x = p[o]! - middle
        const z = p[o + 2]!
        p[o] = middle + x * c - z * s
        p[o + 2] = z * c + x * s
        const a = v[o]!
        const b = v[o + 2]!
        v[o] = a * c - b * s
        v[o + 2] = b * c + a * s
      }
    }
    if (this.made && this.slants) this.sticking(this.made)
    this.pulls(wind)
    for (let o = across * 3; o < count * 3; o++) {
      from[o] = p[o]!
      p[o] = p[o]! + v[o]! * H
    }
    for (let o = 0; o < across * 3; o++) {
      from[o] = p[o]!
      p[o] = goalNow[o]!
    }
    if (this.made && this.slants) this.aslantly(this.made, true)
    this.threads()
    this.out.fill(0)
    let deep = this.push(true)
    for (let again = 0; again < ROUNDS; again++) {
      if (this.made && this.slants && again < LEANS) this.aslantly(this.made, false)
      const loose = this.folds()
      this.threads()
      if (again > 0 && loose < LOOSE && deep < DEEP * metre) break
      deep = this.push(false)
    }
    this.rubs(turned, middle)
    for (let o = 0; o < count * 3; o++) v[o] = (p[o]! - from[o]!) * CLOTH_RATE
  }

  /** Where each would have gone this step, stiff: with what it hangs on from where that was, turned under it. */
  private stiffly(turned: number, middle: number): void {
    const { stiff, goalNow: g, goalWas: w, points: p, feels } = this
    // The rest of the way it is taken along, and has no speed by that.
    if (feels < 1) {
      for (let o = 0; o < g.length; o++) {
        const way = (g[o]! - w[o]!) * (1 - feels)
        p[o] = p[o]! + way
        w[o] = w[o]! + way
      }
    }
    for (let o = 0; o < g.length; o += 3) {
      stiff[o] = (g[o]! - w[o]! + g[o + 2]! * turned) * CLOTH_RATE
      stiff[o + 1] = (g[o + 1]! - w[o + 1]!) * CLOTH_RATE
      stiff[o + 2] = (g[o + 2]! - w[o + 2]! - (g[o]! - middle) * turned) * CLOTH_RATE
    }
    w.set(g)
  }

  /** What pulls on it, into its speed. */
  /** The frame of the cloth at each point: the way down to it, the way round, and the way out. */
  private framing(p: Float64Array): void {
    const { frames, frame, net: { across, rows } } = this
    for (let i = across; i < across * rows; i++) {
      if (this.framed(p, i - across, i)) frames.set(frame, i * 9)
    }
  }

  /** How it is bent round at `i`, as the frame there tells it, into `out`: from one thread to the next. */
  private bentRound(p: Float64Array, i: number, out: Float64Array): boolean {
    const n = this.next(i)
    const m = this.last(i)
    if (n < 0 || m < 0) return false
    const { frames: f, round } = this
    const a = i * 3
    const b = n * 3
    const c = m * 3
    const o = i * 3
    const q = i * 9
    const l1 = round[m]! || 1
    const l2 = round[i]! || 1
    const x = (p[b]! - p[a]!) / l2 - (p[a]! - p[c]!) / l1
    const y = (p[b + 1]! - p[a + 1]!) / l2 - (p[a + 1]! - p[c + 1]!) / l1
    const z = (p[b + 2]! - p[a + 2]!) / l2 - (p[a + 2]! - p[c + 2]!) / l1
    for (let k = 0; k < 3; k++) out[o + k] = f[q + k * 3]! * x + f[q + k * 3 + 1]! * y + f[q + k * 3 + 2]! * z
    return true
  }

  // What holds till threads slide: how far off it still is after they have, along each of three ways.
  private readonly off = new Float64Array(3)

  /** Takes what `slid` holds along, where `off` is further from it than `most`; and leaves in `off` that with what still sticks. */
  private catches(slid: Float64Array, o: number, most: number, sticks: number): void {
    const { off } = this
    const x = off[0]! - slid[o]!
    const y = off[1]! - slid[o + 1]!
    const z = off[2]! - slid[o + 2]!
    const l = length(x, y, z)
    const by = l > most ? most / l : 1
    if (by < 1) {
      slid[o] = off[0]! - x * by
      slid[o + 1] = off[1]! - y * by
      slid[o + 2] = off[2]! - z * by
    }
    off[0] = off[0]! + sticks * by * x
    off[1] = off[1]! + sticks * by * y
    off[2] = off[2]! + sticks * by * z
  }

  /** What pulls on cloth as measured: newtons for each metre of way, to a kilogram. */
  private pullsMade(wind: number, m: Made): void {
    const { points: p, speed: v, pull, bears, leans, normal, goalNow: g, bent, wide, stiff, frames: f, curl, slid, slidRound, off, fabric, net: { across, rows, metre } } = this
    const { airAcross, airAlong } = fabric
    const count = across * rows
    const holds = fabric.rub * PRESSES * EARTH * metre
    this.normals()
    this.framing(p)
    pull.fill(0)
    for (let i = across; i < count; i++) {
      const a = i * 3
      const u = a - across * 3
      const on = i + across < count
      const e = on ? a + across * 3 : a
      const t = m.slides[i]!
      const d = on ? m.slides[i + across]! : 0
      const far = leans && leans[i]! > 0 ? length(g[a]! - p[a]!, g[a + 1]! - p[a + 1]!, g[a + 2]! - p[a + 2]!) : 0
      const held = far > 0 ? leans![i]! / m.light[i]! * Math.min(CLINGS, holds / far) : 0
      const top = i < 2 * across ? m.top[i]! : 0
      for (let c = 0; c < 3; c++) {
        pull[a + c] = pull[a + c]! + bears[a + c]! / m.light[i]! + t * (v[u + c]! - v[a + c]!) + d * (v[e + c]! - v[a + c]!)
          + (g[a + c]! - p[a + c]!) * held + (p[u + c]! + g[a + c]! - g[u + c]! - p[a + c]!) * top
      }
      pull[a + 1] = pull[a + 1]! - m.falls[i]! * metre / m.light[i]!
      if (i >= 2 * across) {
        const b = u
        const h = b - across * 3
        const q = (i - across) * 9
        const x = p[a]! - p[b]!
        const y = p[a + 1]! - p[b + 1]!
        const z = p[a + 2]! - p[b + 2]!
        for (let k = 0; k < 3; k++) off[k] = f[q + k * 3]! * x + f[q + k * 3 + 1]! * y + f[q + k * 3 + 2]! * z - bent[a + k]!
        this.catches(slid, a, m.slips[i]!, m.sticks[i]!)
        for (let c = 0; c < 3; c++) {
          const by = f[q + c]! * off[0]! + f[q + 3 + c]! * off[1]! + f[q + 6 + c]! * off[2]!
          const low = by * m.below[i]!
          const high = by * m.above[i]!
          pull[a + c] = pull[a + c]! - low
          pull[h + c] = pull[h + c]! - high
          pull[b + c] = pull[b + c]! + low + high
        }
      }
      const n = this.next(i)
      if (n < 0) continue
      const w = this.last(i)
      if (w >= 0) {
        const x = curl[a]!
        const y = curl[a + 1]!
        const z = curl[a + 2]!
        this.bentRound(p, i, this.nowBent)
        off[0] = this.nowBent[a]! - x
        off[1] = this.nowBent[a + 1]! - y
        off[2] = this.nowBent[a + 2]! - z
        this.catches(slidRound, a, m.slipsRound[i]!, m.sticksRound[i]!)
        const q = i * 9
        for (let c = 0; c < 3; c++) {
          const by = metre * (f[q + c]! * off[0]! + f[q + 3 + c]! * off[1]! + f[q + 6 + c]! * off[2]!)
          const to = by * m.ahead[i]!
          const back = by * m.behind[i]!
          pull[n * 3 + c] = pull[n * 3 + c]! - to
          pull[w * 3 + c] = pull[w * 3 + c]! - back
          pull[a + c] = pull[a + c]! + to + back
        }
      }
      this.spring(i, n, wide[i]!, m.fold[i]!)
    }
    this.bends?.ease(pull, v)
    for (let i = across; i < count; i++) {
      const a = i * 3
      const by = m.light[i]! * H
      const x = v[a]! + pull[a]! * by - wind
      const y = v[a + 1]! + pull[a + 1]! * by
      const z = v[a + 2]! + pull[a + 2]! * by
      const nx = normal[a]!
      const ny = normal[a + 1]!
      const nz = normal[a + 2]!
      const out = x * nx + y * ny + z * nz
      const fast = length(x, y, z)
      const slow = m.loses[i]! * H
      const drag = m.drag[i]! / metre * H
      const along = 1 / (1 + slow + drag * airAlong * fast)
      const d = out * (1 / (1 + slow + drag * airAcross * fast) - along)
      v[a] = x * along + nx * d + wind
      v[a + 1] = y * along + ny * d
      v[a + 2] = z * along + nz * d
      if (!leans || leans[i] === 0) continue
      // What a sleeve lies on goes with what that hangs on.
      const past = length(v[a]! - stiff[a]!, v[a + 1]! - stiff[a + 1]!, v[a + 2]! - stiff[a + 2]!)
      const less = past < 1e-9 ? 0 : Math.min(1, LEANED * leans[i]! * H, holds * leans[i]! * H / past)
      v[a] = v[a]! - (v[a]! - stiff[a]!) * less
      v[a + 1] = v[a + 1]! - (v[a + 1]! - stiff[a + 1]!) * less
      v[a + 2] = v[a + 2]! - (v[a + 2]! - stiff[a + 2]!) * less
    }
  }

  /** By how much each thread aslant is off as its threads have slid, before a step. */
  private sticking(m: Made): void {
    const { points: p, slant, slidAslant, net: { across, rows } } = this
    for (let i = across; i < across * rows; i++) {
      const n = this.next(i)
      if (n < 0) continue
      for (let way = 0; way < 2; way++) {
        const a = (way ? n : i) * 3
        const b = ((way ? i : n) - across) * 3
        const o = i * 2 + way
        const most = m.slipsAslant[i]!
        const by = length(p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!) - slant[o]!
        const stuck = by - slidAslant[o]!
        if (stuck > most) slidAslant[o] = by - most
        else if (stuck < -most) slidAslant[o] = by + most
      }
    }
  }

  /**
   * Threads aslant are far stiffer than the steps are short: so what each pulls by is found from where it is after the
   * step, not before it. It gives as cloth pushed aslant does, sticks, slides, and buckles.
   */
  private aslantly(m: Made, begins: boolean): void {
    const { points: p, slant, slidAslant, pulled, net: { across, rows } } = this
    const held = SHEARS / (1 + SHEARS)
    const warm = this.bends ? WARM_STIFF : WARM
    for (let first = 0; first < 2; first++) {
      for (let i = across + first; i < across * rows; i += 2) {
        const n = this.next(i)
        if (n < 0) continue
        const gives = CLOTH_RATE * CLOTH_RATE / (m.aslant[i]! * (1 + SHEARS))
        const most = m.buckles[i]! * H * H
        for (let way = 0; way < 2; way++) {
          const from = way ? n : i
          const to = (way ? i : n) - across
          const o = i * 2 + way
          const a = from * 3
          const b = to * 3
          const x = p[b]! - p[a]!
          const y = p[b + 1]! - p[a + 1]!
          const z = p[b + 2]! - p[a + 2]!
          const l = length(x, y, z)
          if (l < 1e-6) continue
          const here = m.light[from]!
          const there = to < across ? 0 : m.light[to]!
          const was = pulled[o]!
          // It pulls on as it did in the last step, nearly, and from there on what is still wanting: so many steps find it together.
          if (begins) {
            pulled[o] = was * warm
            const by = pulled[o]! / l
            p[a] = p[a]! + x * by * here
            p[a + 1] = p[a + 1]! + y * by * here
            p[a + 2] = p[a + 2]! + z * by * here
            p[b] = p[b]! - x * by * there
            p[b + 1] = p[b + 1]! - y * by * there
            p[b + 2] = p[b + 2]! - z * by * there
            continue
          }
          const all = was + (l - slant[o]! - held * slidAslant[o]! - gives * was) / (here + there + gives)
          pulled[o] = all > most ? most : all < -most ? -most : all
          const by = (pulled[o]! - was) / l
          p[a] = p[a]! + x * by * here
          p[a + 1] = p[a + 1]! + y * by * here
          p[a + 2] = p[a + 2]! + z * by * here
          p[b] = p[b]! - x * by * there
          p[b + 1] = p[b + 1]! - y * by * there
          p[b + 2] = p[b + 2]! - z * by * there
        }
      }
    }
  }

  private pulls(wind: number): void {
    if (this.full) return this.pullsMade(wind, this.full)
    const { points: p, speed: v, pull, bears, leans, normal, goalNow, bent, wide, slant, weight, fabric, stiff, net: { across, rows, metre } } = this
    const count = across * rows
    const { airAcross, airAlong, airSlow, inner, dry, fold, sewn } = fabric
    const { bendAt, bendRoundAt } = this
    const shear = this.slants ? 0 : fabric.shear
    this.normals()
    pull.fill(0)
    for (let i = across; i < count; i++) {
      const a = i * 3
      const r = Math.floor(i / across) / (rows - 1)
      const seam = sewn * (1 - r) * (1 - r) * (1 - r) + (leans ? CLINGS * leans[i]! : 0)
      const up = a - across * 3
      const on = i + across < count
      for (let c = 0; c < 3; c++) {
        // Against its neighbours above and below: what bending it back and forth takes.
        const rubbed = v[up + c]! + (on ? v[a + across * 3 + c]! - 2 * v[a + c]! : -v[a + c]!)
        pull[a + c] = pull[a + c]! + bears[a + c]! + (goalNow[a + c]! - p[a + c]!) * seam + inner * rubbed
      }
      pull[a + 1] = pull[a + 1]! - weight
      if (i >= 2 * across && this.framed(p, i - 2 * across, i - across)) {
        const f = this.frame
        const u = bent[a]!
        const s = bent[a + 1]!
        const t = bent[a + 2]!
        const b = a - across * 3
        const e = b - across * 3
        const bend = bendAt ? bendAt[i]! : fabric.bend
        for (let c = 0; c < 3; c++) {
          const by = bend * (p[b + c]! + f[c]! * u + f[3 + c]! * s + f[6 + c]! * t - p[a + c]!)
          pull[a + c] = pull[a + c]! + by
          pull[b + c] = pull[b + c]! - 2 * by
          pull[e + c] = pull[e + c]! + by
        }
      }
      const n = this.next(i)
      if (n < 0) continue
      const m = this.last(i)
      const bendRound = bendRoundAt ? bendRoundAt[i]! : fabric.bendRound ?? 0
      if (bendRound > 0 && m >= 0) {
        for (let c = 0; c < 3; c++) {
          const by = bendRound * (p[n * 3 + c]! + p[m * 3 + c]! - 2 * p[a + c]! - (goalNow[n * 3 + c]! + goalNow[m * 3 + c]! - 2 * goalNow[a + c]!))
          pull[a + c] = pull[a + c]! + by
          pull[n * 3 + c] = pull[n * 3 + c]! - by / 2
          pull[m * 3 + c] = pull[m * 3 + c]! - by / 2
        }
      }
      this.spring(i, n, wide[i]!, fold)
      this.spring(i, n - across, slant[i * 2]!, shear)
      this.spring(n, i - across, slant[i * 2 + 1]!, shear)
    }
    // Half of what the air weighs, for each metre gone through it, against what the cloth weighs.
    const drag = 0.5 * AIR / fabric.weight / metre * H
    const rubs = dry * metre * H
    for (let a = across * 3; a < count * 3; a += 3) {
      const x = v[a]! + pull[a]! * H - wind
      const y = v[a + 1]! + pull[a + 1]! * H
      const z = v[a + 2]! + pull[a + 2]! * H
      const nx = normal[a]!
      const ny = normal[a + 1]!
      const nz = normal[a + 2]!
      const out = x * nx + y * ny + z * nz
      const fast = length(x, y, z)
      const along = 1 / (1 + airSlow * H + drag * airAlong * fast)
      const d = out * (1 / (1 + airSlow * H + drag * airAcross * fast) - along)
      v[a] = x * along + nx * d + wind
      v[a + 1] = y * along + ny * d
      v[a + 2] = z * along + nz * d
      const bx = v[a]! - stiff[a]!
      const by = v[a + 1]! - stiff[a + 1]!
      const bz = v[a + 2]! - stiff[a + 2]!
      const l = length(bx, by, bz)
      const less = l < 1e-9 ? 0 : Math.min(1, rubs * (leans ? 1 + RUBS_ON * leans[a / 3]! : 1) / l)
      v[a] = v[a]! - bx * less
      v[a + 1] = v[a + 1]! - by * less
      v[a + 2] = v[a + 2]! - bz * less
    }
  }

  private spring(i: number, j: number, rest: number, stiff: number): void {
    const { points: p, pull } = this
    const a = i * 3
    const b = j * 3
    const x = p[b]! - p[a]!
    const y = p[b + 1]! - p[a + 1]!
    const z = p[b + 2]! - p[a + 2]!
    const l = length(x, y, z)
    if (l < 1e-6) return
    const by = stiff * (l - rest) / l
    pull[a] = pull[a]! + x * by
    pull[a + 1] = pull[a + 1]! + y * by
    pull[a + 2] = pull[a + 2]! + z * by
    pull[b] = pull[b]! - x * by
    pull[b + 1] = pull[b + 1]! - y * by
    pull[b + 2] = pull[b + 2]! - z * by
  }

  private normals(): void {
    const { points: p, normal, net: { across, rows } } = this
    const count = across * rows
    for (let i = across; i < count; i++) {
      const n = this.next(i) < 0 ? i : this.next(i)
      const m = this.last(i) < 0 ? i : this.last(i)
      const d = i + across < count ? i + across : i
      const u = i - across
      const x = p[n * 3]! - p[m * 3]!
      const y = p[n * 3 + 1]! - p[m * 3 + 1]!
      const z = p[n * 3 + 2]! - p[m * 3 + 2]!
      const a = p[d * 3]! - p[u * 3]!
      const b = p[d * 3 + 1]! - p[u * 3 + 1]!
      const c = p[d * 3 + 2]! - p[u * 3 + 2]!
      const nx = y * c - z * b
      const ny = z * a - x * c
      const nz = x * b - y * a
      const l = length(nx, ny, nz)
      const by = l < 1e-6 ? 0 : 1 / l
      normal[i * 3] = nx * by
      normal[i * 3 + 1] = ny * by
      normal[i * 3 + 2] = nz * by
    }
  }

  /** Every thread down keeps its length: what each of a column's pieces must pull by is found for all of them at once, so none of it is left as give. */
  private threads(): void {
    const { points: p, down, way, line, rhs, full: made, unit, net: { across, rows } } = this
    for (let c = 0; c < across; c++) {
      for (let k = 1; k < rows; k++) {
        const a = (k * across + c) * 3
        const b = a - across * 3
        const x = p[a]! - p[b]!
        const y = p[a + 1]! - p[b + 1]!
        const z = p[a + 2]! - p[b + 2]!
        const l = length(x, y, z)
        const by = l < 1e-6 ? 0 : 1 / l
        way[k * 3] = x * by
        way[k * 3 + 1] = y * by
        way[k * 3 + 2] = z * by
        // Down the column: each piece shares a point with the one above.
        // How easily either end goes: those of a hem that is turned in less.
        const here = made ? made.light[k * across + c]! * unit : 1
        const up = k === 1 ? 0 : made ? made.light[(k - 1) * across + c]! * unit : 1
        const over = k === 1 ? 0 : -up * (way[k * 3]! * way[k * 3 - 3]! + way[k * 3 + 1]! * way[k * 3 - 2]! + way[k * 3 + 2]! * way[k * 3 - 1]!)
        const own = here + up - over * (k === 1 ? 0 : line[k - 1]!)
        const after = k + 1 < rows
        rhs[k] = (down[k * across + c]! - l - over * (k === 1 ? 0 : rhs[k - 1]!)) / own
        // What the next piece has to do with this one is known only once its way is; so it is worked out here.
        if (after) {
          const e = a + across * 3
          const u = p[e]! - p[a]!
          const v = p[e + 1]! - p[a + 1]!
          const w = p[e + 2]! - p[a + 2]!
          const m = length(u, v, w)
          line[k] = m < 1e-6 ? 0 : -here * (way[k * 3]! * u + way[k * 3 + 1]! * v + way[k * 3 + 2]! * w) / m / own
        }
      }
      let next = 0
      for (let k = rows - 1; k >= 1; k--) {
        const by = rhs[k]! - (k === rows - 1 ? 0 : line[k]! * next)
        const a = (k * across + c) * 3
        const here = made ? by * made.light[k * across + c]! * unit : by
        const up = made ? k > 1 ? by * made.light[(k - 1) * across + c]! * unit : 0 : by
        for (let z = 0; z < 3; z++) {
          p[a + z] = p[a + z]! + way[k * 3 + z]! * here
          if (k > 1) p[a - across * 3 + z] = p[a - across * 3 + z]! - way[k * 3 + z]! * up
        }
        next = by
      }
    }
  }

  /** No fold opens wider than it has cloth for, nor closes on itself. Every other one first, so that neither way round comes first. By what share one was too wide. */
  private folds(): number {
    let loose = 0
    const { points: p, round, wide, full: made, fabric: { opens, closes }, net: { across, rows } } = this
    for (let first = 0; first < 2; first++) {
      for (let i = across + first; i < across * rows; i += 2) {
        const j = this.next(i)
        if (j < 0) continue
        const r = Math.floor(i / across) / (rows - 1)
        const a = i * 3
        const b = j * 3
        const x = p[b]! - p[a]!
        const y = p[b + 1]! - p[a + 1]!
        const z = p[b + 2]! - p[a + 2]!
        const l = length(x, y, z)
        const most = wide[i]! * (1 + opens * (made ? 1 : 0.15 + 0.85 * r))
        const least = round[i]! * (1 - (made ? made.closes[i]! : closes * (0.15 + 0.85 * r)))
        if (l < 1e-6 || (l <= most && l >= least)) continue
        if (l > most) loose = Math.max(loose, (l - most) / round[i]!)
        const by = (l > most ? OVER * (l - most) : 0.5 * (l - least)) / l
        const here = made ? 2 * by * made.light[i]! / (made.light[i]! + made.light[j]!) : by
        const there = made ? 2 * by * made.light[j]! / (made.light[i]! + made.light[j]!) : by
        p[a] = p[a]! + x * here
        p[a + 1] = p[a + 1]! + y * here
        p[a + 2] = p[a + 2]! + z * here
        p[b] = p[b]! - x * there
        p[b + 1] = p[b + 1]! - y * there
        p[b + 2] = p[b + 2]! - z * there
      }
    }
    return loose
  }

  /** Out of the body. The first time in a step `all` are looked at, then those that lay on it and those next to them. How far the deepest was in. */
  private push(all: boolean): number {
    const { points: p, out, near, solid, whose, net: { across, rows } } = this
    if (!solid && !whose.some(v => v > 0)) return 0
    let deep = 0
    if (all) near.fill(0)
    for (let i = across; i < across * rows; i++) {
      if (!all && !near[i]) continue
      const o = i * 3
      const x = p[o]!
      const y = p[o + 1]!
      const z = p[o + 2]!
      if (whose[i]! > 0) {
        // What is held goes where the fingers do, whatever it lies on.
        for (let z = 0; z < 3; z++) p[o + z] = this.heldWas[o + z]! + (this.heldNow[o + z]! - this.heldWas[o + z]!) * this.by
        if (Math.abs(p[o]! - x) + Math.abs(p[o + 1]! - y) + Math.abs(p[o + 2]! - z) < 1e-9) continue
      }
      else if (!solid?.push(p, o, i)) { continue }
      const a = p[o]! - x
      const b = p[o + 1]! - y
      const c = p[o + 2]! - z
      out[o] = out[o]! + a
      out[o + 1] = out[o + 1]! + b
      out[o + 2] = out[o + 2]! + c
      deep = Math.max(deep, length(a, b, c))
      const n = this.next(i)
      const m = this.last(i)
      near[i] = near[i - across] = 1
      if (i + across < across * rows) near[i + across] = 1
      if (n >= 0) near[n] = 1
      if (m >= 0) near[m] = 1
    }
    return deep
  }

  /** What was pushed out of the body rubs on it, and does not fly off by what it was pushed. */
  private rubs(turned: number, middle: number): void {
    const { points: p, from, out: pushed, goalNow, hangs, fabric: { rub }, net: { across, rows, metre } } = this
    for (let o = across * 3; o < across * rows * 3; o += 3) {
      let nx = pushed[o]!
      let ny = pushed[o + 1]!
      let nz = pushed[o + 2]!
      const by = length(nx, ny, nz)
      if (by < 1e-9) continue
      let holds = rub
      if (this.settles) {
        // Rubbing is not to leave it askew: the further off it is the less that holds it, and no further than CAUGHT.
        const off = length(p[o]! - goalNow[o]! - hangs[o]!, p[o + 1]! - goalNow[o + 1]! - hangs[o + 1]!, p[o + 2]! - goalNow[o + 2]! - hangs[o + 2]!)
        holds = holds * Math.max(0, 1 - off / (CAUGHT * this.tall * metre))
      }
      nx /= by
      ny /= by
      nz /= by
      // How far it went on what it lies on, which itself went by the turn.
      const gx = p[o]! - from[o]! - p[o + 2]! * turned
      const gy = p[o + 1]! - from[o + 1]!
      const gz = p[o + 2]! - from[o + 2]! + (p[o]! - middle) * turned
      const out = gx * nx + gy * ny + gz * nz
      const tx = gx - out * nx
      const ty = gy - out * ny
      const tz = gz - out * nz
      const slid = length(tx, ty, tz)
      const held = slid < 1e-9 ? 0 : Math.min(1, holds * by / slid)
      // It loses that way from its speed, and stays where the threads have it.
      from[o] = from[o]! + tx * held
      from[o + 1] = from[o + 1]! + ty * held
      from[o + 2] = from[o + 2]! + tz * held
      if (out > 0) {
        from[o] = from[o]! + nx * out
        from[o + 1] = from[o + 1]! + ny * out
        from[o + 2] = from[o + 2]! + nz * out
      }
    }
  }
}

function length(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z)
}
