// The vNext figure package: a figure as thin layered surfaces (skin, garments, sleeves, bands, hair) on one shared
// skeleton with one shared modelled hand. docs/vnext-format.md describes every field. It has nothing in common with
// the playback package of ../package: neither reads the other.

import type { VnextEdge, VnextGarment } from './garment'
import type { VnextLight } from './lit'
import type { Json } from './reading'
import { MOST_LIT, MOST_SEAMS, TAKES } from './lit'
import { above, accessor, fileName, numbers, object, picture, rising, rows, VnextPackageError } from './reading'

export { VnextPackageError } from './reading'

export const VNEXT_FORMAT = 'charamove-vnext'
export const VNEXT_HAND_FORMAT = 'charamove-vnext-hand'
/** The version this player reads and scripts/vnext-pack.ts writes. */
export const VNEXT_VERSION = 1

/** A side of the picture, as the viewer sees it: 0 is the arm on the left. */
export type VnextSide = 0 | 1

/** A run of numbers in the geometry file. `u16` components are spread evenly over `min`…`max`, one pair a component. */
export interface VnextAccessor {
  /** Where it starts, in bytes. */
  at: number
  count: number
  /** Components to an entry. */
  size: number
  type: 'u16' | 'index16'
  min?: number[]
  max?: number[]
}

/** A picture cut from the drawing: where it lies there, in drawing pixels, and where it was put in the atlas. */
export interface VnextPicture { x: number, y: number, w: number, h: number, u: number, v: number }

/** What a surface is made of: which edges get a line, which cast a little shade, how strongly light turns it. */
export type VnextMaterial = 'skin' | 'cloth' | 'band' | 'garment' | 'ornament' | 'head' | 'hand' | 'lock'

/** What a surface goes with. */
export type VnextRole =
  | 'body' // the skin of the trunk and neck
  | 'trunk' // worn on the trunk
  | 'head'
  | 'backHair'
  | 'arm' // the skin of an arm
  | 'band' // worn close round an arm
  | 'sleeve'
  | 'cape' // lies over the shoulder and follows the arm later
  | 'hand' // the shared hand
  | 'palm' // wound round the shared hand
  | 'held' // stiff, and held in the shared hand: told in the hand's own space
  | 'strand' // a loose end or a lock of hair, simulated
  | 'charm' // a stiff ornament that swings from a pin
  | 'leg' // a leg, bare or in its trousers
  | 'foot'
  | 'onLeg' // lies on a leg and goes with it: the end of a belt, the lining of a trouser leg
  | 'onFoot'
  | 'pelvis' // what is seen between the legs and under the skirt
  | 'skirt' // hangs from the waist and lies on the legs, simulated
  | 'ornament' // worn on the head: stiff, or hanging from it and simulated

export interface VnextStrand {
  rows: number
  columns: number
  /** The strand's middle as drawn, a point a row: drawing x, drawing y, depth. */
  line: [number, number, number][]
  /** What it hangs from: the trunk, the head (a lock of hair), or an arm (then the part has a side). */
  from: 'trunk' | 'head' | 'arm'
}

/** What a sleeve shows once its arm is raised, and nobody drew: the hanging one's front has the inside of the back below its own edge. */
export interface VnextRaised {
  /** The cloth of the front, down to its own edge; the part's `back` is that of the back, down to the back's. */
  picture: VnextPicture
  /** The colour of the inside, 0…255, if the drawing shows any. */
  lining?: [number, number, number]
  /** Two to a column of the drawing, from x 0 on: the drawing y of the front's lower edge and of the back's. */
  edges: VnextAccessor
  /**
   * All of it as one cloth, unrolled: across, once round from the ring's first vertex on, with AROUND_OVER texels more on
   * either side; down, evenly by the drawing y from its first ring to its last. Missing where the two above are all there is.
   */
  around?: VnextPicture
}
/** So many texels of an unrolled sleeve's own other side lie past either side of it. */
export const AROUND_OVER = 2

/** What an ornament that hangs keeps out of: a body with half widths `radii`, that goes with the head or the trunk. */
export interface VnextSolid { on: 'head' | 'trunk', at: [number, number, number], radii: [number, number, number] }

/**
 * The outline of the neck, shoulders and chest with what is worn on them, for an ornament that hangs to slide off along.
 * Told from `at`: its first row is `top` above it, each further one `step` lower. A row has its middle, half its width,
 * and how far it goes to the front and to the back.
 */
export interface VnextOutline {
  on: 'trunk'
  at: [number, number, number]
  top: number
  step: number
  rows: [number, number, number, number][]
  /** For the middle and the lower end of each piece, how far off it stays: no further than it was drawn. */
  gaps: [number, number][]
}

/** An ornament that hangs: a chain of stiff pieces. For each vertex `drawn` tells its piece third, and between two pieces how far on the way. */
export interface VnextSwing {
  /** Figure space: the pin, and then the lower end of each piece. */
  joints: [number, number, number][]
  /** Of each piece: how heavy it is against the others, and how thick. */
  masses: number[]
  radii: number[]
  /** Figure units to a metre: how soon it swings. */
  metre: number
  solids: (VnextSolid | VnextOutline)[]
  /** For one that lies on hair, at each joint a point of the hair under it and the way out there: it goes no further in than it was drawn. */
  lies?: { at: [number, number, number], out: [number, number, number] }[]
  /** Which pieces are alike all round: only one side of them was drawn, and they turn with the head only so far. */
  round?: boolean[]
}

/** The ear's colours, as opaque as they are to go over what was painted there, and texels to a drawing pixel. */
export interface VnextArmTip extends VnextPicture { fine: number }

/** A thing worn on the head: a surface of its own, closed all round. */
export interface VnextOrnament {
  /** What a painted head calls it (head.json). One made of several parts has them all under its key, on the same seat. */
  key: string
  /** The point on the head it is fixed at, in figure space, the way out of the head there and the way up along it, a unit long each. */
  seat: { at: [number, number, number], out: [number, number, number], up: [number, number, number] }
  /** The key of the ornament it hangs from: it goes where that is taken, and has the same seat. */
  from?: string
  /** It is fixed to the hair behind the neck, and not to the head. */
  onBackHair?: boolean
  /** It is worn on an ear: a painted head is packed to hold it by that ear (head.ts). */
  onEar?: boolean
  /** It goes all the way round the head: what of it is turned from the viewer is behind that. */
  goesRound?: boolean
  /** Where it was drawn: left, top, right, bottom. */
  box: [number, number, number, number]
  /** Texels of its picture to a drawing pixel. */
  fine: number
  /** Its picture is its own, not cut from the drawing: `drawn` tells places in that, and only `box` where it is in the drawing. */
  ownPicture?: boolean
  /** Of glasses: how much of the arm on the picture's left, and of the right one, from its hinge on, comes before the hair. */
  armFronts?: [number, number]
  /** Of glasses: the layers of a painted head's hair that the left arm goes under, and the right one, before the rest of it, once the head is turned to show it; null for one not told of. A head is packed with them (head.ts). */
  armsUnder?: [string[] | null, string[] | null]
  /** Of glasses: what the ear looks like without the end of the arm that was painted on it, for the left arm and the right one; null for none. A head is packed with them (head.ts). */
  armTips?: [VnextArmTip | null, VnextArmTip | null]
  /** Of glasses: where the middle of the left arm, and of the right one, lies on the ear: seen there in the drawing, and how deep in the figure's space. Null for one that lies on none. With it, on a painted head, they stand as upright as that, and their arms run to its ears. */
  armRests?: [[number, number, number] | null, [number, number, number] | null]
  /** Of glasses: how far they are nodded, in radians, with the head all the way up, and all the way down. Without it, as far as the head is. */
  nods?: [number, number]
  /** Of one with a picture of its own: so many drawing pixels below that is the same as it looks once the head is turned aside. */
  turned?: number
  /** For one half hidden in the hair, as fine as its picture unless `windowFine` says otherwise: opaque where the hair leaves it to be seen. It stays on the head while the ornament swings. */
  window?: VnextPicture
  /** Texels of `window` to a drawing pixel. */
  windowFine?: number
  swing?: VnextSwing
  /** Two to a vertex, for one that hangs: the drawing x its side is painted from once it has turned, and how much. */
  sides?: VnextAccessor
}

/** A place of the drawing, as `drawn` tells it: on what one sees from before, or, with 1, on the back. */
export type VnextPlace = [x: number, y: number, back?: number]

/** How something hangs that is worn on the trunk. Lines and places are told as `drawn` tells them; one that ends where it began goes all the way round. */
export interface VnextHang {
  /** The part it is sewn to, whatever that is of what she wears or of her arms and legs; or `body`. */
  to: string
  /** Along which line it is sewn, and along which it is free; without the second, it is held. An ornament has to be free somewhere, or go all the way round, or hang from another. */
  at?: VnextPlace[]
  free?: VnextPlace[]
  /** What it lies on: one, and what else has less of `layer` too; or a list of all it lies on, from the nearest on. And which way it goes from where it is sewn. */
  over?: string | string[]
  down?: [[number, number], [number, number]]
  /** What has less lies under it. */
  layer: number
}

export interface VnextPart {
  name: string
  role: VnextRole
  material: VnextMaterial
  /** The arm it goes with, or the leg, for what goes with one. */
  side?: VnextSide
  /** How far in front of where it lies it is drawn, so layers that touch keep their order. */
  bias: number
  /** Which of the package's garments it is a piece of: a coat and its sleeves are one. */
  garment?: string
  /** Of what is worn on the trunk, or an ornament: what it hangs from, one for each place it is sewn on by. And what else it is sewn to; `one`: it is one cloth with that. */
  hang?: VnextHang | VnextHang[]
  sewn?: { to: string, one?: boolean }[]
  /** The one the sleeves come out of, of all that is worn on the trunk: needed once more than one such is a garment. */
  coat?: true
  /**
   * Three to a vertex. On the trunk and head: figure space. On an arm: the shared arm's space. On a strand: across
   * from its middle, 0, depth. Missing on a palm, whose vertices are the hand's (`handVertices`), and on a hand.
   */
  positions?: VnextAccessor
  /** Three to a vertex: drawing x, drawing y, and how far it is on the back (0 front, 1 back). Missing on a hand. */
  drawn?: VnextAccessor
  /** Three to a triangle. Missing on a hand. */
  triangles?: VnextAccessor
  handVertices?: VnextAccessor
  /** The picture on it; missing on a hand. */
  picture?: VnextPicture
  /** The same without the lines that belong to the hanging arm: shown as an arm is lifted. */
  plain?: VnextPicture
  /** What is seen from behind. */
  back?: VnextPicture
  /**
   * Of what is worn on the trunk and has a back: how its back goes on round to the front, two to a vertex. At which
   * drawing x of its back each is painted once she turns, and how much, 0 for what keeps to its front.
   */
  aroundBack?: VnextAccessor
  /** Of a skirt, a leg or a foot: its far side from without. Its `back` is a skirt's lining. Without it the front is carried round. */
  behind?: VnextPicture
  /**
   * Of a skirt with such a far side: where in that picture its sides are laid out flat, which no drawing shows but
   * squeezed together. At the drawing x `left`, and `right`, is what lies `until` radians round from the middle of the
   * front; and what lies nearer to that is further out, by `radian` points a radian.
   */
  flanks?: { left: number, right: number, radian: number, until: number }
  /**
   * Vertices to a ring, for a surface built of rings round an arm. As the arm lifts, a ring that is worn is painted
   * anew round its far side; the arm's own skin is not, having its `back`. Everything of the legs is built of rings, from
   * the top down, and painted anew round its sides as they turn (but for what only lies on a leg or a foot).
   */
  ring?: number
  /** For a sleeve that is cloth all the way round. */
  raised?: VnextRaised
  /** Of a garment that opens in front: the colour of its inside, 0…255, if the drawing shows any. */
  lining?: [number, number, number]
  /** For an arm in a sleeve, two to a column of the drawing from x 0 on: from which drawing y to which it is covered. Raised it is kept behind the cloth there. */
  covered?: VnextAccessor
  /** Only its front is drawn. */
  frontOnly?: boolean
  /** Places in its picture with an alpha of 225 lie on top of what an arm carries. */
  marked?: boolean
  /** Drawing x that parts the picture between the two arms: each half shows `plain` as its own arm lifts. */
  split?: number
  /**
   * For the body: where the neck's own colour is, a row at a time downwards: drawing y, left, right. What the drawing
   * shows beside it there is outline and hair, so as the body or the head turns the neck's sides are painted from within, and
   * as a painted head nods right below the first row.
   */
  neck?: [number, number, number][]
  pin?: [number, number, number]
  /** Of a charm: how many times further than a real one so small it swings, so that it is seen to; 1 if not told. */
  lively?: number
  /** A charm that hangs from a foot or a leg of `side`, beside it. Missing for one on the trunk. */
  from?: 'foot' | 'leg'
  strand?: VnextStrand
  ornament?: VnextOrnament
  /** For a skirt that is open: its far side shows only where `plain` has cloth, and is painted from there. */
  open?: boolean
  /** Of a part of the legs: `plain` is what goes round its sides and its back laid out flat, about the middle of the back, half a width of its ring to a radian, and not folded back inward from the outline. */
  once?: boolean
  /** For cloth with gaps the drawing shows between its folds: they close as it turns. */
  gaps?: boolean
  /** For a skirt: the drawing y of its lower edge at each column of `plain`. */
  hem?: VnextAccessor
  /** How far the hem's heights may differ and still be one line that its sides keep to; missing or 0 for a ragged one. */
  hemEven?: number
}

/** One leg as drawn, standing: figure depth 0, drawing x and y. */
export interface VnextLeg {
  hip: [number, number]
  knee: [number, number]
  ankle: [number, number]
  /** Half its width at the hip, the knee and the ankle. */
  widths: [number, number, number]
  /** Half its width from hip to knee, evenly spaced. */
  thigh: number[]
}

/** What a figure drawn down to its feet has besides. Without it a figure ends below the waist and has no parts of the legs. */
export interface VnextLegs {
  /** The height of the whole drawing: `drawing.height` is that of the part the trunk's measures were taken in. */
  height: number
  /** Heights in the drawing. */
  waist: number
  crotch: number
  /** Whether both legs and the pelvis are one pair of trousers. */
  trousers: boolean
  /** The picture's left leg, then its right. */
  bones: [VnextLeg, VnextLeg]
}

export interface VnextArm {
  /** The shoulder in figure space. */
  shoulder: [number, number, number]
  /** Elbow and wrist in the drawing; the second arm's mirrored onto the first's side. */
  elbow: [number, number]
  wrist: [number, number]
  /** Figure units to a unit of the shared arm. */
  scale: number
  /** The upper arm's width. */
  width: number
  /** The line where the arm leaves the trunk, from the shoulder's top to the armpit, in the drawing. */
  opening: [number, number][]
  /** How far round the hanging hand is turned, degrees. */
  hang: number
  /** How the hanging wrist is bent, degrees: forward, sideways. */
  lean: [number, number]
  /** How the hanging hand's fingers lie, as in a pose; missing for the shared hand's own. */
  curl?: number[][]
  /** `thin`: how thick its fingers are, of the shared hand's; `hanging`: its size as it was drawn, which a hand seen from its thumb is drawn with, how long the fingers and the thumb are there, and how far down out of the sleeve it hangs. */
  hand: { length: number, wrist: number, breadth: number, thin?: number, reach?: [number, number], hanging?: { length: number, wrist: number, breadth: number, reach: [number, number], out: number, thin?: number }, tone: [number, number, number], wristTone: [number, number, number], paint?: VnextHandPaint }
}

/** How a hand is painted by its own shape, rather than from the shared hand's pictures: how her skin is in the light, in shade, and where it is flushed, all three read from her own drawing. */
export interface VnextHandPaint { light: [number, number, number], shade: [number, number, number], flush: [number, number, number] }

export interface VnextInk { tone: [number, number, number], width: number }

/**
 * How far down a garment's picture goes in each column of its tube of rings, in figure y; and where in a column there is
 * none of it: from which height down to which.
 */
export interface VnextHem { ring: number, hem: number[], open?: [column: number, from: number, to: number][] }

export interface VnextManifest {
  format: typeof VNEXT_FORMAT
  version: number
  /** What her garments are made of. Without, all cloth goes as the player is told. */
  garments?: VnextGarment[]
  /** Where they end, for how thick they are there. Without, or without `drawing.pixelsPerMm`, they are seen to have no thickness. */
  edges?: VnextEdge[]
  /** How far down each garment on the trunk that opens in front is painted, by its part's name: with it the panels of that hang as cloth. */
  hems?: Record<string, VnextHem>
  /** Whether they go by that already. Only for packages made to try it, till all of how cloth goes is told by it. */
  garmentsOnTrial?: true
  drawing: {
    height: number
    /** How large she is drawn: drawing pixels to a millimetre. */
    pixelsPerMm?: number
    /** Added to a drawing x to give a figure x. */
    offsetX: number
    /** The point the viewer looks at, in figure x and drawing y, and the viewer's distance. */
    center: [number, number]
    distance: number
    /** The line the drawing has round cloth and round skin: its colour as a share of what it goes round, and how wide it is. Without, it is dark and thin. */
    ink?: Record<'cloth' | 'skin', VnextInk>
  }
  /** Heights in the drawing. */
  landmarks: { chin: number, collar: number, shoulder: number, armpit: number, waist: number }
  /** The trunk and what it wears below the waist, a row at a time downwards: drawing y, left, right, depth. */
  outline: { trunk: [number, number, number, number][], lower: [number, number, number, number][] }
  arms: [VnextArm, VnextArm]
  legs?: VnextLegs
  geometry: { file: string, bytes: number }
  atlas: { file: string, width: number, height: number }
  /** The atlas again as it is with blood on, clear where nothing changes. */
  blood?: { file: string, width: number, height: number }
  /** How she was lit, and what light does to what she wears. Without, or till `garmentsOnTrial`, it is taken to come from the left, and all cloth to be alike. */
  light?: VnextLight
  parts: VnextPart[]
}

/** The shared hand: every figure's, toned and sized to each. */
export interface VnextHandManifest {
  format: typeof VNEXT_HAND_FORMAT
  version: number
  /** Four points a finger, from knuckle to tip; the thumb last. */
  joints: [number, number, number][][]
  /** The middle colour of the painted skin: what a figure's own tone takes the place of. */
  tone: [number, number, number]
  geometry: { file: string, bytes: number }
  positions: VnextAccessor
  /** Twenty to a vertex: how far it goes with each finger, then with each finger's three joints. */
  weights: VnextAccessor
  /** Three to a vertex: across and down the pictures (0…1), and how far it faces the viewer (−1…1). */
  painted: VnextAccessor
  triangles: VnextAccessor
  front: string
  back: string
}

const EDGES: ReadonlySet<unknown> = new Set<VnextEdge['kind']>(['hem', 'front', 'cuff'])
/** Places along one edge, at most. */
const MOST_ON_EDGE = 512
const MATERIALS: ReadonlySet<string> = new Set<VnextMaterial>(['skin', 'cloth', 'band', 'garment', 'ornament', 'head', 'hand', 'lock'])
const ROLES: ReadonlySet<string> = new Set<VnextRole>(['body', 'trunk', 'head', 'backHair', 'arm', 'band', 'sleeve', 'cape', 'hand', 'palm', 'held', 'strand', 'charm', 'leg', 'foot', 'onLeg', 'onFoot', 'pelvis', 'skirt', 'ornament'])
const ON_ARM: ReadonlySet<string> = new Set<VnextRole>(['arm', 'band', 'sleeve', 'cape', 'hand', 'palm', 'held'])
const ON_LEG: ReadonlySet<string> = new Set<VnextRole>(['leg', 'foot', 'onLeg', 'onFoot'])

/** Whether a part goes with one of the legs. */
export function isOnLeg(role: VnextRole): boolean {
  return ON_LEG.has(role)
}

/** Whether a part is of what a figure has from the waist down, and moves with the hips and feet. */
export function isLow(role: VnextRole): boolean {
  return ON_LEG.has(role) || role === 'pelvis' || role === 'skirt'
}

/** Whether a part goes with an arm and is posed with it. */
export function isOnArm(role: VnextRole): boolean {
  return ON_ARM.has(role)
}

/** Whether a part is of the head, and gives way to a head of its own (face.ts). */
export function isOfHead({ role, strand }: Pick<VnextPart, 'role' | 'strand'>): boolean {
  return role === 'head' || role === 'backHair' || strand?.from === 'head'
}

/** A drawing's height at most: its heights are gone through one by one. */
const MOST_HEIGHT = 16384
/** A thigh is felt by the skirt in as many pieces as it has measures. */
const MOST_THIGH = 64
/** Columns of a drawing at most that a sleeve's edges are told for. */
const MOST_COLUMNS = 4096
/** Vertices of a skirt at most: each is put outside the thighs in every frame. */
const MOST_SKIRT = 24576
/** Vertices of the garments times the skirt's, at most: for each of a coat's the nearest of the skirt's are looked for. */
const MOST_PAIRS = 2 ** 30
/** Parts at most: a tag has 8 bits for them, of which 0 is nothing and 255 a painted head. */
const MOST_PARTS = 254
/** Rings of a surface round an arm at most: a sleeve's are smoothed over one another. */
const MOST_RINGS = 1024
/** The shared arm's heights that something on an arm may lie between. */
const ARM_LOW = -2048
const ARM_HIGH = 1024

/** Joints of what hangs on the head at most, and bodies it keeps out of: both are gone through many times a frame. */
const MOST_JOINTS = 32
const MOST_SOLIDS = 16
/** Joints times solids, one more for none, over all of a figure's ornaments: what a step of them takes to work out. */
const MOST_SWINGING = 1024

function head(value: unknown, format: string): Json {
  const manifest = object(value, 'manifest')
  if (manifest.format !== format) throw new VnextPackageError('format', `This is not a ${format} package`)
  if (manifest.version !== VNEXT_VERSION) throw new VnextPackageError('version', `This player reads version ${VNEXT_VERSION} of ${format}, not ${String(manifest.version)}`)
  return manifest
}

/** What lies on an arm is about as long as one; what lies on the trunk is well short of the viewer. */
function within({ min, max }: VnextAccessor, onArm: boolean, deepest: number, field: string): void {
  if (onArm ? min![1]! < ARM_LOW || max![1]! > ARM_HIGH : Math.max(Math.abs(min![2]!), Math.abs(max![2]!)) > deepest) throw new VnextPackageError(field, 'This figure package has a surface that reaches too far')
}

/** Two numbers to a column of the drawing. */
function columns(value: unknown, bytes: number, field: string): void {
  const count = accessor(value, 'u16', 2, bytes, field)
  if (count < 1 || count > MOST_COLUMNS) throw new VnextPackageError(field, `This figure package needs 1 to ${MOST_COLUMNS} columns`)
}

function readLegs(value: unknown): Json {
  const legs = object(value, 'legs')
  numbers([legs.height, legs.waist, legs.crotch], 3, 'legs')
  above(legs.crotch, legs.waist as number, 'legs.crotch')
  above(legs.height, legs.crotch as number, 'legs.height')
  if ((legs.height as number) > MOST_HEIGHT) throw new VnextPackageError('legs.height', `This figure package has a drawing more than ${MOST_HEIGHT} high`)
  if (typeof legs.trousers !== 'boolean') throw new VnextPackageError('legs.trousers', 'This figure package is malformed')
  if (!Array.isArray(legs.bones) || legs.bones.length !== 2) throw new VnextPackageError('legs.bones', 'This figure package needs two legs')
  legs.bones.forEach((each, i) => {
    const field = `legs.bones[${i}]`
    const bone = object(each, field)
    for (const joint of ['hip', 'knee', 'ankle']) numbers(bone[joint], 2, `${field}.${joint}`)
    numbers(bone.widths, 3, `${field}.widths`)
    if (!Array.isArray(bone.thigh) || bone.thigh.length < 3 || bone.thigh.length > MOST_THIGH) throw new VnextPackageError(`${field}.thigh`, `This figure package needs 3 to ${MOST_THIGH} numbers`)
    numbers(bone.thigh, bone.thigh.length, `${field}.thigh`)
    above((bone.knee as number[])[1], (bone.hip as number[])[1]!, `${field}.knee`)
    above((bone.ankle as number[])[1], (bone.knee as number[])[1]!, `${field}.ankle`)
  })
  const [left, right] = legs.bones as VnextLeg[]
  above(right!.hip[0], left!.hip[0], 'legs.bones[1].hip')
  return legs
}

/** What the player relies on of an outline that something of so many pieces slides along. */
function readOutline(outline: Json, pieces: number, field: string): void {
  if (outline.on !== 'trunk') throw new VnextPackageError(`${field}.on`, 'This figure package has the outline of something that is not the trunk')
  numbers([outline.top, outline.step], 2, field)
  above(outline.step, 0, `${field}.step`)
  rows(outline.rows, 4, 2, `${field}.rows`)
  ;(outline.rows as number[][]).forEach((row, i) => row.slice(1).forEach(v => above(v, 0, `${field}.rows[${i}]`)))
  rows(outline.gaps, 2, pieces, `${field}.gaps`)
  if ((outline.gaps as unknown[]).length !== pieces) throw new VnextPackageError(`${field}.gaps`, `This figure package needs ${pieces} rows`)
}

/** What the player relies on of an ornament. */
function readOrnament(value: unknown, atlas: Json, drawn: VnextAccessor, bytes: number, field: string, own: unknown): Json {
  const { count } = drawn
  const o = object(value, field)
  if (typeof o.key !== 'string' || o.key === '') throw new VnextPackageError(`${field}.key`, 'This figure package has an ornament without a key')
  if (o.from !== undefined && typeof o.from !== 'string') throw new VnextPackageError(`${field}.from`, 'This figure package is malformed')
  const seat = object(o.seat, `${field}.seat`)
  for (const way of ['at', 'out', 'up']) numbers(seat[way], 3, `${field}.seat.${way}`)
  const [out, up] = [seat.out, seat.up] as number[][]
  const along = out!.reduce((sum, v, z) => sum + v * up![z]!, 0)
  // Taken along they are told anew from both; on one line, or of no length, they would tell of no turn.
  if ([out!, up!].some(way => Math.abs(Math.hypot(...way) - 1) > 0.01) || Math.abs(along) > 0.5) throw new VnextPackageError(`${field}.seat`, 'This figure package has an ornament whose seat has no way out or up')
  numbers(o.box, 4, `${field}.box`)
  const [left, top, right, bottom] = o.box as number[]
  above(right, left!, `${field}.box`)
  above(bottom, top!, `${field}.box`)
  numbers([o.fine], 1, `${field}.fine`)
  above(o.fine, 0, `${field}.fine`)
  if (o.window !== undefined) picture(o.window, atlas, `${field}.window`)
  if (o.windowFine !== undefined) {
    numbers([o.windowFine], 1, `${field}.windowFine`)
    above(o.windowFine, 0, `${field}.windowFine`)
  }
  for (const is of ['ownPicture', 'onEar', 'goesRound']) {
    if (o[is] !== undefined && typeof o[is] !== 'boolean') throw new VnextPackageError(`${field}.${is}`, 'This figure package is malformed')
  }
  if (o.goesRound && o.swing !== undefined) throw new VnextPackageError(`${field}.goesRound`, 'This figure package has an ornament that hangs and goes round the head')
  if (o.armFronts !== undefined) {
    numbers(o.armFronts, 2, `${field}.armFronts`)
    if ((o.armFronts as number[]).some(share => share < 0 || share > 1)) throw new VnextPackageError(`${field}.armFronts`, 'This figure package has glasses with more of an arm before the hair than there is')
  }
  if (o.armsUnder !== undefined && !(Array.isArray(o.armsUnder) && o.armsUnder.length === 2 && o.armsUnder.every(under => under === null || (Array.isArray(under) && under.every(name => typeof name === 'string' && name !== ''))))) throw new VnextPackageError(`${field}.armsUnder`, 'This figure package is malformed')
  if (o.armTips !== undefined) {
    if (!Array.isArray(o.armTips) || o.armTips.length !== 2) throw new VnextPackageError(`${field}.armTips`, 'This figure package is malformed')
    o.armTips.forEach((tip, i) => {
      if (tip === null) return
      picture(tip, atlas, `${field}.armTips[${i}]`)
      numbers([(tip as Json).fine], 1, `${field}.armTips[${i}].fine`)
      above((tip as Json).fine, 0, `${field}.armTips[${i}].fine`)
    })
  }
  if (o.armRests !== undefined) {
    if (!Array.isArray(o.armRests) || o.armRests.length !== 2) throw new VnextPackageError(`${field}.armRests`, 'This figure package is malformed')
    o.armRests.forEach((rest, i) => {
      if (rest === null) return
      numbers(rest, 3, `${field}.armRests[${i}]`)
      if ((rest as number[])[2]! >= (seat.at as number[])[2]!) throw new VnextPackageError(`${field}.armRests[${i}]`, 'This figure package has the arm of glasses lie on an ear before them')
    })
  }
  if (o.nods !== undefined) {
    numbers(o.nods, 2, `${field}.nods`)
    if ((o.nods as number[]).some(nod => nod < 0 || nod > 1)) throw new VnextPackageError(`${field}.nods`, 'This figure package has glasses nodded further than a head goes')
  }
  if (o.turned !== undefined) {
    numbers([o.turned], 1, `${field}.turned`)
    above(o.turned, 0, `${field}.turned`)
    if (!o.ownPicture || (o.turned as number) * (o.fine as number) >= (object(own, `${field}.turned`).h as number)) throw new VnextPackageError(`${field}.turned`, 'This figure package has a second picture of an ornament where there is none')
  }
  if (o.swing === undefined) {
    if (o.sides !== undefined) throw new VnextPackageError(`${field}.sides`, 'This figure package has sides on an ornament that does not hang')
    return o
  }
  const at = `${field}.swing`
  const swing = object(o.swing, at)
  rows(swing.joints, 3, 2, `${at}.joints`)
  const joints = swing.joints as number[][]
  if (joints.length > MOST_JOINTS) throw new VnextPackageError(`${at}.joints`, `This figure package has an ornament of more than ${MOST_JOINTS} joints`)
  joints.forEach((joint, i) => i > 0 && above(Math.hypot(...joint.map((v, z) => v - joints[i - 1]![z]!)), 1e-3, `${at}.joints[${i}]`))
  if (drawn.min![2]! < 0 || drawn.max![2]! > joints.length - 2) throw new VnextPackageError(`${field.replace(/\.ornament$/, '')}.drawn`, 'This figure package has an ornament with a vertex on a piece it does not have')
  for (const each of ['masses', 'radii']) {
    numbers(swing[each], joints.length - 1, `${at}.${each}`)
    ;(swing[each] as number[]).forEach((v, i) => above(v, 0, `${at}.${each}[${i}]`))
  }
  numbers([swing.metre], 1, `${at}.metre`)
  above(swing.metre, 0, `${at}.metre`)
  if (!Array.isArray(swing.solids) || swing.solids.length > MOST_SOLIDS) throw new VnextPackageError(`${at}.solids`, `This figure package needs a list of at most ${MOST_SOLIDS}`)
  swing.solids.forEach((value, i) => {
    const solid = object(value, `${at}.solids[${i}]`)
    if (solid.on !== 'head' && solid.on !== 'trunk') throw new VnextPackageError(`${at}.solids[${i}].on`, 'This figure package is malformed')
    numbers(solid.at, 3, `${at}.solids[${i}].at`)
    if (solid.rows !== undefined) return readOutline(solid, joints.length - 1, `${at}.solids[${i}]`)
    numbers(solid.radii, 3, `${at}.solids[${i}].radii`)
    ;(solid.radii as number[]).forEach(v => above(v, 0, `${at}.solids[${i}].radii`))
  })
  if (swing.lies === true) throw new VnextPackageError(`${at}.lies`, 'This figure package is of an earlier make, and has to be packed again')
  if (swing.lies !== undefined) {
    if (!Array.isArray(swing.lies) || swing.lies.length !== joints.length) throw new VnextPackageError(`${at}.lies`, 'This figure package has an ornament that does not say where all of it lies')
    swing.lies.forEach((value, i) => {
      const hair = object(value, `${at}.lies[${i}]`)
      for (const each of ['at', 'out']) numbers(hair[each], 3, `${at}.lies[${i}].${each}`)
      if (Math.abs(Math.hypot(...hair.out as number[]) - 1) > 0.01) throw new VnextPackageError(`${at}.lies[${i}].out`, 'This figure package has an ornament that lies on hair with no way out')
    })
  }
  if (swing.round !== undefined && (!Array.isArray(swing.round) || swing.round.length !== joints.length - 1 || !swing.round.every(v => typeof v === 'boolean'))) throw new VnextPackageError(`${at}.round`, 'This figure package is malformed')
  if (accessor(o.sides, 'u16', 2, bytes, `${field}.sides`) !== count) throw new VnextPackageError(`${field}.sides`, 'This figure package has a vertex without its side')
  return o
}

/** Whether the second of the two numbers to a vertex is a share: from 0 to 1, but for what rounding makes of that. */
function shares({ min, max }: VnextAccessor): boolean {
  return min![1]! >= -1e-3 && max![1]! <= 1 + 1e-3
}

/** What the player relies on of a surface of the legs. */
function lowRings(p: Json, count: number, atlas: Json, bytes: number, field: string): void {
  // A skirt's net has a point to every other vertex.
  if (p.ring === undefined || (p.ring as number) % 2 !== 0 || count < 2 * (p.ring as number)) throw new VnextPackageError(`${field}.ring`, 'This figure package has a part of the legs not made of rings')
  if (p.once !== undefined && (typeof p.once !== 'boolean' || p.role === 'skirt' || p.plain === undefined)) throw new VnextPackageError(`${field}.once`, 'This figure package lays out flat what it has no picture for')
  if (p.role !== 'skirt') {
    if (p.open !== undefined) throw new VnextPackageError(field, 'This figure package opens a part that is not a skirt')
    return
  }
  if ((p.positions as VnextAccessor).count > MOST_SKIRT) throw new VnextPackageError(`${field}.positions`, `This figure package has a skirt of more than ${MOST_SKIRT} vertices`)
  picture(p.plain, atlas, `${field}.plain`)
  if (accessor(p.hem, 'u16', 1, bytes, `${field}.hem`) !== (p.plain as VnextPicture).w) throw new VnextPackageError(`${field}.hem`, 'This figure package has a hem that is not as wide as its skirt')
  if (p.hemEven !== undefined) numbers([p.hemEven], 1, `${field}.hemEven`)
}

/** The edges of garments of these parts. */
function readEdges(value: unknown, parts: readonly Json[]): void {
  if (value === undefined) return
  if (!Array.isArray(value) || value.length > MOST_PARTS) throw new VnextPackageError('edges', `This figure package needs a list of at most ${MOST_PARTS}`)
  value.forEach((one, i) => {
    const field = `edges[${i}]`
    const { part, kind, line, far, closed, inward, color, lineColor } = object(one, field)
    if (!parts.some(p => p.name === part && p.positions !== undefined && !isOnLeg(p.role as VnextRole))) throw new VnextPackageError(`${field}.part`, 'This figure package has an edge of a part it does not have')
    if (!EDGES.has(kind)) throw new VnextPackageError(`${field}.kind`, 'This figure package has an edge this player does not know')
    if (!Array.isArray(line) || line.length < 2 || line.length > MOST_ON_EDGE) throw new VnextPackageError(`${field}.line`, `This figure package needs an edge of 2 to ${MOST_ON_EDGE} places`)
    line.forEach((at, j) => numbers(at, 2, `${field}.line[${j}]`))
    if (!Array.isArray(far) || far.length !== line.length || !far.every(v => v === 0 || v === 1)) throw new VnextPackageError(`${field}.far`, 'This figure package has an edge without its side')
    if (typeof closed !== 'boolean' || (inward !== 1 && inward !== -1)) throw new VnextPackageError(field, 'This figure package has a malformed edge')
    const colors = Array.isArray(color) ? color : [color]
    if ((Array.isArray(color) && color.length !== line.length) || ![...colors, ...(lineColor === undefined ? [] : [lineColor])].every(c => typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c))) throw new VnextPackageError(`${field}.color`, 'This figure package has an edge without its colour')
  })
}

/** How far down garments that open in front are painted. */
function readHems(value: unknown, parts: readonly Json[]): void {
  if (value === undefined) return
  for (const [name, one] of Object.entries(object(value, 'hems'))) {
    const field = `hems.${name}`
    const { ring, hem, open } = object(one, field)
    if (!parts.some(p => p.name === name && p.role === 'trunk')) throw new VnextPackageError(field, 'This figure package has a hem of a part it does not have')
    if (!Number.isInteger(ring) || (ring as number) < 3 || (ring as number) > MOST_COLUMNS) throw new VnextPackageError(`${field}.ring`, `This figure package needs a ring of 3 to ${MOST_COLUMNS}`)
    numbers(hem, ring as number, `${field}.hem`)
    if (open === undefined) continue
    if (!Array.isArray(open) || open.length > MOST_COLUMNS) throw new VnextPackageError(`${field}.open`, `This figure package needs a list of at most ${MOST_COLUMNS}`)
    open.forEach((at, i) => {
      numbers(at, 3, `${field}.open[${i}]`)
      if (!Number.isInteger(at[0]) || at[0] < 0 || at[0] >= (ring as number)) throw new VnextPackageError(`${field}.open[${i}]`, 'This figure package has a hem open where it has no column')
    })
  }
}

/** What she was lit by, and what of that is known of her garments. */
function readLight(value: unknown, atlas: Json, parts: Json[]): void {
  if (value === undefined) return
  const fail = (field: string, why: string): never => { throw new VnextPackageError(`light.${field}`, why) }
  const light = object(value, 'light')
  numbers(light.from, 3, 'light.from')
  if (Math.abs(Math.hypot(...light.from as number[]) - 1) > 0.01) fail('from', 'This figure package has a direction that is not a unit long')
  if (light.shape !== undefined) {
    const shape = object(light.shape, 'light.shape')
    fileName(shape.file, 'light.shape.file')
    if (shape.width !== Math.ceil(atlas.width as number / 4) || shape.height !== Math.ceil(atlas.height as number / 4)) fail('shape', 'This figure package has its small pieces told otherwise than its atlas is laid out')
  }
  if (light.seams !== undefined) {
    if (!Array.isArray(light.seams) || light.seams.length > MOST_SEAMS) return fail('seams', `This figure package needs a list of at most ${MOST_SEAMS}`)
    const pairs = new Set<string>()
    for (const [i, one] of light.seams.entries()) {
      const field = `seams[${i}]`
      const { between, color, width, on, inside } = object(one, `light.${field}`)
      if (!Array.isArray(between) || between.length !== 2 || between[0] === between[1] || !between.every(name => parts.some(p => p.name === name)) || pairs.has([...between].sort().join('|'))) return fail(`${field}.between`, 'This figure package has a line between two parts it does not have, or has it twice')
      pairs.add([...between].sort().join('|'))
      numbers(color, 3, `light.${field}.color`)
      numbers([width, inside], 2, `light.${field}.width`)
      if ((color as number[]).some(v => v < 0 || v > 1) || (width as number) <= 0 || (width as number) > 8 || !between.includes(on) || (inside as number) < 0 || (inside as number) > 16) fail(field, 'This figure package has a line no drawing has')
    }
  }
  if (light.garments === undefined && light.marks === undefined && light.of === undefined) return
  if (!Array.isArray(light.garments) || light.garments.length === 0 || light.garments.length > MOST_LIT) return fail('garments', `This figure package needs a list of at most ${MOST_LIT}`)
  const ids = new Set<unknown>()
  for (const [i, one] of light.garments.entries()) {
    const field = `garments[${i}]`
    const { id, kind, base, dark, light: bright, least, most, deepest = least, tone, color } = object(one, `light.${field}`)
    if (typeof id !== 'string' || id === '' || ids.has(id)) fail(`${field}.id`, 'This figure package has a garment without a name of its own')
    ids.add(id)
    if (typeof kind !== 'string' || !Object.hasOwn(TAKES, kind)) fail(`${field}.kind`, 'This figure package has a garment of something this player does not know')
    const told = [base, dark, bright, least, most, deepest]
    numbers(told, 6, `light.${field}`)
    const [b, d, l, low, high, deep] = told as [number, number, number, number, number, number]
    if (!(b > 0 && b <= 1 && low > 0 && low <= 1 && deep > 0 && deep <= 1 && d >= low && d <= 1 && l >= 1 && l <= 8 && high >= 1 && high <= 8)) fail(field, 'This figure package has a garment lighter or darker than can be')
    numbers(tone, 3, `light.${field}.tone`)
    if ((tone as number[]).some(v => v < 0 || v > 4)) fail(`${field}.tone`, 'This figure package has a shade of no colour')
    if (color !== undefined) {
      numbers(color, 3, `light.${field}.color`)
      if ((color as number[]).some(v => v < 0 || v > 1) || !(color as number[]).some(v => v > 0)) fail(`${field}.color`, 'This figure package has a garment of no colour')
    }
  }
  const marks = object(light.marks, 'light.marks')
  fileName(marks.file, 'light.marks.file')
  if (marks.width !== Math.ceil(atlas.width as number / 2) || marks.height !== Math.ceil(atlas.height as number / 2)) fail('marks', 'This figure package has its garments marked otherwise than its atlas is laid out')
  for (const [name, own] of Object.entries(object(light.of, 'light.of'))) {
    if (!Array.isArray(own) || own.length === 0 || new Set(own).size !== own.length || !own.every(id => ids.has(id)) || !parts.some(p => p.name === name)) fail('of', 'This figure package has a part of a garment it does not have')
  }
}

const OF_HEAD: ReadonlySet<VnextRole> = new Set<VnextRole>(['head', 'backHair', 'strand', 'ornament', 'hand', 'palm'])

/** What is sewn on what is worn on the trunk, and to what: nothing, in the end, to itself. */
function readHangs(parts: readonly Json[]): void {
  // What is her head's goes by itself, and is worn by nothing.
  const all = parts.filter(p => p.positions !== undefined && !OF_HEAD.has(p.role as VnextRole))
  const worn = new Map(all.map(p => [p.name, p]))
  const hangs = new Set(all.filter(p => p.role === 'trunk' || p.role === 'charm').map(p => p.name))
  const charms = new Set(all.filter(p => p.role === 'charm').map(p => p.name))
  const layers = new Map(all.map(({ name, hang }) => [name, Number((Array.isArray(hang) ? hang[0] : hang as Json | undefined)?.layer ?? 0)]))
  const sewnTo = new Map<unknown, unknown[]>()
  parts.forEach((p, i) => {
    if (p.sewn !== undefined) {
      if (!Array.isArray(p.sewn) || p.sewn.length > MOST_PARTS) throw new VnextPackageError(`parts[${i}].sewn`, `This figure package needs a list of at most ${MOST_PARTS}`)
      p.sewn.forEach((one, j) => {
        if (typeof object(one, `parts[${i}].sewn[${j}]`).to !== 'string') throw new VnextPackageError(`parts[${i}].sewn[${j}].to`, 'This figure package has a part sewn to nothing')
      })
    }
    if (p.hang === undefined) return
    const all = Array.isArray(p.hang) ? p.hang : [p.hang]
    if (!hangs.has(p.name) || all.length === 0 || all.length > MOST_PARTS) throw new VnextPackageError(`parts[${i}].hang`, 'This figure package has a part that hangs where nothing is worn')
    all.forEach((one, j) => {
      const field = `parts[${i}].hang[${j}]`
      const { to, at, free, over, down, layer } = object(one, field)
      // An ornament may hang from another; no cloth does.
      if (to !== 'body' && (!worn.has(to) || (charms.has(to) && !charms.has(p.name)))) throw new VnextPackageError(`${field}.to`, 'This figure package has a part sewn to one it does not have')
      numbers([layer], 1, `${field}.layer`)
      const on = Array.isArray(over) ? over : over === undefined ? [] : [over]
      if (!on.every(name => name === 'body' || (worn.has(name) && name !== p.name)) || new Set(on).size !== on.length) throw new VnextPackageError(`${field}.over`, 'This figure package has a part that lies on one it does not have')
      if (Array.isArray(over) && (on.length === 0 || on.some(name => name !== 'body' && layers.get(name)! >= (layer as number)))) throw new VnextPackageError(`${field}.over`, 'This figure package has a part that lies on what lies over it')
      for (const [key, line] of [['at', at], ['free', free], ['down', down]] as const) {
        if (line === undefined) continue
        if (!Array.isArray(line) || line.length === 0 || line.length > MOST_ON_EDGE) throw new VnextPackageError(`${field}.${key}`, `This figure package needs a line of 1 to ${MOST_ON_EDGE} places`)
        line.forEach((place, n) => {
          const sided = key !== 'down' && Array.isArray(place) && place.length === 3
          numbers(place, sided ? 3 : 2, `${field}.${key}[${n}]`)
          if (sided && place[2] !== 0 && place[2] !== 1) throw new VnextPackageError(`${field}.${key}[${n}]`, 'This figure package has a place that is neither before nor behind')
        })
      }
      if (free !== undefined && at === undefined) throw new VnextPackageError(`${field}.at`, 'This figure package has a part that is free, and sewn on nowhere')
      if (charms.has(p.name) && at === undefined) throw new VnextPackageError(`${field}.at`, 'This figure package has an ornament that hangs from no place')
      if (free !== undefined && to !== 'body' && down === undefined && ((at as unknown[]).length < 2 || (free as unknown[]).length < 2)) throw new VnextPackageError(field, 'This figure package has a part sewn on by less than a line')
      if (down !== undefined) {
        const [a, b] = down as [number, number][]
        if ((down as unknown[]).length !== 2 || (a![0] === b![0] && a![1] === b![1])) throw new VnextPackageError(`${field}.down`, 'This figure package has a part that hangs no way')
      }
      sewnTo.set(p.name, [...sewnTo.get(p.name) ?? [], to])
    })
    // What hangs has to say so: left out, it would stand there as if nailed on, and nobody would be told.
    if (charms.has(p.name) && !all.some((one) => {
      const { to, at, free } = one as Json
      const [first, last] = [(at as unknown[][])[0]!, (at as unknown[][]).at(-1)!]
      return free !== undefined || charms.has(to) || ((at as unknown[]).length > 2 && first.every((v, k) => v === last[k]))
    })) {
      throw new VnextPackageError(`parts[${i}].hang`, 'This figure package has an ornament that hangs, and does not tell where it is free, nor goes all the way round')
    }
  })
  const held = new Set<unknown>(['body'])
  for (let on = true; on;) {
    on = false
    for (const name of worn.keys()) {
      if (held.has(name) || !(sewnTo.get(name) ?? []).every(to => held.has(to))) continue
      held.add(name)
      on = true
    }
  }
  if (held.size <= worn.size) throw new VnextPackageError('parts', 'This figure package has a part sewn to itself')
}

/** The manifest, once everything the player relies on is there; throws a VnextPackageError naming the first thing that is not. */
export function readVnextManifest(value: unknown): VnextManifest {
  const m = head(value, VNEXT_FORMAT)
  const drawing = object(m.drawing, 'drawing')
  numbers([drawing.height, drawing.offsetX, drawing.distance], 3, 'drawing')
  numbers(drawing.center, 2, 'drawing.center')
  above(drawing.height, 0, 'drawing.height')
  if ((drawing.height as number) > MOST_HEIGHT) throw new VnextPackageError('drawing.height', `This figure package has a drawing more than ${MOST_HEIGHT} high`)
  if (drawing.pixelsPerMm !== undefined) {
    numbers([drawing.pixelsPerMm], 1, 'drawing.pixelsPerMm')
    above(drawing.pixelsPerMm, 0, 'drawing.pixelsPerMm')
  }
  if (drawing.ink !== undefined) {
    const ink = object(drawing.ink, 'drawing.ink')
    for (const kind of ['cloth', 'skin']) {
      const line = object(ink[kind], `drawing.ink.${kind}`)
      numbers(line.tone, 3, `drawing.ink.${kind}.tone`)
      numbers([line.width], 1, `drawing.ink.${kind}.width`)
      if ((line.tone as number[]).some(v => v < 0 || v > 1) || (line.width as number) <= 0 || (line.width as number) > 8) throw new VnextPackageError(`drawing.ink.${kind}`, 'This figure package has a line no drawing has')
    }
  }
  // Nearer than this, an arm held out would reach the viewer.
  if ((drawing.distance as number) < (drawing.height as number)) throw new VnextPackageError('drawing.distance', 'This figure package has its viewer nearer than the drawing is high')
  const l = object(m.landmarks, 'landmarks')
  const heights = [l.chin, l.collar, l.shoulder, l.armpit, l.waist, drawing.height] as number[]
  numbers(heights, 6, 'landmarks')
  if (heights.some((y, i) => i > 0 && y <= heights[i - 1]!)) throw new VnextPackageError('landmarks', 'This figure package has its heights out of order')
  const outline = object(m.outline, 'outline')
  rows(outline.trunk, 4, 2, 'outline.trunk')
  rows(outline.lower, 4, 2, 'outline.lower')
  rising(outline.trunk as [number, ...number[]][], 'outline.trunk')
  rising(outline.lower as [number, ...number[]][], 'outline.lower')
  if (!Array.isArray(m.arms) || m.arms.length !== 2) throw new VnextPackageError('arms', 'This figure package needs two arms')
  m.arms.forEach((value, i) => {
    const field = `arms[${i}]`
    const arm = object(value, field)
    numbers(arm.shoulder, 3, `${field}.shoulder`)
    numbers(arm.elbow, 2, `${field}.elbow`)
    numbers(arm.wrist, 2, `${field}.wrist`)
    numbers(arm.lean, 2, `${field}.lean`)
    if (arm.curl !== undefined) {
      if (!Array.isArray(arm.curl) || arm.curl.length !== 5) throw new VnextPackageError(`${field}.curl`, 'This figure package needs a hand of five fingers')
      arm.curl.forEach((finger, f) => numbers(finger, f < 4 ? 4 : 6, `${field}.curl[${f}]`))
    }
    numbers([arm.scale, arm.width, arm.hang], 3, field)
    above(arm.scale, 0, `${field}.scale`)
    above(arm.width, 0, `${field}.width`)
    const [, shoulderY] = arm.shoulder as number[]
    const [, elbowY] = arm.elbow as number[]
    above(elbowY, -shoulderY!, `${field}.elbow`)
    above((arm.wrist as number[])[1], elbowY!, `${field}.wrist`)
    rows(arm.opening, 2, 2, `${field}.opening`)
    const hand = object(arm.hand, `${field}.hand`)
    numbers([hand.length, hand.wrist, hand.breadth, hand.thin ?? 1], 4, `${field}.hand`)
    if (hand.reach !== undefined) numbers(hand.reach, 2, `${field}.hand.reach`)
    if (hand.hanging !== undefined) {
      const hanging = object(hand.hanging, `${field}.hand.hanging`)
      numbers([hanging.length, hanging.wrist, hanging.breadth, hanging.out, hanging.thin ?? 1], 5, `${field}.hand.hanging`)
      numbers(hanging.reach, 2, `${field}.hand.hanging.reach`)
    }
    numbers(hand.tone, 3, `${field}.hand.tone`)
    numbers(hand.wristTone, 3, `${field}.hand.wristTone`)
    if (hand.paint !== undefined) {
      const paint = object(hand.paint, `${field}.hand.paint`)
      for (const name of ['light', 'shade', 'flush'] as const) numbers(paint[name], 3, `${field}.hand.paint.${name}`)
    }
  })
  if (new Set(m.arms.map(arm => (arm as VnextArm).hand.paint === undefined)).size > 1) throw new VnextPackageError('arms', 'This figure package has one hand painted by its shape and one not')
  const legs = m.legs === undefined ? undefined : readLegs(m.legs)
  const geometry = object(m.geometry, 'geometry')
  fileName(geometry.file, 'geometry.file')
  if (!Number.isInteger(geometry.bytes)) throw new VnextPackageError('geometry.bytes', 'This figure package is malformed')
  const atlas = object(m.atlas, 'atlas')
  for (const [field, image] of [['atlas', atlas], ...(m.blood === undefined ? [] : [['blood', object(m.blood, 'blood')]])] as [string, Json][]) {
    fileName(image.file, `${field}.file`)
    if (![image.width, image.height].every(n => Number.isInteger(n) && (n as number) > 0)) throw new VnextPackageError(field, 'This figure package is malformed')
    if (image.width !== atlas.width || image.height !== atlas.height) throw new VnextPackageError(field, 'This figure package has its blood laid out otherwise than its atlas')
  }
  if (!Array.isArray(m.parts)) throw new VnextPackageError('parts', 'This figure package has no parts')
  if (m.parts.length > MOST_PARTS) throw new VnextPackageError('parts', `This figure package has more than ${MOST_PARTS} parts`)
  const bytes = geometry.bytes as number
  // What her garments are made of may be told wrongly: she then goes without (unreadGarments).
  if (Array.isArray(m.garments) && m.garments.length > MOST_PARTS) throw new VnextPackageError('garments', `This figure package needs a list of at most ${MOST_PARTS}`)
  if (m.garmentsOnTrial !== undefined && m.garmentsOnTrial !== true) throw new VnextPackageError('garmentsOnTrial', 'This figure package is malformed')
  m.parts.forEach((value, i) => {
    const field = `parts[${i}]`
    const p = object(value, field)
    if (typeof p.name !== 'string' || !ROLES.has(p.role as string) || !MATERIALS.has(p.material as string)) throw new VnextPackageError(field, 'This figure package has a part this player does not know')
    numbers([p.bias], 1, `${field}.bias`)
    if (p.coat !== undefined && (p.coat !== true || p.role !== 'trunk' || p.material !== 'garment')) throw new VnextPackageError(`${field}.coat`, 'This figure package names a coat that is no garment on the trunk')
    const role = p.role as VnextRole
    const strand = role === 'strand' ? object(p.strand, `${field}.strand`) : undefined
    const beside = role === 'charm' && p.from !== undefined
    if (p.from !== undefined && (role !== 'charm' || !legs || !['foot', 'leg'].includes(p.from as string))) throw new VnextPackageError(`${field}.from`, 'This figure package has something hanging from what it does not have')
    const sided = isOnArm(role) || isOnLeg(role) || strand?.from === 'arm' || beside
    if (sided ? p.side !== 0 && p.side !== 1 : p.side !== undefined) throw new VnextPackageError(`${field}.side`, sided ? 'This figure package has an arm’s or a leg’s part without its side' : 'This figure package gives a side to a part of no arm or leg')
    if (isLow(role) && !legs) throw new VnextPackageError(`${field}.role`, 'This figure package has a part of legs it does not have')
    if (role === 'hand') return
    if (role === 'palm' ? p.positions !== undefined : p.handVertices !== undefined) throw new VnextPackageError(field, 'This figure package has a part placed two ways')
    const count = role === 'palm' ? accessor(p.handVertices, 'index16', 1, bytes, `${field}.handVertices`) : accessor(p.positions, 'u16', 3, bytes, `${field}.positions`)
    if (accessor(p.drawn, 'u16', 3, bytes, `${field}.drawn`) !== count) throw new VnextPackageError(`${field}.drawn`, 'This figure package has a vertex without its place in the drawing')
    accessor(p.triangles, 'index16', 3, bytes, `${field}.triangles`)
    if (role !== 'palm') within(p.positions as VnextAccessor, isOnArm(role), (drawing.distance as number) / 2, `${field}.positions`)
    picture(p.picture, atlas, `${field}.picture`)
    if (p.plain !== undefined) picture(p.plain, atlas, `${field}.plain`)
    if (p.back !== undefined) picture(p.back, atlas, `${field}.back`)
    if (p.behind !== undefined) {
      if (!['skirt', 'leg', 'foot'].includes(role)) throw new VnextPackageError(`${field}.behind`, 'This figure package has a far side of a part that has none of its own')
      picture(p.behind, atlas, `${field}.behind`)
    }
    if (p.once !== undefined && !isLow(role)) throw new VnextPackageError(`${field}.once`, 'This figure package lays out flat a part that is not of the legs')
    if (p.flanks !== undefined) {
      const { left, right, radian, until } = (p.flanks ?? {}) as Record<string, unknown>
      numbers([left, right, radian, until], 4, `${field}.flanks`)
      if (role !== 'skirt' || p.behind === undefined || !((radian as number) > 0) || !((left as number) < (right as number)) || !((until as number) > Math.PI / 2 && (until as number) <= Math.PI)) throw new VnextPackageError(`${field}.flanks`, 'This figure package has sides laid out flat that are none')
    }
    if (p.ring !== undefined && !(Number.isInteger(p.ring) && (p.ring as number) >= 3 && count % (p.ring as number) === 0 && count / (p.ring as number) <= MOST_RINGS)) throw new VnextPackageError(`${field}.ring`, 'This figure package has a broken ring')
    if ((role === 'sleeve' || role === 'arm') && p.ring === undefined) throw new VnextPackageError(`${field}.ring`, 'This figure package has an arm or a sleeve not made of rings')
    if (p.raised !== undefined) {
      if (role !== 'sleeve') throw new VnextPackageError(`${field}.raised`, 'This figure package raises a part that is not a sleeve')
      const raised = object(p.raised, `${field}.raised`)
      picture(raised.picture, atlas, `${field}.raised.picture`)
      picture(p.back, atlas, `${field}.back`)
      if (raised.lining !== undefined) numbers(raised.lining, 3, `${field}.raised.lining`)
      columns(raised.edges, bytes, `${field}.raised.edges`)
      if (raised.around !== undefined) picture(raised.around, atlas, `${field}.raised.around`)
    }
    if (p.lining !== undefined) numbers(p.lining, 3, `${field}.lining`)
    if (p.aroundBack !== undefined && (role !== 'trunk' || p.back === undefined || p.neck !== undefined || accessor(p.aroundBack, 'u16', 2, bytes, `${field}.aroundBack`) !== count || !shares(p.aroundBack as VnextAccessor))) throw new VnextPackageError(`${field}.aroundBack`, 'This figure package has a back that goes on round what has none')
    if (p.covered !== undefined) {
      if (role !== 'arm') throw new VnextPackageError(`${field}.covered`, 'This figure package covers a part that is not an arm')
      columns(p.covered, bytes, `${field}.covered`)
    }
    if (p.hem !== undefined && role !== 'skirt') throw new VnextPackageError(`${field}.hem`, 'This figure package has a hem that is not a skirt’s')
    if (isLow(role)) lowRings(p, count, atlas, bytes, field)
    if (p.neck !== undefined) {
      if (role !== 'body') throw new VnextPackageError(`${field}.neck`, 'This figure package has a neck that is not the body’s')
      rows(p.neck, 3, 2, `${field}.neck`)
      rising(p.neck as [number, ...number[]][], `${field}.neck`)
    }
    if ((role === 'ornament') !== (p.ornament !== undefined)) throw new VnextPackageError(`${field}.ornament`, 'This figure package has an ornament that is not one')
    if (role === 'ornament') readOrnament(p.ornament, atlas, p.drawn as VnextAccessor, bytes, `${field}.ornament`, p.picture)
    if (p.lively !== undefined && !(role === 'charm' && typeof p.lively === 'number' && p.lively >= 1 && p.lively <= 20)) throw new VnextPackageError(`${field}.lively`, 'This figure package has something that is no charm and is to swing further, or that is to by no number from 1 to 20')
    if (role === 'charm' && (p.pin !== undefined || p.hang === undefined)) numbers(p.pin, 3, `${field}.pin`)
    if (strand) {
      if (!['trunk', 'head', 'arm'].includes(strand.from as string) || ![strand.rows, strand.columns].every(n => Number.isInteger(n) && (n as number) > 0) || (strand.rows as number) * (strand.columns as number) !== count) throw new VnextPackageError(`${field}.strand`, 'This figure package has a broken strand')
      rows(strand.line, 3, 4, `${field}.strand.line`)
      if ((strand.line as unknown[]).length !== strand.rows) throw new VnextPackageError(`${field}.strand.line`, 'This figure package has a broken strand')
    }
  })
  for (const side of [0, 1]) {
    if (!(m.parts as VnextPart[]).some(p => p.role === 'arm' && p.side === side)) throw new VnextPackageError('parts', 'This figure package is missing an arm')
    if (legs && (m.parts as VnextPart[]).filter(p => p.role === 'leg' && p.side === side).length !== 1) throw new VnextPackageError('parts', 'This figure package needs one surface to a leg')
  }
  readEdges(m.edges, m.parts as Json[])
  readHems(m.hems, m.parts as Json[])
  readHangs(m.parts as Json[])
  readLight(m.light, atlas, m.parts as Json[])
  const ornaments = (m.parts as VnextPart[]).flatMap(p => p.ornament ?? [])
  const keys = new Set(ornaments.map(o => o.key))
  for (const { key, from } of ornaments) {
    if (from !== undefined && (from === key || !keys.has(from))) throw new VnextPackageError('parts', 'This figure package has an ornament that hangs from one it does not have')
  }
  const swinging = ornaments.reduce((sum, { swing }) => sum + (swing ? swing.joints.length * (swing.solids.length + 1) : 0), 0)
  if (swinging > MOST_SWINGING) throw new VnextPackageError('parts', 'This figure package has too much that swings on its head')
  const skirts = (m.parts as VnextPart[]).filter(p => p.role === 'skirt')
  if (skirts.length > 1) throw new VnextPackageError('parts', 'This figure package has more than one skirt')
  const garments = (m.parts as VnextPart[]).filter(p => p.role === 'trunk' && p.material === 'garment')
  if (garments.filter(p => p.coat).length > 1) throw new VnextPackageError('parts', 'This figure package has more than one coat its sleeves come out of')
  const pairs = garments.reduce((sum, p) => sum + p.positions!.count, 0) * (skirts[0]?.positions!.count ?? 0)
  if (pairs > MOST_PAIRS) throw new VnextPackageError('parts', 'This figure package has too large a coat over its skirt')
  // What light does to cloth is on trial with the rest: till then she is as she would be were nothing told of it.
  if (!m.garmentsOnTrial && m.light !== undefined) return { ...m, light: undefined } as unknown as VnextManifest
  return value as VnextManifest
}

/** The shared hand's manifest; throws a VnextPackageError as readVnextManifest does. */
export function readVnextHandManifest(value: unknown): VnextHandManifest {
  const m = head(value, VNEXT_HAND_FORMAT)
  if (!Array.isArray(m.joints) || m.joints.length !== 5) throw new VnextPackageError('joints', 'This hand needs five fingers')
  m.joints.forEach((finger, i) => {
    rows(finger, 3, 4, `joints[${i}]`)
  })
  numbers(m.tone, 3, 'tone')
  const geometry = object(m.geometry, 'geometry')
  fileName(geometry.file, 'geometry.file')
  fileName(m.front, 'front')
  fileName(m.back, 'back')
  if (!Number.isInteger(geometry.bytes)) throw new VnextPackageError('geometry.bytes', 'This hand is malformed')
  const bytes = geometry.bytes as number
  const count = accessor(m.positions, 'u16', 3, bytes, 'positions')
  if (accessor(m.weights, 'u16', 20, bytes, 'weights') !== count || accessor(m.painted, 'u16', 3, bytes, 'painted') !== count) throw new VnextPackageError('weights', 'This hand is malformed')
  accessor(m.triangles, 'index16', 3, bytes, 'triangles')
  within(m.positions as VnextAccessor, true, 0, 'positions')
  return value as VnextHandManifest
}
