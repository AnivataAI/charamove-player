// A sleeve of cloth (sleeve.ts) on the figure's arm: where the arm in it is, and what of the sleeve is sewn on.

import type { ArmBones, ResolvedArm } from './arm'
import type { Fabric } from './cloth'
import type { Hole } from './coatside'
import type { VnextManifest, VnextPart } from './format'
import type { Affine, Vec3 } from './math'
import type { Clearing } from './skininside'
import type { WornOnArm } from './worn'
import { tall } from './garment'
import { clamp, identity, smoothstep } from './math'
import { normals } from './mesh'
import { RoundHips } from './roundhips'
import { SkinInside } from './skininside'
import { CORE, SleeveCloth } from './sleeve'
import { gather, girthsOf, holdOf, SleeveSkin, UNDER } from './sleevenet'

/** What the trunk does to points in the shared arm's space. */
type Carry = (points: Float32Array) => void
/** What a mesh takes from the net: UNDER_ONE of its points for each of `vertices`, and their shares. */
interface Borrowed { vertices: Uint32Array, on: Uint32Array, shares: Float64Array }
interface Posed { pose: ResolvedArm, worn: ArmBones, skin: ArmBones }

/** Within so far along it, on the shared arm, it is no thicker than this much of the sleeve. */
const SLIDES = 90
const WITHIN = 0.88
/** So many points of the sleeve bear one of a cape over it. */
const UNDER_ONE = 6

/** How far it must have gone, in metres, for its folds to tell wholly. */
const TELLS = 0.03
/** A fold is looked for between so many parts of the way round and so many rings up and down, and tells so much. */
const CREASE_ASIDE = 14
const CREASE_ALONG = 5
const CREASE = 2

/** How far down the arm each ring of a sleeve is. */
const heightsOf = ({ heights }: WornOnArm, ring: number) => Array.from({ length: heights.length / ring }, (_, r) => heights[r * ring]!)
/** Whether a sleeve is drawn in at its end, or open there. */
export function hasCuff(worn: WornOnArm, ring: number, ends?: readonly [number, number], cuffLong?: number): boolean {
  const heights = heightsOf(worn, ring)
  return holdOf(worn.drawn, ring, worn.follows, heights, -Infinity, ends, cuffLong).cuff < heights.length
}

/** Two sleeves are a pair if they are as wide, as wide at their ends, and as long to within this share, the last on the shared arm. */
const ALIKE = 0.15
const AS_LONG = 40
/**
 * How long a cuff each of a garment's sleeves has that is not seen by itself to have one. Of a pair drawn so that one
 * is just narrow enough at its end and the other just not, both have it: a coat has the same cuff on either arm.
 */
export function pairedCuffs(sleeves: readonly { worn: WornOnArm, ring: number, ends?: readonly [number, number], garment?: string }[]): (number | undefined)[] {
  const none = sleeves.map(() => undefined)
  if (sleeves.length !== 2 || sleeves[0]!.garment !== sleeves[1]!.garment) return none
  const [a, b] = sleeves.map(({ worn, ring, ends }) => {
    const [girth, heights] = [girthsOf(worn.drawn, ring), heightsOf(worn, ring)]
    const low = heights.at(-1)!
    const { cuff } = holdOf(worn.drawn, ring, worn.follows, heights, -Infinity, ends)
    return { low, wide: Math.max(...girth), end: Math.min(...girth.slice(girth.indexOf(Math.max(...girth)))), long: cuff < heights.length ? low - heights[cuff]! : undefined }
  }) as [Drawn, Drawn]
  const near = (x: number, y: number) => Math.abs(x - y) <= ALIKE * Math.max(x, y)
  if (!near(a.wide, b.wide) || !near(a.end, b.end) || Math.abs(a.low - b.low) > AS_LONG) return none
  return [a.long === undefined ? b.long : undefined, b.long === undefined ? a.long : undefined]
}
interface Drawn { low: number, wide: number, end: number, long: number | undefined }

export class SleeveOnArm {
  readonly cloth: SleeveCloth
  readonly skin: SleeveSkin
  private readonly goal: Float64Array
  /** The arm's skin at CORE heights, a ring at each. */
  private readonly rings: Float32Array
  private readonly heights: number[]
  private readonly girth: Float64Array
  private readonly core = new Float64Array(CORE * 3)
  private readonly points: Float32Array
  private cape: Borrowed | null = null
  private readonly inside: SkinInside
  private readonly clearing: Clearing
  private capeClearing: Clearing | null = null
  private near = 1
  private readonly seen: Float64Array
  private readonly ring: number
  /** So many rings down are as far as a cell of the net is wide; and what shows() has summed up round each. */
  private readonly along: number
  private row: Float32Array | null = null
  /** crease() as drawn, and now. */
  private readonly creased: Float32Array
  private readonly creases: Float32Array

  /** Whether its corners are rounded off as it is raised: where one picture goes all round it. */
  private readonly rounds: boolean
  private smoothing = new Float32Array(0)
  private lies = new Float64Array(0)
  private readonly asDrawn: Float32Array
  /** Its surface as it lies now; and for a cape on it which places of that each of its vertices is on. */
  private laid: Float32Array | null = null
  private pinned: Borrowed | null = null
  private lay = new Float64Array(0)
  /** `drawn` is the sleeve as drawn, in the figure's space. */
  /** Whether its cloth goes by what that was measured to be. */
  readonly measured: boolean

  constructor(manifest: VnextManifest, part: VnextPart, drawn: Float32Array, triangles: Uint16Array, facing: number, worn: WornOnArm, private readonly arm: WornOnArm, cape: WornOnArm | undefined, fabric: Fabric, still: Posed, carry: Carry, body: Float32Array | null, ends?: readonly [number, number], falls = false, cuffLong?: number) {
    const ring = this.ring = part.ring!
    this.rounds = !!part.raised?.around
    this.asDrawn = drawn
    const { landmarks, legs, arms } = manifest
    const { scale } = arms[part.side!]
    // Without legs an arm tells how big she is: from the shoulder to the wrist, half a metre.
    const metre = legs ? ((legs.bones[0].ankle[1] + legs.bones[1].ankle[1]) / 2 - landmarks.chin) / tall(!!fabric.of) : 1000 * scale / 0.5
    const heights = heightsOf(worn, ring)
    const under = cape ? cape.heights.reduce((a, b) => Math.max(a, b), -Infinity) : -Infinity
    const held = holdOf(worn.drawn, ring, worn.follows, heights, under, ends, cuffLong)
    const hem = fabric.of && !fabric.only ? fabric.of.zones?.find(z => z.from === 'hem') : undefined
    this.skin = new SleeveSkin(drawn, ring, held, metre, hem ? { wide: hem.wide, rows: hem.rows ?? 2 } : null, !!fabric.of && !fabric.only, falls && !!fabric.of && !fabric.only)
    this.goal = new Float64Array(this.skin.net.rest.length)
    this.seen = new Float64Array(this.goal.length)
    const normal = new Float32Array(drawn.length)
    normals(drawn, triangles, normal)
    this.creased = new Float32Array((Math.floor(drawn.length / 3 / ring / 2) + 1) * ring)
    this.creases = new Float32Array(this.creased.length)
    this.crease(drawn, normal, facing, this.creased)
    const skinRing = arm.ring
    const top = arm.heights[0]!
    const low = 0
    this.heights = []
    this.rings = new Float32Array(CORE * skinRing * 3)
    this.points = new Float32Array(this.rings.length)
    for (let k = 0, r = 0; k < CORE; k++) {
      const y = top + (low - top) * k / (CORE - 1)
      while ((r + 1) * skinRing < arm.heights.length && arm.heights[r * skinRing]! < y) r++
      this.heights.push(r)
    }
    this.girth = new Float64Array(CORE)
    this.gatherArm(still, carry)
    for (let k = 0; k < CORE; k++) {
      let sum = 0
      for (let i = 0; i < skinRing; i++) {
        const o = (k * skinRing + i) * 3
        sum += Math.hypot(...[0, 1, 2].map(z => this.points[o + z]! - this.core[k * 3 + z]!)) / skinRing
      }
      this.girth[k] = sum
    }
    this.inside = new SkinInside(2 * this.girth.reduce((a, b) => Math.max(a, b), 0))
    this.inside.gather(this.points, skinRing)
    this.measured = !!fabric.of && !fabric.only
    this.clearing = this.inside.of(drawn, worn.heights, this.heights.map(r => arm.heights[r * skinRing]!), 0, this.measured ? ring : 0)
    // Nor is it so thick that the sleeve could not slide along it.
    const wide = heights.map((_, r) => {
      let sum = 0
      for (let i = 0; i < ring; i++) sum += Math.hypot(...[0, 1, 2].map(z => drawn[(r * ring + i) * 3 + z]! - drawn[(r * ring + (i + 1) % ring) * 3 + z]!))
      return sum / (2 * Math.PI)
    })
    const cell = 2 * Math.PI * Math.max(...wide) / this.skin.net.across
    this.along = Math.max(1, Math.round(cell * (heights.length - 1) / (heights.at(-1)! - heights[0]!)))
    this.heights.forEach((r, k) => {
      const y = arm.heights[r * skinRing]!
      heights.forEach((h, n) => {
        if (n > 0 && n <= held.end && Math.abs(h - y) < SLIDES) this.girth[k] = Math.min(this.girth[k]!, wide[n]! * WITHIN)
      })
    })
    this.cloth = new SleeveCloth(this.skin.net, fabric, { goal: this.skin.net.rest, core: this.core, girth: this.girth, near: 1, turn: 0, middle: 0, wind: 0, trunk: identity() }, body && new RoundHips(body))
    this.skin.keep(this.cloth.long, this.cloth.down)
  }

  /** A cape over the sleeve lies on it: toward its end each vertex of it goes with what of the sleeve is under it. `drawn` is the cape as drawn. */
  cover(drawn: Float32Array, cape: WornOnArm, ends: (vertex: number) => number = () => 0): void {
    const end = cape.heights.reduce((a, b) => Math.max(a, b), -Infinity)
    this.cape = this.borrow(drawn, v => smoothstep(end - UNDER, end, cape.heights[v]!) * cape.follows[v]!)
    if (this.rounds) this.pinned = this.borrow(drawn, v => smoothstep(end - UNDER, end - UNDER / 2, cape.heights[v]!) * cape.follows[v]!, this.asDrawn)
    this.inside.gather(this.points, this.arm.ring)
    this.capeClearing = this.inside.of(drawn, cape.heights, this.heights.map(r => this.arm.heights[r * this.arm.ring]!), 2, this.clearing.ring)
    // Where its picture ends the sleeve is seen beside it: there it lies flat on that, or the outline would have a step.
    if (this.clearing.ring) this.capeClearing.off.forEach((off, v) => this.capeClearing!.off[v] = off - 1.8 * ends(v))
  }

  /** Where the garment of the trunk is sewn to it, and how much each place there counts: most of all where the arm comes out under it. */
  get hole(): Hole {
    const { cloth, skin: { net: { rest, inside, hold } } } = this
    const top = rest[1]!
    const low = rest.reduce((least, y, o) => o % 3 === 1 && inside[(o - 1) / 3] ? Math.min(least, y) : least, Infinity)
    const pulls = Float64Array.from(hold, (h, i) => inside[i] ? (1 - h) * clamp((top - rest[i * 3 + 1]!) / (top - low || 1), 0, 1) ** 4 : 0)
    const sum = pulls.reduce((a, b) => a + b, 0)
    return { rest, cloth, pulls: sum > 0 ? pulls.map(p => p / sum) : pulls }
  }

  private borrow(drawn: Float32Array, much: (vertex: number) => number, rest: ArrayLike<number> = this.skin.net.rest): Borrowed {
    const points = Array.from({ length: rest.length / 3 }, (_, i) => i)
    const [vertices, on, shares] = [[], [], []] as [number[], number[], number[]]
    for (let v = 0; v < drawn.length / 3; v++) {
      const share = much(v)
      if (share <= 0) continue
      // Of a whole surface only what is about as high is looked through.
      const about = rest === this.skin.net.rest ? points : points.filter(i => Math.abs(rest[i * 3 + 1]! - drawn[v * 3 + 1]!) < ABOUT)
      const near = (about.length < UNDER_ONE ? points : about).map(i => [i, Math.hypot(rest[i * 3]! - drawn[v * 3]!, rest[i * 3 + 1]! - drawn[v * 3 + 1]!, rest[i * 3 + 2]! - drawn[v * 3 + 2]!)] as const).sort((a, b) => a[1] - b[1]).slice(0, UNDER_ONE)
      const far = near.map(([, d]) => 1 / (d * d + 1))
      const sum = far.reduce((a, b) => a + b, 0)
      vertices.push(v)
      near.forEach(([i], k) => {
        on.push(i)
        shares.push(share * far[k]! / sum)
      })
    }
    return { vertices: Uint32Array.from(vertices), on: Uint32Array.from(on), shares: Float64Array.from(shares) }
  }

  /** Takes the cape at `points` along. */
  layCape(points: Float32Array): void {
    this.take(this.cape, points)
    if (!this.capeClearing || this.cloth.home) return
    this.inside.clearEvenly(points, this.capeClearing, this.near)
    // It lies on the sleeve: nowhere is it to be let in by that.
    if (this.capeClearing.ring) this.inside.clear(points, this.capeClearing, this.near)
    this.pin(points, smoothstep(0, 0.3, 1 - this.near))
  }

  /** What is drawn over a raised sleeve and is one cloth with it lies on it to a hair: else its picture's ragged end stands out beside the sleeve as a second outline. */
  private pin(points: Float32Array, much: number): void {
    const { pinned: by, laid } = this
    if (!by || !laid || much === 0) return
    for (let n = 0; n < by.vertices.length; n++) {
      const o = by.vertices[n]! * 3
      const at = [0, 0, 0]
      let share = 0
      for (let k = n * UNDER_ONE; k < (n + 1) * UNDER_ONE; k++) {
        share += by.shares[k]!
        for (let z = 0; z < 3; z++) at[z]! += laid[by.on[k]! * 3 + z]! * by.shares[k]!
      }
      const off = [0, 1, 2].map(z => points[o + z]! - at[z]! / share)
      const far = Math.hypot(off[0]!, off[1]!, off[2]!)
      if (far <= PINNED) continue
      for (let z = 0; z < 3; z++) points[o + z]! -= off[z]! * (1 - PINNED / far) * share * much
    }
  }

  private take(by: Borrowed | null, points: Float32Array): void {
    const { cloth: { moved, home } } = this
    if (!by || home) return
    for (let k = 0; k < by.on.length; k++) {
      const o = by.vertices[Math.floor(k / UNDER_ONE)]! * 3
      const i = by.on[k]! * 3
      const s = by.shares[k]!
      for (let z = 0; z < 3; z++) points[o + z]! += moved[i + z]! * s
    }
  }

  get any(): boolean {
    return this.cloth.any
  }

  /** How much of a fold there is in it at all, 0…1. */
  get folds(): number {
    const { cloth: { moved, home }, skin: { net: { metre } } } = this
    if (home) return 0
    let far = 0
    for (let o = 0; o < moved.length; o++) far = Math.max(far, Math.abs(moved[o]!))
    return smoothstep(0, TELLS * metre, far)
  }

  /** How far it is from where the arm alone has it, in drawing pixels, where most. */
  get moved(): number {
    const { cloth: { home, moved } } = this
    let far = 0
    if (!home) {
      for (let o = 0; o < moved.length; o += 3) far = Math.max(far, moved[o]! ** 2 + moved[o + 1]! ** 2 + moved[o + 2]! ** 2)
    }
    return Math.sqrt(far)
  }

  /** How far it has gone round the arm beyond where the arm alone has it, in degrees, where most: it comes after the arm, and shows what lay at the side. */
  get slewed(): number {
    const { goal, cloth: { moved, home }, skin: { net: { across, rows, inside } } } = this
    if (home) return 0
    let most = 0
    for (let r = 0; r < rows; r++) {
      const from = r * across
      const to = (r + 1) * across
      if (inside[from]) continue
      const a = [0, 0, 0]
      const b = [0, 0, 0]
      for (let i = from; i < to; i++) {
        for (let z = 0; z < 3; z++) {
          a[z]! += goal[i * 3 + z]! / across
          b[z]! += (goal[i * 3 + z]! + moved[i * 3 + z]!) / across
        }
      }
      // Along the arm there, what the ring as the arm has it goes round; and what turns the one onto the other.
      const axis = [0, 0, 0]
      const turn = [0, 0, 0]
      let same = 0
      for (let i = from; i < to; i++) {
        const j = i + 1 < to ? i + 1 : from
        const p = i * 3
        const q = j * 3
        const x = goal[p]! - a[0]!
        const y = goal[p + 1]! - a[1]!
        const z = goal[p + 2]! - a[2]!
        const u = goal[q]! - a[0]!
        const v = goal[q + 1]! - a[1]!
        const w = goal[q + 2]! - a[2]!
        const d = goal[p]! + moved[p]! - b[0]!
        const e = goal[p + 1]! + moved[p + 1]! - b[1]!
        const f = goal[p + 2]! + moved[p + 2]! - b[2]!
        axis[0]! += y * w - z * v
        axis[1]! += z * u - x * w
        axis[2]! += x * v - y * u
        turn[0]! += y * f - z * e
        turn[1]! += z * d - x * f
        turn[2]! += x * e - y * d
        same += x * d + y * e + z * f
      }
      const long = Math.hypot(...axis) || 1
      most = Math.max(most, Math.abs(Math.atan2((turn[0]! * axis[0]! + turn[1]! * axis[1]! + turn[2]! * axis[2]!) / long, same)))
    }
    return most * 180 / Math.PI
  }

  /**
   * How far each vertex at `points` faces the light, `normal` its own there, into `light`, that has it for the arm
   * alone if `folds` are not all there is; by `creasing` darker down in a fold and lighter on its back.
   */
  shade(points: Float32Array, normal: Float32Array, facing: number, [lx, ly, lz]: Readonly<Vec3>, light: Float32Array, folds: number, creasing = CREASE): void {
    const { creased, creases, ring } = this
    if (creasing !== 0) this.crease(points, normal, facing, creases)
    for (let v = 0; v < light.length; v++) {
      const o = v * 3
      const x = normal[o]!
      const y = normal[o + 1]!
      const z = normal[o + 2]!
      const plain = (x * lx + y * ly + z * lz) * facing / (Math.sqrt(x * x + y * y + z * z) || 1)
      if (creasing === 0) {
        light[v] = folds === 1 ? plain : light[v]! + (plain - light[v]!) * folds
        continue
      }
      // How far it stands out was told at every other place either way: here it is between them.
      const row = Math.floor(v / ring) >> 1
      const c = v % ring
      const at = row * ring + (c >> 1)
      const next = row * ring + ((c >> 1) + 1) % (ring >> 1)
      const down = Math.floor(v / ring) & 1 ? ring : 0
      const stands = c & 1 ? (creases[at]! + creases[next]! + creases[at + down]! + creases[next + down]!) / 4 : (creases[at]! + creases[at + down]!) / 2
      const was = c & 1 ? (creased[at]! + creased[next]! + creased[at + down]! + creased[next + down]!) / 4 : (creased[at]! + creased[at + down]!) / 2
      const own = plain + creasing * clamp(stands - was, -0.3, 0.15)
      light[v] = folds === 1 ? own : light[v]! + (own - light[v]!) * folds
    }
  }

  /**
   * Of each vertex, whether the cloth round it shows its outside, more than nothing, or its inside to a viewer who sees
   * the figure turned by `whole`: over a piece as wide as a cell of the net. A crease that has turned over by itself is
   * told as what it lies in: else it would be a splinter of the other side's colour.
   */
  shows(normal: Float32Array, facing: number, [c, s]: readonly [number, number], out: Float32Array): void {
    const { ring, skin: { net: { across } }, along } = this
    const count = out.length / ring
    const a = Math.round(ring / across)
    const row = this.row ??= new Float32Array(out.length)
    for (let r = 0; r < count; r++) {
      const at = (i: number) => {
        const o = (r * ring + (i + ring) % ring) * 3
        return (normal[o + 2]! * c - normal[o]! * s) * facing
      }
      let sum = 0
      for (let i = -a; i <= a; i++) sum += at(i)
      for (let i = 0; i < ring; i++) {
        row[r * ring + i] = sum
        sum += at(i + a + 1) - at(i - a)
      }
    }
    for (let i = 0; i < ring; i++) {
      for (let r = 0; r < count; r++) {
        let sum = 0
        for (let k = Math.max(0, r - along); k <= Math.min(count - 1, r + along); k++) sum += row[k * ring + i]!
        out[r * ring + i] = sum
      }
    }
  }

  /** How far the cloth stands out from what is round it, less than nothing in a fold: at every other place round every other ring, and once more for a last ring there is none after. */
  private crease(p: Float32Array, normal: Float32Array, facing: number, out: Float32Array): void {
    const { ring } = this
    const count = p.length / 3 / ring
    const aside = Math.round(ring / CREASE_ASIDE)
    for (let k = 0; k < out.length / ring; k++) {
      const r = Math.min(k * 2, count - 1)
      for (let i = 0; i < ring >> 1; i++) {
        const o = (r * ring + i * 2) * 3
        const x = normal[o]!
        const y = normal[o + 1]!
        const z = normal[o + 2]!
        const l = facing / (Math.sqrt(x * x + y * y + z * z) || 1)
        let stands = 0
        for (let n = 0; n < 2; n++) {
          const a = (n ? Math.max(r - CREASE_ALONG, 0) * ring + i * 2 : r * ring + (i * 2 + aside) % ring) * 3
          const b = (n ? Math.min(r + CREASE_ALONG, count - 1) * ring + i * 2 : r * ring + (i * 2 + ring - aside) % ring) * 3
          const u = p[a]! - p[b]!
          const v = p[a + 1]! - p[b + 1]!
          const w = p[a + 2]! - p[b + 2]!
          stands += ((p[o]! - (p[a]! + p[b]!) / 2) * x + (p[o + 1]! - (p[a + 1]! + p[b + 1]!) / 2) * y + (p[o + 2]! - (p[a + 2]! + p[b + 2]!) / 2) * z) * l / (Math.sqrt(u * u + v * v + w * w) || 1)
        }
        out[k * ring + i] = stands
      }
    }
  }

  get fickle(): object[] {
    return [this.cloth, ...this.cloth.body ? [this.cloth.body] : []]
  }

  reset(): void {
    this.cloth.reset()
  }

  /** Where the middle of the arm in it is. */
  private gatherArm(arm: Posed, carry: Carry): void {
    const { points, heights, core } = this
    const { ring } = this.arm
    const pose = (bones: ArmBones) => {
      heights.forEach((r, k) => this.arm.poseRing(arm.pose, bones, r, points, k * ring * 3))
      carry(points)
    }
    // The cloth goes by the arm as bent alone, that has no point to it for a coarse net to be caught on.
    pose(arm.worn)
    core.fill(0)
    for (let v = 0; v < points.length / 3; v++) {
      for (let z = 0; z < 3; z++) core[Math.floor(v / ring) * 3 + z]! += points[v * 3 + z]! / ring
    }
    pose(arm.skin)
  }

  /**
   * How far the net is seen to have gone. What of it is within the trunk is lifted with the arm, `near` of it; while that
   * hangs it is sewn to the trunk, and does not come through it however little the cloth there has moved.
   */
  private sewn(near: number): Float64Array {
    const { cloth: { moved }, skin: { net: { inside } }, seen } = this
    const by = 1 - near * near * near * near
    for (let o = 0; o < seen.length; o++) seen[o] = moved[o]! * (inside[Math.floor(o / 3)] ? by : 1)
    return seen
  }

  /** Takes the sleeve at `points`, where the arm alone has it, on by `seconds` to where it hangs. */
  advance(points: Float32Array, arm: Posed, carry: Carry, turn: number, middle: number, wind: number, seconds: number, trunk: Affine): void {
    const { cloth, skin, goal, core, girth } = this
    gather(points, skin.from, goal)
    this.gatherArm(arm, carry)
    cloth.advance({ goal, core, girth, near: arm.pose.near, turn, middle, wind, trunk }, seconds)
    if (cloth.home) return
    const much = smoothstep(0, 0.3, 1 - arm.pose.near)
    skin.lay(points, goal, this.rounded(goal, this.sewn(arm.pose.near), much))
    this.inside.gather(this.points, this.arm.ring)
    this.near = arm.pose.near
    if (this.rounds && much > 0) {
      if (this.smoothing.length !== points.length) this.smoothing = new Float32Array(points.length)
      evenDown(points, this.smoothing, this.ring, skin.cuffFrom, much)
      smooth(points, this.smoothing, this.ring, skin.cuffFrom, much, SMOOTHS, SMOOTH_FROM)
    }
    this.inside.clearEvenly(points, this.clearing, this.near)
    this.laid = points
  }

  /**
   * The net is coarse: where it turns sharply the surface through it has corners, and its outline with it. Raised, the net's
   * own corners are rounded off first and then the surface's; what is longer than a few points of either stays, and so does its size.
   */
  private rounded(goal: Float64Array, moved: Float64Array, much: number): Float64Array {
    const { net: { across, cuff } } = this.skin
    if (much === 0 || !this.rounds) return moved
    if (this.lies.length !== goal.length) [this.lies, this.lay] = [new Float64Array(goal.length), new Float64Array(goal.length)]
    const { lies } = this
    for (let o = 0; o < lies.length; o++) lies[o] = goal[o]! + moved[o]!
    smooth(lies, this.lay, across, cuff, much, NET_ROUNDS, 1)
    for (let o = 0; o < lies.length; o++) lies[o] = lies[o]! - goal[o]!
    return lies
  }
}

/** Rounds off a net of rows closed all round, down to the row `to`: it comes in over `ease` rows from the first and goes out over as many before the last. */
function smooth(points: Float32Array | Float64Array, from: Float32Array | Float64Array, ring: number, to: number, much: number, rounds: number, ease: number): void {
  const last = Math.min(to, points.length / 3 / ring - 1)
  for (let round = 0; round < rounds * 2; round++) {
    from.set(points)
    const by = much * (round % 2 ? PUTS_BACK : ROUNDS_OFF)
    for (let r = 1; r < last; r++) {
      const share = by * Math.min(1, r / ease, (last - r) / ease)
      for (let i = 0; i < ring; i++) {
        const v = r * ring + i
        const left = r * ring + (i + ring - 1) % ring
        const right = r * ring + (i + 1) % ring
        for (let z = 0; z < 3; z++) {
          const o = v * 3 + z
          const about = (from[left * 3 + z]! + from[right * 3 + z]! + from[o - ring * 3]! + from[o + ring * 3]!) / 4
          points[o] = from[o]! + (about - from[o]!) * share
        }
      }
    }
  }
}

/** Evens each column of the surface down its length, down to the row `to`: a step in its outline where the upper arm's cloth ends and the puff hangs becomes one bow. Twice the evened less the twice evened: a long bend keeps its size. */
function evenDown(points: Float32Array, from: Float32Array, ring: number, to: number, much: number): void {
  const last = Math.min(to, points.length / 3 / ring - 1)
  const line = new Float64Array(last + 1)
  const once = new Float64Array(last + 1)
  from.set(points)
  const pass = (a: Float64Array, r: number) => {
    // Nearer to an end it reaches no further than that.
    const reach = Math.min(DOWN, r, last - r)
    let sum = 0
    let all = 0
    for (let k = -reach; k <= reach; k++) {
      const share = 1 + Math.cos(Math.PI * k / (reach + 1))
      sum += a[r + k]! * share
      all += share
    }
    return sum / all
  }
  // Round it as well, a little: what a cell of the net or two across has for a corner.
  const across = (a: Float32Array | Float64Array, r: number, i: number, z: number) => {
    let sum = 0
    let all = 0
    for (let k = -ROUND; k <= ROUND; k++) {
      const share = 1 + Math.cos(Math.PI * k / (ROUND + 1))
      sum += a[(r * ring + (i + k + ring) % ring) * 3 + z]! * share
      all += share
    }
    return sum / all
  }
  const row = new Float64Array(ring * 3)
  for (let r = 1; r < last; r++) {
    const share = much * Math.min(1, r / DOWN, (last - r) / 6)
    for (let i = 0; i < ring; i++) {
      for (let z = 0; z < 3; z++) row[i * 3 + z] = across(points, r, i, z)
    }
    for (let i = 0; i < ring; i++) {
      for (let z = 0; z < 3; z++) from[(r * ring + i) * 3 + z]! += (2 * row[i * 3 + z]! - across(row, 0, i, z) - from[(r * ring + i) * 3 + z]!) * share
    }
  }
  for (let i = 0; i < ring * 3; i++) {
    for (let r = 0; r <= last; r++) line[r] = from[r * ring * 3 + i]!
    for (let r = 0; r <= last; r++) once[r] = pass(line, r)
    for (let r = 1; r < last; r++) points[r * ring * 3 + i] = line[r]! + (2 * once[r]! - pass(once, r) - line[r]!) * much
  }
}
const DOWN = 18
const ROUND = 5

/** So often each point of the net, and of the surface, goes this much toward the middle of the four round it, and this much back: the one takes corners off, the other keeps it from shrinking. */
const NET_ROUNDS = 3
/** A cape lies this near to the raised sleeve under it. */
const PINNED = 0.6
const ABOUT = 12
const SMOOTHS = 3
const ROUNDS_OFF = 0.6
const PUTS_BACK = -0.63
/** On the surface it comes in over so many rings. */
const SMOOTH_FROM = 6
