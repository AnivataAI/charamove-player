import type { Anime25DPlaybackAnchors, Anime25DPlaybackLayer, Anime25DShellProfile } from '../package/types'
import type { CroppedLayerPixels } from '../render/webglRuntime'
import { MAX_CONTACT_LINES } from '../clothes/collarContact'

const NECK_MESH_CELL = 28
const FRONT_COLLAR_MESH_CELL = 22
/** A head drawing's mesh cell, as a share of the face's width. */
const HEAD_TURN_CELL = 0.03
/**
 * A bust's body layers are meshed to its canvas. A figure stands small on a
 * wide canvas (room to sway), so the top and the collar cut from it, which
 * turn as the torso's curved surface, are meshed to its face instead: a
 * face this wide gets the cell a 768-wide canvas gets, a bust's density.
 */
const FIGURE_TORSO_FACE_WIDTH = 310
const FIGURE_TORSO_ROLES = new Set(['topwear', 'collar-front', 'collar-back'])
/**
 * A standing figure's limbs turn each as a column of its own (figureColumns): what is drawn on one slides
 * across it, most at its middle. Canvas-sized cells would leave a leg three vertices across, a tent, not a
 * column: it has at least this many cells across. (And a leg FIGURE_LEG_ROWS down, for its top's handing over.)
 */
const FIGURE_LIMB_ROLES = new Set(['legwear', 'footwear', 'handwear'])
const FIGURE_LIMB_COLS = 10
/**
 * What is drawn on a leg or a shoe in a layer of its own (laces, a buckle, a charm) stands and turns as that
 * limb does under it, point by point (layerGpuAssembly's standOnLimb): it has this many cells each way to
 * take that shape with, where canvas-sized cells would leave it two.
 */
const FIGURE_RIDER_CELLS = 12
/**
 * A shoe has this many rows: its ankle's bones blend and its toe swings out within its height; with the
 * three rows canvas-sized cells would give it, what is drawn on it in a layer of its own would do neither.
 */
const FIGURE_SHOE_ROWS = 16
/**
 * An iris swells more in its middle than at its rim (irisRebound): a few px a cell, as a share of a
 * 333-wide face, so the swell is a curve and not a fold across one or two eye-sized cells. A
 * mis-cut iris far bigger than an eye still gets no more than IRIS_MAX_CELLS each way.
 */
const IRIS_CELL = 3.5
const IRIS_MAX_CELLS = 32
/**
 * A standing figure's back hair turns with its head as a surface seen from the side: canvas-sized cells, a fifth
 * to a third of its face each, would draw the crown and the long locks as a few straight pieces. So each cell its hair swings by is drawn
 * as several, about this share of the face's width; the swing stays with the cells it had (`swingCells`), whose size
 * its strands' weights and its surface's limits were made for. A layer comes to no more than BACK_HAIR_VERTICES by it, and a cell to no
 * less than a pixel (lines much closer are laid as one). Only where its turn and its nod are both keyed (`hairKeyed`):
 * the computed head breaks off at the ball's edge and at its crown, which its hair's own cells pass over and finer ones
 * would show as a crease.
 */
const FIGURE_BACK_HAIR_CELL = 0.05
const BACK_HAIR_VERTICES = 4096
/**
 * Her front hair, too, turns by keys, and a lock is only two to four cells across: between its vertices it would lie
 * where a straight line from one to the next does, and not where the key has it, by up to a twentieth of the face's
 * width. So each cell it swings by is drawn as many as it takes to come within this share of that width of its keys,
 * nearly everywhere; as one, where that does already. A lock comes to no more than FRONT_HAIR_VERTICES by it.
 */
const FRONT_HAIR_OFF = 0.004
const FRONT_HAIR_VERTICES = 1024
const FRONT_HAIR_CELLS = 8
/** Where in each swung cell, across and down, a lock is held against its keys. */
const FRONT_HAIR_LOOKS = [1 / 12, 0.25, 5 / 12, 7 / 12, 0.75, 11 / 12]
/** A piece cut out of its host has at least this many rows to bend over. */
const CUT_PIECE_ROWS = 10
/**
 * A leg's mesh has this many rows of cells: enough for its top's handing over (figureColumns) to be done where it
 * is meant to be, not a canvas cell further down, on the thigh in view. (Canvas-sized cells would be a dozen down
 * a leg.)
 */
export const FIGURE_LEG_ROWS = 40

export type Anime25DLayerBindingExtension =
  | 'neck-mesh-density'
  | 'collar-mesh-density'
  | 'collar-contact-grid'
  | 'mouth-mesh-density'
  | 'cry-eye-mesh-density'
  | 'eye-mesh-density'
  | 'iris-mesh-density'
  | 'head-turn-mesh-density'
  | 'back-hair-mesh-density'
  | 'front-hair-mesh-density'
  | 'face-profile-grid'
  | 'hair-length-dynamics'
  | 'front-hair-upper-parallax'

export interface Anime25DLayerBindingInput {
  source: Anime25DPlaybackLayer
  canvasWidth: number
  face: Anime25DPlaybackAnchors['face']
  layerZ: number
  extraGridX?: readonly number[]
  extraGridY?: readonly number[]
  faceShell?: Pick<Anime25DShellProfile, 'head' | 'faceProfile'>
  /** A standing figure rather than a bust. */
  figure?: boolean
  /** The layer turns and nods by keys, not by the computed head (turnKeyforms.ts `turnsAndNodsByKey`). */
  hairKeyed?: boolean
  /** How far a layer with such keys moves at each of them, for any points at rest; without, its cells are counted at their most. */
  keyMoves?: (points: Float32Array) => readonly Float32Array[]
  /** A garment's own pixels, for meshing it along what is drawn (garmentMesh.ts). Without them it takes even cells. */
  garmentPixels?: CroppedLayerPixels | null
  /** The least cells the layer needs each way, for one drawn along lines of its own (package/ownFace.ts). */
  leastCells?: readonly [cols: number, rows: number]
}

/** The roles whose layers are garments worn on the body, meshed along what is drawn (garmentMesh.ts). */
export const GARMENT_MESH_ROLES: ReadonlySet<string> = new Set(['topwear', 'bottomwear'])

/** A layer's mesh before it is built: its even cells, and the lines laid through them where it needs more. */
export interface Anime25DLayerGrid {
  baseCols: number
  baseRows: number
  gridX: readonly number[] | undefined
  gridY: readonly number[] | undefined
  /** How many of these cells, each way, make one of those its hair swings by; 1 for most layers. */
  swingCells: number
  extensions: Anime25DLayerBindingExtension[]
}

/**
 * The most vertices a layer's mesh can come to: what validation holds a package to before anything is built. Lines
 * laid where others already are come to fewer; what a front collar's own pixels add is counted at its most.
 */
export function layerMeshVertexBound(input: Readonly<Anime25DLayerBindingInput>, cutPiece = false): number {
  const { baseCols, baseRows, gridX, gridY } = resolveLayerGrid(input, cutPiece)
  const contact = input.source.role === 'collar-front' ? MAX_CONTACT_LINES : { x: 0, y: 0 }
  return (baseCols + 1 + (gridX?.length ?? 0) + contact.x) * (baseRows + 1 + (gridY?.length ?? 0) + contact.y)
}

/** `cutPiece`: the layer is a piece cut out of its host (partSplit). */
export function resolveLayerGrid(input: Readonly<Anime25DLayerBindingInput>, cutPiece: boolean): Anime25DLayerGrid {
  const { source } = input
  const extensions: Anime25DLayerBindingExtension[] = []
  const faceShell = source.role === 'face' && input.faceShell?.faceProfile.enabled
    ? input.faceShell
    : undefined
  let gridX = input.extraGridX
  let gridY = input.extraGridY?.slice()
  if (faceShell) {
    extensions.push('face-profile-grid')
    // Resolve the narrow nose/eye/mouth depth field at its own landmarks,
    // rather than letting one canvas-sized triangle bridge several features.
    const { head, faceProfile } = faceShell
    const width = Math.max(1, head.radiusX * 0.34)
    gridX = [...(gridX ?? []), ...Array.from({ length: 17 }, (_, i) => head.centerX + (i - 8) * width / 4)]
    gridY = [...(gridY ?? [])]
    for (let i = 0; i < faceProfile.points.length; i++) {
      const start = faceProfile.points[i].v
      const end = faceProfile.points[i + 1]?.v ?? start
      for (let n = 0; n < (end === start ? 1 : 8); n++) {
        gridY.push(faceProfile.startY + (start + (end - start) * n / 8) * (faceProfile.endY - faceProfile.startY))
      }
    }
  }
  const flexibleCell =
    source.role === 'neck'
      ? extension(extensions, 'neck-mesh-density', NECK_MESH_CELL)
      : source.role === 'collar-front'
        ? extension(extensions, 'collar-mesh-density', FRONT_COLLAR_MESH_CELL)
        : null
  if (input.extraGridX?.length || input.extraGridY?.length) {
    extensions.push('collar-contact-grid')
  }
  const eyeFeature =
    source.group === 'head' &&
    ['eyewhite', 'eyelash', 'irides', 'eye-close', 'eye-close2', 'eyebrow'].includes(source.role)
  // Smile/wide-eye lid curves bend vertically inside the eye; four rows
  // can miss that curvature even when the outer contour is resolved.
  const curvedLid = source.role === 'eyewhite' || source.role === 'eyelash'
  // An iris that will swell: an open-eye layer with a side (layerGpuAssembly binds no other). Its lifted
  // highlight (format.md §5.3.1) does not swell, but the grid goes by role, not name, so it is meshed alike.
  const iris = eyeFeature && source.role === 'irides' && source.fade === 'eyeOpen' && Boolean(source.side)
  // Thin eye art needs enough horizontal samples to retain its curve during
  // yaw/pitch and closure. Canvas-sized cells can leave just two columns.
  // The head turns as a curved surface, rendered vertex by vertex: canvas-sized
  // cells would fold a drawn line into straight pieces at every cell edge.
  // Hair keeps the upstream topology its strand dynamics are bound to (a standing
  // figure's keyed hair in finer cells between, below); faded
  // expression and mouth drawings have meshes of their own.
  const headSurface = source.group === 'head' && !eyeFeature && !source.phys && !source.fade
  const cell = iris
    ? extension(extensions, 'iris-mesh-density', IRIS_CELL * Math.max(0.25, (input.face.x1 - input.face.x0) / 333))
    : eyeFeature
    ? extension(extensions, 'eye-mesh-density', (curvedLid ? 4 : 12) * Math.max(0.25, (input.face.x1 - input.face.x0) / 333))
    : headSurface
      ? extension(extensions, 'head-turn-mesh-density', Math.max(4, (input.face.x1 - input.face.x0) * HEAD_TURN_CELL))
      : (flexibleCell ?? (source.phys ? 30 : 42)) *
        Math.max(0.6, input.figure && FIGURE_TORSO_ROLES.has(source.role)
          ? (input.face.x1 - input.face.x0) / FIGURE_TORSO_FACE_WIDTH
          : input.canvasWidth / 768)
  const morphingMouth =
    source.fade === 'mouthOpen' ||
    source.fade === 'mouthWide' ||
    source.fade === 'mouthRound' ||
    source.fade === 'mouthNarrow' ||
    source.fade === 'mouthClose' ||
    source.fade === 'mouthManiac' ||
    source.fade === 'mouthSilly'
  const maniacMouthMesh = source.fade === 'mouthManiac'
  const sillyMouthMesh = source.fade === 'mouthSilly'
  if (morphingMouth) extensions.push('mouth-mesh-density')
  if (source.role === 'eye-cry') extensions.push('cry-eye-mesh-density')
  const figureRider = Boolean(input.figure) && source.group === 'body' && source.role === 'objects'
  const baseCols = Math.max(
    maniacMouthMesh ? 14 : sillyMouthMesh ? 10 : eyeFeature ? 8 : morphingMouth ? 6 : 2,
    input.figure && source.group === 'body' && FIGURE_LIMB_ROLES.has(source.role) ? FIGURE_LIMB_COLS : 0,
    figureRider ? FIGURE_RIDER_CELLS : 0,
    iris ? Math.min(IRIS_MAX_CELLS, Math.round(source.w / cell)) : Math.round(source.w / cell),
  )
  // A piece cut out of its host bends from its cut by its swing: it needs rows to bend over.
  const baseRows = Math.max(
    cutPiece ? CUT_PIECE_ROWS : 0,
    input.figure && source.group === 'body' && source.role === 'legwear' ? FIGURE_LEG_ROWS : 0,
    figureRider ? FIGURE_RIDER_CELLS : 0,
    input.figure && source.group === 'body' && source.role === 'footwear' ? FIGURE_SHOE_ROWS : 0,
    maniacMouthMesh
      ? 10
      : sillyMouthMesh
        ? 8
        : curvedLid
          ? 16
        : morphingMouth || eyeFeature
          ? 4
          : source.role === 'eye-cry'
            ? 3
            : 2,
    iris ? Math.min(IRIS_MAX_CELLS, Math.round(source.h / cell)) : Math.round(source.h / cell),
  )
  const [leastCols, leastRows] = input.leastCells ?? [0, 0]
  const cols = Math.max(baseCols, leastCols)
  const rows = Math.max(baseRows, leastRows)
  const swingCells = input.figure && input.hairKeyed && source.role === 'back-hair' && source.phys === 'hair' && !cutPiece
    ? backHairCells(cols, rows, source, cell / Math.max(1, (input.face.x1 - input.face.x0) * FIGURE_BACK_HAIR_CELL))
    : input.figure && input.hairKeyed && source.role === 'front-hair' && source.phys === 'hair' && !cutPiece
      ? frontHairCells(cols, rows, source, input.keyMoves, (input.face.x1 - input.face.x0) * FRONT_HAIR_OFF)
      : 1
  if (swingCells > 1) extensions.push(source.role === 'front-hair' ? 'front-hair-mesh-density' : 'back-hair-mesh-density')
  return { baseCols: cols * swingCells, baseRows: rows * swingCells, gridX, gridY, swingCells, extensions }
}

/** How many cells each way one of `cols` by `rows` is drawn as: `wanted`, or as many as leave a layer this size within its limits. */
function backHairCells(cols: number, rows: number, { w, h }: { w: number; h: number }, wanted: number): number {
  let cells = Math.max(1, Math.round(wanted))
  while (cells > 1 && ((cols * cells + 1) * (rows * cells + 1) > BACK_HAIR_VERTICES || w < cols * cells || h < rows * cells)) cells -= 1
  return cells
}

/** How many cells each way one of `cols` by `rows` is drawn as, so that a lock lies within `off` of where its keys move it. */
function frontHairCells(cols: number, rows: number, { x, y, w, h }: { x: number; y: number; w: number; h: number }, moves: Anime25DLayerBindingInput['keyMoves'], off: number): number {
  let most = 1
  while (most < FRONT_HAIR_CELLS && (cols * (most + 1) + 1) * (rows * (most + 1) + 1) <= FRONT_HAIR_VERTICES && w >= cols * (most + 1) && h >= rows * (most + 1)) most += 1
  if (!moves || most === 1) return most
  const looks = FRONT_HAIR_LOOKS.length
  const at: [number, number][] = []
  for (let j = 0; j < rows * looks; j++) {
    for (let i = 0; i < cols * looks; i++) at.push([Math.floor(i / looks) + FRONT_HAIR_LOOKS[i % looks], Math.floor(j / looks) + FRONT_HAIR_LOOKS[j % looks]])
  }
  const points = (of: readonly (readonly [number, number])[], cells: number) => Float32Array.from(of.flatMap(([u, v]) => [x + w * u / (cols * cells), y + h * v / (rows * cells)]))
  const there = moves(points(at, 1))
  for (let cells = 1; cells < most; cells++) {
    const across = cols * cells + 1
    const grid = moves(points(Array.from({ length: across * (rows * cells + 1) }, (_, n) => [n % across, Math.floor(n / across)] as const), cells))
    const near = there.every((moved, key) => {
      const far = at.map(([u, v], n) => {
        const [c, r] = [Math.floor(u * cells), Math.floor(v * cells)]
        const [s, t] = [u * cells - c, v * cells - r]
        const a = (r * across + c) * 2
        const [b, d] = [a + 2, a + across * 2]
        const on = (k: number) => s + t <= 1
          ? grid[key][a + k] * (1 - s - t) + grid[key][b + k] * s + grid[key][d + k] * t
          : grid[key][d + 2 + k] * (s + t - 1) + grid[key][b + k] * (1 - t) + grid[key][d + k] * (1 - s)
        return Math.hypot(on(0) - moved[n * 2], on(1) - moved[n * 2 + 1])
      }).sort((one, other) => one - other)
      return far[Math.floor(far.length * 0.95)] <= off
    })
    if (near) return cells
  }
  return most
}

function extension<T>(
  extensions: Anime25DLayerBindingExtension[],
  name: Anime25DLayerBindingExtension,
  value: T,
): T {
  extensions.push(name)
  return value
}

/**
 * The even cell a layer with no mesh density of its own (a garment) is given, in canvas px, as resolveLayerGrid works
 * it out; `asTop`, as a top's is (a standing figure's skirt meshed as finely as her top).
 */
export function evenLayerCell(input: Readonly<Anime25DLayerBindingInput>, asTop = false): number {
  const { source } = input
  return (source.phys ? 30 : 42) *
    Math.max(0.6, input.figure && (asTop || FIGURE_TORSO_ROLES.has(source.role))
      ? (input.face.x1 - input.face.x0) / FIGURE_TORSO_FACE_WIDTH
      : input.canvasWidth / 768)
}
