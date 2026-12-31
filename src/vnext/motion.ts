// A figure's surfaces in a pose: where every vertex is and how it faces the light. This is the processor's half of a
// frame; renderer.ts draws what it leaves in `surfaces`, and has the card carry what the trunk alone carries.

import type { ArmReach, ResolvedArm } from './arm'
import type { Fabric } from './cloth'
import type { VnextHang, VnextManifest, VnextOrnament, VnextPart, VnextSide } from './format'
import type { Hem } from './hungcoat'
import type { Mesh } from './hungpieces'
import type { Hips, LegLine, LegPose } from './legs'
import type { VnextHand, VnextSurface } from './load'
import type { Affine, Vec3 } from './math'
import type { Beside } from './mesh'
import type { HeadHold } from './neck'
import type { OrnamentShown } from './ornament'
import type { VnextArmPose, VnextPose } from './pose'
import type { Sewn } from './sewn'
import type { Anchor } from './strand'
import type { Rows } from './trunk'
import type { ArmGirth, RestArm } from './worn'
import { ArmBones, armPlacement, armReach, forearmWay, resolveArm } from './arm'
import { CharmMotion, metreOf } from './charm'
import { PLEATED } from './cloth'
import { ClothClock, TICK } from './clothclock'
import { OverSkirt } from './coat'
import { CoatInside } from './coatinside'
import { CoatSide } from './coatside'
import { Dangle, drawnAt, EARTH } from './dangle'
import { isLow, isOnArm } from './format'
import { coatIn, madeOf } from './garment'
import { HandRig } from './hand'
import { HungCoat, KNITTED } from './hungcoat'
import { HungPieces } from './hungpieces'
import { LegsMotion, place as placed, ringHeights, RoundLeg } from './legs'
import { Broadly, lightFor, pixelsToMm, takesOf } from './lit'
import { liftOver } from './lockover'
import { MakesWay } from './makesway'
import { cross, DEG, dot, inOrder, minus, mix, rotation, shorterWay, smoothstep, transform, turnAffine, turnAngle, unit } from './math'
import { besides, evenNormals, facingLight, inflate, LIGHT, lightOn, normals } from './mesh'
import { OrnamentMotion, stiffly } from './ornament'
import { easeVnextPose, standingPose } from './pose'
import { sewOn } from './sewn'
import { SkirtMotion, WIND } from './skirt'
import { KNITTED_SLEEVE } from './sleeve'
import { endsOf, intoOpen } from './sleevenet'
import { hasCuff, pairedCuffs, SleeveOnArm } from './sleeveonarm'
import { STEP, StrandMotion } from './strand'
import { raisedNeck } from './throat'
import { isTrinket, Trinkets } from './trinkets'
import { TrunkMotion } from './trunk'
import { OF_LEGS, TurnedPicture } from './turnedpicture'
import { restArm, ringGirth, WornOnArm } from './worn'

/** An arm, and a charm, are carried by the trunk as at these levels, whatever their own height. */
const ARM_LEVEL = 560
const CHARM_LEVEL = 540
/**
 * How far the modelled hand is filled out to what is painted on it; what is wound round it lies over it. With 0.8 the
 * fingers come out as broad as they are drawn: for one figure that is measured, for two read by eye off large pictures
 * (their fingers are bent otherwise than drawn). By the size of the hand it would be 0.76 to 0.88 for these three, too
 * near to one another to found a rule on: one much larger or smaller may ask for one.
 */
/** A height on the shared hand that is all past the wrist's bend. */
const PALM = 60
/** How far what is held faces the light where it is as bright as it was painted. */
const HELD_LIT = 0.9
const HAND_SWELL = 0.8
/** So many times over its normals are evened out, where it is painted by its shape. */
const HAND_EVEN = 4
/** How much a lifted wrist is drawn in, and from where on the shared arm, all of it from where to where, and to where. */
const WAIST = 0.25
const WAIST_AT = [-85, -22, 6, 74] as const
const PALM_SWELL = 7
/** On the shared arm: from where on, and how far short of the cuff, a lifted arm goes along the middle of its sleeve; and how thin it is there. */
const SLEEVE_FROM = [-840, -720] as const
const SLEEVE_TO = [150, 50] as const
const THIN_INSIDE = 0.7
/** A sleeve that begins within so much of the top of the arm covers the shoulder too, and there it does so all the way up. */
const COVERS = 60
const SHOULDER_FROM = [-1000, -900] as const
/** On the shared arm: the forearm's rings the hand takes its girth from, where the arm ends under the hand, and from where to where the hand comes to its own girth. */
const WRIST_FROM = -90
const ARM_ENDS = 2
/** And where it does with a sleeve down over it: inside the cuff, just below where the hand's root begins. Two skins over one another where a lifted cuff bares the wrist would each show an outline here and there. */
const ARM_CUT = -46
const OWN_FROM = [-8, 92] as const
/** As long as the arm lies over it, the hand's root is this much slighter: of two skins as wide, now one's outline would show and now the other's. */
const UNDER_ARM = 3
/** For how many ticks a sleeve put on a lifted arm goes up with it and comes to hang. */
const PUT_ON = 90
/** And this share of that on the way up: as fast as one lifts an arm. Slower, a wide sleeve may stay hung over the elbow in two bags. */
const PUT_ON_UP = { told: 0.4, measured: 0.25 } as const
/** How finely the arm's girth is read, round. */
const ANGLES = 72
/** Where the viewer is, and up. */
const TO_VIEWER = [0, 0, 1] as const
const UPWARD = [0, 1, 0] as const
/** Fingers hold what cloth is no further from between their tips than this, in metres. */
const GRASP = 0.03

/** How the arm was drawn, for telling how its light has changed: hanging, the fingers easy. */
const DRAWN_FINGERS = [[16, 24, 12, -1], [22, 28, 14, -5], [27, 32, 16, -11], [31, 32, 16, -20], [12, 10, 14, 22, 0, 0]]

/** How far each vertex faces the viewer, and up, now and as drawn, and whether anything is made of that; what is not told stays as drawn. */
export interface Ways { toward: Float32Array, up: Float32Array, restToward: Float32Array, restUp: Float32Array, broadly: Broadly | null, tell: [boolean, boolean] }

/**
 * A surface as posed. The arrays are the same ones each frame. Under a painted head those of the figure's own head and
 * back hair, which are not drawn then, stay as they were last without one.
 */
export interface PosedSurface {
  readonly surface: VnextSurface
  /** Three to a vertex, in figure space: y up, z toward the viewer. */
  readonly points: Float32Array
  /** Of one the package tells an edge of: its points as she stands drawn. */
  readonly asDrawn?: Float32Array
  triangles: Uint16Array
  /** How far each vertex faces the light, now and as drawn. */
  readonly light: Float32Array
  /** For one of the legs how far its sides are to be painted anew, 0…1: it has turned from how it was drawn. */
  readonly away: number
  readonly restLight: Float32Array
  /** Of a garment the package tells the light of. */
  readonly ways?: Ways
  /** Of an arm, how often that has come to be otherwise: it is that of what was drawn where each vertex lies now. */
  readonly relit?: number
  /** Of cloth, how far it has fallen into folds of its own, 0…1: by so much more those tell. */
  readonly folds?: number
  /** Of a sleeve that is cloth, how far it has gone round the arm beyond where the arm alone has it, in degrees. */
  readonly slewed?: number
  /** Of a sleeve that is cloth, or a coat whose panels are, from which height of the drawing down one can see its inside. */
  readonly hollow?: number
  /** Of an open sleeve that is cloth, whether the cloth round each vertex shows its outside, more than nothing, or its inside. */
  readonly shows?: Float32Array
  /** Of a sleeve beside a coat of cloth, 1 where it is behind the front of that, and within its edge. */
  readonly behind?: Float32Array
  /** Of a coat whose panels are cloth, what of it is seen from within. */
  readonly inside?: CoatInside
  /** The way the mesh is wound: 1, or −1 for one whose triangles show their backs. */
  readonly facing: number
  /**
   * For one the card carries with the trunk: each vertex's normal as drawn, pointing out. Its `points` stay as
   * drawn then, and its `light` is not filled in.
   */
  readonly restNormal?: Float32Array
  /** Of a hand painted by its shape: each vertex's normal now, pointing out. */
  readonly handNormal?: Float32Array
  /** Of an ornament on the head. Its `points` are as the viewer sees them, with the whole figure's turn done; one that is not shown has them as they were last. */
  readonly ornament?: OrnamentShown
}

/** What is loose, as it was in a frame: enough to draw that frame again. */
export interface LooseState {
  strands: number[][]
  charms: [number, number][]
  /** The net of a skirt, on a figure that has one. */
  skirt?: number[]
  /** What swings on the head, on a figure that has any; empty for one that hung nowhere, since a painted head shows its own. */
  ornaments?: number[][]
  /** Which picture of each leg and foot is painted, and how far it has come to be (turnedpicture.ts), on a figure that has any. */
  turned?: number[][]
}

interface Moving extends PosedSurface {
  asDrawn?: Float32Array
  ways?: Ways
  restNormal?: Float32Array
  handNormal?: Float32Array
  part: VnextPart
  /** Of a leg or a foot. */
  turned?: TurnedPicture
  facing: number
  headShare?: Float32Array
  /** Of what the trunk alone carries. */
  rows?: Rows
  /** The skin with its neck gone on up behind the jaw. */
  raised?: Float32Array
  worn?: WornOnArm
  relit?: number
  /** Of an arm: how far each vertex faced the light as drawn. */
  drawnLight?: Float32Array
  /** A sleeve that is cloth. */
  tube?: SleeveOnArm
  strand?: StrandMotion
  /** Of a strand on an arm: where it is sewn to what is worn there. */
  sewn?: Sewn
  charm?: CharmMotion
  /** Of an ornament with no pin, that hangs on what she wears. */
  dangle?: Dangle
  ornament?: OrnamentMotion
  away: number
  folds?: number
  slewed?: number
  hollow?: number
  shows?: Float32Array
  inside?: CoatInside
  behind?: Float32Array
  /** Round a leg; a skirt; a coat over one. */
  round?: RoundLeg
  skirt?: SkirtMotion
  over?: OverSkirt
  /** The loose panels of that coat, if they are cloth. */
  hung?: HungCoat
  /** Whether sleeves that are cloth hang against that. */
  tubed?: boolean
  /** Neither its points nor its light have changed since the last frame. */
  still?: boolean
  /** What goes with an arm, in the shared arm's space, and the arm it was last posed on. */
  onArm?: Float32Array
  /** Its normals there. */
  armNormal?: Float32Array
  posedOn?: PosedArm
  /** The arm those normals are of, on a sleeve that is cloth. */
  lit?: PosedArm
}

/** The legs in a pose, and what of it they were worked out for. */
interface PosedLegs { asked: number[], hips: Hips, legs: [LegPose, LegPose], lines: [LegLine, LegLine], away: number, turnedLegs: [number, number], turnedFeet: [number, number] }

export interface PosedArm { asked: VnextArmPose, pose: ResolvedArm, worn: ArmBones, hand: ArmBones, skin: ArmBones }

/** What hangs as cloth (cloth.ts), and of which. A coat needs a skirt of cloth to lie on, and how far down each garment is drawn, by its name: `hems`, or else the package's own. */
export interface VnextCloth { skirt?: Fabric, coat?: Fabric, sleeve?: Fabric, hems?: Readonly<Record<string, Hem>> }
export const ALL_CLOTH: VnextCloth = { skirt: PLEATED, coat: KNITTED, sleeve: KNITTED_SLEEVE }

export class FigureMotion {
  readonly surfaces: readonly PosedSurface[]
  /** How far each arm still hangs as drawn, 1…0. */
  readonly near: [number, number] = [1, 1]
  /** How far each forearm comes toward the viewer from its elbow, -1…1. */
  readonly ahead: [number, number] = [0, 0]
  /** The same for how each hand is shaded. */
  readonly shades: [number, number] = [1, 1]
  /** How far the body and the head have turned from how they were drawn, in degrees, the head's own turn told less. */
  turned = 0
  /** How far the pose asks a painted head to nod, in degrees: it shows more of the neck then, or its sides as they were not drawn. */
  nodded = 0
  private readonly moving: Moving[]
  /** What carries the trunk and the head, as in the pose last placed. */
  readonly trunk: TrunkMotion
  private readonly rig: HandRig
  private besideOnHand?: Beside
  private underHead = false
  private readonly legs: LegsMotion | null = null
  private side: CoatSide | null = null
  /** What small things hang on the garments of the trunk. */
  private pieces: HungPieces | null = null
  /** What lies on a sleeve, or hangs there by one place. */
  private trinkets?: Trinkets
  private readonly isCoat: (part: VnextPart) => boolean
  /** When what is cloth goes on, and the pose of the frame before. */
  private clock: ClothClock | null = null
  private posed: Readonly<VnextPose> | null = null
  private low: PosedLegs | null = null
  private readonly bent: Float32Array
  private readonly normal: Float32Array
  private readonly placement: [Affine, Affine]
  private readonly arms: [PosedArm?, PosedArm?] = []
  private readonly way: [MakesWay?, MakesWay?] = []
  /** The heights on the shared arm that what is worn on one, and the hand, reach from and to. */
  private readonly wornReach: [number, number]
  /** How thick each arm is, that its elbow is made from. */
  private readonly skins: ArmReach[]
  private readonly handReach: [number, number]

  /** With `onCard`, what the trunk alone carries is left to the card (renderer.ts); without, all of it is worked out here. */
  constructor(private readonly manifest: VnextManifest, surfaces: readonly VnextSurface[], private readonly hand: Omit<VnextHand, 'front' | 'back'>, onCard = false, cloth?: VnextCloth) {
    this.isCoat = coatIn(manifest.parts)
    this.trunk = new TrunkMotion(manifest)
    const face = surfaces.find(s => s.part.role === 'head')
    if (face) this.trunk.setFace(face.positions)
    this.rig = new HandRig(hand, manifest.arms.some(({ hand: { paint } }) => paint))
    this.bent = new Float32Array(hand.positions.length)
    this.placement = [armPlacement(manifest, 0), armPlacement(manifest, 1)]

    this.wornReach = heights(surfaces.filter(s => isOnArm(s.part.role) && s.part.role !== 'held').map(s => s.positions))
    this.handReach = heights([hand.positions])
    this.skins = ([0, 1] as const).map((side) => {
      const skin = surfaces.find(s => s.part.role === 'arm' && s.part.side === side)!
      return armReach(skin.positions, skin.part.ring!)
    })

    const drawn = standingPose()
    drawn.left.fingers = drawn.right.fingers = DRAWN_FINGERS
    const rest = ([0, 1] as const).map(side => restArm(this.armIn(drawn, side).worn)) as [RestArm, RestArm]
    const girths = ([0, 1] as const).map((side) => {
      const skin = surfaces.find(s => s.part.role === 'arm' && s.part.side === side)!
      return ringGirth(skin.positions, skin.part.ring!)
    }) as [ArmGirth, ArmGirth]

    const round = ([0, 1] as const).map(side => surfaces.find(s => s.part.role === 'leg' && s.part.side === side))
    if (manifest.legs) this.legs = new LegsMotion(manifest, round.map(s => ringHeights(s!.positions, s!.part.ring!)) as [number[], number[]])
    const skirt = surfaces.find(s => s.part.role === 'skirt')

    let most = hand.positions.length
    this.moving = surfaces.map((surface) => {
      const { part, positions } = surface
      const size = part.role === 'hand' ? hand.positions.length : surface.drawn.length
      most = Math.max(most, size)
      const moving: Moving = {
        part,
        surface,
        points: new Float32Array(size),
        triangles: part.role === 'hand' ? hand.triangles : part.role === 'arm' ? upTo(surface, this.armEnds(surfaces, part.side!)) : surface.triangles,
        light: new Float32Array(size / 3),
        restLight: new Float32Array(size / 3),
        facing: 1,
        away: 0,
      }
      if (part.role === 'hand' && manifest.arms[part.side!].hand.paint) moving.handNormal = new Float32Array(size)
      if (part.role === 'body') moving.headShare = this.headShares(positions, 'neck')
      else if (part.role === 'backHair') moving.headShare = this.headShares(positions, 'hair')
      else if (part.role === 'strand') moving.strand = new StrandMotion(manifest, part, this.trunk)
      else if (part.role === 'charm' && !part.hang) moving.charm = new CharmMotion(manifest, part.pin!, positions, part.from && (part.pin![0] < this.legs!.bones[part.side!].ankle[0] ? -1 : 1), part.lively)
      else if (part.role === 'ornament') moving.ornament = new OrnamentMotion(part.ornament!, surface, moving.restLight, !!manifest.garmentsOnTrial)
      else if (part.role === 'arm' || part.role === 'band' || part.role === 'sleeve' || part.role === 'cape') moving.worn = new WornOnArm(manifest, part, positions, surface.drawn, rest[part.side!], girths[part.side!])
      if (part.role === 'leg' || part.role === 'foot' || part.once && (part.role === 'onLeg' || part.role === 'onFoot')) moving.turned = new TurnedPicture(OF_LEGS)
      if (part.role === 'leg' || part.role === 'onLeg') moving.round = new RoundLeg(this.legs!, part.side!, positions, part.ring!)
      else if (part.role === 'skirt') moving.skirt = new SkirtMotion(manifest, this.legs!, positions, part.ring!, round.map(s => s!.positions) as [Float32Array, Float32Array], round.map(s => s!.part.ring!) as [number, number], this.legsIn(drawn), madeOf(manifest, part, cloth?.skirt, PLEATED), surfaces.find(s => s.part.role === 'pelvis')?.positions)
      else if (part.role === 'trunk' && part.material === 'garment' && skirt) moving.over = overSkirt(manifest, positions, skirt, !!part.aroundBack)
      return moving
    })
    this.surfaces = this.moving
    this.normal = new Float32Array(most)

    // The light each surface was drawn in: how it faces it standing as drawn.
    this.place(drawn, 0)
    if (manifest.parts.some(isTrinket)) this.trinkets = new Trinkets(this.moving.map(({ part, points, triangles, surface }) => ({ part, points, triangles, drawn: surface.drawn })), part => surfaces.find(s => s.part === part)!.positions, EARTH * metreOf(manifest))
    const metre = this.skirt?.cloth?.net.metre
    if (cloth && metre && manifest.garmentsOnTrial && manifest.parts.some(({ hang }) => hang)) {
      const isWorn = ({ part: { role } }: Moving) => role === 'trunk' || role === 'body'
      const meshes = this.moving.filter(isWorn).map(({ part, points, triangles, surface, over }): Mesh => ({ part, points, triangles, drawn: surface.drawn, live: !!over || part.role === 'body', ...(this.isCoat(part) && { apart: true }) }))
      // Of all else only what the package tells something is sewn to, or lies on.
      const told = new Set(manifest.parts.filter(({ role }) => role !== 'charm').flatMap(({ hang }) => (Array.isArray(hang) ? hang : hang ? [hang] : []).flatMap(({ to, over }) => [to, ...Array.isArray(over) ? over : over ? [over] : []])))
      for (const { part, points, triangles, surface } of this.moving.filter(m => !isWorn(m) && told.has(m.part.name))) meshes.push({ part, points, triangles, drawn: surface.drawn, live: true, apart: true, named: true })
      const pieces = new HungPieces(manifest, meshes, metre, this.trunk, (part) => {
        const fabric = madeOf(manifest, part, KNITTED, KNITTED)
        return fabric.of ? fabric : null
      })
      if (pieces.any) this.pieces = pieces
    }
    // What ornaments hang on has to be known here.
    const hungOn = new Set(manifest.parts.flatMap(({ role, hang }) => role === 'charm' && hang ? [hang].flat().flatMap(({ to, over }) => [to, over ?? []].flat()) : []))
    for (const m of this.moving) {
      m.turned?.reset()
      if (m.strand || m.ornament) continue
      // The legs were drawn as they stand in the package; how a skirt hangs from there is its own doing.
      const points = isLow(m.part.role) ? m.surface.positions : m.points
      normals(points, m.triangles, this.normal)
      m.facing = this.facingOf(m, points)
      facingLight(this.normal, m.facing, m.restLight, lightFor(manifest, m.part))
      // What is held was painted with no light of its own.
      if (m.part.role === 'held') m.restLight.fill(HELD_LIT)
      // It goes with the trunk as it was drawn; a small thing that hangs by itself does not.
      const carried = onCard && m.part.role === 'trunk' && !m.over && !this.pieces?.worked.has(m.part) && !hungOn.has(m.part.name)
      const takes = takesOf(manifest, m.part)
      if (takes[0]) {
        const [restToward, restUp] = [m.light.slice(), m.light.slice()]
        facingLight(this.normal, m.facing, restToward, TO_VIEWER)
        facingLight(this.normal, m.facing, restUp, UPWARD)
        const { broad, keeps } = takes[0]
        // What the card carries has no folds but those it was drawn with.
        const broadly = carried ? null : new Broadly(points, broad * pixelsToMm(manifest), keeps)
        m.ways = { toward: restToward.slice(), up: restUp.slice(), restToward, restUp, broadly, tell: [takes.some(t => t.nap + t.gloss > 0), takes.some(t => t.threads > 0)] }
      }
      if (carried) m.restNormal = this.normal.slice(0, m.points.length).map(v => v * m.facing)
    }
    // A lock of hair was drawn over all but the head and what is on that.
    const drawnAs = (which: (part: VnextPart) => boolean) => this.moving.filter(m => which(m.part)).map(({ surface, points, triangles }) => ({ drawn: surface.drawn, points, triangles }))
    const beneath = drawnAs(({ role, material }) => material !== 'head' && material !== 'hand' && (role === 'trunk' || role === 'skirt' || role === 'body' || isOnArm(role) && role !== 'held'))
    const before = drawnAs(({ role }) => role === 'ornament')
    for (const { part, surface, points, strand } of this.moving) {
      if (part.material === 'lock') strand!.raise(liftOver(surface.drawn, points, part.strand!.rows, part.strand!.columns, beneath, before))
    }
    this.moving.forEach((m, i) => {
      if (m.part.strand?.from !== 'arm') return
      // Only on what is worked out before it.
      const worn = this.moving.slice(0, i).filter(each => each.part.side === m.part.side && (each.part.role === 'sleeve' || each.part.role === 'cape'))
      const sewing = sewOn(m.part, m.surface.positions, worn, manifest.drawing.offsetX)
      if (!sewing) return
      m.sewn = sewing.sewn
      m.strand = new StrandMotion(manifest, sewing.part, this.trunk)
    })
    const under = this.skirt
    for (const m of under?.cloth && cloth?.coat ? this.moving : []) {
      const hem = (cloth!.hems ?? manifest.hems)?.[m.part.name]
      if (!m.over || !hem) continue
      const hung = new HungCoat(manifest, m.points, hem, madeOf(manifest, m.part, cloth!.coat!, KNITTED), under!, this.trunk.middle)
      for (const each of this.moving) {
        if (each.part.role === 'sleeve') hung.besides(each.part.side!, each.points)
      }
      if (hung.any) [m.hung, m.hollow, m.inside] = [hung, manifest.landmarks.armpit, new CoatInside(m.points, m.surface.drawn, hem.ring, manifest.landmarks.armpit, hem.hem, hem.open)]
      if (hung.any) {
        for (const each of this.moving) {
          if (each.part.role === 'sleeve' || each.part.role === 'arm' || each.part.role === 'hand') each.behind = new Float32Array(each.points.length / 3)
        }
      }
    }
    const endsAlong = ({ surface, part }: Moving) => surface.heights && endsOf(surface.drawn, part.ring!, surface.heights)
    // Of what is open at its end the side that lay on the body would be seen as it falls, and that nobody drew. Both go alike.
    const sleeves = this.moving.filter(m => m.part.role === 'sleeve')
    const cuffs = pairedCuffs(sleeves.map(m => ({ worn: m.worn!, ring: m.part.ring!, ends: endsAlong(m) || undefined, garment: m.part.garment })))
    const falls = sleeves.every((m, n) => hasCuff(m.worn!, m.part.ring!, endsAlong(m), cuffs[n]))
    for (const m of cloth?.sleeve ? this.moving : []) {
      if (m.part.role !== 'sleeve') continue
      const beside = (role: string) => this.moving.find(each => each.part.role === role && each.part.side === m.part.side)
      for (const role of ['sleeve', 'cape'] as const) beside(role)?.worn?.asSkin()
      const ends = endsAlong(m)
      const cuffLong = cuffs[sleeves.indexOf(m)]
      const tube = new SleeveOnArm(manifest, m.part, m.points, m.triangles, m.facing, m.worn!, beside('arm')!.worn!, beside('cape')?.worn, madeOf(manifest, m.part, cloth!.sleeve!, KNITTED_SLEEVE), this.armIn(drawn, m.part.side!), points => this.trunk.carrierAt(ARM_LEVEL)(points, this.placement[m.part.side!]), around(surfaces.filter(s => this.isCoat(s.part) || s.part.role === 'skirt')), ends, falls, cuffLong)
      if (!tube.any) continue
      m.tube = tube
      // Of the arm in a sleeve that is drawn in at its end nothing is seen but by that end: what is not drawn cannot come through the cloth.
      const bare = beside('arm')!
      if (hasCuff(m.worn!, m.part.ring!, ends, cuffLong)) bare.triangles = below(bare.triangles, bare.worn!.heights, m.worn!.heights.reduce((a, b) => Math.max(a, b), -Infinity) - UP_THE_SLEEVE)
      const { drawn: flat, part: { ring } } = m.surface
      const from = Math.min(tube.skin.cuffFrom * ring! * 3, ends ? Infinity : flat.length - ring! * 3)
      m.hollow = from >= flat.length ? -intoOpen(flat, ring!, ends![0]) : flat.slice(from, from + ring! * 3).reduce((y, x, o) => o % 3 === 1 ? Math.min(y, x) : y, Infinity)
      if (m.hollow < 0) m.shows = new Float32Array(flat.length / 3)
      const cape = beside('cape')
      if (cape) tube.cover(cape.points, cape.worn!, flat => endsAt(cape.part.picture!, cape.surface.drawn, flat))
    }
    const coat = this.moving.find(each => this.isCoat(each.part))
    const tubes = this.moving.flatMap(each => each.tube ?? [])
    if (coat && tubes[0]) {
      const { landmarks: { collar, shoulder, waist } } = manifest
      const { y, h } = coat.part.picture!
      this.side = CoatSide.of(coat.points, coat.triangles, tubes.map(t => t.hole), tubes[0].skin.net.metre, { collar, shoulder, waist, end: y + h })
    }
    for (const m of this.moving) {
      if (!m.hung?.measured) continue
      for (const { cloth: { net, points } } of tubes) m.hung.against({ net, points })
      m.tubed = tubes.length > 0
    }
    const cloths = [...this.moving.flatMap(({ skirt, tube, hung }) => [...skirt?.cloth ? [skirt] : [], ...tube ? [tube] : [], ...hung ? [hung] : []]), ...this.pieces ? [this.pieces] : []]
    const swings = this.skirt?.cloth
    for (const m of swings?.fabric.of && this.hung ? this.moving : []) {
      if (!m.tube) continue
      const { part: { ring, side }, points, onArm } = m
      const last = points.length - ring! * 3
      const middles = (of: Float32Array) => Float32Array.from([0, last].flatMap(from => [0, 1, 2].map(z => { let sum = 0; for (let i = 0; i < ring!; i++) sum += of[from + i * 3 + z]! / ring!; return sum })))
      const at = middles(points)
      let round = 0
      for (let i = 0; i < ring!; i++) round += Math.sqrt((points[last + i * 3]! - at[3]!) ** 2 + (points[last + i * 3 + 2]! - at[5]!) ** 2) / ring!
      this.way[side!] = new MakesWay(middles(onArm!), at, round, swings!.net, swings!.points)
    }
    // A charm needs no clock of its own, but goes by that of cloth.
    this.dangle()
    if (cloths.length > 0) this.clock = new ClothClock([...cloths, ...this.way.flatMap(way => way ?? []), ...this.trinkets ? [this.trinkets] : [], ...this.moving.flatMap(({ charm, dangle }) => charm ?? dangle ?? [])])
    for (const m of this.moving) {
      if (manifest.edges?.some(({ part }) => part === m.part.name)) m.asDrawn = m.points.slice()
    }
    this.settle()
    // The next frame works all of it out, light and all.
    this.low = null
  }

  /** Has what hangs on what she wears, and is no cloth, hang from there. */
  private dangle(): void {
    const worn = new Map(this.moving.map(({ part, points, triangles, surface: { positions: rest, drawn } }) => [part.name, { part, points, rest, drawn, triangles }]))
    const body = this.moving.find(({ part }) => part.role === 'body')
    if (body) worn.set('body', worn.get(body.part.name)!)
    for (const m of this.moving) {
      const { role, hang } = m.part
      if (role !== 'charm' || !hang || isTrinket(m.part)) continue
      const [{ to, over }, ...others] = [hang].flat() as [VnextHang, ...VnextHang[]]
      const own = worn.get(m.part.name)!
      const [held, rings] = [(n: number) => n > 1, (n: number) => n === 1].map(is => drawnAt(own, [hang].flat().flatMap(({ at }) => at && is(at.length) ? at : []))) as [number[], number[]]
      const under = [...new Set([to, over ?? [], others.map(({ over }) => over ?? [])].flat(2))].flatMap(name => worn.get(name) ?? [])
      m.dangle = new Dangle(own, worn.get(to)!, under, held, rings, metreOf(this.manifest), worn.get(to)!.part.role === 'trunk' ? points => this.trunk.carryAll(points) : undefined, m.part.lively)
    }
  }

  private headShares(positions: Float32Array, hold: 'neck' | 'hair'): Float32Array {
    return Float32Array.from({ length: positions.length / 3 }, (_, v) => this.trunk.headShare(-positions[v * 3 + 1]!, hold, positions[v * 3]!))
  }

  /** Whether a mesh is wound with its outside out, from the normals of how it was drawn. */
  private facingOf(m: Moving, points: Float32Array): number {
    if (m.part.role === 'head' || m.part.role === 'backHair' || m.part.role === 'charm') return this.normal[2]! > 0 ? 1 : -1
    let middle = this.trunk.middle
    if (isOnArm(m.part.role)) {
      middle = 0
      for (let o = 0; o < points.length; o += 3) middle += points[o]! / (points.length / 3)
    }
    let out = 0
    for (let o = 0; o < points.length; o += 3) {
      const nx = this.normal[o]!
      const nz = this.normal[o + 2]!
      out += (nx * (points[o]! - middle) + nz * points[o + 2]!) / (Math.hypot(nx, this.normal[o + 1]!, nz) || 1)
    }
    return out > 0 ? 1 : -1
  }

  /** An arm in this pose; the one it was last in, whole, if that has not changed. */
  private armIn(pose: Readonly<VnextPose>, side: VnextSide): PosedArm {
    const asked = side === 0 ? pose.left : pose.right
    const last = this.arms[side]
    if (last && sameArm(last.asked, asked)) return last
    const resolved = resolveArm(this.manifest, side, asked)
    const worn = new ArmBones(resolved, 'worn').prepare(...this.wornReach)
    const wring = this.moving?.find(m => m.part.role === 'arm' && m.part.side === side)?.worn!.wringIn(new ArmBones(resolved, 'skin', this.skins[side]))
    return this.arms[side] = {
      asked: structuredClone(asked),
      pose: resolved,
      worn,
      hand: new ArmBones(resolved, 'hand').prepare(...this.handReach),
      skin: new ArmBones(resolved, 'skin', this.skins[side], wring).prepare(...this.wornReach),
    }
  }

  /** `pose` with the arm at `side` as far out as it makes way for the skirt. */
  private outBy(pose: Readonly<VnextPose>, side: VnextSide, carry: (points: Float32Array, placement: Affine) => void, seconds: number): Readonly<VnextPose> {
    const way = this.way[side]
    if (!way) return pose
    const asked = side === 0 ? pose.left : pose.right
    way.advance(this.skirt!.cloth!.points, points => carry(points, this.placement[side]), resolveArm(this.manifest, side, asked).near, seconds)
    if (way.angle === 0) return pose
    const [x, y, z] = asked.elbow
    const c = 1 / Math.sqrt(1 + way.angle * way.angle)
    const s = way.angle * c
    const arm = { ...asked, elbow: [x * c + y * s, y * c - x * s, z] as [number, number, number] }
    return side === 0 ? { ...pose, left: arm } : { ...pose, right: arm }
  }

  private get hung(): HungCoat | undefined { return this.moving.find(m => m.hung)?.hung }

  /** How far a coat of cloth is from how it hangs as drawn, in drawing pixels; 0 without one. */
  get swung(): number { return this.hung?.swung ?? 0 }

  /** How far what hangs loose on what she wears, or the coat over it, is from how it hangs as drawn, in drawing pixels; 0 where nothing is taken apart. */
  get slid(): number { return this.pieces ? Math.max(this.pieces.swung, this.swung) : 0 }

  /** How far the sleeve at `side` and the coat of cloth it lies on are from how they lie on each other as drawn, in drawing pixels; 0 without one. */
  apart(side: 0 | 1): number {
    const { hung } = this
    return hung ? Math.max(hung.moved(side), ...this.moving.map(({ part, tube }) => part.side === side && tube?.moved || 0)) : 0
  }

  /**
   * Every surface in `pose`, what hangs loose `steps` (strand.ts STEP) further on. `head` is asked, once the trunk is
   * in the pose, for how a painted head holds the ornaments; without, they are on the figure's own.
   */
  update(pose: Readonly<VnextPose>, steps: number, head?: () => HeadHold | null): void {
    if (this.clock) {
      const last = this.posed ?? pose
      this.clock.go(steps * STEP, (share, part, cloth) => this.place(share < 1 ? easeVnextPose(last, pose, share) : pose, steps * part, undefined, share < 1 ? undefined : head, cloth))
      this.posed = pose
    }
    else { this.place(pose, steps, undefined, head) }
    this.shade()
  }

  /** Every surface in `pose`, what hangs loose as it was in `loose`. */
  restore(pose: Readonly<VnextPose>, loose: LooseState, head?: () => HeadHold | null): void {
    this.place(pose, 0, loose, head)
    this.clock?.holds()
    this.posed = pose
    this.shade()
  }

  /** What is not worked out here: what the card carries, and under a painted head the figure's own. */
  private skipped({ part, restNormal }: Moving): boolean {
    return restNormal !== undefined || (this.underHead && (part.role === 'head' || part.role === 'backHair'))
  }

  /**
   * From the next pose on, whether there is a painted head on the neck: it goes on up behind the jaw then, and the
   * figure's own head, which hides its end without one, is left where it is with the hair behind it.
   */
  raiseNeck(on: boolean): void {
    this.underHead = on
    for (const m of this.moving) {
      if (m.part.role !== 'body') continue
      m.raised = on ? raisedNeck(m.surface, this.manifest.landmarks.chin) : undefined
    }
  }

  /** Lets everything loose hang still from the next frame on. */
  settle(): void {
    this.clock?.reset()
    for (const way of this.way) way?.reset()
    for (const m of this.moving) {
      m.strand?.reset()
      m.charm?.reset()
      m.dangle?.reset()
      m.skirt?.reset()
      m.tube?.reset()
      m.hung?.reset()
      m.ornament?.reset()
      m.turned?.reset()
    }
    this.pieces?.reset()
    this.trinkets?.reset()
  }

  /** Those of the ornaments that swing. */
  private get swinging(): OrnamentMotion[] {
    return this.moving.flatMap(m => m.ornament?.swings ? [m.ornament] : [])
  }

  private get skirt(): SkirtMotion | undefined {
    return this.moving.find(m => m.skirt)?.skirt
  }

  looseState(): LooseState {
    const { skirt, swinging } = this
    return {
      ...(swinging.length > 0 && { ornaments: swinging.map(ornament => ornament.state()) }),
      ...(skirt && { skirt: Array.from(skirt.state) }),
      strands: this.moving.flatMap(m => m.strand ? [Array.from(m.strand.points)] : []),
      charms: this.moving.flatMap(m => m.charm ? [[m.charm.across, m.charm.out]] : []),
      ...(this.legs && { turned: this.moving.flatMap(m => m.turned ? [m.turned.state] : []) }),
    }
  }

  /** Whether `loose` is of a figure with the same strands and charms and skirt, and all of it numbers. */
  fits(loose: LooseState): boolean {
    if ((loose.skirt?.length ?? 0) !== (this.skirt?.state.length ?? 0) || loose.skirt?.every(Number.isFinite) === false) return false
    const { swinging } = this
    if ((loose.ornaments?.length ?? 0) !== swinging.length || !swinging.every((ornament, i) => ornament.fits(loose.ornaments![i]!))) return false
    // A frame stored before there was any of this has the picture that is nearer.
    if (loose.turned && !(loose.turned.length === this.moving.filter(m => m.turned).length && loose.turned.every(turned => turned.length === 3 && turned.every(Number.isFinite)))) return false
    const strands = this.moving.flatMap(m => m.strand ? [m.strand] : [])
    return loose.strands.length === strands.length && loose.strands.every((points, i) => points.length === strands[i]!.count * 3 && points.every(Number.isFinite))
      && loose.charms.length === this.moving.filter(m => m.charm).length && loose.charms.every(charm => charm.length === 2 && charm.every(Number.isFinite))
  }

  /** How the fingers of the hand at `side` are bent now: resolveArm()'s. */
  fingersOf(side: 0 | 1): ResolvedArm['fingers'] { return this.arms[side]?.pose.fingers ?? DRAWN_FINGERS }

  private shade(): void {
    const ways = (from: Readonly<Vec3>) => {
      const light = lightOn(this.trunk.whole, from)
      return { light, onArm: this.trunk.lightAt(ARM_LEVEL, light) }
    }
    const drawn = ways(LIGHT)
    const { light: told } = this.manifest
    const [own, toward, up] = told ? [ways(told.from), ways(TO_VIEWER), ways(UPWARD)] : [drawn, drawn, drawn]
    for (const m of this.moving) {
      // A strand turns every way as it swings: it keeps the light it was drawn in.
      if (m.strand || m.ornament || m.still || this.skipped(m)) continue
      // So does what lies loose on cloth: it is painted all round from its near side alone.
      if (isTrinket(m.part)) {
        m.light.set(m.restLight)
        continue
      }
      const all: [ReturnType<typeof ways>, Float32Array][] = [[lightFor(this.manifest, m.part) === LIGHT ? drawn : own, m.light]]
      if (m.ways?.tell[0]) all.push([toward, m.ways.toward])
      if (m.ways?.tell[1]) all.push([up, m.ways.up])
      if (m.onArm) {
        if (m.tube) {
          m.folds = m.tube.folds
          m.slewed = m.tube.slewed
        }
        // What is all in folds of its own has none of the light it would have on the arm alone.
        if (m.folds !== 1) {
          if (m.tube && m.lit !== m.posedOn) normals(m.onArm, m.triangles, m.armNormal ??= new Float32Array(m.onArm.length))
          if (m.part.role === 'arm' && m.lit !== m.posedOn) {
            m.drawnLight ??= m.restLight.slice()
            if (m.worn!.litAsDrawn(m.posedOn!.skin, m.drawnLight, m.restLight)) m.relit = (m.relit ?? 0) + 1
          }
          m.lit = m.posedOn
          for (const [{ onArm }, out] of all) onArm(m.onArm, m.armNormal!, this.placement[m.part.side!], m.facing, out)
        }
        if (m.folds) {
          normals(m.points, m.triangles, this.normal)
          // What is known to be thick has no shade in each of its creases.
          for (const [{ light }, out] of all) m.tube!.shade(m.points, this.normal, m.facing, light, out, m.folds, m.ways ? 0 : undefined)
          if (m.shows) m.tube!.shows(this.normal, m.facing, this.trunk.whole, m.shows)
        }
      }
      else {
        normals(m.points, m.triangles, this.normal)
        for (const [{ light }, out] of all) facingLight(this.normal, m.facing, out, light)
      }
      if (m.handNormal) {
        normals(m.points, m.triangles, m.handNormal)
        evenNormals(m.handNormal, this.besideOnHand ??= besides(this.hand.count, m.triangles), HAND_EVEN)
        if (m.facing < 0) {
          for (let i = 0; i < m.handNormal.length; i++) m.handNormal[i]! *= -1
        }
      }
      if (!m.ways?.broadly) continue
      const { broadly, tell, restToward } = m.ways
      // How far it faces up is asked of satin only, that has a shine in each fold.
      if (tell[0]) broadly.go(m.light, m.restLight, m.ways.toward, restToward)
      else broadly.go(m.light, m.restLight)
    }
  }

  /** The legs in this pose; the ones they were last in, whole, if that has not changed. */
  private legsIn(pose: Readonly<VnextPose>): PosedLegs {
    const legs = this.legs!
    const { hip, leftFoot, rightFoot } = pose
    const feet = [leftFoot, rightFoot] as const
    const asked = [pose.turn, pose.yaw, hip.x, hip.y, hip.z, hip.yaw, hip.roll, hip.tilt, ...feet.flatMap(f => [f.x, f.y, f.z, f.pitch, f.yaw])]
    if (this.low && asked.every((v, i) => v === this.low!.asked[i])) return this.low
    const yaw = hip.yaw + this.trunk.hipsYawShare * pose.yaw
    const hips = legs.hips(hip, yaw)
    const posed = feet.map((foot, side) => legs.leg(side as VnextSide, foot, hips, yaw)) as [LegPose, LegPose]
    // Of a turn of the trunk's the hips take part, but that alone does not have the legs painted anew.
    const own = legs.hips(hip)
    const bent = feet.map((foot, side) => legs.leg(side as VnextSide, foot, own, hip.yaw))
    return this.low = {
      asked,
      hips,
      legs: posed,
      lines: posed.map((leg, side) => legs.line(side as VnextSide, leg, hips)) as [LegLine, LegLine],
      away: Math.abs(shorterWay(pose.turn, 360)) + Math.abs(hip.yaw),
      turnedLegs: bent.map(leg => Math.max(turnAngle(leg.thigh), turnAngle(leg.shin)) / DEG) as [number, number],
      turnedFeet: posed.map(leg => turnAngle(leg.foot) / DEG) as [number, number],
    }
  }

  /** What there is from the waist down. The skirt comes after the legs it lies on. */
  private placeLow(pose: Readonly<VnextPose>, steps: number, loose?: LooseState, seconds = 0): void {
    const last = this.low
    const low = this.legsIn(pose)
    const { hips, legs, lines, away } = low
    let pictures = 0
    for (const m of this.moving) {
      const { part: { role, side }, points } = m
      const { positions } = m.surface
      if (!isLow(role)) continue
      if (m.turned) {
        if (loose?.turned) m.turned.state = loose.turned[pictures++]!
        else if (loose) m.turned.reset()
        m.away = m.turned.turn(away + (role === 'leg' || role === 'onLeg' ? low.turnedLegs : low.turnedFeet)[side!], steps * STEP)
      }
      m.still = low === last && role !== 'skirt' && m.still !== undefined
      if (m.still) continue
      m.still = false
      if (role === 'pelvis') {
        placed(positions, 0, positions.length / 3, hips.affine, points)
      }
      else if (role === 'foot' || role === 'onFoot') {
        const { ankle } = this.legs!.bones[side!]
        placed(positions, 0, positions.length / 3, turnAffine(legs[side!].foot, ankle, minus(legs[side!].ankle, ankle)), points)
      }
      else if (m.round) {
        m.round.pose(lines[side!], points)
      }
      else {
        m.skirt!.advance({ hips, legs, lines, wind: pose.wind, turn: pose.turn * DEG, middle: this.trunk.middle }, steps, points, loose?.skirt, seconds)
      }
      if (m.skirt) m.away = smoothstep(4, 20, away + m.skirt.swung)
    }
  }

  private place(pose: Readonly<VnextPose>, steps: number, loose?: LooseState, head?: () => HeadHold | null, seconds = 0): void {
    const { trunk } = this
    trunk.setPose(pose)
    this.placeOrnaments(steps * STEP, loose?.ornaments, head?.() ?? null)
    this.turned = Math.abs(shorterWay(pose.turn, 360)) + Math.abs(pose.yaw) + 0.7 * Math.abs(pose.head.yaw)
    this.nodded = this.underHead ? Math.abs(pose.head.nod) : 0
    const carryArm = trunk.carrierAt(ARM_LEVEL)
    const carryCharm = trunk.carrierAt(CHARM_LEVEL)
    this.holdCloth(pose, carryArm)
    if (this.legs) this.placeLow(pose, steps, loose, seconds)
    const arms = [this.armIn(this.outBy(pose, 0, carryArm, seconds), 0), this.armIn(this.outBy(pose, 1, carryArm, seconds), 1)] as const
    this.near[0] = arms[0].pose.near
    this.near[1] = arms[1].pose.near
    for (const side of [0, 1] as const) {
      const ends = Float64Array.of(0, 0, 0, ...forearmWay(arms[side].pose))
      carryArm(ends, this.placement[side])
      const [x, , z, toX, , toZ] = ends as unknown as [number, number, number, number, number, number]
      this.ahead[side] = ((toZ - z) * trunk.whole[0] - (toX - x) * trunk.whole[1]) / this.manifest.arms[side].scale
    }
    this.shades[0] = arms[0].pose.shade
    this.shades[1] = arms[1].pose.shade
    let bentFor: PosedArm | null = null
    let strands = 0
    let charms = 0
    for (const m of this.moving) {
      if (this.skipped(m) || m.ornament || isLow(m.part.role)) continue
      const { part, points } = m
      const { positions } = m.surface
      switch (part.role) {
        case 'trunk':
        case 'head':
        case 'body':
        case 'backHair':
          if (part.role === 'trunk') {
            trunk.carryRows(m.rows ??= trunk.rowsOf(positions), positions, points)
          }
          else {
            points.set(m.raised ?? positions)
            for (let v = 0; v < points.length / 3; v++) {
              const share = m.headShare ? m.headShare[v]! : 1
              if (share > 0) trunk.turnHead(points, v * 3, share)
            }
            trunk.carryAll(points)
          }
          if (m.over) m.over.lay(points, m.hung || this.pieces?.hangs(m.part) ? null : this.moving.find(each => each.skirt)!.points, this.low!.hips)
          if (!m.tubed) m.hung?.advance(points, pose.turn * DEG, trunk.middle, pose.wind * WIND, this.near, seconds)
          break
        case 'charm':
          // What hangs from something she wears has no pin of its own.
          if (!m.charm) {
            if (!m.dangle) {
              points.set(positions)
              trunk.carryAll(points)
            }
            break
          }
          this.swing(m, this.clock ? seconds : steps * STEP, loose?.charms[charms++], part.from ? this.besideLeg(part, pose) : carryCharm, pose.turn * DEG)
          break
        case 'strand': {
          const anchor = m.sewn ? sewnTo(m.sewn, pose) : this.anchorOf(part, pose, arms, carryArm)
          if (loose) m.strand!.place(anchor, loose.strands[strands++]!)
          else m.strand!.advance(anchor, steps, pose.wind)
          m.strand!.ribbon(positions, pose.yaw * DEG, points)
          break
        }
        default: {
          const arm = arms[part.side!]
          const onArm = m.onArm ??= new Float32Array(points.length)
          if (m.posedOn !== arm) {
            if (m.worn) {
              m.worn.pose(arm.pose, part.role === 'arm' ? arm.skin : arm.worn, onArm)
              if (part.covered) this.intoSleeve(m, arm, onArm)
            }
            else if (part.role === 'held') {
              this.placeHeld(m, arm, onArm)
            }
            else {
              if (bentFor !== arm) this.rig.bend(arm.pose, this.bent)
              bentFor = arm
              this.placeHand(m, arm, onArm)
              if (part.role === 'hand') this.joinWrist(m, arm, onArm)
              if (this.manifest.arms[part.side!].hand.paint) this.waist(m, arm, onArm)
            }
            if (!m.tube) normals(onArm, m.triangles, m.armNormal ??= new Float32Array(points.length))
            m.posedOn = arm
          }
          if (m.tube?.cloth.fresh && arm.pose.near < 1) this.putOn(m, pose, carryArm)
          points.set(onArm)
          carryArm(points, this.placement[part.side!])
          m.tube?.advance(points, arm, each => carryArm(each, this.placement[part.side!]), pose.turn * DEG, trunk.middle, pose.wind * WIND, seconds, carriedBy(carryArm))
        }
      }
    }
    // Where sleeves of cloth hang against it, it goes after them.
    for (const m of this.moving) {
      if (m.tubed) m.hung?.advance(m.points, pose.turn * DEG, trunk.middle, pose.wind * WIND, this.near, seconds)
    }
    this.layCapes()
    this.pieces?.advance(pose.turn * DEG, trunk.middle, pose.wind * WIND, seconds)
    for (const { dangle } of this.moving) {
      if (loose) dangle?.reset()
      dangle?.advance(loose ? 0 : this.clock ? seconds : steps * STEP, pose.turn * DEG, trunk.middle)
    }
    if (loose) this.trinkets?.reset()
    this.trinkets?.lay(loose ? 0 : this.clock ? seconds : steps * STEP, pose.turn * DEG, trunk.middle)
    const inside = this.moving.find(m => m.inside)
    inside?.inside!.look(inside.points, trunk.whole)
    for (const m of this.moving) {
      // As they hang there is nothing of the one in the other.
      if (m.behind && m.part.role !== 'hand' && this.apart(m.part.side!) > 0) inside!.inside!.hide(m.points, trunk.whole, m.part.side!, m.behind, m.part.role === 'arm' ? m.worn!.heights : undefined)
      else m.behind?.fill(0)
    }
    for (const m of this.moving) {
      if (!m.behind || m.part.role !== 'hand') continue
      // A hand goes with the end of its sleeve: that behind the coat's inside and the hand before it cannot be.
      const sleeve = this.moving.find(each => each.part.role === 'sleeve' && each.part.side === m.part.side)
      if (sleeve?.behind!.subarray(-sleeve.part.ring!).some(v => v > 0)) inside!.inside!.hide(m.points, trunk.whole, m.part.side!, m.behind, undefined, true)
    }
  }

  private tips: readonly number[][] | null = null

  /** Hands that hold cloth take what there is between their finger tips, of the skirt and the coat; it goes along till they let go. */
  private holdCloth(pose: Readonly<VnextPose>, carryArm: ReturnType<TrunkMotion['carrierAt']>): void {
    const cloths = [...this.skirt?.cloth ? [this.skirt.cloth] : [], ...this.hung?.cloths ?? []]
    for (const side of cloths.length > 0 ? [0, 1] as const : []) {
      const hand = ((side ? pose.right : pose.left).holds ?? 0) >= 0.5 && this.moving.find(m => m.part.role === 'hand' && m.part.side === side)
      if (!hand) {
        for (const cloth of cloths) cloth.letGo(side)
        continue
      }
      const arm = this.armIn(pose, side)
      const points = new Float32Array(hand.points.length)
      this.rig.bend(arm.pose, this.bent)
      this.placeHand(hand, arm, points)
      carryArm(points, this.placement[side])
      const at = this.between(points)
      const reach = GRASP * metreOf(this.manifest)
      // Whatever layers there are between the fingers are taken together, once.
      const held = cloths.filter(cloth => cloth.holds(side) > 0)
      for (const cloth of held.length > 0 ? held : cloths.filter(cloth => cloth.nearest(at) <= reach)) cloth.hold(side, at, reach)
    }
  }

  /** The middle between the tips of a hand's thumb and first finger. */
  private between(points: Float32Array): number[] {
    const { count, weights } = this.hand
    this.tips ??= [0, 4].map(f => Array.from({ length: count }, (_, v) => v).filter(v => weights[v * 20 + f]! > 0.85 && weights[v * 20 + 7 + f * 3]! > 0.85))
    return [0, 1, 2].map(z => this.tips!.reduce((sum, tip) => sum + tip.reduce((all, v) => all + points[v * 3 + z]!, 0) / tip.length / 2, 0))
  }

  /** Capes lie on sleeves that are cloth, wherever those have gone, and what those come out of is drawn along. */
  private layCapes(): void {
    for (const m of this.moving) {
      if (this.isCoat(m.part)) this.side?.lay(m.points)
      if (m.part.role === 'cape') this.moving.find(each => each.tube && each.part.side === m.part.side)?.tube!.layCape(m.points)
    }
  }

  /**
   * The first there is of an arm may be lifted. Its sleeve is put on it as drawn then and goes up with it: laid on an arm
   * that is bent already it would be in a heap, and slip off through it.
   */
  private putOn(m: Moving, pose: Readonly<VnextPose>, carryArm: ReturnType<TrunkMotion['carrierAt']>): void {
    const side = m.part.side!
    const now = this.arms[side]
    const { left, right } = standingPose()
    const hung = { ...pose, left, right }
    const up = PUT_ON_UP[m.tube!.measured ? 'measured' : 'told']
    for (let tick = 0; tick <= PUT_ON; tick++) {
      const arm = this.armIn(easeVnextPose(hung, pose, smoothstep(0, PUT_ON * up, tick)), side)
      m.worn!.pose(arm.pose, arm.worn, m.points)
      carryArm(m.points, this.placement[side])
      m.tube!.advance(m.points, arm, each => carryArm(each, this.placement[side]), pose.turn * DEG, this.trunk.middle, 0, TICK, carriedBy(carryArm))
    }
    this.arms[side] = now
  }

  /** What is on the head, as the viewer sees it. */
  private placeOrnaments(seconds: number, stored: number[][] | undefined, hold: HeadHold | null): void {
    const { trunk } = this
    const byTrunk = (out: Float64Array, o: number) => {
      trunk.carry(out, o)
      trunk.turnWhole(out, o)
    }
    const onOwn = ({ seat, onBackHair }: VnextOrnament) => stiffly((out, o) => {
      trunk.turnHead(out, o, onBackHair ? trunk.headShare(-seat.at[1], 'hair', seat.at[0]) : 1)
      byTrunk(out, o)
    }, seat)
    let swinging = 0
    for (const { ornament, points, light } of this.moving) {
      if (!ornament) continue
      const state = ornament.swings ? stored?.[swinging++] : undefined
      const held = hold ? hold(ornament.ornament) : onOwn(ornament.ornament)
      if (held) ornament.pose(held, seat => stiffly(byTrunk, seat), seconds, state, points, light)
      else ornament.hide()
    }
  }

  /** What a closed hand holds goes stiffly with its palm, and is as big against it as it was told: the hand is as long as it is broad then. */
  private placeHeld(m: Moving, arm: PosedArm, points: Float32Array): void {
    const { positions } = m.surface
    const wrist = arm.hand.point(0, 0, 0)
    points.set(positions)
    for (let o = 0; o < points.length; o += 3) {
      arm.hand.apply(points, o, PALM)
      for (let z = 0; z < 3; z++) points[o + z] = wrist[z]! + (points[o + z]! - wrist[z]!) * arm.pose.size.breadth
    }
  }

  /** The shared hand on this arm, made as long and as broad as the figure's own. */
  private placeHand(m: Moving, arm: PosedArm, points: Float32Array): void {
    const { part } = m
    const { positions } = this.hand
    const own = arm.pose.size
    const wrist = arm.hand.point(0, 0, 0)
    const above = arm.hand.point(0, -60, 0)
    const along = [0, 1, 2].map(z => (wrist[z]! - above[z]!) / 60)
    const fist = smoothstep(0.35, 0.95, arm.pose.fingers.slice(0, 4).reduce((sum, finger) => sum + finger[0]! + finger[1]!, 0) / 680)
    // A closed hand is as long as it is broad: its fingers' length is folded away.
    const length = mix(own.length, own.breadth, fist)
    for (let v = 0, o = 0; o < points.length; v++, o += 3) {
      const h = (m.surface.handVertices ? m.surface.handVertices[v]! : v) * 3
      const y = positions[h + 1]!
      points[o] = this.bent[h]!
      points[o + 1] = this.bent[h + 1]!
      points[o + 2] = this.bent[h + 2]!
      arm.hand.apply(points, o, y)
      const x0 = points[o]! - wrist[0]
      const y0 = points[o + 1]! - wrist[1]
      const z0 = points[o + 2]! - wrist[2]
      const far = x0 * along[0]! + y0 * along[1]! + z0 * along[2]!
      const lengthen = far * (1 + (length - 1) * smoothstep(-60, 30, y))
      const broaden = mix(own.wrist, own.breadth, smoothstep(-25, 70, y))
      points[o] = wrist[0] + along[0]! * lengthen + (x0 - along[0]! * far) * broaden
      points[o + 1] = wrist[1] + along[1]! * lengthen + (y0 - along[1]! * far) * broaden
      points[o + 2] = wrist[2] + along[2]! * lengthen + (z0 - along[2]! * far) * broaden
    }
    normals(points, m.triangles, this.normal)
    inflate(points, this.normal, part.role === 'palm' ? PALM_SWELL : HAND_SWELL)
  }

  /** Between the forearm and the heel of the palm a lifted hand draws in a little: from the one straight into the other it looks cut out of a board. */
  private waist(m: Moving, arm: PosedArm, points: Float32Array): void {
    const wrist = arm.hand.point(0, 0, 0)
    const above = arm.hand.point(0, -60, 0)
    const along = unit([wrist[0] - above[0], wrist[1] - above[1], wrist[2] - above[2]])
    for (let v = 0, o = 0; o < points.length; v++, o += 3) {
      const y = this.hand.positions[(m.surface.handVertices ? m.surface.handVertices[v]! : v) * 3 + 1]!
      const less = WAIST * (1 - arm.pose.near) * smoothstep(WAIST_AT[0], WAIST_AT[1], y) * (1 - smoothstep(WAIST_AT[2], WAIST_AT[3], y))
      if (less <= 0) continue
      const e: Vec3 = [points[o]! - wrist[0], points[o + 1]! - wrist[1], points[o + 2]! - wrist[2]]
      const a = dot(e, along)
      for (let z = 0; z < 3; z++) points[o + z]! -= (e[z]! - along[z]! * a) * less
    }
  }

  /** Where this side's forearm ends. */
  private armEnds(surfaces: readonly VnextSurface[], side: 0 | 1): number {
    const sleeve = surfaces.find(s => s.part.role === 'sleeve' && s.part.side === side)
    if (!sleeve?.part.ring || !sleeve.part.raised) return ARM_ENDS
    let hem = Infinity
    for (let o = sleeve.positions.length - sleeve.part.ring * 3 + 1; o < sleeve.positions.length; o += 3) hem = Math.min(hem, sleeve.positions[o]!)
    return hem > ARM_ENDS ? ARM_CUT : ARM_ENDS
  }

  /**
   * The shared hand grows out of this figure's own forearm: at its end it has the girth of the arm, all round, and only
   * from the wrist on its own. Else it sits on the arm like the cuff of a glove. The arm is read as it is posed, seen
   * along the axis of the wrist, by angle.
   */
  private joinWrist(m: Moving, arm: PosedArm, points: Float32Array): void {
    const skin = this.moving.find(each => each.part.role === 'arm' && each.part.side === m.part.side)
    if (!skin?.worn) return
    const ring = skin.part.ring!
    const rest = skin.surface.positions
    const posed = skin.onArm ??= new Float32Array(skin.points.length)
    if (skin.posedOn !== arm) {
      skin.worn.pose(arm.pose, arm.skin, posed)
      skin.posedOn = arm
    }
    const wrist = arm.hand.point(0, 0, 0)
    const above = arm.hand.point(0, -60, 0)
    const along = unit([wrist[0] - above[0], wrist[1] - above[1], wrist[2] - above[2]])
    const u = unit(cross(along, cross(Math.abs(along[0]) < 0.8 ? [1, 0, 0] : [0, 1, 0], along)))
    const w = cross(along, u)
    const seen = (from: Float32Array, o: number): [number, number, number] => {
      const e: Vec3 = [from[o]! - wrist[0], from[o + 1]! - wrist[1], from[o + 2]! - wrist[2]]
      return [dot(e, along), dot(e, u), dot(e, w)]
    }
    const rings: { at: number, girth: Float32Array }[] = []
    for (let r = 0; r < rest.length / 3; r += ring) {
      const y = rest[r * 3 + 1]!
      if (y < WRIST_FROM || y > ARM_ENDS) continue
      let at = 0
      const round = Array.from({ length: ring }, (_, i) => {
        const [a, x, t] = seen(posed, (r + i) * 3)
        at += a / ring
        return [Math.atan2(t, x), Math.hypot(x, t)] as const
      }).sort((a, b) => a[0] - b[0])
      const girth = Float32Array.from({ length: ANGLES + 1 }, (_, b) => {
        const angle = -Math.PI + 2 * Math.PI * b / ANGLES
        const j = round.findIndex(([each]) => each >= angle)
        const c = j < 0 ? [round[0]![0] + 2 * Math.PI, round[0]![1]] as const : round[j]!
        const a = j <= 0 ? [round.at(-1)![0] - (j === 0 ? 2 * Math.PI : 0), round.at(-1)![1]] as const : round[j - 1]!
        return a[1] + (c[1] - a[1]) * (angle - a[0]) / (c[0] - a[0] || 1)
      })
      rings.push({ at, girth })
    }
    if (rings.length < 2) return
    rings.sort((a, b) => a.at - b.at)
    const cut = rings.at(-1)!.at + this.armEnds(this.moving.map(each => each.surface), m.part.side!) - ARM_ENDS
    const girthAt = ({ girth }: { girth: Float32Array }, angle: number) => {
      const at = (angle + Math.PI) / (2 * Math.PI) * ANGLES
      const i = Math.min(ANGLES - 1, Math.max(0, Math.floor(at)))
      return girth[i]! + (girth[i + 1]! - girth[i]!) * (at - i)
    }
    for (let v = 0, o = 0; o < points.length; v++, o += 3) {
      const y = this.hand.positions[(m.surface.handVertices ? m.surface.handVertices[v]! : v) * 3 + 1]!
      const share = 1 - smoothstep(...OWN_FROM, y)
      if (share <= 0) continue
      const [a, x, t] = seen(points, o)
      const far = Math.hypot(x, t)
      if (far < 1) continue
      const angle = Math.atan2(t, x)
      const at = Math.min(rings.at(-1)!.at, Math.max(rings[0]!.at, a))
      let j = 1
      while (j < rings.length - 1 && rings[j]!.at < at) j++
      const [before, after] = [rings[j - 1]!, rings[j]!]
      const f = Math.min(1, Math.max(0, (at - before.at) / (after.at - before.at || 1)))
      const k = mix(far, mix(girthAt(before, angle), girthAt(after, angle), f) - UNDER_ARM * (1 - smoothstep(cut - 10, cut, a)), share) / far
      for (let z = 0; z < 3; z++) {
        const axis = wrist[z]! + along[z]! * a
        points[o + z] = axis + (points[o + z]! - axis) * k
      }
    }
  }

  /**
   * Loose cloth takes its own way round a bent elbow, and the arm's sharp corner would come out through it. Nobody sees
   * the arm in there: as it is lifted it goes along the middle of its sleeve, and is itself again a little inside the cuff.
   */
  private intoSleeve(m: Moving, arm: PosedArm, points: Float32Array): void {
    const lifted = 1 - arm.pose.near
    const sleeve = this.moving.find(each => each.part.role === 'sleeve' && each.part.side === m.part.side && each.part.raised)
    // In a sleeve that is cloth it stays as it is: the cloth lies on it.
    if (lifted <= 0 || !sleeve?.worn || sleeve.tube || !m.part.ring || !sleeve.part.ring) return
    const posed = sleeve.onArm ??= new Float32Array(sleeve.points.length)
    if (sleeve.posedOn !== arm) {
      sleeve.worn.pose(arm.pose, arm.worn, posed)
      sleeve.posedOn = arm
    }
    const own = middles(m.surface.positions, points, m.part.ring)
    const cloth = middles(sleeve.surface.positions, posed, sleeve.part.ring)
    const end = sleeve.surface.positions.at(-2)!
    const begins = cloth[0]![0] - own[0]![0] < COVERS ? SHOULDER_FROM : SLEEVE_FROM
    let j = 1
    own.forEach(([y, x0, y0, z0], ring) => {
      const share = lifted * smoothstep(begins[0], begins[1], y) * (1 - smoothstep(end - SLEEVE_TO[0], end - SLEEVE_TO[1], y))
      if (share <= 0) return
      while (j < cloth.length - 1 && cloth[j]![0] < y) j++
      while (j > 1 && cloth[j - 1]![0] > y) j--
      const [a, b] = [cloth[j - 1]!, cloth[j]!]
      const f = Math.min(1, Math.max(0, (y - a[0]) / (b[0] - a[0] || 1)))
      const from = [x0, y0, z0]
      for (let v = ring * m.part.ring!; v < (ring + 1) * m.part.ring!; v++) {
        for (let z = 0; z < 3; z++) points[v * 3 + z] = mix(points[v * 3 + z]!, mix(a[z + 1]!, b[z + 1]!, f) + (points[v * 3 + z]! - from[z]!) * THIN_INSIDE, share)
      }
    })
  }

  private swing(m: Moving, seconds: number, stored: [number, number] | undefined, carry: ReturnType<TrunkMotion['carrierAt']>, turn: number): void {
    const charm = m.charm!
    const pin = m.part.pin!
    const [x, y, z] = pin
    const at = Float64Array.of(x, y, z, x + 1, y, z, x, y, z + 1)
    carry(at)
    if (stored) charm.place(...stored)
    else charm.advance(at, [at[3]! - at[0]!, at[4]! - at[1]!, at[5]! - at[2]!], [at[6]! - at[0]!, at[7]! - at[1]!, at[8]! - at[2]!], seconds, turn, this.trunk.middle)
    const hung = inOrder(rotation(pin, [0, 0, 1], charm.across), rotation(pin, [1, 0, 0], -charm.out))
    m.points.set(m.surface.positions)
    carry(m.points, hung)
  }

  /** What takes what hangs from a leg or a foot along: its pin goes where that goes, and it turns with the foot, but hangs plumb however that is tipped. */
  private besideLeg({ side, from, pin }: VnextPart, pose: Readonly<VnextPose>): ReturnType<TrunkMotion['carrierAt']> {
    const leg = this.low!.legs[side!]
    const bone = this.legs!.bones[side!]
    const thigh = from === 'leg' && pin![1] > bone.knee[1]
    const joint = thigh ? 'hip' : 'ankle'
    const at = transform(turnAffine(from === 'foot' ? leg.foot : thigh ? leg.thigh : leg.shin, bone[joint], minus(leg[joint], bone[joint])), ...pin!)
    const turn = inOrder(rotation(pin!, [0, 1, 0], (side === 0 ? pose.leftFoot : pose.rightFoot).yaw * DEG))
    return (points, before) => {
      const way = before ? inOrder(before, turn) : turn
      for (let o = 0; o < points.length; o += 3) {
        const p = transform(way, points[o]!, points[o + 1]!, points[o + 2]!)
        for (let z = 0; z < 3; z++) points[o + z] = p[z]! + at[z]! - pin![z]!
      }
    }
  }

  /** What takes a strand's points, as drawn, to where it is held now. */
  private anchorOf(part: VnextPart, pose: Readonly<VnextPose>, arms: readonly [PosedArm, PosedArm], carryArm: ReturnType<TrunkMotion['carrierAt']>): Anchor {
    const { trunk } = this
    const { from, line } = part.strand!
    if (from === 'trunk') return (out, o) => trunk.carry(out, o)
    if (from === 'head') {
      return (out, o) => {
        trunk.turnHead(out, o, trunk.headShare(-out[o + 1]!, 'hair', out[o]!))
        trunk.carry(out, o)
      }
    }
    // On an arm: its top goes with the arm, and the rest hangs down from there, turned with the trunk.
    const side = part.side!
    const held = this.heldOnArm(side, line[0]!)
    const at = Float64Array.from(arms[side].worn.point(...held.onArm))
    carryArm(at, this.placement[side])
    const turn = rotation([0, 0, 0], [0, 1, 0], pose.yaw * DEG)
    const [x0, y0, z0] = held.drawn
    return (out, o) => {
      const d = transform(turn, out[o]! - x0, out[o + 1]! - y0, out[o + 2]! - z0)
      out[o] = at[0]! + d[0]
      out[o + 1] = at[1]! + d[1]
      out[o + 2] = at[2]! + z0 - held.depth + d[2]
    }
  }

  /** Where on the shared arm a strand's top was drawn. */
  private heldOnArm(side: VnextSide, [x, y, z]: [number, number, number]): { onArm: [number, number, number], drawn: [number, number, number], depth: number } {
    const { shoulder, elbow, wrist, scale } = this.manifest.arms[side]
    const { offsetX } = this.manifest.drawing
    const middle = this.trunk.middle
    const top = -shoulder[1]
    const [elbowX, wristX] = [elbow[0] + offsetX, wrist[0] + offsetX]
    const up = y < top ? -929 - (top - y) / scale
      : y < elbow[1] ? -929 + (y - top) / (elbow[1] - top) * 500
        : y < wrist[1] ? -429 + (y - elbow[1]) / (wrist[1] - elbow[1]) * 429
          : (y - wrist[1]) / scale
    const boneX = y < elbow[1] ? mix(shoulder[0], elbowX, (y - top) / (elbow[1] - top)) : mix(elbowX, wristX, (y - elbow[1]) / (wrist[1] - elbow[1]))
    const ownX = side === 0 ? x + offsetX : 2 * middle - (x + offsetX)
    const depth = Math.min(20, z)
    return { onArm: [(ownX - boneX) / scale, up, -depth / scale], drawn: [x + offsetX, -y, z], depth }
  }
}

/** Its top goes with the place it is sewn to, and the rest hangs down from there, turned with the trunk. */
function sewnTo({ on, vertex, drawn: [x0, y0, z0] }: Sewn, pose: Readonly<VnextPose>): Anchor {
  const turn = rotation([0, 0, 0], [0, 1, 0], pose.yaw * DEG)
  const [x, y, z] = [on.points[vertex * 3]!, on.points[vertex * 3 + 1]!, on.points[vertex * 3 + 2]!]
  return (out, o) => {
    const d = transform(turn, out[o]! - x0, out[o + 1]! - y0, out[o + 2]! - z0)
    out[o] = x + d[0]
    out[o + 1] = y + d[1]
    out[o + 2] = z + d[2]
  }
}

/** A coat's lie over a skirt, if any of it is over it. */
function overSkirt(manifest: VnextManifest, positions: Float32Array, skirt: VnextSurface, round: boolean): OverSkirt | undefined {
  const over = new OverSkirt(manifest, positions, skirt.positions, skirt.part.ring!, round)
  return over.any ? over : undefined
}

/** Of each ring round an arm its height on the shared arm, and where its middle is once posed. */
function middles(rest: Float32Array, posed: Float32Array, ring: number): [number, number, number, number][] {
  return Array.from({ length: rest.length / 3 / ring }, (_, r) => {
    const sum: [number, number, number, number] = [0, 0, 0, 0]
    for (let o = r * ring * 3; o < (r + 1) * ring * 3; o += 3) {
      sum[0] += rest[o + 1]! / ring
      for (let z = 0; z < 3; z++) sum[z + 1]! += posed[o + z]! / ring
    }
    return sum
  })
}

/** All the points of some surfaces, or null if there are none. */
function around(surfaces: VnextSurface[]): Float32Array | null {
  return surfaces.length > 0 ? Float32Array.from(surfaces.flatMap(s => Array.from(s.positions))) : null
}

/** How far off a carrier is asked: about as far as a body is deep, for close to its middle a breath swells it unlike anywhere else. */
const ASKED = 100

/** What a carrier does to a place, as one turn and way. */
function carriedBy(carry: ReturnType<TrunkMotion['carrierAt']>): Affine {
  const p = Float64Array.of(0, 0, 0, ASKED, 0, 0, 0, ASKED, 0, 0, 0, ASKED)
  carry(p)
  return Float64Array.from({ length: 12 }, (_, i) => i % 4 === 3 ? p[i >> 2]! : (p[(i % 4 + 1) * 3 + (i >> 2)]! - p[i >> 2]!) / ASKED)
}

/** So far up a sleeve that is drawn in at its end one may see the arm in it, on the shared arm. */
const UP_THE_SLEEVE = 60

/** The triangles that are not wholly further up the arm than `from`. */
function below(triangles: Uint16Array, heights: ArrayLike<number>, from: number): Uint16Array {
  return triangles.filter((_, i) => [0, 1, 2].some(k => heights[triangles[i - i % 3 + k]!]! > from))
}

/** An arm's triangles without those past the wrist: there is only the hand there. */
function upTo({ positions, triangles }: VnextSurface, end: number): Uint16Array {
  const kept: number[] = []
  for (let i = 0; i < triangles.length; i += 3) {
    const corners = [triangles[i]!, triangles[i + 1]!, triangles[i + 2]!]
    if (corners.some(v => positions[v * 3 + 1]! <= end)) kept.push(...corners)
  }
  return Uint16Array.from(kept)
}

/** The lowest and highest y of some meshes. */
function heights(meshes: Float32Array[]): [number, number] {
  let low = Infinity
  let high = -Infinity
  for (const points of meshes) {
    for (let o = 1; o < points.length; o += 3) {
      low = Math.min(low, points[o]!)
      high = Math.max(high, points[o]!)
    }
  }
  return [low, high]
}

function sameArm(a: Readonly<VnextArmPose>, b: Readonly<VnextArmPose>): boolean {
  const same = (x: readonly number[], y: readonly number[]) => x.length === y.length && x.every((v, i) => v === y[i])
  return a.twist === b.twist && same(a.elbow, b.elbow) && same(a.forearm, b.forearm) && same(a.wrist, b.wrist) && a.fingers.every((finger, i) => same(finger, b.fingers[i]!))
}

/** How nearly a vertex is where a picture ends to either side, over `wide` drawing pixels: 1 there and past it. */
function endsAt({ x, w }: { x: number, w: number }, drawn: Float32Array, v: number, wide = 7): number {
  const at = drawn[v * 3]!
  return 1 - smoothstep(0, wide, Math.min(at - x, x + w - at))
}
