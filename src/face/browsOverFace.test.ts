import type { Anime25DPlayback, Anime25DPlaybackLayer } from '../package/types'
import assert from 'node:assert/strict'
import test from 'node:test'
import { browsOverFace } from './browsOverFace'

const layer = (name: string, role: string, group = 'head') => ({ name, role, group }) as unknown as Anime25DPlaybackLayer
const [neck, left, right, face, nose, hair] = [
  layer('neck', 'neck', 'body'), layer('eyebrow-L', 'eyebrow'), layer('eyebrow-R', 'eyebrow'),
  layer('face', 'face'), layer('nose', 'nose'), layer('front-hair', 'front-hair'),
]
const playbackOf = (...layers: Anime25DPlaybackLayer[]) => ({ layers }) as unknown as Anime25DPlayback

test('a brow ordered under the face is drawn just over it, and nothing else moves', () => {
  const one = playbackOf(neck, right, face, nose, left, hair)
  assert.deepEqual(browsOverFace(one).layers, [neck, face, right, nose, left, hair])
  assert.deepEqual(one.layers, [neck, right, face, nose, left, hair], 'the package is left as it is')
  assert.deepEqual(browsOverFace(playbackOf(left, neck, right, face, nose, hair)).layers, [neck, face, left, right, nose, hair], 'both, in their own order')
})

test('brows over the face already, or without a face, stay where they are', () => {
  for (const playback of [playbackOf(neck, face, nose, left, right, hair), playbackOf(neck, left, right, hair)]) assert.equal(browsOverFace(playback), playback)
})

test('what a layer is goes by its name and role as the player reads them', () => {
  const unnamed = layer('eyebrow-R', 'unknown', 'body')
  assert.deepEqual(browsOverFace(playbackOf(unnamed, face, hair)).layers, [face, unnamed, hair])
})
