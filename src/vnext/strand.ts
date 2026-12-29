// What hangs loose: ends of bands and locks of hair, each a line of points drawn after where it hung, late; and stiff
// charms that swing from a pin. A frame is gone on by in even ticks of about STEP seconds: with ticks of always the same
// length a frame of 1/60 second would have now two and now three of them, while the figure goes on as far in each, and
// what hangs from it would shiver.

import type { VnextManifest, VnextPart } from './format'
import type { TrunkMotion } from './trunk'
import { Lens } from './lens'
import { clamp } from './math'

/** What the motion of what hangs loose is told in, in seconds: six steps to a frame of a film. A frame may be any number of them, whole or not. */
export const STEP = 1 / 144
/** Speeds are told a film frame at a time: this many steps. */
const STEPS_A_FRAME = 6

const LOCK = { pinned: 9, pull: 0.06, pullAll: 0.0055, keep: 0.95, swing: 0.36, stretch: 0.95 }
const END = { pinned: 2, pull: 0.03, pullAll: 0.0045, keep: 0.955, swing: 0.5, stretch: 0.93 }

/** How many ticks `steps` are gone on by in, none longer than a step. */
function ticksOf(steps: number): number {
  return Math.ceil(steps - 1e-6)
}

/** Moves a point where it was drawn to where what it hangs from has taken it. */
export type Anchor = (out: Float64Array, o: number) => void

export class StrandMotion {
  readonly count: number
  private readonly feel: typeof LOCK
  /** The line as drawn, in figure space. */
  readonly rest: Float64Array
  /** Where the line would hang with nothing loose about it: this frame's, and the last's. */
  private readonly goal: Float64Array
  private readonly before: Float64Array
  /** The line now, and how fast each point goes a step. */
  readonly points: Float64Array
  private readonly speed: Float64Array
  private readonly last: Float64Array
  /** Between neighbours, between every other point, and along the line from where it is held. */
  private readonly length: number[]
  private readonly length2: number[]
  private readonly along: number[]
  private readonly depth: number[]
  private started = false

  constructor(manifest: VnextManifest, private readonly part: VnextPart, private readonly trunk: TrunkMotion) {
    const { rows, line, from } = part.strand!
    this.count = rows
    this.feel = from === 'head' ? LOCK : END
    const lens = new Lens(manifest)
    this.rest = Float64Array.from(line.flatMap(([x, y, z]) => [...lens.place(x + manifest.drawing.offsetX, y, z), z]))
    const far = (i: number, j: number) => Math.hypot(this.rest[i * 3]! - this.rest[j * 3]!, this.rest[i * 3 + 1]! - this.rest[j * 3 + 1]!, this.rest[i * 3 + 2]! - this.rest[j * 3 + 2]!)
    this.length = line.map((_, i) => i > 0 ? far(i, i - 1) : 0)
    this.length2 = line.map((_, i) => i > 1 ? far(i, i - 2) : 0)
    let sum = 0
    this.along = this.length.map((l, i) => i < this.feel.pinned ? 0 : sum += l)
    // How far in front of the trunk's surface each point was drawn: it does not come closer, up to a point.
    this.depth = line.map((_, i) => Math.min(this.rest[i * 3 + 2]! - trunk.surface(this.rest[i * 3]!, -this.rest[i * 3 + 1]!), 40))
    this.goal = new Float64Array(rows * 3)
    this.before = new Float64Array(rows * 3)
    this.points = new Float64Array(rows * 3)
    this.speed = new Float64Array(rows * 3)
    this.last = new Float64Array(rows * 3)
  }

  /** Lets the line hang still wherever it is held next. */
  reset(): void {
    this.started = false
  }

  /** Goes on by `steps`, held where `anchor` now takes it. */
  advance(anchor: Anchor, steps: number, wind: number): void {
    this.hold(anchor)
    if (!this.started) {
      this.started = true
      this.before.set(this.goal)
      this.points.set(this.goal)
      this.speed.fill(0)
    }
    const ticks = ticksOf(steps)
    for (let s = 1; s <= ticks; s++) this.step(s / ticks, steps / ticks, wind)
    if (ticks > 0) this.before.set(this.goal)
    // A frame of no time still takes along what is held.
    else this.points.set(this.goal.subarray(0, this.feel.pinned * 3))
  }

  private hold(anchor: Anchor): void {
    this.goal.set(this.rest)
    for (let i = 0; i < this.count; i++) anchor(this.goal, i * 3)
  }

  /** Puts the line at `points`, as a stored frame had it. */
  place(anchor: Anchor, points: ArrayLike<number>): void {
    this.hold(anchor)
    this.before.set(this.goal)
    this.points.set(points)
    this.speed.fill(0)
    this.started = true
  }

  /** Goes on by `h` of a step, by the end of which what it hangs from is `t` of the way from the last frame to this. */
  private step(t: number, h: number, wind: number): void {
    const { count: n, points: p, speed, last, goal, before, feel } = this
    const pinned = feel.pinned
    const keep = feel.keep ** h
    last.set(p)
    for (let i = 0; i < n; i++) {
      const o = i * 3
      const gx = before[o]! + (goal[o]! - before[o]!) * t
      const gy = before[o + 1]! + (goal[o + 1]! - before[o + 1]!) * t
      const gz = before[o + 2]! + (goal[o + 2]! - before[o + 2]!) * t
      if (i < pinned) {
        p[o] = gx
        p[o + 1] = gy
        p[o + 2] = gz
        continue
      }
      const a = (i - pinned + 1) / (n - pinned)
      const pull = feel.pull * (1 - a) ** 2 + feel.pullAll
      speed[o] = speed[o]! * keep + ((gx - p[o]!) * pull + wind * a * 0.05) * h
      speed[o + 1] = speed[o + 1]! * keep + (gy - p[o + 1]!) * pull * h
      speed[o + 2] = speed[o + 2]! * keep + (gz - p[o + 2]!) * pull * h
      for (let z = 0; z < 3; z++) p[o + z]! += clamp(speed[o + z]!, -9, 9) * h
      const dx = p[o]! - gx
      const dy = p[o + 1]! - gy
      const dz = p[o + 2]! - gz
      const l = Math.sqrt(dx * dx + dy * dy + dz * dz)
      const most = 6 + this.along[i]! * feel.swing
      if (l > most) {
        p[o] = gx + dx * most / l
        p[o + 1] = gy + dy * most / l
        p[o + 2] = gz + dz * most / l
      }
    }
    for (let round = 0; round < 4; round++) {
      for (let i = Math.max(1, pinned); i < n; i++) this.keepApart(i - 1, i, this.length[i]!, 0.3)
      for (let i = Math.max(2, pinned); i < n; i++) {
        if (this.between(p, i - 2, i) < this.length2[i]! * 0.965) this.keepApart(i - 2, i, this.length2[i]! * 0.965, 0.3)
      }
      if (this.part.strand!.from !== 'arm') this.keepOutside()
    }
    // Nor may it fold up over longer stretches.
    for (const h of [3, 6, 10]) {
      for (let i = Math.max(h, pinned); i < n; i++) {
        const least = this.between(goal, i - h, i) * feel.stretch
        if (this.between(p, i - h, i) < least) this.keepApart(i - h, i, least, 0.15)
      }
    }
    // A point goes on no faster than it was let go.
    for (let i = pinned * 3; i < n * 3; i++) {
      const went = (p[i]! - last[i]!) / h
      const v = speed[i]!
      speed[i] = went * v <= 0 ? went * 0.4 : Math.sign(v) * Math.min(Math.abs(v), Math.abs(went))
    }
  }

  private between(p: Float64Array, i: number, j: number): number {
    const dx = p[j * 3]! - p[i * 3]!
    const dy = p[j * 3 + 1]! - p[i * 3 + 1]!
    const dz = p[j * 3 + 2]! - p[i * 3 + 2]!
    return Math.sqrt(dx * dx + dy * dy + dz * dz)
  }

  /** Moves two points to `length` apart, `share` of it by the upper one unless that is held. */
  private keepApart(i: number, j: number, length: number, share: number): void {
    const p = this.points
    const held = i < this.feel.pinned
    const l = this.between(p, i, j) || 1
    const e = (l - length) / l
    for (let z = 0; z < 3; z++) {
      const d = (p[j * 3 + z]! - p[i * 3 + z]!) * e
      if (!held) p[i * 3 + z]! += d * share
      p[j * 3 + z]! -= d * (held ? 1 : 1 - share)
    }
  }

  /** Brings what has gone into the trunk back out in front of it, a little at a time. */
  private keepOutside(): void {
    const { points: p, trunk: { middle } } = this
    for (let i = this.feel.pinned; i < this.count; i++) {
      const o = i * 3
      const yaw = this.trunk.yawAt(p[o + 1]!)
      const c = Math.cos(yaw)
      const s = Math.sin(yaw)
      const x = p[o]! - middle
      const z = p[o + 2]!
      const across = middle + x * c - z * s
      const out = x * s + z * c
      const least = this.trunk.surface(across, -p[o + 1]!) + this.depth[i]! - 1
      if (out >= least) continue
      // It is put there, not thrown: that is no speed of its own.
      const by = Math.min(least - out, 8)
      for (const each of [p, this.last]) {
        each[o]! += by * s
        each[o + 2]! += by * c
      }
    }
  }

  /** The ribbon's vertices along the line, into `out`: it is as wide as drawn and turns with the line. */
  ribbon(across: Float32Array, yaw: number, out: Float32Array): void {
    const { rows, columns } = this.part.strand!
    const wx = Math.cos(yaw)
    const wz = -Math.sin(yaw)
    for (let i = 0; i < rows; i++) {
      const a = Math.max(0, i - 1) * 3
      const b = Math.min(rows - 1, i + 1) * 3
      const [ux, uy, uz] = direction(this.goal, a, b)
      const [vx, vy, vz] = direction(this.points, a, b)
      let kx = uy * vz - uz * vy
      let ky = uz * vx - ux * vz
      let kz = ux * vy - uy * vx
      const s = Math.hypot(kx, ky, kz)
      let dx = wx
      let dy = 0
      let dz = wz
      if (s > 1e-6) {
        // The width turned as the line has turned from how it hung: s and c are that turn's sine and cosine.
        const c = ux * vx + uy * vy + uz * vz
        kx /= s
        ky /= s
        kz /= s
        const n = Math.hypot(s, c)
        const sin = s / n
        const cos = c / n
        const d = (kx * wx + kz * wz) * (1 - cos)
        dx = wx * cos + ky * wz * sin + kx * d
        dy = (kz * wx - kx * wz) * sin + ky * d
        dz = wz * cos - ky * wx * sin + kz * d
      }
      for (let j = 0; j < columns; j++) {
        const o = (i * columns + j) * 3
        const off = across[o]!
        const depth = across[o + 2]!
        out[o] = this.points[i * 3]! + dx * off + depth * Math.sin(yaw)
        out[o + 1] = this.points[i * 3 + 1]! + dy * off
        out[o + 2] = this.points[i * 3 + 2]! + dz * off + depth * Math.cos(yaw)
      }
    }
  }
}

function direction(p: Float64Array, a: number, b: number): [number, number, number] {
  const x = p[b]! - p[a]!
  const y = p[b + 1]! - p[a + 1]!
  const z = p[b + 2]! - p[a + 2]!
  const l = Math.sqrt(x * x + y * y + z * z) || 1
  return [x / l, y / l, z / l]
}

/** A charm on its pin: how far it swings across and out, driven by how the pin moves. */
export class CharmMotion {
  /** Radians, across the picture and toward the viewer. */
  across = 0
  out = 0
  private acrossSpeed = 0
  private outSpeed = 0
  private pin: [number, number] | null = null
  private moved = 0

  reset(): void {
    this.across = this.out = this.acrossSpeed = this.outSpeed = this.moved = 0
    this.pin = null
  }

  advance(pinX: number, pinZ: number, steps: number): void {
    if (steps <= 0) {
      this.pin ??= [pinX, pinZ]
      return
    }
    if (this.pin) {
      // How far the pin goes in a film frame, whatever the frame.
      const a = STEPS_A_FRAME / steps
      const mx = (pinX - this.pin[0]) * a
      const mz = (pinZ - this.pin[1]) * a
      const ticks = ticksOf(steps)
      const h = steps / ticks
      for (let s = 0; s < ticks; s++) {
        this.acrossSpeed = this.acrossSpeed * 0.985 ** h - (this.across * 0.012 + (mx - this.moved) * 0.0011 * a) * h
        this.across = clamp(this.across + this.acrossSpeed * h, -0.32, 0.32)
        this.outSpeed = this.outSpeed * 0.98 ** h + (Math.abs(mz) * 0.0004 - this.out * 0.012) * h
        this.out += this.outSpeed * h
      }
      this.moved = mx
    }
    this.pin = [pinX, pinZ]
  }

  place(across: number, out: number): void {
    this.reset()
    this.across = across
    this.out = out
  }
}
