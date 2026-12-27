// What a surface that moves on the processor needs each frame: its normals, and how far it faces the light it was drawn in.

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

/** Where the light comes from for a figure that has turned by `whole`, a cosine and sine, as it was before it turned. */
export function lightOn([c, s]: readonly [number, number]): readonly [number, number, number] {
  return [LIGHT[0] * c - LIGHT[2] * s, LIGHT[1], LIGHT[0] * s + LIGHT[2] * c]
}

/** How far each vertex faces the light, −1…1, from normals(); `facing` is −1 for a mesh wound inside out. */
export function facingLight(normal: Float32Array, facing: number, out: Float32Array, light: readonly [number, number, number] = LIGHT): void {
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
