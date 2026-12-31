// What a surface that moves on the processor needs each frame: its normals, and how far it faces the light it was drawn in.

import type { Vec3 } from './math'

/** Where the drawing's light comes from. */
export const LIGHT = [-0.38, 0.52, 0.765] as const

/** Each vertex's normal, the length of its triangles' areas, into `out`, three numbers each. */
export function normals(points: Float32Array, triangles: Uint16Array, out: Float32Array): void {
  out.fill(0)
  for (let i = 0; i < triangles.length; i += 3) {
    const a = triangles[i]! * 3
    const b = triangles[i + 1]! * 3
    const c = triangles[i + 2]! * 3
    const ax = points[a]!
    const ay = points[a + 1]!
    const az = points[a + 2]!
    const ux = points[b]! - ax
    const uy = points[b + 1]! - ay
    const uz = points[b + 2]! - az
    const vx = points[c]! - ax
    const vy = points[c + 1]! - ay
    const vz = points[c + 2]! - az
    const x = uy * vz - uz * vy
    const y = uz * vx - ux * vz
    const z = ux * vy - uy * vx
    out[a]! += x
    out[a + 1]! += y
    out[a + 2]! += z
    out[b]! += x
    out[b + 1]! += y
    out[b + 2]! += z
    out[c]! += x
    out[c + 1]! += y
    out[c + 2]! += z
  }
}

/** Which vertices each has beside it: from where on in `of`, and which. */
export interface Beside { from: Uint32Array, of: Uint16Array }
export function besides(count: number, triangles: Uint16Array): Beside {
  const sets = Array.from({ length: count }, () => new Set<number>())
  for (let i = 0; i < triangles.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      sets[triangles[i + k]!]!.add(triangles[i + (k + 1) % 3]!)
      sets[triangles[i + (k + 1) % 3]!]!.add(triangles[i + k]!)
    }
  }
  const from = new Uint32Array(count + 1)
  sets.forEach((set, v) => { from[v + 1] = from[v]! + set.size })
  return { from, of: Uint16Array.from(sets.flatMap(set => [...set].sort((a, b) => a - b))) }
}

/** Evens normals out with those beside them, `times` over, each time half and half; they come out as long as one. The edge of a plain shade would show each small triangle else. */
export function evenNormals(normal: Float32Array, { from, of }: Beside, times: number): void {
  const count = from.length - 1
  const next = new Float32Array(normal.length)
  for (let round = 0; round <= times; round++) {
    for (let v = 0, o = 0; v < count; v++, o += 3) {
      const l = Math.sqrt(normal[o]! * normal[o]! + normal[o + 1]! * normal[o + 1]! + normal[o + 2]! * normal[o + 2]!) || 1
      normal[o]! /= l
      normal[o + 1]! /= l
      normal[o + 2]! /= l
    }
    if (round === times) return
    for (let v = 0, o = 0; v < count; v++, o += 3) {
      let [x, y, z] = [0, 0, 0]
      for (let i = from[v]!; i < from[v + 1]!; i++) {
        const b = of[i]! * 3
        x += normal[b]!
        y += normal[b + 1]!
        z += normal[b + 2]!
      }
      const all = from[v + 1]! - from[v]! || 1
      next[o] = normal[o]! + x / all
      next[o + 1] = normal[o + 1]! + y / all
      next[o + 2] = normal[o + 2]! + z / all
    }
    normal.set(next)
  }
}

/** Where the light comes from for a figure that has turned by `whole`, a cosine and sine, as it was before it turned. */
export function lightOn([c, s]: readonly [number, number], from: Readonly<Vec3> = LIGHT): Readonly<Vec3> {
  return [from[0] * c - from[2] * s, from[1], from[0] * s + from[2] * c]
}

/** How far each vertex faces the light, −1…1, from normals(); `facing` is −1 for a mesh wound inside out. */
export function facingLight(normal: Float32Array, facing: number, out: Float32Array, light: Readonly<Vec3> = LIGHT): void {
  const [lx, ly, lz] = light
  for (let v = 0, i = 0; v < out.length; v++, i += 3) {
    const x = normal[i]!
    const y = normal[i + 1]!
    const z = normal[i + 2]!
    out[v] = facing * (x * lx + y * ly + z * lz) / (Math.sqrt(x * x + y * y + z * z) || 1)
  }
}

/** Moves every vertex out along its normal. */
export function inflate(points: Float32Array, normal: Float32Array, by: number): void {
  for (let i = 0; i < points.length; i += 3) {
    const x = normal[i]!
    const y = normal[i + 1]!
    const z = normal[i + 2]!
    const l = Math.sqrt(x * x + y * y + z * z) || 1
    points[i]! += x / l * by
    points[i + 1]! += y / l * by
    points[i + 2]! += z / l * by
  }
}
