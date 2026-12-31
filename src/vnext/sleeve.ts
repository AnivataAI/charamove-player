// A sleeve as a tube of cloth: fast at the shoulder and at the cuff, longer and wider than the arm in it. It keeps its
// length and its girth, so what is too much of it can only fold; it weighs something, lies on the arm, and comes after it.
//
// As cloth.ts it goes on by steps of one length and is worked out with + - * / and square roots alone.

import type { Bend } from './bending'
import type { Fabric } from './cloth'
import type { Made, Material } from './fabric'
import type { Affine } from './math'
import type { RoundHips } from './roundhips'
import { TubeBending } from './bending'
import { CLINGS, PRESSES } from './cloth'
import { goesBack, hardlyMoves } from './clothskin'
import { asFolds, LIVELY, make, standing, STANDS } from './fabric'
import { clamp, shorterWay, smoothstep } from './math'

/** Steps a second. */
export const SLEEVE_RATE = 240
/** And for cloth as measured: what a lifted arm has it bear is too stiff to go by in longer ones. They are the easier, and cost not so much more. */
const FINE_RATE = 960
/** Where its bending is taken as it will be (TubeBending) that is no longer what asks for short ones, and twice as many points of a net cost no more. */
const EASED_RATE = 480
const EARTH = 9.8
const AIR = 1.2
const LAYER = 0.04
/** As in cloth.ts: how slow and near (metres) is at rest, and for how many steps; how far it then goes back a step, at most, to how it was drawn; and how little it moves in a step where it only lies. */
const QUIET = 0.02
const NEAR = 0.006
const STUCK = 0.006
const CAUGHT = 0.08
const QUIET_SECONDS = 0.15
const BACK = 2e-5
const STILL = 1.2e-6
/** Its lengths are gone over so many times at most, or till none is out by more than this share of itself. */
const ROUNDS = 24
const EASED_ROUNDS = 8
const LOOSE = 0.004
/** No thread is ever longer than drawn by more than this. */
const MOST = 0.1
const OVER = 0.6
/** Cloth follows what a breath makes of the arm it hangs on: so much wider than drawn, or as much as it was when it was last at rest. What the arm does as it is lifted is more, and is not the cloth's to follow. */
const SWELLS = 0.075
/** The arm in it, told at so many places; a point is looked for at so many of them either way of where it last was. One that comes over from the other half of a bent elbow is put out of this one by so much a step, in metres. */
export const CORE = 25
const ABOUT = 3
const EASES = 0.0005
/** A sleeve that lies on the trunk rubs there so many times more: it is not to swing off it twice. */
const RUBS_ON = 15
/** Further off the arm than this no point comes to it within a step, in metres. */
const SOON = 0.02
/** Cloth lies this much off the arm, in shares of its girth: the net is straight between its points. */
const OFF = 1.06
/** How far up the arm a cuff rides at most, on the forearm and above the elbow, when the sleeve is short of cloth over a bent elbow, in metres; by how much of what is short each step; and how it comes down again. */
const RIDES = 0.045
const RIDES_ABOVE = 0.12
const RIDES_BY = 2
const COMES_DOWN = 0.012
/** Ribs are drawn over the root of the hand; on a wrist that is lifted they close by this share of what they stand off the arm. */
const CLOSES = 0.75
/** Round an arm that stands up a sleeve whose cloth was never measured is held by its own folds on every side: how fast a row's middle is to the arm's, for each unit of way. */
const HELD_ROUND = 1400
/** Hanging, a sleeve is borne as it was drawn. What has been carried further up than that, in metres, none of it to all, is borne by nothing, and falls. */
const UP = [0.005, 0.02] as const
/** On an arm as far from hanging as this no cloth lies on her side any more. It lies there again, and rubs, once it has come this near to where it did, in metres, and has within so many seconds. */
const LEAVES = 0.5
const LIES_AGAIN = 0.003
const LIES_WITHIN = 0.1
/** As the arm comes down each ring of what fell from it is drawn along as one, so fast, for each unit of way, by this near to hanging: point by point it would turn over on the arm. */
const ALONG = [0, 0.5] as const
const DRAWN = 15
/** What is still caught, on the arm or in its own folds, so long after that hangs again, in seconds, none of it to all, is drawn down as a hand is shaken: so fast, for each unit of way. What has come through the arm is let back through it from the second on. */
const SHAKES = [0, 0.3] as const
const LETS_BACK = [0.8, 1.1] as const
const SHAKEN = 8
/** What has come over from one half of a bent elbow to the other is kept out of both till it is this far off the first, in metres. */
const CLEAR_OF = 0.01
/** While the arm hangs, what of the sleeve lies on the body's side, this near to it (in shares of how far out that is), goes with it, not after it. */
const ON_BODY = 1.2
/** What is folded in over a cuff, for each unit the sleeve is wider than it: down and up again; and at most this share of any row. */
const FOLDS = 1
const MOST_SPARE = 0.9

/** As in cloth.ts, for cloth as measured. */
const MOST_STIFF = 4000
const LEANS = 3
const WARM = 0.98
/** Where its bending is taken as it will be there is less to hold that back, and its points are light: it would shake for good. */
const WARM_EASED = 0.5

/** So much of a sleeve, in metres, hangs down from an arm that is lifted, on either side of a fold. */
const HANGS_DOWN = 0.1

/** `bend` and `inner` are told for a net with its points so far apart, in metres. */
const CLOSE = 0.01

/** Knitted wool, thick and soft. `opens` and `closes` are how much it gives, both ways, along and round. */
export const KNITTED_SLEEVE: Fabric = { weight: 0.35, airAcross: 3, airAlong: 2, airSlow: 1.6, inner: 10, dry: 0.21, bend: 18000, shear: 60, opens: 0.02, closes: 0.03, fold: 0, sewn: 900, rub: 0.3 }

/** The net a sleeve is worked out on: closed rows round it, from the shoulder down. */
export interface SleeveNet {
  across: number
  rows: number
  /** The net as drawn, in the figure's space. */
  rest: Float64Array
  /** How fast each point is to where the arm alone has it: 1 sewn there, 0 free. */
  hold: Float64Array
  /** What is within the trunk: there the garment goes on as its side, and is no tube. */
  inside: Uint8Array
  /** The row the cuff begins at, or how many there are. The cuff is drawn in: it goes as one, and may ride up the forearm. */
  cuff: number
  /** Pixels to a metre. */
  metre: number
  /** Of cloth as measured: whether nothing but that bears it on a lifted arm, so that it falls from there and folds by what it is. Else it is held round the arm. */
  falls?: boolean
}

/** Threads, two places each in `on`; and for each its least and greatest length, how much either end goes, what they go by together, and one part of its length. The first `half` say how far out it all is, and those `hidden` go round within the trunk. */
interface Threads { on: Int32Array, lengths: Float64Array, half: number, hidden: Uint8Array }

export interface SleeveDrive {
  /** The net where the arm alone has it. */
  goal: Float64Array
  /** The arm in it: CORE places down its middle, and how thick it is at each. */
  core: Float64Array
  girth: Float64Array
  /** 1 while the arm hangs as drawn: then what bears the cloth is what it was drawn with. */
  near: number
  turn: number
  middle: number
  wind: number
  /** How the trunk that it must stay out of stands. */
  trunk?: Affine
}

/**
 * The arm's middle goes on past its end by so many of its last pieces: a long sleeve is flung over the tips of the fingers
 * when the arm drops, and with nothing there would come down beside the hand, and never go back on.
 */
const PAST_TIP = 8
/**
 * In the crook of a lifted arm the cloth can be neither as long as it is nor out of the arm, and would be put from the one
 * to the other for good. There its folds lie on each other and hold: once the arm goes no faster than a breath, in metres
 * a second, for so many seconds, what the cloth does by itself dies down over so many more, and it goes with the arm.
 */
const STIRS = [0.015, 0.04] as const
const HOLDS = [1, 1] as const
/** As the arm goes on it is let go of again within so many seconds: not at once, or what the folds held back would be there in one leap. */
const LETS_GO = 0.15
/** What is laid in folds in the crook of the arm is shorter by at most this share. */
const CROOK = 0
/** Between these shares of hanging what is drawn within the trunk comes to be cloth of its own length as the arm is lifted; and how much longer it may be till then. */
const WITHIN = [0.5, 1] as const
const FREE = 9
/** So far from the body's middle a sleeve is, in metres, for how fast it goes as she turns. */
const OFF_MIDDLE = 0.25

export class SleeveCloth {
  /** Steps a second, how long one is, and that by the longest there are. */
  private readonly rate: number
  private readonly h: number
  private readonly pace: number
  readonly points: Float64Array
  /** How far each is from where the arm alone has it. */
  readonly moved: Float64Array
  asleep = true
  home = true
  steps = 0

  private readonly speed: Float64Array
  private readonly from: Float64Array
  private readonly goalLast: Float64Array
  private readonly goalNow: Float64Array
  private readonly goalWas: Float64Array
  private readonly coreLast = new Float64Array(CORE * 3)
  private readonly core = new Float64Array(CORE * 3)
  private girth: Float64Array = new Float64Array(CORE)
  private readonly pull: Float64Array
  private readonly out: Float64Array
  private readonly was: Float64Array
  readonly down: Float64Array
  /** As long as each thread down it is pulled out: what the cuff holds up of it lies folded as drawn. */
  readonly long: Float64Array
  private readonly round: Float64Array
  private readonly slant: Float64Array
  private readonly tied: Threads
  /** How long each may be at most, as drawn. */
  private readonly most: Float64Array
  private readonly least: Float64Array
  /** How much longer than that a breath may have them. */
  private readonly swells: Float64Array
  /** Which piece of the arm each point is at, and how near its middle it may come, in shares of its girth there. */
  private readonly piece: Int32Array
  private readonly room: Float64Array
  /** How much further in than that it still is, having just come over to this piece. */
  private readonly late: Float64Array
  private readonly close: Uint8Array
  private readonly weight: number
  /** How far out from the body's middle each may not come nearer than, hanging as drawn and lifted, in shares of how far it reaches. */
  private readonly offBody: Float64Array
  /** The first of them in this step: hanging, no further out than the arm alone has it, for a breath does not swell the trunk all round alike. */
  private readonly offNow: Float64Array
  private readonly offLifted: Float64Array
  /** How far each hangs against the body's side as drawn, 0 to 1. */
  private readonly onBody: Float64Array
  /** What draws it back under where it hung, for each unit of way: a pendulum as long as the loose part. */
  private readonly swings: number
  /** What bends and what rubs in the cloth, for a net as close as this one. */
  private readonly bends: number
  private readonly bendsRound: number
  private readonly rubsIn: number
  /** How far the cuff has ridden up, and which way that is. */
  readonly ride: Float64Array
  private readonly ridesTo: number
  private readonly atCuff: number
  /** Where round the tube each column is: the sides of a triangle of length one. */
  private readonly about: Float64Array
  private readonly up = new Float64Array(3)
  private readonly mean = new Float64Array(3)
  private near = 1
  private turn = 0
  private left = 0
  private quiet = 0
  private lying = 0
  private started = false
  /** For how long the arm has been still, in seconds. */
  private stillFor = 0
  /** How much of what the cloth does by itself is held back for that. */
  private held = 0
  /** How far each lies where it lay as drawn since the arm was last lifted, 0 to 1, and for how long that has hung, in seconds. */
  private readonly lain: Float64Array
  private hung = 0
  /** How far cloth that lies folded on itself is let through, for what is shaken down to open again. */
  private shaken = 0
  /** In the crook of the arm a point lies between two of its pieces: the other one, -1 for none, and how far it is still in that. */
  private readonly other: Int32Array
  private readonly lateOther: Float64Array
  /** The first and last row with anything free in them. */
  private readonly first: number
  private readonly last: number

  private readonly made: Made | null
  private readonly bendsAt: Float64Array | null = null
  private readonly bendsRoundAt: Float64Array | null = null
  /** Cloth as measured, all of it: bent by what each point weighs and how far apart they are there. */
  private readonly full: Made | null
  /** Whether it falls from a lifted arm (SleeveNet). */
  private readonly falls: boolean
  /** How that bends; for each bend the point it is at, by how much that tells and whether it is round it; what each pulls by now; and how fast each point goes, against the arm. */
  private readonly eased: TubeBending | null = null
  private bendsBy: [number, number, boolean][] = []
  private bendsTold = new Float64Array(0)
  private against = new Float64Array(0)
  /** The same as a net as close as this can fold it: what weighs down is borne so, as an arm is lifted. */
  private readonly folds: Made | null
  private readonly slants: boolean
  private readonly feels: number
  private readonly pulled: Float64Array
  /** How far each is bent otherwise than drawn as its threads have slid, down and round, as HangingCloth's. */
  private readonly slid: Float64Array
  private readonly slidRound: Float64Array
  /** `made` as it is with the arm so near, by `full` and `folds`; and for how near that was told. */
  private readonly told: Pick<Made, 'ahead' | 'behind' | 'below' | 'above' | 'slips' | 'slipsRound' | 'sticks' | 'sticksRound' | 'buckles'> | null
  private toldFor = Number.NaN
  /** The points next to each, one and the other way round. */
  private readonly nexts: Int32Array
  private readonly prevs: Int32Array
  /** How readily each goes by a thread aslant, and how much that gives. */
  private readonly goes: Float64Array
  private readonly gives: Float64Array
  /** From each point of the arm to the next, and that squared. */
  private readonly along = new Float64Array(CORE * 4)

  constructor(readonly net: SleeveNet, readonly fabric: Fabric, still: SleeveDrive, readonly body: RoundHips | null = null) {
    const { across, rows, rest, hold, metre } = net
    const count = across * rows
    const size = count * 3
    this.nexts = Int32Array.from({ length: count }, (_, i) => (i + 1) % across ? i + 1 : i + 1 - across)
    this.prevs = Int32Array.from({ length: count }, (_, i) => i % across ? i - 1 : i - 1 + across)
    this.falls = !!net.falls && !!fabric.of && !fabric.only
    this.rate = this.falls ? EASED_RATE : fabric.of && !fabric.only ? FINE_RATE : SLEEVE_RATE
    this.h = 1 / this.rate
    this.pace = SLEEVE_RATE / this.rate
    this.feels = fabric.feels ?? (fabric.of ? LIVELY.sleeve : 1)
    const room = () => new Float64Array(size)
    this.points = rest.slice()
    this.moved = room()
    this.speed = room()
    this.from = room()
    this.goalLast = rest.slice()
    this.goalNow = rest.slice()
    this.goalWas = rest.slice()
    this.pull = room()
    this.out = room()
    this.was = room()
    this.weight = EARTH * metre * fabric.weight / (fabric.weight + AIR * LAYER)
    const apart = (i: number, j: number) => length(rest[i * 3]! - rest[j * 3]!, rest[i * 3 + 1]! - rest[j * 3 + 1]!, rest[i * 3 + 2]! - rest[j * 3 + 2]!)
    this.down = Float64Array.from({ length: count }, (_, i) => i < across ? 0 : apart(i, i - across))
    this.round = Float64Array.from({ length: count }, (_, i) => apart(i, this.next(i)))
    const spare = this.spare()
    this.long = this.down.map((d, i) => d * (1 + spare[Math.floor(i / across)]!))
    this.slant = Float64Array.from({ length: count * 2 }, (_, n) => {
      const i = n >> 1
      return i < across ? 0 : n % 2 ? apart(this.next(i), i - across) : apart(i, this.next(i) - across)
    })
    let first = rows
    let last = 0
    for (let i = 0; i < count; i++) {
      if (hold[i]! >= 1) continue
      first = Math.min(first, Math.floor(i / across))
      last = Math.floor(i / across)
    }
    this.first = Math.max(1, first)
    this.last = Math.min(rows - 1, last)
    this.tied = this.threads()
    this.most = this.tied.lengths.filter((_, k) => k % 6 === 1)
    this.least = this.tied.lengths.filter((_, k) => k % 6 === 0)
    this.swells = this.most.map(l => l * SWELLS)
    let long = 0
    for (let r = this.first; r <= this.last; r++) long += this.down[r * across]!
    this.swings = this.weight / Math.max(0.05 * metre, long)
    let wide = 0
    for (let i = this.first * across; i < count; i++) wide += this.round[i]! / (count - this.first * across) / metre
    this.bends = fabric.bend * (CLOSE / wide) ** 2
    this.bendsRound = (fabric.bendRound ?? fabric.bend) * (CLOSE / wide) ** 2
    this.rubsIn = fabric.inner * (CLOSE / wide) ** 2
    // Cloth as measured (fabric.ts): its bending by how far apart its own points are, and its shear.
    const made = this.made = fabric.of ? make(standing(fabric.of, fabric.stands ?? STANDS), { across, rows, closed: true, rest, metre }, this.rate, fabric.of, false, this.falls) : null
    this.full = fabric.only ? null : made
    let cells = 0
    for (let i = this.first * across; i < count; i++) cells += (this.round[i]! + this.down[i]!) / 2 / (count - this.first * across) / metre
    // As stiff as it stands first: to stand so many times as far with what the net asks for would be both.
    const lifted = (): Material => this.falls ? asFolds(standing(fabric.of!, fabric.stands ?? STANDS), cells, HANGS_DOWN) : standing(asFolds(fabric.of!, cells, HANGS_DOWN), fabric.stands ?? STANDS)
    this.folds = this.full && make(lifted(), { across, rows, closed: true, rest, metre }, this.rate, fabric.of, true, this.falls)
    if (made && fabric.only) {
      const mass = fabric.of!.weight + AIR * LAYER
      const at = (stiff: number, a: number, b: number) => 2 * Math.min(MOST_STIFF, stiff / (mass * ((a + b) / 2 / metre) ** 4))
      this.bendsAt = Float64Array.from({ length: count }, (_, i) => i < across || i + across >= count ? 0 : at(made.stiffDown[i + across]!, this.down[i]!, this.down[i + across]!))
      this.bendsRoundAt = Float64Array.from({ length: count }, (_, i) => i < across ? 0 : at(made.stiffRound[i]!, this.round[i]!, this.round[this.prev(i)]!))
    }
    this.slants = !!made && fabric.only?.aslant !== false
    this.pulled = new Float64Array(this.slants ? count * 2 : 0)
    const each = () => new Float64Array(count)
    this.told = this.full && { ahead: each(), behind: each(), below: each(), above: each(), slips: each(), slipsRound: each(), sticks: each(), sticksRound: each(), buckles: each() }
    if (this.falls) this.eased = this.tube(this.full!, this.folds!)
    this.goes = Float64Array.from({ length: count }, (_, i) => made && hold[i]! < 1 ? made.light[i]! * (1 - hold[i]!) : 0)
    this.gives = Float64Array.from({ length: count }, (_, i) => made ? this.rate * this.rate / made.aslant[i]! : 0)
    this.slid = new Float64Array(this.full ? size : 0)
    this.lain = new Float64Array(count).fill(1)
    this.other = new Int32Array(count).fill(-1)
    this.lateOther = new Float64Array(count)
    this.slidRound = new Float64Array(this.full ? size : 0)
    this.piece = new Int32Array(count)
    this.room = new Float64Array(count)
    this.late = new Float64Array(count)
    this.close = new Uint8Array(count)
    this.core.set(still.core)
    this.coreLast.set(still.core)
    this.girth = still.girth
    for (let i = 0; i < count; i++) {
      let best = Infinity
      for (let k = 0; k < CORE - 1; k++) {
        const far = this.fromArm(rest, i * 3, k)
        if (far >= best) continue
        best = far
        this.piece[i] = k
      }
      this.fromArm(rest, i * 3, this.piece[i]!)
      this.room[i] = Math.min(OFF, Math.sqrt(best) / this.thick)
    }
    this.ride = new Float64Array(across)
    this.about = Float64Array.from({ length: across * 2 }, (_, n) => (n % 2 ? Math.sin : Math.cos)((n >> 1) / across * 2 * Math.PI))
    this.atCuff = this.piece[Math.min(rows - 1, net.cuff) * across]!
    this.ridesTo = metre * (this.atCuff > (CORE - 1) * 0.6 ? RIDES : RIDES_ABOVE)
    this.offBody = new Float64Array(count)
    this.offNow = new Float64Array(count)
    this.onBody = new Float64Array(count)
    this.offLifted = new Float64Array(count)
    this.outside(body, Math.round((CORE - 1) * 0.58))
    if (still.trunk) this.stands(still.trunk)
  }

  /** Past the elbow what hangs from a lifted arm stays before the body; what was drawn within it, higher up, may stay there. */
  private outside(body: RoundHips | null, elbow: number): void {
    const { offBody, offLifted, net: { rest } } = this
    offBody.fill(0)
    offLifted.fill(0)
    if (!body) return
    for (let i = 0; i < offBody.length; i++) {
      const drawn = body.drawn(rest[i * 3]!, rest[i * 3 + 1]!, rest[i * 3 + 2]!)
      this.onBody[i] = clamp((ON_BODY - drawn) / 0.1, 0, 1)
      offBody[i] = Math.min(1, drawn === Infinity ? 1 : drawn)
      offLifted[i] = this.piece[i]! >= elbow ? 1 : offBody[i]!
    }
  }

  /**
   * How much longer the cloth of each row is than it was drawn. A sleeve wider than its cuff is held up by it: it falls past
   * where it is gathered by about as much as it is wider, and comes back up under itself, and only the outside was drawn.
   */
  private spare(): Float64Array {
    const { down, round, net: { across, rows, cuff } } = this
    const spare = new Float64Array(rows)
    if (cuff >= rows) return spare
    const mean = (of: Float64Array, r: number) => of.subarray(r * across, (r + 1) * across).reduce((a, b) => a + b, 0) / across
    const wide = Array.from({ length: rows }, (_, r) => mean(round, r) * across / (2 * Math.PI))
    let widest = rows >> 1
    for (let r = widest; r < cuff; r++) {
      if (wide[r]! > wide[widest]!) widest = r
    }
    const least = Math.min(...wide.slice(cuff))
    // Right above the cuff, where it is drawn in folds: what is painted further up is as long as it was drawn.
    let left = FOLDS * Math.max(0, wide[widest]! - least)
    for (let r = Math.min(cuff, rows - 1); r > rows >> 1 && left > 0; r--) {
      const long = mean(down, r)
      spare[r] = Math.min(MOST_SPARE, left / long)
      left -= spare[r]! * long
    }
    return spare
  }

  get any(): boolean {
    return this.first <= this.last
  }

  reset(): void {
    this.started = false
    this.stillFor = this.held = this.hung = 0
    this.lain.fill(1)
    this.other.fill(-1)
  }

  /** Whether it hangs nowhere yet. */
  get fresh(): boolean {
    return !this.started
  }

  private next(i: number): number {
    return this.nexts[i]!
  }

  private prev(i: number): number {
    return this.prevs[i]!
  }

  // What fromArm() found: the nearest place on the arm's middle, and how thick it is there.
  private ax = 0
  private ay = 0
  private az = 0
  private thick = 0

  /** From each point of the arm to the next, as it stands in this step. */
  private laid(): void {
    const { core: c, along } = this
    for (let k = 0, a = 0, b = 0; k < CORE - 1; k++, a += 3, b += 4) {
      const x = c[a + 3]! - c[a]!
      const y = c[a + 4]! - c[a + 1]!
      const z = c[a + 5]! - c[a + 2]!
      along[b] = x
      along[b + 1] = y
      along[b + 2] = z
      along[b + 3] = x * x + y * y + z * z || 1
    }
  }

  /** How far off that piece of the arm it is there, squared: as fromArm() tells it. */
  private farFrom(px: number, py: number, pz: number, k: number): number {
    const { core: c, along } = this
    const a = k * 3
    const b = k * 4
    const x = along[b]!
    const y = along[b + 1]!
    const z = along[b + 2]!
    let t = ((px - c[a]!) * x + (py - c[a + 1]!) * y + (pz - c[a + 2]!) * z) / along[b + 3]!
    t = t < 0 ? 0 : t > 1 ? k < CORE - 2 ? 1 : t > PAST_TIP ? PAST_TIP : t : t
    const d = px - (c[a]! + x * t)
    const e = py - (c[a + 1]! + y * t)
    const f = pz - (c[a + 2]! + z * t)
    return d * d + e * e + f * f
  }

  /** How far, squared, `p[o]` is from piece `k` of the arm. */
  private fromArm(p: Float64Array, o: number, k: number): number {
    const { core: c, girth } = this
    const a = k * 3
    const x = c[a + 3]! - c[a]!
    const y = c[a + 4]! - c[a + 1]!
    const z = c[a + 5]! - c[a + 2]!
    const u = p[o]! - c[a]!
    const v = p[o + 1]! - c[a + 1]!
    const w = p[o + 2]! - c[a + 2]!
    let t = (u * x + v * y + w * z) / (x * x + y * y + z * z || 1)
    t = t < 0 ? 0 : t > 1 ? k < CORE - 2 ? 1 : t > PAST_TIP ? PAST_TIP : t : t
    this.ax = c[a]! + x * t
    this.ay = c[a + 1]! + y * t
    this.az = c[a + 2]! + z * t
    this.thick = girth[k]! + (girth[k + 1]! - girth[k]!) * (t > 1 ? 1 : t)
    const d = p[o]! - this.ax
    const e = p[o + 1]! - this.ay
    const f = p[o + 2]! - this.az
    return d * d + e * e + f * f
  }

  advance(drive: SleeveDrive, seconds: number): void {
    const { points, speed, goalLast, goalNow, moved, core, coreLast } = this
    this.girth = drive.girth
    if (!this.started) {
      this.started = true
      this.stand(drive)
      goalLast.set(drive.goal)
      coreLast.set(drive.core)
      this.near = drive.near
      this.left = 0
      if (drive.trunk) this.stands(drive.trunk)
      if (drive.near === 1) return
      // Stood up with an arm lifted: it is let hang from there.
      this.asleep = this.home = false
      goalNow.set(drive.goal)
      core.set(drive.core)
      for (let s = 0; s < this.rate * 3; s++) this.step(0, drive.middle, 0)
      speed.fill(0)
    }
    if (drive.trunk) this.body?.pose(drive.trunk)
    const turned = shorterWay(drive.turn - this.turn)
    const still = drive.wind === 0 && drive.near === this.near && hardlyMoves(goalLast, drive.goal, turned, seconds, this.net.metre)
    this.turn = drive.turn
    const before = this.left
    this.left += seconds
    const count = Math.floor(this.left * this.rate + 1e-6)
    this.left = Math.max(0, this.left - count * this.h)
    this.steps += count
    if (this.asleep && still) {
      points.set(drive.goal)
      for (let o = 0; !this.home && o < points.length; o++) points[o] = points[o]! + moved[o]!
      goalLast.set(drive.goal)
      this.goalWas.set(drive.goal)
      coreLast.set(drive.core)
      return
    }
    if (!still) {
      if (this.home) this.swelled()
      this.asleep = this.home = false
      this.quiet = this.lying = 0
    }
    this.widen(drive.goal, drive.near)
    const each = seconds > 0 ? this.h / seconds : 0
    const nearLast = this.near
    let gone = 0
    for (let s = 1; s <= count; s++) {
      const share = clamp((s * this.h - before) / seconds, 0, 1)
      for (let o = 0; o < goalNow.length; o++) goalNow[o] = goalLast[o]! + (drive.goal[o]! - goalLast[o]!) * share
      if (still) {
        for (let o = 0; o < points.length; o++) points[o] = points[o]! + (drive.goal[o]! - goalLast[o]!) * (share - gone)
        this.goalWas.set(goalNow)
      }
      gone = share
      for (let o = 0; o < core.length; o++) core[o] = coreLast[o]! + (drive.core[o]! - coreLast[o]!) * share
      this.near = nearLast + (drive.near - nearLast) * share
      this.body?.between(share)
      if (still && this.near === 1 && this.quiet >= this.rate * QUIET_SECONDS) {
        this.quiet++
        const many = 1 / this.pace
        if (this.quiet % many !== 0) continue
        if (goesBack(points, speed, goalNow, null, many * this.h, BACK * this.net.metre, (this.quiet - this.rate * QUIET_SECONDS) / many) >= 0.01) continue
        this.stand(drive)
        break
      }
      this.step(still ? 0 : turned * each, drive.middle, drive.wind)
      if (!still) continue
      if (this.near === 1) this.quiet = this.calm() ? this.quiet + 1 : 0
      else if (this.lies()) break
    }
    if (count > 0) this.near = drive.near
    goalLast.set(drive.goal)
    coreLast.set(drive.core)
    if (this.home) return
    for (let o = 0; o < moved.length; o++) moved[o] = points[o]! - drive.goal[o]!
  }

  /** Just woken: what the breath had made of it till then it may keep. */
  private swelled(): void {
    const { goalLast: g, most, swells, tied: { on } } = this
    for (let n = 0; n < most.length; n++) {
      const a = on[n * 2]!
      const b = on[n * 2 + 1]!
      swells[n] = Math.max(SWELLS * most[n]!, length(g[b]! - g[a]!, g[b + 1]! - g[a + 1]!, g[b + 2]! - g[a + 2]!) - most[n]!)
    }
  }

  /**
   * In the crook of a bent arm its own two ends come together, and more cloth than there is way is laid in folds finer than
   * the net: there, and there only, a thread may be so much shorter. It never may be longer.
   *
   * Where the arm hangs, a breath makes it and what is drawn on it wider, and the cloth is held so wide; when it is
   * lifted that is not how the cloth lies.
   */
  private widen(goal: Float64Array, near: number): void {
    const { goalLast: g, most, least, swells, tied: { on, lengths, hidden } } = this
    const free = smoothstep(...WITHIN, near)
    for (let n = 0; n < most.length; n++) {
      const a = on[n * 2]!
      const b = on[n * 2 + 1]!
      if (hidden[n]) {
        // Out of the trunk it is cloth like any other; there it has no length of its own.
        lengths[n * 6] = least[n]! * (1 - free)
        lengths[n * 6 + 1] = most[n]! * (1 + FREE * free)
        continue
      }
      const now = length(goal[b]! - goal[a]!, goal[b + 1]! - goal[a + 1]!, goal[b + 2]! - goal[a + 2]!)
      const last = length(g[b]! - g[a]!, g[b + 1]! - g[a + 1]!, g[b + 2]! - g[a + 2]!)
      lengths[n * 6] = least[n]! * (1 - CROOK * (1 - near) * smoothstep(1, 0.6, Math.min(now, last) / (least[n]! || 1)))
      lengths[n * 6 + 1] = most[n]! + clamp(Math.max(now, last) - most[n]!, 0, swells[n]!) * near * near * near * near
    }
  }

  private stands(trunk: Affine): void {
    this.body?.pose(trunk)
    this.body?.pose(trunk)
    this.body?.between(1)
  }

  private stand(drive: SleeveDrive): void {
    this.turn = drive.turn
    this.points.set(drive.goal)
    this.goalWas.set(drive.goal)
    this.speed.fill(0)
    this.moved.fill(0)
    this.pulled.fill(0)
    this.slid.fill(0)
    this.slidRound.fill(0)
    this.asleep = this.home = true
    this.quiet = this.lying = 0
    this.ride.fill(0)
    this.late.fill(0)
  }

  private lies(): boolean {
    const { points, was, speed, net: { metre } } = this
    let most = 0
    for (let o = 0; o < points.length; o++) most = Math.max(most, Math.abs(points[o]! - was[o]!))
    was.set(points)
    this.lying = most < STILL * this.pace * metre ? this.lying + 1 : 0
    if (this.lying < this.rate * QUIET_SECONDS) return false
    speed.fill(0)
    return this.asleep = true
  }

  private calm(): boolean {
    const { points, speed, goalNow, net: { metre } } = this
    let fast = 0
    let far = 0
    for (let o = 0; o < points.length; o += 3) {
      fast = Math.max(fast, length(speed[o]!, speed[o + 1]!, speed[o + 2]!))
      far = Math.max(far, length(points[o]! - goalNow[o]!, points[o + 1]! - goalNow[o + 1]!, points[o + 2]! - goalNow[o + 2]!))
    }
    // Caught a little off how it was drawn, and still there: it goes back from there as well.
    return (fast < QUIET * metre && far < NEAR * metre) || (fast < STUCK * metre && far < CAUGHT * metre)
  }

  private step(whole: number, middle: number, wind: number): void {
    const turned = whole * this.feels
    if (this.feels < 1) this.taken()
    const { points: p, speed: v, from, out, goalNow: g, goalWas, up, net: { across, rows, hold, cuff } } = this
    const count = across * rows
    if (turned !== 0) {
      const t = turned / 2
      const c = (1 - t * t) / (1 + t * t)
      const s = 2 * t / (1 + t * t)
      for (let o = 0; o < count * 3; o += 3) {
        const x = p[o]! - middle
        const z = p[o + 2]!
        const a = v[o]!
        const b = v[o + 2]!
        p[o] = middle + x * c - z * s
        p[o + 2] = z * c + x * s
        v[o] = a * c - b * s
        v[o + 2] = b * c + a * s
      }
    }
    this.laid()
    this.pulls(turned, middle, wind)
    this.rides()
    from.set(p)
    for (let i = 0; i < count; i++) {
      const o = i * 3
      if (hold[i]! >= 1) {
        const cuffs = i >= cuff * across
        const by = cuffs ? this.ride[i % across]! : 0
        const closer = cuffs ? this.closes(i) : 0
        p[o] = g[o]! + up[0]! * by - this.dx * closer
        p[o + 1] = g[o + 1]! + up[1]! * by - this.dy * closer
        p[o + 2] = g[o + 2]! + up[2]! * by - this.dz * closer
        continue
      }
      p[o] = p[o]! + v[o]! * this.h
      p[o + 1] = p[o + 1]! + v[o + 1]! * this.h
      p[o + 2] = p[o + 2]! + v[o + 2]! * this.h
    }
    this.comesDown()
    this.shakes()
    out.fill(0)
    if (this.slants) this.aslantly(this.made!, true)
    this.push(true)
    let loose = 0
    const rounds = this.falls ? EASED_ROUNDS : ROUNDS
    for (let again = 0; again < rounds; again++) {
      if (this.slants && again < LEANS) this.aslantly(this.made!, false)
      loose = this.lengths()
      this.push(false)
      if (loose < LOOSE) break
    }
    if (loose > MOST - this.fabric.opens) this.yields()
    this.calms(turned, middle)
    this.rubs(turned, middle)
    for (let o = 0; o < count * 3; o++) v[o] = (p[o]! - from[o]!) * this.rate
    goalWas.set(g)
  }

  /** Rings of what fell from the arm, as that comes down. Like what is shaken down they have no speed by it. */
  private comesDown(): void {
    const { points: p, from, goalNow: g, lain, near, first, last, net: { across, hold } } = this
    const share = DRAWN * smoothstep(...ALONG, near) * this.h
    if (!this.falls || share === 0) return
    for (let r = first; r <= last; r++) {
      let [x, y, z] = [0, 0, 0]
      for (let i = r * across; i < (r + 1) * across; i++) {
        if (hold[i]! >= 1) continue
        const by = (1 - lain[i]!) / across * share
        x += (g[i * 3]! - p[i * 3]!) * by
        y += (g[i * 3 + 1]! - p[i * 3 + 1]!) * by
        z += (g[i * 3 + 2]! - p[i * 3 + 2]!) * by
      }
      if (x === 0 && y === 0 && z === 0) continue
      for (let i = r * across; i < (r + 1) * across; i++) {
        if (hold[i]! >= 1) continue
        const o = i * 3
        p[o] = p[o]! + x
        p[o + 1] = p[o + 1]! + y
        p[o + 2] = p[o + 2]! + z
        from[o] = from[o]! + x
        from[o + 1] = from[o + 1]! + y
        from[o + 2] = from[o + 2]! + z
      }
    }
  }

  /** What has not come down by itself, once the arm has hung for a while. */
  private shakes(): void {
    this.shaken = 0
    if (!this.falls) return
    const { points: p, from, goalNow: g, lain, late, other, room, girth, piece, near, net: { hold } } = this
    this.hung = near === 1 ? this.hung + this.h : 0
    const share = SHAKEN * smoothstep(...SHAKES, this.hung) * this.h
    if (share === 0) return
    const back = smoothstep(...LETS_BACK, this.hung)
    for (let i = 0; i < hold.length; i++) {
      const by = share * (1 - lain[i]!)
      if (hold[i]! >= 1) continue
      if (back > 0) {
        late[i] = by === 0 ? 0 : Math.max(late[i]!, girth[piece[i]!]! * room[i]! * back * (1 - lain[i]!))
        other[i] = -1
      }
      if (by === 0) continue
      this.shaken = back
      // That gives it no speed: it is not to swing off from it.
      for (let o = i * 3; o < i * 3 + 3; o++) {
        const way = (g[o]! - p[o]!) * by
        p[o] = p[o]! + way
        from[o] = from[o]! + way
      }
    }
  }

  /** What of the arm's way the cloth does not feel takes it along, and gives it no speed. */
  private taken(): void {
    const { points: p, goalNow: g, goalWas: w, feels, net: { hold } } = this
    for (let o = 0; o < p.length; o++) {
      const way = (g[o]! - w[o]!) * (1 - feels)
      w[o] = w[o]! + way
      if (hold[Math.floor(o / 3)]! < 1) p[o] = p[o]! + way
    }
  }

  /** As HangingCloth's: what each thread aslant pulls by, from where it is after the step. */
  private aslantly(m: Made, begins: boolean): void {
    const { points: p, slant, pulled, first, last, nexts, goes, gives, h, net: { across } } = this
    const buckles = this.told ? this.told.buckles : m.buckles
    const end = (last + 1) * across
    const warm = this.falls ? WARM_EASED : WARM
    for (let odd = 0; odd < 2; odd++) {
      for (let i = first * across + odd; i < end; i += 2) {
        const n = nexts[i]!
        const give = gives[i]!
        const most = buckles[i]! * h * h
        for (let way = 0; way < 2; way++) {
          const from = way ? n : i
          const to = (way ? i : n) - across
          const here = goes[from]!
          const there = goes[to]!
          const a = from * 3
          const b = to * 3
          const x = p[b]! - p[a]!
          const y = p[b + 1]! - p[a + 1]!
          const z = p[b + 2]! - p[a + 2]!
          const l = Math.sqrt(x * x + y * y + z * z)
          if (l < 1e-6 || here + there === 0) continue
          const o = i * 2 + way
          const had = pulled[o]!
          const was = begins ? 0 : had
          const all = begins ? had * warm : was + (l - slant[o]! - give * was) / (here + there + give)
          const now = all > most ? most : all < -most ? -most : all
          pulled[o] = now
          const by = (now - was) / l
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

  // Which way out of the arm's middle closes() found a point of the cuff to be.
  private dx = 0
  private dy = 0
  private dz = 0

  /** By how much of its way out of the arm a point of the cuff is nearer to it than drawn. */
  private closes(i: number): number {
    const { goalNow: g, up } = this
    const o = i * 3
    this.fromArm(g, o, this.piece[i]!)
    const x = g[o]! - this.ax
    const y = g[o + 1]! - this.ay
    const z = g[o + 2]! - this.az
    // Straight out: its end is past where the arm is told.
    const along = x * up[0]! + y * up[1]! + z * up[2]!
    this.dx = x - up[0]! * along
    this.dy = y - up[1]! * along
    this.dz = z - up[2]! * along
    return CLOSES * (1 - this.near) * Math.max(0, 1 - this.thick * OFF / (length(this.dx, this.dy, this.dz) || 1))
  }

  /** The cuff goes up the arm by what the threads above it are short of, further on the side where they are shorter, and down again when they are not. */
  private rides(): void {
    const { points: p, core, up, long, ride, atCuff, near, fabric: { opens }, net: { across, rows, cuff } } = this
    if (cuff >= rows) return
    const a = Math.max(0, atCuff - 3) * 3
    const b = Math.min(CORE - 1, atCuff + 2) * 3
    const l = length(core[a]! - core[b]!, core[a + 1]! - core[b + 1]!, core[a + 2]! - core[b + 2]!) || 1
    for (let z = 0; z < 3; z++) up[z] = (core[a + z]! - core[b + z]!) / l
    let even = 0
    let x = 0
    let y = 0
    for (let c = 0; c < across; c++) {
      const o = (cuff * across + c) * 3
      const u = ((cuff - 1) * across + c) * 3
      const short = Math.max(0, length(p[o]! - p[u]!, p[o + 1]! - p[u + 1]!, p[o + 2]! - p[u + 2]!) - long[cuff * across + c]! * (1 + opens)) * RIDES_BY * (1 - near) - ride[c]! * COMES_DOWN * (1 + near)
      even += short / across
      x += short * this.about[c * 2]! * 2 / across
      y += short * this.about[c * 2 + 1]! * 2 / across
    }
    for (let c = 0; c < across; c++) ride[c] = clamp(ride[c]! + (4 * even + x * this.about[c * 2]! + y * this.about[c * 2 + 1]!) * (1 - this.held) * this.pace, 0, this.ridesTo)
  }

  /** Cloth as measured, bent otherwise than it was drawn, round and down: told from the goal, that lies as the arm has it. */
  private bentMade(made: Made, i: number, n: number, m: number, u: number, d: number): void {
    const { points: p, goalNow: g, pull, round, down, slid, slidRound, told, net: { metre } } = this
    const { light } = made
    const { ahead, behind, below, above, slips, slipsRound, sticks, sticksRound } = told!
    const a = i * 3
    const own = light[i]!
    const l1 = round[m / 3]!
    const l2 = round[i]!
    let ox = (p[n]! - p[a]! - g[n]! + g[a]!) / l2 - (p[a]! - p[m]! - g[a]! + g[m]!) / l1
    let oy = (p[n + 1]! - p[a + 1]! - g[n + 1]! + g[a + 1]!) / l2 - (p[a + 1]! - p[m + 1]! - g[a + 1]! + g[m + 1]!) / l1
    let oz = (p[n + 2]! - p[a + 2]! - g[n + 2]! + g[a + 2]!) / l2 - (p[a + 2]! - p[m + 2]! - g[a + 2]! + g[m + 2]!) / l1
    // Its threads slide where it is bent further than they catch; what it is held by till then is `more`. As HangingCloth's.
    let x = ox - slidRound[a]!
    let y = oy - slidRound[a + 1]!
    let z = oz - slidRound[a + 2]!
    let l = Math.sqrt(x * x + y * y + z * z)
    let by = l > slipsRound[i]! ? slipsRound[i]! / l : 1
    if (by < 1) {
      slidRound[a] = ox - x * by
      slidRound[a + 1] = oy - y * by
      slidRound[a + 2] = oz - z * by
    }
    let more = sticksRound[i]! * by
    ox += more * x
    oy += more * y
    oz += more * z
    const fore = metre * ahead[i]!
    const back = metre * behind[i]!
    const nextTo = light[n / 3]!
    const lastTo = light[m / 3]!
    pull[a] = pull[a]! + (ox * fore + ox * back) * own
    pull[a + 1] = pull[a + 1]! + (oy * fore + oy * back) * own
    pull[a + 2] = pull[a + 2]! + (oz * fore + oz * back) * own
    pull[n] = pull[n]! - ox * fore * nextTo
    pull[n + 1] = pull[n + 1]! - oy * fore * nextTo
    pull[n + 2] = pull[n + 2]! - oz * fore * nextTo
    pull[m] = pull[m]! - ox * back * lastTo
    pull[m + 1] = pull[m + 1]! - oy * back * lastTo
    pull[m + 2] = pull[m + 2]! - oz * back * lastTo
    if (d < 0) return
    const j = d / 3
    const lower = down[j]!
    const upper = down[i]!
    ox = p[d]! - p[a]! - g[d]! + g[a]! - (p[a]! - p[u]! - g[a]! + g[u]!) * lower / upper
    oy = p[d + 1]! - p[a + 1]! - g[d + 1]! + g[a + 1]! - (p[a + 1]! - p[u + 1]! - g[a + 1]! + g[u + 1]!) * lower / upper
    oz = p[d + 2]! - p[a + 2]! - g[d + 2]! + g[a + 2]! - (p[a + 2]! - p[u + 2]! - g[a + 2]! + g[u + 2]!) * lower / upper
    x = ox - slid[d]!
    y = oy - slid[d + 1]!
    z = oz - slid[d + 2]!
    l = Math.sqrt(x * x + y * y + z * z)
    by = l > slips[j]! ? slips[j]! / l : 1
    if (by < 1) {
      slid[d] = ox - x * by
      slid[d + 1] = oy - y * by
      slid[d + 2] = oz - z * by
    }
    more = sticks[j]! * by
    ox += more * x
    oy += more * y
    oz += more * z
    const low = below[j]!
    const high = above[j]!
    const lowTo = light[j]!
    const highTo = light[u / 3]!
    pull[a] = pull[a]! + (ox * low + ox * high) * own
    pull[a + 1] = pull[a + 1]! + (oy * low + oy * high) * own
    pull[a + 2] = pull[a + 2]! + (oz * low + oz * high) * own
    pull[d] = pull[d]! - ox * low * lowTo
    pull[d + 1] = pull[d + 1]! - oy * low * lowTo
    pull[d + 2] = pull[d + 2]! - oz * low * lowTo
    pull[u] = pull[u]! - ox * high * highTo
    pull[u + 1] = pull[u + 1]! - oy * high * highTo
    pull[u + 2] = pull[u + 2]! - oz * high * highTo
  }

  /** The bending of cloth that falls: down it and round it. */
  private tube(made: Made, folds: Made): TubeBending {
    const { round, down, first, last, h, net: { across, rows, hold, metre } } = this
    const [drops, rounds]: [Bend[], Bend[]] = [[], []]
    const [a, b]: [[number, number, boolean][], [number, number, boolean][]] = [[], []]
    for (let i = first * across; i < (last + 1) * across; i++) {
      const [l1, l2] = [round[this.prev(i)]!, round[i]!]
      const of = (m: Made) => metre * m.ahead[i]! * l2 * (1 + m.sticksRound[i]!)
      rounds.push({ at: [this.prev(i), i, this.next(i)], by: [1 / l1, -1 / l1 - 1 / l2, 1 / l2], pull: Math.max(of(made), of(folds)) })
      b.push([i, metre * l2, true])
      const d = i + across
      if (d >= rows * across) continue
      const by = down[d]! / down[i]!
      const to = (m: Made) => m.below[d]! * (1 + m.sticks[d]!)
      drops.push({ at: [i - across, i, d], by: [by, -1 - by, 1], pull: Math.max(to(made), to(folds)) })
      a.push([d, 1, false])
    }
    this.against = new Float64Array(hold.length * 3)
    this.bendsBy = [...a, ...b]
    this.bendsTold = new Float64Array(this.bendsBy.length)
    const fixed = Uint8Array.from(hold, (v, i) => v >= 1 || i < first * across || i >= (last + 1) * across ? 1 : 0)
    return new TubeBending(this.net, Float64Array.from(made.light, light => 1 / light), fixed, drops, rounds, h * h)
  }

  /** What bends it and holds it aslant with the arm as near as now. */
  private tell(): void {
    const { full, folds, told, near } = this
    if (!full || near === this.toldFor) return
    this.toldFor = near
    const lifted = 1 - near
    for (const of of Object.keys(told!) as (keyof NonNullable<typeof told>)[]) {
      const to = told![of]
      const a = full[of]
      const b = folds![of]
      for (let i = 0; i < to.length; i++) to[i] = a[i]! + (b[i]! - a[i]!) * lifted
    }
    this.bendsBy.forEach(([i, by, rounds], n) => this.bendsTold[n] = by * (rounds ? told!.ahead[i]! * (1 + told!.sticksRound[i]!) : told!.below[i]! * (1 + told!.sticks[i]!)))
  }

  private pulls(turned: number, middle: number, wind: number): void {
    const { points: p, speed: v, pull, goalNow: g, goalWas: w, slant, weight, swings, onBody, near, first, last, fabric, net: { across, rows, hold, inside, metre } } = this
    const { lain } = this
    const { rubsIn: inner, bendsAt, bendsRoundAt, full: whole, falls } = this
    const { airAcross, airAlong, airSlow, dry, sewn } = fabric
    const shear = this.slants ? 0 : fabric.shear
    const holds = whole ? fabric.rub * PRESSES * EARTH * metre : 0
    pull.fill(0)
    this.tell()
    const { nexts, prevs } = this
    const end = (last + 1) * across
    for (let i = first * across; i < end; i++) {
      const a = i * 3
      const h = hold[i]!
      // What lies there only rubs: it holds to where it lay by no more than that, and past it slides.
      if (falls && near < LEAVES) lain[i] = 0
      const off = holds > 0 && (onBody[i]! > 0 || lain[i]! < 1) ? length(g[a]! - p[a]!, g[a + 1]! - p[a + 1]!, g[a + 2]! - p[a + 2]!) : 0
      if (lain[i]! < 1 && near >= LEAVES) lain[i] = clamp(lain[i]! + (off < LIES_AGAIN * metre ? 1 : -1) * this.h / LIES_WITHIN, 0, 1)
      const lies = onBody[i]! * lain[i]!
      const clings = off * CLINGS > holds ? holds / off : CLINGS
      const back = sewn * h * h + (swings + clings * lies) * near * near
      const u = a - across * 3
      const d = i + across < rows * across ? a + across * 3 : -1
      const n = nexts[i]! * 3
      const m = prevs[i]! * 3
      if (whole) {
        // As below, but for how it is bent.
        const free = d >= 0
        pull[a] = pull[a]! + ((g[a]! - p[a]!) * back + inner * (v[n]! + v[m]! - 2 * v[a]! + (free ? v[u]! + v[d]! - 2 * v[a]! : 0)))
        pull[a + 1] = pull[a + 1]! + ((g[a + 1]! - p[a + 1]!) * back + inner * (v[n + 1]! + v[m + 1]! - 2 * v[a + 1]! + (free ? v[u + 1]! + v[d + 1]! - 2 * v[a + 1]! : 0)))
        pull[a + 2] = pull[a + 2]! + ((g[a + 2]! - p[a + 2]!) * back + inner * (v[n + 2]! + v[m + 2]! - 2 * v[a + 2]! + (free ? v[u + 2]! + v[d + 2]! - 2 * v[a + 2]! : 0)))
        this.bentMade(whole, i, n, m, u, d)
        const borne = inside[i] || !falls ? near : near * (1 - smoothstep(UP[0] * metre, UP[1] * metre, p[a + 1]! - g[a + 1]!))
        pull[a + 1] = pull[a + 1]! - weight * (1 - borne) * (h >= 1 ? 0 : 1 - h) * (inside[i] ? 1 - near : 1)
        continue
      }
      const bend = bendsAt ? bendsAt[i]! : this.bends
      const bendsRound = bendsRoundAt ? bendsRoundAt[i]! : this.bendsRound
      for (let c = 0; c < 3; c++) {
        let by = (g[a + c]! - p[a + c]!) * back + inner * (v[n + c]! + v[m + c]! - 2 * v[a + c]! + (d < 0 ? 0 : v[u + c]! + v[d + c]! - 2 * v[a + c]!))
        const r = bendsRound * (p[n + c]! + p[m + c]! - 2 * p[a + c]! - (g[n + c]! + g[m + c]! - 2 * g[a + c]!))
        by += r
        pull[n + c] = pull[n + c]! - r / 2
        pull[m + c] = pull[m + c]! - r / 2
        if (d >= 0) {
          const q = bend * (p[u + c]! + p[d + c]! - 2 * p[a + c]! - (g[u + c]! + g[d + c]! - 2 * g[a + c]!))
          by += q
          pull[u + c] = pull[u + c]! - q / 2
          pull[d + c] = pull[d + c]! - q / 2
        }
        pull[a + c] = pull[a + c]! + by
      }
      // What is borne by what it is sewn to hangs there as it was drawn.
      pull[a + 1] = pull[a + 1]! - weight * (1 - near) * (h >= 1 ? 0 : 1 - h) * (inside[i] ? fabric.of ? 1 - near : 0 : 1)
      if (shear === 0) continue
      this.spring(i, this.next(i) - across, slant[i * 2]!, shear)
      this.spring(this.next(i), i - across, slant[i * 2 + 1]!, shear)
    }
    this.heldRound()
    if (this.eased) {
      const { against, bendsTold } = this
      for (let i = 0; i < hold.length; i++) {
        const a = i * 3
        against[a] = v[a]! - (g[a]! - w[a]! + g[a + 2]! * turned) * this.rate
        against[a + 1] = v[a + 1]! - (g[a + 1]! - w[a + 1]!) * this.rate
        against[a + 2] = v[a + 2]! - (g[a + 2]! - w[a + 2]! - (g[a]! - middle) * turned) * this.rate
      }
      this.eased.ease(pull, against, n => bendsTold[n]!, this.h)
    }
    // The first row, where it gives at all, is only drawn back to where it is sewn, and does not go past it.
    for (let i = 0; i < across; i++) {
      if (hold[i]! >= 1) continue
      const stiff = sewn * hold[i]! * hold[i]!
      const a = i * 3
      for (let o = a; o < a + 3; o++) {
        // It has been taken round with the trunk already.
        const round = o === a ? g[a + 2]! * turned : o === a + 1 ? 0 : (middle - g[a]!) * turned
        const goes = (g[o]! - w[o]! + round) * this.rate
        v[o] = goes + (v[o]! - goes + (g[o]! - p[o]!) * stiff * this.h) / (1 + 2 * Math.sqrt(stiff) * this.h + stiff * this.h * this.h)
      }
    }
    const drag = 0.5 * AIR / fabric.weight / metre * this.h
    const rubs = dry * metre * this.h
    for (let i = first * across; i < end; i++) {
      if (hold[i]! >= 1) continue
      const a = i * 3
      const n = nexts[i]! * 3
      const m = prevs[i]! * 3
      const u = a - across * 3
      const d = i + across < rows * across ? a + across * 3 : a
      const x = p[n]! - p[m]!
      const y = p[n + 1]! - p[m + 1]!
      const z = p[n + 2]! - p[m + 2]!
      const e = p[d]! - p[u]!
      const f = p[d + 1]! - p[u + 1]!
      const h = p[d + 2]! - p[u + 2]!
      let nx = y * h - z * f
      let ny = z * e - x * h
      let nz = x * f - y * e
      const l = length(nx, ny, nz) || 1
      nx /= l
      ny /= l
      nz /= l
      const vx = v[a]! + pull[a]! * this.h - wind
      const vy = v[a + 1]! + pull[a + 1]! * this.h
      const vz = v[a + 2]! + pull[a + 2]! * this.h
      const fast = length(vx, vy, vz)
      const along = 1 / (1 + airSlow * this.h + drag * airAlong * fast)
      const by = (vx * nx + vy * ny + vz * nz) * (1 / (1 + airSlow * this.h + drag * airAcross * fast) - along)
      v[a] = vx * along + nx * by + wind
      v[a + 1] = vy * along + ny * by
      v[a + 2] = vz * along + nz * by
      // What rubs in the cloth holds it to going as what it is on goes.
      const bx = v[a]! - (g[a]! - w[a]! + g[a + 2]! * turned) * this.rate
      const cy = v[a + 1]! - (g[a + 1]! - w[a + 1]!) * this.rate
      const bz = v[a + 2]! - (g[a + 2]! - w[a + 2]! - (g[a]! - middle) * turned) * this.rate
      const s = length(bx, cy, bz)
      const less = s < 1e-9 ? 0 : Math.min(1, (whole ? rubs + holds * this.h * onBody[i]! * lain[i]! * near : rubs * (1 + RUBS_ON * onBody[i]! * near)) / s)
      v[a] = v[a]! - bx * less
      v[a + 1] = v[a + 1]! - cy * less
      v[a + 2] = v[a + 2]! - bz * less
    }
  }

  private heldRound(): void {
    const { points: p, pull, core: c, piece, near, first, last, net: { across, hold } } = this
    if (near === 1 || this.falls) return
    for (let r = first; r <= last; r++) {
      let x = 0
      let y = 0
      let z = 0
      for (let o = r * across * 3; o < (r + 1) * across * 3; o += 3) {
        x += p[o]! / across
        y += p[o + 1]! / across
        z += p[o + 2]! / across
      }
      this.mean[0] = x
      this.mean[1] = y
      this.mean[2] = z
      let best = Infinity
      let at = piece[r * across]!
      for (let k = Math.max(0, at - 2 * ABOUT); k <= Math.min(CORE - 2, at + 2 * ABOUT); k++) {
        const far = this.farFrom(x, y, z, k)
        if (far >= best) continue
        best = far
        at = k
      }
      this.fromArm(this.mean, 0, at)
      const a = at * 3
      const stands = (c[a + 4]! - c[a + 1]!) / (length(c[a + 3]! - c[a]!, c[a + 4]! - c[a + 1]!, c[a + 5]! - c[a + 2]!) || 1)
      const by = HELD_ROUND * (1 - near) * Math.max(0, stands) ** 2
      for (let i = r * across; i < (r + 1) * across; i++) {
        const some = by * Math.max(0, 1 - hold[i]!)
        const o = i * 3
        pull[o] = pull[o]! - (x - this.ax) * some
        pull[o + 1] = pull[o + 1]! - (y - this.ay) * some
        pull[o + 2] = pull[o + 2]! - (z - this.az) * some
      }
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

  /** Every thread, down and round, in the order they are gone over: down the tube and up again, so that neither end comes first. */
  private threads(): Threads {
    const { down, long, round, first, last, fabric: { opens, closes }, net: { across, rows, hold, inside } } = this
    const on: number[] = []
    const lengths: number[] = []
    const hidden: number[] = []
    const add = (i: number, j: number, rest: number, most: number, round: boolean) => {
      // The faster one is to where the arm has it, the less it goes. What is within the trunk is no cloth: only the threads
      // that come out of it are.
      const a = hold[i]! >= 1 ? 0 : 1 - hold[i]!
      const b = hold[j]! >= 1 ? 0 : 1 - hold[j]!
      const within = round && (inside[i] || inside[j])
      if (a + b === 0 || (within && !this.fabric.of)) return
      hidden.push(within ? 1 : 0)
      // What real cloth hangs on so does hold it by a thread all of its length, however little the one end goes.
      const by = this.fabric.of ? a + b : Math.max(1, a + b)
      on.push(i * 3, j * 3)
      lengths.push(rest * (1 - closes), most * (1 + opens), a, b, by, a + b < 1 && !this.fabric.of ? 0 : 1 / (rest || 1))
    }
    const below = Math.min(rows - 1, last + 1)
    const ringwise = () => {
      for (let odd = 0; odd < 2; odd++) {
        for (let r = first; r <= below; r++) {
          for (let i = r * across + odd; i < (r + 1) * across; i += 2) add(i, this.next(i), round[i]!, round[i]!, true)
        }
      }
    }
    const row = (r: number) => {
      for (let i = r * across; i < (r + 1) * across; i++) add(i, i - across, down[i]!, long[i]!, false)
    }
    ringwise()
    for (let r = first; r <= below; r++) row(r)
    const half = on.length / 2
    for (let r = below; r >= first; r--) row(r)
    ringwise()
    return { on: Int32Array.from(on), lengths: Float64Array.from(lengths), half, hidden: Uint8Array.from(hidden) }
  }

  /** Every thread is as long as it was drawn, but for what it gives. By what share the worst was out. */
  private lengths(): number {
    const { points: p, tied: { on, lengths, half } } = this
    const least = 1 - this.shaken
    let loose = 0
    for (let n = 0, k = 0; n < on.length / 2; n++, k += 6) {
      const a = on[n * 2]!
      const b = on[n * 2 + 1]!
      const x = p[b]! - p[a]!
      const y = p[b + 1]! - p[a + 1]!
      const z = p[b + 2]! - p[a + 2]!
      const l = Math.sqrt(x * x + y * y + z * z)
      const at = l < lengths[k]! * least ? lengths[k]! * least : l > lengths[k + 1]! ? lengths[k + 1]! : l
      if (at === l || l < 1e-6) continue
      const by = 2 * OVER * (l - at) / l / lengths[k + 4]!
      const wa = by * lengths[k + 2]!
      const wb = by * lengths[k + 3]!
      p[a] = p[a]! + x * wa
      p[a + 1] = p[a + 1]! + y * wa
      p[a + 2] = p[a + 2]! + z * wa
      p[b] = p[b]! - x * wb
      p[b + 1] = p[b + 1]! - y * wb
      p[b + 2] = p[b + 2]! - z * wb
      if (n < half) loose = Math.max(loose, Math.abs(l - at) * lengths[k + 5]!)
    }
    return loose
  }

  /** Out of the arm. With `look` each point's nearest piece of it is looked for anew, and which are near enough to it to be looked at again in this step. */
  private push(look: boolean): void {
    const { points: p, girth, out, piece, room, late, close, body, offBody, offNow, offLifted, other, lateOther, falls, near, first, last, goalNow: g, net: { across, hold, metre } } = this
    for (let i = first * across; i < (last + 1) * across; i++) {
      if (hold[i]! >= 1 || !(look || close[i])) continue
      const o = i * 3
      if (look) {
        const at = piece[i]!
        let best = Infinity
        const end = Math.min(CORE - 2, at + ABOUT)
        for (let k = Math.max(0, at - ABOUT); k <= end; k++) {
          const far = this.farFrom(p[o]!, p[o + 1]!, p[o + 2]!, k)
          if (far >= best) continue
          best = far
          piece[i] = k
        }
        late[i] = Math.max(0, late[i]! - EASES * this.pace * metre)
        if (Math.abs(piece[i]! - at) > 1) {
          this.fromArm(p, o, piece[i]!)
          const was = late[i]!
          late[i] = Math.max(0, this.thick * room[i]! - Math.sqrt(best))
          if (falls) {
            // Back where it was a moment ago it is as far in as it still was there.
            if (other[i]! >= 0 && Math.abs(other[i]! - piece[i]!) <= 1) late[i] = Math.min(late[i]!, lateOther[i]!)
            other[i] = at
            lateOther[i] = was
          }
        }
        else if (other[i]! >= 0) {
          lateOther[i] = Math.max(0, lateOther[i]! - EASES * this.pace * metre)
          const from = other[i]!
          let least = this.farFrom(p[o]!, p[o + 1]!, p[o + 2]!, from)
          for (let k = Math.max(0, from - 1); k <= Math.min(CORE - 2, from + 1); k++) {
            const far = this.farFrom(p[o]!, p[o + 1]!, p[o + 2]!, k)
            if (far >= least) continue
            least = far
            other[i] = k
          }
          const past = Math.max(girth[other[i]!]!, girth[other[i]! + 1]!) * room[i]! + CLEAR_OF * metre
          if (Math.abs(other[i]! - piece[i]!) <= 1 || least > past * past) other[i] = -1
        }
        // Come over so far that the arm's middle lies between it and the cloth round it, it would be put out on the wrong side
        // and stay caught there: the threads take it back through first.
        if (late[i]! > 0 && this.astray(i)) {
          late[i] = this.thick * room[i]!
          other[i] = -1
        }
        close[i] = body || Math.sqrt(best) < Math.max(girth[piece[i]!]!, girth[piece[i]! + 1]!) * room[i]! + SOON * metre ? 1 : 0
      }
      if (body) {
        if (look) offNow[i] = offBody[i]! - Math.max(0, offBody[i]! - body.far(g, o)) * near
        const x = p[o]!
        const y = p[o + 1]!
        const z = p[o + 2]!
        if (body.push(p, o, offNow[i]! + (offLifted[i]! - offBody[i]!) * (1 - near))) {
          out[o] = out[o]! + p[o]! - x
          out[o + 1] = out[o + 1]! + p[o + 1]! - y
          out[o + 2] = out[o + 2]! + p[o + 2]! - z
        }
      }
      this.clears(o, piece[i]!, room[i]!, late[i]!)
      if (other[i]! >= 0) this.clears(o, other[i]!, room[i]!, lateOther[i]!)
    }
  }

  /** Puts a point out of one piece of the arm. As fromArm(), in one go: this is most of the work. */
  private clears(o: number, k: number, room: number, late: number): void {
    const { points: p, core: c, along, girth, out } = this
    const a = k * 3
    const x = along[k * 4]!
    const y = along[k * 4 + 1]!
    const z = along[k * 4 + 2]!
    let t = ((p[o]! - c[a]!) * x + (p[o + 1]! - c[a + 1]!) * y + (p[o + 2]! - c[a + 2]!) * z) / along[k * 4 + 3]!
    t = t < 0 ? 0 : t > 1 ? k < CORE - 2 ? 1 : t > PAST_TIP ? PAST_TIP : t : t
    const least = (girth[k]! + (girth[k + 1]! - girth[k]!) * (t > 1 ? 1 : t)) * room - late
    if (least <= 0) return
    const u = p[o]! - (c[a]! + x * t)
    const v = p[o + 1]! - (c[a + 1]! + y * t)
    const w = p[o + 2]! - (c[a + 2]! + z * t)
    const far = u * u + v * v + w * w
    if (far >= least * least || far < 1e-6) return
    const by = least / Math.sqrt(far) - 1
    p[o] = p[o]! + u * by
    p[o + 1] = p[o + 1]! + v * by
    p[o + 2] = p[o + 2]! + w * by
    out[o] = out[o]! + u * by
    out[o + 1] = out[o + 1]! + v * by
    out[o + 2] = out[o + 2]! + w * by
  }

  /**
   * Two points that come out of a bent arm on either side of it would have the thread between them stretched by it: cloth
   * is not, so the arm gives way to both till they are together again.
   */
  private yields(): void {
    const { points: p, piece, girth, late, room, tied: { on, lengths, half } } = this
    for (let n = 0; n < half; n++) {
      const a = on[n * 2]!
      const b = on[n * 2 + 1]!
      const over = length(p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!) - lengths[n * 6 + 1]! * (1 + MOST) / (1 + this.fabric.opens)
      if (over <= 0) continue
      this.fromArm(p, a, piece[a / 3]!)
      const across = (p[a]! - this.ax) * (p[b]! - this.ax) + (p[a + 1]! - this.ay) * (p[b + 1]! - this.ay) + (p[a + 2]! - this.az) * (p[b + 2]! - this.az) < 0
      for (const i of [a / 3, b / 3]) late[i] = Math.min(girth[piece[i]!]! * room[i]!, late[i]! + (across ? Infinity : over))
    }
  }

  /** Whether a point is on the other side of the arm's middle than the four it hangs together with. */
  private astray(i: number): boolean {
    const { points: p, piece, net: { across, rows } } = this
    this.fromArm(p, i * 3, piece[i]!)
    const middle = [this.ax, this.ay, this.az]
    const n = this.next(i) * 3
    const m = this.prev(i) * 3
    const u = (i - across) * 3
    const d = i + across < rows * across ? (i + across) * 3 : u
    let side = 0
    for (let c = 0; c < 3; c++) side += (p[i * 3 + c]! - middle[c]!) * (p[n + c]! + p[m + c]! + p[u + c]! + p[d + c]! - 4 * middle[c]!)
    return side < 0
  }

  /** Once the arm has been still for a while the cloth comes to be, too. */
  private calms(turned: number, middle: number): void {
    const { points: p, from, goalNow: g, goalWas: w, near, net: { metre, hold } } = this
    let fast = 0
    for (let o = 0; o < g.length; o += 3) fast = Math.max(fast, (g[o]! - w[o]!) ** 2 + (g[o + 1]! - w[o + 1]!) ** 2 + (g[o + 2]! - w[o + 2]!) ** 2)
    const stirs = smoothstep(...STIRS, (Math.sqrt(fast) / metre + Math.abs(turned) * OFF_MIDDLE) * this.rate)
    this.stillFor = near === 1 ? 0 : clamp(this.stillFor + this.h * (1 - stirs) - (this.stillFor > HOLDS[0] ? this.h * HOLDS[1] / LETS_GO : 1) * stirs, 0, HOLDS[0] + HOLDS[1])
    const share = this.held = clamp((this.stillFor - HOLDS[0]) / HOLDS[1], 0, 1) ** 4
    if (share === 0) return
    for (let i = 0; i < hold.length; i++) {
      if (hold[i]! >= 1) continue
      const o = i * 3
      const x = from[o]! + g[o]! - w[o]! + g[o + 2]! * turned
      const y = from[o + 1]! + g[o + 1]! - w[o + 1]!
      const z = from[o + 2]! + g[o + 2]! - w[o + 2]! - (g[o]! - middle) * turned
      p[o] = p[o]! + (x - p[o]!) * share
      p[o + 1] = p[o + 1]! + (y - p[o + 1]!) * share
      p[o + 2] = p[o + 2]! + (z - p[o + 2]!) * share
    }
  }

  /** What lies on the arm is held by it, and does not fly off by what it was pushed. */
  private rubs(turned: number, middle: number): void {
    const { points: p, from, out, goalNow: g, goalWas: w, fabric: { rub } } = this
    for (let o = 0; o < out.length; o += 3) {
      const by = length(out[o]!, out[o + 1]!, out[o + 2]!)
      if (by < 1e-9) continue
      const nx = out[o]! / by
      const ny = out[o + 1]! / by
      const nz = out[o + 2]! / by
      const gx = p[o]! - from[o]! - (g[o]! - w[o]! + g[o + 2]! * turned)
      const gy = p[o + 1]! - from[o + 1]! - (g[o + 1]! - w[o + 1]!)
      const gz = p[o + 2]! - from[o + 2]! - (g[o + 2]! - w[o + 2]! - (g[o]! - middle) * turned)
      const off = gx * nx + gy * ny + gz * nz
      const tx = gx - off * nx
      const ty = gy - off * ny
      const tz = gz - off * nz
      const slid = length(tx, ty, tz)
      const held = slid < 1e-9 ? 0 : Math.min(1, rub * by / slid)
      const flies = off > 0 ? off : 0
      from[o] = from[o]! + tx * held + nx * flies
      from[o + 1] = from[o + 1]! + ty * held + ny * flies
      from[o + 2] = from[o + 2]! + tz * held + nz * flies
    }
  }
}

function length(x: number, y: number, z: number): number {
  return Math.sqrt(x * x + y * y + z * z)
}
