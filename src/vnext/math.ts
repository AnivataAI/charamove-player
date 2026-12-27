// Small vector and affine helpers of the vNext player. An affine is twelve numbers, three rows of four.

export type Vec3 = [number, number, number]
export type Affine = Float64Array

export const DEG = Math.PI / 180

/** 0 at `a`, 1 at `b`, eased at both ends. */
export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)))
  return t * t * (3 - 2 * t)
}

export function clamp(x: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, x))
}

export function mix(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function cross(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}

export function unit(a: Readonly<Vec3>): Vec3 {
  const l = Math.hypot(a[0], a[1], a[2]) || 1
  return [a[0] / l, a[1] / l, a[2] / l]
}

/** `p` turned by `angle` (radians) about the unit axis `k` through `o`. */
export function rotate(p: Readonly<Vec3>, o: Readonly<Vec3>, k: Readonly<Vec3>, angle: number): Vec3 {
  if (!angle) return [p[0], p[1], p[2]]
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const x = p[0] - o[0]
  const y = p[1] - o[1]
  const z = p[2] - o[2]
  const d = (k[0] * x + k[1] * y + k[2] * z) * (1 - c)
  return [
    o[0] + x * c + (k[1] * z - k[2] * y) * s + k[0] * d,
    o[1] + y * c + (k[2] * x - k[0] * z) * s + k[1] * d,
    o[2] + z * c + (k[0] * y - k[1] * x) * s + k[2] * d,
  ]
}

export function identity(): Affine {
  return Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0)
}

/** The turn `rotate` makes, as an affine. */
export function rotation(o: Readonly<Vec3>, k: Readonly<Vec3>, angle: number): Affine {
  const c = Math.cos(angle)
  const s = Math.sin(angle)
  const u = 1 - c
  const x = k[0]
  const y = k[1]
  const z = k[2]
  // Hundreds of these are made a frame: set one by one, which is quicker than Float64Array.of().
  const m = new Float64Array(12)
  m[0] = c + x * x * u
  m[1] = x * y * u - z * s
  m[2] = x * z * u + y * s
  m[3] = o[0] - (m[0] * o[0] + m[1] * o[1] + m[2] * o[2])
  m[4] = y * x * u + z * s
  m[5] = c + y * y * u
  m[6] = y * z * u - x * s
  m[7] = o[1] - (m[4] * o[0] + m[5] * o[1] + m[6] * o[2])
  m[8] = z * x * u - y * s
  m[9] = z * y * u + x * s
  m[10] = c + z * z * u
  m[11] = o[2] - (m[8] * o[0] + m[9] * o[1] + m[10] * o[2])
  return m
}

/** First `b`, then `a`. */
export function compose(a: Affine, b: Affine): Affine {
  const m = new Float64Array(12)
  for (let r = 0; r < 3; r++) {
    const x = a[r * 4]!
    const y = a[r * 4 + 1]!
    const z = a[r * 4 + 2]!
    for (let c = 0; c < 4; c++) m[r * 4 + c] = x * b[c]! + y * b[4 + c]! + z * b[8 + c]!
    m[r * 4 + 3]! += a[r * 4 + 3]!
  }
  return m
}

/** Each turn in order, the first first. */
export function inOrder(...steps: Affine[]): Affine {
  return steps.reduce((done, step) => compose(step, done))
}

export function transform(m: Affine, x: number, y: number, z: number): Vec3 {
  return [
    m[0]! * x + m[1]! * y + m[2]! * z + m[3]!,
    m[4]! * x + m[5]! * y + m[6]! * z + m[7]!,
    m[8]! * x + m[9]! * y + m[10]! * z + m[11]!,
  ]
}

/** Three directions, each a unit apart: how a bone lies. */
export type Frame = [Vec3, Vec3, Vec3]

/** The one turn that takes frame `from` to frame `to`: its axis and angle, so that a part of it can be made too. */
export function turnBetween(from: Frame, to: Frame): { axis: Vec3, angle: number } {
  const m = (r: number, c: number) => from[0][c]! * to[0][r]! + from[1][c]! * to[1][r]! + from[2][c]! * to[2][r]!
  const w: Vec3 = [m(2, 1) - m(1, 2), m(0, 2) - m(2, 0), m(1, 0) - m(0, 1)]
  const l = Math.hypot(...w)
  const angle = Math.atan2(l, m(0, 0) + m(1, 1) + m(2, 2) - 1)
  return { axis: l > 1e-6 ? [w[0] / l, w[1] / l, w[2] / l] : [0, 0, 1], angle: angle < 1e-5 ? 0 : angle }
}

/** `y` on the line through (`xs`, `ys`) at `x`, carried on past both ends; `xs` rise, and where two are the same the first holds. */
export function onLine(xs: readonly number[], ys: readonly number[], x: number): number {
  let i = 1
  while (i < xs.length - 1 && x > xs[i]!) i++
  const span = xs[i]! - xs[i - 1]!
  return span > 0 ? ys[i - 1]! + (ys[i]! - ys[i - 1]!) * (x - xs[i - 1]!) / span : ys[i - 1]!
}
