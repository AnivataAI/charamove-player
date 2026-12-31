import assert from 'node:assert/strict'
import test from 'node:test'
import { EdgeStrip } from './edge'
import { GarmentMesh } from './edgepath'

/** A tube of radius 50 round x 100, from y 0 down to -100 where it ends, its front and its back each painted from the drawing as it is seen. */
function tube(): GarmentMesh {
  const [ROUND, DOWN] = [48, 20]
  const [points, drawn, triangles] = [[] as number[], [] as number[], [] as number[]]
  for (let half = 0; half < 2; half++) {
    const from = points.length / 3
    for (let r = 0; r <= DOWN; r++) {
      for (let c = 0; c <= ROUND / 2; c++) {
        const turn = (c / ROUND + half / 2) * 2 * Math.PI
        // The two halves meet in the same places.
        const [x, z] = [100 - 50 * Math.cos(turn), 50 * Math.sin(turn)].map(v => Math.round(v * 1e6) / 1e6) as [number, number]
        points.push(x, -r * 5, z)
        drawn.push(x, r * 5, half)
        if (r === DOWN || c === ROUND / 2) continue
        const v = from + r * (ROUND / 2 + 1) + c
        const w = v + ROUND / 2 + 1
        triangles.push(v, w, v + 1, v + 1, w, w + 1)
      }
    }
  }
  return new GarmentMesh(drawn, triangles, points)
}

test('an edge goes round a side on the cloth, and not straight across', () => {
  const xs = [55, 70, 85, 100, 115, 130, 145]
  const line = [...xs.map(x => [x, 100] as const), ...xs.toReversed().map(x => [x, 100] as const)]
  const strip = new EdgeStrip({ line, far: line.map((_, i) => i < xs.length ? 0 : 1), closed: true, inward: -1 }, tube(), 4)
  strip.place(tube().points, [0, 1])
  const count = strip.of.length
  assert.ok(count > line.length)
  assert.equal(strip.triangles.length, count * 3 * 6)
  const at = (i: number, row: number) => [0, 1, 2].map(c => strip.points[(i % count * 4 + row) * 3 + c]!)
  for (let i = 0; i < count; i++) {
    const [edge, behind, next] = [at(i, 1), at(i, 2), at(i + 1, 1)]
    const from = ([x, , z]: number[]) => Math.hypot(x! - 100, z!)
    // On the tube, for all the way behind its face, and no long step from any to the next.
    assert.ok(Math.abs(from(edge) - 49.4) < 0.4, `${i}: ${from(edge)}`)
    assert.ok(Math.abs(from(behind) - 46) < 0.5, `${i}: ${from(behind)}`)
    assert.ok(edge[1]! < -98.9, `${i}: ${edge[1]}`)
    assert.ok(Math.hypot(...edge.map((v, c) => v - next[c]!)) < 20)
    // What laps is within the cloth, on its back as on its front.
    assert.ok(at(i, 0)[1]! > edge[1]! + 1, `${i}`)
  }
})
