// What of a coat hangs loose: each panel of it, from the arm's hole down, is a piece of cloth of its own (cloth.ts). It
// hangs on the trunk, comes after it, and lies on the skirt and the hips without going where they go.

import type { ClothNet, Fabric } from './cloth'
import type { VnextManifest } from './format'
import type { SkirtMotion } from './skirt'
import { HangingCloth } from './cloth'
import { turnedNet } from './clothskin'
import { gapOf } from './fabric'
import { clamp, smoothstep } from './math'

/** Knitted, thick and soft: heavier than a skirt's cloth, and too thick for small folds. */
export const KNITTED: Fabric = { weight: 0.35, airAcross: 3, airAlong: 2, airSlow: 1.6, inner: 12, dry: 0.5, bend: 5000, bendRound: 30000, shear: 50, opens: 0.005, closes: 0.2, fold: 600, sewn: 300, rub: 0.3 }

/** How far down the garment's picture goes in each column of its tube of rings, read off by the pipeline; and where in a column there is none of it: from which height down to which. */
export interface Hem { ring: number, hem: readonly number[], open?: readonly (readonly [column: number, from: number, to: number])[] }

/** Less than this below the waist (metres) is no loose hem; and a panel narrower than so many columns none either. */
const LOOSE = 0.05
const NARROW = 6
/** About one point of the net round to so many columns, and how much closer they are round than down. */
const COLUMNS = 3
const APART = 0.75
/** Over so many columns from its edge a panel takes along what it is drawn in one piece with. */
const FADES = 10
/** So many rings past where its picture ends nothing of it is seen, and it is left where it is. */
const UNSEEN = 5
/** How far off what it lies on it keeps, in pixels, if it was drawn that far; or once it has gone so far, in metres, from where it hangs. */
const OFF = 9
const GONE = 0.1
/** Between the points of its net a garment lies this much lower than they do, in metres: where it stirs over the pleats, so much further off it keeps. */
export const SAGS = 0.002
/** What of it a hanging sleeve is no further from than this, in metres, that lies on; from the other on it is free. */
const LAIN_ON = [0, 0.03] as const
/** What cloth lies against is told by all the points of that within so many cells, the nearer the more. */
export const REACHES = 2.5
/** What is worn above the skirt hangs over so many rows of its net. */
const TUCKED = 3
/** About which of the skirt's points it is looked for: so many to either side, up and down. */
const [ASIDE, UPDOWN] = [3, 2]

/** A sleeve hangs against it from the armpit down, and is sewn to it only above. No nearer than this to one another, in metres, if they were not drawn so; and looked for no further off than that. */
const APART_FROM = 0.003
const LOOKED_FOR = 0.04
/** And it is pushed out of one no faster than this, in metres a step: with the trunk behind it, it would be thrown to and fro between the two. */
const GIVES = 0.000036
/** A sleeve that moves less than this from one pose to the next, in pixels, stirs nothing it lies on. */
const STIRS = 0.02

/** A sleeve as the coat feels it: its net where it was at the last pose, at this one, and between; and which way is out of it. */
interface Beside {
  net: { across: number, rows: number }
  points: Float64Array
  before: Float64Array
  now: Float64Array
  at: Float64Array
  out: Float64Array
  /** Its first row below what is sewn, which way round it is wound, and how far its points are looked for. */
  first: number
  way: number
  wide: number
  /** Whether anything of the coat is by it. */
  by: boolean
}

/** What of a panel is by a sleeve: the sleeve's point each is nearest to, or -1; how far off it is kept; and, once a step, which way is out there. */
interface Touch { near: Int32Array, home: Int32Array | null, room: Float64Array, close: Float64Array, faces: Float64Array }

interface Panel {
  touches: Touch[]
  net: ClothNet
  cloth: HangingCloth
  /** Four of the garment's vertices to each point of the net, and their shares. */
  from: Uint32Array
  shares: Float64Array
  goal: Float64Array
  /** The same in the last pose. */
  goalWas: Float64Array
  /** The garment's vertices that go with it: four points of the net each and their shares, and how much of the way each goes. */
  vertices: Uint32Array
  on: Uint32Array
  weights: Float64Array
  much: Float64Array
  turns: Float64Array
  /** The skirt's point that each point of the net was drawn over, and how far off it is kept. */
  over: Int32Array
  room: Float64Array
  /** How much of each point the sleeve of either arm lies on while that hangs, and of both now. */
  lain: [Float64Array, Float64Array]
  leans: Float64Array
}

export class HungCoat {
  private readonly panels: Panel[] = []
  /** The skirt's net in the last pose, now, and between the two; and which way is out of it. */
  private readonly before: Float64Array
  private readonly now: Float64Array
  private readonly at: Float64Array
  private readonly out: Float64Array
  private side = 1
  private readonly sleeves: Beside[] = []
  /** Whether it is cloth as measured, by whatever told that, its package or who asked: then it lies against sleeves that are cloth. */
  readonly measured: boolean

  /** `drawn` is the garment as it stands as drawn, lying over the skirt. */
  constructor(manifest: VnextManifest, drawn: Float32Array, { ring, hem }: Hem, fabric: Fabric, private readonly skirt: SkirtMotion, middle: number) {
    const under = skirt.cloth!
    this.measured = !!fabric.of && !fabric.only
    this.before = under.points.slice()
    this.now = under.points.slice()
    this.at = under.points.slice()
    this.out = new Float64Array(under.points.length)
    this.outward()
    // Whichever way its net is wound, out is away from its middle.
    let sum = 0
    for (let o = 0; o < this.out.length; o += 3) sum += this.out[o]! * (this.at[o]! - middle) + this.out[o + 2]! * this.at[o + 2]!
    if (sum < 0) {
      this.side = -1
      this.outward()
    }
    const { metre } = under.net
    const top = -manifest.landmarks.armpit
    const waist = -manifest.landmarks.waist
    const loose = (c: number) => waist - hem[(c + ring) % ring]! > LOOSE * metre
    for (let first = 0; first < ring; first++) {
      if (!loose(first) || loose(first - 1)) continue
      let wide = 1
      while (wide < ring && loose(first + wide)) wide++
      if (wide >= NARROW) this.panels.push(this.panel(drawn, ring, hem, first, wide, top, metre, fabric, middle))
    }
  }

  /** What of it is cloth. */
  get cloths(): readonly HangingCloth[] {
    return this.panels.map(({ cloth }) => cloth)
  }

  get any(): boolean {
    return this.panels.length > 0
  }

  /** Lets it hang still wherever it is next. */
  reset(): void {
    for (const { cloth } of this.panels) cloth.reset()
  }

  /** Has it lie against the cloth of a sleeve, and that against it: they slide on one another, and neither goes through. */
  against({ net: { across, rows, rest, inside, metre }, points }: { net: { across: number, rows: number, rest: Float64Array, inside: Uint8Array, metre: number }, points: Float64Array }): void {
    let first = 0
    while (first < rows - 1 && inside.subarray(first * across, (first + 1) * across).some(v => v > 0)) first++
    const out = new Float64Array(rest.length)
    outOf(rest, across, rows, true, out)
    let sum = 0
    for (let r = first; r < rows; r++) {
      const mid = [0, 0, 0]
      for (let i = r * across * 3; i < (r + 1) * across * 3; i++) mid[i % 3]! += rest[i]! / across
      for (let i = r * across * 3; i < (r + 1) * across * 3; i++) sum += (rest[i]! - mid[i % 3]!) * out[i]!
    }
    const way = sum < 0 ? -1 : 1
    for (let o = 0; o < out.length; o++) out[o] = out[o]! * way
    const wide = REACHES * cellOf({ across, rows, closed: true, rest, metre })
    const each: Beside = { net: { across, rows }, points, before: rest.slice(), now: rest.slice(), at: rest.slice(), out, first, way, wide, by: false }
    this.sleeves.push(each)
    for (const { net, cloth, touches } of this.panels) {
      const count = net.across * net.rows
      const touch: Touch = { near: new Int32Array(count).fill(-1), home: null, room: new Float64Array(count), close: new Float64Array(count), faces: new Float64Array(count * 4) }
      const drawn = net.rest.map((v, o) => v + cloth.hangs[o]!)
      this.finds(each, touch, drawn, Infinity)
      for (let i = 0; i < count; i++) {
        const c = face(rest, out, across, rows, true, touch.near[i]!, wide, drawn, i * 3, touch.faces, i * 4, true)
        touch.room[i] = Math.min(APART_FROM * metre, c === 0 ? Infinity : off4(touch.faces, i * 4, drawn, i * 3) - 1e-6)
      }
      touch.near.fill(-1)
      touches.push(touch)
    }
  }

  /** Which point of a sleeve each of `p` is nearest to, if any is within `far`. Whether any is. */
  private finds({ net: { across, rows }, first, now }: Beside, { near }: Pick<Touch, 'near'>, p: Float64Array, far: number): boolean {
    const low = [Infinity, Infinity, Infinity]
    const high = [-Infinity, -Infinity, -Infinity]
    for (let o = first * across * 3; o < now.length; o++) {
      low[o % 3] = Math.min(low[o % 3]!, now[o]! - far)
      high[o % 3] = Math.max(high[o % 3]!, now[o]! + far)
    }
    let any = false
    for (let i = 0; i < near.length; i++) {
      near[i] = -1
      const x = p[i * 3]!
      const y = p[i * 3 + 1]!
      const z = p[i * 3 + 2]!
      if (x < low[0]! || x > high[0]! || y < low[1]! || y > high[1]! || z < low[2]! || z > high[2]!) continue
      let least = far * far
      for (let j = first * across; j < across * rows; j++) {
        const u = now[j * 3]! - x
        const v = now[j * 3 + 1]! - y
        const w = now[j * 3 + 2]! - z
        const by = u * u + v * v + w * w
        if (by >= least) continue
        least = by
        near[i] = j
        any = true
      }
    }
    return any
  }

  /** Has the sleeve of the arm at `side`, at `drawn` as that hangs, lie on what of it is next to it. */
  besides(side: 0 | 1, drawn: Float32Array): void {
    for (const { net: { rest, metre }, lain } of this.panels) {
      lain[side].forEach((_, i) => {
        let least = Infinity
        for (let o = 0; o < drawn.length; o += 3) least = Math.min(least, (drawn[o]! - rest[i * 3]!) ** 2 + (drawn[o + 1]! - rest[i * 3 + 1]!) ** 2 + (drawn[o + 2]! - rest[i * 3 + 2]!) ** 2)
        lain[side][i] = 1 - smoothstep(LAIN_ON[0] * metre, LAIN_ON[1] * metre, Math.sqrt(least))
      })
    }
  }

  /** How far what of it lies under the sleeve at `side` is from where it lay as drawn, in drawing pixels, where most. */
  moved(side: 0 | 1): number {
    return this.farthest(lain => lain[side])
  }

  /** And where any of it is. */
  get swung(): number {
    return this.farthest(() => null)
  }

  private farthest(of: (lain: Panel['lain']) => ArrayLike<number> | null): number {
    let far = 0
    for (const { cloth: { home, moved }, lain } of this.panels) {
      if (home) continue
      const shares = of(lain)
      for (let i = 0; i < moved.length / 3; i++) far = Math.max(far, (shares ? shares[i]! : 1) * Math.sqrt(moved[i * 3]! ** 2 + moved[i * 3 + 1]! ** 2 + moved[i * 3 + 2]! ** 2))
    }
    return far
  }

  private panel(drawn: Float32Array, ring: number, drawnTo: readonly number[], first: number, wide: number, top: number, metre: number, fabric: Fabric, middle: number): Panel {
    const rings = drawn.length / 3 / ring
    const across = Math.round((wide - 1) / COLUMNS) + 1
    const column = (c: number) => (first + Math.round(c * (wide - 1) / (across - 1))) % ring
    /** Between which rings of a column a height is, and how far from the one to the next. */
    const height = (c: number, y: number): [number, number] => {
      let r = 0
      while (r < rings - 2 && drawn[((r + 1) * ring + c) * 3 + 1]! > y) r++
      const a = drawn[(r * ring + c) * 3 + 1]!
      const b = drawn[((r + 1) * ring + c) * 3 + 1]!
      return [r, clamp((a - y) / (a - b || 1), 0, 1)]
    }
    // The net goes down as far as anything of the garment near does: at a front edge that is cut away there is no step in it.
    const hem = drawnTo.map((_, c) => Math.min(...Array.from({ length: 2 * COLUMNS + 1 }, (_, k) => {
      const near = clamp((c - first + ring) % ring + k - COLUMNS, 0, wide - 1)
      return (c - first + ring) % ring < wide ? drawnTo[(first + near) % ring]! : drawnTo[c]!
    })))
    const low = hem.reduce((least, y, c) => (c - first + ring) % ring < wide ? Math.min(least, y) : least, 0)
    const a = column(across >> 1)
    const b = column((across >> 1) + 1)
    const at = height(a, (top + low) / 2)[0] * ring
    const apart = Math.hypot(...[0, 1, 2].map(z => drawn[(at + a) * 3 + z]! - drawn[(at + b) * 3 + z]!))
    const rows = clamp(Math.round((top - low) / (APART * apart)) + 1, 6, 16)
    const count = across * rows
    const from = new Uint32Array(count * 2)
    const shares = new Float64Array(count * 2)
    for (let i = 0; i < count; i++) {
      const c = column(i % across)
      const [r, t] = height(c, top + (hem[c]! - top) * Math.floor(i / across) / (rows - 1))
      from.set([r * ring + c, (r + 1) * ring + c], i * 2)
      shares.set([1 - t, t], i * 2)
    }
    const goal = new Float64Array(count * 3)
    gather(drawn, from, shares, goal)

    const [vertices, on, weights, much] = [[], [], [], []] as [number[], number[], number[], number[]]
    for (let c = -FADES; c < wide + FADES; c++) {
      const share = c < 0 ? 1 + c / FADES : c >= wide ? 1 - (c - wide + 1) / FADES : 1
      if (share <= 0) continue
      // Where among the net's columns: they are at whole columns of the garment, and what is between goes with both.
      const inside = clamp(c, 0, wide - 1)
      let left = 0
      const place = (n: number) => Math.round(n * (wide - 1) / (across - 1))
      while (left < across - 2 && place(left + 1) <= inside) left++
      const u = (inside - place(left)) / (place(left + 1) - place(left))
      const col = (first + c + ring) % ring
      // How far down the net goes there: from one of its columns straight to the next.
      const end = hem[column(left)]! * (1 - u) + hem[column(left + 1)]! * u
      const seen = Math.min(...[-2, -1, 0, 1, 2].map(n => drawnTo[(col + n + ring) % ring]!))
      let past = 0
      for (let r = 0; r < rings && past < UNSEEN; r++) {
        const v = r * ring + col
        const y = drawn[v * 3 + 1]!
        if (y >= top) continue
        if (y < seen) past++
        const down = clamp((top - y) / (top - end), 0, 1) * (rows - 1)
        const above = Math.min(rows - 2, Math.floor(down))
        const t = down - above
        vertices.push(v)
        much.push(share)
        on.push(above * across + left, above * across + left + 1, (above + 1) * across + left, (above + 1) * across + left + 1)
        weights.push((1 - t) * (1 - u), (1 - t) * u, t * (1 - u), t * u)
      }
    }

    const over = new Int32Array(count)
    const room = new Float64Array(count)
    const off = this.keepsOff(fabric, metre) + (fabric.of ? SAGS * metre : 0)
    for (let i = 0; i < count; i++) {
      over[i] = this.nearest(goal, i * 3, -1)
      // The pleats look every way: as it stirs it is over the next point, and is not to be thrown off what it was drawn on.
      const under = this.skirt.cloth!.net
      const row = Math.floor(over[i]! / under.across)
      const col = over[i]! % under.across
      room[i] = off
      for (let r = Math.max(0, row - 1); r <= Math.min(under.rows - 1, row + 1); r++) {
        for (let c = col - 1; c <= col + 1; c++) room[i] = Math.min(room[i]!, this.above(goal, i * 3, r * under.across + (c + under.across) % under.across))
      }
    }
    // The point of the skirt it is over is looked for once a step.
    const close = new Float64Array(count).fill(-1)
    const net: ClothNet = { across, rows, closed: false, rest: goal.slice(), metre }
    let turnedOut = 1
    {
      const out = new Float64Array(count * 3)
      outOf(goal, across, rows, false, out)
      let sum = 0
      for (let o = 0; o < out.length; o += 3) sum += out[o]! * (goal[o]! - middle) + out[o + 2]! * goal[o + 2]!
      if (sum < 0) turnedOut = -1
    }
    // Above the skirt's own waist it lies on the trunk, that it was drawn on: there it comes no further in than that.
    const goalWas = goal.slice()
    const wall = goal.slice()
    const wallOut = new Float64Array(count * 3)
    const whole = !!fabric.of && !fabric.only
    const above = over.map(j => j < this.skirt.cloth!.net.across * (whole ? TUCKED : 1) ? 1 : 0)
    // What each point lies against in a step: which way is out of that, and how far out it is along it.
    const faces = new Float64Array(whole ? count * 4 : 0)
    const { across: around, rows: below } = this.skirt.cloth!.net
    const wideWall = REACHES * cellOf(net)
    const wideUnder = REACHES * cellOf(this.skirt.cloth!.net)
    // As near as it was drawn to that it may come, told in the same way as when it stirs: or its hem would sink between the pleats.
    if (whole) {
      for (let i = 0; i < count; i++) room[i] = face(this.at, this.out, around, below, true, over[i]!, wideUnder, goal, i * 3, faces, i * 4, true) === 0 ? off : Math.min(off, off4(faces, i * 4, goal, i * 3) - 1e-6)
    }
    let here = 1
    let last = 0
    above.forEach((is, i) => last = is ? Math.max(last, Math.floor(i / across)) : last)
    const reaches = Math.min(rows, last + UPDOWN + 1)
    const touches: Touch[] = []
    let asDrawn = false
    /** Out of a sleeve it is by: it is pushed in by that, as far as what is under it lets it. */
    const aside = (p: Float64Array, o: number, i: number): boolean => {
      let any = false
      for (let n = 0; n < touches.length; n++) {
        const { near, home, room, close, faces } = touches[n]!
        const to = asDrawn ? home![i]! : near[i]!
        if (to < 0) continue
        const { at, out, net: { across, rows }, wide } = this.sleeves[n]!
        if (close[i]! < 0) close[i] = face(at, out, across, rows, true, to, wide, p, o, faces, i * 4, true)
        if (close[i] === 0) continue
        // Once she stands the sleeve gives way to it by as much as it is off: between that and the skirt it else is caught.
        const { hangs, settles } = cloth
        const off = settles && !asDrawn ? Math.sqrt((p[o]! - goal[o]! - hangs[o]!) ** 2 + (p[o + 1]! - goal[o + 1]! - hangs[o + 1]!) ** 2 + (p[o + 2]! - goal[o + 2]! - hangs[o + 2]!) ** 2) : 0
        const deep = room[i]! - off - off4(faces, i * 4, p, o)
        if (deep <= 0 || deep > 0.1 * metre) continue
        const by = Math.min(deep, GIVES * metre)
        for (let z = 0; z < 3; z++) p[o + z] = p[o + z]! + faces[i * 4 + z]! * close[i]! * by
        any = true
      }
      return any
    }
    const cloth = new HangingCloth(net, sided(fabric, net), {
      drawn: () => {
        const drawn = goal.map((v, o) => v + cloth.hangs[o]!)
        touches.forEach((touch, n) => {
          touch.close.fill(-1)
          if (touch.home) return
          touch.home = new Int32Array(touch.near.length)
          this.finds(this.sleeves[n]!, { near: touch.home }, drawn, LOOKED_FOR * metre)
        })
        close.fill(-1)
        asDrawn = true
      },
      at: (share) => {
        asDrawn = false
        this.between(share)
        for (const { close } of touches) close.fill(-1)
        close.fill(-1)
        if (!whole) return
        here = share
        for (let o = 0; o < wall.length; o++) wall[o] = goalWas[o]! + (goal[o]! - goalWas[o]!) * share
        outOf(wall, across, reaches, false, wallOut)
        // Out is away from the middle of her, as the skirt's is.
        for (let o = 0; o < reaches * across * 3; o++) wallOut[o] = wallOut[o]! * turnedOut
      },
      push: (p, o, i) => {
        const moved = touches.length > 0 && aside(p, o, i)
        if (above[i]) {
          if (!whole) return false
          if (close[i]! < 0) close[i] = face(wall, wallOut, across, reaches, false, i, wideWall, p, o, faces, i * 4)
          if (close[i] === 0) return moved
          const by = close[i]! * -off4(faces, i * 4, p, o)
          if (by <= 0 || by > 0.1 * metre) return moved
          for (let z = 0; z < 3; z++) p[o + z] = p[o + z]! + faces[i * 4 + z]! * by
          return true
        }
        const j = whole ? 0 : close[i]! < 0 ? close[i] = this.nearest(p, o, over[i]!) : close[i]!
        if (whole && close[i]! < 0) close[i] = face(this.at, this.out, around, below, true, this.nearest(p, o, over[i]!), wideUnder, p, o, faces, i * 4, true)
        if (whole && close[i] === 0) return moved
        // From where it is to be in this step.
        const on = whole ? 1 - here : 0
        const far = Math.sqrt((p[o]! - goal[o]! + (goal[o]! - goalWas[o]!) * on) ** 2 + (p[o + 1]! - goal[o + 1]! + (goal[o + 1]! - goalWas[o + 1]!) * on) ** 2 + (p[o + 2]! - goal[o + 2]! + (goal[o + 2]! - goalWas[o + 2]!) * on) ** 2)
        const by = room[i]! + Math.max(0, off - room[i]!) * Math.min(1, far / (GONE * metre)) - (whole ? off4(faces, i * 4, p, o) : this.above(p, o, j))
        if (by <= 0 || by > 0.1 * metre) return moved
        for (let z = 0; z < 3; z++) p[o + z] = p[o + z]! + (whole ? faces[i * 4 + z]! * close[i]! : this.out[j * 3 + z]!) * by
        return true
      },
    })
    return { touches, net, cloth, from, shares, goal, goalWas, vertices: Uint32Array.from(vertices), on: Uint32Array.from(on), weights: Float64Array.from(weights), much: Float64Array.from(much), turns: new Float64Array(count * 9), over, room, lain: [new Float64Array(count), new Float64Array(count)], leans: new Float64Array(count) }
  }

  /** How far off the skirt it keeps, in pixels: by how thick both are, if that is told. */
  private keepsOff(fabric: Fabric, metre: number): number {
    const { net: { across, rest, rows }, fabric: under } = this.skirt.cloth!
    if (!fabric.of || fabric.only || !under.of || under.only) return OFF
    let round = 0
    let x = 0
    let z = 0
    for (let i = (rows - 1) * across; i < rows * across; i++) {
      x += rest[i * 3]! / across
      z += rest[i * 3 + 2]! / across
    }
    for (let i = (rows - 1) * across; i < rows * across; i++) round += Math.sqrt((rest[i * 3]! - x) ** 2 + (rest[i * 3 + 2]! - z) ** 2) / across
    // Its points are over the pieces of the skirt's net, that are straight: so far as those go round.
    return metre * gapOf(fabric.of, under.of, 2 * Math.PI * round / across / metre, round / metre)
  }

  /** The point of the skirt's net nearest to `p[o]`: of all of them, or of those about `near`. */
  private nearest(p: Float64Array, o: number, near: number): number {
    const { at, skirt: { cloth } } = this
    const { across, rows } = cloth!.net
    const row = Math.floor(near / across)
    const col = near % across
    let best = 0
    let least = Infinity
    for (let r = near < 0 ? 0 : Math.max(0, row - UPDOWN); r <= (near < 0 ? rows - 1 : Math.min(rows - 1, row + UPDOWN)); r++) {
      for (let c = near < 0 ? 0 : col - ASIDE; c <= (near < 0 ? across - 1 : col + ASIDE); c++) {
        const i = r * across + (c + across) % across
        const x = at[i * 3]! - p[o]!
        const y = at[i * 3 + 1]! - p[o + 1]!
        const z = at[i * 3 + 2]! - p[o + 2]!
        const far = x * x + y * y + z * z
        if (far >= least) continue
        least = far
        best = i
      }
    }
    return best
  }

  /** How far above the skirt at its point `j` a point is. */
  private above(p: Float64Array, o: number, j: number): number {
    const { at, out } = this
    return (p[o]! - at[j * 3]!) * out[j * 3]! + (p[o + 1]! - at[j * 3 + 1]!) * out[j * 3 + 1]! + (p[o + 2]! - at[j * 3 + 2]!) * out[j * 3 + 2]!
  }

  private between(share: number): void {
    const { before, now, at } = this
    for (let o = 0; o < at.length; o++) at[o] = before[o]! + (now[o]! - before[o]!) * share
    this.outward()
    for (const { before, now, at, out, net, way, by } of this.sleeves) {
      if (!by) continue
      for (let o = 0; o < at.length; o++) at[o] = before[o]! + (now[o]! - before[o]!) * share
      outOf(at, net.across, net.rows, true, out)
      if (way >= 0) continue
      for (let o = 0; o < out.length; o++) out[o] = -out[o]!
    }
  }

  /** Which way is out of the skirt at each of its points. */
  private outward(): void {
    const { at, out, skirt: { cloth } } = this
    const { across, rows } = cloth!.net
    for (let i = 0; i < across * rows; i++) {
      const up = (i < across ? i : i - across) * 3
      const low = (i < (rows - 1) * across ? i + across : i) * 3
      const left = (i % across ? i - 1 : i - 1 + across) * 3
      const right = ((i + 1) % across ? i + 1 : i + 1 - across) * 3
      const x = at[right]! - at[left]!
      const y = at[right + 1]! - at[left + 1]!
      const z = at[right + 2]! - at[left + 2]!
      const a = at[low]! - at[up]!
      const b = at[low + 1]! - at[up + 1]!
      const c = at[low + 2]! - at[up + 2]!
      const u = y * c - z * b
      const v = z * a - x * c
      const w = x * b - y * a
      const by = this.side / Math.sqrt(u * u + v * v + w * w || 1)
      out[i * 3] = u * by
      out[i * 3 + 1] = v * by
      out[i * 3 + 2] = w * by
    }
  }

  private went = false

  get fickle(): object[] {
    // `goal` is where the last pose had it: the next goes on from there.
    return [this, ...this.sleeves, ...this.panels.flatMap(({ cloth, goal, touches }) => [cloth, { goal }, ...touches])]
  }

  /** Takes the garment, at `points` as the trunk alone has it, on by `seconds` to where it hangs. `near` is how nearly each arm hangs as drawn. */
  advance(points: Float32Array, turn: number, middle: number, wind: number, near: readonly [number, number], seconds: number): void {
    const under = this.skirt.cloth!
    this.before.set(this.now)
    this.now.set(under.points)
    // What it lies on going home, more slowly than one sees, does not stir it.
    const stirred = !under.going && !this.went && this.now.some((v, o) => v !== this.before[o])
    this.went = under.going
    let moves = false
    this.sleeves.forEach((sleeve, n) => {
      const { before, now, points: to } = sleeve
      before.set(now)
      now.set(to)
      const by = this.panels.map(({ touches, cloth: { points: p, net: { metre } } }) => {
        touches[n]!.home = null
        return this.finds(sleeve, touches[n]!, p, LOOKED_FOR * metre)
      }).some(v => v)
      sleeve.by = by
      moves ||= by && now.some((v, o) => (v - before[o]!) * (v - before[o]!) > STIRS * STIRS)
    })
    for (const { cloth, net, from, shares, goal, goalWas, vertices, on, weights, much, turns, lain, leans } of this.panels) {
      goalWas.set(goal)
      gather(points, from, shares, goal)
      for (let i = 0; i < leans.length; i++) leans[i] = Math.max(lain[0][i]! * near[0] * near[0], lain[1][i]! * near[1] * near[1])
      cloth.advance({ goal, turn, middle, wind, stirred: stirred || moves, leans }, seconds)
      if (cloth.home) continue
      const { moved } = cloth
      turnedNet({ ...net, rest: goal }, moved, turns)
      for (let n = 0; n < vertices.length; n++) {
        const o = vertices[n]! * 3
        const u = points[o]!
        const v = points[o + 1]!
        const t = points[o + 2]!
        let x = 0
        let y = 0
        let z = 0
        for (let k = n * 4; k < n * 4 + 4; k++) {
          const i = on[k]!
          const w = weights[k]!
          if (w === 0) continue
          const q = i * 9
          const a = u - goal[i * 3]!
          const b = v - goal[i * 3 + 1]!
          const c = t - goal[i * 3 + 2]!
          x += w * (moved[i * 3]! + turns[q]! * a + turns[q + 1]! * b + turns[q + 2]! * c)
          y += w * (moved[i * 3 + 1]! + turns[q + 3]! * a + turns[q + 4]! * b + turns[q + 5]! * c)
          z += w * (moved[i * 3 + 2]! + turns[q + 6]! * a + turns[q + 7]! * b + turns[q + 8]! * c)
        }
        points[o] = u + x * much[n]!
        points[o + 1] = v + y * much[n]!
        points[o + 2] = t + z * much[n]!
      }
    }
  }
}

/** Each point of a net from two of the garment's vertices. */
function gather(points: Float32Array, from: Uint32Array, shares: Float64Array, out: Float64Array): void {
  for (let i = 0; i < from.length / 2; i++) {
    const a = from[i * 2]! * 3
    const b = from[i * 2 + 1]! * 3
    const s = shares[i * 2]!
    const t = shares[i * 2 + 1]!
    for (let z = 0; z < 3; z++) out[i * 3 + z] = points[a + z]! * s + points[b + z]! * t
  }
}

/** How far apart the points of a net are drawn. */
export function cellOf({ rest, across, rows, closed }: ClothNet): number {
  let sum = 0
  let many = 0
  for (let i = 0; i < across * rows; i++) {
    for (const j of [i + across < across * rows ? i + across : -1, (i + 1) % across ? i + 1 : closed ? i + 1 - across : -1]) {
      if (j < 0) continue
      sum += Math.sqrt((rest[j * 3]! - rest[i * 3]!) ** 2 + (rest[j * 3 + 1]! - rest[i * 3 + 1]!) ** 2 + (rest[j * 3 + 2]! - rest[i * 3 + 2]!) ** 2)
      many++
    }
  }
  return sum / (many || 1)
}

/**
 * The face of a net where `p[o]` is by it, from its points about `near` that are no further than `wide`, the nearer the
 * more: as `p` goes along the net it turns with it, and never leaps. Into `to`: which way is out, and how far out it is
 * along that. Returns how much of it there is: 0 where the net is out of reach.
 */
export function face(at: Float64Array, out: Float64Array, across: number, rows: number, closed: boolean, near: number, wide: number, p: Float64Array, o: number, to: Float64Array, t: number, rounded = false): number {
  const row = Math.floor(near / across)
  const col = near % across
  const px = p[o]!
  const py = p[o + 1]!
  const pz = p[o + 2]!
  const far = wide * wide
  const low = Math.min(rows - 1, row + UPDOWN)
  const first = closed ? col - ASIDE : Math.max(0, col - ASIDE)
  const last = closed ? col + ASIDE : Math.min(across - 1, col + ASIDE)
  let all = 0
  let own = 0
  let x = 0
  let y = 0
  let z = 0
  let u = 0
  let v = 0
  let w = 0
  for (let r = Math.max(0, row - UPDOWN); r <= low; r++) {
    for (let c = first; c <= last; c++) {
      const j = (r * across + (c < 0 ? c + across : c >= across ? c - across : c)) * 3
      const a = at[j]! - px
      const b = at[j + 1]! - py
      const d = at[j + 2]! - pz
      const by = a * a + b * b + d * d
      if (by >= far) continue
      const k = 1 - by / far
      if (k <= 0) continue
      const much = k * k * k * k
      all += much
      own += (at[j]! * out[j]! + at[j + 1]! * out[j + 1]! + at[j + 2]! * out[j + 2]!) * much
      x += at[j]! * much
      y += at[j + 1]! * much
      z += at[j + 2]! * much
      u += out[j]! * much
      v += out[j + 1]! * much
      w += out[j + 2]! * much
    }
  }
  const l = Math.sqrt(u * u + v * v + w * w)
  if (all < 1e-6 || l < 1e-6 * all) return 0
  to[t] = u / l
  to[t + 1] = v / l
  to[t + 2] = w / l
  // The middle of points on what is round lies in under it by as much as the planes they are each in lie out over it.
  const mid = (x * u + y * v + z * w) / (all * l)
  to[t + 3] = rounded ? (mid + own / l) / 2 : mid
  return Math.min(1, all * 4)
}

/** How far out of a face a point is. */
export function off4(face: Float64Array, t: number, p: Float64Array, o: number): number {
  return p[o]! * face[t]! + p[o + 1]! * face[t + 1]! + p[o + 2]! * face[t + 2]! - face[t + 3]!
}

/** The fabric with what is stiff down a coat's front on the side of this panel that is before her: its columns go round her. */
function sided(fabric: Fabric, { rest, across, rows }: ClothNet): Fabric {
  if (!fabric.of?.zones) return fabric
  let ahead = 0
  for (let r = 0; r < rows; r++) ahead += rest[(r * across + across - 1) * 3 + 2]! - rest[r * across * 3 + 2]!
  const from = ahead > 0 ? 'last' : 'first'
  return { ...fabric, of: { ...fabric.of, zones: fabric.of.zones.map(z => z.from === 'front' ? { ...z, from } : z) } }
}

/** Which way is square to a net at each of its points. */
export function outOf(at: Float64Array, across: number, rows: number, closed: boolean, out: Float64Array): void {
  for (let i = 0; i < across * rows; i++) {
    const up = (i < across ? i : i - across) * 3
    const low = (i < (rows - 1) * across ? i + across : i) * 3
    const left = (i % across ? i - 1 : closed ? i - 1 + across : i) * 3
    const right = ((i + 1) % across ? i + 1 : closed ? i + 1 - across : i) * 3
    const x = at[right]! - at[left]!
    const y = at[right + 1]! - at[left + 1]!
    const z = at[right + 2]! - at[left + 2]!
    const a = at[low]! - at[up]!
    const b = at[low + 1]! - at[up + 1]!
    const c = at[low + 2]! - at[up + 2]!
    const u = y * c - z * b
    const v = z * a - x * c
    const w = x * b - y * a
    const by = 1 / Math.sqrt(u * u + v * v + w * w || 1)
    out[i * 3] = u * by
    out[i * 3 + 1] = v * by
    out[i * 3 + 2] = w * by
  }
}
