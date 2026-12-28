// What is modelled of the things worn on a head: stiff ones, which turn with the head about the one point they are
// fixed at, and ones that hang from such a point, a chain of stiff pieces that swings in the same fixed steps as all
// that hangs loose. Everything here is told as the viewer sees it, with the whole figure's turn already done: what
// hangs goes on hanging down, and is swung by that turn as by any other.

import type { Body } from './bodies'
import type { VnextOrnament, VnextSwing } from './format'
import type { VnextSurface } from './load'
import type { Affine, Vec3 } from './math'
import { outOf } from './bodies'
import { cross, dot, minus, plus, smoothstep, transform, turnAbout, turnAffine, turnFromTo, turnThen, unit } from './math'
import { LIGHT, normals } from './mesh'
import { STEP } from './strand'

/** A place on the head: a point, the way out of it, and the way up along it. */
export interface Seat { at: Vec3, out: Vec3, up: Vec3 }

const DOWN: Vec3 = [0, -1, 0]
/** How far off a seat the two points are by which a turn is told, in drawing units. */
const ARM = 4

/** What it does in a second is worked out in this many parts of a step of what hangs loose. */
const PARTS = 2
const TICK = STEP / PARTS
/** Ticks it is given to come to rest in: 2.5 seconds. */
const SETTLING = 720
/** Falling, in metres a second each second. */
const GRAVITY = 9.8
/** Small light things hang calmer than they would by themselves: this share of what stops one dead is taken out of its swing. */
const CALM = 0.24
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
  private readonly keep: number
  private readonly fastest: number

  constructor(private readonly swing: VnextSwing, private readonly seat: Seat) {
    const { joints, masses, metre } = swing
    this.drawn = joints.slice(1).map((joint, i) => minus(joint, joints[i]!))
    this.lengths = this.drawn.map(d => Math.hypot(...d))
    const long = this.lengths.reduce((a, b) => a + b, 0)
    const heavy = masses.reduce((a, b) => a + b, 0)
    this.ease = [0, ...masses.map(mass => 1 / Math.max(mass / heavy, LEAST_MASS))]
    this.gravity = GRAVITY * metre
    const own = Math.sqrt(this.gravity / long)
    this.keep = Math.exp(-2 * CALM * own * TICK)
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

  /** Goes on by `steps`, its seat taken along by `m`. Before it hangs anywhere, it is let hang still there. */
  advance(m: Affine, bodies: Body[], steps: number): void {
    const now = placed(this.seat, m)
    const { last } = this
    if (!last) {
      this.hang(m, now, bodies)
      return
    }
    const ticks = steps * PARTS
    for (let t = 1; t <= ticks; t++) this.tick(t / ticks, last, now, bodies)
    if (ticks > 0) {
      this.last = { seat: now, bodies }
      return
    }
    // A frame too short for a step still takes the pin along.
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
    for (let i = 0; i < SETTLING; i++) this.tick(1, there, now, bodies)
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

  private tick(t: number, last: { seat: Seat, bodies: Body[] }, to: Seat, bodies: Body[]): void {
    const { points, speeds, twists, twistSpeeds, swing: { joints, radii, lies } } = this
    const seat = t === 1 ? to : { at: toward(last.seat.at, to.at, t), out: unit(toward(last.seat.out, to.out, t)), up: unit(toward(last.seat.up, to.up, t)) }
    const m = between(this.seat, seat)
    const before = points.map(p => [...p] as Vec3)
    twists.forEach((twist, i) => {
      const pull = TWIST.pull / (1 + TWIST.further * i)
      let off = (i > 0 ? twists[i - 1]! : roundOf(m)) - twist
      off -= 2 * Math.PI * Math.round(off / 2 / Math.PI)
      twistSpeeds[i]! += (off * pull * pull - 2 * TWIST.damp * pull * twistSpeeds[i]!) * TICK
      twists[i]! += twistSpeeds[i]! * TICK
    })
    points[0] = transform(m, ...joints[0]!)
    for (let i = 1; i < points.length; i++) {
      speeds[i] = plus(speeds[i]!, DOWN, this.gravity * TICK).map(v => v * this.keep) as Vec3
      points[i] = plus(points[i]!, speeds[i]!, TICK)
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
      const speed = minus(points[i]!, before[i]!).map(v => v / TICK) as Vec3
      const size = Math.hypot(...speed)
      speeds[i] = size > this.fastest ? speed.map(v => v * this.fastest / size) as Vec3 : speed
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
  /** False for one the painted head shows itself, or that has nothing to be held by. */
  readonly shown: boolean
  /** How far its place faces the viewer: 1 right at them, below 0 away. */
  readonly facing: number
  /** How far its sides are painted from further in. */
  readonly sided: number
  /** What takes the place it has on the head at rest to where the viewer sees that. */
  readonly hold: Affine
}

export class OrnamentMotion implements OrnamentShown {
  shown = false
  facing = 1
  sided = 0
  hold: Affine = new Float64Array(12)
  private readonly chain: Chain | null
  private readonly normal: Float32Array
  private readonly solids: readonly Body['solid'][]
  /** For each vertex its piece, and between two how far on the way to the next. */
  private readonly piece: Float32Array | null

  /** `restLight` is filled in: how far each vertex faces the light as drawn. */
  constructor(readonly ornament: VnextOrnament, private readonly surface: VnextSurface, restLight: Float32Array) {
    const { positions, triangles, drawn } = surface
    this.chain = ornament.swing ? new Chain(ornament.swing, ornament.seat) : null
    this.solids = ornament.swing?.solids ?? []
    this.piece = ornament.swing ? Float32Array.from({ length: positions.length / 3 }, (_, v) => drawn[v * 3 + 2]!) : null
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
   * swings `steps` further on, or as it was in `stored`.
   */
  pose(head: Affine, trunk: (seat: Seat) => Affine, steps: number, stored: readonly number[] | undefined, points: Float32Array, light: Float32Array): void {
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
      else chain.advance(head, bodies, steps)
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
      const next = t > 0 ? i + 1 : i
      const [m, n] = [pieces[i]!, pieces[next]!]
      const [x, y, z] = [positions[o]!, positions[o + 1]!, positions[o + 2]!]
      for (let r = 0; r < 3; r++) {
        const a = m[r * 4]! * x + m[r * 4 + 1]! * y + m[r * 4 + 2]! * z + m[r * 4 + 3]!
        points[o + r] = t > 0 ? a + (n[r * 4]! * x + n[r * 4 + 1]! * y + n[r * 4 + 2]! * z + n[r * 4 + 3]! - a) * t : a
      }
      const [a, b] = [lights[i]!, lights[next]!]
      const lit = (l: number[]) => normal[o]! * l[0]! + normal[o + 1]! * l[1]! + normal[o + 2]! * l[2]!
      light[v] = t > 0 ? lit(a) + (lit(b) - lit(a)) * t : lit(a)
    }
  }
}

/** How far behind its seat, of its size, a vertex of an ornament lies at most to count as before the head: the arms of glasses go on back along it. */
const BACK = 0.15
/** Looked at from the back in slices this deep, of its size, an arm goes on forward for as long as it is no wider than this from side to side: what it is hinged to is. */
const SLICE = 0.025
const NARROW = 0.04
/** An arm is bent if it goes this much of its ornament's size above the line from its hinge to its tip; before the bend it fades over this share of itself. */
const BENT = 0.012
const FADES = 0.2
/** From a turn of the head this far to this far, in radians, the arm of glasses there comes before the hair, if it is to. */
const ARM_SHOWS = [0.05, 0.25] as const
/** And from its being raised this far to this far their ends go into the hair. */
const ENDS_GO = [0.08, 0.13] as const
/** Vertices of an ornament at most that are asked how the head lies about them. */
const ASKED = 400

const sizeOf = ({ box: [left, top, right, bottom] }: VnextOrnament) => Math.max(right - left, bottom - top)

/** How far each vertex of an ornament is before its seat, along the way out of the head there. */
function beforeSeat(positions: Float32Array, { seat: { at, out } }: VnextOrnament): Float32Array {
  return Float32Array.from({ length: positions.length / 3 }, (_, v) => out.reduce((sum, way, c) => sum + (positions[v * 3 + c]! - at[c]!) * way, 0))
}

/**
 * For each vertex of an ornament −1 or 1 if it is of what goes on back along the head, on the picture's left or right, as
 * the arms of glasses do, and 0 if not. Toward the bend that goes down behind the ear that rises to −2 or 2, and stays so
 * from there on.
 */
export function alongHead(positions: Float32Array, ornament: VnextOrnament): Float32Array {
  const size = sizeOf(ornament)
  const far = beforeSeat(positions, ornament)
  const sides = far.map((_, v) => positions[v * 3]! < ornament.seat.at[0] ? -1 : 1)
  // From which slice on it is no arm any more, on either side.
  const [left, right] = [-1, 1].map((side) => {
    const slices = new Map<number, [number, number]>()
    far.forEach((z, v) => {
      if (sides[v] !== side) return
      const x = positions[v * 3]!
      const [least, most] = slices.get(Math.floor(z / size / SLICE)) ?? [x, x]
      slices.set(Math.floor(z / size / SLICE), [Math.min(least, x), Math.max(most, x)])
    })
    const all = [...slices].sort(([a], [b]) => a - b)
    if (all.length === 0 || all[0]![0] * SLICE >= -BACK) return -Infinity
    return all.find(([slice, [least, most]]) => slice >= 0 || most - least > size * NARROW)?.[0] ?? 0
  }) as [number, number]
  const along = far.map((z, v) => Math.floor(z / size / SLICE) < (sides[v]! < 0 ? left : right) ? sides[v]! : 0)
  const up = far.map((_, v) => ornament.seat.up.reduce((sum, way, c) => sum + positions[v * 3 + c]! * way, 0))
  for (const side of [-1, 1]) {
    const of = Array.from(along.keys()).filter(v => along[v] === side).sort((a, b) => far[b]! - far[a]!)
    if (of.length === 0) continue
    // Seen from the side: from its hinge to its tip, and where it is furthest above that line.
    const [hinge, tip] = [of[0]!, of.at(-1)!]
    const back = (v: number) => (far[hinge]! - far[v]!) / Math.max(1e-6, far[hinge]! - far[tip]!)
    const above = (v: number) => up[v]! - up[hinge]! - (up[tip]! - up[hinge]!) * back(v)
    const bend = of.reduce((a, b) => above(b) > above(a) ? b : a)
    if (above(bend) < size * BENT) continue
    for (const v of of) along[v] = side * (1 + smoothstep(back(bend) - FADES, back(bend), back(v)))
  }
  return along
}

/**
 * How far each arm of glasses, on the picture's left and right, has come before the hair with the head turned so, and
 * how far their ends are gone into it: a raised head's ears stay behind what the glasses do, and those would hang free.
 */
export function armsShown(arms: readonly boolean[], { yaw, nod }: { yaw: number, nod: number }): [number, number, number] {
  const [left, right] = [1, -1].map((side, i) => arms[i] ? smoothstep(...ARM_SHOWS, yaw * side) : 0) as [number, number]
  return [left, right, smoothstep(...ENDS_GO, -nod)]
}

/** Where in an ornament's points the vertices are that `is` holds for: enough of them. */
function asked(count: number, is: (v: number) => boolean): Uint32Array {
  const all = Uint32Array.from({ length: count }, (_, v) => v * 3).filter((_, v) => is(v))
  const each = Math.ceil(all.length / ASKED)
  return all.filter((_, i) => i % each === 0)
}

/** Those of an ornament that lie before the head, or on it. */
export function beforeHead(positions: Float32Array, ornament: VnextOrnament): Uint32Array {
  const far = beforeSeat(positions, ornament)
  return asked(far.length, v => far[v]! >= -BACK * sizeOf(ornament))
}

/** Those of what goes on back along the head on the left, and on the right. */
export function armsOf(along: Float32Array): [Uint32Array, Uint32Array] {
  return [-1, 1].map(side => asked(along.length, v => Math.sign(along[v]!) === side)) as [Uint32Array, Uint32Array]
}
