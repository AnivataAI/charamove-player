// How what a package says is read: every value is looked at before anything relies on it.

import type { VnextAccessor, VnextPicture } from './format'

/** Why a package could not be read: `field` names the place. */
export class VnextPackageError extends Error {
  override readonly name = 'VnextPackageError'
  constructor(readonly field: string, message: string) {
    super(`${message} (${field})`)
  }
}

/** No measurement in a package is larger, either way: what is would come out of the arithmetic as no number at all. */
const LARGEST = 1e6

/** Vertices of a surface at most: an index has 16 bits. */
const MOST_VERTICES = 65536

export type Json = Record<string, unknown>

/** An object with fields. */
export function object(value: unknown, field: string): Json {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) throw new VnextPackageError(field, 'This figure package is malformed')
  return value as Json
}

/** A list of so many numbers. */
export function numbers(value: unknown, length: number, field: string): void {
  if (!Array.isArray(value) || value.length !== length || !value.every(n => Number.isFinite(n) && Math.abs(n as number) <= LARGEST)) throw new VnextPackageError(field, `This figure package needs ${length} numbers`)
}

/** Rows of `width` numbers each. */
export function rows(value: unknown, width: number, atLeast: number, field: string): void {
  if (!Array.isArray(value) || value.length < atLeast) throw new VnextPackageError(field, `This figure package needs at least ${atLeast} rows`)
  value.forEach((row, i) => numbers(row, width, `${field}[${i}]`))
}

/** A number above another. */
export function above(value: unknown, least: number, field: string): void {
  if (!((value as number) > least)) throw new VnextPackageError(field, `This figure package needs a number above ${least}`)
}

/** Rows whose first number rises from each to the next. */
export function rising(value: [number, ...number[]][], field: string): void {
  value.forEach((row, i) => i > 0 && above(row[0], value[i - 1]![0], `${field}[${i}]`))
}

/** A file beside the manifest: a plain name, so that a package reaches nothing outside its folder. */
export function fileName(value: unknown, field: string): void {
  if (typeof value !== 'string' || !/^\w[\w.-]*$/.test(value)) throw new VnextPackageError(field, 'This figure package names a file that is not beside it')
}

/** A run of numbers inside a geometry of `bytes`; how many entries it has. */
export function accessor(value: unknown, type: VnextAccessor['type'], size: number, bytes: number, field: string): number {
  const a = object(value, field)
  if (a.type !== type) throw new VnextPackageError(`${field}.type`, 'This figure package is malformed')
  const whole = (n: unknown) => typeof n === 'number' && Number.isInteger(n) && n >= 0
  if (!whole(a.at) || !whole(a.count) || a.size !== size || (a.at as number) % 2 !== 0) throw new VnextPackageError(field, 'This figure package is malformed')
  if ((a.at as number) + (a.count as number) * size * 2 > bytes) throw new VnextPackageError(field, 'This figure package points past the end of its geometry')
  if (type === 'u16') {
    if ((a.count as number) > MOST_VERTICES) throw new VnextPackageError(field, `This figure package has a surface of more than ${MOST_VERTICES} vertices`)
    numbers(a.min, size, `${field}.min`)
    numbers(a.max, size, `${field}.max`)
    if ((a.min as number[]).some((low, c) => low > (a.max as number[])[c]!)) throw new VnextPackageError(field, 'This figure package has a range that runs backwards')
  }
  return a.count as number
}

/** A picture inside the atlas. */
export function picture(value: unknown, atlas: Json, field: string): void {
  const p = object(value, field)
  numbers([p.x, p.y, p.w, p.h, p.u, p.v], 6, field)
  const { w, h, u, v } = p as unknown as VnextPicture
  if (w < 1 || h < 1 || u < 0 || v < 0 || u + w > (atlas.width as number) || v + h > (atlas.height as number)) throw new VnextPackageError(field, 'This figure package has a picture outside its atlas')
}
