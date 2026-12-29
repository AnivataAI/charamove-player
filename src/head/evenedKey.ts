import type { Anime25DTurnKey, Anime25DTurnKeyforms, Anime25DTurnLattice } from './turnKeyforms'

/** How far the face's key is evened, as a share of its box: the standard deviation of the average it is taken by. */
const FACE_EVENING = 0.08
/** And how far where the jaw is to be as drawn: no more than takes the fit's own bumps out. */
const JAW_EVENING = 0.04
/** And where she is turned and it is to be as drawn (`evenedAsDrawn`), and how many times over. */
const TURNED_EVENING = 0.03
const TURNED_ROUNDS = 9
/** Only a key of so many points a side, both ways, has a turned chin's tip in it: a coarser one has a corner either side, which would show. */
const TURNED_GRID = 33
/** Where down its box the face's key begins to be evened, and from where it is wholly so: her jaw, not her temples. */
const EVENED_FROM = 0.5
const EVENED_BY = 0.8
/**
 * Where her cheek by the near ear keeps to the drawing: from its edge, as shares of the box's width, whole to the first
 * and gone by the second; and down the box the same.
 */
const CHEEK_ACROSS = [0.25, 0.5] as const
const CHEEK_DOWN = [0.7, 0.9] as const

/** Asked for on a face's key (jawAsDrawn). A symbol, so that no package can. */
const JAW_AS_DRAWN = Symbol('jaw as drawn')
/** On a key, the one raising the part where it is turned too, if that is another. */
export const UP_TURNED = Symbol('up, turned')

interface Marked { [JAW_AS_DRAWN]?: true, [UP_TURNED]?: Anime25DTurnLattice }

/**
 * Keys whose face, raised straight, has the jaw as wide and flat as it was drawn, and is not evened to a rounder one;
 * raised and turned the raising is evened as ever. Turned, her chin goes as far as it was drawn, and not back toward the
 * front, if the key is fine enough to tell (TURNED_GRID): what bumps are wider than a few of its points are then drawn
 * too. The keys given are left as they are.
 */
export function jawAsDrawn(keyforms: Readonly<Anime25DTurnKeyforms>): Anime25DTurnKeyforms {
  const marked: Marked = { [JAW_AS_DRAWN]: true }
  return keyforms.face ? { ...keyforms, face: { ...keyforms.face, ...marked } } : keyforms
}

export function upTurned(key: Readonly<Anime25DTurnKey>): Anime25DTurnLattice | undefined {
  return (key as Marked)[UP_TURNED]
}

const evenedFaces = new WeakMap<Anime25DTurnKey, Anime25DTurnKey>()

/**
 * The face's key, evened. It is fitted along the drawn line of her jaw, and
 * the fit leaves small bumps there from one lattice point to the next, which
 * draw her chin flat or with a corner either side. The skin has no feature of
 * its own to keep in place, so its key can be averaged over its neighbours;
 * above the jaw it is left as fitted, where it meets her ears. A mouth, nose
 * or brow that takes the face's key takes it evened too, and stays on the skin.
 * Turned, the average draws her cheek in from the near ear, the left one of the canvas at
 * a full turn right, and what is behind shows between the two: there it is kept out where it was fitted.
 */
export function evenedFace(keyforms: Readonly<Anime25DTurnKeyforms>): Anime25DTurnKey | undefined {
  const face = keyforms.face
  if (!face) return undefined
  let evened = evenedFaces.get(face)
  if (!evened) {
    const asDrawn = (face as Marked)[JAW_AS_DRAWN] && Math.min(face.plus.grid, face.minus.grid) >= TURNED_GRID
    const turned = (lattice: Anime25DTurnLattice, side: 1 | -1) =>
      asDrawn ? finer(cheekKept(lattice, side, evenedAsDrawn(lattice))) : cheekKept(lattice, side)
    evened = { ...face, plus: turned(face.plus, 1), minus: turned(face.minus, -1) }
    if (face.up) {
      evened.up = evenedLattice(face.up)
      if ((face as Marked)[JAW_AS_DRAWN]) Object.assign(evened, { up: evenedLattice(face.up, JAW_EVENING), [UP_TURNED]: evened.up })
    }
    if (face.down) evened.down = evenedLattice(face.down)
    evenedFaces.set(face, evened)
  }
  return evened
}

/** Eased from 0 at `from` to 1 at `by`. */
function eased(at: number, from: number, by: number): number {
  const t = Math.max(0, Math.min(1, (at - from) / (by - from)))
  return t * t * (3 - 2 * t)
}

/** A turn's lattice evened, but no further into her face by the near ear than as fitted; `side` 1 has that ear on the left of the canvas, -1 on the right. */
export function cheekKept(lattice: Readonly<Anime25DTurnLattice>, side: 1 | -1, evened = evenedLattice(lattice)): Anime25DTurnLattice {
  const { grid, back } = lattice
  const last = grid - 1
  return {
    ...evened,
    back: evened.back.map((v, n) => {
      // A lattice point's offset is back to rest: less of it at the left edge draws the edge further right.
      const drawnIn = (back[n]! - v) * side
      if (n % 2 || drawnIn <= 0) return v
      const across = ((n / 2) % grid) / last
      const down = Math.floor(n / 2 / grid) / last
      const share = (1 - eased(side > 0 ? across : 1 - across, ...CHEEK_ACROSS)) * (1 - eased(down, ...CHEEK_DOWN))
      return v + (back[n]! - v) * share
    }),
  }
}

/**
 * A lattice with its lower part averaged, what that took off averaged too and put back, and so on. One average as wide
 * as takes a fit's bumps out takes a turned chin back too: it goes further than the jaw either side of it, and comes out
 * round and near the middle again. This way what bends over a few lattice points stays, and only what jumps to and fro
 * from one to the next is eased.
 */
export function evenedAsDrawn(lattice: Readonly<Anime25DTurnLattice>): Anime25DTurnLattice {
  const { grid, back } = lattice
  let even: number[] = back.map(() => 0)
  for (let round = 0; round < TURNED_ROUNDS; round++) {
    const left = averagedLattice(back.map((v, n) => v - even[n]!), grid, TURNED_EVENING)
    even = even.map((v, n) => v + left[n]!)
  }
  return lowered(lattice, even)
}

/**
 * A lattice with its lower part averaged over its neighbours, across and then down. Past an edge
 * the offsets go on as they came to it (each the edge's twice less the one as
 * far inside), so a key that only moves or stretches the part is left as it is.
 */
export function evenedLattice(lattice: Readonly<Anime25DTurnLattice>, evening = FACE_EVENING): Anime25DTurnLattice {
  return lowered(lattice, averagedLattice(lattice.back, lattice.grid, evening))
}

function averagedLattice(back: readonly number[], grid: number, evening: number): number[] {
  const last = grid - 1
  const deviation = evening * last
  const reach = Math.ceil(3 * deviation)
  const weights = Array.from({ length: 2 * reach + 1 }, (_, n) => Math.exp((-0.5 * (n - reach) * (n - reach)) / (deviation * deviation)))
  const total = weights.reduce((sum, w) => sum + w, 0)
  const averaged = (values: readonly number[], step: number, across: number) => {
    const out = Array.from(values)
    for (let line = 0; line < grid; line++) {
      for (let c = 0; c < 2; c++) {
        const at = (n: number) => values[(line * across + n * step) * 2 + c]
        for (let n = 0; n < grid; n++) {
          let sum = 0
          for (let k = -reach; k <= reach; k++) {
            const m = n + k
            const value = m < 0 ? 2 * at(0) - at(-m) : m > last ? 2 * at(last) - at(2 * last - m) : at(m)
            sum += weights[k + reach] * value
          }
          out[(line * across + n * step) * 2 + c] = sum / total
        }
      }
    }
    return out
  }
  return averaged(averaged(back, 1, grid), grid, 1)
}

/** The lattice with a point more between any two, on the curve through them: between points it is read as straight, and a chin as tight as drawn would show it. */
function finer(lattice: Readonly<Anime25DTurnLattice>): Anime25DTurnLattice {
  const { grid, back } = lattice
  const last = grid - 1
  const side = 2 * grid - 1
  const between = (at: (n: number) => number, n: number) => {
    const past = (m: number) => m < 0 ? 2 * at(0) - at(-m) : m > last ? 2 * at(last) - at(2 * last - m) : at(m)
    return (9 * (at(n) + at(n + 1)) - past(n - 1) - past(n + 2)) / 16
  }
  const out = Array.from<number>({ length: side * side * 2 })
  for (let c = 0; c < 2; c++) {
    for (let j = 0; j < grid; j++) {
      const at = (i: number) => back[(j * grid + i) * 2 + c]!
      for (let i = 0; i < side; i++) out[(2 * j * side + i) * 2 + c] = i % 2 ? between(at, (i - 1) / 2) : at(i / 2)
    }
    for (let i = 0; i < side; i++) {
      const at = (j: number) => out[(2 * j * side + i) * 2 + c]!
      for (let j = 0; j < last; j++) out[((2 * j + 1) * side + i) * 2 + c] = between(at, j)
    }
  }
  return { ...lattice, grid: side, back: out }
}

/** The lattice with its lower part as `even` has it, gradually. */
function lowered(lattice: Readonly<Anime25DTurnLattice>, even: readonly number[]): Anime25DTurnLattice {
  const { grid, back } = lattice
  const last = grid - 1
  return {
    ...lattice,
    back: back.map((v, n) => {
      return v + (even[n] - v) * eased(Math.floor(n / 2 / grid) / last, EVENED_FROM, EVENED_BY)
    }),
  }
}
