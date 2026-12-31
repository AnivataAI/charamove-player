// Small things sewn on what is worn on the trunk, that hang loose from there: a collar, a bow and its ribbons, the lower
// part of a shirt. The package tells of each what it is sewn to, along which line, and where it is free. What of it is
// cloth is a net from that line on (cloth.ts), comes after what it is sewn to, and lies on what is under it. What is
// sewn to two things goes between them, and what is no cloth goes with what it lies on.

import type { ClothNet, Fabric } from './cloth'
import type { VnextHang, VnextManifest, VnextPart, VnextPlace } from './format'
import type { TrunkMotion } from './trunk'
import { HangingCloth } from './cloth'
import { fieldOf, meeting } from './clothfield'
import { turnedNet } from './clothskin'
import { LIVELY, STANDS } from './fabric'
import { face, off4, outOf, REACHES, SAGS } from './hungcoat'
import { Knotted, leans } from './knot'
import { clamp, smoothstep } from './math'
import { Seats } from './seat'

/** How far apart the points of a net are, in metres: of what is sewn on, and of a garment that goes round her. */
const CELL = 0.0075
const ROUND_HER = 0.014
const ACROSS = [4, 26] as const
const ROWS = [5, 22] as const
/** What is sewn on round behind her is one net all the way. */
const ROUND_MOST = [160, 40] as const
/** What that lies on, or what lies on it, is sought square to it so far off, in metres, and, where they were drawn through each other, so far on the wrong side. */
const NEAR_BY = 0.05
const THROUGH = 0.01
/** No row of a net is narrower than this share of the widest, and no thread shorter than this of the longest. */
const LEAST = 0.4
/** A net is told off its mesh by so many of the points next to each of its own. */
const NEXT = 6
/** Where the mesh goes on behind her, or past the sides of its net, it is held: over so many cells from there it comes to go as the net does. */
const FADES = 3
/** What it lies on is told by points so far apart, in metres, and so far past the sides of it as drawn. */
const UNDER = 0.0075
const PAST = 0.022
/** What it lies on stirs it only by going further than this from one pose to the next, in metres: not by going home. */
const STIRS = 0.00008
/** Once it is home, or on its way there, only by more than this: what still settles under it is no reason to begin again. */
const KNOCKS = 0.0005
/** Faster than this, in metres a second, no one moves: the pose is another one, and what hangs there hangs as it did, on what it lay on. */
const LEAPS = 0.8
/** So does what is sewn to a sleeve or the like, only faster: arms and legs are flung. */
const LEAPS_ON = 6
/** Further in than this, in metres, it was not pressed: it, or what it lies on, was thrown there, and it goes back by itself. */
const DEEP = 0.02

/** `live`: it does not go with the trunk alone, so its points are its own in every pose. `apart`: what is sewn to it goes wherever that has gone, and is turned with it. `named`: only here for what the package tells is sewn to it, or lies on it. */
export interface Mesh { part: VnextPart, points: Float32Array, triangles: Uint16Array, drawn: Float32Array, live: boolean, apart?: boolean, named?: boolean }

/** What a piece lies on: a net of points of its own, where it was in the last pose, now, and between; which way is out of it. */
interface Under {
  across: number
  rows: number
  closed: boolean
  before: Float64Array
  now: Float64Array
  at: Float64Array
  out: Float64Array
  way: number
  wide: number
  /** Told off a lower piece's net; else off meshes: three vertices of one and their shares, and how far off that. */
  points: Float64Array | null
  mesh: Int32Array
  of: Uint32Array
  shares: Float64Array
  off: Float64Array
  /** Where there is none of it. */
  bare: Uint8Array
  /** Its points as drawn, for the trunk to carry where the mesh goes with that alone. */
  rest: Float32Array
  carried: Float32Array
}

/** What of a piece lies on that, or, if `in`, under it: which point of it each is by, -1 for none; how far off it is kept; and, once a step, which way is out there. */
interface Lies { under: Under, in: boolean, first: Int32Array, near: Int32Array, room: Float64Array, close: Float64Array, faces: Float64Array }

interface Net {
  net: ClothNet
  cloth: HangingCloth
  /** Its points as drawn, for the trunk to carry. */
  rest: Float32Array
  carried: Float32Array
  goal: Float64Array
  lies: Lies[]
  /** Which way is out of it, of one that goes round her; and by which vertex each of its columns is sewn on. */
  way: number | undefined
  roots: Uint32Array
  vertices: Uint32Array
  on: Uint32Array
  weights: Float64Array
  much: Float64Array
  turns: Float64Array
  /** Of one sewn to what is `apart`: what each of its columns goes with. */
  rides: Rides | null
  /** Of one tied at a knot: how it swings about that, and where it would be if it did not. */
  knot: { swings: Knotted, still: Float64Array } | null
}

/** What a part, or an end of one, goes with: vertices of another, and how much of the way at each vertex of its own. */
interface Goes { mesh: number, from: Uint32Array, share: Float32Array }

/** The same where that is `apart`: two places of it for each vertex, how much of the way it goes with the second, and with both. */
interface Rides { mesh: number, seats: Seats, first: Uint32Array, second: Uint32Array, share: Float32Array, much: Float32Array }

/** `rest` is its mesh as drawn, where it goes with what is `apart` and not with the trunk. */
interface Piece { mesh: number, nets: Net[], goes: Goes[], rides: Rides[], rest: Float32Array | null }

export class HungPieces {
  private readonly pieces: Piece[] = []
  private readonly unders: Under[] = []
  /** How far each mesh has gone from where the trunk alone has it. */
  private readonly gone: (Float32Array | null)[]
  /** Which meshes are worked out here: the card is not to carry them. */
  readonly worked: ReadonlySet<VnextPart>
  /** What is told to go round her and no net could be made of, by name: it goes with what it is sewn to. */
  readonly unlaid: string[] = []

  /** `meshes` are what is worn on the trunk, and its skin, as they stand as drawn; `clothOf` what a part is as cloth, if it is any. */
  constructor(manifest: VnextManifest, private readonly meshes: readonly Mesh[], metre: number, private readonly trunk: TrunkMotion, clothOf: (part: VnextPart) => Fabric | null) {
    this.gone = meshes.map(() => null)
    const named = (name: string) => meshes.findIndex(({ part }) => part.name === name)
    const listed = (over: string | string[] | undefined) => over === undefined ? [] : Array.isArray(over) ? over : [over]
    const seated = new Set<number>()
    const apart = (i: number) => i >= 0 && (!!meshes[i]!.apart || seated.has(i))
    const hangs = (part: VnextPart): VnextHang[] => part.hang === undefined ? [] : Array.isArray(part.hang) ? part.hang : [part.hang]
    const layer = ({ part }: Mesh) => hangs(part)[0]?.layer ?? 0
    const loose = meshes.map((_, i) => i).filter(i => hangs(meshes[i]!.part).length > 0 || meshes[i]!.part.sewn?.some(({ to }) => hangs(meshes[named(to)]?.part ?? meshes[i]!.part).length > 0))
      .sort((a, b) => layer(meshes[a]!) - layer(meshes[b]!) || a - b)
    // From the lowest up, but what another is sewn to before that.
    const order: number[] = []
    const visit = (i: number) => {
      if (order.includes(i) || !loose.includes(i)) return
      for (const { to } of hangs(meshes[i]!.part)) {
        if (named(to) >= 0 && named(to) !== i) visit(named(to))
      }
      if (!order.includes(i)) order.push(i)
    }
    loose.forEach(visit)
    const nets: { of: Net, layer: number, mesh: number }[] = []
    for (const mesh of order) {
      const each = meshes[mesh]!
      if (each.part.coat) continue
      const all = hangs(each.part)
      if (all.some(({ to }) => apart(named(to)))) seated.add(mesh)
      const rides: Rides[] = []
      const at = (points: readonly VnextPlace[]) => points.map(([x, y, back]) => nearest(each.drawn, x, y, back === 1))
      const before = (points: readonly VnextPlace[]) => points.filter(([, , back]) => back !== 1)
      const behind = ({ to, at, free }: VnextHang) => to !== 'body' && [...at ?? [], ...free ?? []].some(([, , back]) => back === 1)
      const fabric = clothOf(each.part)
      const free = fabric ? all.filter(hang => hang.free && hang.at) : []
      const own: Net[] = []
      const sheets: Laid[] = []
      for (const hang of free) {
        const round = hang.to === 'body'
        const laid = behind(hang)
          ? field(each, at(hang.at!), at(hang.free!), ROUND_HER * metre)
          : round || hang.down
          ? strip(each, at(round ? before(hang.at!) : hang.at!), round ? null : at(hang.down!) as [number, number], -manifest.landmarks.armpit, (round ? ROUND_HER : CELL) * metre)
          : between(each, at(hang.at!), at(hang.free!), CELL * metre)
        if (laid) sheets.push({ ...laid, to: hang.to })
        else if (behind(hang)) this.unlaid.push(each.part.name)
      }
      // Two halves of one piece: each vertex is of the one it is nearest to.
      const places = sheets.map(laid => laid.told ?? placed(laid, each.points))
      const closest = new Float64Array(each.points.length / 3).fill(Infinity)
      for (const told of places) {
        for (const { v, off } of told) closest[v] = Math.min(closest[v]!, off)
      }
      // What it lies on is all that its package lists, or whatever has less over it.
      const over = all.flatMap(({ over }) => Array.isArray(over) ? over : [])
      const on = over.length ? meshes.flatMap(({ part }, i) => over.includes(part.role === 'body' ? 'body' : part.name) ? [i] : []) : null
      const also = all.flatMap(({ over }) => listed(over).map(named)).filter(i => meshes[i]?.named)
      sheets.forEach((laid, n) => {
        const told = places[n]!.filter(({ v, off }) => off === closest[v])
        const to = named(laid.to!)
        // What is tied stands no more than it was measured to: a ribbon is to flutter.
        const tied = !!fabric!.of && sheets.length === 1 && !seated.has(mesh) && !laid.told && !laid.closed && tiedTo(meshes[to], each, laid)
        const of = tied ? { ...fabric!, stands: fabric!.stands ?? 1 } : fabric!
        const net = this.net(laid, each, metre, of, layer(each), nets, told, on, also, seated.has(mesh))
        if (tied) net.knot = { swings: knotOf(net.net, of), still: net.goal.slice() }
        own.push(net)
        if (!seated.has(mesh) || to < 0) return
        net.rides = ridden(laid, meshes[to]!.points, to)
        rides.push(borne(net.rides, told, each.points.length / 3, laid))
      })
      for (const of of own) nets.push({ of, layer: layer(each), mesh })
      // What it is sewn to, or lies on: that takes it along.
      const goes: Goes[] = []
      const count = each.points.length / 3
      const ends = all.filter(({ to }) => named(to) >= 0)
      if (seated.has(mesh)) {
        // Between two it goes with either as it is near; on one, each place with its own.
        const two = new Set(ends.map(({ to }) => to)).size > 1
        const middles = ends.map(end => middle(each.points, at(end.at ?? [])))
        for (const [n, { to }] of rides.length ? [] : two ? ends.slice(0, 2).entries() : ends.slice(0, 1).entries()) {
          const [a, b] = [middles[n]!, middles[1 - n]!]
          const places = two ? Uint32Array.from({ length: count }, () => 0) : Uint32Array.from({ length: count }, (_, v) => v)
          const share = Float32Array.from({ length: count }, (_, v) => two ? 1 - towards(each.points, v, a, b) : 1)
          rides.push({ mesh: named(to), seats: new Seats(meshes[named(to)]!.points, two ? a : each.points), first: places, second: places, share: new Float32Array(count), much: share })
        }
      }
      else if (ends.length > 1 && free.length === 0) {
        const middles = ends.map(end => middle(each.points, at(end.at ?? [])))
        ends.forEach((end, n) => {
          const [a, b] = [middles[n]!, middles[1 - n]!]
          const far = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1
          goes.push({ mesh: named(end.to), from: sewnAt(meshes[named(end.to)]!.points, [a], count), share: Float32Array.from({ length: count }, (_, v) => 1 - clamp(((each.points[v * 3]! - a[0]) * (b[0] - a[0]) + (each.points[v * 3 + 1]! - a[1]) * (b[1] - a[1])) / far, 0, 1)) })
        })
      }
      else {
        const [first] = ends
        const over = first && !fabric && first.free && first.over ? named(listed(first.over)[0]!) : -1
        const one = each.part.sewn?.find(({ to, one }) => one && named(to) >= 0)
        const to = over >= 0 ? over : first ? named(first.to) : one ? named(one.to) : -1
        // One cloth with that, or lying on it: each place goes with its own.
        // What goes round her goes, all the way round, each place with where that is sewn on.
        const own = sheets[0]?.told ? rooted(sheets[0], each.points) : each.points
        if (to >= 0) goes.push({ mesh: to, from: sewnAt(meshes[to]!.points, over >= 0 || (!first && one) || behind(first!) ? null : [middle(each.points, at(first!.at ?? []))], count, own), share: new Float32Array(count).fill(1) })
      }
      this.pieces.push({ mesh, nets: own, goes, rides, rest: rides.length ? each.points.slice() : null })
    }
    // Only what may go anywhere is worked out at all.
    const moves = new Set<number>()
    for (const { mesh, nets, goes, rides } of this.pieces) {
      if (nets.length > 0 || rides.length > 0 || goes.some(({ mesh }) => moves.has(mesh))) moves.add(mesh)
    }
    this.pieces = this.pieces.filter(({ mesh }) => moves.has(mesh))
    this.worked = new Set([...moves].map(i => meshes[i]!.part))
  }

  get any(): boolean {
    return this.pieces.some(({ nets, rides }) => nets.length > 0 || rides.length > 0)
  }

  /** Whether a part has a net of its own: what is under it holds it off itself, and nothing else is to. */
  hangs(part: VnextPart): boolean {
    return this.pieces.some(({ mesh, nets }) => nets.length > 0 && this.meshes[mesh]!.part === part)
  }

  /** How far any of it is from how it hangs as drawn, in drawing pixels, where most. */
  get swung(): number {
    let far = 0
    for (const { nets } of this.pieces) {
      for (const { cloth: { home, moved } } of nets) {
        if (home) continue
        for (let i = 0; i < moved.length; i += 3) far = Math.max(far, moved[i]! ** 2 + moved[i + 1]! ** 2 + moved[i + 2]! ** 2)
      }
    }
    return Math.sqrt(far)
  }

  /** Every net there is, for looking into. */
  get cloths(): { name: string, cloth: HangingCloth }[] {
    return this.pieces.flatMap(({ mesh, nets }) => nets.map(({ cloth }) => ({ name: this.meshes[mesh]!.part.name, cloth })))
  }

  get fickle(): object[] {
    return [...this.unders, ...this.pieces.flatMap(({ nets }) => nets.flatMap(({ cloth, goal, lies, knot }) => [cloth, { goal }, ...lies, ...knot ? [knot, knot.swings] : []]))]
  }

  reset(): void {
    for (const { nets } of this.pieces) {
      for (const { cloth, knot } of nets) {
        cloth.reset()
        knot?.swings.reset()
      }
    }
  }

  private net(laid: Laid, own: Mesh, metre: number, fabric: Fabric, layer: number, lower: readonly { of: Net, layer: number, mesh: number }[], told: readonly Place[], on: readonly number[] | null, also: readonly number[], rides: boolean): Net {
    const { across, rows, rest, closed = false } = laid
    const count = across * rows
    const way = laid.told && outward(laid)
    const net: ClothNet = { across, rows, closed, rest: Float64Array.from(rest), metre }
    const goal = net.rest.slice()
    const lies: Lies[] = []
    const box = [0, 1].map(z => [Math.min(...column(rest, z)), Math.max(...column(rest, z))] as const) as [readonly [number, number], readonly [number, number]]
    const beneath = this.meshes.flatMap((mesh, n) => {
      const hang = Array.isArray(mesh.part.hang) ? mesh.part.hang[0] : mesh.part.hang
      const below = on ? on.includes(n) : (hang?.layer ?? 0) < layer && mesh !== own && mesh.part.role !== 'backHair' && mesh.part.role !== 'head' && (!mesh.named || also.includes(n))
      return below && !lower.some(({ of }) => of.vertices.length > 0 && this.pieces.some(p => p.mesh === n && p.nets.includes(of) && hang?.to !== 'body')) ? [n] : []
    })
    // What goes round her over it holds it in, where that is drawn over it.
    const over = this.meshes.flatMap((mesh, n) => {
      const hang = Array.isArray(mesh.part.hang) ? mesh.part.hang[0] : mesh.part.hang
      return hang?.to === 'body' && hang.layer > layer ? [n] : []
    })
    const [ground, cover] = way ? [this.about(beneath, laid, way, metre, false), this.about(over, laid, way, metre, true)] : [this.ground(beneath, box, metre), this.ground(over, box, metre)]
    const all = [...ground ? [ground] : [], ...lower.filter(({ of, layer: l, mesh }) => (on ? on.includes(mesh) : l < layer) && of.net.across > 0 && meets(of.rest, box)).map(({ of }) => this.netUnder(of)), ...cover ? [cover] : []]
    for (const under of all) {
      const each: Lies = { under, in: under === cover, first: new Int32Array(count), near: new Int32Array(count), room: new Float64Array(count), close: new Float64Array(count), faces: new Float64Array(count * 4) }
      for (let i = 0; i < count; i++) {
        let least = Infinity
        for (let j = 0; j < under.across * under.rows; j++) {
          const far = (under.at[j * 3]! - goal[i * 3]!) ** 2 + (under.at[j * 3 + 1]! - goal[i * 3 + 1]!) ** 2 + (under.at[j * 3 + 2]! - goal[i * 3 + 2]!) ** 2
          if (far < least) [least, each.first[i]] = [far, j]
        }
        if (under.bare[each.first[i]!]) {
          each.first[i] = -1
          continue
        }
        const c = this.faced(each, goal, i)
        each.room[i] = c === 0 ? 0 : Math.min(SAGS * metre, off4(each.faces, i * 4, goal, i * 3) * (each.in ? -1 : 1) - 1e-6)
      }
      lies.push(each)
    }
    let drawn: Float64Array = goal
    const cloth = new HangingCloth(net, { ...fabric, stiff: true, ...(rides && { drops: true }) }, {
      at: (share, now) => {
        drawn = now
        for (const each of lies) {
          between3(each.under, share)
          each.close.fill(-1)
          each.near.set(each.first)
        }
      },
      push: (p, o, i) => {
        let any = false
        for (const each of lies) {
          if (each.first[i]! < 0) continue
          if (each.close[i]! < 0) each.close[i] = this.faced(each, p, i)
          if (each.close[i] === 0) continue
          const way = each.in ? -1 : 1
          let by = each.room[i]! - way * off4(each.faces, i * 4, p, o)
          // What goes over it lies on it as drawn: further in than there it does not press it.
          if (each.in) by = Math.min(by, each.faces[i * 4]! * (p[o]! - drawn[o]!) + each.faces[i * 4 + 1]! * (p[o + 1]! - drawn[o + 1]!) + each.faces[i * 4 + 2]! * (p[o + 2]! - drawn[o + 2]!))
          if (by <= 0 || by > DEEP * metre) continue
          // Between the two, what it lies on tells for the rest of the step.
          if (!each.in) {
            for (const other of lies) {
              if (other.in) other.close[i] = 0
            }
          }
          for (let z = 0; z < 3; z++) p[o + z] = p[o + z]! + way * each.faces[i * 4 + z]! * each.close[i]! * by
          any = true
        }
        return any
      },
    })
    return { net, cloth, rest, carried: rest.slice(), goal, lies, way, roots: laid.told ? rootsOf(laid, own.points) : new Uint32Array(across), ...skin(laid, own, told), turns: new Float64Array(count * 9), rides: null, knot: null }
  }

  /** The face of what lies under the point `i` of a net, that is at `p`: sought from where it was drawn over on. */
  private faced({ under: { at, out, across, rows, closed, wide, points }, first, near, faces }: Lies, p: Float64Array, i: number): number {
    let j = near[i] = first[i]!
    const far = (j: number) => (at[j * 3]! - p[i * 3]!) ** 2 + (at[j * 3 + 1]! - p[i * 3 + 1]!) ** 2 + (at[j * 3 + 2]! - p[i * 3 + 2]!) ** 2
    for (let least = far(j), on = true; on;) {
      on = false
      const from = j
      for (const to of [from % across > 0 ? from - 1 : closed ? from - 1 + across : -1, (from + 1) % across > 0 ? from + 1 : closed ? from + 1 - across : -1, from - across, from + across]) {
        if (to < 0 || to >= across * rows) continue
        const by = far(to)
        if (by < least) [least, j, on] = [by, to, true]
      }
    }
    near[i] = j
    let much = face(at, out, across, rows, closed, j, wide, p, i * 3, faces, i * 4)
    // Past the side of a piece there is less of it, and one of its cells off nothing.
    if (!points) return much
    const [r, c] = [Math.floor(j / across), j % across]
    for (const from of [r === 0 ? j + across : r === rows - 1 ? j - across : -1, closed ? -1 : c === 0 ? j + 1 : c === across - 1 ? j - 1 : -1]) {
      if (from < 0) continue
      const x = at[j * 3]! - at[from * 3]!
      const y = at[j * 3 + 1]! - at[from * 3 + 1]!
      const z = at[j * 3 + 2]! - at[from * 3 + 2]!
      const past = ((p[i * 3]! - at[j * 3]!) * x + (p[i * 3 + 1]! - at[j * 3 + 1]!) * y + (p[i * 3 + 2]! - at[j * 3 + 2]!) * z) / (x * x + y * y + z * z || 1)
      much *= clamp(1 - past, 0, 1)
    }
    return much
  }

  /** What is foremost of some meshes, within a box of the drawing, as a net. */
  private ground(of: readonly number[], [[left, right], [low, high]]: readonly [readonly [number, number], readonly [number, number]], metre: number): Under | null {
    const cell = UNDER * metre
    const past = PAST * metre
    const across = Math.ceil((right - left + 2 * past) / cell) + 1
    const rows = Math.ceil((high - low + 2 * past) / cell) + 1
    const count = across * rows
    const [x0, y0] = [left - past, high + past]
    const [mesh, verts, shares, depth] = [new Int32Array(count).fill(-1), new Uint32Array(count * 3), new Float64Array(count * 3), new Float64Array(count).fill(-Infinity)]
    for (const n of of) {
      const { points: p, triangles } = this.meshes[n]!
      for (let t = 0; t < triangles.length; t += 3) {
        const [a, b, c] = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3]
        const all = (p[b]! - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[c]! - p[a]!) * (p[b + 1]! - p[a + 1]!)
        if (Math.abs(all) < 1e-9) continue
        const reach = (z: number) => [Math.min(p[a + z]!, p[b + z]!, p[c + z]!), Math.max(p[a + z]!, p[b + z]!, p[c + z]!)] as const
        const [[x1, x2], [y1, y2]] = [reach(0), reach(1)]
        for (let r = Math.max(0, Math.ceil((y0 - y2) / cell)); r < rows && y0 - r * cell >= y1; r++) {
          for (let k = Math.max(0, Math.ceil((x1 - x0) / cell)); k < across && x0 + k * cell <= x2; k++) {
            const [x, y] = [x0 + k * cell, y0 - r * cell]
            const v = ((x - p[a]!) * (p[c + 1]! - p[a + 1]!) - (p[c]! - p[a]!) * (y - p[a + 1]!)) / all
            const w = ((p[b]! - p[a]!) * (y - p[a + 1]!) - (x - p[a]!) * (p[b + 1]! - p[a + 1]!)) / all
            if (v < -1e-9 || w < -1e-9 || v + w > 1 + 1e-9) continue
            const z = p[a + 2]! * (1 - v - w) + p[b + 2]! * v + p[c + 2]! * w
            const i = r * across + k
            if (z <= depth[i]!) continue
            depth[i] = z
            mesh[i] = n
            verts.set([a, b, c], i * 3)
            shares.set([1 - v - w, v, w], i * 3)
          }
        }
      }
    }
    const told = Array.from({ length: count }, (_, i) => i).filter(i => mesh[i]! >= 0)
    if (told.length === 0) return null
    const under: Under = { across, rows, closed: false, before: new Float64Array(count * 3), now: new Float64Array(count * 3), at: new Float64Array(count * 3), out: new Float64Array(count * 3), way: 1, wide: REACHES * cell, points: null, mesh, of: verts, shares, off: new Float64Array(count * 3), bare: Uint8Array.from(depth, z => Number(z === -Infinity)), rest: new Float32Array(count * 3), carried: new Float32Array(count * 3) }
    // Where there is nothing it goes on as at the nearest place there is.
    for (let i = 0; i < count; i++) {
      if (depth[i]! > -Infinity) continue
      let [least, best] = [Infinity, 0]
      for (const j of told) {
        const far = (i % across - j % across) ** 2 + (Math.floor(i / across) - Math.floor(j / across)) ** 2
        if (far < least) [least, best] = [far, j]
      }
      mesh[i] = mesh[best]!
      verts.set(verts.subarray(best * 3, best * 3 + 3), i * 3)
      shares.set(shares.subarray(best * 3, best * 3 + 3), i * 3)
      under.off[i * 3] = (i % across - best % across) * cell
      under.off[i * 3 + 1] = (Math.floor(best / across) - Math.floor(i / across)) * cell
    }
    this.gather(under, true)
    under.rest.set(under.now)
    return this.begun(under)
  }

  /** What of some meshes is next to a net that goes round her, square to it: the outermost within it, or, if `over`, the innermost without. It goes on a little past where the net ends. */
  private about(of: readonly number[], { across: own, rows: deep, rest, closed = false }: Laid, way: number, metre: number, over: boolean): Under | null {
    const cell = ROUND_HER * metre
    const more = Math.ceil(PAST * metre / cell)
    const aside = closed ? 0 : more
    const [across, rows] = [own + 2 * aside, deep + more]
    const count = across * rows
    const p = new Float64Array(count * 3)
    for (let i = 0; i < count; i++) {
      const [r, c] = [Math.floor(i / across), i % across - aside]
      const [row, column] = [Math.min(r, deep - 1), clamp(c, 0, own - 1)]
      const j = (row * own + column) * 3
      const [up, side] = [row > 0 ? j - own * 3 : j, c < 0 ? j + 3 : c >= own ? j - 3 : j]
      for (let z = 0; z < 3; z++) p[i * 3 + z] = rest[j + z]! + (rest[j + z]! - rest[up + z]!) * (r - row) + (rest[j + z]! - rest[side + z]!) * Math.abs(c - column)
    }
    const out = new Float64Array(count * 3)
    outOf(p, across, rows, closed, out)
    for (let o = 0; o < out.length; o++) out[o] = out[o]! * (over ? -way : way)
    const [mesh, verts, shares, off] = [new Int32Array(count).fill(-1), new Uint32Array(count * 3), new Float64Array(count * 3), new Float64Array(count * 3)]
    const told: number[] = []
    for (let i = 0; i < count; i++) {
      let furthest = -Infinity
      for (const n of of) {
        const found = meeting(this.meshes[n]!, p, out, i * 3, -NEAR_BY * metre, THROUGH * metre)
        if (!found || found.far <= furthest) continue
        furthest = found.far
        mesh[i] = n
        for (let k = 0; k < 3; k++) verts[i * 3 + k] = this.meshes[n]!.triangles[found.triangle + k]! * 3
        shares.set(found.shares, i * 3)
      }
      if (furthest > -Infinity) told.push(i)
    }
    if (told.length === 0) return null
    const bare = Uint8Array.from(mesh, n => Number(n < 0))
    // Where there is nothing it goes on as at the nearest place there is.
    for (let i = 0; i < count; i++) {
      if (!bare[i]) continue
      let [least, best] = [Infinity, 0]
      for (const j of told) {
        const far = (p[i * 3]! - p[j * 3]!) ** 2 + (p[i * 3 + 1]! - p[j * 3 + 1]!) ** 2 + (p[i * 3 + 2]! - p[j * 3 + 2]!) ** 2
        if (far < least) [least, best] = [far, j]
      }
      mesh[i] = mesh[best]!
      verts.set(verts.subarray(best * 3, best * 3 + 3), i * 3)
      shares.set(shares.subarray(best * 3, best * 3 + 3), i * 3)
      for (let z = 0; z < 3; z++) off[i * 3 + z] = p[i * 3 + z]! - p[best * 3 + z]!
    }
    const under: Under = { across, rows, closed, before: new Float64Array(count * 3), now: new Float64Array(count * 3), at: new Float64Array(count * 3), out: new Float64Array(count * 3), way, wide: REACHES * cell, points: null, mesh, of: verts, shares, off, bare, rest: new Float32Array(count * 3), carried: new Float32Array(count * 3) }
    this.gather(under, true)
    under.rest.set(under.now)
    return this.begun(under, way)
  }

  private netUnder({ net: { across, rows, rest, closed }, cloth, way }: Net): Under {
    const none = new Float64Array(0)
    let sum = 0
    for (let i = 0; i + 1 < across * rows; i++) {
      if ((i + 1) % across) sum += Math.hypot(...[0, 1, 2].map(z => rest[i * 3 + 3 + z]! - rest[i * 3 + z]!))
    }
    const known = this.unders.find(({ points }) => points === cloth.points)
    return known ?? this.begun({ across, rows, closed, before: rest.slice(), now: rest.slice(), at: rest.slice(), out: rest.slice(), way: 1, wide: REACHES * sum / (rows * (across - 1)), points: cloth.points, mesh: new Int32Array(0), of: new Uint32Array(0), shares: none, off: none, bare: new Uint8Array(0), rest: new Float32Array(0), carried: new Float32Array(0) }, way)
  }

  /** Out of it is toward the viewer, as drawn, but of what goes round her. */
  private begun(under: Under, way?: number): Under {
    this.gather(under, true)
    under.before.set(under.now)
    under.at.set(under.now)
    outOf(under.at, under.across, under.rows, under.closed, under.out)
    if (way) under.way = way
    else if (column(under.out, 2).reduce((a, b) => a + b, 0) < 0) under.way = -1
    between3(under, 1)
    this.unders.push(under)
    return under
  }

  /** Where what is under has gone; as drawn everything is where its mesh has it. */
  private gather({ now, points, mesh, of, shares, off, rest, carried }: Under, drawn = false): void {
    if (points) {
      now.set(points)
      return
    }
    if (!drawn) {
      carried.set(rest)
      this.trunk.carryAll(carried)
    }
    for (let i = 0; i < mesh.length; i++) {
      const { points: p, live, part } = this.meshes[mesh[i]!]!
      if (!drawn && !live && !this.worked.has(part)) {
        for (let o = i * 3; o < i * 3 + 3; o++) now[o] = carried[o]!
        continue
      }
      for (let z = 0; z < 3; z++) {
        const n = i * 3
        now[n + z] = p[of[n]! + z]! * shares[n]! + p[of[n + 1]! + z]! * shares[n + 1]! + p[of[n + 2]! + z]! * shares[n + 2]! + off[n + z]!
      }
    }
  }

  /** Takes all of them, at `points` as the trunk alone has them, on by `seconds` to where they hang. */
  advance(turn: number, middle: number, wind: number, seconds: number): void {
    const { meshes, gone, trunk } = this
    const told = new Set<Under>()
    for (const { mesh, nets, goes, rides, rest: own } of this.pieces) {
      const { points } = meshes[mesh]!
      let way: Float32Array | null = null
      if (own) {
        const by = new Float32Array(points.length)
        for (const { mesh: to, seats, first, second, share, much } of rides) {
          seats.gone(meshes[to]!.points)
          for (let v = 0; v < first.length; v++) {
            if (much[v] === 0) continue
            seats.add(first[v]!, own, by, v * 3, much[v]! * (1 - share[v]!))
            if (share[v]! > 0) seats.add(second[v]!, own, by, v * 3, much[v]! * share[v]!)
          }
        }
        for (let o = 0; o < points.length; o++) points[o] = own[o]! + by[o]!
      }
      for (const { mesh: to, from, share } of goes) {
        const by = gone[to]
        if (!by) continue
        way ??= new Float32Array(points.length)
        for (let v = 0; v < from.length; v++) {
          for (let z = 0; z < 3; z++) way[v * 3 + z] = way[v * 3 + z]! + by[from[v]! + z]! * share[v]!
        }
      }
      for (const { cloth, net, rest, carried, goal, lies, roots, vertices, on, weights, much, turns, rides: to, knot } of nets) {
        carried.set(rest)
        if (to) { for (let i = 0; i < rest.length / 3; i++) to.seats.add(i % net.across, rest, carried, i * 3, 1) }
        else {
          trunk.carryAll(carried)
        }
        // It is sewn on in one place: all of it is taken along by that; round her, each column by its own.
        let leap = 0
        const goes = knot ? knot.still : goal
        for (let o = 0; o < goal.length; o += 3) {
          const [x, y, z] = [goes[o]!, goes[o + 1]!, goes[o + 2]!]
          const root = roots[o / 3 % net.across]!
          for (let c = 0; c < 3; c++) goes[o + c] = carried[o + c]! + (way ? way[root * 3 + c]! : 0)
          leap = Math.max(leap, (goes[o]! - x) ** 2 + (goes[o + 1]! - y) ** 2 + (goes[o + 2]! - z) ** 2)
        }
        const leapt = seconds > 0 && leap > ((to ? LEAPS_ON : LEAPS) * net.metre * seconds) ** 2
        // Its mesh swings with it, and is as its cloth has it over that.
        let base = points
        if (knot) {
          const { swings, still } = knot
          const [at, down] = heart(still, net)
          swings.advance(at[0], at[1], leans(heart(net.rest, net)[1], down), seconds, leapt)
          goal.set(still)
          if (swings.turned !== 0) {
            swings.swing(goal, at[0], at[1])
            const swung = Float64Array.from(points, (v, o) => v + (way ? way[o]! : 0))
            swings.swing(swung, at[0], at[1])
            way = Float32Array.from(swung, (v, o) => v - points[o]!)
            base = Float32Array.from(points, (v, o) => v + way![o]!)
          }
        }
        let stirred = false
        for (const { under } of lies) {
          // Two may lie on the same.
          if (!told.has(under)) {
            told.add(under)
            under.before.set(under.now)
            this.gather(under)
          }
          const most = (cloth.home || cloth.going ? KNOCKS : STIRS) * net.metre
          stirred ||= under.now.some((v, o) => Math.abs(v - under.before[o]!) > most)
        }
        const drive = { goal, turn, middle, wind, stirred }
        if (leapt) {
          cloth.leap(drive)
          // All at once as well: else it sinks into it, and is thrown out again.
          for (const { under } of lies) under.before.set(under.now)
        }
        cloth.advance(drive, seconds)
        if (cloth.home) continue
        way ??= new Float32Array(points.length)
        const { moved } = cloth
        turnedNet({ ...net, rest: goal }, moved, turns)
        for (let n = 0; n < vertices.length; n++) {
          const o = vertices[n]! * 3
          for (let k = n * 4; k < n * 4 + 4; k++) {
            const i = on[k]!
            const w = weights[k]! * much[n]!
            if (w === 0) continue
            const q = i * 9
            const a = base[o]! - goal[i * 3]!
            const b = base[o + 1]! - goal[i * 3 + 1]!
            const c = base[o + 2]! - goal[i * 3 + 2]!
            way[o] = way[o]! + w * (moved[i * 3]! + turns[q]! * a + turns[q + 1]! * b + turns[q + 2]! * c)
            way[o + 1] = way[o + 1]! + w * (moved[i * 3 + 1]! + turns[q + 3]! * a + turns[q + 4]! * b + turns[q + 5]! * c)
            way[o + 2] = way[o + 2]! + w * (moved[i * 3 + 2]! + turns[q + 6]! * a + turns[q + 7]! * b + turns[q + 8]! * c)
          }
        }
      }
      gone[mesh] = way
      if (way) {
        for (let o = 0; o < points.length; o++) points[o] = points[o]! + way[o]!
      }
    }
  }
}

/**
 * Whether a piece is tied there: to what is no cloth and much smaller than itself, and sewn on over less than it hangs
 * down. On a belt it would hang as from her waist.
 */
function tiedTo(knot: Mesh | undefined, own: Mesh, { across, rows, rest }: Laid): boolean {
  const hang = knot?.part.hang
  if (!knot || Array.isArray(hang) || hang?.free) return false
  const size = ({ drawn }: Mesh) => {
    let [left, right, low, high] = [Infinity, -Infinity, Infinity, -Infinity]
    for (let o = 0; o < drawn.length; o += 3) [left, right, low, high] = [Math.min(left, drawn[o]!), Math.max(right, drawn[o]!), Math.min(low, drawn[o + 1]!), Math.max(high, drawn[o + 1]!)]
    return (right - left) * (high - low)
  }
  return size(knot) < size(own) / 2 && apartBy(rest, 0, across - 1) < apartBy([...middleOf(rest, across), ...middleOf(rest.subarray((rows - 1) * across * 3), across)], 0, 1)
}

function apartBy(p: ArrayLike<number>, i: number, j: number): number {
  const [x, y, z] = [p[i * 3]! - p[j * 3]!, p[i * 3 + 1]! - p[j * 3 + 1]!, p[i * 3 + 2]! - p[j * 3 + 2]!]
  return Math.sqrt(x * x + y * y + z * z)
}

/** The middle of its first `to` points. */
function middleOf(p: ArrayLike<number>, to: number): [number, number, number] {
  const sum: [number, number, number] = [0, 0, 0]
  for (let o = 0; o < to * 3; o += 3) {
    for (let z = 0; z < 3; z++) sum[z] = sum[z]! + p[o + z]!
  }
  return [sum[0] / to, sum[1] / to, sum[2] / to]
}

/** Where a net is tied, and from there to its middle. */
function heart(p: ArrayLike<number>, { across, rows }: { across: number, rows: number }): [[number, number, number], [number, number, number]] {
  const [at, all] = [middleOf(p, across), middleOf(p, across * rows)]
  return [at, [all[0] - at[0], all[1] - at[1], all[2] - at[2]]]
}

/** How far it goes from where it is tied, as seen. */
function reachOf({ across, rows, rest }: { across: number, rows: number, rest: ArrayLike<number> }): number {
  const [x, y] = middleOf(rest, across)
  let far = 0
  for (let i = 0; i < across * rows; i++) far = Math.max(far, (rest[i * 3]! - x) * (rest[i * 3]! - x) + (rest[i * 3 + 1]! - y) * (rest[i * 3 + 1]! - y))
  return Math.sqrt(far)
}

function knotOf(net: ClothNet, { of, stands, feels }: Fabric): Knotted {
  const [, to] = heart(net.rest, net)
  return new Knotted([to[0], to[1]], reachOf(net) / net.metre, net.metre, of!, stands ?? STANDS, feels ?? LIVELY.bow)
}

const column = (p: ArrayLike<number>, z: number) => Array.from({ length: p.length / 3 }, (_, i) => p[i * 3 + z]!)

function between3({ before, now, at, out, across, rows, closed, way }: Under, share: number): void {
  for (let o = 0; o < at.length; o++) at[o] = before[o]! + (now[o]! - before[o]!) * share
  outOf(at, across, rows, closed, out)
  if (way < 0) {
    for (let o = 0; o < out.length; o++) out[o] = -out[o]!
  }
}

function meets(rest: Float32Array, box: readonly (readonly [number, number])[]): boolean {
  return box.every(([low, high], z) => {
    const all = column(rest, z)
    return Math.max(...all) > low && Math.min(...all) < high
  })
}

/** The vertex drawn nearest to a place of the drawing, on what one sees of it from before, or on the back. */
function nearest(drawn: Float32Array, x: number, y: number, back = false): number {
  let [least, best] = [Infinity, 0]
  for (let o = 0; o < drawn.length; o += 3) {
    if (drawn[o + 2]! > 0.5 !== back) continue
    const far = (drawn[o]! - x) ** 2 + (drawn[o + 1]! - y) ** 2
    if (far < least) [least, best] = [far, o / 3]
  }
  return best
}

function middle(points: Float32Array, of: readonly number[]): [number, number, number] {
  return [0, 1, 2].map(z => of.reduce((sum, v) => sum + points[v * 3 + z]! / of.length, 0)) as [number, number, number]
}

/** Where on `to` each of `count` vertices is sewn: at one place, or each where it lies. */
function sewnAt(to: Float32Array, one: [number, number, number][] | null, count: number, own?: Float32Array): Uint32Array {
  const at = (x: number, y: number, z: number) => {
    let [least, best] = [Infinity, 0]
    for (let o = 0; o < to.length; o += 3) {
      const far = (to[o]! - x) ** 2 + (to[o + 1]! - y) ** 2 + (to[o + 2]! - z) ** 2
      if (far < least) [least, best] = [far, o]
    }
    return best
  }
  return one ? new Uint32Array(count).fill(at(...one[0]!)) : Uint32Array.from({ length: count }, (_, v) => at(own![v * 3]!, own![v * 3 + 1]!, own![v * 3 + 2]!))
}

/** A net laid over a mesh: three to a point; which of the mesh goes with it; and whether both its sides are sewn to what is behind her. */
interface Laid { across: number, rows: number, rest: Float32Array, front: number[], sides: boolean, closed?: boolean, /** Of one that goes round her, and all of whose mesh goes with it. */ told?: Place[], /** What it is sewn to. */ to?: string }

const front = ({ drawn }: Mesh) => Array.from({ length: drawn.length / 3 }, (_, v) => v).filter(v => drawn[v * 3 + 2]! <= 0.5)

/** How far before her the mesh is at a place of its own. */
function depthAt(points: Float32Array, of: readonly number[], x: number, y: number): number {
  const near: [number, number][] = []
  for (const v of of) {
    const far = (points[v * 3]! - x) ** 2 + (points[v * 3 + 1]! - y) ** 2
    if (near.length === NEXT && far >= near[NEXT - 1]![0]) continue
    let i = near.length
    while (i > 0 && near[i - 1]![0] > far) i--
    near.splice(i, 0, [far, v])
    near.length = Math.min(near.length, NEXT)
  }
  let [all, sum] = [0, 0]
  for (const [far, v] of near) {
    all += 1 / (far + 1)
    sum += points[v * 3 + 2]! / (far + 1)
  }
  return sum / all
}

function smoothed(line: number[], times: number) {
  for (; times > 0; times--) line = line.map((v, i) => (line[Math.max(0, i - 1)]! + 2 * v + line[Math.min(line.length - 1, i + 1)]!) / 4)
  return line
}

/** The net of a piece that goes one way from where it is sewn on, as a ribbon does; or, without a way, down from the height `from`. */
function strip(mesh: Mesh, at: readonly number[], down: [number, number] | null, from: number, cell: number): Laid | null {
  const { points: p } = mesh
  const of = front(mesh)
  const root = middle(p, at)
  const way: [number, number] = down ? [p[down[1] * 3]! - p[down[0] * 3]!, p[down[1] * 3 + 1]! - p[down[0] * 3 + 1]!] : [0, -1]
  const l = Math.hypot(...way)
  const [dx, dy] = [way[0] / l, way[1] / l]
  const t = (v: number) => (p[v * 3]! - root[0]) * dx + (p[v * 3 + 1]! - root[1]) * dy
  const s = (v: number) => (p[v * 3]! - root[0]) * -dy + (p[v * 3 + 1]! - root[1]) * dx
  const first = down ? Math.max(...at.map(t)) : root[1] - from
  const loose = of.filter(v => t(v) >= first)
  if (loose.length < NEXT) return null
  const long = Math.max(...loose.map(t)) - first
  if (long < ROWS[0] * cell / 2) return null
  // Its sides, at so many places down.
  const many = Math.max(4, Math.round(long / cell))
  const each = long / many
  let [left, right]: [number[], number[]] = [[], []]
  for (let k = 0; k <= many; k++) {
    const here = loose.filter(v => Math.abs(t(v) - first - k * each) <= Math.max(each, cell) * 0.75).map(s)
    left.push(here.length ? Math.min(...here) : left[k - 1]!)
    right.push(here.length ? Math.max(...here) : right[k - 1]!)
  }
  const widest = Math.max(...left.map((a, k) => right[k]! - a))
  for (let k = 0; k <= many; k++) {
    const less = LEAST * widest - (right[k]! - left[k]!)
    if (less > 0) [left[k], right[k]] = [left[k]! - less / 2, right[k]! + less / 2]
  }
  ;[left, right] = [smoothed(left, 4), smoothed(right, 4)]
  const across = clamp(Math.round(widest / cell) + 1, ...ACROSS)
  const rows = clamp(Math.round(long / cell) + 1, ...ROWS)
  const side = (line: number[], down: number) => {
    const k = clamp(down / each, 0, many - 1e-9)
    return line[Math.floor(k)]! * (1 - k % 1) + line[Math.floor(k) + 1]! * (k % 1)
  }
  const ends = Array.from<number>({ length: across }).fill(LEAST * long)
  for (const v of loose) {
    const d = t(v) - first
    const [a, b] = [side(left, d), side(right, d)]
    const c = clamp((s(v) - a) / (b - a), 0, 1) * (across - 1)
    for (const n of [Math.floor(c), Math.ceil(c)]) ends[n] = Math.max(ends[n]!, d)
  }
  const even = smoothed(ends, 1)
  const rest = new Float32Array(across * rows * 3)
  for (let i = 0; i < across * rows; i++) {
    const c = i % across
    const d = even[c]! * Math.floor(i / across) / (rows - 1)
    const a = side(left, d) + (side(right, d) - side(left, d)) * c / (across - 1)
    const x = root[0] + (first + d) * dx - a * dy
    const y = root[1] + (first + d) * dy + a * dx
    rest.set([x, y, depthAt(p, of, x, y)], i * 3)
  }
  return { across, rows, rest, front: loose, sides: !down }
}

/** The net of a piece sewn on along one line and free along another, as a collar is: from the one straight to the other. */
function between(mesh: Mesh, at: readonly number[], free: readonly number[], cell: number): Laid | null {
  const { points: p } = mesh
  const of = front(mesh)
  const line = (of: readonly number[]) => {
    const all = [0, 1].map(z => smoothed(of.map(v => p[v * 3 + z]!), 3))
    return of.map((_, i) => [all[0]![i]!, all[1]![i]!] as const)
  }
  const long = (line: (readonly [number, number])[]) => line.map((q, i) => i ? Math.hypot(q[0] - line[i - 1]![0], q[1] - line[i - 1]![1]) : 0).reduce<number[]>((all, l) => [...all, (all.at(-1) ?? 0) + l], [])
  const along = (line: (readonly [number, number])[], far: number[], l: number) => {
    let i = 0
    while (i < line.length - 2 && far[i + 1]! < l) i++
    const u = clamp((l - far[i]!) / (far[i + 1]! - far[i]! || 1), 0, 1)
    return [line[i]![0] + (line[i + 1]![0] - line[i]![0]) * u, line[i]![1] + (line[i + 1]![1] - line[i]![1]) * u] as const
  }
  const [sewn, loose] = [line(at), line(free)]
  const [farSewn, farLoose] = [long(sewn), long(loose)]
  const by = (q: readonly [number, number]) => sewn.reduce((best, r, i) => Math.hypot(r[0] - q[0], r[1] - q[1]) < Math.hypot(sewn[best]![0] - q[0], sewn[best]![1] - q[1]) ? i : best, 0)
  const [from, to] = [farSewn[by(loose[0]!)]!, farSewn[by(loose.at(-1)!)]!]
  const across = clamp(Math.round(farLoose.at(-1)! / cell) + 1, ...ACROSS)
  const threads = Array.from({ length: across }, (_, c) => [along(sewn, farSewn, from + (to - from) * c / (across - 1)), along(loose, farLoose, farLoose.at(-1)! * c / (across - 1))] as const)
  // Its corners are far narrower: as many rows as its middle bears.
  const deep = threads.reduce((sum, [a, b]) => sum + Math.hypot(b[0] - a[0], b[1] - a[1]) / across, 0)
  const rows = clamp(Math.round(deep / cell) + 1, ...ROWS)
  const rest = new Float32Array(across * rows * 3)
  for (let i = 0; i < across * rows; i++) {
    const [a, b] = threads[i % across]!
    const u = Math.floor(i / across) / (rows - 1)
    const [x, y] = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u]
    rest.set([x, y, depthAt(p, of, x, y)], i * 3)
  }
  return { across, rows, rest, front: of, sides: false }
}

/** The net of a piece sewn on along a line that goes round behind her, and free along another: all of its mesh is of it. */
function field({ points, triangles }: Mesh, at: readonly number[], free: readonly number[], cell: number): Laid | null {
  const found = fieldOf({ points, triangles }, at, free, cell, ROUND_MOST)
  if (!found) return null
  const { across, rows, closed, rest, along, down } = found
  const told = Array.from(along, (c, v): Place => {
    const r = down[v]!
    const [column, row] = [clamp(Math.floor(c), 0, closed ? across - 1 : across - 2), clamp(Math.floor(r), 0, rows - 2)]
    return { v, cell: row * across + column, u: clamp(c - column, 0, 1), w: clamp(r - row, 0, 1), c, r, off: 0 }
  })
  return { across, rows, closed, rest, front: told.map(({ v }) => v), sides: false, told }
}

/** Which way is out of a net that goes round her: away from the middle of where it is sewn on. */
function outward({ across, rows, rest, closed = false }: Laid): number {
  const at = Float64Array.from(rest)
  const out = new Float64Array(rest.length)
  outOf(at, across, rows, closed, out)
  const [x, z] = [0, 2].map(o => column(rest.subarray(0, across * 3), o).reduce((a, b) => a + b, 0) / across) as [number, number]
  let sum = 0
  for (let o = 0; o < out.length; o += 3) sum += out[o]! * (at[o]! - x) + out[o + 2]! * (at[o + 2]! - z)
  return sum < 0 ? -1 : 1
}

/** The vertex each column of a net that goes round her is sewn on by; and for each vertex the place its own column is. */
function rootsOf({ across, rest }: Laid, points: Float32Array): Uint32Array {
  return Uint32Array.from(sewnAt(points, null, across, rest), o => o / 3)
}

/** What each column of a net goes with, of what it is sewn to. */
function ridden({ across, rest }: Laid, to: Float32Array, mesh: number): Rides {
  const each = Uint32Array.from({ length: across }, (_, c) => c)
  return { mesh, seats: new Seats(to, rest.subarray(0, across * 3)), first: each, second: each, share: new Float32Array(across), much: new Float32Array(across).fill(1) }
}

/** The same for the vertices that go with that net: between two of its columns, but where there is no net as the nearest that has. */
function borne({ mesh, seats }: Rides, told: readonly Place[], count: number, { across, closed }: Laid): Rides {
  const [first, second, share] = [new Uint32Array(count), new Uint32Array(count), new Float32Array(count)]
  const [middle] = [Math.floor(across / 2)]
  first.fill(middle)
  second.fill(middle)
  for (const { v, c } of told) {
    const at = closed ? c : clamp(c, 0, across - 1)
    first[v] = Math.min(Math.floor(at), across - 1)
    second[v] = first[v]! + 1 < across ? first[v]! + 1 : closed ? 0 : first[v]!
    share[v] = at - first[v]!
  }
  return { mesh, seats, first, second, share, much: new Float32Array(count).fill(1) }
}

/** How much of the way from one place to another a vertex is, in the drawing. */
function towards(p: Float32Array, v: number, a: readonly number[], b: readonly number[]): number {
  const far = (b[0]! - a[0]!) ** 2 + (b[1]! - a[1]!) ** 2 || 1
  return clamp(((p[v * 3]! - a[0]!) * (b[0]! - a[0]!) + (p[v * 3 + 1]! - a[1]!) * (b[1]! - a[1]!)) / far, 0, 1)
}

function rooted({ across, rest, told, closed }: Laid, points: Float32Array): Float32Array {
  const own = new Float32Array(points.length)
  for (const { v, c } of told!) {
    const [from, u] = [clamp(Math.floor(c), 0, across - 1), c - Math.floor(c)]
    const to = from + 1 < across ? from + 1 : closed ? 0 : from
    for (let z = 0; z < 3; z++) own[v * 3 + z] = rest[from * 3 + z]! * (1 - u) + rest[to * 3 + z]! * u
  }
  return own
}

/** Where on a net a vertex drawn over it is: in the cell from the point `cell` on, `u` along and `w` down it; and how far it is out of the net. */
interface Place { v: number, cell: number, u: number, w: number, c: number, r: number, off: number }

function placed({ across, rows, rest, front }: Laid, p: Float32Array): Place[] {
  return front.map((v) => {
    // The cell it lies in, or is least far from; and where in that.
    let [least, cell, u, w] = [Infinity, 0, 0, 0]
    for (let r = 0; r + 1 < rows; r++) {
      for (let c = 0; c + 1 < across; c++) {
        const i = r * across + c
        const [a, b, d, e] = [i, i + 1, i + across, i + across + 1].map(j => [rest[j * 3]!, rest[j * 3 + 1]!] as const) as [readonly [number, number], readonly [number, number], readonly [number, number], readonly [number, number]]
        let [s, t] = [0.5, 0.5]
        for (let n = 0; n < 6; n++) {
          const at = [0, 1].map(z => a[z]! * (1 - s) * (1 - t) + b[z]! * s * (1 - t) + d[z]! * (1 - s) * t + e[z]! * s * t - p[v * 3 + z]!) as [number, number]
          const du = [0, 1].map(z => (b[z]! - a[z]!) * (1 - t) + (e[z]! - d[z]!) * t) as [number, number]
          const dv = [0, 1].map(z => (d[z]! - a[z]!) * (1 - s) + (e[z]! - b[z]!) * s) as [number, number]
          const all = du[0] * dv[1] - du[1] * dv[0]
          if (Math.abs(all) < 1e-9) break
          s = clamp(s - (at[0] * dv[1] - at[1] * dv[0]) / all, -9, 10)
          t = clamp(t - (du[0] * at[1] - du[1] * at[0]) / all, -9, 10)
        }
        const [x, y] = [clamp(s, 0, 1), clamp(t, 0, 1)]
        const off = Math.hypot(...[0, 1].map(z => a[z]! * (1 - x) * (1 - y) + b[z]! * x * (1 - y) + d[z]! * (1 - x) * y + e[z]! * x * y - p[v * 3 + z]!))
        if (off < least) [least, cell, u, w] = [off, i, s, t]
      }
    }
    return { v, cell, u, w, c: cell % across + u, r: Math.floor(cell / across) + w, off: least }
  })
}

/** What of a mesh goes with a net laid over it, told by where on that it is: four points of that for each vertex, and how much of the way it goes. */
function skin({ across, rows, rest, sides, closed, told: whole }: Laid, { points: p, triangles, drawn }: Mesh, told: readonly Place[]): Pick<Net, 'vertices' | 'on' | 'weights' | 'much'> {
  const [vertices, on, weights, much] = [[], [], [], []] as [number[], number[], number[], number[]]
  // From what of it is held on: that far along the mesh.
  const cell = Math.sqrt(area(rest, across, rows) / ((across - 1) * (rows - 1)))
  const far = new Float64Array(p.length / 3).fill(Infinity)
  if (!whole) {
    for (let v = 0; v < far.length; v++) {
      if (drawn[v * 3 + 2]! > 0.5) far[v] = 0
    }
  }
  for (const { v, c } of whole ? [] : told) {
    if (c < -2 || c > across + 1 || (sides && (c < 0.25 || c > across - 1.25))) far[v] = 0
  }
  for (let on = true; on;) {
    on = false
    for (let t = 0; t < triangles.length; t++) {
      const [v, w] = [triangles[t]!, triangles[t % 3 === 2 ? t - 2 : t + 1]!]
      const l = Math.hypot(p[v * 3]! - p[w * 3]!, p[v * 3 + 1]! - p[w * 3 + 1]!, p[v * 3 + 2]! - p[w * 3 + 2]!)
      if (far[v]! + l < far[w]!) [far[w], on] = [far[v]! + l, true]
      else if (far[w]! + l < far[v]!) [far[v], on] = [far[w]! + l, true]
    }
  }
  for (const { v, cell: at, u, w, r } of told) {
    const share = smoothstep(0, FADES * cell, far[v]!)
    if (r < 0 || share <= 0) continue
    // Out of all of them it goes on as the nearest place of the net is turned.
    const [s, t] = [clamp(u, 0, 1), clamp(w, 0, 1)]
    vertices.push(v)
    much.push(share)
    const next = closed && (at + 1) % across === 0 ? at + 1 - across : at + 1
    on.push(at, next, at + across, next + across)
    weights.push((1 - s) * (1 - t), s * (1 - t), (1 - s) * t, s * t)
  }
  return { vertices: Uint32Array.from(vertices), on: Uint32Array.from(on), weights: Float64Array.from(weights), much: Float64Array.from(much) }
}

function area(rest: Float32Array, across: number, rows: number): number {
  let sum = 0
  for (let i = 0; i < across * (rows - 1); i++) {
    if ((i + 1) % across === 0) continue
    const [a, b, c] = [i * 3, i * 3 + 3, (i + across) * 3]
    const [x, y, z, u, v, w] = [rest[b]! - rest[a]!, rest[b + 1]! - rest[a + 1]!, rest[b + 2]! - rest[a + 2]!, rest[c]! - rest[a]!, rest[c + 1]! - rest[a + 1]!, rest[c + 2]! - rest[a + 2]!]
    sum += Math.sqrt((y * w - z * v) ** 2 + (z * u - x * w) ** 2 + (x * v - y * u) ** 2)
  }
  return sum
}
