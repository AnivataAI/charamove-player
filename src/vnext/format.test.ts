import type { VnextManifest, VnextPart } from './format'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { BROAD, madeFigure, madeHand, SLIGHT } from './figure.test-support'
import { readVnextHandManifest, readVnextManifest, VnextPackageError } from './format'
import { checkHandFits, readHandMesh, readSurfaces } from './load'

/** The field a manifest is refused for, once `change` has been made to a good one. */
function refusedFor(change: (m: VnextManifest & Record<string, any>) => void): string {
  const manifest = structuredClone(madeFigure().manifest) as VnextManifest & Record<string, any>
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
function at(name: string): string {
  return `parts[${madeFigure().manifest.parts.findIndex(p => p.name === name)}]`
}

test('a figure and a hand are read as they were written', () => {
  for (const build of [SLIGHT, BROAD]) {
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
  assert.equal(refusedFor(m => delete part(m, 'charm').pin), `${at('charm')}.pin`)
  assert.equal(refusedFor(m => part(m, 'lock').strand!.rows++), `${at('lock')}.strand`)
  assert.equal(refusedFor(m => m.parts = m.parts.filter(p => p.name !== 'arm1')), 'parts')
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
