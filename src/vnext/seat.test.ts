import assert from 'node:assert/strict'
import test from 'node:test'
import { Seats } from './seat'

/** A cylinder that hangs down, as a sleeve does. */
function tube(): Float32Array {
  const p: number[] = []
  for (let r = 0; r < 30; r++) { for (let c = 0; c < 24; c++) p.push(50 * Math.sin(c / 24 * 2 * Math.PI), -8 * r, 50 * Math.cos(c / 24 * 2 * Math.PI)) }
  return Float32Array.from(p)
}
function gone(seats: Seats, n: number, p: readonly number[]) {
  const way = new Float64Array(3)
  seats.add(n, p, way, 0, 1)
  return p.map((v, z) => v + way[z]!)
}
const far = (a: readonly number[], b: readonly number[]) => Math.hypot(...a.map((v, z) => v - b[z]!))

test('what is sewn to a mesh is where it was drawn, to the bit, while that is', () => {
  const mesh = tube()
  const seats = new Seats(mesh, [0, -100, 50, 50, -200, 0])
  seats.gone(mesh)
  for (const n of [0, 1]) {
    const way = new Float64Array(3)
    seats.add(n, [3, -120, 57], way, 0, 1)
    assert.deepEqual([...way], [0, 0, 0])
  }
})

test('it goes with that as it is turned any way and moved, before and behind', () => {
  const mesh = tube()
  // About an axis aslant, by more than a quarter turn.
  const [x, y, z, w] = [0.5, 0.3, 0.4, 0.7].map(v => v / Math.hypot(0.5, 0.3, 0.4, 0.7)) as [number, number, number, number]
  const turn = ([a, b, c]: readonly number[]) => [
    (1 - 2 * (y * y + z * z)) * a! + 2 * (x * y - z * w) * b! + 2 * (x * z + y * w) * c! + 30,
    2 * (x * y + z * w) * a! + (1 - 2 * (x * x + z * z)) * b! + 2 * (y * z - x * w) * c! - 7,
    2 * (x * z - y * w) * a! + 2 * (y * z + x * w) * b! + (1 - 2 * (x * x + y * y)) * c! + 12,
  ]
  const places = [[0, -100, 50], [0, -100, -50], [50, 0, 0], [-35, -232, -35]]
  const seats = new Seats(mesh, places.flat())
  seats.gone(Array.from({ length: mesh.length / 3 }, (_, v) => turn([...mesh.subarray(v * 3, v * 3 + 3)])).flat())
  places.forEach((place, n) => {
    const own = place.map((v, k) => v * (k === 1 ? 1 : 1.1) + (k === 1 ? 9 : 0))
    assert.ok(far(gone(seats, n, own), turn(own)) < 1e-3, `${n}: ${gone(seats, n, own)} ${turn(own)}`)
  })
})

test('only what is about a place moves what is sewn on there, and it keeps its shape where that is drawn out', () => {
  const mesh = tube()
  const seats = new Seats(mesh, [0, -40, 50])
  seats.gone(mesh.map((v, o) => o % 3 === 0 && mesh[o + 1]! < -150 ? v + 40 : v))
  assert.deepEqual(gone(seats, 0, [0, -40, 55]), [0, -40, 55])
  seats.gone(mesh.map((v, o) => o % 3 === 1 ? v * 1.2 : v))
  const [a, b] = [gone(seats, 0, [0, -30, 55]), gone(seats, 0, [0, -50, 55])]
  assert.ok(Math.abs(far(a, b) - 20) < 1e-3, `${far(a, b)}`)
})

test('places next to each other go nearly alike over a mesh that is bent', () => {
  const mesh = tube()
  const places = Array.from({ length: 81 }, (_, k) => [0, -20 - 2.5 * k, 50])
  const seats = new Seats(mesh, places.flat())
  seats.gone(mesh.map((v, o) => o % 3 === 2 ? v + (mesh[o - 1]! / 60) ** 2 * 10 : v))
  const at = places.map((p, n) => gone(seats, n, [p[0]!, p[1]!, p[2]! + 4]))
  for (let k = 1; k < at.length; k++) assert.ok(Math.abs(far(at[k]!, at[k - 1]!) - 2.5) < 1.5, `${k}: ${far(at[k]!, at[k - 1]!)}`)
})
