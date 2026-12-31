// What is modelled of the things worn on a head: stiff ones, which turn with the head about the one point they are
// fixed at, and ones that hang from such a point, a chain of stiff pieces that swings. Everything here is told as the viewer sees it, with the whole figure's turn already done: what
// hangs goes on hanging down, and is swung by that turn as by any other.

import type { Body } from './bodies'
import type { VnextOrnament, VnextSwing } from './format'
import type { Rests } from './glasses'
import type { VnextSurface } from './load'
import type { Affine, Vec3 } from './math'
import { outOf } from './bodies'
import { restsOf } from './glasses'
import { cross, dot, minus, plus, smoothstep, transform, turnAbout, turnAffine, turnFromTo, turnThen, unit } from './math'
import { LIGHT, normals } from './mesh'

/** What takes an ornament along, as one stiff move; and for glasses how much further, right and up, its left arm and its right one go where they lie on the ears, null for one that does not. */
export type Hold = Affine & { arms?: readonly [readonly [number, number] | null, readonly [number, number] | null] }

/** How much further than as one stiff move what is `share` of the way along an arm goes (Rests). */
export function alongArm({ arms }: Pick<Hold, 'arms'>, share: number): readonly [number, number] {
  const by = share === 0 ? null : arms?.[share < 0 ? 0 : 1]
  return by ? [by[0] * Math.abs(share), by[1] * Math.abs(share)] : [0, 0]
}

/** A place on the head: a point, the way out of it, and the way up along it. */
export interface Seat { at: Vec3, out: Vec3, up: Vec3 }

const DOWN: Vec3 = [0, -1, 0]
/** How far off a seat the two points are by which a turn is told, in drawing units. */
const ARM = 4

/**
 * What it does is worked out in ticks of a frame's own time, all alike and none longer than this, in seconds. In ticks of
 * always the same length a frame of 1/60 second would have now more and now fewer of them, while the head goes on as
 * far in each: what hangs from that would shiver.
 */
const TICK = 1 / 288
/** Ticks it is given to come to rest in: 2.5 seconds. */
const SETTLING = 720
/** Falling, in metres a second each second. */
const GRAVITY = 9.8
/** Small light things hang calmer than they would by themselves: this share of what stops one dead is taken out of its swing. */
const CALM = 0.24
/** As measured that is lost in its ring, to what it hangs from, and only this to the air: half of what a cubic metre of that weighs, against so many kilograms for each square metre the wind meets. The latter is a guess, not measured. */
const AIR = 0.6 / 3
/** A piece counts as no lighter than this share of the whole, or it would be flung about. */
const LEAST_MASS = 0.06
/** No piece hangs further from plumb than this. */
const FURTHEST = 0.75
/** Rounds in which its pieces are brought back to their lengths, and those in which it is brought out of what it has gone into. */
const ROUNDS = 8
const OUTS = 2
/** How fast a piece turns after what it hangs on, in radians a second, how much slower each further down is, and how soon it stops. */
const TWIST = { pull: 15, further: 0.35, damp: 0.45 }
/** One alike all round shows much the same from any side, and only one side of it was drawn: it is turned by no more than this. */
const ROUND = 0.42
/** No point goes faster than this many times what the whole falls in its own time. */
const FASTEST = 2.2
/** From which turn to which, in radians, its sides are painted from further in: the drawing has its edge only once. */
const SIDES = [0.14, 0.55] as const

/** The three axes of a seat, its up made square to its out. */
function axesOf({ out, up }: Pick<Seat, 'out' | 'up'>): [Vec3, Vec3, Vec3] {
  const z = unit(out)
  const y = unit(plus(up, z, -dot(up, z)))
  return [cross(y, z), y, z]
}

/** What takes the seat `from`, and all that is stiff on it, to the seat `to`. */
export function between(from: Seat, to: Seat): Affine {
  const [a, b] = [axesOf(from), axesOf(to)]
  const m = new Float64Array(12)
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) m[r * 4 + c] = b[0][r]! * a[0][c]! + b[1][r]! * a[1][c]! + b[2][r]! * a[2][c]!
    m[r * 4 + 3] = to.at[r]! - (m[r * 4]! * from.at[0] + m[r * 4 + 1]! * from.at[1] + m[r * 4 + 2]! * from.at[2])
  }
  return m
}

/** What the place of `seat` is taken along by, as one stiff move, where `carry` moves points one by one. */
export function stiffly(carry: (out: Float64Array, o: number) => void, seat: Seat): Affine {
  const moved = (p: Vec3): Vec3 => {
    const out = Float64Array.from(p)
    carry(out, 0)
    return [out[0]!, out[1]!, out[2]!]
  }
  const at = moved(seat.at)
  return between(seat, { at, out: minus(moved(plus(seat.at, seat.out, ARM)), at), up: minus(moved(plus(seat.at, seat.up, ARM)), at) })
}

/** The turn alone of what `m` does. */
function turnedBy(m: Affine, [x, y, z]: Readonly<Vec3>): Vec3 {
  return [m[0]! * x + m[1]! * y + m[2]! * z, m[4]! * x + m[5]! * y + m[6]! * z, m[8]! * x + m[9]! * y + m[10]! * z]
}

function placed(seat: Seat, m: Affine): Seat {
  return { at: transform(m, ...seat.at), out: turnedBy(m, seat.out), up: turnedBy(m, seat.up) }
}

const toward = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]
/** How far round to a side something is turned. */
const roundOf = (m: Affine) => Math.atan2(m[2]!, m[10]!)
/** Of two ways to go along an axis the longer. */
const further = (a: number, b: number) => Math.abs(b) > Math.abs(a) ? b : a

/** A chain of stiff pieces that hangs from a pin. */
class Chain {
  /** Where its joints are, the pin first, and how far round each piece is turned: all there is to draw it from. */
  private points: Vec3[] = []
  private twists: number[] = []
  private speeds: Vec3[] = []
  private twistSpeeds: number[] = []
  /** Its seat and the bodies about it as they were at the last step; null before it hangs anywhere. */
  private last: { seat: Seat, bodies: Body[] } | null = null
  /** What takes each piece from where it was drawn. */
  pieces: Affine[] = []
  private readonly drawn: Vec3[]
  private readonly lengths: number[]
  /** How easily each joint is moved. */
  private readonly ease: number[]
  private readonly gravity: number
  /** How fast its swing dies down, to a second. */
  private readonly calm: number
  private readonly fastest: number

  constructor(private readonly swing: VnextSwing, private readonly seat: Seat, private readonly measured: boolean) {
    const { joints, masses, metre } = swing
    this.drawn = joints.slice(1).map((joint, i) => minus(joint, joints[i]!))
    this.lengths = this.drawn.map(d => Math.hypot(...d))
    const long = this.lengths.reduce((a, b) => a + b, 0)
    const heavy = masses.reduce((a, b) => a + b, 0)
    this.ease = [0, ...masses.map(mass => 1 / Math.max(mass / heavy, LEAST_MASS))]
    this.gravity = GRAVITY * metre
    const own = Math.sqrt(this.gravity / long)
    this.calm = 2 * CALM * own
    this.fastest = own * long * FASTEST
  }

  /** Every joint, and then each piece's turn; nothing before it hangs anywhere. */
  state(): number[] {
    return this.last ? [...this.points.flat(), ...this.twists] : []
  }

  fits(state: readonly number[]): boolean {
    return state.length === 0 || (state.length === this.swing.joints.length * 3 + this.drawn.length && state.every(Number.isFinite))
  }

  reset(): void {
    this.last = null
  }

  /** Goes on by `seconds`, its seat taken along by `m`. Before it hangs anywhere, it is let hang still there. */
  advance(m: Affine, bodies: Body[], seconds: number): void {
    const now = placed(this.seat, m)
    const { last } = this
    if (!last) {
      this.hang(m, now, bodies)
      return
    }
    const ticks = Math.ceil(seconds / TICK - 1e-6)
    for (let t = 1; t <= ticks; t++) this.tick(t / ticks, last, now, bodies, seconds / ticks)
    if (ticks > 0) {
      this.last = { seat: now, bodies }
      return
    }
    // A frame of no time still takes the pin along.
    this.points[0] = transform(m, ...this.swing.joints[0]!)
    this.link()
    this.pose()
  }

  private hang(m: Affine, now: Seat, bodies: Body[]): void {
    const pin = transform(m, ...this.swing.joints[0]!)
    let along = 0
    this.points = [pin, ...this.lengths.map(l => plus(pin, DOWN, along += l))]
    this.speeds = this.points.map(() => [0, 0, 0])
    this.twists = this.drawn.map(() => roundOf(m))
    this.twistSpeeds = this.drawn.map(() => 0)
    const there = { seat: now, bodies }
    for (let i = 0; i < SETTLING; i++) this.tick(1, there, now, bodies, TICK)
    this.last = there
  }

  /** Puts it as a stored frame had it. */
  place(m: Affine, bodies: Body[], state: readonly number[]): void {
    if (state.length === 0) {
      this.reset()
      return this.advance(m, bodies, 0)
    }
    const count = this.swing.joints.length
    this.points = Array.from({ length: count }, (_, i) => state.slice(i * 3, i * 3 + 3) as Vec3)
    this.twists = state.slice(count * 3)
    this.speeds = this.points.map(() => [0, 0, 0])
    this.twistSpeeds = this.twists.map(() => 0)
    this.last = { seat: placed(this.seat, m), bodies }
    this.pose()
  }

  /** The next `seconds`, by the end of which its seat is `t` of the way from `last` to `to`. */
  private tick(t: number, last: { seat: Seat, bodies: Body[] }, to: Seat, bodies: Body[], seconds: number): void {
    const { points, speeds, twists, twistSpeeds, swing, swing: { joints, radii, lies } } = this
    const seat = t === 1 ? to : { at: toward(last.seat.at, to.at, t), out: unit(toward(last.seat.out, to.out, t)), up: unit(toward(last.seat.up, to.up, t)) }
    const m = between(this.seat, seat)
    const before = points.map(p => [...p] as Vec3)
    twists.forEach((twist, i) => {
      const pull = TWIST.pull / (1 + TWIST.further * i)
      let off = (i > 0 ? twists[i - 1]! : roundOf(m)) - twist
      off -= 2 * Math.PI * Math.round(off / 2 / Math.PI)
      twistSpeeds[i]! += (off * pull * pull - 2 * TWIST.damp * pull * twistSpeeds[i]!) * seconds
      twists[i]! += twistSpeeds[i]! * seconds
    })
    points[0] = transform(m, ...joints[0]!)
    const keep = Math.exp(-this.calm * seconds)
    // How fast what it hangs from goes: that takes it along, and does not stop it.
    const along: Vec3 = this.measured && seconds > 0 ? minus(points[0]!, before[0]!).map(v => v / seconds) as Vec3 : [0, 0, 0]
    for (let i = 1; i < points.length; i++) {
      speeds[i] = plus(speeds[i]!, DOWN, this.gravity * seconds).map((v, z) => along[z]! + (v - along[z]!) * keep) as Vec3
      if (this.measured) {
        const held = 1 / (1 + AIR / swing.metre * Math.hypot(...speeds[i]!) * seconds)
        speeds[i] = speeds[i]!.map(v => v * held) as Vec3
      }
      points[i] = plus(points[i]!, speeds[i]!, seconds)
    }
    this.link()
    this.pose()
    for (let round = 0; round < OUTS; round++) {
      let pushed = false
      for (let i = 1; i < points.length; i++) {
        const push: Vec3 = [0, 0, 0]
        const [index, radius] = [i - 1, radii[i - 1]!]
        const [from, end] = [index, i].map(k => transform(this.pieces[index]!, ...joints[k]!)) as [Vec3, Vec3]
        // The end of a piece, and its middle.
        for (const along of [1, 0.5] as const) {
          if (lies) {
            // It goes no further into the hair than it was drawn, nor is it held further off than it is thick.
            const hair = lies[along < 1 && index > 0 ? index : i]!
            const out = turnedBy(m, hair.out)
            const least = Math.min(radius, dot(minus(toward(joints[index]!, joints[i]!, along), hair.at), hair.out))
            const deep = least - dot(minus(toward(from, end, along), transform(m, ...hair.at)), out)
            if (deep > 1e-9) push.forEach((v, z) => push[z] = further(v, out[z]! * deep / along))
          }
          bodies.forEach((body, k) => {
            const out = outOf(body, toward(last.bodies[k]!.at, body.at, t), { index, radius, from, to: end, along })
            if (out) push.forEach((v, z) => push[z] = further(v, out[z]! / along))
          })
        }
        if (push.every(v => v === 0)) continue
        pushed = true
        points[i] = plus(points[i]!, push)
      }
      if (!pushed) break
      this.link()
      this.pose()
    }
    for (let i = 1; i < points.length; i++) {
      const speed = minus(points[i]!, before[i]!).map(v => v / seconds) as Vec3
      const size = Math.hypot(...minus(speed, along))
      speeds[i] = size > this.fastest ? speed.map((v, z) => along[z]! + (v - along[z]!) * this.fastest / size) as Vec3 : speed
    }
  }

  /** Brings its pieces back to their lengths, and none further from plumb than it may be. */
  private link(): void {
    const { points, lengths, ease } = this
    for (let round = 0; round < ROUNDS; round++) {
      for (let i = 0; i < lengths.length; i++) {
        const d = minus(points[i + 1]!, points[i]!)
        const size = Math.hypot(...d) || 1
        const share = (size - lengths[i]!) / size / (ease[i]! + ease[i + 1]!)
        points[i] = plus(points[i]!, d, share * ease[i]!)
        points[i + 1] = plus(points[i + 1]!, d, -share * ease[i + 1]!)
      }
    }
    for (let i = 0; i < lengths.length; i++) {
      const d = minus(points[i + 1]!, points[i]!)
      const down = dot(d, DOWN)
      const side = plus(d, DOWN, -down)
      const across = Math.hypot(...side)
      if (down >= Math.cos(FURTHEST) * Math.hypot(down, across) || across <= 1e-9) continue
      const by = minus(plus(plus([0, 0, 0], DOWN, Math.cos(FURTHEST) * lengths[i]!), side, Math.sin(FURTHEST) * lengths[i]! / across), d)
      for (let k = i + 1; k < points.length; k++) points[k] = plus(points[k]!, by)
    }
  }

  /** Its pieces as its joints have them. As drawn they need not hang quite plumb: each is turned from how it was, not to where it points. */
  private pose(): void {
    const { points, twists, swing: { joints, round } } = this
    let at = points[0]!
    this.pieces = this.drawn.map((_, i) => {
      const twist = round?.[i] ? ROUND * Math.tanh(twists[i]! / ROUND) : twists[i]!
      const turn = turnThen(turnFromTo(DOWN, unit(minus(points[i + 1]!, points[i]!))), turnAbout([0, 1, 0], twist))
      const piece = turnAffine(turn, joints[i]!, minus(at, joints[i]!))
      at = transform(piece, ...joints[i + 1]!)
      return piece
    })
  }
}

/** What is told of an ornament besides its vertices. */
export interface OrnamentShown {
  readonly ornament: VnextOrnament
  /** The middle of its vertices, as drawn. */
  readonly middle: Vec3
  /** Of glasses told where their arms lie on the ears, how far along these all of it is; null for all else. */
  readonly rests: Rests | null
  /** False for one the painted head shows itself, or that has nothing to be held by. */
  readonly shown: boolean
  /** How far its place faces the viewer: 1 right at them, below 0 away. */
  readonly facing: number
  /** How far its sides are painted from further in. */
  readonly sided: number
  /** What takes the place it has on the head at rest to where the viewer sees that. */
  readonly hold: Hold
}

export class OrnamentMotion implements OrnamentShown {
  shown = false
  facing = 1
  sided = 0
  hold: Hold = new Float64Array(12)
  private readonly chain: Chain | null
  private readonly normal: Float32Array
  private readonly solids: readonly Body['solid'][]
  /** For each vertex its piece, and between two how far on the way to the next. */
  private readonly piece: Float32Array | null
  readonly middle: Vec3
  readonly rests: Rests | null

  /** `restLight` is filled in: how far each vertex faces the light as drawn. */
  constructor(readonly ornament: VnextOrnament, private readonly surface: VnextSurface, restLight: Float32Array, measured = false) {
    const { positions, triangles, drawn } = surface
    this.chain = ornament.swing ? new Chain(ornament.swing, ornament.seat, measured) : null
    this.solids = ornament.swing?.solids ?? []
    this.piece = ornament.swing ? Float32Array.from({ length: positions.length / 3 }, (_, v) => drawn[v * 3 + 2]!) : null
    this.rests = ornament.armRests?.some(Boolean) ? restsOf(positions, triangles, ornament) : null
    this.middle = [0, 1, 2].map(k => positions.reduce((sum, v, i) => i % 3 === k ? sum + v : sum, 0) / (positions.length / 3)) as Vec3
    this.normal = new Float32Array(positions.length)
    normals(positions, triangles, this.normal)
    // They are closed: wound with the outside out, they hold more than nothing.
    let volume = 0
    for (let i = 0; i < triangles.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map(k => minus(Array.from(positions.subarray(triangles[i + k]! * 3, triangles[i + k]! * 3 + 3)) as Vec3, ornament.seat.at))
      volume += dot(a!, cross(b!, c!))
    }
    for (let o = 0; o < this.normal.length; o += 3) {
      const size = (Math.hypot(this.normal[o]!, this.normal[o + 1]!, this.normal[o + 2]!) || 1) * (volume < 0 ? -1 : 1)
      for (let z = 0; z < 3; z++) this.normal[o + z]! /= size
      restLight[o / 3] = this.normal[o]! * LIGHT[0] + this.normal[o + 1]! * LIGHT[1] + this.normal[o + 2]! * LIGHT[2]
    }
  }

  get swings(): boolean {
    return this.chain !== null
  }

  state(): number[] {
    return this.chain?.state() ?? []
  }

  fits(state: readonly number[]): boolean {
    return this.chain!.fits(state)
  }

  /** Lets it hang still wherever it is held next. */
  reset(): void {
    this.chain?.reset()
  }

  /** Not held by anything in this pose. */
  hide(): void {
    this.shown = false
    this.reset()
  }

  /**
   * Its vertices and their light where `head` takes what is stiff on the head there, `trunk` what is by the trunk; what
   * swings `seconds` further on, or as it was in `stored`.
   */
  pose(head: Hold, trunk: (seat: Seat) => Affine, seconds: number, stored: readonly number[] | undefined, points: Float32Array, light: Float32Array): void {
    this.shown = true
    this.hold = head
    this.facing = turnedBy(head, this.ornament.seat.out)[2]
    const { chain } = this
    if (chain) {
      const bodies = this.solids.map((solid): Body => {
        const { on, at } = solid
        const as = on === 'head' ? head : trunk({ at, out: [0, 0, 1], up: [0, 1, 0] })
        return { at: transform(as, ...at), axes: [turnedBy(as, [1, 0, 0]), turnedBy(as, [0, 1, 0]), turnedBy(as, [0, 0, 1])], solid }
      })
      if (stored) chain.place(head, bodies, stored)
      else chain.advance(head, bodies, seconds)
    }
    const pieces = chain?.pieces ?? [head]
    this.sided = Math.max(...pieces.map(piece => smoothstep(...SIDES, Math.abs(roundOf(piece)))))
    // The light as each piece has it, turned back to how it was drawn.
    const lights = pieces.map(m => [0, 1, 2].map(c => m[c]! * LIGHT[0] + m[4 + c]! * LIGHT[1] + m[8 + c]! * LIGHT[2]))
    const { surface: { positions }, normal, piece } = this
    for (let v = 0, o = 0; o < points.length; v++, o += 3) {
      const at = piece ? Math.min(pieces.length - 1, piece[v]!) : 0
      const i = Math.floor(at)
      const t = at - i
      const m = pieces[i]!
      const l = lights[i]!
      const x = positions[o]!
      const y = positions[o + 1]!
      const z = positions[o + 2]!
      const px = m[0]! * x + m[1]! * y + m[2]! * z + m[3]!
      const py = m[4]! * x + m[5]! * y + m[6]! * z + m[7]!
      const pz = m[8]! * x + m[9]! * y + m[10]! * z + m[11]!
      const lit = normal[o]! * l[0]! + normal[o + 1]! * l[1]! + normal[o + 2]! * l[2]!
      if (t === 0) {
        points[o] = px
        points[o + 1] = py
        points[o + 2] = pz
        light[v] = lit
        continue
      }
      const n = pieces[i + 1]!
      const k = lights[i + 1]!
      points[o] = px + (n[0]! * x + n[1]! * y + n[2]! * z + n[3]! - px) * t
      points[o + 1] = py + (n[4]! * x + n[5]! * y + n[6]! * z + n[7]! - py) * t
      points[o + 2] = pz + (n[8]! * x + n[9]! * y + n[10]! * z + n[11]! - pz) * t
      light[v] = lit + (normal[o]! * k[0]! + normal[o + 1]! * k[1]! + normal[o + 2]! * k[2]! - lit) * t
    }
    if (!this.rests || !head.arms) return
    const { shares } = this.rests
    for (let v = 0; v < shares.length; v++) {
      const share = shares[v]!
      const by = share === 0 ? null : head.arms[share < 0 ? 0 : 1]
      if (!by) continue
      points[v * 3]! += by[0] * Math.abs(share)
      points[v * 3 + 1]! += by[1] * Math.abs(share)
    }
  }
}
