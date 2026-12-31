import type { VnextManifest, VnextPart } from './format'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ADORNED, BROAD, madeFigure, madeHand, SKIRTED, SLEEVED, SLIGHT, TROUSERED } from './figure.test-support'
import { readVnextHandManifest, readVnextManifest, VnextPackageError } from './format'
import { checkHandFits, readHandMesh, readSurfaces } from './load'
import { FigureMotion } from './motion'
import { standingPose } from './pose'

/** The field a manifest is refused for, once `change` has been made to a good one. */
function refusedFor(change: (m: VnextManifest & Record<string, any>) => void, build = SLIGHT): string {
  const manifest = structuredClone(madeFigure(build).manifest) as VnextManifest & Record<string, any>
  change(manifest)
  try {
    readVnextManifest(manifest)
  }
  catch (error) {
    assert.ok(error instanceof VnextPackageError, String(error))
    return error.field
  }
  return 'nothing'
}
function part(m: VnextManifest, name: string): VnextPart {
  return m.parts.find(p => p.name === name)!
}
function at(name: string, build = SLIGHT): string {
  return `parts[${madeFigure(build).manifest.parts.findIndex(p => p.name === name)}]`
}

test('a figure and a hand are read as they were written', () => {
  for (const build of [SLIGHT, BROAD, { ...BROAD, height: 3000 }, SLEEVED, SKIRTED, TROUSERED, ADORNED]) {
    const { manifest, geometry } = madeFigure(build)
    const read = readVnextManifest(structuredClone(manifest))
    assert.deepEqual(read, manifest)
    const surfaces = readSurfaces(read, geometry.buffer)
    assert.deepEqual(surfaces.map(s => s.part.name), manifest.parts.map(p => p.name))
    assert.ok(surfaces.every(s => s.positions.length === s.drawn.length))
  }
  const hand = madeHand()
  assert.equal(readHandMesh(readVnextHandManifest(hand.manifest), hand.geometry.buffer).positions.length, hand.manifest.positions.count * 3)
})

test('what is no package of this format and version is refused', () => {
  for (const value of [null, [], 'figure', { format: 'something else', version: 1 }]) assert.throws(() => readVnextManifest(value), VnextPackageError)
  assert.equal(refusedFor(m => m.version = 2), 'version')
  // A figure is not a hand, nor the other way about.
  assert.throws(() => readVnextHandManifest(madeFigure().manifest), { field: 'format' })
  assert.throws(() => readVnextManifest(madeHand().manifest), { field: 'format' })
})

test('a broken package is refused, naming what is wrong', () => {
  assert.equal(refusedFor(() => {}), 'nothing')
  assert.equal(refusedFor(m => m.landmarks.chin = m.landmarks.waist), 'landmarks')
  assert.equal(refusedFor(m => m.outline.trunk[1]![2] = null as never), 'outline.trunk[1]')
  assert.equal(refusedFor(m => m.arms.pop()), 'arms')
  const coat = { id: 'coat', fabric: 'knit_fine', make: 'single' }
  assert.equal(refusedFor(m => Object.assign(m, { garments: [coat] }).parts[1]!.garment = 'coat'), 'nothing')
  // What her garments are made of may be told wrongly: she is played without it (unreadGarments).
  assert.equal(refusedFor(m => m.parts[1]!.garment = 'coat'), 'nothing')
  assert.equal(refusedFor(m => m.garmentsOnTrial = 1 as never), 'garmentsOnTrial')
  for (const garments of [[coat, coat], [{ ...coat, fabric: 'jelly' }], [{ ...coat, make: 'glued' }], [null], 'coat']) assert.equal(refusedFor(m => m.garments = garments as never), 'nothing')
  assert.equal(refusedFor(m => m.garments = Array.from({ length: 1e4 }).fill(coat) as never), 'garments')
  const coatOf = (m: VnextManifest) => m.parts.find(p => p.name === 'coat')!
  assert.equal(refusedFor(m => coatOf(m).coat = true), 'nothing')
  assert.equal(refusedFor(m => coatOf(m).coat = false as never), `parts[${madeFigure().manifest.parts.findIndex(p => p.name === 'coat')}].coat`)
  assert.equal(refusedFor(m => m.parts[0]!.coat = true), 'parts[0].coat')
  const hang = { to: 'body', at: [[0, 0], [5, 0]] as [number, number][], free: [[0, 9], [5, 9]] as [number, number][], layer: 1 }
  const hung = (over: object) => refusedFor(m => coatOf(m).hang = { ...hang, ...over }).replace(/^parts\[\d+\]\./, '')
  assert.equal(hung({}), 'nothing')
  assert.equal(hung({ to: 'no such' }), 'hang[0].to')
  assert.equal(hung({ over: 'no such' }), 'hang[0].over')
  assert.equal(hung({ layer: 'top' }), 'hang[0].layer')
  assert.equal(hung({ at: undefined }), 'hang[0].at')
  assert.equal(hung({ free: [[0, null]] }), 'hang[0].free[0]')
  assert.equal(hung({ down: [[0, 0], [0, 0]] }), 'hang[0].down')
  // It lies on as many as are listed, all of them under it.
  assert.equal(hung({ over: ['body'] }), 'nothing')
  assert.equal(hung({ over: ['body', 'body'] }), 'hang[0].over')
  assert.equal(hung({ over: [] }), 'hang[0].over')
  assert.equal(hung({ over: ['body', 'no such'] }), 'hang[0].over')
  // A place is before, or behind; which way it hangs is told by the drawing alone.
  assert.equal(hung({ at: [[0, 0, 1], [5, 0, 0]] }), 'nothing')
  assert.equal(hung({ at: [[0, 0, 1], [5, 0, 2]] }), 'hang[0].at[1]')
  assert.equal(hung({ free: [[0, 9, 0.5], [5, 9]] }), 'hang[0].free[0]')
  assert.equal(hung({ down: [[0, 0, 1], [0, 5]] }), 'hang[0].down[0]')
  assert.equal(hung({ to: 'coat' }), 'parts')
  assert.equal(refusedFor(m => m.parts.find(p => p.role !== 'trunk')!.hang = hang).replace(/\d+/, ''), 'parts[].hang')
  assert.equal(refusedFor(m => m.parts.push({ ...coatOf(m), name: 'lap', coat: true }) && (coatOf(m).coat = true)), 'parts')
  const hem = { part: 'coat', kind: 'hem', line: [[1, 2], [3, 4]], far: [0, 1], closed: false, inward: 1, color: ['#ffffff', '#000000'], lineColor: '#102030', fabric: 'knit_rib', make: 'rib_folded' }
  assert.equal(refusedFor(m => m.edges = [hem, { ...hem, color: '#ffffff' }] as never), 'nothing')
  const broken = { part: 'cape', kind: 'pocket', line: [[1, 2]], far: [0], closed: 1, inward: 0, color: ['#ffffff'] }
  const field = (name: string) => name === 'closed' || name === 'inward' ? 'edges[0]' : `edges[0].${name}`
  for (const [name, value] of Object.entries(broken)) assert.equal(refusedFor(m => m.edges = [{ ...hem, [name]: value }] as never), field(name))
  assert.equal(refusedFor(m => m.edges = [{ ...hem, lineColor: 'red' }] as never), 'edges[0].color')
  for (const over of [{ seamPx: 0 }, { make: 'glued' }, { fabric: 'jelly' }]) assert.equal(refusedFor(m => m.edges = [{ ...hem, ...over }] as never), 'nothing')
  assert.equal(refusedFor(m => m.edges = [{ ...hem, line: [[1, 2], [3, NaN]] }] as never), 'edges[0].line[1]')
  assert.equal(refusedFor(m => m.drawing.pixelsPerMm = 0), 'drawing.pixelsPerMm')
  assert.equal(refusedFor(m => m.arms[1].scale = '1' as never), 'arms[1]')
  assert.equal(refusedFor(m => part(m, 'coat').role = 'hat' as never), at('coat'))
  assert.equal(refusedFor(m => part(m, 'coat').positions!.at = m.geometry.bytes), `${at('coat')}.positions`)
  assert.equal(refusedFor(m => part(m, 'coat').positions!.type = 'index16'), `${at('coat')}.positions.type`)
  assert.equal(refusedFor(m => part(m, 'coat').drawn!.count--), `${at('coat')}.drawn`)
  assert.equal(refusedFor(m => part(m, 'coat').picture!.u = 5000), `${at('coat')}.picture`)
  assert.equal(refusedFor(m => delete part(m, 'sleeve1').side), `${at('sleeve1')}.side`)
  assert.equal(refusedFor(m => delete part(m, 'tail').side), `${at('tail')}.side`)
  assert.equal(refusedFor(m => delete part(m, 'sleeve1').ring), `${at('sleeve1')}.ring`)
  assert.equal(refusedFor(m => part(m, 'band').ring = 7), `${at('band')}.ring`)
  assert.equal(refusedFor(m => part(m, 'coat').neck = part(m, 'skin').neck), `${at('coat')}.neck`)
  assert.equal(refusedFor(m => part(m, 'skin').neck!.reverse()), `${at('skin')}.neck[1]`)
  assert.equal(refusedFor(m => delete part(m, 'charm').pin), `${at('charm')}.pin`)
  assert.equal(refusedFor(m => part(m, 'charm').side = 0), `${at('charm')}.side`)
  assert.equal(refusedFor(m => Object.assign(part(m, 'charm'), { from: 'foot', side: 0 })), `${at('charm')}.from`)
  assert.equal(refusedFor(m => part(m, 'lock').strand!.rows++), `${at('lock')}.strand`)
  assert.equal(refusedFor(m => m.parts = m.parts.filter(p => p.name !== 'arm1')), 'parts')
  assert.equal(refusedFor(m => part(m, 'coat').handVertices = part(m, 'coat').triangles), at('coat'))
  assert.equal(refusedFor(m => Object.assign(part(m, 'lock').strand!, { rows: 40, columns: 1.5 })), `${at('lock')}.strand`)
  assert.equal(refusedFor(m => m.blood!.width--), 'blood')
})

test('legs that are not whole are refused', () => {
  const refused = (change: Parameters<typeof refusedFor>[0]) => refusedFor(change, SKIRTED)
  assert.equal(refused(() => {}), 'nothing')
  assert.equal(refused(m => delete m.legs), `${at('pelvis', SKIRTED)}.role`)
  assert.equal(refused(m => m.legs!.crotch = m.legs!.waist), 'legs.crotch')
  assert.equal(refused(m => m.legs!.height = 1e5), 'legs.height')
  assert.equal(refused(m => m.legs!.trousers = 1 as never), 'legs.trousers')
  assert.equal(refused(m => m.legs!.bones.pop()), 'legs.bones')
  assert.equal(refused(m => m.legs!.bones.reverse()), 'legs.bones[1].hip')
  assert.equal(refused(m => m.legs!.bones[1].thigh = [1, 2]), 'legs.bones[1].thigh')
  assert.equal(refused(m => m.legs!.bones[0].thigh = Array.from<number>({ length: 65 }).fill(40)), 'legs.bones[0].thigh')
  const count = (m: VnextManifest, name: string, count: number) => {
    m.geometry.bytes = 1e7
    for (const accessor of [part(m, name).positions!, part(m, name).drawn!]) Object.assign(accessor, { at: 0, count })
    part(m, name).triangles!.at = 0
    if (name === 'skirt') part(m, name).ring = 512
  }
  assert.equal(refused(m => count(m, 'skirt', 512 * 49)), `${at('skirt', SKIRTED)}.positions`)
  // Each as large as it may be, but not the one over the other.
  assert.equal(refused((m) => {
    count(m, 'coat', 65535)
    count(m, 'skirt', 512 * 48)
  }), 'parts')
  assert.equal(refused(m => m.legs!.bones[0].ankle[1] = m.legs!.bones[0].knee[1]), 'legs.bones[0].ankle')
  assert.equal(refused(m => delete part(m, 'foot1').side), `${at('foot1', SKIRTED)}.side`)
  assert.equal(refused(m => delete part(m, 'pelvis').ring), `${at('pelvis', SKIRTED)}.ring`)
  assert.equal(refused(m => part(m, 'leg0').hem = part(m, 'skirt').hem), `${at('leg0', SKIRTED)}.hem`)
  assert.equal(refused(m => part(m, 'skirt').hem!.count--), `${at('skirt', SKIRTED)}.hem`)
  assert.equal(refused(m => delete part(m, 'skirt').plain), `${at('skirt', SKIRTED)}.plain`)
  assert.equal(refused(m => m.parts = m.parts.filter(p => p.name !== 'leg0')), 'parts')
  assert.equal(refused(m => m.parts.push({ ...part(m, 'skirt'), name: 'another' })), 'parts')
})

test('the inside of a coat may have a colour of its own', () => {
  assert.equal(refusedFor(m => part(m, 'coat').lining = [150, 124, 195], SLEEVED), 'nothing')
  assert.equal(refusedFor(m => part(m, 'coat').lining = [150, 124] as never, SLEEVED), `${at('coat', SLEEVED)}.lining`)
})

test('a sleeve that is not cloth all the way round is not taken for one', () => {
  const refused = (change: Parameters<typeof refusedFor>[0]) => refusedFor(change, SLEEVED)
  const [sleeve, arm] = [at('sleeve0', SLEEVED), at('arm0', SLEEVED)]
  assert.equal(refused(() => {}), 'nothing')
  assert.equal(refused(m => delete part(m, 'sleeve0').raised!.lining), 'nothing')
  assert.equal(refused(m => part(m, 'arm0').raised = part(m, 'sleeve0').raised), `${arm}.raised`)
  assert.equal(refused(m => part(m, 'sleeve0').covered = part(m, 'arm0').covered), `${sleeve}.covered`)
  assert.equal(refused(m => delete part(m, 'sleeve0').back), `${sleeve}.back`)
  assert.equal(refused(m => part(m, 'sleeve0').raised!.picture.u = 1), `${sleeve}.raised.picture`)
  assert.equal(refused(m => part(m, 'sleeve0').raised!.lining = [0, 0] as never), `${sleeve}.raised.lining`)
  assert.equal(refused(m => part(m, 'sleeve0').raised!.edges.size = 1), `${sleeve}.raised.edges`)
  assert.equal(refused(m => part(m, 'sleeve0').raised!.edges.count = 0), `${sleeve}.raised.edges`)
  assert.equal(refused((m) => {
    m.geometry.bytes = 1e6
    part(m, 'arm0').covered!.count = 4097
  }), `${arm}.covered`)
  assert.equal(refused(m => part(m, 'sleeve0').hem = part(m, 'sleeve0').raised!.edges), `${sleeve}.hem`)

  const { manifest, geometry } = madeFigure(SLEEVED)
  const surfaces = readSurfaces(readVnextManifest(manifest), geometry.buffer)
  const { heights } = surfaces.find(s => s.part.name === 'sleeve0')!
  assert.deepEqual(heights!.map(row => row.length), [1200, 1200])
  assert.ok(Math.abs(heights![1]![700]! - heights![0]![700]! - 40) < 0.01)
})

test('a package that would hang the player, or come out as no number, is refused', () => {
  assert.equal(refusedFor(m => part(m, 'band').positions!.max![1] = 1e6), `${at('band')}.positions`)
  assert.equal(refusedFor(m => Object.assign(part(m, 'band').positions!, { min: [0, 3e5, 0], max: [0, -3e5, 0] })), `${at('band')}.positions`)
  assert.equal(refusedFor(m => part(m, 'coat').side = 0), `${at('coat')}.side`)
  assert.equal(refusedFor(m => part(m, 'coat').positions!.max![0] = 1e300), `${at('coat')}.positions.max`)
  assert.equal(refusedFor(m => part(m, 'coat').positions!.max![2] = m.drawing.distance), `${at('coat')}.positions`)
  assert.equal(refusedFor(m => m.drawing.height = 1e5), 'drawing.height')
  assert.equal(refusedFor(m => m.drawing.distance = 0), 'drawing.distance')
  assert.equal(refusedFor(m => m.arms[0].scale = 0), 'arms[0].scale')
  assert.equal(refusedFor(m => m.arms[1].elbow[1] = -m.arms[1].shoulder[1]), 'arms[1].elbow')
  assert.equal(refusedFor(m => m.arms[0].wrist[1] = m.arms[0].elbow[1]), 'arms[0].wrist')
  assert.equal(refusedFor(m => m.outline.lower[1]![0] = m.outline.lower[0]![0]), 'outline.lower[1]')
  // 65 535 vertices in rings of three.
  assert.equal(refusedFor((m) => {
    m.geometry.bytes = 1e6
    Object.assign(part(m, 'sleeve0'), { ring: 3 })
    part(m, 'sleeve0').positions!.count = part(m, 'sleeve0').drawn!.count = 65535
  }), `${at('sleeve0')}.ring`)
  assert.equal(refusedFor((m) => {
    m.geometry.bytes = 1e6
    part(m, 'coat').positions!.count = 65537
  }), `${at('coat')}.positions`)
})

test('a package names only files beside it', () => {
  for (const file of ['https://elsewhere.test/x.bin', '//elsewhere.test/x', '../other/x.png', '/x.png', 'a/b.png', '..', '', 'x.png?y', 'data:,x']) {
    assert.equal(refusedFor(m => m.geometry.file = file), 'geometry.file', file)
    assert.equal(refusedFor(m => m.atlas.file = file), 'atlas.file', file)
    assert.equal(refusedFor(m => m.blood!.file = file), 'blood.file', file)
    assert.throws(() => readVnextHandManifest({ ...madeHand().manifest, back: file }), { field: 'back' })
  }
})

test('a geometry file cut short, and an index past the last vertex, are refused', () => {
  const { manifest, geometry } = madeFigure()
  assert.throws(() => readSurfaces(manifest, geometry.buffer.slice(0, -2)), { field: 'geometry.bytes' })
  const i = manifest.parts.findIndex(p => p.name === 'coat')
  new DataView(geometry.buffer).setUint16(manifest.parts[i]!.triangles!.at, 60000, true)
  assert.throws(() => readSurfaces(manifest, geometry.buffer), { field: `parts[${i}].triangles` })
})

test('a figure whose palm is of a larger hand is refused', () => {
  const { manifest, geometry } = madeFigure()
  const surfaces = readSurfaces(manifest, geometry.buffer)
  const palm = { ...surfaces[0]!, handVertices: Uint16Array.of(0, 99) }
  checkHandFits([...surfaces, palm], { count: 100 })
  assert.throws(() => checkHandFits([...surfaces, palm], { count: 99 }), { name: 'VnextPackageError' })
})

test('an ornament that could not be held or swung is refused', () => {
  const refused = (name: string, change: (ornament: Record<string, any>, m: VnextManifest) => void) => refusedFor(m => change(part(m, name).ornament!, m), ADORNED)
  const [pin, drop] = [`${at('pin', ADORNED)}.ornament`, `${at('drop', ADORNED)}.ornament`]
  assert.equal(refused('pin', () => {}), 'nothing')
  assert.equal(refused('drop', o => delete o.sides), `${drop}.sides`)
  assert.equal(refusedFor(m => delete part(m, 'pin').ornament, ADORNED), pin)
  assert.equal(refusedFor(m => part(m, 'coat').ornament = part(m, 'pin').ornament, ADORNED), `${at('coat', ADORNED)}.ornament`)
  assert.equal(refused('pin', o => o.key = ''), `${pin}.key`)
  assert.equal(refused('pin', o => o.seat.at[1] = null), `${pin}.seat.at`)
  assert.equal(refused('pin', o => o.seat.out = [0, 0, 2]), `${pin}.seat`)
  assert.equal(refused('pin', o => o.seat.up = [...o.seat.out]), `${pin}.seat`)
  assert.equal(refused('pin', o => o.box[2] = o.box[0]), `${pin}.box`)
  assert.equal(refused('pin', o => o.fine = 0), `${pin}.fine`)
  assert.equal(refused('pin', (o, m) => o.sides = part(m, 'drop').ornament!.sides), `${pin}.sides`)
  // As it was told before there was one to a joint.
  assert.equal(refused('drop', o => o.swing.lies = true), `${drop}.swing.lies`)
  // Where the hair leaves it to be seen is a picture of the atlas.
  assert.equal(refused('pin', (o, m) => o.window = { ...part(m, 'pin').picture }), 'nothing')
  assert.equal(refused('pin', (o, m) => o.window = { ...part(m, 'pin').picture, u: m.atlas.width }), `${pin}.window`)
  assert.equal(refused('pin', o => Object.assign(o, { ownPicture: true, windowFine: 4 })), 'nothing')
  assert.equal(refused('pin', o => Object.assign(o, { windowFine: 0 })), `${pin}.windowFine`)
  assert.equal(refused('pin', o => Object.assign(o, { ownPicture: 1 })), `${pin}.ownPicture`)
  assert.equal(refused('pin', o => Object.assign(o, { onEar: true })), 'nothing')
  assert.equal(refused('pin', o => Object.assign(o, { onEar: 'left' })), `${pin}.onEar`)
  assert.equal(refused('pin', o => Object.assign(o, { goesRound: true })), 'nothing')
  assert.equal(refused('pin', o => Object.assign(o, { goesRound: 1 })), `${pin}.goesRound`)
  assert.equal(refused('drop', o => Object.assign(o, { goesRound: true })), `${drop}.goesRound`)
  // Of glasses, how much of either arm comes before the hair.
  assert.equal(refused('pin', o => o.armFronts = [0, 1]), 'nothing')
  for (const wrong of [[0.5], [0.5, 1.1], [-0.1, 0.5], 0.5]) assert.equal(refused('pin', o => o.armFronts = wrong), `${pin}.armFronts`)
  assert.equal(refused('pin', o => o.armsUnder = [['a lock', 'another'], null]), 'nothing')
  for (const wrong of [[null], [['a lock'], 1], [[1], null], [[''], null], 'a lock']) assert.equal(refused('pin', o => o.armsUnder = wrong), `${pin}.armsUnder`)
  // And the ear without the end of an arm, a picture of the atlas that says how fine it is.
  assert.equal(refused('pin', (o, m) => o.armTips = [null, { ...part(m, 'pin').picture, fine: 4 }]), 'nothing')
  for (const wrong of [[null], 'none', {}]) assert.equal(refused('pin', o => o.armTips = wrong), `${pin}.armTips`)
  assert.equal(refused('pin', (o, m) => o.armTips = [{ ...part(m, 'pin').picture, u: m.atlas.width, fine: 4 }, null]), `${pin}.armTips[0]`)
  for (const fine of [undefined, 0]) assert.equal(refused('pin', (o, m) => o.armTips = [null, { ...part(m, 'pin').picture, fine }]), `${pin}.armTips[1].fine`)
  // How far they are nodded, and how they look once turned.
  for (const right of [[null, null], [[1, 2, -900], null], [[1, 2, -900], [3, 4, -900]]]) assert.equal(refused('pin', o => o.armRests = right), 'nothing')
  for (const wrong of [[null], 'none', {}]) assert.equal(refused('pin', o => o.armRests = wrong), `${pin}.armRests`)
  for (const wrong of [[1, 2], [1, 2, null], 3, [1, 2, 900]]) assert.equal(refused('pin', o => o.armRests = [null, wrong]), `${pin}.armRests[1]`)
  assert.equal(refused('pin', o => o.nods = [0.5, 0.6]), 'nothing')
  for (const wrong of [[0.5], [-0.1, 0.5], [0.5, 1.1], 0.5, [0.5, null]]) assert.equal(refused('pin', o => o.nods = wrong), `${pin}.nods`)
  assert.equal(refused('pin', o => Object.assign(o, { ownPicture: true, turned: 4 })), 'nothing')
  // That is within its picture, or all of it would come out as the last row.
  assert.equal(refused('pin', (o, m) => Object.assign(o, { ownPicture: true, turned: part(m, 'pin').picture!.h / o.fine })), `${pin}.turned`)
  for (const wrong of [{ turned: 4 }, { ownPicture: true, turned: 0 }, { ownPicture: true, turned: 'x' }]) assert.equal(refused('pin', o => Object.assign(o, wrong)), `${pin}.turned`)
  assert.equal(refused('drop', o => o.from = 'another'), 'parts')
  assert.equal(refused('drop', o => o.from = 'drop'), 'parts')
  assert.equal(refused('drop', o => o.sides.count--), `${drop}.sides`)
  assert.equal(refused('drop', o => o.swing.joints.length = 1), `${drop}.swing.joints`)
  assert.equal(refused('drop', o => o.swing.joints = Array.from({ length: 33 }, (_, i) => [0, -i, 0])), `${drop}.swing.joints`)
  assert.equal(refused('drop', o => o.swing.joints[2] = [...o.swing.joints[1]]), `${drop}.swing.joints[2]`)
  assert.equal(refused('drop', o => o.swing.masses[1] = 0), `${drop}.swing.masses[1]`)
  assert.equal(refused('drop', o => o.swing.radii.pop()), `${drop}.swing.radii`)
  assert.equal(refused('drop', o => o.swing.metre = -1), `${drop}.swing.metre`)
  assert.equal(refused('drop', o => o.swing.solids[0].on = 'arm'), `${drop}.swing.solids[0].on`)
  // An outline it slides along, where it lies on hair, and which pieces are round.
  const outline = (change: (outline: Record<string, any>) => void) => (o: Record<string, any>) => {
    const made = { on: 'trunk', at: [0, 0, 0], top: 20, step: 5, rows: [[0, 9, 8, 7], [0, 9, 8, 7]], gaps: [[1, 1], [1, -1]] }
    change(made)
    o.swing.solids = [made]
  }
  const first = `${drop}.swing.solids[0]`
  assert.equal(refused('drop', outline(() => {})), 'nothing')
  assert.equal(refused('drop', outline(o => o.on = 'head')), `${first}.on`)
  assert.equal(refused('drop', outline(o => o.step = 0)), `${first}.step`)
  assert.equal(refused('drop', outline(o => o.rows.pop())), `${first}.rows`)
  assert.equal(refused('drop', outline(o => o.rows[1][3] = 0)), `${first}.rows[1]`)
  assert.equal(refused('drop', outline(o => o.gaps.pop())), `${first}.gaps`)
  assert.equal(refused('drop', outline(o => o.gaps.push([1, 1]))), `${first}.gaps`)
  const hair = () => ({ at: [0, 0, 0], out: [0, 0, 1] })
  assert.equal(refused('drop', o => o.swing.lies = [hair(), hair(), hair()]), 'nothing')
  assert.equal(refused('drop', o => o.swing.lies = [hair(), hair()]), `${drop}.swing.lies`)
  assert.equal(refused('drop', o => o.swing.lies = [hair(), hair(), { ...hair(), out: [0, 0, 0] }]), `${drop}.swing.lies[2].out`)
  assert.equal(refused('drop', o => o.swing.round = [true, false]), 'nothing')
  assert.equal(refused('drop', o => o.swing.round = [true]), `${drop}.swing.round`)
  // A vertex on a piece there is none of, and more than a frame has time for.
  assert.equal(refusedFor(m => part(m, 'drop').drawn!.min![2] = -1, ADORNED), `${at('drop', ADORNED)}.drawn`)
  assert.equal(refusedFor(m => part(m, 'drop').drawn!.max![2] = 1.5, ADORNED), `${at('drop', ADORNED)}.drawn`)
  assert.equal(refused('drop', (o, m) => {
    o.swing.solids = Array.from({ length: 16 }).fill(o.swing.solids[0])
    m.parts.push(...Array.from({ length: 20 }, () => structuredClone(part(m, 'drop'))))
  }), 'parts')
  // Several parts may make one ornament.
  assert.equal(refused('clasp', o => o.key = 'pin'), 'nothing')
})

test('a charm may hang from anything she wears instead of a pin, and from another that does, but not from itself', () => {
  const read = (hang: object | undefined, change: (star: VnextManifest['parts'][number], m: VnextManifest) => void = () => {}) => {
    const { manifest } = madeFigure({ ...SKIRTED, dangling: true })
    const star = manifest.parts.find(p => p.name === 'foot0star')!
    delete star.pin
    star.hang = hang as never
    change(star, manifest)
    return () => readVnextManifest(manifest)
  }
  const at = [[0, 0, 1], [5, 0], [0, 0, 1]]
  for (const to of ['coat', 'skirt', 'foot0', 'leg0', 'sleeve0', 'body']) assert.doesNotThrow(read({ to, at, over: [to], layer: 20 }), to)
  assert.throws(read(undefined), VnextPackageError)
  assert.throws(read({ to: 'coat', layer: 20 }), /no place/)
  // One that hangs says where it is free, or goes all the way round; it is not left standing as if nailed on.
  const line = [[0, 0], [5, 0]]
  assert.throws(read({ to: 'coat', at: line, layer: 20 }), /where it is free/)
  assert.throws(read({ to: 'coat', at: [[0, 0]], layer: 20 }), /where it is free/)
  assert.throws(read([{ to: 'coat', at: line, layer: 20 }, { to: 'coat', at: [[9, 0]], layer: 20 }]), /where it is free/)
  assert.doesNotThrow(read({ to: 'coat', at: line, free: [[0, 9], [5, 9]], layer: 20 }))
  assert.doesNotThrow(read([{ to: 'coat', at: line, free: [[0, 9], [5, 9]], layer: 20 }, { to: 'coat', at: [[9, 0]], layer: 20 }]))
  assert.throws(read({ to: 'head', at, layer: 20 }), /does not have/)
  assert.throws(read({ to: 'foot0star', at, layer: 20 }), /sewn to itself/)
  const second = (to: string) => (star: VnextManifest['parts'][number], m: VnextManifest) => { m.parts.push({ ...structuredClone(star), name: 'drop', hang: { to, at: [[1, 1]], layer: 21 } }) }
  assert.doesNotThrow(read({ to: 'skirt', at, layer: 20 }, second('foot0star')))
  assert.throws(read({ to: 'drop', at, layer: 20 }, second('foot0star')), /sewn to itself/)
  assert.throws(read({ to: 'skirt', at, layer: 20 }, (_, m) => { m.parts.find(p => p.name === 'coat')!.hang = { to: 'foot0star', at: [[0, 0]], layer: 30 } }), /does not have/)
})

test('what hangs from her body is put there', () => {
  const hand = readHandMesh(madeHand().manifest, madeHand().geometry.buffer as ArrayBuffer)
  for (const hang of [{ to: 'body', at: [[600, 600]], layer: 1, free: [[600, 610]] }, { to: 'body', at: [[590, 576], [610, 576]], free: [[600, 610], [605, 610]], layer: 1 }]) {
    const { manifest, geometry } = madeFigure(SLIGHT)
    const charm = manifest.parts.find(p => p.role === 'charm')!
    delete charm.pin
    charm.hang = hang as never
    const read = readVnextManifest(manifest)
    const motion = new FigureMotion(read, readSurfaces(read, geometry.buffer as ArrayBuffer), hand)
    motion.update(standingPose(), 1)
    assert.ok(motion.surfaces.every(({ points }) => points.every(Number.isFinite)))
  }
})

test('a hem is told for a garment on the trunk, for each column of it', () => {
  const read = (hems: object) => () => {
    const { manifest } = madeFigure(SKIRTED)
    manifest.hems = hems as never
    return readVnextManifest(manifest)
  }
  const hem = [-1, -2, -3, -4]
  assert.doesNotThrow(read({ coat: { ring: 4, hem, open: [[3, -1, -2]] } }))
  assert.throws(read({ nothing: { ring: 4, hem } }), /does not have/)
  assert.throws(read({ skirt: { ring: 4, hem } }), /does not have/)
  assert.throws(read({ coat: { ring: 5, hem } }), VnextPackageError)
  assert.throws(read({ coat: { ring: 4, hem, open: [[4, -1, -2]] } }), /no column/)
})

test('a charm may hang from a foot or a leg, if there is one, and says of which side', () => {
  const read = (change: (star: VnextManifest['parts'][number], m: VnextManifest) => void) => {
    const { manifest } = madeFigure({ ...SKIRTED, dangling: true })
    change(manifest.parts.find(p => p.name === 'foot0star')!, manifest)
    return () => readVnextManifest(manifest)
  }
  assert.doesNotThrow(read(() => {}))
  assert.throws(read(star => delete star.side), /without its side/)
  assert.throws(read(star => star.from = 'hand' as never), /hanging from/)
  assert.throws(read((_, m) => m.parts.find(p => p.name === 'coat')!.from = 'foot'), /hanging from/)
})

test('what a far side is told by goes with the parts that have one, and with the pictures it is painted from', () => {
  const read = (name: string, change: (p: VnextManifest['parts'][number], m: VnextManifest) => void) => () => {
    const { manifest } = madeFigure(SKIRTED)
    change(manifest.parts.find(p => p.name === name)!, manifest)
    return readVnextManifest(manifest)
  }
  const flanks = { left: 10, right: 200, radian: 40, until: 2 }
  assert.doesNotThrow(read('skirt', p => Object.assign(p, { behind: p.picture, flanks })))
  assert.throws(read('skirt', p => p.flanks = flanks), /flat that are none/)
  for (const wrong of [{ radian: 0 }, { right: 10 }, { until: 1 }, { until: 4 }]) assert.throws(read('skirt', p => Object.assign(p, { behind: p.picture, flanks: { ...flanks, ...wrong } })), VnextPackageError)
  assert.doesNotThrow(read('leg0', p => Object.assign(p, { behind: p.picture, once: true, plain: p.picture })))
  assert.throws(read('leg0', p => p.once = true), /no picture for/)
  assert.throws(read('coat', p => p.behind = p.picture), /none of its own/)
  assert.throws(read('coat', p => Object.assign(p, { once: true, plain: p.picture })), /not of the legs/)

  const around = (most: number) => (p: VnextManifest['parts'][number]) => {
    p.back = p.picture
    p.aroundBack = { ...p.positions!, size: 2, min: [0, 0], max: [400, most] }
  }
  assert.doesNotThrow(read('coat', around(1)))
  assert.throws(read('coat', around(900)), /goes on round/)
  assert.throws(read('coat', (p) => {
    around(1)(p)
    delete p.back
  }), /goes on round/)
})
