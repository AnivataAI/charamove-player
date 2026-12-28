import type { Anime25DPlaybackDocument } from '../src/package/types'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { ownPieceKey, playPieces } from '../src/clothes/piecePlay'
import { drawingOf } from '../src/package/drawing'
import { readAnime25DPlayback } from '../src/package/packageFormat'
import { isAnime25DPlayback } from '../src/package/types'
import { castOnFace } from './vnext-onface'

/** The made-up figure with what two locks cast on its face, and a detail of the face's own; `keyed` have a key. */
function shaded(keyed: string[]): Anime25DPlaybackDocument {
  const made = JSON.parse(readFileSync(new URL('../src/fixtures/test-figure/manifest.json', import.meta.url), 'utf8')).anime25dPlayback
  const at = made.layers.findIndex(({ role }: { role: string }) => role === 'face')
  made.layers.splice(at + 1, 0, ...['facedetail-1', 'facedetail-12', 'facedetail'].map(name => ({ ...made.layers[at], name, role: 'facedetail' })))
  const lattice = { box: [0, 0, 300, 300], grid: 2, back: Array.from({ length: 8 }).fill(0) }
  made.turnKeyforms = Object.fromEntries(['face', 'front-hair', ...keyed].map(name => [name, { plus: lattice, minus: lattice }]))
  return made
}

test('what a lock casts on the face turns by its own key and shows on the face alone', () => {
  const given = shaded(['facedetail:1', 'facedetail:12'])
  const { document, cast } = castOnFace(given)
  assert.deepEqual(cast, ['facedetail-1', 'facedetail-12'])
  assert.equal(document.version, 10)
  assert.ok(isAnime25DPlayback(document))
  const playback = readAnime25DPlayback(document)
  assert.deepEqual(drawingOf(playback), { version: 1, clips: [{ layers: cast, inside: ['face'] }] })
  const keys = playPieces(playback).layers.flatMap(layer => layer.role === 'facedetail' ? [ownPieceKey(layer)] : [])
  assert.deepEqual(keys, ['skin:cast-n1', 'skin:cast-n12', undefined])
  assert.deepEqual(Object.keys(playback.turnKeyforms!), ['face', 'front-hair', 'skin:cast-n1', 'skin:cast-n12'])
  // Nothing else is another than it was.
  const before = readAnime25DPlayback(given)
  assert.deepEqual(playback.layers.map(({ piece: _, ...layer }) => layer), before.layers)
  assert.deepEqual(playback.anchors, before.anchors)
  // What an older package has under the name of what is cut is no such thing, and is carried along.
  const named = castOnFace({ ...given, drawing: { by: 'hand' } } as Anime25DPlaybackDocument).document
  assert.ok(isAnime25DPlayback(named))
  assert.deepEqual([drawingOf(readAnime25DPlayback(named)), named['drawing@9' as keyof typeof named]], [drawingOf(playback), { by: 'hand' }])
  // Done once it is not done again.
  assert.equal(castOnFace(document).document, document)
})

test('a layer on the face with no key of its own is the face’s, as it was', () => {
  const none = shaded([])
  assert.equal(castOnFace(none).document, none)
  assert.deepEqual(castOnFace(shaded(['facedetail:12'])).cast, ['facedetail-12'])
  // Nor is there anything to cut to in a head with no face.
  const faceless = shaded(['facedetail:1'])
  const without = { ...faceless, layers: faceless.layers.filter(({ role }) => role !== 'face') } as Anime25DPlaybackDocument
  assert.equal(castOnFace(without).document, without)
})
