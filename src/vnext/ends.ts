// Where in the drawing each garment ends, as the package tells it: at every place there how far off the nearest end is
// of the two parts that end nearest. What shows how thick cloth is goes by that, so that it stays on the cloth.

import type { VnextEdge } from './garment'

/** In so many parts of a drawing pixel it is told, and so far. */
const FINE = 16
const FAR = 255 / FINE

/** For each place `part, off, part, off`; parts by their numbers from 1 on, 0 for none. */
export function endsOf(edges: readonly Pick<VnextEdge, 'part' | 'line' | 'far' | 'closed'>[], numberOf: (part: string) => number, width: number, height: number): Uint8Array {
  const parts = [...new Set(edges.map(({ part }) => part))].filter(part => numberOf(part) > 0)
  const all = new Uint8Array(width * height * 4)
  for (let i = 0; i < width * height; i++) all[i * 4 + 1] = all[i * 4 + 3] = 255
  for (const part of parts) {
    const off = new Map<number, number>()
    for (const { line, far, closed } of edges.filter(edge => edge.part === part)) {
      for (let k = 0; k < line.length - (closed ? 0 : 1); k++) {
        const n = (k + 1) % line.length
        // Of what goes round only what was drawn before it.
        if (far?.[k] || far?.[n]) continue
        const [ax, ay] = line[k]!; const [bx, by] = line[n]!
        const [dx, dy] = [bx! - ax!, by! - ay!]
        const size = dx * dx + dy * dy
        for (let y = Math.max(0, Math.floor(Math.min(ay!, by!) - FAR)); y <= Math.min(height - 1, Math.max(ay!, by!) + FAR); y++) {
          for (let x = Math.max(0, Math.floor(Math.min(ax!, bx!) - FAR)); x <= Math.min(width - 1, Math.max(ax!, bx!) + FAR); x++) {
            const along = size > 0 ? Math.min(1, Math.max(0, ((x + 0.5 - ax!) * dx + (y + 0.5 - ay!) * dy) / size)) : 0
            const d = Math.hypot(x + 0.5 - ax! - along * dx, y + 0.5 - ay! - along * dy)
            const at = y * width + x
            if (d < FAR && d < (off.get(at) ?? FAR)) off.set(at, d)
          }
        }
      }
    }
    for (const [at, d] of off) {
      const [o, told, own] = [at * 4, Math.round(d * FINE), numberOf(part)]
      if (told < all[o + 1]!) all.set([own, told, all[o]!, all[o + 1]!], o)
      else if (told < all[o + 3]!) all.set([own, told], o + 2)
    }
  }
  return all
}
