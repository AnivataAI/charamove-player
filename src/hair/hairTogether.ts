import type { HairChain } from './hairChain'
import { hairChainTurn, LOCK_HALF_WIDTH_SHARE } from './hairChain'

/**
 * Front hair is cut into locks that lie on one another as drawn, with only a few pixels of hair under each edge. A
 * lock swings by its own length and from its own root, so a head thrown round fast swings one far past the next, and
 * the skin shows between them. Where locks lie together each is let swing apart from how the hair there goes as a whole
 * by a few pixels as it likes, then less and less.
 */

/** Freely apart, and never further apart, in shares of the face's height. */
const FREE = 0.003
const MOST = 0.007
/** Toward its tip a lock flies loose of the rest, by this many times more at the very end, from this far along it on. */
const TIP = 4
const TIP_FROM = 0.75
/** How far apart the places are that the hair's going is worked out at, in shares of the face's height. */
const CELL = 0.05
/** No more places times chains than this, some five times what the widest hair takes: hair that would take more is let be. */
const MOST_WORK = 131072

interface Face { y0: number; y1: number; cy: number }
interface Lock {
  source: { y: number }
  rest: Float32Array
  indices: Uint16Array
  /** Its triangles as it swings, where it is drawn in finer ones. */
  hairSurface?: { indices: Uint16Array }
  secondaryDeformation: {
    frontHair: boolean
    springs: readonly { chain: HairChain; rootX: number; amplitudeScale: number; tuft?: unknown }[] | null
    strandWeights: Float32Array | null
    alongStrand: Float32Array | null
    hairlinePinWeights?: Float32Array | null
    hairTogether?: HairTogether | null
  }
}

/** How the front hair goes as a whole, at places on a grid over it. All its locks share one. */
export interface HairGoing {
  chains: readonly HairChain[]
  /** What the going is made up of, this frame: how far each joint of each chain is from where it hangs, then the cosine (less one) and the sine each link has turned by. */
  partX: Float64Array
  partY: Float64Array
  /** Each place's share of those: from `from[place]` to `from[place + 1]`, share `share` of part `part`. */
  from: Uint32Array
  part: Uint32Array
  share: Float32Array
  /** This frame's going at each place. */
  x: Float64Array
  y: Float64Array
  /** The furthest one chain can bring a point by its turn, beside its offset. */
  reach: number
  free: number
  most: number
  /** No two points of the hair are further apart than they may freely be: there is nothing to keep. */
  still: boolean
}

/** One lock's vertices among the places: the four about each, and its share of each. */
export interface HairTogether {
  going: HairGoing
  places: Uint16Array
  shares: Float32Array
  /** How many times as far each may be apart. */
  loose: Float32Array
}

/**
 * Whether a layer of front hair starts below the middle of the face: it was cut off the hair it lies on and
 * has no root at the hairline to be held by.
 */
export function isCutOffLock({ y }: Readonly<{ y: number }>, { cy }: Readonly<Pick<Face, 'cy'>>): boolean {
  return y > cy
}

type Shares = Map<number, number>

/** Binds the front hair's locks to one another, over her `face`; one lock alone has none to part from. */
export function bindHairTogether(layers: readonly Lock[], face: Readonly<Face>): void {
  const faceHeight = face.y1 - face.y0
  const locks = layers.filter(({ secondaryDeformation: { frontHair, springs, strandWeights, alongStrand } }) => frontHair && springs?.length && !springs[0]!.tuft && strandWeights && alongStrand)
  for (const { secondaryDeformation } of locks) secondaryDeformation.hairTogether = null
  if (locks.length < 2) return
  const cell = CELL * faceHeight
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (const { rest } of locks) {
    for (let i = 0; i < rest.length; i += 2) {
      left = Math.min(left, rest[i])
      right = Math.max(right, rest[i])
      top = Math.min(top, rest[i + 1])
      bottom = Math.max(bottom, rest[i + 1])
    }
  }
  left -= cell
  top -= cell
  const cols = Math.ceil((right - left) / cell) + 2
  const rows = Math.ceil((bottom - top) / cell) + 2
  const chains = locks.flatMap(({ secondaryDeformation }) => secondaryDeformation.springs!.map(({ chain }) => chain))
  if (!(cell > 0 && cols * rows * chains.length <= MOST_WORK)) return
  const joints = chains.reduce((sum, chain) => sum + chain.links + 1, 0)
  const parts = joints + chains.reduce((sum, chain) => sum + chain.links, 0)
  /** What each place's hair goes by, by the parts, and how much hair it counts under `parts`. */
  let field: Shares[] = Array.from({ length: cols * rows }, () => new Map())
  let joint = 0
  let link = joints
  for (const lock of locks) {
    const { springs, strandWeights, alongStrand, hairlinePinWeights: pins } = lock.secondaryDeformation
    const firsts = springs!.map(({ chain }) => {
      const first = { joint, link }
      joint += chain.links + 1
      link += chain.links
      return first
    })
    eachPlace(lock, left, top, cell, cols, (place, corners, weights) => {
      const at = (values: ArrayLike<number>, stride = 1, k = 0) => corners.reduce((sum, corner, n) => sum + weights[n] * values[corner * stride + k], 0)
      const along = Math.max(0, Math.min(1, at(alongStrand!)))
      const pin = pins ? at(pins) : 0
      const shares = field[place]
      add(shares, parts, 1)
      springs!.forEach(({ chain, rootX, amplitudeScale }, k) => {
        const weight = (1 - pin) * at(strandWeights!, springs!.length, k) / amplitudeScale
        if (!(weight > 0)) return
        const down = along * chain.links
        const upper = Math.min(chain.links - 1, Math.floor(down))
        add(shares, firsts[k].joint + upper, weight * (upper + 1 - down))
        add(shares, firsts[k].joint + upper + 1, weight * (down - upper))
        // As a lock's width turns with it (deformAnime25DHairPoint).
        const reach = LOCK_HALF_WIDTH_SHARE * chain.linkLength * chain.links
        const across = weight * Math.max(-reach, Math.min(reach, left + place % cols * cell - rootX))
        const middle = Math.max(0, Math.min(chain.links - 1, down - 0.5))
        const before = Math.min(Math.max(0, chain.links - 2), Math.floor(middle))
        add(shares, firsts[k].link + before, across * (before + 1 - middle))
        if (middle > before) add(shares, firsts[k].link + before + 1, across * (middle - before))
      })
    })
  }
  field = even(even(field, cols, rows), 1, cols)
  const going: HairGoing = {
    chains,
    partX: new Float64Array(parts),
    partY: new Float64Array(parts),
    from: new Uint32Array(field.length + 1),
    part: new Uint32Array(field.reduce((sum, shares) => sum + Math.max(0, shares.size - 1), 0)),
    share: new Float32Array(field.reduce((sum, shares) => sum + Math.max(0, shares.size - 1), 0)),
    x: new Float64Array(field.length),
    y: new Float64Array(field.length),
    reach: LOCK_HALF_WIDTH_SHARE * Math.max(...chains.map((chain) => chain.linkLength * chain.links)),
    free: FREE * faceHeight,
    most: MOST * faceHeight,
    still: true,
  }
  let n = 0
  field.forEach((shares, place) => {
    for (const [part, share] of shares) {
      if (part === parts) continue
      going.part[n] = part
      going.share[n++] = share / shares.get(parts)!
    }
    going.from[place + 1] = n
  })
  for (const { rest, secondaryDeformation } of locks) {
    const places = new Uint16Array(rest.length * 2)
    const shares = new Float32Array(rest.length * 2)
    for (let i = 0; i < rest.length; i += 2) {
      const x = (rest[i] - left) / cell
      const y = (rest[i + 1] - top) / cell
      const u = x - Math.floor(x)
      const v = y - Math.floor(y)
      const first = Math.floor(y) * cols + Math.floor(x)
      const about = [first, first + 1, first + cols, first + cols + 1]
      // Only by those with hair at them.
      const by = [(1 - u) * (1 - v), u * (1 - v), (1 - u) * v, u * v].map((share, k) => field[about[k]].size ? share : 0)
      const sum = by.reduce((a, b) => a + b, 0)
      about.forEach((place, k) => {
        places[i * 2 + k] = place
        shares[i * 2 + k] = sum > 0 ? by[k] / sum : 0
      })
    }
    const loose = secondaryDeformation.alongStrand!.map((along) => 1 + TIP * smoothstep((along - TIP_FROM) / (1 - TIP_FROM)))
    secondaryDeformation.hairTogether = { going, places, shares, loose }
  }
}

function add(shares: Shares, part: number, share: number): void {
  shares.set(part, (shares.get(part) ?? 0) + share)
}

/** Each place of the grid a lock's mesh lies over, once, with the corners of the triangle it is in and its share of each. */
function eachPlace({ rest, indices: drawn, hairSurface }: Lock, left: number, top: number, cell: number, cols: number, visit: (place: number, corners: number[], weights: number[]) => void): void {
  const indices = hairSurface?.indices ?? drawn
  const seen = new Set<number>()
  for (let t = 0; t < indices.length; t += 3) {
    const corners = [indices[t], indices[t + 1], indices[t + 2]]
    const [ax, bx, cx] = corners.map((corner) => (rest[corner * 2] - left) / cell)
    const [ay, by, cy] = corners.map((corner) => (rest[corner * 2 + 1] - top) / cell)
    const area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
    if (Math.abs(area) < 1e-9) continue
    for (let row = Math.ceil(Math.min(ay, by, cy)); row <= Math.max(ay, by, cy); row++) {
      for (let col = Math.ceil(Math.min(ax, bx, cx)); col <= Math.max(ax, bx, cx); col++) {
        const second = ((col - ax) * (cy - ay) - (row - ay) * (cx - ax)) / area
        const third = ((bx - ax) * (row - ay) - (by - ay) * (col - ax)) / area
        const place = row * cols + col
        if (second < -1e-6 || third < -1e-6 || second + third > 1 + 1e-6 || seen.has(place)) continue
        seen.add(place)
        visit(place, corners, [1 - second - third, second, third])
      }
    }
  }
}

/** Half of each place's and a quarter of each neighbour's `step` before and after it, in lines `length` long. */
function even(field: readonly Shares[], step: number, length: number): Shares[] {
  return field.map((shares, place) => {
    const out: Shares = new Map()
    const at = step === 1 ? place % length : Math.floor(place / step)
    for (const [near, by] of [[at > 0 ? place - step : place, 1 / 4], [place, 1 / 2], [at + 1 < length ? place + step : place, 1 / 4]]) {
      for (const [part, share] of field[near]) add(out, part, share * by)
    }
    return out
  })
}

/** Works out how the front hair among `layers` goes as a whole this frame. */
export function writeFrontHairGoing(layers: readonly Pick<Lock, 'secondaryDeformation'>[]): void {
  for (const { secondaryDeformation: { hairTogether } } of layers) {
    if (hairTogether) return writeHairGoing(hairTogether.going)
  }
}

function writeHairGoing(going: HairGoing): void {
  const { chains, partX, partY, from, part, share, x, y } = going
  let joint = 0
  let furthest = 0
  for (const { links, offsetX, offsetY } of chains) {
    for (let k = 0; k <= links; k++) {
      partX[joint] = offsetX[k]
      partY[joint++] = offsetY[k]
      furthest = Math.max(furthest, offsetX[k] * offsetX[k] + offsetY[k] * offsetY[k])
    }
  }
  let turned = 0
  for (const chain of chains) {
    for (let k = 0; k < chain.links; k++) {
      const turn = hairChainTurn(chain, (k + 0.5) / chain.links)
      partX[joint] = Math.cos(turn) - 1
      partY[joint++] = Math.sin(turn)
      turned = Math.max(turned, Math.abs(turn))
    }
  }
  going.still = 2 * (Math.sqrt(furthest) + going.reach * turned) <= going.free
  if (going.still) return
  for (let place = 0; place < x.length; place++) {
    let sumX = 0
    let sumY = 0
    for (let n = from[place]; n < from[place + 1]; n++) {
      sumX += share[n] * partX[part[n]]
      sumY += share[n] * partY[part[n]]
    }
    x[place] = sumX
    y[place] = sumY
  }
}

/** Keeps a vertex's swing `out` by how the hair around it goes. */
export function keepTogether({ going, places, shares, loose }: Readonly<HairTogether>, vertex: number, out: { x: number; y: number }): void {
  if (going.still) return
  const { x, y } = going
  const free = going.free * loose[vertex]
  const most = going.most * loose[vertex]
  let goingX = 0
  let goingY = 0
  for (let k = vertex * 4; k < vertex * 4 + 4; k++) {
    goingX += shares[k] * x[places[k]]
    goingY += shares[k] * y[places[k]]
  }
  const apartX = out.x - goingX
  const apartY = out.y - goingY
  const square = apartX * apartX + apartY * apartY
  if (!(square > free * free)) return
  const apart = Math.sqrt(square)
  const kept = (free + (most - free) * (1 - Math.exp((free - apart) / (most - free)))) / apart
  out.x = goingX + apartX * kept
  out.y = goingY + apartY * kept
}

function smoothstep(value: number): number {
  const t = Math.max(0, Math.min(1, value))
  return t * t * (3 - 2 * t)
}
