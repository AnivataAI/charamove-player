// What a garment is made of, by the name its package gives it; what that cloth is as it is measured; and what of it is
// more than one layer. How it goes from there is told in fabric.ts.

import type { Fabric } from './cloth'
import type { DrawnEdge } from './edge'
import type { Material, Zone } from './fabric'
import type { VnextManifest, VnextPart } from './format'
import { fabricOf } from './cloth'

/** What rubs between a cloth and what it lies on: silk and satin, plain weaves, wool that is knitted. */
const RUB = { smooth: 0.3, middle: 0.6, rough: 0.9 } as const

/**
 * A kind of cloth: millimetres and grams a square metre of one layer; against bending down its threads and across them, in
 * micronewton metres; against being pushed aslant, in newtons a metre; how wide the loop is as it is bent and back, in
 * millinewtons. What a small piece of it calms by is none of its measures: it is as much as lets a piece that stops swing
 * over once and no more. Left out is what no measure was found of, or what was not tried yet.
 */
interface Kind { thick?: number, weight?: number, down: number, round: number, shear?: number, loop?: number, rub?: keyof typeof RUB, fuzz?: number, calms?: number }

/** The kinds a package may name: a package with another is refused. */
const KINDS: Readonly<Record<string, Kind>> = {
  shirting_plain: { thick: 0.3, weight: 125, down: 10, round: 4.5, shear: 75, loop: 0.27, calms: 8 },
  thin_cotton: { thick: 0.19, weight: 60, down: 3, round: 2.6 },
  skirt_twill: { thick: 0.5, weight: 210, down: 9, round: 6.3, shear: 40, loop: 0.65 },
  knit_fine: { thick: 1.1, weight: 240, down: 3, round: 1.6, shear: 33, loop: 0.25, rub: 'rough', fuzz: 0.4 },
  knit_rib: { thick: 1.75, weight: 404, down: 25, round: 5, shear: 30, rub: 'rough', fuzz: 0.4 },
  ribbon_satin: { thick: 0.18, weight: 115, down: 11, round: 8, shear: 14, rub: 'smooth', calms: 8 },
  taffeta: { thick: 0.2, weight: 82.6, down: 11.1, round: 10, shear: 115, rub: 'smooth' },
  chiffon: { thick: 0.18, weight: 36, down: 0.6, round: 0.55, shear: 22 },
  tulle: { weight: 12, down: 0.018, round: 0.018 },
  denim: { thick: 0.85, weight: 355, down: 30, round: 25, shear: 190, loop: 2.8 },
  trench_cotton: { thick: 0.65, weight: 240, down: 20, round: 9, shear: 100, loop: 1.8 },
  coat_wool: { thick: 1.4, weight: 320, down: 24, round: 18, shear: 45, rub: 'rough', fuzz: 0.4 },
  leather: { thick: 0.8, down: 110, round: 110 },
  kimono_silk: { thick: 0.42, weight: 142, down: 5.2, round: 6.9, shear: 25, loop: 0.24, rub: 'smooth' },
  kimono_cotton: { thick: 0.45, down: 5, round: 5, shear: 70, loop: 0.5 },
  hosiery_opaque: { thick: 0.7, weight: 200, down: 2, round: 1.3, shear: 33 },
  stretch_knit: { thick: 0.56, weight: 215, down: 2, round: 2 },
  lining: { thick: 0.17, weight: 112, down: 6.8, round: 5.4, shear: 21, rub: 'smooth' },
}
/** Pressed pleats, in metres: how wide what is seen of one is, how deep its folds go under, and how far apart those hang. */
const PLEAT = { wide: 0.048, deep: 0.03, gap: 0.001 } as const
/** Woven cloth gives so much along its threads. */
const OPENS = 0.005
/** A hem is folded so far up where the package does not say, in metres. */
const HEM = 0.02
/** How an edge may be made, and how many layers lie there. */
const LAYERS = { single: 1, folded: 2, rib_folded: 2, rolled: 3, faced: 3, placket: 3 } as const
/** So many times as stiff as one layer it is there, and as heavy. */
const STIFFER = { single: 1, folded: 5, rib_folded: 3, rolled: 10, faced: 14, placket: 14 } as const
const HEAVIER = { single: 1, folded: 2, rib_folded: 2, rolled: 3, faced: 2.6, placket: 2.6 } as const
/** How a whole garment is made: one layer of it; that laid in pleats, which fold round her as they will; or two layers sewn on each other round the edge. */
const MAKES = ['single', 'pleated', 'double'] as const
/**
 * Two such layers weigh and rub twice what one does. How stiff they are is worked out, not measured: two that slide are
 * twice as stiff as one, two sewn close 10 to 12 times; those that hold on each other only at the edge, as a hem folded once.
 */
const DOUBLE = { layers: LAYERS.folded, stiffer: STIFFER.folded, heavier: HEAVIER.folded } as const

/** Where a garment ends, as the package tells it. */
export interface VnextEdge extends DrawnEdge {
  /** The name of the part it is an edge of, and what of that. */
  part: string
  kind: 'hem' | 'front' | 'cuff'
  /** What colour the cloth has there: one, or one for each place of the line; as #rrggbb. */
  color: string | string[]
  /** The colour of the line it is drawn with. */
  lineColor?: string
  fabric: string
  make: keyof typeof LAYERS
  /** How far within the edge the seam of that is, in drawing pixels. */
  seamPx?: number
}

export interface VnextGarment { id: string, fabric: string, make: typeof MAKES[number] }

export const isKind = (name: unknown): name is string => typeof name === 'string' && Object.hasOwn(KINDS, name)
export const isEdgeMake = (name: unknown): name is keyof typeof LAYERS => typeof name === 'string' && Object.hasOwn(LAYERS, name)
/** How thick a garment of a cloth is where it ends, in millimetres; 0 where that is not known. */
export const thickAt = (fabric: string, make: keyof typeof LAYERS) => isKind(fabric) && isEdgeMake(make) ? (KINDS[fabric]!.thick ?? 0) * LAYERS[make] : 0
export const isMake = (name: unknown): name is VnextGarment['make'] => MAKES.includes(name as VnextGarment['make'])

type Told = Pick<VnextManifest, 'garments' | 'garmentsOnTrial' | 'edges'> & { drawing?: Pick<VnextManifest['drawing'], 'pixelsPerMm'> }

/** Said once a figure is loaded whose garments are named and left out of account; else nothing. */
export function leftOut({ garments, garmentsOnTrial }: Told): string | null {
  return garments?.length && !garmentsOnTrial ? 'This figure package names what its garments are made of; until that is finished they go as before' : null
}

/** Which the garment is the sleeves come out of: as the package tells it; an older one tells none, and has but one on the trunk. */
export function coatIn(parts: readonly VnextPart[]): (part: VnextPart) => boolean {
  return parts.some(part => part.coat) ? part => part.coat === true : part => part.role === 'trunk' && part.material === 'garment'
}

/** What of a cloth was never measured, that it cannot go without. */
const lacks = (fabric: string) => (['thick', 'weight', 'shear'] as const).filter(of => KINDS[fabric]![of] === undefined)

/** A part whose package does not tell well enough what it is made of: what garment it says that is and of what cloth, if it does; and what is not told, or not known of that cloth. */
export interface VnextUnread { readonly part: string, readonly garment: string | null, readonly fabric: string | null, readonly lacks: readonly string[] }

/** The edges of a part that it is stiffer or heavier at. Ribs at the end of a sleeve hold it to the arm: that is no hem that hangs. */
const edgesOf = (edges: Told['edges'], name: string) => (edges ?? []).filter(e => e.part === name && e.make !== 'single' && !(e.kind === 'cuff' && e.make === 'rib_folded'))

/** What is wrong with what a package tells a part of a garment to be made of; null if nothing is. */
function amiss({ garments, edges }: Told, { name, garment }: Pick<VnextPart, 'garment' | 'name'>): VnextUnread | null {
  const word = (v: unknown) => typeof v === 'string' ? v : null
  const all = (Array.isArray(garments) ? garments as unknown[] : []).filter((g): g is Partial<Record<keyof VnextGarment, unknown>> => typeof g === 'object' && g !== null && 'id' in g && g.id === garment)
  const { fabric, make } = all[0] ?? {}
  const wrong = all.length !== 1
    ? ['garment']
    : [
        ...!isKind(fabric) ? ['fabric'] : lacks(fabric),
        ...!isMake(make) ? ['make'] : [],
        ...edgesOf(edges, name).flatMap(({ kind, fabric: of, make: made, seamPx }) => [
          ...!isKind(of) ? ['fabric'] : made === 'rib_folded' ? lacks(of).map(what => `${of} ${what}`) : [],
          ...!isEdgeMake(made) ? ['make'] : [],
          ...seamPx !== undefined && !(typeof seamPx === 'number' && seamPx > 0 && seamPx < Infinity) ? ['seamPx'] : [],
        ].map(what => `${kind} ${what}`)),
      ]
  return wrong.length ? { part: name, garment: word(garment), fabric: word(fabric), lacks: [...new Set(wrong)] } : null
}

/**
 * The parts that go as if nothing were told of what they are made of, though their package means to tell it of what she
 * wears: she can still be played, but not as she is meant to be. What hangs on her and is told to be of no garment is one.
 */
export function unreadGarments(manifest: Told & Pick<VnextManifest, 'parts'>): VnextUnread[] {
  const { garments, garmentsOnTrial, parts } = manifest
  if (!garmentsOnTrial) return []
  const isCoat = coatIn(parts)
  const told = Array.isArray(garments) ? garments.length > 0 : garments !== undefined
  return parts.flatMap((part) => {
    if (part.garment !== undefined) return amiss(manifest, part) ?? []
    return told && (part.role === 'skirt' || part.role === 'sleeve' || isCoat(part)) ? { part: part.name, garment: null, fabric: null, lacks: ['garment'] } : []
  })
}

/** That in words, for whoever looks after the package. */
export const unreadInWords = (unread: readonly VnextUnread[]) => `This figure package does not tell what these are made of, so they go as if it told nothing: ${unread.map(({ part, garment, fabric, lacks: of }) => `${part}${garment ? ` (${garment}${fabric ? ` of ${fabric}` : ''})` : ''} lacks ${of.join(', ')}`).join('; ')}`

/** One layer of a cloth as it is measured; nothing where too little of it is known. */
function materialOf(fabric: string): Material | null {
  const { thick, weight, down, round, shear, loop, rub = 'middle', fuzz, calms } = KINDS[fabric]!
  if (thick === undefined || weight === undefined || shear === undefined) return null
  return {
    thick: thick / 1e3,
    weight: weight / 1e3,
    bendDown: down / 1e6,
    bendRound: round / 1e6,
    shear,
    // Where the loop was not measured: as wide for how stiff they are as those that were.
    bendRubs: loop === undefined ? 30 * down / 1e6 : loop / 2 / 1e3,
    shearRubs: shear / 100,
    rub: RUB[rub],
    opens: OPENS,
    ...(fuzz === undefined ? {} : { fuzz: fuzz / 1e3 }),
    ...(calms === undefined ? {} : { calms }),
  }
}

/** Two layers of that, sewn on each other round the edge. */
function twice(one: Material): Material {
  const { layers, stiffer, heavier } = DOUBLE
  return {
    ...one,
    thick: one.thick * layers,
    weight: one.weight * heavier,
    bendDown: one.bendDown * stiffer,
    bendRound: one.bendRound * stiffer,
    shear: one.shear * layers,
    bendRubs: one.bendRubs * layers,
    shearRubs: one.shearRubs * layers,
  }
}

/** What of a part is more than one layer, by the edges its package tells: as many times what one of the garment is. */
function zonesOf({ edges, drawing }: Told, part: Pick<VnextPart, 'name' | 'role'>, { fabric, make }: Pick<VnextGarment, 'fabric' | 'make'>): Zone[] {
  const zones: Zone[] = []
  // An edge tells of all the layers there: of two sewn on each other they are the first two.
  const more = (times: number, of: keyof typeof DOUBLE) => make === 'double' ? Math.max(1, times / DOUBLE[of]) : times
  for (const kind of ['hem', 'cuff', 'front'] as const) {
    const some = edgesOf(edges, part.name).filter(e => e.kind === kind)
    const first = some[0]
    if (!first) continue
    const seams = some.flatMap(e => e.seamPx ?? [])
    const wide = seams.length && drawing?.pixelsPerMm ? seams.reduce((a, b) => a + b) / seams.length / drawing.pixelsPerMm / 1e3 : HEM
    // Only ribs are knitted on; else it is more layers of the garment's own.
    const sewnOn = first.make === 'rib_folded' ? first.fabric : fabric
    const [own, on] = [KINDS[fabric]!, KINDS[sewnOn]!]
    zones.push({
      from: kind === 'front' ? 'front' : 'hem',
      wide,
      stiffer: more(STIFFER[first.make] * on.down / own.down, 'stiffer'),
      heavier: more(HEAVIER[first.make] * on.weight! / own.weight!, 'heavier'),
      thicker: more(LAYERS[first.make] * on.thick! / own.thick!, 'layers'),
    })
  }
  return zones
}

/**
 * What a part goes as, if it is asked to be cloth at all: as what its package tells its garment is made of, on what such
 * a part goes as by itself, `alone`; and as `asked` only where the package tells nothing that will do, or another cloth is to be tried.
 * A coat and its sleeves are one garment.
 */
export function madeOf<T extends Fabric | undefined>(manifest: Told, part: Pick<VnextPart, 'garment' | 'name' | 'role'>, asked: T, alone: Fabric): T | Fabric {
  const { garments, garmentsOnTrial } = manifest
  if (!asked || asked.tried || !garmentsOnTrial || part.garment === undefined) return asked
  // As if nothing were told of it: that it is so is told by unreadGarments.
  if (amiss(manifest, part)) return asked
  const garment = garments!.find(({ id }) => id === part.garment)!
  const cloth = materialOf(garment.fabric)!
  const zones = zonesOf(manifest, part, garment)
  const of: Material = { ...(garment.make === 'double' ? twice(cloth) : cloth), ...(garment.make === 'pleated' && { pleat: PLEAT }), ...(zones.length && { zones }) }
  // What a sleeve does by itself on an arm that hangs is told as before.
  return part.role === 'sleeve' ? { ...alone, weight: of.weight, rub: of.rub, of } : { ...alone, ...fabricOf(of) }
}

/** From the ankles to the chin, in metres: how large a figure is. Of someone 1.58 m tall; and as measured, 1.65 m with her hair and shoes, which cloth told by measure goes by. */
export const tall = (measured: boolean) => measured ? 1.19 : 1.29
