import assert from 'node:assert/strict'
import test from 'node:test'
import { evenSurfaceFragment, litSurfaceFragment, ornamentFragment, surfaceFragment } from './shaders'

test('only what says how its garments are made has its lines evened', () => {
  for (const before of [surfaceFragment, ornamentFragment]) assert.doesNotMatch(before, /along\(|g_out/)
  for (const evened of [evenSurfaceFragment, litSurfaceFragment]) {
    // Every picture its cloth is painted from is read so, and how far it is drawn out is asked before anything is discarded.
    assert.equal(evened.match(/along\(u_\w+, .*g_out\)/g)!.length, 6)
    assert.ok(evened.indexOf('g_out = drawnOut') < evened.indexOf('discard;', evened.indexOf('void main')))
  }
})
