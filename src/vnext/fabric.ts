// What a real cloth is, as it is measured, and what a net of it goes by. Everything is in metres, kilograms and seconds:
// how close the net is, how long its steps are and how large the figure is drawn do not tell in it.
//
// Worked out with + - * / and square roots alone, as cloth.ts.

import type { ClothNet } from './cloth'

/** A part of a piece that is more than one plain layer: a hem, a band down a front, ribs, a waistband. */
export interface Zone {
  /** From which end of the net it goes on inwards, over so much, in metres. `front`: whichever side of a coat's panel is before her. */
  from: 'top' | 'hem' | 'first' | 'last' | 'front'
  wide: number
  /** So many times as stiff to bend and as heavy as one plain layer of the piece, and as thick. */
  stiffer: number
  heavier: number
  thicker: number
  /** It is stiff, and goes in one piece. */
  whole?: boolean
  /** How many rows of a net it has to itself, at the end of a sleeve. */
  rows?: number
}

/** A cloth, as laboratories measure it. */
export interface Material {
  /** How thick one layer is, in metres. */
  thick: number
  /** How far its hairs stand off it, in metres. */
  fuzz?: number
  /** Kilograms a square metre of one layer. */
  weight: number
  /** Against bending, down it and round it, in newton metres. */
  bendDown: number
  bendRound: number
  /** Against being pushed aslant, in newtons a metre. */
  shear: number
  /** What rubs in it as it is bent and back, and as it is pushed aslant and back: half the width of the loop, in newtons, and in newtons a metre. */
  bendRubs: number
  shearRubs: number
  /** What rubs between it and what it lies on, as a share of what presses it there. */
  rub: number
  /** What a small stiff piece of it loses more of its speed than a sheet does, a second for each unit of it: it rubs on itself, and on what it lies on. Found by trying. */
  calms?: number
  /** How much it gives along a row, as a share. */
  opens: number
  /** Pressed pleats: how wide what is seen of one is, how deep its folds go under, and how far apart those hang, in metres. */
  pleat?: { wide: number, deep: number, gap: number }
  zones?: readonly Zone[]
}

/**
 * How much of what the body does cloth feels, 0 to 1, for every figure (what is tied in a bow more, being light and free): the rest of it takes the cloth along as one with
 * the bone it hangs on. It weighs and is as stiff as ever, and hangs still as drawn. This is a matter of taste.
 */
export const LIVELY = { body: 0.4, bow: 0.875, sleeve: 0.75 }

/**
 * How far cloth stands out of itself, for every figure: its bending length is so many times what was measured. A drawn
 * garment keeps its shape better than one of the same cloth would; what is stiffer than what stays so. Also of taste.
 */
export const STANDS = 2

/** What a cubic metre of air weighs, and how deep a layer of it goes along with cloth. */
const AIR = 1.2
const LAYER = 0.04
const EARTH = 9.8
/** What cloth loses to the air it drags about, however slowly it goes: newtons for each square metre and each metre a second. */
const SLOW_AIR = 0.15
/** And in itself, a second for each unit of speed: with these two, sheets of four cloths 59 cm long swing out as they were measured to. And by its threads sliding on each other, in square metres a second. */
const LOSES = 2
const SLIDES = 0.012
/** What a small stiff piece loses besides, of a cloth that does not tell: a second for each unit of speed. Not tried on others than satin and shirting. */
const CALMS = 8
/** Pleats rub on each other as they swing: so much more. Not measured; so that a skirt comes to rest as they do. */
const RUBBED = 1.5
/** Before its threads slide cloth is so many times stiffer than after, on top of that: where the steps are too long for that, less, but never less than the second. */
const STICKS = [3, 0.5] as const
/** The same as it is pushed aslant. */
export const SHEARS = 0.5
/** A stiff part is so many times stiffer. */
const WHOLE = 1000
/** Pleats that hang apart are corrugated: to bend down them takes more than their layers do, by so much for the square of each metre between those (pleat2.mts, for hangings of 15 cm). */
const CORRUGATED = 3.9e6
/** A pleat is drawn open along its layers, not square to them: so many times as stiff (the same, for a tenth to a third of its width). */
const ALONG = 8
/** Pulls stiffer than this, a second and second for each unit of way, are not to be gone by in steps of 1/480 s; shorter steps bear more. */
const RATE = 480
const MOST_BEND = 16000
const MOST_FOLD = 12000
/** Cloth that is pressed together buckles; how far a cell of the net may close, at most. */
const CLOSES = 0.3
/** So much of itself, in metres, hangs on a cell of it as it is pressed together. */
const HANGS = 0.3
const PI2 = 9.869604401089358

/**
 * The cloth as a net with its points `cell` metres apart can have it fold: straight between them, it has no rounder bend
 * than half of that, and what folds closer of itself under `long` metres of its weight (foldRadius) would stand out in points.
 */
export function asFolds(m: Material, cell: number, long: number): Material {
  const least = 2 * m.weight * EARTH * long * cell * cell / 4
  return { ...m, bendDown: Math.max(m.bendDown, least), bendRound: Math.max(m.bendRound, least) }
}

/** The same cloth with a bending length `by` times as long. What rubs in it as it is bent stays as measured: with more of that it would not come back, but stay as it was bent. */
export function standing(m: Material, by: number): Material {
  const stiffer = by * by * by
  return by === 1 ? m : { ...m, bendDown: m.bendDown * stiffer, bendRound: m.bendRound * stiffer }
}

/** What a net of cloth goes by: for each of its points, or the threads that end there. */
export interface Made {
  /** One over what each point weighs with the air that goes along; what pulls it down, and that with what it weighs. */
  light: Float64Array
  falls: Float64Array
  heavy: Float64Array
  /** Bent down: what pulls the lower of three points, and the upper one, for each unit the lower is off. How far off it is as its threads slide. */
  below: Float64Array
  above: Float64Array
  slips: Float64Array
  /** How many times stiffer it is till then: down and round. */
  sticks: Float64Array
  sticksRound: Float64Array
  /** Bent round, for the point in the middle: the same by the next and the last; slips by how far it is turned from one thread to the next. */
  ahead: Float64Array
  behind: Float64Array
  slipsRound: Float64Array
  /** At the top, where it goes on as what it hangs on has it. */
  top: Float64Array
  /** Aslant, both ways; the most either pulls by, for it buckles; and how far it is out as its threads slide. */
  aslant: Float64Array
  buckles: Float64Array
  slipsAslant: Float64Array
  /** Round it: what draws a fold back, and how far each may close. */
  fold: Float64Array
  closes: Float64Array
  /** Threads sliding on each other, for the thread above each point: newtons for each metre a second. */
  slides: Float64Array
  /** What it loses, a second for each unit of speed; and to the air, a metre for each unit of what is square to it. */
  loses: Float64Array
  drag: Float64Array
  /** How stiff it is to bend at each point, down and round, in newton metres. */
  stiffDown: Float64Array
  stiffRound: Float64Array
  /** What of its stiffness the steps are short enough for, where least: 1 is all of it. */
  kept: { bend: number, round: number, fold: number }
}

const pleated = ({ pleat }: Pick<Material, 'pleat'>) => pleat ? 1 + 2 * pleat.deep / pleat.wide : 1

/** How thick it is where it lies on something, folds and all, in metres. */
export function depth(m: Material, layers = 1): number {
  return m.thick * pleated(m) * layers
}

/**
 * How far apart the middles of two cloths are at least that lie on each other, in metres; `under` is null on a body. The
 * net is straight for `cell` between its points, over what is `round` in radius: it must stand off by what that cuts off.
 */
export function gapOf(over: Material, under: Material | null, cell: number, round: number): number {
  return (depth(over) + (under ? depth(under) : 0)) / 2 + (over.fuzz ?? 0) + (under?.fuzz ?? 0) + cell * cell / (8 * round)
}

/** The radius cloth folds over by itself where `long` metres of it hang on either side: that of its middle, never less than its own thickness lets it. */
export function foldRadius(m: Material, long: number): number {
  return Math.max(m.thick / 2, Math.sqrt(m.bendDown / (2 * m.weight * EARTH * long)))
}

/**
 * `plain` is the same cloth as measured, if `m` stands more: pushed aslant or together it still buckles as that does, or it would go like paper.
 * With `flat` the net bends less than the cloth would, to have no points: then what that would fold in between is not to be
 * seen in it, and it gives way aslant as a piece half as wide as the tube does, not as one cell.
 * With `whole` none of what bends it is left out, however stiff: what goes by that has to find it from where each step ends.
 */
export function make(m: Material, net: ClothNet, rate: number, plain = m, flat = false, whole = false): Made {
  const { across, rows, closed, rest, metre } = net
  const count = across * rows
  const all = () => new Float64Array(count)
  const apart = (i: number, j: number) => {
    const [x, y, z] = [rest[i * 3]! - rest[j * 3]!, rest[i * 3 + 1]! - rest[j * 3 + 1]!, rest[i * 3 + 2]! - rest[j * 3 + 2]!]
    return Math.max(1e-4, Math.sqrt(x * x + y * y + z * z) / metre)
  }
  const next = (i: number) => (i + 1) % across !== 0 ? i + 1 : closed ? i + 1 - across : -1
  const last = (i: number) => i % across !== 0 ? i - 1 : closed ? i - 1 + across : -1
  const down = Float64Array.from({ length: count }, (_, i) => i < across ? 0 : apart(i, i - across))
  const round = Float64Array.from({ length: count }, (_, i) => next(i) < 0 ? 0 : apart(i, next(i)))
  // Half way to each neighbour: how wide the cloth of a point is, and how long. The hem's is half as long.
  const sides = (i: number): [number, number, number, number] => [down[i]! / 2, i + across < count ? down[i + across]! / 2 : 0, last(i) < 0 ? 0 : round[last(i)]! / 2, round[i]! / 2]
  const wide = Float64Array.from({ length: count }, (_, i) => sides(i)[2] + sides(i)[3])
  const long = Float64Array.from({ length: count }, (_, i) => sides(i)[0] + sides(i)[1])
  const many = pleated(m)

  // How much of each point's cloth is in each zone, and what that makes of it. What lies side by side to a bend bears it
  // together; of what comes one after the other along it the softest gives.
  const layers = all().fill(many)
  const downBy = all().fill(many * (1 + CORRUGATED * (m.pleat ? m.pleat.gap * m.pleat.gap : 0)))
  const roundBy = all().fill(1)
  for (const { from, wide: over, stiffer: more, heavier, whole: one } of m.zones ?? []) {
    // Only what it is sewn into knows which side that is.
    if (from === 'front') continue
    const stiffer = one ? WHOLE : more
    for (let i = 0; i < count; i++) {
      const [up, low, left, right] = sides(i)
      let far = 0
      if (from === 'hem') {
        for (let j = i + across; j < count; j += across) far += down[j]!
      }
      else if (from === 'top') {
        for (let j = i; j >= across; j -= across) far += down[j]!
      }
      else if (from === 'first') {
        for (let j = i; j % across !== 0; j--) far += round[j - 1]!
      }
      else {
        for (let j = i; (j + 1) % across !== 0; j++) far += round[j]!
      }
      const [near, off] = from === 'hem' ? [low, up] : from === 'top' ? [up, low] : from === 'first' ? [left, right] : [right, left]
      const share = Math.min(1, Math.max(0, over - far + near) / (near + off || 1))
      if (share === 0) continue
      const beside = 1 + share * (stiffer - 1)
      const after = 1 / (1 - share * (1 - 1 / stiffer))
      const ends = from === 'hem' || from === 'top'
      layers[i] = layers[i]! * (1 + share * (heavier - 1))
      downBy[i] = downBy[i]! * (ends ? after : beside)
      roundBy[i] = roundBy[i]! * (ends ? beside : after)
    }
  }

  const [light, falls, heavy, loses, drag] = [all(), all(), all(), all(), all()]
  for (let i = 0; i < count; i++) {
    const area = Math.max(1e-8, wide[i]! * long[i]!)
    const own = m.weight * layers[i]! * area
    const mass = own + AIR * LAYER * area
    light[i] = 1 / mass
    falls[i] = EARTH * own / mass
    heavy[i] = EARTH * own
    loses[i] = LOSES * (m.pleat ? RUBBED : 1) + (whole ? m.calms ?? CALMS : 0) + SLOW_AIR * area / mass
    drag[i] = 0.5 * AIR * area / mass
  }

  /** What sticks is the cloth's own, as measured, however far it stands. */
  const [ownDown, ownRound] = [Math.min(1, plain.bendDown / m.bendDown), Math.min(1, plain.bendRound / m.bendRound)]
  const kept = { bend: 1, round: 1, fold: 1 }
  const finer = (rate / RATE) * (rate / RATE)
  /** What share of a pull `k` the steps bear, and how much more may stick on top. */
  const bears = (k: number, most: number, of: keyof typeof kept, i = 0, sticks?: Float64Array, own = 1) => {
    const room = whole && of !== 'fold' ? Infinity : most * finer / k
    const more = sticks ? own * Math.min(STICKS[0], Math.max(STICKS[1], room - 1)) : 0
    if (sticks) sticks[i] = more
    const by = Math.min(1, room / (1 + more))
    kept[of] = Math.min(kept[of], by)
    return by
  }
  const [sticks, sticksRound, stiffDown, stiffRound] = [all(), all(), all(), all()]
  const [below, above, slips, top] = [all(), all(), all(), all()]
  for (let i = 2 * across; i < count; i++) {
    const b = i - across
    const [l1, l2] = [down[b]!, down[i]!]
    const each = (l1 + l2) / 2
    const stiff = stiffDown[i] = m.bendDown * downBy[b]!
    const by = stiff * wide[b]! / (Math.min(l1, l2) * l2 * each)
    const less = bears(by * Math.max(light[i]!, light[b]!, light[b - across]!), MOST_BEND, 'bend', i, sticks, ownDown)
    below[i] = less * stiff * wide[b]! / (l2 * l2 * each)
    above[i] = less * stiff * wide[b]! / (l2 * l1 * each)
    slips[i] = m.bendRubs * many / (sticks[i]! * stiff * less) * l2 * each * metre
  }
  for (let i = across; i < 2 * across; i++) {
    const l = down[i]!
    const by = 2 * m.bendDown * downBy[i]! * wide[i]! / (l * l * l)
    top[i] = by * bears(by * light[i]!, MOST_BEND, 'bend')
  }
  // A pleat is pressed: its creases have the angle they were drawn with, and give as an arc of the cloth's own thickness
  // does. To bend round it, and to open, what is folded under has to bend as well.
  const crease = Math.sqrt(PI2) * m.thick
  const joints = m.pleat ? m.pleat.wide / (m.pleat.wide + 2 * m.pleat.deep + 2 * crease) : 1
  const [ahead, behind, slipsRound] = [all(), all(), all()]
  for (let i = across; i < count; i++) {
    const [n, p] = [next(i), last(i)]
    if (n < 0 || p < 0) continue
    const [l1, l2] = [round[p]!, round[i]!]
    const each = (l1 + l2) / 2
    const least = Math.min(l1, l2)
    const stiff = stiffRound[i] = m.bendRound * joints * roundBy[i]!
    const less = bears(stiff * long[i]! / (least * least * each) * Math.max(light[i]!, light[n]!, light[p]!), MOST_BEND, 'round', i, sticksRound, ownRound)
    ahead[i] = less * stiff * long[i]! / (l2 * each)
    behind[i] = less * stiff * long[i]! / (l1 * each)
    slipsRound[i] = m.bendRubs / (sticksRound[i]! * stiff * less) * each
  }
  const halves = Array.from({ length: rows }, (_, r) => round.subarray(r * across, (r + 1) * across).reduce((a, w) => a + w, 0) / 2)
  const [aslant, buckles, slipsAslant, fold, closes, slides] = [all(), all(), all(), all(), all(), all()]
  for (let i = across; i < count; i++) {
    const heavier = 1 / Math.max(light[i]!, light[i - across]!)
    slides[i] = Math.min(SLIDES * wide[i]! * m.weight * layers[i]! / down[i]!, rate / 8 * heavier)
    const n = next(i)
    if (n < 0) continue
    const [a, b] = [(down[i]! + down[n]!) / 2, (round[i]! + round[i - across]!) / 2]
    const l2 = a * a + b * b
    const lightest = Math.max(light[i]!, light[n]!, light[i - across]!, light[n - across]!)
    const stiffer = Math.min(layers[i]!, layers[n]!) / many
    const bends = Math.sqrt(plain.bendDown * downBy[i]! * plain.bendRound * joints * roundBy[i]!)
    const by = m.shear * joints * stiffer * l2 / (2 * a * b)
    aslant[i] = by
    // A cell pushed aslant or together buckles between its threads: the closer they are, the later.
    const wave = flat ? Math.max(b, halves[Math.floor(i / across)]!) : b
    buckles[i] = 5.35 * PI2 * bends / (wave * wave) * Math.sqrt(l2) / 2 * metre
    slipsAslant[i] = m.shearRubs * joints * stiffer * Math.sqrt(l2) / 2 / (by * SHEARS) * metre
    const stiff = m.bendRound * roundBy[i]!
    const deep = m.pleat?.deep ?? 0
    const opens = m.pleat ? ALONG * stiff * m.pleat.wide / (2 * deep * deep * deep / 3 + 2 * deep * deep * crease) : 4 * PI2 * stiff / (b * b) / CLOSES
    const k = opens * long[i]! / b
    fold[i] = k * bears(k * lightest, MOST_FOLD, 'fold')
    const presses = m.weight * many * EARTH * HANGS
    closes[i] = m.pleat ? CLOSES : CLOSES * presses / (presses + 4 * PI2 * plain.bendRound * roundBy[i]! / (b * b))
  }
  return { light, falls, heavy, below, above, slips, sticks, sticksRound, ahead, behind, slipsRound, top, aslant, buckles, slipsAslant, fold, closes, slides, loses, drag, stiffDown, stiffRound, kept }
}
