import type { VnextEdge, VnextGarment } from './garment'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { PLEATED } from './cloth'
import { isKind, isMake, leftOut, madeOf, thickAt, unreadGarments, unreadInWords } from './garment'
import { KNITTED } from './hungcoat'
import { KNITTED_SLEEVE } from './sleeve'

const line = [[0, 0], [1, 0]] as const
const edge = { line, far: [0, 0], closed: false, inward: 1, color: '#ffffff' } as const

test('a part goes as its garment is made of, and without one just as it was asked to', () => {
  const garments: VnextGarment[] = [{ id: 'coat', fabric: 'knit_fine', make: 'single' }, { id: 'skirt', fabric: 'skirt_twill', make: 'pleated' }, { id: 'bow', fabric: 'tulle', make: 'single' }]
  const tried = { garments, garmentsOnTrial: true } as const
  const [coat, skirt, sleeve] = [{ garment: 'coat', name: 'coat', role: 'trunk' }, { garment: 'skirt', name: 'skirt', role: 'skirt' }, { garment: 'coat', name: 'sleeve0', role: 'sleeve' }] as const
  assert.equal(madeOf({}, { name: 'coat', role: 'trunk' }, PLEATED, KNITTED), PLEATED)
  assert.equal(madeOf(tried, { name: 'coat', role: 'trunk' }, PLEATED, KNITTED), PLEATED)
  assert.equal(madeOf(tried, coat, undefined, KNITTED), undefined)
  assert.equal(madeOf(tried, coat, KNITTED, KNITTED)!.of!.bendDown, 3e-6)
  assert.equal(madeOf(tried, coat, KNITTED, KNITTED)!.of!.pleat, undefined)
  assert.ok(madeOf(tried, skirt, PLEATED, PLEATED)!.of!.pleat)
  // The same cloth, coat and sleeve; but how a sleeve is held on the arm is a sleeve's.
  assert.deepEqual(madeOf(tried, sleeve, KNITTED_SLEEVE, KNITTED_SLEEVE)!.of, madeOf(tried, coat, KNITTED, KNITTED)!.of)
  assert.equal(madeOf(tried, sleeve, KNITTED_SLEEVE, KNITTED_SLEEVE)!.sewn, KNITTED_SLEEVE.sewn)
  // What the package tells goes before what is asked for, unless that is to be tried.
  const other = { ...KNITTED, weight: 9, of: { ...madeOf(tried, skirt, PLEATED, PLEATED)!.of! } }
  assert.deepEqual(madeOf(tried, coat, other, KNITTED), madeOf(tried, coat, KNITTED, KNITTED))
  const only = { ...other, tried: true }
  assert.equal(madeOf(tried, coat, only, KNITTED), only)
  // What too little is known of, or is of no garment that is told, goes as if nothing were told.
  assert.equal(madeOf(tried, { ...coat, garment: 'bow' }, PLEATED, KNITTED), PLEATED)
  assert.equal(madeOf(tried, { ...coat, garment: 'cape' }, PLEATED, KNITTED), PLEATED)
  // Till all of it is told so, only where a package asks to try it; another is told that it is left out.
  assert.equal(madeOf({ garments }, coat, PLEATED, KNITTED), PLEATED)
  assert.ok(leftOut({ garments }) && !leftOut({}) && !leftOut(tried))
  assert.ok(isKind('denim') && !isKind('toString') && !isKind('knit_coarse') && isMake('single') && !isMake('hem'))
})

test('what is not told of a garment, or told wrongly, is named by part, garment and cloth, and only that part goes without', () => {
  const garments = [{ id: 'coat', fabric: 'knit_fine', make: 'single' }, { id: 'skirt', fabric: 'skirt_twill', make: 'pleated' }]
  const parts = [{ name: 'coat', role: 'trunk', material: 'garment', garment: 'coat' }, { name: 'skirt', role: 'skirt', garment: 'skirt' }, { name: 'sleeve0', role: 'sleeve', garment: 'coat' }, { name: 'neck', role: 'trunk', material: 'skin' }]
  const unread = (over: object) => unreadGarments({ garments, garmentsOnTrial: true, parts, ...over } as any)
  const skirtOf = (over: object) => unread({ garments: [garments[0], { ...garments[1], ...over }] })
  assert.deepEqual(unread({}), [])
  // An older package means to tell nothing, nor one that does not ask to try it.
  assert.deepEqual(unreadGarments({ parts, garments: undefined } as any), [])
  assert.deepEqual(unread({ garments: undefined, parts: parts.map(({ garment: _, ...p }) => p) }), [])
  assert.deepEqual(unread({ garmentsOnTrial: undefined, garments: [] }), [])
  // Of which too little was measured.
  assert.deepEqual(skirtOf({ fabric: 'thin_cotton' }), [{ part: 'skirt', garment: 'skirt', fabric: 'thin_cotton', lacks: ['shear'] }])
  assert.match(unreadInWords(skirtOf({ fabric: 'thin_cotton' })), /: skirt \(skirt of thin_cotton\) lacks shear$/)
  // Told wrongly.
  for (const [over, lacks] of [[{ fabric: 'jelly' }, 'fabric'], [{ fabric: undefined }, 'fabric'], [{ fabric: 7 }, 'fabric'], [{ make: 'glued' }, 'make'], [{ make: undefined }, 'make'], [{ id: 'other' }, 'garment'], [{ id: 'coat' }, 'garment']] as const) assert.deepEqual(skirtOf(over).filter(({ part }) => part === 'skirt').map(u => u.lacks), [[lacks]], JSON.stringify(over))
  for (const wrong of [null, 7, 'coat', {}, [null, 7]]) assert.deepEqual(unread({ garments: wrong }).map(({ part, lacks }) => `${part} ${lacks}`), ['coat garment', 'skirt garment', 'sleeve0 garment'], JSON.stringify(wrong))
  const hem = { ...edge, part: 'coat', kind: 'hem', fabric: 'knit_rib', make: 'rib_folded', seamPx: 90 }
  assert.deepEqual(unread({ edges: [hem] }), [])
  for (const [over, lacks] of [[{ fabric: 'jelly' }, 'hem fabric'], [{ fabric: 'thin_cotton' }, 'hem thin_cotton shear'], [{ make: 'glued' }, 'hem make'], [{ seamPx: '90' }, 'hem seamPx'], [{ seamPx: 0 }, 'hem seamPx'], [{ seamPx: Number.NaN }, 'hem seamPx']] as const) {
    const edges = [{ ...hem, ...over }] as any
    assert.deepEqual(unread({ edges }).map(({ part, lacks: of }) => [part, ...of]), [['coat', lacks]], JSON.stringify(over))
    assert.equal(madeOf({ garments, garmentsOnTrial: true, edges } as any, parts[0] as any, PLEATED, KNITTED), PLEATED)
  }
  assert.deepEqual([thickAt('jelly', 'single'), thickAt('toString', 'single'), thickAt('knit_fine', 'glued' as never)], [0, 0, 0])
  // What hangs on her and is not told to be of any.
  assert.deepEqual(unread({ parts: parts.map(({ garment, ...p }) => p.role === 'skirt' ? { ...p, garment } : p) }), ['coat', 'sleeve0'].map(part => ({ part, garment: null, fabric: null, lacks: ['garment'] })))
})

test('where a garment is more than one layer is told by its edges: how wide by their seams, how stiff by how they are made', () => {
  const tried = {
    garments: [{ id: 'coat', fabric: 'knit_fine', make: 'single' }] as VnextGarment[],
    garmentsOnTrial: true as const,
    drawing: { pixelsPerMm: 2 },
    edges: [
      { ...edge, part: 'coat', kind: 'hem', fabric: 'knit_rib', make: 'rib_folded', seamPx: 90 },
      { ...edge, part: 'coat', kind: 'hem', fabric: 'knit_rib', make: 'rib_folded', seamPx: 110 },
      { ...edge, part: 'coat', kind: 'front', fabric: 'knit_rib', make: 'placket' },
      { ...edge, part: 'sleeve0', kind: 'cuff', fabric: 'knit_rib', make: 'rib_folded', seamPx: 80 },
      { ...edge, part: 'sleeve1', kind: 'cuff', fabric: 'knit_fine', make: 'rolled', seamPx: 80 },
    ] as VnextEdge[],
  }
  const zones = (name: string, role: 'trunk' | 'sleeve') => madeOf(tried, { garment: 'coat', name, role }, PLEATED, PLEATED)!.of!.zones
  const [hem, front] = zones('coat', 'trunk')!
  assert.ok(hem!.from === 'hem' && Math.abs(hem!.wide - 0.05) < 1e-9 && Math.abs(hem!.stiffer - 25) < 1e-9)
  assert.ok(front!.from === 'front' && front!.stiffer === 14 && front!.thicker === 3)
  // Ribs hold a sleeve to the arm; what is rolled up hangs.
  assert.equal(zones('sleeve0', 'sleeve'), undefined)
  assert.ok(Math.abs(zones('sleeve1', 'sleeve')![0]!.wide - 0.04) < 1e-9)
})

test('two layers sewn on each other are told of as such, and of their edges only what is more', () => {
  const goes = (make: VnextGarment['make'], edges: VnextEdge[] = []) => madeOf({ garments: [{ id: 'collar', fabric: 'shirting_plain', make }], garmentsOnTrial: true, edges }, { garment: 'collar', name: 'collar', role: 'trunk' }, PLEATED, PLEATED)!.of!
  const [one, two] = [goes('single'), goes('double')]
  for (const of of ['thick', 'weight', 'shear', 'bendRubs', 'shearRubs'] as const) assert.equal(two[of], one[of] * 2, of)
  for (const of of ['bendDown', 'bendRound'] as const) assert.equal(two[of], one[of] * 5, of)
  assert.deepEqual([two.rub, two.opens, two.pleat], [one.rub, one.opens, undefined])
  const hem = (make: VnextEdge['make']) => goes('double', [{ ...edge, part: 'collar', kind: 'hem', fabric: 'shirting_plain', make }] as VnextEdge[]).zones![0]!
  assert.deepEqual([hem('folded').stiffer, hem('folded').heavier, hem('folded').thicker], [1, 1, 1])
  assert.ok(Math.abs(hem('faced').stiffer - 2.8) < 1e-9 && Math.abs(hem('faced').heavier - 1.3) < 1e-9 && hem('faced').thicker === 1.5)
  assert.ok(isMake('double'))
})
