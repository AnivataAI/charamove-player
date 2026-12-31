// A lock of hair that hangs before the shoulder was drawn over whatever is there. Its depth in the package is told from
// the body, and what is worn on that may lie nearer: it would come out through the lock in patches.

/** What a lock was drawn over, or under: where each vertex was drawn, x and y of three, and where it is as drawn, z of three. */
export interface Beside { drawn: ArrayLike<number>, points: ArrayLike<number>, triangles: ArrayLike<number> }

/** How finely that is read, in drawing pixels; and how far apart a lock and what it lies on are. */
const CELL = 4
const CLEAR = 3
/** How far off one place that has to come nearer already tells, in drawing pixels: a lock lies over a collar in one sweep, and has no waves of its own when it is seen from aside. Before an ornament it goes back in less. */
const SWEEP = 75
const DIP = 45

/**
 * How much nearer each vertex of a ribbon of `rows` by `columns`, drawn at `drawn` and as deep as `points`, has to be to
 * lie before all of `under` where it was drawn; null if it does. It comes before nothing of `over` that it was behind.
 */
export function liftOver(drawn: ArrayLike<number>, points: ArrayLike<number>, rows: number, columns: number, under: readonly Beside[], over: readonly Beside[]): Float32Array | null {
  const count = rows * columns
  let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity]
  for (let o = 0; o < count * 3; o += 3) {
    left = Math.min(left, drawn[o]!)
    right = Math.max(right, drawn[o]!)
    top = Math.min(top, drawn[o + 1]!)
    bottom = Math.max(bottom, drawn[o + 1]!)
  }
  const across = Math.ceil((right - left) / CELL) + 1
  const down = Math.ceil((bottom - top) / CELL) + 1
  /** The z of the nearest of what is there in each cell of the lock's box. */
  const read = (what: readonly Beside[]) => {
    const cells = new Float32Array(across * down).fill(-Infinity)
    for (const { drawn: at, points: p, triangles } of what) {
      for (let t = 0; t < triangles.length; t += 3) {
        const [a, b, c] = [triangles[t]! * 3, triangles[t + 1]! * 3, triangles[t + 2]! * 3]
        const [ax, ay] = [(at[a]! - left) / CELL, (at[a + 1]! - top) / CELL]
        const [bx, by] = [(at[b]! - left) / CELL - ax, (at[b + 1]! - top) / CELL - ay]
        const [cx, cy] = [(at[c]! - left) / CELL - ax, (at[c + 1]! - top) / CELL - ay]
        const whole = bx * cy - cx * by
        if (whole === 0) continue
        const lastY = Math.min(down - 1, ay + Math.max(0, by, cy))
        const lastX = Math.min(across - 1, ax + Math.max(0, bx, cx))
        for (let y = Math.max(0, Math.ceil(ay + Math.min(0, by, cy))); y <= lastY; y++) {
          for (let x = Math.max(0, Math.ceil(ax + Math.min(0, bx, cx))); x <= lastX; x++) {
            const u = ((x - ax) * cy - cx * (y - ay)) / whole
            const v = (bx * (y - ay) - (x - ax) * by) / whole
            if (u < 0 || v < 0 || u + v > 1) continue
            const z = p[a + 2]! + (p[b + 2]! - p[a + 2]!) * u + (p[c + 2]! - p[a + 2]!) * v
            if (z > cells[y * across + x]!) cells[y * across + x] = z
          }
        }
      }
    }
    return cells
  }
  const beneath = read(under)
  const before = read(over)
  const need = new Float32Array(count)
  const room = new Float32Array(count)
  const place = (v: number) => [(drawn[v * 3]! - left) / CELL, (drawn[v * 3 + 1]! - top) / CELL] as const
  for (let v = 0; v < count; v++) {
    // As far round it as its neighbours: between two of them the ribbon is straight.
    const row = Math.floor(v / columns)
    const beside = [v % columns > 0 ? v - 1 : v, v % columns < columns - 1 ? v + 1 : v, row > 0 ? v - columns : v, row < rows - 1 ? v + columns : v].map(place)
    const [x0, x1] = [Math.min(...beside.map(q => q[0])), Math.max(...beside.map(q => q[0]))]
    const [y0, y1] = [Math.min(...beside.map(q => q[1])), Math.max(...beside.map(q => q[1]))]
    const z = points[v * 3 + 2]!
    let least = -Infinity
    let most = Infinity
    for (let y = Math.floor(y0); y <= Math.min(down - 1, Math.ceil(y1)); y++) {
      for (let x = Math.floor(x0); x <= Math.min(across - 1, Math.ceil(x1)); x++) {
        least = Math.max(least, beneath[y * across + x]!)
        const over = before[y * across + x]!
        if (over > z) most = Math.min(most, over)
      }
    }
    need[v] = Math.max(0, least + CLEAR - z)
    room[v] = Math.min(FAR, Math.max(0, most - CLEAR - z))
  }
  if (!need.some(v => v > 0)) return null
  const lift = swept(drawn, need, columns, SWEEP)
  const least = swept(drawn, room.map(v => -v), columns, DIP)
  return lift.map((v, i) => Math.min(v, -least[i]!))
}

/** More than anything is lifted by. */
const FAR = 1000

/** Numbers to a vertex made smooth over `reach` along the ribbon, and nowhere less than they were: the mean of what is the greatest round each. */
function swept(drawn: ArrayLike<number>, of: Float32Array, columns: number, reach: number): Float32Array {
  const near = Array.from(of, (_, v) => {
    const found: [number, number][] = []
    for (let u = v % columns; u < of.length; u += columns) {
      const far = Math.hypot(drawn[u * 3]! - drawn[v * 3]!, drawn[u * 3 + 1]! - drawn[v * 3 + 1]!) / reach
      if (far < 1) found.push([u, (1 - far * far) ** 2])
    }
    return found
  })
  const most = of.map((_, v) => Math.max(...near[v]!.map(([u]) => of[u]!)))
  return of.map((_, v) => near[v]!.reduce((sum, [u, w]) => sum + w * most[u]!, 0) / near[v]!.reduce((sum, [, w]) => sum + w, 0))
}
