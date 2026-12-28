// What a surface with a picture of its own looks like in the drawing: such a picture is not cut from it, so the surface
// is laid out as the viewer sees it at rest. And what the drawing has of it besides, which such a surface does not cover.

import type { VnextManifest } from '../src/vnext/format'
import type { VnextSurface } from '../src/vnext/load'
import type { Pixels } from './vnext-align'

type Drawing = VnextManifest['drawing']

/** Alpha from which a texel is there. */
const THERE = 40
/** What hung together with a thing taken out of a layer and is no more than this share of it is a scrap of that thing. */
const SCRAP = 0.15

/** Where each vertex is seen in the drawing, x and y, a pixel's middle at whole numbers. */
export function seenAt(positions: ArrayLike<number>, { center: [cx, cy], distance, offsetX }: Drawing): Float32Array {
  const seen = new Float32Array(positions.length / 3 * 2)
  for (let v = 0; v < seen.length / 2; v++) {
    const near = distance / (distance - positions[v * 3 + 2]!)
    seen[v * 2] = (positions[v * 3]! - cx) * near + cx - offsetX
    seen[v * 2 + 1] = (-positions[v * 3 + 1]! - cy) * near + cy
  }
  return seen
}

/** The rectangle of the drawing they are in, left, top, right, bottom, a pixel's edges at whole numbers. */
export function boxAbout(seen: Float32Array): [number, number, number, number] {
  const box: [number, number, number, number] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let i = 0; i < seen.length; i++) {
    box[i % 2] = Math.min(box[i % 2]!, Math.floor(seen[i]! + 0.5))
    box[i % 2 + 2] = Math.max(box[i % 2 + 2]!, Math.ceil(seen[i]! + 0.5))
  }
  return box
}

/** The part of the drawing in `box` as a surface shows it, `fine` texels to a drawing pixel: of what lies one before the other the nearest. */
export function asDrawn({ part, positions, drawn, triangles }: VnextSurface, drawing: Drawing, atlas: Pixels, [left, top, right, bottom]: readonly number[], fine: number): Pixels {
  const [width, height] = [Math.round((right! - left!) * fine), Math.round((bottom! - top!) * fine)]
  const shown: Pixels = { width, height, rgba: new Uint8Array(width * height * 4) }
  const depth = new Float32Array(width * height).fill(-Infinity)
  const seen = seenAt(positions, drawing)
  const picture = part.picture!
  const texel = part.ornament!.fine
  for (let t = 0; t < triangles.length; t += 3) {
    const corners = [triangles[t]!, triangles[t + 1]!, triangles[t + 2]!]
    const [ax, ay, bx, by, qx, qy] = corners.flatMap(v => [(seen[v * 2]! + 0.5 - left!) * fine, (seen[v * 2 + 1]! + 0.5 - top!) * fine]) as [number, number, number, number, number, number]
    const area = (bx - ax) * (qy - ay) - (qx - ax) * (by - ay)
    if (Math.abs(area) < 1e-9) continue
    for (let y = Math.max(0, Math.floor(Math.min(ay, by, qy))); y < Math.min(height, Math.max(ay, by, qy)); y++) {
      for (let x = Math.max(0, Math.floor(Math.min(ax, bx, qx))); x < Math.min(width, Math.max(ax, bx, qx)); x++) {
        const [px, py] = [x + 0.5, y + 0.5]
        const second = ((px - ax) * (qy - ay) - (qx - ax) * (py - ay)) / area
        const third = ((bx - ax) * (py - ay) - (px - ax) * (by - ay)) / area
        const shares = [1 - second - third, second, third]
        if (shares.some(share => share < 0)) continue
        const mean = (of: ArrayLike<number>, stride: number, c: number) => shares.reduce((sum, share, k) => sum + share * of[corners[k]! * stride + c]!, 0)
        const at = y * width + x
        const z = mean(positions, 3, 2)
        if (z <= depth[at]!) continue
        const u = Math.min(picture.w - 1, Math.max(0, Math.floor((mean(drawn, 3, 0) + 0.5 - picture.x) * texel)))
        const v = Math.min(picture.h - 1, Math.max(0, Math.floor((mean(drawn, 3, 1) + 0.5 - picture.y) * texel)))
        const from = ((picture.v + v) * atlas.width + picture.u + u) * 4
        if (atlas.rgba[from + 3]! < THERE) continue
        depth[at] = z
        shown.rgba.set(atlas.rgba.subarray(from, from + 4), at * 4)
      }
    }
  }
  return shown
}

/**
 * The scraps a thing leaves in its layer of the head, a rectangle of the atlas, where it was taken out of it: `gone` are
 * its texels, clear by now. They are pieces that touched it and are small beside it, its shadow or the edge of what it was
 * painted with; what never touched it, or is as large, is another thing.
 */
export function scraps({ rgba, width }: Pixels, { left, top, width: across, height: down }: { left: number, top: number, width: number, height: number }, gone: ReadonlySet<number>): number[] {
  const known = new Set<number>()
  const about = (at: number) => {
    const [x, y] = [at / 4 % width - left, Math.floor(at / 4 / width) - top]
    return [[-1, 0], [1, 0], [0, -1], [0, 1]].filter(([dx, dy]) => x + dx! >= 0 && x + dx! < across && y + dy! >= 0 && y + dy! < down).map(([dx, dy]) => at + (dx! + dy! * width) * 4)
  }
  return [...gone].flatMap(about).flatMap((from) => {
    const piece: number[] = []
    const take = (at: number) => {
      if (rgba[at + 3]! === 0 || known.has(at)) return
      known.add(at)
      piece.push(at)
    }
    take(from)
    for (const at of piece) about(at).forEach(take)
    return piece.length <= gone.size * SCRAP ? piece : []
  })
}
