import type { Anime25DPlayback } from '../src/package/types'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { turnReport, turnsOf } from './vnext-turns'

const BOX = { face: [30, 0, 40, 100], nose: [48, 50, 4, 10], one: [20, 40, 10, 20], other: [70, 40, 10, 20], both: [20, 40, 55, 20], wide: [0, 0, 100, 100] }
/** A layer moved as one by its key: so far to the right with the head turned right, and turned left. */
function moved(right: number, left: number) {
  const by = (dx: number) => ({ box: [dx, 0, 100 + dx, 100], grid: 3, back: Array.from({ length: 9 }, () => [-dx, 0]).flat() })
  return { plus: by(right), minus: by(left) }
}
function head(names: (keyof typeof BOX)[], turnKeyforms?: Record<string, object>) {
  const roles: Record<string, string> = { one: 'ears', other: 'ears', both: 'ears', wide: 'ears' }
  return { layers: names.map((name) => {
    const [x, y, w, h] = BOX[name]
    return { name, role: roles[name] ?? name, group: 'head', x, y, w, h }
  }), turnKeyforms } as unknown as Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>
}

test('a head turns to both sides by its keys, or is refused', () => {
  const all = ['face', 'nose', 'one', 'other'] as const
  const near = (a: ReturnType<typeof turnsOf>, right: number, left: number) => assert.ok(a && Math.abs(a.right - right) < 1e-6 && Math.abs(a.left - left) < 1e-6, JSON.stringify(a))
  // The ears are 50 apart, and go their own way a little; how far the whole head slides does not count.
  const good = head([...all], { nose: moved(15, -13), ears: moved(5, -3) })
  near(turnsOf(good), 0.2, -0.2)
  assert.equal(turnReport(good), null)
  // Turned left it was drawn as turned right; or both are the wrong way round; or it hardly turns.
  assert.throws(() => turnReport(head([...all], { nose: moved(15, 13), ears: moved(0, 0) })), /30\.0% to the right, .* turned to the left 26\.0% to the right/)
  assert.throws(() => turnReport(head([...all], { nose: moved(-15, 13), ears: moved(0, 0) })), /does not turn to both sides/)
  for (const [right, left] of [[1.9, -10], [10, -1.9], [0, 0]] as const) assert.throws(() => turnReport(head([...all], { nose: moved(right, left), ears: moved(0, 0) })), /does not turn to both sides/)
  assert.equal(turnReport(head([...all], { nose: moved(2.1, -2.1), ears: moved(0, 0) })), null)
  // Both ears in one layer are at its edges.
  near(turnsOf(head(['face', 'nose', 'both'], { nose: moved(5.5, -5.5), ears: moved(0, 0) })), 0.1, -0.1)
  // Nothing to tell it by is said.
  for (const names of [['face', 'one', 'other'], ['face', 'nose'], ['face', 'nose', 'one'], ['face', 'nose', 'wide']] as const) assert.match(turnReport(head([...names], { nose: moved(9, 9), ears: moved(0, 0) }))!, /not checked/)
  assert.match(turnReport(head([...all], { nose: moved(9, 9) }))!, /not checked/)
  assert.match(turnReport(head([...all]))!, /no keys for a turned head/)
})
