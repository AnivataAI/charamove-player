import type { DrawnEdge } from './edge'
import assert from 'node:assert/strict'
import test from 'node:test'
import { EdgeStrip } from './edge'
import { GarmentMesh } from './edgepath'

/** A sheet facing the viewer, painted from (0, 0) to (100, 80) of the drawing, wound either way. */
function sheet(flip: boolean, back = 0) {
  const [across, rows] = [11, 9]
  const [drawn, rest, triangles]: [number[], number[], number[]] = [[], [], []]
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < across; c++) {
      drawn.push(c * 10, r * 10, back)
      rest.push(c * 10, -r * 10, 0)
      if (r === 0 || c === 0) continue
      const i = r * across + c
      const [a, b] = [[i - across - 1, i - across, i], [i - across - 1, i, i - 1]]
      triangles.push(...(flip ? a.toReversed() : a), ...(flip ? b.toReversed() : b))
    }
  }
  return { drawn, rest, triangles }
}
const HEM: DrawnEdge = { line: Array.from({ length: 21 }, (_, i) => [i * 5, 81]), far: Array.from({ length: 21 }, () => 0), closed: false, inward: -1 }
const STANDS = [1, 0] as const
/** A vertex of the strip, to a tenth, and no zero below it. */
const at = (strip: EdgeStrip, i: number, r: number) => [0, 1, 2].map(c => Math.round(strip.points[(i * 4 + r) * 3 + c]! * 10) / 10 + 0)

for (const flip of [false, true]) {
  test(`an edge goes back behind the cloth by how thick it is, wound ${flip ? 'one way' : 'the other'}`, () => {
    const { drawn, rest, triangles } = sheet(flip)
    const strip = new EdgeStrip(HEM, new GarmentMesh(drawn, triangles, rest), 4)
    assert.equal(strip.place(rest, STANDS), false)
    // She has turned a quarter: the cloth is where it was, as this has it.
    assert.equal(strip.place(rest, [0, 1]), true)
    assert.deepEqual(at(strip, 10, 1), [50, -80, -0.6])
    assert.deepEqual(at(strip, 10, 2), [50, -80, -4])
    assert.deepEqual(at(strip, 10, 3), [50, -78, -4])
  })
}

test('on the back of a garment it goes in to the front', () => {
  const { drawn, rest, triangles } = sheet(false, 1)
  const strip = new EdgeStrip({ ...HEM, far: HEM.far.map(() => 1) }, new GarmentMesh(drawn, triangles, rest), 4)
  strip.place(rest, [0, 1])
  assert.deepEqual(at(strip, 10, 2), [50, -80, 4])
})

test('it goes with the cloth as that is lifted', () => {
  const { drawn, rest, triangles } = sheet(false)
  const strip = new EdgeStrip(HEM, new GarmentMesh(drawn, triangles, rest), 4)
  // A quarter turn about the top of the sheet, to the viewer: its hem is nearest, and what was its face looks up.
  assert.equal(strip.place(Float32Array.from(rest, (_, o) => o % 3 === 0 ? rest[o]! : o % 3 === 1 ? 0 : -rest[o - 1]!), STANDS), true)
  assert.deepEqual(at(strip, 10, 2), [50, -4, 80])
})

test('where nothing goes on from it, an edge thins out', () => {
  const { drawn, rest, triangles } = sheet(false)
  const strip = new EdgeStrip(HEM, new GarmentMesh(drawn, triangles, rest), 4, [false, true])
  strip.place(rest, [0, 1])
  assert.deepEqual([0, 8, 20].map(i => at(strip, i, 2)[2]), [-4, -4, 0])
})

test('what has only begun to go back is held as far behind the cloth as all of it will be', () => {
  const { drawn, rest, triangles } = sheet(false)
  const strip = new EdgeStrip(HEM, new GarmentMesh(drawn, triangles, rest), 4, [false, false], true)
  const depths: number[][] = []
  for (const by of [3.5, 5, 7, 9, 20]) {
    const whole = [Math.cos(by * Math.PI / 180), Math.sin(by * Math.PI / 180)] as const
    assert.equal(strip.place(rest, whole), true)
    // How far behind the sheet, that is plain there, the viewer has each row.
    depths.push([0, 1, 2, 3].map(r => (strip.comes[40 + r]! - strip.points[(40 + r) * 3 + 2]! * whole[0])))
  }
  for (const [within, , back, inner] of depths) {
    assert.ok(within! >= 4)
    assert.ok(back! > 3.7 && back! <= 4.001 && inner! > 3.7 && inner! <= 4.001, `${back} ${inner}`)
  }
  // The line at the edge itself is never before the cloth.
  assert.ok(depths.every(([, at]) => at! > 0.5))
})
