import type { VnextManifest } from './format'
import type { VnextLight } from './lit'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { madeFigure, madeHand, SLEEVED } from './figure.test-support'
import { readVnextManifest, VnextPackageError } from './format'
import { Broadly, lightFor, lightWithin, litTable, MOST_LIT, RAMP, rampTable, TAKES } from './lit'
import { readHandMesh, readSurfaces } from './load'
import { LIGHT } from './mesh'
import { FigureMotion } from './motion'
import { standingPose } from './pose'

const WOOL = { id: 'wool', kind: 'knit_fine', base: 0.8, dark: 0.89, light: 1.17, least: 0.84, most: 1.21, tone: [1, 1.1, 0.6] as [number, number, number] }
const SATIN = { ...WOOL, id: 'bow', kind: 'ribbon_satin' }
const lightOf = ({ atlas }: VnextManifest): VnextLight => ({ from: [0.6, 0, 0.8], garments: [WOOL, SATIN], marks: { file: 'marks.png', width: Math.ceil(atlas.width / 2), height: Math.ceil(atlas.height / 2) }, shape: { file: 'shape.png', width: Math.ceil(atlas.width / 4), height: Math.ceil(atlas.height / 4) }, of: { coat: ['wool', 'bow'], sleeve0: ['wool'], sleeve1: ['wool'] } })

function made(lit: boolean) {
  const { manifest, geometry } = madeFigure(SLEEVED)
  if (lit) manifest.light = lightOf(manifest)
  const hand = madeHand()
  return { manifest, motion: new FigureMotion(manifest, readSurfaces(manifest, geometry.buffer), readHandMesh(hand.manifest, hand.geometry.buffer)) }
}

function apart(a: Float32Array, b: Float32Array): number {
  return a.reduce((most, v, i) => Math.max(most, Math.abs(v - b[i]!)), 0)
}

test('standing as drawn, a garment faces the light, the viewer and up as it was drawn', () => {
  const { motion } = made(true)
  for (let i = 0; i < 3; i++) motion.update(standingPose(), 0)
  const told = motion.surfaces.filter(s => s.ways)
  assert.ok(told.length > 1)
  for (const { light, restLight, ways, surface } of told) {
    const off = Math.max(apart(light, restLight), apart(ways!.toward, ways!.restToward), apart(ways!.up, ways!.restUp))
    assert.ok(off < 1e-3, `${surface.part.name}: ${off}`)
  }
})

test('a figure whose package tells nothing of light has none of it', () => {
  const { manifest, motion } = made(false)
  assert.ok(motion.surfaces.every(s => !s.ways))
  assert.ok(manifest.parts.every(part => lightFor(manifest, part) === LIGHT))
})

test('a head keeps the light it is painted with, and clothes have the drawing\'s', () => {
  const { manifest } = made(true)
  for (const part of manifest.parts) {
    if (part.material === 'head' || part.material === 'lock') assert.equal(lightFor(manifest, part), LIGHT)
    if (part.material === 'garment' || part.material === 'cloth') assert.equal(lightFor(manifest, part), manifest.light!.from)
  }
})

test('thick cloth has its narrow folds all but evened out, and its broad ones kept', () => {
  const side = 60
  const points = new Float32Array(side * side * 3)
  for (let i = 0; i < side * side; i++) points.set([i % side * 4, Math.floor(i / side) * 4, 0], i * 3)
  const rest = Float32Array.from({ length: side * side }, (_, i) => 0.3 + 0.1 * Math.sin(i))
  const broadly = new Broadly(points, 60, 0.1)
  const still = rest.slice()
  broadly.go(still, rest)
  assert.deepEqual(still, rest)
  const waves = (long: number, high = 0.3) => {
    const wave = Float32Array.from(rest, (_, i) => high * Math.sin(i % side * 4 / long * 2 * Math.PI))
    const now = rest.map((v, i) => v + wave[i]!)
    broadly.go(now, rest)
    // Away from the rim, where there is cloth to one side only.
    return Math.max(...Array.from(now, (v, i) => i % side > 10 && i % side < side - 10 ? Math.abs(v - rest[i]!) : 0)) / high
  }
  assert.ok(waves(24) < 0.25, `narrow: ${waves(24)}`)
  assert.ok(waves(480) > 0.8, `broad: ${waves(480)}`)
  assert.ok(waves(100) > 0.8, `a fold: ${waves(100)}`)
  assert.ok(waves(100, 0.04) < 0.35, `a ripple as wide: ${waves(100, 0.04)}`)
})

test('the card is told as many garments as it has room for', () => {
  const table = litTable(Array.from({ length: MOST_LIT }, () => WOOL))
  assert.equal(table.length, MOST_LIT * 16)
  assert.ok(table.every(Number.isFinite))
  for (const { soft, sharp, broad, keeps } of Object.values(TAKES)) assert.ok(soft > 0 && sharp > 0 && broad > 0 && keeps >= 0 && keeps <= 1)
})

test('a package that tells of light in no way there is is refused', () => {
  const refused = (change: (light: VnextLight & Record<string, any>) => void): string => {
    const { manifest } = madeFigure(SLEEVED)
    manifest.light = structuredClone(lightOf(manifest))
    change(manifest.light)
    try {
      readVnextManifest(manifest)
    }
    catch (error) {
      assert.ok(error instanceof VnextPackageError, String(error))
      return error.field
    }
    return 'nothing'
  }
  assert.equal(refused(() => {}), 'nothing')
  assert.equal(refused((l) => { delete l.garments; delete l.marks; delete l.of }), 'nothing')
  assert.equal(refused((l) => { delete l.garments; delete l.marks; delete l.of; l.shape!.file = 'https://elsewhere.test/x.png' }), 'light.shape.file')
  assert.equal(refused(l => l.from = [1, 1, 1]), 'light.from')
  assert.equal(refused(l => l.garments = []), 'light.garments')
  assert.equal(refused(l => l.garments![1]!.id = 'wool'), 'light.garments[1].id')
  assert.equal(refused(l => l.garments![0]!.kind = 'toString'), 'light.garments[0].kind')
  assert.equal(refused(l => l.garments![0]!.dark = 0.5), 'light.garments[0]')
  assert.equal(refused(l => l.garments![0]!.tone = [1, 1, -1]), 'light.garments[0].tone')
  assert.equal(refused(l => l.garments![0]!.color = [0.5, 0.4, 0.9]), 'nothing')
  assert.equal(refused(l => l.garments![0]!.color = [0.5, 0.4, 1.2]), 'light.garments[0].color')
  assert.equal(refused(l => l.garments![0]!.color = [0, 0, 0]), 'light.garments[0].color')
  assert.equal(refused(l => l.marks!.width++), 'light.marks')
  assert.equal(refused(l => l.marks!.file = '../marks.png'), 'light.marks.file')
  assert.equal(refused((l) => { delete l.shape }), 'nothing')
  assert.equal(refused(l => l.shape!.height--), 'light.shape')
  assert.equal(refused(l => l.shape!.file = '/shape.png'), 'light.shape.file')
  assert.equal(refused(l => l.of!.coat = ['wool', 'silk']), 'light.of')
  assert.equal(refused(l => l.of!.coat = []), 'light.of')
})

test('what light does to cloth is gone by only in a package made to try it', () => {
  const { manifest } = madeFigure(SLEEVED)
  manifest.light = lightOf(manifest)
  assert.equal(readVnextManifest(structuredClone(manifest)).light, undefined)
  assert.deepEqual(readVnextManifest(structuredClone({ ...manifest, garmentsOnTrial: true })).light, manifest.light)
})

test('a card that takes too few numbers is told where the light comes from, and no more', () => {
  const light = lightOf(madeFigure(SLEEVED).manifest)
  assert.equal(lightWithin(light, 1024), light)
  assert.deepEqual(lightWithin(light, 224), { from: light.from })
  assert.equal(lightWithin(undefined, 224), undefined)
})

test('a line between two garments that is none, or how deep a fold is that is no share, is refused', () => {
  const refused = (change: (light: VnextLight) => void) => {
    const { manifest } = madeFigure(SLEEVED)
    manifest.light = lightOf(manifest)
    change(manifest.light)
    return () => readVnextManifest(manifest)
  }
  const line = { between: ['coat', 'sleeve0'] as [string, string], color: [0.3, 0.2, 0.5] as [number, number, number], width: 1.5, on: 'sleeve0', inside: 2.6 }
  assert.doesNotThrow(refused(light => light.seams = [line]))
  assert.doesNotThrow(refused(light => light.garments![0]!.deepest = 0.7))
  assert.throws(refused(light => light.seams = [{ ...line, between: ['coat', 'nothing'] }]), VnextPackageError)
  assert.throws(refused(light => light.seams = [{ ...line, width: 0 }]), VnextPackageError)
  assert.throws(refused(light => light.seams = Array.from({ length: 17 }, () => line)), VnextPackageError)
  assert.throws(refused(light => light.garments![0]!.deepest = 2), VnextPackageError)
})

test('what a print or a piece of another cloth is like is asked of what garments have their colour told, metal apart', () => {
  const color: [number, number, number] = [0.5, 0.25, 0.75]
  const table = rampTable([{ ...WOOL, deepest: 0.5, color }, WOOL, { ...WOOL, kind: 'metal', color }])
  assert.equal(table.length, MOST_LIT * RAMP * 4)
  assert.deepEqual([...table.subarray(0, 10)], [...Float32Array.of(...color, 0.8, 1, 1.1, 0.6, 0.84, 1.21, 0.5)])
  assert.ok(table.subarray(10, RAMP * 8).every(v => v === 0))
  assert.deepEqual([table[RAMP * 8]!, table[RAMP * 8 + 10]!], [0.5, 1])
})
