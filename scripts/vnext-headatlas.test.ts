import type { Anime25DPlaybackDocument, Anime25DPlaybackLayer } from '../src/package/types'
import type { Pixels } from './vnext-align'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { readAnime25DPlayback, writeAnime25DPlayback } from '../src/package/packageFormat'
import { isAnime25DPlayback } from '../src/package/types'
import { playedAs, stagedLayers } from '../src/vnext/head'
import { headAlone } from './vnext-headatlas'
import { readPng } from './vnext-pack'

const FIGURE = new URL('../src/fixtures/test-figure/', import.meta.url)

/** The made-up figure's package on a picture that has room to spare. */
function given(): { document: Anime25DPlaybackDocument, atlas: Pixels } {
  const { anime25dPlayback } = JSON.parse(readFileSync(new URL('manifest.json', FIGURE), 'utf8')) as { anime25dPlayback: Anime25DPlaybackDocument }
  return { document: anime25dPlayback, atlas: readPng(fileURLToPath(new URL('atlas.png', FIGURE))) }
}

const corner = ({ atlas: cut }: Pick<Anime25DPlaybackLayer, 'atlas'>, { width, height }: Pixels) => [cut.x * width, cut.y * height, cut.w * width, cut.h * height] as const

function texels(layer: Pick<Anime25DPlaybackLayer, 'atlas'>, atlas: Pixels): Uint8Array[] {
  const [x, y, w, h] = corner(layer, atlas).map(Math.round)
  return Array.from({ length: h! }, (_, row) => atlas.rgba.slice(((y! + row) * atlas.width + x!) * 4, ((y! + row) * atlas.width + x! + w!) * 4))
}

test('a head’s picture keeps the pixels of its own layers, and no others', () => {
  const { document, atlas } = given()
  const alone = headAlone(document, atlas)
  assert.ok(alone && isAnime25DPlayback(alone.document))
  assert.ok(alone.atlas.width * alone.atlas.height < atlas.width * atlas.height)
  const staged = stagedLayers(readAnime25DPlayback(document))
  assert.ok(staged.length < document.layers.length)
  assert.deepEqual(alone.document.layers.map(layer => layer.name), staged.map(layer => layer.name))
  let kept = 0
  alone.document.layers.forEach((layer, i) => {
    assert.deepEqual(texels(layer, alone.atlas), texels(staged[i]!, atlas), layer.name)
    const [now, before] = [corner(layer, alone.atlas), corner(staged[i]!, atlas)]
    now.forEach((value, k) => assert.ok(Math.abs(k < 2 ? (value - before[k]! + 4e3 + 2) % 4 - 2 : value - before[k]!) < 1e-6, `${layer.name} ${k}`))
    kept += texels(layer, alone.atlas).flatMap(row => [...row]).filter((v, k) => k % 4 === 3 && v > 0).length
  })
  assert.equal(alone.atlas.rgba.filter((v, k) => k % 4 === 3 && v > 0).length, kept)
  // Clear pixels are left between any two, for the picture's smaller levels.
  const cuts = alone.document.layers.map(layer => corner(layer, alone.atlas))
  cuts.forEach(([x, y, w, h], i) => {
    assert.ok(x >= 7.99 && y >= 7.99 && x + w <= alone.atlas.width - 7.99 && y + h <= alone.atlas.height - 7.99)
    for (const [u, v, a, b] of cuts.slice(i + 1)) assert.ok(x + w + 7.99 <= u || u + a + 7.99 <= x || y + h + 7.99 <= v || v + b + 7.99 <= y)
  })
  // As the head is played nothing else is another; what was given is not touched.
  const played = (from: Anime25DPlaybackDocument) => {
    const { layers, ...rest } = playedAs({}, from)
    return { ...rest, layers: layers.map(({ atlas: _, ...layer }) => layer) }
  }
  assert.deepEqual(played(alone.document), played(document))
  assert.deepEqual(document, given().document)
})

test('layers that share a place in the picture still do, and a head with nothing to leave out is left as it is', () => {
  const { document, atlas } = given()
  const own = document.layers.find(layer => layer.role === 'face')!
  const shared = { ...document, layers: document.layers.map(layer => layer.role === 'nose' ? { ...layer, atlas: { ...own.atlas, w: own.atlas.w / 2 } } : layer) }
  const { layers } = headAlone(shared, atlas)!.document
  const [face, nose] = ['face', 'nose'].map(role => layers.find(layer => layer.role === role)!.atlas)
  assert.ok(Math.abs(face!.x - nose!.x) < 1e-9 && Math.abs(face!.y - nose!.y) < 1e-9 && Math.abs(face!.w / 2 - nose!.w) < 1e-9)
  const once = headAlone(document, atlas)!
  assert.equal(headAlone(once.document, once.atlas), null)
})

test('masks are moved with their layers, those of a layer left out go with it, and nothing else called a mask is one', () => {
  const { document, atlas } = given()
  const [face, coat] = ['face', 'topwear'].map(role => document.layers.find(layer => layer.role === role)!)
  const accent = (layer: Anime25DPlaybackLayer) => ({ label: 'mark', layer: layer.name, mask: { ...layer.atlas } })
  const marked = {
    ...writeAnime25DPlayback(readAnime25DPlayback(document), 9),
    pieces: { version: 1, pieces: [{ id: 'topwear', label: 'coat', kind: 'garment', source: 'none', accents: [accent(face!), accent(coat!)] }] },
    // Not of the format, as an older or newer tool may leave it.
    notes: [{ mask: null }, { mask: 'a name' }, { mask: { x: 0, y: 0, w: 1, h: 1 } }],
  } as unknown as Anime25DPlaybackDocument
  assert.ok(isAnime25DPlayback(marked))
  const alone = headAlone(marked, atlas)!
  assert.deepEqual([alone.atlas.width, alone.atlas.height], (({ width, height }) => [width, height])(headAlone(document, atlas)!.atlas))
  const { accents } = alone.document.pieces!.pieces[0]!
  assert.deepEqual(accents!.map(({ layer }) => layer), [face!.name])
  assert.deepEqual(accents![0]!.mask, alone.document.layers.find(layer => layer.role === 'face')!.atlas)
  assert.deepEqual((alone.document as unknown as typeof marked & { notes: unknown }).notes, (marked as unknown as { notes: unknown }).notes)
})
