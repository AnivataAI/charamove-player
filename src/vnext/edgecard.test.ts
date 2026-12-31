import type { VnextEdge } from './garment'
import assert from 'node:assert/strict'
import test from 'node:test'
import { endsAlone, endsAt } from './edgecard'

const edge = (line: [number, number][], far: number[], closed = false, part = 'coat') => ({ part, line, far, closed }) as unknown as VnextEdge

test('an end of an edge is alone where no other of the same garment begins', () => {
  const hem = edge([[100, 200], [50, 200], [60, 200]], [0, 0, 1])
  const front = edge([[103, 196], [110, 50]], [0, 0])
  assert.deepEqual(endsAlone(hem, [hem, front]), [false, true])
  assert.deepEqual(endsAlone(front, [hem, front]), [false, true])
  assert.deepEqual(endsAlone(front, [front, edge([[103, 196], [110, 50]], [0, 1], false, 'cape')]), [true, true])
  // One that goes all round has no ends.
  assert.deepEqual(endsAlone(edge([[0, 0], [9, 0]], [0, 1], true), [hem]), [false, false])
})

test('a sleeve that is painted anew once lifted ends where it does then', () => {
  const edge = { line: [[1.2, 9], [2, 8]], far: [0, 1] } as unknown as VnextEdge
  assert.deepEqual(endsAt(edge, [Float32Array.of(0, 5, 6), Float32Array.of(0, 3, 4)]), [[1.2, 5], [2, 4]])
  assert.equal(endsAt(edge, undefined), edge.line)
})
