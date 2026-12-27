// The numbers of a vNext package's geometry file, as its accessors tell where they are: read, and written.

import type { VnextAccessor } from './format'
import { VnextPackageError } from './format'

/** An accessor's numbers, spread back over their range. */
export function readFloats(geometry: ArrayBuffer, a: VnextAccessor): Float32Array {
  const packed = new Uint16Array(geometry, a.at, a.count * a.size)
  const out = new Float32Array(packed.length)
  for (let i = 0; i < packed.length; i++) {
    const c = i % a.size
    const min = a.min![c]!
    out[i] = min + packed[i]! / 65535 * (a.max![c]! - min)
  }
  return out
}

/** An accessor of indices, each below `below`. */
export function readIndices(geometry: ArrayBuffer, a: VnextAccessor, below: number, field: string): Uint16Array {
  const out = new Uint16Array(geometry, a.at, a.count * a.size)
  for (const index of out) {
    if (index >= below) throw new VnextPackageError(field, 'This figure package names a vertex that is not there')
  }
  return out
}

/** Puts numbers one after another in a geometry file. */
export class GeometryWriter {
  private readonly runs: Uint16Array[] = []
  private length = 0

  private add(data: Uint16Array, entry: Omit<VnextAccessor, 'at' | 'count'>): VnextAccessor {
    const accessor = { at: this.length, count: data.length / entry.size, ...entry }
    this.runs.push(data)
    this.length += data.byteLength
    return accessor
  }

  /** `size` numbers to an entry, each kept to a 65 535th of its component's range. */
  floats(values: ArrayLike<number>, size: number): VnextAccessor {
    const min = Array.from({ length: size }, () => Infinity)
    const max = Array.from({ length: size }, () => -Infinity)
    for (let i = 0; i < values.length; i++) {
      min[i % size] = Math.min(min[i % size]!, values[i]!)
      max[i % size] = Math.max(max[i % size]!, values[i]!)
    }
    const data = new Uint16Array(values.length)
    for (let i = 0; i < data.length; i++) {
      const range = max[i % size]! - min[i % size]!
      data[i] = range === 0 ? 0 : Math.round((values[i]! - min[i % size]!) / range * 65535)
    }
    return this.add(data, { size, type: 'u16', min, max })
  }

  indices(values: ArrayLike<number>, size: number): VnextAccessor {
    for (let i = 0; i < values.length; i++) {
      if (values[i]! > 65535) throw new Error('a mesh has more than 65536 vertices')
    }
    return this.add(Uint16Array.from(values), { size, type: 'index16' })
  }

  /** The whole file, least significant byte first. */
  bytes(): Uint8Array<ArrayBuffer> {
    const out = new Uint8Array(this.length)
    const view = new DataView(out.buffer)
    let at = 0
    for (const run of this.runs) {
      for (const value of run) {
        view.setUint16(at, value, true)
        at += 2
      }
    }
    return out
  }
}
