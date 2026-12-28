// A figure's surfaces in a pose: where every vertex is and how it faces the light. This is the processor's half of a
// frame; renderer.ts draws what it leaves in `surfaces`, and has the card carry what the trunk alone carries.

import type { ResolvedArm } from './arm'
import type { VnextManifest, VnextOrnament, VnextPart, VnextSide } from './format'
import type { Hips, LegLine, LegPose } from './legs'
import type { VnextHand, VnextSurface } from './load'
import type { Affine } from './math'
import type { HeadHold } from './neck'
import type { OrnamentShown } from './ornament'
import type { VnextArmPose, VnextPose } from './pose'
import type { Anchor } from './strand'
import type { ArmGirth, RestArm } from './worn'
import { ArmBones, armPlacement, resolveArm } from './arm'
import { OverSkirt } from './coat'
import { isLow, isOnArm } from './format'
import { HandRig } from './hand'
import { LegsMotion, place as placed, ringHeights, RoundLeg } from './legs'
import { DEG, inOrder, minus, mix, rotation, smoothstep, transform, turnAffine, turnAngle } from './math'
import { facingLight, inflate, lightOn, normals } from './mesh'
import { OrnamentMotion, stiffly } from './ornament'
import { standingPose } from './pose'
import { SkirtMotion } from './skirt'
import { CharmMotion, StrandMotion } from './strand'
import { TrunkMotion } from './trunk'
import { restArm, ringGirth, WornOnArm } from './worn'

/** An arm, and a charm, are carried by the trunk as at these levels, whatever their own height. */
const ARM_LEVEL = 560
const CHARM_LEVEL = 540
/** The modelled hand is thinner than what is painted on it; what is wound round it lies over it. */
const HAND_SWELL = 2.8
const PALM_SWELL = 7
/** How many times as high the neck goes above the chin under a painted head, whose chin lifts further off it. */
const NECK_RAISED = 2.4
/** How far back that part of it leans, to a unit up, so that it stays inside the head (relief.ts keeps it behind the face). */
const NECK_LEAN = 0.35

/** How the arm was drawn, for telling how its light has changed: hanging, the fingers easy. */
const DRAWN_FINGERS = [[16, 24, 12, -1], [22, 28, 14, -5], [27, 32, 16, -11], [31, 32, 16, -20], [12, 10, 14, 22, 0, 0]]

/**
 * A surface as posed. The arrays are the same ones each frame. Under a painted head those of the figure's own head and
 * back hair, which are not drawn then, stay as they were last without one.
 */
export interface PosedSurface {
  readonly surface: VnextSurface
  /** Three to a vertex, in figure space: y up, z toward the viewer. */
  readonly points: Float32Array
  readonly triangles: Uint16Array
  /** How far each vertex faces the light, now and as drawn. */
  readonly light: Float32Array
  /** For one of the legs how far its sides are to be painted anew, 0…1: it has turned from how it was drawn. */
  readonly away: number
  readonly restLight: Float32Array
  /** The way the mesh is wound: 1, or −1 for one whose triangles show their backs. */
  readonly facing: number
  /**
   * For one the card carries with the trunk: each vertex's normal as drawn, pointing out. Its `points` stay as
   * drawn then, and its `light` is not filled in.
   */
  readonly restNormal?: Float32Array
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
}

interface Moving extends PosedSurface {
  restNormal?: Float32Array
  part: VnextPart
  facing: number
  headShare?: Float32Array
  /** The skin with its neck gone on up behind the jaw. */
  raised?: Float32Array
  worn?: WornOnArm
  strand?: StrandMotion
  charm?: CharmMotion
  ornament?: OrnamentMotion
  away: number
  /** Round a leg; a skirt; a coat over one. */
  round?: RoundLeg
  skirt?: SkirtMotion
  over?: OverSkirt
  /** Neither its points nor its light have changed since the last frame. */
  still?: boolean
  /** What goes with an arm, in the shared arm's space, and the arm it was last posed on. */
  onArm?: Float32Array
  posedOn?: PosedArm
}

/** The legs in a pose, and what of it they were worked out for. */
interface PosedLegs { asked: number[], hips: Hips, legs: [LegPose, LegPose], lines: [LegLine, LegLine], away: number, turnedLegs: [number, number], turnedFeet: [number, number] }

interface PosedArm { asked: VnextArmPose, pose: ResolvedArm, worn: ArmBones, hand: ArmBones }

export class FigureMotion {
  readonly surfaces: readonly PosedSurface[]
  /** How far each arm still hangs as drawn, 1…0. */
  readonly near: [number, number] = [1, 1]
  /** How far the body and the head have turned from how they were drawn, in degrees, the head's own turn told less. */
  turned = 0
  private readonly moving: Moving[]
  /** What carries the trunk and the head, as in the pose last placed. */
  readonly trunk: TrunkMotion
  private readonly rig: HandRig
  private underHead = false
  private readonly legs: LegsMotion | null = null
  private low: PosedLegs | null = null
  private readonly bent: Float32Array
  private readonly normal: Float32Array
  private readonly placement: [Affine, Affine]
  private readonly arms: [PosedArm?, PosedArm?] = []
  /** The heights on the shared arm that what is worn on one, and the hand, reach from and to. */
  private readonly wornReach: [number, number]
  private readonly handReach: [number, number]

  /** With `onCard`, what the trunk alone carries is left to the card (renderer.ts); without, all of it is worked out here. */
  constructor(private readonly manifest: VnextManifest, surfaces: readonly VnextSurface[], private readonly hand: Omit<VnextHand, 'front' | 'back'>, onCard = false) {
    this.trunk = new TrunkMotion(manifest)
    this.rig = new HandRig(hand)
    this.bent = new Float32Array(hand.positions.length)
    this.placement = [armPlacement(manifest, 0), armPlacement(manifest, 1)]

    this.wornReach = heights(surfaces.filter(s => isOnArm(s.part.role)).map(s => s.positions))
    this.handReach = heights([hand.positions])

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
        triangles: part.role === 'hand' ? hand.triangles : surface.triangles,
        light: new Float32Array(size / 3),
        restLight: new Float32Array(size / 3),
        facing: 1,
        away: 0,
      }
      if (part.role === 'body') moving.headShare = this.headShares(positions, 'neck')
      else if (part.role === 'backHair') moving.headShare = this.headShares(positions, 'hair')
      else if (part.role === 'strand') moving.strand = new StrandMotion(manifest, part, this.trunk)
      else if (part.role === 'charm') moving.charm = new CharmMotion()
      else if (part.role === 'ornament') moving.ornament = new OrnamentMotion(part.ornament!, surface, moving.restLight)
      else if (part.role === 'arm' || part.role === 'band' || part.role === 'sleeve' || part.role === 'cape') moving.worn = new WornOnArm(manifest, part, positions, surface.drawn, rest[part.side!], girths[part.side!])
      else if (part.role === 'leg' || part.role === 'onLeg') moving.round = new RoundLeg(this.legs!, part.side!, positions, part.ring!)
      else if (part.role === 'skirt') moving.skirt = new SkirtMotion(manifest, this.legs!, positions, part.ring!, round.map(s => s!.positions) as [Float32Array, Float32Array], round.map(s => s!.part.ring!) as [number, number], this.legsIn(drawn))
      else if (part.role === 'trunk' && part.material === 'garment' && skirt) moving.over = overSkirt(manifest, positions, skirt)
      return moving
    })
    this.surfaces = this.moving
    this.normal = new Float32Array(most)

    // The light each surface was drawn in: how it faces it standing as drawn.
    this.place(drawn, 0)
    for (const m of this.moving) {
      if (m.strand || m.ornament) continue
      // The legs were drawn as they stand in the package; how a skirt hangs from there is its own doing.
      const points = isLow(m.part.role) ? m.surface.positions : m.points
      normals(points, m.triangles, this.normal)
      m.facing = this.facingOf(m, points)
      facingLight(this.normal, m.facing, m.restLight)
      if (onCard && m.part.role === 'trunk' && !m.over) m.restNormal = this.normal.slice(0, m.points.length).map(v => v * m.facing)
    }
    this.settle()
    // The next frame works all of it out, light and all.
    this.low = null
  }

  private headShares(positions: Float32Array, hold: 'neck' | 'hair'): Float32Array {
    return Float32Array.from({ length: positions.length / 3 }, (_, v) => this.trunk.headShare(-positions[v * 3 + 1]!, hold))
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
    return this.arms[side] = {
      asked: structuredClone(asked),
      pose: resolved,
      worn: new ArmBones(resolved, 'worn').prepare(...this.wornReach),
      hand: new ArmBones(resolved, 'hand').prepare(...this.handReach),
    }
  }

  /**
   * Every surface in `pose`, what hangs loose `steps` (strand.ts STEP) further on. `head` is asked, once the trunk is
   * in the pose, for how a painted head holds the ornaments; without, they are on the figure's own.
   */
  update(pose: Readonly<VnextPose>, steps: number, head?: () => HeadHold | null): void {
    this.place(pose, steps, undefined, head)
    this.shade()
  }

  /** Every surface in `pose`, what hangs loose as it was in `loose`. */
  restore(pose: Readonly<VnextPose>, loose: LooseState, head?: () => HeadHold | null): void {
    this.place(pose, 0, loose, head)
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
    const { chin } = this.manifest.landmarks
    for (const m of this.moving) {
      if (m.part.role !== 'body') continue
      const raised = m.raised = on ? m.surface.positions.slice() : undefined
      if (!raised) continue
      const above = Array.from({ length: raised.length / 3 }, (_, v) => v * 3).filter(o => raised[o + 1]! > -chin)
      // No deeper than it is anywhere: what hangs behind the figure stays behind it (relief.ts).
      const deepest = above.reduce((least, o) => Math.min(least, raised[o + 2]!), Infinity)
      for (const o of above) {
        const up = (raised[o + 1]! + chin) * NECK_RAISED
        raised[o + 1] = up - chin
        raised[o + 2] = Math.max(deepest, raised[o + 2]! - up * NECK_LEAN)
      }
    }
  }

  /** Lets everything loose hang still from the next frame on. */
  settle(): void {
    for (const m of this.moving) {
      m.strand?.reset()
      m.charm?.reset()
      m.skirt?.reset()
      m.ornament?.reset()
    }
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
    }
  }

  /** Whether `loose` is of a figure with the same strands and charms and skirt, and all of it numbers. */
  fits(loose: LooseState): boolean {
    if ((loose.skirt?.length ?? 0) !== (this.skirt?.state.length ?? 0) || loose.skirt?.every(Number.isFinite) === false) return false
    const { swinging } = this
    if ((loose.ornaments?.length ?? 0) !== swinging.length || !swinging.every((ornament, i) => ornament.fits(loose.ornaments![i]!))) return false
    const strands = this.moving.flatMap(m => m.strand ? [m.strand] : [])
    return loose.strands.length === strands.length && loose.strands.every((points, i) => points.length === strands[i]!.count * 3 && points.every(Number.isFinite))
      && loose.charms.length === this.moving.filter(m => m.charm).length && loose.charms.every(charm => charm.length === 2 && charm.every(Number.isFinite))
  }

  private shade(): void {
    const light = lightOn(this.trunk.whole)
    for (const m of this.moving) {
      // A strand turns every way as it swings: it keeps the light it was drawn in.
      if (m.strand || m.ornament || m.still || this.skipped(m)) continue
      normals(m.points, m.triangles, this.normal)
      facingLight(this.normal, m.facing, m.light, light)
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
      away: Math.abs(pose.turn) + Math.abs(hip.yaw),
      turnedLegs: bent.map(leg => Math.max(turnAngle(leg.thigh), turnAngle(leg.shin)) / DEG) as [number, number],
      turnedFeet: posed.map(leg => turnAngle(leg.foot) / DEG) as [number, number],
    }
  }

  /** What there is from the waist down. The skirt comes after the legs it lies on. */
  private placeLow(pose: Readonly<VnextPose>, steps: number, stored?: number[]): void {
    const last = this.low
    const low = this.legsIn(pose)
    const { hips, legs, lines, away } = low
    for (const m of this.moving) {
      const { part: { role, side }, points } = m
      const { positions } = m.surface
      if (!isLow(role)) continue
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
        m.skirt!.advance({ hips, legs, lines, wind: pose.wind }, steps, points, stored)
      }
      const turned = role === 'leg' ? low.turnedLegs[side!] : role === 'foot' ? low.turnedFeet[side!] : m.skirt?.swung ?? 0
      m.away = role === 'onLeg' || role === 'onFoot' ? 0 : smoothstep(4, 20, away + turned)
    }
  }

  private place(pose: Readonly<VnextPose>, steps: number, loose?: LooseState, head?: () => HeadHold | null): void {
    const { trunk } = this
    trunk.setPose(pose)
    this.placeOrnaments(steps, loose?.ornaments, head?.() ?? null)
    const arms = [this.armIn(pose, 0), this.armIn(pose, 1)] as const
    this.turned = Math.abs(pose.turn) + Math.abs(pose.yaw) + 0.7 * Math.abs(pose.head.yaw)
    this.near[0] = arms[0].pose.near
    this.near[1] = arms[1].pose.near
    const carryArm = trunk.carrierAt(ARM_LEVEL)
    const carryCharm = trunk.carrierAt(CHARM_LEVEL)
    if (this.legs) this.placeLow(pose, steps, loose?.skirt)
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
          points.set(m.raised ?? positions)
          if (part.role !== 'trunk') {
            for (let v = 0; v < points.length / 3; v++) {
              const share = m.headShare ? m.headShare[v]! : 1
              if (share > 0) trunk.turnHead(points, v * 3, share)
            }
          }
          trunk.carryAll(points)
          if (m.over) m.over.lay(points, this.moving.find(each => each.skirt)!.points, this.low!.hips)
          break
        case 'charm':
          this.swing(m, steps, loose?.charms[charms++], carryCharm)
          break
        case 'strand': {
          const anchor = this.anchorOf(part, pose, arms, carryArm)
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
              m.worn.pose(arm.pose, arm.worn, onArm)
            }
            else {
              if (bentFor !== arm) this.rig.bend(arm.pose, this.bent)
              bentFor = arm
              this.placeHand(m, arm, onArm)
            }
            m.posedOn = arm
          }
          points.set(onArm)
          carryArm(points, this.placement[part.side!])
        }
      }
    }
  }

  /** What is on the head, as the viewer sees it. */
  private placeOrnaments(steps: number, stored: number[][] | undefined, hold: HeadHold | null): void {
    const { trunk } = this
    const byTrunk = (out: Float64Array, o: number) => {
      trunk.carry(out, o)
      trunk.turnWhole(out, o)
    }
    const onOwn = ({ seat, onBackHair }: VnextOrnament) => stiffly((out, o) => {
      trunk.turnHead(out, o, onBackHair ? trunk.headShare(-seat.at[1], 'hair') : 1)
      byTrunk(out, o)
    }, seat)
    let swinging = 0
    for (const { ornament, points, light } of this.moving) {
      if (!ornament) continue
      const state = ornament.swings ? stored?.[swinging++] : undefined
      const held = hold ? hold(ornament.ornament) : onOwn(ornament.ornament)
      if (held) ornament.pose(held, seat => stiffly(byTrunk, seat), steps, state, points, light)
      else ornament.hide()
    }
  }

  /** The shared hand on this arm, made as long and as broad as the figure's own. */
  private placeHand(m: Moving, arm: PosedArm, points: Float32Array): void {
    const { part } = m
    const { positions } = this.hand
    const own = this.manifest.arms[part.side!].hand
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

  private swing(m: Moving, steps: number, stored: [number, number] | undefined, carry: ReturnType<TrunkMotion['carrierAt']>): void {
    const charm = m.charm!
    const pin = m.part.pin!
    const at = Float64Array.from(pin)
    this.trunk.carry(at, 0)
    if (stored) charm.place(...stored)
    else charm.advance(at[0]!, at[2]!, steps)
    const hung = inOrder(rotation(pin, [0, 0, 1], charm.across), rotation(pin, [1, 0, 0], -Math.min(0.5, Math.max(0, charm.out))))
    m.points.set(m.surface.positions)
    carry(m.points, hung)
  }

  /** What takes a strand's points, as drawn, to where it is held now. */
  private anchorOf(part: VnextPart, pose: Readonly<VnextPose>, arms: readonly [PosedArm, PosedArm], carryArm: ReturnType<TrunkMotion['carrierAt']>): Anchor {
    const { trunk } = this
    const { from, line } = part.strand!
    if (from === 'trunk') return (out, o) => trunk.carry(out, o)
    if (from === 'head') {
      return (out, o) => {
        trunk.turnHead(out, o, trunk.headShare(-out[o + 1]!, 'hair'))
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

/** A coat's lie over a skirt, if any of it is over it. */
function overSkirt(manifest: VnextManifest, positions: Float32Array, skirt: VnextSurface): OverSkirt | undefined {
  const over = new OverSkirt(manifest, positions, skirt.positions, skirt.part.ring!)
  return over.any ? over : undefined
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
