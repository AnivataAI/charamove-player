import type { MarkedEdge } from './edgemarks'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EDGE_STEP, EDGE_TEXEL, markEdges, MOST_EDGES } from './edgemarks'

const edge = (part: number, ...line: [number, number][]): MarkedEdge => ({ part, kind: 'hem', ink: [0, 0, 0], lines: [line], closed: false })
function at({ width, texels }: ReturnType<typeof markEdges>, x: number, y: number) {
  const i = (Math.floor(y / EDGE_TEXEL) * width + Math.floor(x / EDGE_TEXEL)) * 2
  return [texels[i], texels[i + 1]]
}

test('an edge is marked all along, however far apart the places its line is told by', () => {
  const marks = markEdges([edge(3, [40, 20], [40, 120])])
  for (let y = 20; y <= 120; y++) assert.deepEqual(at(marks, 40, y), [1, 0])
  assert.deepEqual(at(marks, 48, 70), [0, 0])
  assert.deepEqual(at(marks, 40, 110), [1, 0])
})

test('it goes on round the corner to the next edge of the same part, and to no other part', () => {
  const marks = markEdges([edge(3, [40, 20], [40, 100]), edge(3, [50, 104], [90, 104]), edge(4, [40, 8], [60, 8])])
  assert.ok([1, 2].includes(at(marks, 45, 102)[0]!))
  assert.deepEqual(at(marks, 40, 14), [0, 0])
})

test('where edges of two parts come together both are told', () => {
  assert.deepEqual(at(markEdges([edge(3, [40, 20], [40, 60]), edge(4, [40, 40], [80, 40])]), 40, 40), [1, 2])
  assert.deepEqual(at(markEdges([edge(3, [40, 20], [40, 60]), edge(3, [40, 40], [80, 40])]), 40, 40), [1, 0])
})

test('nothing is marked at its border, where what lies beyond is looked up', () => {
  for (const { width, height, texels } of [markEdges([]), markEdges([edge(3, [0, 0], [31, 47])])]) {
    assert.equal(width % 2, 0)
    texels.forEach((value, i) => {
      const x = (i >> 1) % width; const y = Math.floor((i >> 1) / width)
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) assert.equal(value, 0)
    })
  }
})

test('of more edges than can be told apart the first are', () => {
  const marks = markEdges(Array.from({ length: MOST_EDGES + 5 }, (_, i) => edge(i + 1, [20 * i + 10, 10], [20 * i + 10, 30])))
  assert.equal(marks.edges.length, MOST_EDGES)
  assert.equal(Math.max(...marks.texels), MOST_EDGES)
})

test('past a front it is told by how many steps a place is from it, from the nearer of two', () => {
  const front = (part: number, ...line: [number, number][]): MarkedEdge => ({ ...edge(part, ...line), kind: 'front' })
  const one = markEdges([front(3, [40, 20], [40, 120])])
  assert.deepEqual([46, 50, 52, 56, 60].map(x => at(one, x, 70)[0]), [1, 1 + EDGE_STEP, 1 + 2 * EDGE_STEP, 1 + 3 * EDGE_STEP, 0])
  const two = markEdges([front(3, [40, 20], [40, 120]), front(3, [64, 20], [64, 120])])
  assert.deepEqual([40, 48, 56, 64].map(x => at(two, x, 70)), [[1, 0], [1 + EDGE_STEP, 0], [2, 0], [2, 0]])
})
