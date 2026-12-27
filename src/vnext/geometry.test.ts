import assert from 'node:assert/strict'
import { test } from 'node:test'
import { GeometryWriter, readFloats, readIndices } from './geometry'

test('numbers come back to within a 65535th of their range', () => {
  const values = Float32Array.from({ length: 300 }, (_, i) => i % 3 === 0 ? Math.sin(i) * 900 : i % 3 === 1 ? i / 300 : 7)
  const geometry = new GeometryWriter()
  const first = geometry.floats([1, 2], 2)
  const accessor = geometry.floats(values, 3)
  assert.deepEqual([first.at, accessor.at, accessor.count], [0, 4, 100])
  const back = readFloats(geometry.bytes().buffer, accessor)
  for (let i = 0; i < values.length; i++) assert.ok(Math.abs(back[i]! - values[i]!) <= [1800, 1, 0][i % 3]! / 65535, `${i}: ${back[i]} for ${values[i]}`)
})

test('indices come back whole, least significant byte first, and are held below the count', () => {
  const geometry = new GeometryWriter()
  const accessor = geometry.indices([0, 1, 0x1234], 3)
  assert.deepEqual([...geometry.bytes()], [0, 0, 1, 0, 0x34, 0x12])
  assert.deepEqual([...readIndices(geometry.bytes().buffer, accessor, 0x1235, 'x')], [0, 1, 0x1234])
  assert.throws(() => readIndices(geometry.bytes().buffer, accessor, 0x1234, 'x'), { field: 'x' })
  assert.throws(() => geometry.indices([0, 1, 65536], 3), /65536 vertices/)
})
