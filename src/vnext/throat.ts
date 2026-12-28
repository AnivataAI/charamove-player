// The neck under a painted head, whose chin lifts further off it than the figure's own: more of it is seen than was drawn.

import type { VnextSurface } from './load'

/** How many times as high the neck goes above the chin. */
const RAISED = 2.4
/** How far back that part of it leans, to a unit up, so that it stays inside the head (relief.ts keeps it behind the face). */
const LEAN = 0.35
/** How much wider it gets toward the jaw, and how far above the chin it is that wide, in widths of the neck. */
const WIDER = 0.26
const WIDEST_AT = 1.1
/** Above that it is not to come out behind an ear, and gets narrower: by this much, as far again above the chin. */
const NARROWER = 3
const NARROWEST = 0.4

/**
 * The body's vertices with the neck gone on up behind the jaw. Its sides go straight on from where they are at the chin
 * and then out toward the jaw; how the drawing's own went there, along the cheeks and the hair, tells nothing of it.
 */
export function raisedNeck({ positions, drawn }: Pick<VnextSurface, 'positions' | 'drawn'>, chin: number): Float32Array {
  const raised = positions.slice()
  const rowOf = (o: number) => Math.round(drawn[o + 1]!)
  const rows = new Map<number, [number, number]>()
  for (let o = 0; o < raised.length; o += 3) {
    const row = rows.get(rowOf(o))
    if (row) [row[0], row[1]] = [Math.min(row[0], raised[o]!), Math.max(row[1], raised[o]!)]
    else rows.set(rowOf(o), [raised[o]!, raised[o]!])
  }
  const above = Array.from({ length: raised.length / 3 }, (_, v) => v * 3).filter(o => raised[o + 1]! > -chin)
  if (above.length === 0) return raised
  // The row at the chin: the lowest of those above it.
  const [left, right] = rows.get(above.reduce((most, o) => Math.max(most, rowOf(o)), -Infinity))!
  const width = right - left
  // No deeper than it is anywhere: what hangs behind the figure stays behind it (relief.ts).
  const deepest = above.reduce((least, o) => Math.min(least, raised[o + 2]!), Infinity)
  for (const o of above) {
    const up = (raised[o + 1]! + chin) * RAISED
    const [from, to] = rows.get(rowOf(o))!
    const t = up / (WIDEST_AT * width || 1)
    const wide = t < 1 ? 1 + WIDER * t * t : Math.max(NARROWEST, 1 + WIDER - NARROWER * (t - 1) ** 2)
    if (to > from) raised[o] = (left + right) / 2 + ((raised[o]! - from) / (to - from) - 0.5) * width * wide
    raised[o + 1] = up - chin
    raised[o + 2] = Math.max(deepest, raised[o + 2]! - up * LEAN)
  }
  return raised
}
