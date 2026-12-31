// Reads a vNext figure and the shared hand from where a host keeps them.

import type { VnextManifest, VnextPart } from './format'
import type { VnextUnread } from './garment'
import type { Vec3 } from './math'
import { readVnextHandManifest, readVnextManifest, VnextPackageError } from './format'
import { leftOut, unreadGarments, unreadInWords } from './garment'
import { readFloats, readIndices } from './geometry'

/** The hand every figure shares, ready to pose and draw. */
export interface VnextHand {
  readonly count: number
  readonly joints: readonly (readonly Vec3[])[]
  readonly tone: readonly [number, number, number]
  /** Three to a vertex, in the shared arm's space. */
  readonly positions: Float32Array
  /** Twenty to a vertex. */
  readonly weights: Float32Array
  readonly painted: Float32Array
  readonly triangles: Uint16Array
  readonly front: ImageBitmap
  readonly back: ImageBitmap
}

/** One surface of a figure as it was drawn. A hand's is the shared hand's. */
export interface VnextSurface {
  readonly part: VnextPart
  readonly positions: Float32Array
  readonly drawn: Float32Array
  readonly triangles: Uint16Array
  readonly handVertices?: Uint16Array
  /**
   * Heights in the drawing by its columns, each a row of its own: a skirt's lower edge at each column of its plain
   * picture; a sleeve's front and back edge; from where to where an arm is covered.
   */
  readonly heights?: readonly Float32Array[]
  /** Of an ornament that hangs, two to a vertex (format.ts). */
  readonly sides?: Float32Array
}

/** A figure read whole: drawn by any number of players at once. */
export interface VnextFigure {
  readonly manifest: VnextManifest
  /** The parts of which it is not known what they are made of, though the package means to tell it (unreadGarments): they go as if it told nothing. None of them, if all is well. */
  readonly unread?: readonly VnextUnread[]
  readonly surfaces: readonly VnextSurface[]
  /** Its colours as stored, straight (atlasBitmap). */
  readonly atlas: ImageBitmap
  /** Its colours multiplied by its alpha (bloodBitmap). */
  readonly blood: ImageBitmap | null
  /** Which garment each place of the atlas is of (lit.ts), on a figure that tells what light does to them. */
  readonly marks?: ImageBitmap | null
  /** Which way each small piece in it leans. */
  readonly shape?: ImageBitmap | null
}

/** A figure's surfaces from its manifest and geometry file; what decodeVnextFigure does without the pictures. */
export function readSurfaces(manifest: VnextManifest, geometry: ArrayBuffer): VnextSurface[] {
  if (geometry.byteLength !== manifest.geometry.bytes) throw new VnextPackageError('geometry.bytes', `This figure package's geometry is ${geometry.byteLength} bytes, not ${manifest.geometry.bytes}`)
  const none = new Float32Array(0)
  return manifest.parts.map((part, i) => {
    if (part.role === 'hand') return { part, positions: none, drawn: none, triangles: new Uint16Array(0) }
    const drawn = readFloats(geometry, part.drawn!)
    const heights = part.hem ?? part.raised?.edges ?? part.covered
    return {
      part,
      positions: part.positions ? readFloats(geometry, part.positions) : none,
      drawn,
      triangles: readIndices(geometry, part.triangles!, drawn.length / 3, `parts[${i}].triangles`),
      handVertices: part.handVertices && new Uint16Array(geometry, part.handVertices.at, part.handVertices.count),
      ...(part.ornament?.sides && { sides: readFloats(geometry, part.ornament.sides) }),
      ...(part.aroundBack && { sides: readFloats(geometry, part.aroundBack) }),
      ...(heights && { heights: Array.from({ length: heights.size }, (_, k) => readFloats(geometry, heights).filter((_, i) => i % heights.size === k)) }),
    }
  })
}

/** The hand's mesh from its manifest and geometry file. */
export function readHandMesh(value: unknown, geometry: ArrayBuffer): Omit<VnextHand, 'front' | 'back'> {
  const manifest = readVnextHandManifest(value)
  if (geometry.byteLength !== manifest.geometry.bytes) throw new VnextPackageError('geometry.bytes', `This hand's geometry is ${geometry.byteLength} bytes, not ${manifest.geometry.bytes}`)
  return {
    count: manifest.positions.count,
    joints: manifest.joints,
    tone: manifest.tone,
    positions: readFloats(geometry, manifest.positions),
    weights: readFloats(geometry, manifest.weights),
    painted: readFloats(geometry, manifest.painted),
    triangles: readIndices(geometry, manifest.triangles, manifest.positions.count, 'triangles'),
  }
}

/** Throws unless every vertex the figure takes from the hand is one of this hand's. */
export function checkHandFits(surfaces: readonly VnextSurface[], hand: Pick<VnextHand, 'count'>): void {
  for (const { part, handVertices } of surfaces) {
    if (handVertices?.some(v => v >= hand.count)) throw new VnextPackageError(part.name, 'This figure was made for another hand')
  }
}

async function fetched(url: URL, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(url, { signal })
  if (!response.ok) throw new Error(`${url.pathname}: ${response.status}`)
  return response
}

/** A picture with its colours as stored: not multiplied by its alpha (clear texels keep theirs), nor converted. */
export function atlasBitmap(source: ImageBitmapSource): Promise<ImageBitmap> {
  return createImageBitmap(source, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })
}
/** The blood's: multiplied by its alpha, so that a clear texel adds nothing whatever colour it was stored with. */
export function bloodBitmap(source: ImageBitmapSource): Promise<ImageBitmap> {
  return createImageBitmap(source, { premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' })
}

function closing(pictures: (ImageBitmap | null)[]): void {
  for (const picture of pictures) picture?.close()
}

/** Either picture or both, or neither: what did load is closed again if another does not. */
async function pictures(wanted: ([url: URL, made: typeof atlasBitmap] | null)[], signal?: AbortSignal): Promise<(ImageBitmap | null)[]> {
  const settled = await Promise.allSettled(wanted.map(async each => each && each[1](await (await fetched(each[0], signal)).blob())))
  const failed = settled.find(result => result.status === 'rejected')
  const loaded = settled.map(result => result.status === 'fulfilled' ? result.value : null)
  if (!failed) return loaded
  closing(loaded)
  throw failed.reason
}

/** Loads the figure whose `figure.json` is at `url`; its other files are beside it. */
export async function loadVnextFigure(url: string | URL, options: { signal?: AbortSignal } = {}): Promise<VnextFigure> {
  const at = new URL(url, globalThis.location?.href)
  const manifest = readVnextManifest(await (await fetched(at, options.signal)).json())
  const left = leftOut(manifest)
  if (left) console.warn(left)
  const unread = unreadGarments(manifest)
  if (unread.length) console.error(unreadInWords(unread))
  const beside = (file: string) => new URL(file, at)
  const geometry = await (await fetched(beside(manifest.geometry.file), options.signal)).arrayBuffer()
  const surfaces = readSurfaces(manifest, geometry)
  const { marks: told, shape: leans } = manifest.light ?? {}
  const [atlas, blood, marks, shape] = await pictures([[beside(manifest.atlas.file), atlasBitmap], manifest.blood ? [beside(manifest.blood.file), bloodBitmap] : null, told ? [beside(told.file), atlasBitmap] : null, leans ? [beside(leans.file), atlasBitmap] : null], options.signal)
  for (const [field, stated, picture] of [['atlas', manifest.atlas, atlas], ['blood', manifest.blood, blood], ['light.marks', told, marks], ['light.shape', leans, shape]] as const) {
    if (stated && picture && (picture.width !== stated.width || picture.height !== stated.height)) {
      closing([atlas!, blood!, marks!, shape!])
      throw new VnextPackageError(field, 'This figure package has a picture of another size than it says')
    }
  }
  return { manifest, unread, surfaces, atlas: atlas!, blood: blood!, ...(marks && { marks }), ...(shape && { shape }) }
}

/** Loads the shared hand whose `hand.json` is at `url`. One is enough for every figure. */
export async function loadVnextHand(url: string | URL, options: { signal?: AbortSignal } = {}): Promise<VnextHand> {
  const at = new URL(url, globalThis.location?.href)
  const value = await (await fetched(at, options.signal)).json()
  const manifest = readVnextHandManifest(value)
  const mesh = readHandMesh(value, await (await fetched(new URL(manifest.geometry.file, at), options.signal)).arrayBuffer())
  const [front, back] = await pictures([[new URL(manifest.front, at), atlasBitmap], [new URL(manifest.back, at), atlasBitmap]], options.signal)
  return { ...mesh, front: front!, back: back! }
}

/** Lets a figure's or a hand's pictures go, once no player draws it. */
export function closeVnext(loaded: VnextFigure | VnextHand): void {
  closing('atlas' in loaded ? [loaded.atlas, loaded.blood, loaded.marks ?? null, loaded.shape ?? null] : [loaded.front, loaded.back])
}
