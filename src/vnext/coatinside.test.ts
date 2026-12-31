import assert from 'node:assert/strict'
import test from 'node:test'
import { CoatInside } from './coatinside'
import { DEG } from './math'

test('the inside of a coat is what of its back is seen between the outer edges of its fronts, and the darker the further behind her it is', () => {
  // One ring below the armpit: two fronts, 100 to a side, and a back that is a little wider.
  const points = Float32Array.of(-100, -900, 0, -60, -900, 60, 60, -900, 60, 100, -900, 0, 104, -900, -40, 0, -900, -80, -104, -900, -40)
  const drawn = Float32Array.of(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0, 0, 1, 0, 0, 1)
  const inside = new CoatInside(points, drawn, 7, 400, Array.from({ length: 7 }).fill(-1200))
  const [deep, between] = [0, 1].map(k => (v: number) => inside.told[v * 2 + k]!)
  assert.deepEqual([0, 3, 4, 5, 6].map(deep!), [0, 0, 0.5, 1, 0.5])
  // From in front its wider back is no inside, though it is seen; right behind her it is.
  inside.look(points, [1, 0])
  assert.deepEqual([4, 5, 6].map(between!), [-4, 100, -4])
  // Turned, what was beside the front that is further from the viewer comes to be seen before its edge.
  inside.look(points, [Math.cos(-30 * DEG), Math.sin(-30 * DEG)])
  assert.ok(between!(6) > 5 || between!(4) > 5, `${between!(4)} ${between!(6)}`)
  assert.deepEqual([0, 3, 4, 5, 6].map(deep!), [0, 0, 0.5, 1, 0.5])
})

test('a sleeve that swings into a coat is behind it only where that has a front before it', () => {
  const ring = (y: number) => [-100, y, 0, -60, y, 60, 60, y, 60, 100, y, 0, 104, y, -40, 0, y, -80, -104, y, -40]
  const drawn = Float32Array.from({ length: 42 }, (_, o) => o % 21 >= 12 && o % 3 === 2 ? 1 : 0)
  const points = Float32Array.of(...ring(-900), ...ring(-1100))
  const inside = new CoatInside(points, drawn, 7, 400, Array.from({ length: 7 }).fill(-1120))
  inside.look(points, [1, 0])
  // Of the left sleeve: outside the edge, within it and behind, within it but before it, just at the edge, and below the hem.
  const sleeve = Float32Array.of(-130, -1000, -20, -80, -1000, -20, -80, -1000, 40, -99, -1000, -20, -80, -1150, -20)
  const out = new Float32Array(5)
  inside.hide(sleeve, [1, 0], 0, out)
  assert.deepEqual([...out], [0, 1, 0, 0, 0])
  inside.hide(sleeve.map((x, o) => o % 3 === 0 ? -x : x), [1, 0], 1, out)
  assert.deepEqual([...out], [0, 1, 0, 0, 0])
  // The arm in it goes back from further out, but for its hand: nowhere is it to be before what of the sleeve is on its way back.
  const arm = Float32Array.of(-130, -1000, -20, -110, -1000, -20, -110, -1000, 40, -110, -1000, -20)
  const back = new Float32Array(4)
  inside.hide(arm, [1, 0], 0, back, Float32Array.of(-300, -300, -300, 20))
  assert.deepEqual([...back], [0, 1, 0, 0])
})
