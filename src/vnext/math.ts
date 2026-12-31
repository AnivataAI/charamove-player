// Small vector and affine helpers of the vNext player. An affine is twelve numbers, three rows of four.

export type Vec3 = [number, number, number]
export type Affine = Float64Array

export const DEG = Math.PI / 180

/** The same turn told as the shorter way round, in what a `whole` one is: 359 degrees one way is one the other. */
export function shorterWay(turn: number, whole = 2 * Math.PI): number {
  return turn - whole * Math.round(turn / whole)
}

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

export function dot(a: Readonly<Vec3>, b: Readonly<Vec3>): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}

/** `a`, and `share` of `b` on. */
export function plus(a: Readonly<Vec3>, b: Readonly<Vec3>, share = 1): Vec3 {
  return [a[0] + b[0] * share, a[1] + b[1] * share, a[2] + b[2] * share]
}

export function minus(a: Readonly<Vec3>, b: Readonly<Vec3>): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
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

/** A turn as a quaternion: x, y, z, w. */
export type Turn = [number, number, number, number]

/** First `b`, then `a`. */
export function turnThen(a: Readonly<Turn>, b: Readonly<Turn>): Turn {
  return [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
  ]
}

/** The turn by `angle` (radians) about the unit axis `k`. */
export function turnAbout(k: Readonly<Vec3>, angle: number): Turn {
  const s = Math.sin(angle / 2)
  return [k[0] * s, k[1] * s, k[2] * s, Math.cos(angle / 2)]
}

export function turnBack(q: Readonly<Turn>): Turn {
  return [-q[0], -q[1], -q[2], q[3]]
}

/** `v` turned by `q`. */
export function turned(q: Readonly<Turn>, v: Readonly<Vec3>): Vec3 {
  const x = 2 * (q[1] * v[2] - q[2] * v[1])
  const y = 2 * (q[2] * v[0] - q[0] * v[2])
  const z = 2 * (q[0] * v[1] - q[1] * v[0])
  return [
    v[0] + q[3] * x + q[1] * z - q[2] * y,
    v[1] + q[3] * y + q[2] * x - q[0] * z,
    v[2] + q[3] * z + q[0] * y - q[1] * x,
  ]
}

/** The shortest turn that takes the unit vector `a` to `b`. */
export function turnFromTo(a: Readonly<Vec3>, b: Readonly<Vec3>): Turn {
  const w = 1 + dot(a, b)
  if (w < 1e-6) return [1, 0, 0, 0]
  const c = cross(a, b)
  const l = Math.hypot(c[0], c[1], c[2], w)
  return [c[0] / l, c[1] / l, c[2] / l, w / l]
}

/** The turn `t` of the way from `a` to `b`. */
export function turnBetweenTurns(a: Readonly<Turn>, b: Readonly<Turn>, t: number): Turn {
  let d = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]
  const sign = d < 0 ? -1 : 1
  d *= sign
  let u = 1 - t
  let v = t
  if (d < 0.9999) {
    const angle = Math.acos(d)
    const s = Math.sin(angle)
    u = Math.sin((1 - t) * angle) / s
    v = Math.sin(t * angle) / s
  }
  v *= sign
  const x = a[0] * u + b[0] * v
  const y = a[1] * u + b[1] * v
  const z = a[2] * u + b[2] * v
  const w = a[3] * u + b[3] * v
  const l = Math.hypot(x, y, z, w)
  return [x / l, y / l, z / l, w / l]
}

/** How far `q` turns, in radians. */
export function turnAngle(q: Readonly<Turn>): number {
  return 2 * Math.acos(Math.min(1, Math.abs(q[3])))
}

/** `q` about `o`, and moved by `by` after, as an affine. */
export function turnAffine([x, y, z, w]: Readonly<Turn>, o: Readonly<Vec3>, by: Readonly<Vec3>): Affine {
  const m = new Float64Array(12)
  m[0] = 1 - 2 * (y * y + z * z)
  m[1] = 2 * (x * y - z * w)
  m[2] = 2 * (x * z + y * w)
  m[4] = 2 * (x * y + z * w)
  m[5] = 1 - 2 * (x * x + z * z)
  m[6] = 2 * (y * z - x * w)
  m[8] = 2 * (x * z - y * w)
  m[9] = 2 * (y * z + x * w)
  m[10] = 1 - 2 * (x * x + y * y)
  for (let r = 0; r < 3; r++) m[r * 4 + 3] = o[r]! + by[r]! - (m[r * 4]! * o[0] + m[r * 4 + 1]! * o[1] + m[r * 4 + 2]! * o[2])
  return m
}
