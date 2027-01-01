import assert from 'node:assert/strict'
import { test } from 'node:test'
import { bentAt, HeadBend, readVnextHeadBend } from './bend'

/** A bend told by a formula at each turn. */
function bendOf(yaws: number[], by: (x: number, y: number, yaw: number) => [number, number], columns = 9, rows = 7) {
  const numbers = yaws.flatMap(yaw => Array.from({ length: columns * rows }, (_, i) => by(100 + i % columns / (columns - 1) * 200, 50 + Math.floor(i / columns) / (rows - 1) * 300, yaw)).flat())
  const bytes = new Uint8Array(numbers.length * 2)
  numbers.forEach((n, i) => new DataView(bytes.buffer).setInt16(i * 2, Math.round(n * 16), true))
  return { columns, rows, x: 100, y: 50, w: 200, h: 300, yaws, by: btoa(String.fromCharCode(...bytes)) }
}

test('between two turns the grid is told by both, and past the last by that alone', () => {
  const bend = new HeadBend(readVnextHeadBend(bendOf([30, 50, 70], (_x, _y, yaw) => [yaw - 50, 2]), 'bend'))
  assert.deepEqual(bentAt(bend.at(40), 180, 200), [-10, 2])
  assert.deepEqual(bentAt(bend.at(55), 180, 200), [5, 2])
  assert.deepEqual(bentAt(bend.at(10), 180, 200), [-20, 2])
  assert.deepEqual(bentAt(bend.at(99), 180, 200), [20, 2])
  assert.equal(bend.at(55).most, 5)
})

test('an ornament goes from one place to the next, and is gone from where either has it behind the head', () => {
  const bend = new HeadBend(readVnextHeadBend({ ...bendOf([30, 50, 70], () => [0, 0]), held: { star: [[[0, 0], [2, 2]], [[10, 4], [12, 6]], null] } }, 'bend'))
  assert.deepEqual(bend.heldAt('star', 40), [[5, 2], [7, 4]])
  assert.equal(bend.heldAt('star', 60), null)
  assert.equal(bend.heldAt('ring', 40), null)
  assert.throws(() => readVnextHeadBend({ ...bendOf([30, 50], () => [0, 0]), held: { star: [[[0, 0]]] } }, 'bend'), { name: 'VnextPackageError' })
})

test('a malformed bend is refused', () => {
  const good = bendOf([30, 50], () => [0, 0])
  for (const bad of [null, {}, { ...good, columns: 1 }, { ...good, w: 0 }, { ...good, yaws: [] }, { ...good, yaws: [50, 30] }, { ...good, by: good.by.slice(4) }, { ...good, by: '!' }]) {
    assert.throws(() => readVnextHeadBend(bad, 'bend'), { name: 'VnextPackageError' })
  }
})
