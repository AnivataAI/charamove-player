// What is worn on cloth and is no cloth: a chain laid round a sleeve, a star, a bow on it. It is held to the cloth it
// lies on, wherever that goes, and is worked out from where that is now alone: nothing of it is kept from frame to
// frame. A chain is as long as it was drawn, link by link; it slides on the cloth sooner than it is drawn out. As she
// stands every point is where it was drawn, to the last bit.

import type { Fickle } from './clothclock'
import type { VnextPart, VnextPlace } from './format'
import { goRound, soft, swingOf } from './lively'

/** What something lies on: where its points are now, the same array from frame to frame. */
export interface TrinketHost { part: VnextPart, points: Float32Array, triangles: Uint16Array | Uint32Array, drawn: Float32Array }

/** How far round a place its cloth is asked which way it faces, in drawing pixels: over its creases. */
const ROUND = 13
/** Its cloth is asked at so many vertices at most. */
const MOST_ASKED = 40
/** How often a chain's links are brought back to their length. */
const TIMES = 40
/** From how far to how far the cloth has turned from how it was drawn, as a cosine, what was drawn round its outline comes to lie flat on it. */
const TURNED = [0.985, 0.88] as const
/** A thing on cloth is this far off it, and a chain's middle so much of its thickness. */
const OFF = 0.4
const SUNK = 0.75
const MOST_THICK = 6
/** What hangs from the cloth loses so much of what would let it only just swing, and goes no further off it than this, in radians. */
const RUBS = 0.2
const MOST_OUT = 0.6
/** What hangs free turns about the way it hangs, toward her viewer, by up to this, in radians, when its cloth is seen from the side; no more so once that looks away. */
const SHOWS = 0.9
const FROM_SIDE = [0.6, 1.3, 1.9, 2.6] as const
/** What is gone on by at once, in seconds. */
const H = 1 / 480

type Frame = Float64Array // where it is, then its three axes: across, down, out

function smooth(from: number, to: number, v: number): number {
  const t = Math.max(0, Math.min(1, (v - from) / (to - from)))
  return t * t * (3 - 2 * t)
}

/** One place on the cloth, and which way the cloth lies there. */
class Seat {
  readonly rest: Frame = new Float64Array(12)
  readonly now: Frame = new Float64Array(12)
  private readonly corners = new Int32Array(3)
  private readonly shares = new Float64Array(3)
  private readonly asked: Int32Array
  private readonly across: Float64Array
  private readonly down: Float64Array
  private readonly faces: Int32Array
  private readonly sign: number

  constructor(private readonly host: TrinketHost, at: readonly [number, number, number]) {
    const { points, triangles } = host
    let least = Infinity
    const share = new Float64Array(3)
    for (let t = 0; t < triangles.length; t += 3) {
      const far = nearestOn(points, triangles, t, at, share, least)
      if (far >= least) continue
      least = far
      this.corners.set([triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3])
      this.shares.set(share)
    }
    const own = faceOf(points, this.corners, 0)
    const [a, b, c] = this.corners as unknown as [number, number, number]
    const [s, u, v] = this.shares as unknown as [number, number, number]
    const p = [0, 1, 2].map(z => points[a + z]! * s + points[b + z]! * u + points[c + z]! * v)
    const near = new Map<number, number>()
    const faces: number[] = []
    for (let t = 0; t < triangles.length; t += 3) {
      const o = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3]
      const far = o.map(at => (points[at]! - p[0]!) ** 2 + (points[at + 1]! - p[1]!) ** 2 + (points[at + 2]! - p[2]!) ** 2)
      if (Math.min(...far) > ROUND * ROUND) continue
      const face = faceOf(points, o, 0)
      // Not the far side of a thin sleeve.
      if (face[0]! * own[0]! + face[1]! * own[1]! + face[2]! * own[2]! <= 0) continue
      faces.push(...o)
      o.forEach((at, k) => near.set(at, far[k]!))
    }
    this.faces = Int32Array.from(faces)
    this.asked = Int32Array.from([...near].sort((a, b) => a[1] - b[1]).slice(0, MOST_ASKED).map(([at]) => at))
    // Which way is out: away from the middle of what is as high up.
    let [mx, mz, count] = [0, 0, 0]
    for (let o = 0; o < points.length; o += 3) {
      if (Math.abs(points[o + 1]! - p[1]!) > ROUND) continue
      mx += points[o]!
      mz += points[o + 2]!
      count++
    }
    this.sign = own[0]! * (p[0]! - mx / count) + own[2]! * (p[2]! - mz / count) < 0 ? -1 : 1
    const n = this.out()
    // Down as she stands, along the cloth; and across.
    const down = [n[1]! * n[0]!, n[1]! * n[1]! - 1, n[1]! * n[2]!]
    const size = Math.sqrt(down[0]! ** 2 + down[1]! ** 2 + down[2]! ** 2) || 1
    const [dx, dy, dz] = down.map(v => v / size) as [number, number, number]
    const [ex, ey, ez] = [dy * n[2]! - dz * n[1]!, dz * n[0]! - dx * n[2]!, dx * n[1]! - dy * n[0]!]
    this.across = Float64Array.from(this.asked, o => (points[o]! - p[0]!) * ex + (points[o + 1]! - p[1]!) * ey + (points[o + 2]! - p[2]!) * ez)
    this.down = Float64Array.from(this.asked, o => (points[o]! - p[0]!) * dx + (points[o + 1]! - p[1]!) * dy + (points[o + 2]! - p[2]!) * dz)
    const middle = (of: Float64Array) => of.reduce((sum, v) => sum + v, 0) / of.length
    for (const of of [this.across, this.down]) { const m = middle(of); of.forEach((v, k) => of[k] = v - m) }
    this.look(this.rest)
    this.now.set(this.rest)
  }

  private out(): Float64Array {
    const n = new Float64Array(3)
    for (let t = 0; t < this.faces.length; t += 3) {
      const f = faceOf(this.host.points, this.faces, t)
      n[0]! += f[0]!
      n[1]! += f[1]!
      n[2]! += f[2]!
    }
    const size = Math.sqrt(n[0]! ** 2 + n[1]! ** 2 + n[2]! ** 2) * this.sign || 1
    return n.map(v => v / size)
  }

  /** Where that place is now, and how the cloth lies there. */
  look(to: Frame = this.now): void {
    const { points } = this.host
    const { corners, shares } = this
    for (let z = 0; z < 3; z++) to[z] = points[corners[0]! + z]! * shares[0]! + points[corners[1]! + z]! * shares[1]! + points[corners[2]! + z]! * shares[2]!
    const n = this.out()
    let [x, y, z] = [0, 0, 0]
    this.asked.forEach((o, k) => {
      x += points[o]! * this.down[k]!
      y += points[o + 1]! * this.down[k]!
      z += points[o + 2]! * this.down[k]!
    })
    const along = x * n[0]! + y * n[1]! + z * n[2]!
    x -= along * n[0]!
    y -= along * n[1]!
    z -= along * n[2]!
    const size = Math.sqrt(x * x + y * y + z * z) || 1
    const [dx, dy, dz] = [x / size, y / size, z / size]
    to.set([dy * n[2]! - dz * n[1]!, dz * n[0]! - dx * n[2]!, dx * n[1]! - dy * n[0]!, dx, dy, dz, n[0]!, n[1]!, n[2]!], 3)
  }

  /** How far the cloth has turned here from how it was drawn, 0 to 1. */
  get turned(): number {
    const { rest, now } = this
    const out = rest[9]! * now[9]! + rest[10]! * now[10]! + rest[11]! * now[11]!
    const down = rest[6]! * now[6]! + rest[7]! * now[7]! + rest[8]! * now[8]!
    return 1 - smooth(TURNED[1], TURNED[0], Math.min(out, down))
  }
}

function faceOf(p: Float32Array, o: ArrayLike<number>, t: number): [number, number, number] {
  const [a, b, c] = [o[t]!, o[t + 1]!, o[t + 2]!]
  const [ux, uy, uz] = [p[b]! - p[a]!, p[b + 1]! - p[a + 1]!, p[b + 2]! - p[a + 2]!]
  const [vx, vy, vz] = [p[c]! - p[a]!, p[c + 1]! - p[a + 1]!, p[c + 2]! - p[a + 2]!]
  return [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]
}

/** How far a triangle is from a place, squared, and where on it that is; nothing is told of one that is no nearer than `least`. */
function nearestOn(p: Float32Array, triangles: Uint16Array | Uint32Array, t: number, at: readonly number[], share: Float64Array, least: number): number {
  const [a, b, c] = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3]
  const dot = (o: number, q: number, r: number, s: number) => (p[q]! - p[o]!) * (p[s]! - p[r]!) + (p[q + 1]! - p[o + 1]!) * (p[s + 1]! - p[r + 1]!) + (p[q + 2]! - p[o + 2]!) * (p[s + 2]! - p[r + 2]!)
  const [px, py, pz] = [at[0]! - p[a]!, at[1]! - p[a + 1]!, at[2]! - p[a + 2]!]
  if (Math.sqrt(px * px + py * py + pz * pz) - Math.sqrt(Math.max(dot(a, b, a, b), dot(a, c, a, c))) > Math.sqrt(least)) return Infinity
  const [bb, bc, cc] = [dot(a, b, a, b), dot(a, b, a, c), dot(a, c, a, c)]
  const [pb, pc] = [b, c].map(o => px * (p[o]! - p[a]!) + py * (p[o + 1]! - p[a + 1]!) + pz * (p[o + 2]! - p[a + 2]!)) as [number, number]
  const det = bb * cc - bc * bc
  let u = det > 0 ? (pb * cc - pc * bc) / det : 0
  let v = det > 0 ? (pc * bb - pb * bc) / det : 0
  if (u < 0 || v < 0 || u + v > 1) {
    let best = Infinity
    const edge = (x: number, y: number, dx: number, dy: number) => {
      // Along one side, from x, y by dx, dy, in shares of the two others.
      const size = dx * dx * bb + 2 * dx * dy * bc + dy * dy * cc
      const s = size > 0 ? Math.max(0, Math.min(1, ((pb - x * bb - y * bc) * dx + (pc - x * bc - y * cc) * dy) / size)) : 0
      const [x1, y1] = [x + s * dx, y + s * dy]
      const far = x1 * x1 * bb + 2 * x1 * y1 * bc + y1 * y1 * cc - 2 * (x1 * pb + y1 * pc)
      if (far < best) [best, u, v] = [far, x1, y1]
    }
    edge(0, 0, 1, 0)
    edge(0, 0, 0, 1)
    edge(1, 0, -1, 1)
  }
  share.set([1 - u - v, u, v])
  return Math.max(0, px * px + py * py + pz * pz + u * u * bb + 2 * u * v * bc + v * v * cc - 2 * (u * pb + v * pc))
}

/** A place told in a frame. */
function into(f: Frame, x: number, y: number, z: number, out: Float64Array | number[], o: number): void {
  const [a, b, c] = [x - f[0]!, y - f[1]!, z - f[2]!]
  for (let k = 0; k < 3; k++) out[o + k] = a * f[3 + k * 3]! + b * f[4 + k * 3]! + c * f[5 + k * 3]!
}

/** A stiff thing on the cloth. What was drawn bent round the cloth's outline lies flat once that has turned. */
class Stiff {
  private readonly seat: Seat
  private readonly bent: Float64Array
  private readonly flat: Float64Array
  private readonly plumb: [number, number]
  /** How long it swings, in drawing pixels. */
  private readonly long: number
  /** How far it goes to either side of the way it hangs. */
  private readonly sides: readonly [number, number]
  readonly state = { to: 0, angle: 0, turns: 0, out: 0, leaves: 0, placed: false, pin: new Float64Array(3), speed: new Float64Array(3), across: new Float64Array(6), round: new Float64Array(3) }

  constructor(host: TrinketHost, private readonly rest: Float32Array, drawn: Float32Array, at: [number, number, number], private readonly free: boolean, private readonly g: number, private readonly lively = 1) {
    this.seat = new Seat(host, at)
    const f = this.seat.rest
    this.bent = new Float64Array(rest.length)
    this.flat = new Float64Array(rest.length)
    let [least, from] = [Infinity, 0]
    for (let o = 0; o < rest.length; o += 3) {
      into(f, rest[o]!, rest[o + 1]!, rest[o + 2]!, this.bent, o)
      const far = (rest[o]! - f[0]!) ** 2 + (rest[o + 1]! - f[1]!) ** 2 + (rest[o + 2]! - f[2]!) ** 2
      if (far < least && drawn[o + 2]! < 0.5) [least, from] = [far, o]
    }
    // As thick as it is from its front to its back, there where it is held.
    let back = -1
    for (let o = 0, least = Infinity; o < rest.length; o += 3) {
      const far = (drawn[o]! - drawn[from]!) ** 2 + (drawn[o + 1]! - drawn[from + 1]!) ** 2
      if (drawn[o + 2]! > 0.5 && far < least) [least, back] = [far, o]
    }
    const thick = back < 0 ? 0 : Math.max(0.5, Math.min(MOST_THICK, this.bent[from + 2]! - this.bent[back + 2]!))
    // What has no back is as it was drawn.
    if (back < 0) {
      this.flat.set(this.bent)
    }
    else { for (let o = 0; o < rest.length; o += 3) {
      this.flat[o] = this.bent[from]! + drawn[o]! - drawn[from]!
      this.flat[o + 1] = this.bent[from + 1]! + drawn[o + 1]! - drawn[from + 1]!
      this.flat[o + 2] = OFF + thick * (1 - drawn[o + 2]!)
    }
}
    const steep = Math.sqrt(f[4]! ** 2 + f[7]! ** 2) || 1
    this.plumb = [-f[4]! / steep, -f[7]! / steep]
    let far = 0
    for (let o = 0; o < this.flat.length; o += 3) far = Math.max(far, Math.sqrt(this.flat[o]! ** 2 + this.flat[o + 1]! ** 2))
    this.long = Math.max(4, 2 / 3 * far)
    const sides: [number, number] = [0, 0]
    for (let o = 0; o < this.flat.length; o += 3) {
      const wide = this.flat[o]! * -this.plumb[1] + this.flat[o + 1]! * this.plumb[0]
      sides[wide < 0 ? 0 : 1] = Math.max(sides[wide < 0 ? 0 : 1], Math.abs(wide))
    }
    this.sides = sides
  }

  reset(): void {
    this.state.placed = false
  }

  /** Goes on by `seconds`: it hangs from where it is held, as steep as the cloth is there, and swings about that. */
  private swing(seconds: number, turn: number, middle: number): void {
    const { state, seat: { now: f }, long } = this
    const { pin, speed, across: was, round } = state
    goRound(round, f[0]!, f[2]!, turn, middle, !state.placed)
    const goes = [f[0]! + round[1]!, f[1]!, f[2]! + round[2]!]
    // Which way is down along the cloth now, against which way that was.
    const [x0, y0] = this.plumb
    const [x1, y1] = [-f[4]!, -f[7]!]
    const steep = Math.sqrt(x1 * x1 + y1 * y1)
    const to = steep > 0.05 ? Math.atan2(x0 * y1 - y0 * x1, x0 * x1 + y0 * y1) : state.angle
    state.to = to
    if (!state.placed) {
      state.placed = true
      state.angle = to
      state.turns = state.out = state.leaves = 0
      pin.set(goes)
      speed.fill(0)
      was.set(f.subarray(3, 9))
      return
    }
    if (seconds <= 0) return
    // How the cloth itself has turned under it: it stays as it was, by its own weight.
    state.angle += Math.atan2(f[6]! * was[0]! + f[7]! * was[1]! + f[8]! * was[2]!, f[3]! * was[0]! + f[4]! * was[1]! + f[5]! * was[2]!)
    was.set(f.subarray(3, 9))
    const gathers = [0, 0, 0]
    for (let k = 0; k < 3; k++) {
      const now = (goes[k]! - pin[k]!) / seconds
      gathers[k] = (now - speed[k]!) / seconds
      speed[k] = now
      pin[k] = goes[k]!
    }
    const { pull, thrown, rubs: loses } = swingOf(this.g, long, this.lively, RUBS)
    const [px, py] = [x0 * Math.cos(state.angle) - y0 * Math.sin(state.angle), x0 * Math.sin(state.angle) + y0 * Math.cos(state.angle)]
    // Along the cloth square to where it hangs, and off the cloth.
    const aside = [0, 1, 2].reduce((sum, k) => sum + gathers[k]! * (f[3 + k]! * -py + f[6 + k]! * px), 0) / long * thrown
    const off = [0, 1, 2].reduce((sum, k) => sum + gathers[k]! * f[9 + k]!, 0) / long * thrown
    // Where the cloth looks further down than as drawn it falls away from it.
    const falls = -pull * (f[10]! - this.seat.rest[10]!)
    const ticks = Math.max(1, Math.round(seconds / H))
    const h = seconds / ticks
    const rubs = 1 / (1 + 2 * loses * Math.sqrt(pull) * h)
    for (let i = 0; i < ticks; i++) {
      state.turns = (state.turns + (pull * Math.max(0.15, steep) * Math.sin(to - state.angle) - aside) * h) * rubs
      state.angle += state.turns * h
      state.leaves = (state.leaves + (falls - off - pull * Math.max(0.3, steep) * Math.sin(state.out)) * h) * rubs
      state.out += state.leaves * h
      if (state.out < 0) state.out = state.leaves = 0
      if (state.out > MOST_OUT) {
        state.out = MOST_OUT
        state.leaves = Math.min(0, state.leaves)
      }
    }
  }

  lay(points: Float32Array, seconds = 0, turn = 0, middle = 0): void {
    const { seat, bent, flat } = this
    seat.look()
    const f = seat.now
    const turned = seat.turned
    if (this.free) this.swing(seconds, turn, middle)
    const { to, out } = this.state
    const angle = this.lively > 1 ? to + soft(this.state.angle - to) : this.state.angle
    if (turned === 0 && Math.abs(angle) < 1e-6 && out < 1e-6 && f.every((v, k) => v === seat.rest[k])) {
      points.set(this.rest)
      return
    }
    const [c, s] = [Math.cos(angle), Math.sin(angle)]
    // It swings off the cloth about a line through where it is held, square to where it hangs.
    const [px, py] = [this.plumb[0] * c - this.plumb[1] * s, this.plumb[0] * s + this.plumb[1] * c]
    const [co, so] = [Math.cos(out), Math.sin(out)]
    const shows = this.free ? this.shows(px, py) * turned : 0
    const [ct, st] = [Math.cos(shows), Math.sin(shows)]
    // Whichever side goes in as it turns, that much it comes off: half of it, since the cloth goes away round there.
    const comes = Math.abs(st) * this.sides[st > 0 ? 0 : 1] / 2
    for (let o = 0; o < points.length; o += 3) {
      const [x, y, z] = [0, 1, 2].map(k => bent[o + k]! + (flat[o + k]! - bent[o + k]!) * turned) as [number, number, number]
      let [u, v] = [x * c - y * s, x * s + y * c]
      const down = u * px + v * py
      const shift = down * co - z * so - down
      u += shift * px
      v += shift * py
      let w = z * co + down * so
      if (shows !== 0) {
        const wide = u * -py + v * px
        const goes = wide * ct - w * st - wide
        u += goes * -py
        v += goes * px
        w = w * ct + wide * st + comes
      }
      for (let k = 0; k < 3; k++) points[o + k] = f[k]! + u * f[3 + k]! + v * f[6 + k]! + w * f[9 + k]!
    }
  }

  /** How far it turns toward the viewer about the way it hangs. */
  private shows(px: number, py: number): number {
    const { now: f } = this.seat
    // The viewer is in front: how far round from where the cloth looks, and to which side.
    const wide = f[5]! * -py + f[8]! * px
    const [a, b] = [Math.abs(wide), f[11]!]
    if (a * a + b * b < 0.01) return 0
    const round = Math.atan2(a, b)
    return -Math.sign(wide) * SHOWS * smooth(FROM_SIDE[0], FROM_SIDE[1], round) * (1 - smooth(FROM_SIDE[2], FROM_SIDE[3], round))
  }

  /** How far its far end is from where it was drawn on the cloth, in drawing pixels. */
  get gone(): number {
    return this.long * 1.5 * Math.hypot(2 * Math.sin(this.state.angle / 2), Math.sin(this.state.out))
  }
}

/** A chain on the cloth, ring by ring. */
class Chain {
  private readonly seats: Seat[]
  private readonly at: Float64Array // each one's place, as drawn and as it is told by its seat
  private readonly own: Float64Array
  private readonly thick: Float64Array
  private readonly links: Float64Array
  private readonly offsets: Float64Array
  private readonly nodes: Float64Array
  private readonly count: number

  constructor(host: TrinketHost, private readonly rest: Float32Array, private readonly ring: number, private readonly round: boolean) {
    const count = this.count = rest.length / 3 / ring
    this.at = new Float64Array(count * 3)
    this.thick = new Float64Array(count)
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < ring * 3; k++) this.at[i * 3 + k % 3]! += rest[i * ring * 3 + k]! / ring
      for (let k = 0; k < ring; k++) this.thick[i] = Math.max(this.thick[i]!, Math.sqrt([0, 1, 2].reduce((sum, z) => sum + (rest[(i * ring + k) * 3 + z]! - this.at[i * 3 + z]!) ** 2, 0)))
    }
    this.seats = Array.from({ length: count }, (_, i) => new Seat(host, [this.at[i * 3]!, this.at[i * 3 + 1]!, this.at[i * 3 + 2]!]))
    this.own = new Float64Array(count * 3)
    this.seats.forEach(({ rest: f }, i) => into(f, this.at[i * 3]!, this.at[i * 3 + 1]!, this.at[i * 3 + 2]!, this.own, i * 3))
    this.links = Float64Array.from({ length: count }, (_, i) => this.apart(this.at, i))
    this.nodes = this.at.slice()
    this.offsets = new Float64Array(rest.length)
    const frame = new Float64Array(12)
    for (let i = 0; i < count; i++) {
      this.frame(this.at, i, this.seats[i]!.rest, frame)
      for (let k = i * ring * 3; k < (i + 1) * ring * 3; k += 3) into(frame, rest[k]!, rest[k + 1]!, rest[k + 2]!, this.offsets, k)
    }
  }

  private next(i: number, by: number): number {
    return this.round ? (i + by + this.count) % this.count : Math.max(0, Math.min(this.count - 1, i + by))
  }

  private apart(of: Float64Array, i: number): number {
    const j = this.next(i, 1)
    return Math.sqrt((of[j * 3]! - of[i * 3]!) ** 2 + (of[j * 3 + 1]! - of[i * 3 + 1]!) ** 2 + (of[j * 3 + 2]! - of[i * 3 + 2]!) ** 2)
  }

  /** Along the chain, across it on the cloth, and out. */
  private frame(of: Float64Array, i: number, cloth: Frame, to: Frame): void {
    const [a, b] = [this.next(i, -1) * 3, this.next(i, 1) * 3]
    const t = [of[b]! - of[a]!, of[b + 1]! - of[a + 1]!, of[b + 2]! - of[a + 2]!]
    const size = Math.sqrt(t[0]! ** 2 + t[1]! ** 2 + t[2]! ** 2) || 1
    const [x, y, z] = t.map(v => v / size) as [number, number, number]
    const along = x * cloth[9]! + y * cloth[10]! + z * cloth[11]!
    let n = [cloth[9]! - along * x, cloth[10]! - along * y, cloth[11]! - along * z]
    const high = Math.sqrt(n[0]! ** 2 + n[1]! ** 2 + n[2]! ** 2) || 1
    n = n.map(v => v / high)
    to.set([of[i * 3]!, of[i * 3 + 1]!, of[i * 3 + 2]!, x, y, z, n[1]! * z - n[2]! * y, n[2]! * x - n[0]! * z, n[0]! * y - n[1]! * x, n[0]!, n[1]!, n[2]!])
  }

  lay(points: Float32Array, _seconds?: number, _turn?: number, _middle?: number): void {
    const { seats, own, nodes, links, count, thick } = this
    let still = true
    const held = new Float64Array(count * 3)
    seats.forEach((seat, i) => {
      seat.look()
      const f = seat.now
      still &&= f.every((v, k) => v === seat.rest[k])
      const [x, y, z] = [own[i * 3]!, own[i * 3 + 1]!, own[i * 3 + 2]!]
      // At the outline it was drawn half in the cloth: it comes out as that turns to the viewer.
      const out = z + Math.max(0, SUNK * thick[i]! - z) * seat.turned
      for (let k = 0; k < 3; k++) held[i * 3 + k] = f[k]! + x * f[3 + k]! + y * f[6 + k]! + out * f[9 + k]!
    })
    if (still) {
      points.set(this.rest)
      return
    }
    // A crease narrower than a link is gone over.
    for (let i = 0; i < count; i++) {
      for (let k = 0; k < 3; k++) nodes[i * 3 + k] = held[i * 3 + k]!
    }
    const last = this.round ? count : count - 1
    for (let time = 0; time < TIMES; time++) {
      for (let i = 0; i < last; i++) {
        const [a, b] = [i * 3, this.next(i, 1) * 3]
        const off = (1 - links[i]! / (this.apart(nodes, i) || 1)) / 2
        for (let k = 0; k < 3; k++) {
          const by = (nodes[b + k]! - nodes[a + k]!) * off
          nodes[a + k]! += by
          nodes[b + k]! -= by
        }
      }
      // It is on the cloth, not in it.
      for (let i = 0; i < count; i++) {
        const f = seats[i]!.now
        const o = i * 3
        const under = (nodes[o]! - held[o]!) * f[9]! + (nodes[o + 1]! - held[o + 1]!) * f[10]! + (nodes[o + 2]! - held[o + 2]!) * f[11]!
        const by = under < 0 ? under : 0.5 * under
        for (let k = 0; k < 3; k++) nodes[o + k]! -= by * f[9 + k]!
      }
    }
    const frame = new Float64Array(12)
    for (let i = 0; i < count; i++) {
      this.frame(nodes, i, seats[i]!.now, frame)
      for (let v = i * this.ring * 3; v < (i + 1) * this.ring * 3; v += 3) {
        const [x, y, z] = [this.offsets[v]!, this.offsets[v + 1]!, this.offsets[v + 2]!]
        for (let k = 0; k < 3; k++) points[v + k] = frame[k]! + x * frame[3 + k]! + y * frame[6 + k]! + z * frame[9 + k]!
      }
    }
  }

  /** How much longer than as drawn its links are at the most, as a share of that. */
  get drawnOut(): number {
    let most = 0
    for (let i = 0; i < (this.round ? this.count : this.count - 1); i++) most = Math.max(most, this.apart(this.nodes, i) / this.links[i]! - 1)
    return most
  }
}

/** All of them, each on its cloth. */
export class Trinkets implements Fickle {
  readonly each: { part: VnextPart, points: Float32Array, thing: Chain | Stiff }[]

  /** `parts` as they stand drawn; all of them are laid anew at each lay(). */
  constructor(parts: readonly TrinketHost[], restOf: (part: VnextPart) => Float32Array, g: number) {
    this.each = parts.filter(({ part }) => isTrinket(part)).map(({ part, points, drawn }) => {
      const { to, at, free } = [part.hang!].flat()[0]!
      const host = parts.find(({ part }) => part.name === to || (to === 'body' && part.role === 'body'))!
      const rest = restOf(part)
      const [first, last] = [at![0]!, at!.at(-1)!]
      // A chain that ends where it begins goes all round.
      const round = at!.length > 2 && first.every((v, k) => v === last[k])
      const pin = nearestDrawn(drawn, first)
      return { part, points, thing: part.ring ? new Chain(host, rest, part.ring, round) : new Stiff(host, rest, drawn, [rest[pin]!, rest[pin + 1]!, rest[pin + 2]!], !!free, g, part.lively) }
    })
  }

  /** Goes on by `seconds`, she turned whole by `turn` (radians) about the upright line at `middle`. */
  lay(seconds = 0, turn = 0, middle = 0): void {
    for (const { points, thing } of this.each) thing.lay(points, seconds, turn, middle)
  }

  reset(): void {
    for (const { thing } of this.each) {
      if (thing instanceof Stiff) thing.reset()
    }
  }

  get fickle(): object[] {
    return this.each.flatMap(({ thing }) => thing instanceof Stiff ? [thing.state] : [])
  }

  /** How far each has gone from where its cloth has it, in drawing pixels; of a chain, how much its links gave. */
  get gone(): Record<string, number[]> {
    return Object.fromEntries(this.each.map(({ part, thing }) => [part.name, thing instanceof Stiff ? [thing.gone, 0, 0] : [0, 0, 0, thing.drawnOut, 0]]))
  }
}

/** Where in a part's floats the vertex is that was drawn nearest to a place, on that side. */
function nearestDrawn(drawn: Float32Array, [x, y, back = 0]: Readonly<VnextPlace>): number {
  let [least, at] = [Infinity, 0]
  for (let o = 0; o < drawn.length; o += 3) {
    const far = (drawn[o]! - x) ** 2 + (drawn[o + 1]! - y) ** 2 + (Math.abs(drawn[o + 2]! - back) > 0.5 ? 1e6 : 0)
    if (far < least) [least, at] = [far, o]
  }
  return at
}

/** Whether a charm lies on cloth instead of hanging from a pin on the trunk. */
export function isTrinket(part: Pick<VnextPart, 'role' | 'hang' | 'ring'>): boolean {
  // What hangs in links, held in more places than one, is a Dangle.
  return part.role === 'charm' && part.hang !== undefined && (part.ring !== undefined || (!Array.isArray(part.hang) && part.hang.at!.length === 1))
}
