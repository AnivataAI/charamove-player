// The vNext figure package: a figure as thin layered surfaces (skin, garments, sleeves, bands, hair) on one shared
// skeleton with one shared modelled hand. docs/vnext-format.md describes every field. It has nothing in common with
// the playback package of ../package: neither reads the other.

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
  | 'strand' // a loose end or a lock of hair, simulated
  | 'charm' // a stiff ornament that swings from a pin

export interface VnextStrand {
  rows: number
  columns: number
  /** The strand's middle as drawn, a point a row: drawing x, drawing y, depth. */
  line: [number, number, number][]
  /** What it hangs from: the trunk, the head (a lock of hair), or an arm (then the part has a side). */
  from: 'trunk' | 'head' | 'arm'
}

export interface VnextPart {
  name: string
  role: VnextRole
  material: VnextMaterial
  /** The arm it goes with, for what goes with an arm. */
  side?: VnextSide
  /** How far in front of where it lies it is drawn, so layers that touch keep their order. */
  bias: number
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
   * Vertices to a ring, for a surface built of rings round an arm. As the arm lifts, a ring that is worn is painted
   * anew round its far side; the arm's own skin is not, having its `back`.
   */
  ring?: number
  /** Only its front is drawn. */
  frontOnly?: boolean
  /** Drawing x that parts the picture between the two arms: each half shows `plain` as its own arm lifts. */
  split?: number
  /**
   * For the body: where the neck's own colour is, a row at a time downwards: drawing y, left, right. What the drawing
   * shows beside it there is outline and hair, so as the body or the head turns the neck's sides are painted from within.
   */
  neck?: [number, number, number][]
  pin?: [number, number, number]
  strand?: VnextStrand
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
  hand: { length: number, wrist: number, breadth: number, tone: [number, number, number], wristTone: [number, number, number] }
}

export interface VnextManifest {
  format: typeof VNEXT_FORMAT
  version: number
  drawing: {
    height: number
    /** Added to a drawing x to give a figure x. */
    offsetX: number
    /** The point the viewer looks at, in figure x and drawing y, and the viewer's distance. */
    center: [number, number]
    distance: number
  }
  /** Heights in the drawing. */
  landmarks: { chin: number, collar: number, shoulder: number, armpit: number, waist: number }
  /** The trunk and what it wears below the waist, a row at a time downwards: drawing y, left, right, depth. */
  outline: { trunk: [number, number, number, number][], lower: [number, number, number, number][] }
  arms: [VnextArm, VnextArm]
  geometry: { file: string, bytes: number }
  atlas: { file: string, width: number, height: number }
  /** The atlas again as it is with blood on, clear where nothing changes. */
  blood?: { file: string, width: number, height: number }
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

const MATERIALS: ReadonlySet<string> = new Set<VnextMaterial>(['skin', 'cloth', 'band', 'garment', 'ornament', 'head', 'hand', 'lock'])
const ROLES: ReadonlySet<string> = new Set<VnextRole>(['body', 'trunk', 'head', 'backHair', 'arm', 'band', 'sleeve', 'cape', 'hand', 'palm', 'strand', 'charm'])
const ON_ARM: ReadonlySet<string> = new Set<VnextRole>(['arm', 'band', 'sleeve', 'cape', 'hand', 'palm'])

/** Whether a part goes with an arm and is posed with it. */
export function isOnArm(role: VnextRole): boolean {
  return ON_ARM.has(role)
}

/** Whether a part is of the head, and gives way to a head of its own (face.ts). */
export function isOfHead({ role, strand }: Pick<VnextPart, 'role' | 'strand'>): boolean {
  return role === 'head' || role === 'backHair' || strand?.from === 'head'
}

/** Why a package could not be read: `field` names the place. */
export class VnextPackageError extends Error {
  override readonly name = 'VnextPackageError'
  constructor(readonly field: string, message: string) {
    super(`${message} (${field})`)
  }
}

/** No measurement in a package is larger, either way: what is would come out of the arithmetic as no number at all. */
const LARGEST = 1e6
/** Parts at most: a tag has 8 bits for them, of which 0 is nothing and 255 a painted head. */
const MOST_PARTS = 254
/** Vertices of a surface at most: an index has 16 bits. */
const MOST_VERTICES = 65536
/** Rings of a surface round an arm at most: a sleeve's are smoothed over one another. */
const MOST_RINGS = 1024
/** The shared arm's heights that something on an arm may lie between. */
const ARM_LOW = -2048
const ARM_HIGH = 1024

type Json = Record<string, unknown>
function object(value: unknown, field: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new VnextPackageError(field, 'This figure package is malformed')
  return value as Json
}
function numbers(value: unknown, length: number, field: string): void {
  if (!Array.isArray(value) || value.length !== length || !value.every(n => Number.isFinite(n) && Math.abs(n as number) <= LARGEST)) throw new VnextPackageError(field, `This figure package needs ${length} numbers`)
}
function rows(value: unknown, width: number, atLeast: number, field: string): void {
  if (!Array.isArray(value) || value.length < atLeast) throw new VnextPackageError(field, `This figure package needs at least ${atLeast} rows`)
  value.forEach((row, i) => numbers(row, width, `${field}[${i}]`))
}
function above(value: unknown, least: number, field: string): void {
  if (!((value as number) > least)) throw new VnextPackageError(field, `This figure package needs a number above ${least}`)
}
/** Rows whose first number rises from each to the next. */
function rising(value: [number, ...number[]][], field: string): void {
  value.forEach((row, i) => i > 0 && above(row[0], value[i - 1]![0], `${field}[${i}]`))
}
/** A file beside the manifest: a plain name, so that a package reaches nothing outside its folder. */
function fileName(value: unknown, field: string): void {
  if (typeof value !== 'string' || !/^\w[\w.-]*$/.test(value)) throw new VnextPackageError(field, 'This figure package names a file that is not beside it')
}
function head(value: unknown, format: string): Json {
  const manifest = object(value, 'manifest')
  if (manifest.format !== format) throw new VnextPackageError('format', `This is not a ${format} package`)
  if (manifest.version !== VNEXT_VERSION) throw new VnextPackageError('version', `This player reads version ${VNEXT_VERSION} of ${format}, not ${String(manifest.version)}`)
  return manifest
}

function accessor(value: unknown, type: VnextAccessor['type'], size: number, bytes: number, field: string): number {
  const a = object(value, field)
  if (a.type !== type) throw new VnextPackageError(`${field}.type`, 'This figure package is malformed')
  const whole = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0
  if (!whole(a.at) || !whole(a.count) || a.size !== size || (a.at as number) % 2 !== 0) throw new VnextPackageError(field, 'This figure package is malformed')
  if ((a.at as number) + (a.count as number) * size * 2 > bytes) throw new VnextPackageError(field, 'This figure package points past the end of its geometry')
  if (type === 'u16') {
    if ((a.count as number) > MOST_VERTICES) throw new VnextPackageError(field, `This figure package has a surface of more than ${MOST_VERTICES} vertices`)
    numbers(a.min, size, `${field}.min`)
    numbers(a.max, size, `${field}.max`)
    if ((a.min as number[]).some((low, c) => low > (a.max as number[])[c]!)) throw new VnextPackageError(field, 'This figure package has a range that runs backwards')
  }
  return a.count as number
}

/** What lies on an arm is about as long as one; what lies on the trunk is well short of the viewer. */
function within({ min, max }: VnextAccessor, onArm: boolean, deepest: number, field: string): void {
  if (onArm ? min![1]! < ARM_LOW || max![1]! > ARM_HIGH : Math.max(Math.abs(min![2]!), Math.abs(max![2]!)) > deepest) throw new VnextPackageError(field, 'This figure package has a surface that reaches too far')
}

function picture(value: unknown, atlas: Json, field: string): void {
  const p = object(value, field)
  numbers([p.x, p.y, p.w, p.h, p.u, p.v], 6, field)
  const { w, h, u, v } = p as unknown as VnextPicture
  if (w < 1 || h < 1 || u < 0 || v < 0 || u + w > (atlas.width as number) || v + h > (atlas.height as number)) throw new VnextPackageError(field, 'This figure package has a picture outside its atlas')
}

/** The manifest, once everything the player relies on is there; throws a VnextPackageError naming the first thing that is not. */
export function readVnextManifest(value: unknown): VnextManifest {
  const m = head(value, VNEXT_FORMAT)
  const drawing = object(m.drawing, 'drawing')
  numbers([drawing.height, drawing.offsetX, drawing.distance], 3, 'drawing')
  numbers(drawing.center, 2, 'drawing.center')
  above(drawing.height, 0, 'drawing.height')
  if ((drawing.height as number) > 16384) throw new VnextPackageError('drawing.height', 'This figure package has a drawing more than 16384 high')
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
    numbers([arm.scale, arm.width, arm.hang], 3, field)
    above(arm.scale, 0, `${field}.scale`)
    above(arm.width, 0, `${field}.width`)
    const [, shoulderY] = arm.shoulder as number[]
    const [, elbowY] = arm.elbow as number[]
    above(elbowY, -shoulderY!, `${field}.elbow`)
    above((arm.wrist as number[])[1], elbowY!, `${field}.wrist`)
    rows(arm.opening, 2, 2, `${field}.opening`)
    const hand = object(arm.hand, `${field}.hand`)
    numbers([hand.length, hand.wrist, hand.breadth], 3, `${field}.hand`)
    numbers(hand.tone, 3, `${field}.hand.tone`)
    numbers(hand.wristTone, 3, `${field}.hand.wristTone`)
  })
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
  m.parts.forEach((value, i) => {
    const field = `parts[${i}]`
    const p = object(value, field)
    if (typeof p.name !== 'string' || !ROLES.has(p.role as string) || !MATERIALS.has(p.material as string)) throw new VnextPackageError(field, 'This figure package has a part this player does not know')
    numbers([p.bias], 1, `${field}.bias`)
    const role = p.role as VnextRole
    const strand = role === 'strand' ? object(p.strand, `${field}.strand`) : undefined
    const sided = isOnArm(role) || strand?.from === 'arm'
    if (sided ? p.side !== 0 && p.side !== 1 : p.side !== undefined) throw new VnextPackageError(`${field}.side`, sided ? 'This figure package has an arm’s part without its side' : 'This figure package gives a side to a part of neither arm')
    if (role === 'hand') return
    if (role === 'palm' ? p.positions !== undefined : p.handVertices !== undefined) throw new VnextPackageError(field, 'This figure package has a part placed two ways')
    const count = role === 'palm' ? accessor(p.handVertices, 'index16', 1, bytes, `${field}.handVertices`) : accessor(p.positions, 'u16', 3, bytes, `${field}.positions`)
    if (accessor(p.drawn, 'u16', 3, bytes, `${field}.drawn`) !== count) throw new VnextPackageError(`${field}.drawn`, 'This figure package has a vertex without its place in the drawing')
    accessor(p.triangles, 'index16', 3, bytes, `${field}.triangles`)
    if (role !== 'palm') within(p.positions as VnextAccessor, isOnArm(role), (drawing.distance as number) / 2, `${field}.positions`)
    picture(p.picture, atlas, `${field}.picture`)
    if (p.plain !== undefined) picture(p.plain, atlas, `${field}.plain`)
    if (p.back !== undefined) picture(p.back, atlas, `${field}.back`)
    if (p.ring !== undefined && !(Number.isInteger(p.ring) && (p.ring as number) >= 3 && count % (p.ring as number) === 0 && count / (p.ring as number) <= MOST_RINGS)) throw new VnextPackageError(`${field}.ring`, 'This figure package has a broken ring')
    if ((role === 'sleeve' || role === 'arm') && p.ring === undefined) throw new VnextPackageError(`${field}.ring`, 'This figure package has an arm or a sleeve not made of rings')
    if (p.neck !== undefined) {
      if (role !== 'body') throw new VnextPackageError(`${field}.neck`, 'This figure package has a neck that is not the body’s')
      rows(p.neck, 3, 2, `${field}.neck`)
      rising(p.neck as [number, ...number[]][], `${field}.neck`)
    }
    if (role === 'charm') numbers(p.pin, 3, `${field}.pin`)
    if (strand) {
      if (!['trunk', 'head', 'arm'].includes(strand.from as string) || ![strand.rows, strand.columns].every(n => Number.isInteger(n) && (n as number) > 0) || (strand.rows as number) * (strand.columns as number) !== count) throw new VnextPackageError(`${field}.strand`, 'This figure package has a broken strand')
      rows(strand.line, 3, 4, `${field}.strand.line`)
      if ((strand.line as unknown[]).length !== strand.rows) throw new VnextPackageError(`${field}.strand.line`, 'This figure package has a broken strand')
    }
  })
  for (const side of [0, 1]) {
    if (!(m.parts as VnextPart[]).some(p => p.role === 'arm' && p.side === side)) throw new VnextPackageError('parts', 'This figure package is missing an arm')
  }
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
