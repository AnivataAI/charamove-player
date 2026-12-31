import type { Fabric } from './cloth'
import type { Hem } from './hungcoat'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { fabricOf, PLEATED } from './cloth'
import { madeFigure, madeHand, SKIRTED } from './figure.test-support'
import { madeOf } from './garment'
import { KNITTED } from './hungcoat'
import { loadVnextFigure, readHandMesh, readSurfaces } from './load'
import { FigureMotion } from './motion'
import { patchPose, standingPose } from './pose'
import { KNITTED_SLEEVE } from './sleeve'

const RING = 48
const ROWS = 60

/** The skirted figure in a coat that hangs open over the skirt, of a cloth the package names, or none. */
function wears(told: boolean, coat: Fabric = KNITTED, fabric = 'knit_fine', trial = told): any {
  const { manifest, geometry } = madeFigure({ ...SKIRTED, sleeveWidth: 1.5 })
  const { armpit, waist } = manifest.landmarks
  const [top, low] = [armpit - 60, waist + 220]
  if (told) {
    manifest.garments = [{ id: 'coat', fabric, make: 'single' }]
    for (const part of manifest.parts) {
      if (part.name === 'coat' || part.role === 'sleeve') part.garment = 'coat'
    }
  }
  if (trial) manifest.garmentsOnTrial = true
  const surfaces = readSurfaces(manifest, geometry.buffer)
  const skirt = surfaces.find(s => s.part.role === 'skirt')!.positions
  let wide = 0
  let deep = 0
  let middle = 0
  for (let o = 0; o < skirt.length; o += 3) middle += skirt[o]! * 3 / skirt.length
  for (let o = 0; o < skirt.length; o += 3) {
    if (-skirt[o + 1]! < low) [wide, deep] = [Math.max(wide, Math.abs(skirt[o]! - middle)), Math.max(deep, Math.abs(skirt[o + 2]!))]
  }
  const positions = new Float32Array(RING * ROWS * 3)
  const drawn = new Float32Array(RING * ROWS * 3)
  const triangles: number[] = []
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < RING; c++) {
      const i = r * RING + c
      const y = top + (low - top) * r / (ROWS - 1)
      const turn = 2 * Math.PI * c / RING
      const x = middle + Math.sin(turn) * (wide + 8)
      positions.set([x, -y, Math.cos(turn) * (deep + 8)], i * 3)
      drawn.set([x, y, Math.cos(turn) < 0 ? 1 : 0], i * 3)
      const n = r * RING + (c + 1) % RING
      if (r < ROWS - 1) triangles.push(i, i + RING, n, n, i + RING, n + RING)
    }
  }
  Object.assign(surfaces.find(s => s.part.name === 'coat')!, { positions, drawn, triangles: Uint16Array.from(triangles) })
  // Open in front, over three columns.
  const hem: Hem = { ring: RING, hem: Array.from({ length: RING }, (_, c) => c <= 1 || c === RING - 1 ? -waist : -low) }
  const hand = madeHand()
  return new FigureMotion(manifest, surfaces, readHandMesh(hand.manifest, hand.geometry.buffer), false, { skirt: PLEATED, sleeve: KNITTED_SLEEVE, coat, hems: { coat: hem } })
}

test('a coat lies against sleeves that are cloth by what it is made of, whether its package told that or who asked', () => {
  const hung = (told: boolean) => wears(told).moving.find((m: any) => m.hung)
  const coat = hung(true)
  assert.equal(coat.hung.measured, true)
  assert.equal(coat.hung.sleeves.length, 2)
  assert.equal(coat.tubed, true)
  assert.ok(coat.hung.panels.every((panel: any) => panel.touches.length === 2))
  // Of a cloth nobody has told it goes as it did.
  const plain = hung(false)
  assert.equal(plain.hung.sleeves.length, 0)
  assert.ok(!plain.tubed)
})

test('what a package tells its garments are of goes the same to the bit whatever is asked for, and otherwise only if that is to be tried', () => {
  const twill = madeOf({ garments: [{ id: 'a', fabric: 'skirt_twill', make: 'single' }], garmentsOnTrial: true }, { garment: 'a', name: 'a', role: 'trunk' }, KNITTED, KNITTED)!.of!
  const other = { ...KNITTED, ...fabricOf(twill) }
  const goes = (coat?: Fabric) => {
    const motion = wears(true, coat)
    const seen: number[] = []
    for (let k = 0; k < 24; k++) {
      motion.update(patchPose(standingPose(), { turn: Math.min(30, k * 3) }), k ? 4.8 : 0)
      seen.push(...motion.moving.find((m: any) => m.hung).points)
    }
    return seen
  }
  const own = goes()
  const most = (a: number[]) => a.reduce((far, v, o) => Math.max(far, Math.abs(v - own[o]!)), 0)
  assert.equal(most(goes(other)), 0)
  assert.ok(most(goes({ ...other, tried: true })) > 0.01)
})

test('a sleeve keeps the coat out of it as she moves, and gives way to what is off by as much as that is once she stands', () => {
  const motion = wears(true)
  for (let k = 0; k < 4; k++) motion.update(patchPose(standingPose(), { turn: k * 3 }), k ? 4.8 : 0)
  const { hung } = motion.moving.find((m: any) => m.hung)
  const [moving, standing] = [[] as number[], [] as number[]]
  for (const { cloth, touches } of hung.panels) {
    const { solid, goalNow, net: { across } } = cloth
    for (let n = 0; n < 2; n++) {
      const { now, net } = hung.sleeves[n]
      for (let i = across; i < touches[n].near.length; i++) {
        const near = touches[n].near[i]
        if (near < 0) continue
        // Well inside of the sleeve: half way to the middle of it there.
        const row = Math.floor(near / net.across) * net.across
        const p = new Float64Array(cloth.points.length)
        for (let z = 0; z < 3; z++) {
          let middle = 0
          for (let c = 0; c < net.across; c++) middle += now[(row + c) * 3 + z] / net.across
          p[i * 3 + z] = (now[near * 3 + z] + middle) / 2
        }
        const way = (settles: boolean) => {
          const q = p.slice()
          cloth.settles = settles
          solid.at(1, goalNow)
          // It is pushed only so far a step (GIVES): until it is out.
          for (let step = 0; step < 600; step++) solid.push(q, i * 3, i)
          return Math.hypot(...[0, 1, 2].map(z => q[i * 3 + z]! - p[i * 3 + z]!))
        }
        moving.push(way(false))
        standing.push(way(true))
      }
    }
  }
  // What the skirt pushes it by is in both, and what it is off by grows less as it is pushed.
  const all = (pushed: number[]) => pushed.reduce((sum, by) => sum + by, 0)
  assert.ok(Math.max(...moving) > 5 && all(standing) < all(moving) * 2 / 3, `${all(moving)} ${all(standing)}`)
})

test('of a cloth too little is known of she is still played, just as if nothing were told of it', () => {
  const [lacking, plain] = [wears(true, KNITTED, 'tulle'), wears(false, KNITTED, '', true)]
  for (let k = 0; k < 24; k++) {
    for (const motion of [lacking, plain]) motion.update(patchPose(standingPose(), { turn: 20 * Math.sin(k / 4) }), k ? 4.8 : 0)
    for (const [i, { points }] of lacking.moving.entries()) assert.deepEqual(points, plain.moving[i].points)
  }
})

test('a loaded figure tells which parts it was not told the cloth of', async () => {
  const { manifest, geometry } = madeFigure(SKIRTED)
  manifest.garments = [{ id: 'coat', fabric: 'tulle', make: 'single' }, { id: 'skirt', fabric: 'skirt_twill', make: 'pleated' }]
  manifest.garmentsOnTrial = true
  for (const part of manifest.parts) {
    if (part.role === 'skirt' || part.role === 'sleeve' || part.name === 'coat') part.garment = part.role === 'skirt' ? 'skirt' : 'coat'
  }
  const { fetch, createImageBitmap, console: { error } } = globalThis
  const said: string[] = []
  console.error = (words: string) => said.push(words)
  globalThis.fetch = (async (url: URL) => url.pathname.endsWith('figure.json') ? Response.json(manifest) : new Response(url.pathname.endsWith(manifest.geometry.file) ? geometry.slice() : 'picture')) as never
  let made = 0
  globalThis.createImageBitmap = (async () => ({ ...(made++ ? manifest.blood : manifest.atlas), close: () => {} })) as never
  try {
    const { unread } = await loadVnextFigure('http://any.test/figure.json')
    assert.deepEqual(unread!.map(({ part, fabric }) => `${part} ${fabric}`).sort(), ['coat tulle', 'sleeve0 tulle', 'sleeve1 tulle'])
    assert.equal(said.length, 1)
    for (const { part } of unread!) assert.ok(said[0]!.includes(part))
  }
  finally {
    Object.assign(globalThis, { fetch, createImageBitmap })
    console.error = error
  }
})
