import type { Anime25DSecondaryDeformationBinding, Anime25DSecondaryDeformationFrame } from '../stage/secondaryDeformation'
import assert from 'node:assert/strict'
import test from 'node:test'
import { bindLimbColumn } from './figureColumns'
import { FigureTurn } from './figureTurn'
import { resolveAnime25DTorsoChestShape } from './torsoDeformation'
import { turnWithTorso } from './torsoTurn'

// A body about x = 500 in a top down to y = 500, as wide as from 320 to 680; her arm on the picture's right hangs behind
// it from 680 out to 780, cut from the same picture along the top's edge.
const profile = { enabled: true, blend: 1, centerX: 500, radiusX: 200, radiusZ: 150, neckDepth: 0.25 }
const turn = (yaw: number) => ({ active: true, yawCosine: Math.cos(yaw), yawSine: Math.sin(yaw) })
const [toward, away] = [turn(-0.45), turn(0.45)]
const sleeve = { name: 'handwear-R', role: 'handwear', x: 640, y: 200, w: 160, h: 500, z: 1 }
const top = { name: 'topwear', role: 'topwear', x: 300, y: 200, w: 400, h: 300, z: 2 }

function painted(width: number, height: number, alpha: (x: number, y: number) => number) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let i = 0; i < width * height; i += 1) pixels[i * 4 + 3] = alpha(i % width, Math.floor(i / width))
  return { width, height, pixels }
}
const cloth = painted(400, 300, (x) => x >= 20 && x < 380 ? 255 : 0)
/** The sleeve from `inner` (canvas x, by height down its box) out to 780. */
const arm = (inner: (y: number) => number, faint = 0) => painted(160, 500, (x, y) => (x < 140 ? x >= inner(y) - 640 ? 255 : faint : 0))

const columns = 16
const rest = new Float32Array(Array.from({ length: (columns + 1) * 26 }, (_, i) => [640 + (i % (columns + 1)) * 10, 200 + Math.floor(i / (columns + 1)) * 20]).flat())
const vertex = (x: number, y: number) => ((y - 200) / 20) * (columns + 1) + (x - 640) / 10
const bind = (art: ReturnType<typeof painted>, over = top) => bindLimbColumn(rest, sleeve, [sleeve, over], (layer = sleeve) => (layer === sleeve ? art : cloth), undefined)!
const chest = resolveAnime25DTorsoChestShape({
  version: 2, enabled: true, source: 'ai-vision', centerX: 500, centerY: 360, radiusX: 180, radiusY: 120, visibleScale: 1, motionScale: 1, frequencyScale: 1, supportScale: 0.2, garmentMotionScale: 1, confidence: 1,
})
/** Where the turn takes a point of a layer. */
function drawn(x: number, y: number, v: number, binding: object, rotation: ReturnType<typeof turn>, torsoChestShape: typeof chest = null, follow: FigureTurn | null = null, torsoProfile = profile): number {
  const frame = { figure: { turn: follow }, neckBottom: 100, chestRegionCenterY: 200, torsoProfile, torsoShellRotation: rotation, torsoShellBlend: 1, torsoChestShape, chestVolumeScale: 1 }
  const point = { x, y }
  turnWithTorso(point, x, y, v, { bodyTurnKeyform: null, ...binding } as unknown as Anime25DSecondaryDeformationBinding, frame as unknown as Anime25DSecondaryDeformationFrame, 1)
  return point.x
}
/** Where it draws a vertex of the sleeve, and where it would without the seam. */
function turned(column: ReturnType<typeof bind>, v: number, rotation = toward, shape: typeof chest = null, follow: FigureTurn | null = null, body = profile): [number, number] {
  const at = (figureColumn: typeof column) => drawn(rest[v * 2]!, rest[v * 2 + 1]!, v, { figureColumn, torsoShellMode: 'sleeve' }, rotation, shape, follow, body)
  return [at(column), at({ ...column, seam: null })]
}
/** Where it draws the garment's edge. */
const garment = (y = 400, shape: typeof chest = null) => drawn(680, y, 0, { torsoShellMode: 'full', topwear: true }, toward, shape)

test('turned toward the viewer, a sleeve that meets the garment edge to edge is drawn in under it, and its outer edge stays', () => {
  const column = bind(arm(() => 680))
  const { seam } = column
  assert.deepEqual([seam!.side, seam!.widest], [1, 100])
  assert.deepEqual([seam!.garment, seam!.arm, seam!.far, seam!.share].map(values => values[vertex(700, 400)]), [680, 680, 780, 1])
  // Its edge is under the garment by a fifth of its width, times the turn's sine.
  assert.ok(Math.abs(turned(column, vertex(680, 400))[0] - (garment() - 0.2 * Math.sin(0.45) * 100)) < 1e-3)
  let [last, moved] = [-Infinity, Infinity]
  for (let x = 680; x <= 780; x += 10) {
    const [at, was] = turned(column, vertex(x, 400))
    assert.ok(at > last && was - at <= moved, `${x}`)
    last = at
    moved = was - at
  }
  assert.ok(Math.abs(moved) < 1e-3, `${moved}`)
})

test('it goes by where the garment is drawn, her chest under it as well', () => {
  const column = bind(arm(() => 680))
  assert.ok(garment(400, chest) < garment(400) - 1, `${garment(400, chest)} ${garment(400)}`)
  for (const y of [240, 320, 400, 480]) assert.ok(Math.abs(turned(column, vertex(680, y), toward, chest)[0] - (garment(y, chest) - 0.2 * Math.sin(0.45) * 100)) < 1e-3, `${y}`)
})

test('in a mesh cell across its inner edge it is drawn in as far as at a vertex on it', () => {
  const column = bind(arm(() => 680))
  const moved = (x: number) => {
    const [at, was] = turned(column, vertex(x, 400))
    return was - at
  }
  for (const reach of [10, 20, 40]) assert.ok(Math.abs((moved(680 - reach) + moved(680 + reach)) / 2 - moved(680)) < 0.15 * moved(680), `${reach}`)
})

test('it comes in with the turn, and says nothing facing front or turned away', () => {
  const column = bind(arm(() => 680))
  for (let v = 0; v < rest.length / 2; v += 1) {
    assert.equal(...turned(column, v, away))
    assert.equal(turned(column, v, { active: false, yawCosine: 1, yawSine: 0 })[0], rest[v * 2])
    const [at, was] = turned(column, v, turn(-0.001))
    assert.ok(Math.abs(at - was) < 0.05)
  }
})

test('a sleeve painted well in under the garment is left as it was', () => {
  const column = bind(arm(() => 650))
  assert.equal(column.seam!.arm[vertex(700, 400)], 650)
  for (let x = 640; x <= 800; x += 10) assert.equal(...turned(column, vertex(x, 400)))
})

test('what is painted faintly under the garment does not count: its solid edge is what is kept under', () => {
  const faint = bind(arm(() => 680, 90))
  const plain = bind(arm(() => 680))
  assert.equal(faint.seam!.arm[vertex(700, 400)], 680)
  // (Its column is read off all that is drawn, so it goes round a little otherwise; its edge is where the other's is.)
  assert.ok(Math.abs(turned(faint, vertex(680, 400))[0] - turned(plain, vertex(680, 400))[0]) < 1e-3)
})

test('an arm that hangs clear of the garment is let go, gradually below where they meet; one that never meets it is left alone', () => {
  const column = bind(arm(y => (y < 100 ? 680 : 690)))
  const share = [200, 280, 340, 400, 600].map(y => column.seam!.share[vertex(700, y)]!)
  assert.deepEqual([share[0], share[1], share[4]], [1, 1, 0])
  assert.ok(share[1]! > share[2]! && share[2]! > share[3]!, `${share}`)
  assert.equal(...turned(column, vertex(690, 600)))
  assert.equal(bind(arm(() => 690)).seam, null)
  assert.equal(bind(arm(() => 680), { ...top, z: 0 }).seam, null)
})

test('a sleeve\'s narrow top is drawn in by its own width there, not by the whole sleeve\'s', () => {
  // (20 across down to 300, then 100.)
  const column = bind(painted(160, 500, (x, y) => (x >= 40 && x < (y < 100 ? 60 : 140) ? 255 : 0)))
  const at = vertex(680, 240)
  assert.equal(column.seam!.far[at], 700)
  assert.ok(Math.abs(turned(column, at)[0] - (garment() - 0.25 * Math.sin(0.45) * 20)) < 1e-3)
})

test('turned quickly through the front, her arm still behind, it stays joined in every frame and does not snap', () => {
  // (A garment that comes out past her sides, where the arm goes by its own column alone.)
  const body = { ...profile, radiusX: 150, radiusZ: 112 }
  const column = bind(arm(() => 680))
  for (const [from, to, frames] of [[-0.45, 0.45, 24], [0.45, -0.45, 24], [-0.45, 0, 12]] as const) {
    const follow = new FigureTurn(360, 700, 600)
    let [parted, last, snap] = [0, Number.NaN, 0]
    for (let k = -60; k < frames + 60; k += 1) {
      const t = Math.max(0, Math.min(1, k / frames))
      const yaw = from + (to - from) * t * t * (3 - 2 * t)
      follow.step(yaw)
      follow.follow(1 / 60, true)
      const [at, was] = turned(column, vertex(680, 400), turn(yaw), null, follow, body)
      const edge = drawn(680, 400, 0, { torsoShellMode: 'full', topwear: true }, turn(yaw), null, follow, body)
      parted = Math.max(parted, was - edge)
      assert.ok(at - edge < 1e-3, `${from} to ${to}, frame ${k}: ${at - edge}`)
      snap = Math.max(snap, Math.abs(at - edge - last) || 0)
      last = at - edge
    }
    assert.ok(parted > 1 && snap < 3, `${from} to ${to}: ${parted}, ${snap}`)
  }
})
