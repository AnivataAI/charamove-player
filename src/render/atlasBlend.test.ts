import assert from 'node:assert/strict'
import test from 'node:test'
import { blended } from './atlasBlend'

test('pixels of an atlas go over to a patch by degrees, and keep how opaque they are', () => {
  // Premultiplied: opaque, half clear, clear, and one the patch has nothing for.
  const under = Uint8Array.from([200, 100, 40, 255, 64, 32, 0, 128, 0, 0, 0, 0, 9, 8, 7, 255])
  const over = Uint8ClampedArray.from([100, 200, 40, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 255, 0])
  assert.deepEqual(blended(under, over, 0), under)
  assert.deepEqual([...blended(under, over, 1)], [100, 200, 40, 255, 128, 128, 128, 128, 0, 0, 0, 0, 9, 8, 7, 255])
  assert.deepEqual([...blended(under, over, 0.5).subarray(0, 8)], [150, 150, 40, 255, 96, 80, 64, 128])
  // The patch's own alpha is how far it goes in the end.
  over[3] = 51
  assert.deepEqual([...blended(under, over, 1).subarray(0, 4)], [180, 120, 40, 255])
})
