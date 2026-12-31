// Skin painted with what is worn over it. A picture of a dress goes on where the skin inside its neck does, from the
// edge of the body's own picture down to the cloth. It is one skin to the viewer, so it has to take one light: here the
// place it has in the picture of what is worn is found, from where the two pictures go on into each other.

/** Part of a drawing, straight RGBA, and where in the drawing it is. */
export interface Painted { readonly x: number, readonly y: number, readonly w: number, readonly h: number, readonly texels: Uint8Array }

/** What goes on into its neighbour differs from it by less than this (of 255): a line drawn between two things differs by more. */
const GOES_ON = 14
/** So far apart the two pictures' edges may be, and so many texels to either side a way has to be clear to grow through. */
const GAP = 3
const CLEAR = 2
/** Of skin: how bright its brightest colour is beside the hand's, and how strong its tint is beside that. Cloth in the shade of a collar is darker. */
const BRIGHT = 0.9
const TINT = 0.45
/** It meets the body's own along so many texels at least, and along no less than half the side of a square as large. */
const MEETS = 40

/** 255 where `worn` shows skin that goes on from what `body` shows, a texel each; null if there is none. `tone` is the colour of her hand. */
export function skinOn(worn: Painted, body: Painted, tone: readonly number[]): Uint8Array | null {
  const { w, h, texels } = worn
  const count = w * h
  const own = body.texels
  const goesOn = (a: number, from: Uint8Array, b: number) => Math.abs(texels[a]! - from[b]!) <= GOES_ON && Math.abs(texels[a + 1]! - from[b + 1]!) <= GOES_ON && Math.abs(texels[a + 2]! - from[b + 2]!) <= GOES_ON
  const warm = new Uint8Array(count)
  for (let i = 0, o = 0; i < count; i++, o += 4) {
    if (texels[o + 3]! <= 205) continue
    const r = texels[o]!
    const g = texels[o + 1]!
    const b = texels[o + 2]!
    warm[i] = Number(r > 150 && r >= g && g >= b - 6 && r - b >= 6 && b > 0.5 * r)
  }
  /** Whether the body's own picture, seen no further than GAP from here, is of the colour here. */
  const meetsOwn = (x: number, y: number) => {
    for (let dy = -GAP; dy <= GAP; dy++) {
      const by = y + dy + worn.y - body.y
      if (by < 0 || by >= body.h) continue
      for (let dx = Math.abs(dy) - GAP; dx <= GAP - Math.abs(dy); dx++) {
        const bx = x + dx + worn.x - body.x
        if (bx < 0 || bx >= body.w) continue
        if (x + dx >= 0 && x + dx < w && y + dy >= 0 && y + dy < h && texels[((y + dy) * w + x + dx) * 4 + 3]! > 120) continue
        const o = (by * body.w + bx) * 4
        if (own[o + 3]! > 200 && goesOn((y * w + x) * 4, own, o)) return true
      }
    }
    return false
  }
  const met = new Uint8Array(count)
  const starts: number[] = []
  for (let i = 0; i < count; i++) {
    if (warm[i] && meetsOwn(i % w, Math.floor(i / w))) {
      met[i] = 1
      starts.push(i)
    }
  }
  if (starts.length < MEETS) return null
  const beside = (i: number, way: number) => way === 0 ? (i % w + 1 < w ? i + 1 : -1) : way === 1 ? (i % w > 0 ? i - 1 : -1) : way === 2 ? (i + w < count ? i + w : -1) : i - w
  /** The texels of `from`, and what is up to `times` texels from those within `on`; each in `mark` as `as`. */
  const grown = (from: readonly number[], times: number, on: Uint8Array, mark: Int32Array, as: number) => {
    const all = from.slice()
    for (const i of all) mark[i] = as
    for (let k = 0, begin = 0; k < times && begin < all.length; k++) {
      const end = all.length
      for (; begin < end; begin++) {
        for (let way = 0; way < 4; way++) {
          const j = beside(all[begin]!, way)
          if (j >= 0 && on[j] && mark[j] !== as) {
            mark[j] = as
            all.push(j)
          }
        }
      }
    }
    return all
  }
  // Clear of any line or edge by CLEAR texels.
  const blocked = new Int32Array(count)
  const edges: number[] = []
  for (let i = 0; i < count; i++) {
    if (!warm[i]) continue
    for (let way = 0; way < 4; way++) {
      const j = beside(i, way)
      if (j < 0 || !warm[j] || !goesOn(i * 4, texels, j * 4)) {
        edges.push(i)
        break
      }
    }
  }
  grown(edges, CLEAR, warm, blocked, 1)
  const seen = new Uint8Array(count)
  const mark = new Int32Array(count)
  const found = new Uint8Array(count)
  let some = false
  grown(starts, CLEAR + GAP, warm, new Int32Array(count), 1).forEach((start, n) => {
    if (blocked[start] || seen[start]) return
    const piece = [start]
    seen[start] = 1
    const sum = [0, 0, 0]
    for (let k = 0; k < piece.length; k++) {
      for (let z = 0; z < 3; z++) sum[z]! += texels[piece[k]! * 4 + z]!
      for (let way = 0; way < 4; way++) {
        const j = beside(piece[k]!, way)
        if (j >= 0 && warm[j] && !blocked[j] && !seen[j]) {
          seen[j] = 1
          piece.push(j)
        }
      }
    }
    const whole = grown(piece, CLEAR + GAP, warm, mark, n + 1)
    const meets = whole.reduce((most, i) => most + met[i]!, 0)
    if (meets < Math.max(MEETS, 0.5 * Math.sqrt(piece.length)) || sum[0]! < BRIGHT * tone[0]! * piece.length || 1 - sum[2]! / sum[0]! < TINT * (1 - tone[2]! / tone[0]!)) return
    some = true
    for (const i of whole) found[i] = 255
  })
  return some ? found : null
}
