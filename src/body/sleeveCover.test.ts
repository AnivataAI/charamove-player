import type { Anime25DSecondaryDeformationBinding, Anime25DSecondaryDeformationFrame } from '../stage/secondaryDeformation'
import assert from 'node:assert/strict'
import test from 'node:test'
import { bindLimbColumn } from './figureColumns'
import { anime25DTorsoShellOffsetX } from './torsoDeformation'
import { turnWithTorso } from './torsoTurn'

// A body about x = 500 in an open cardigan down to y = 500, a shirt between its panels down to y = 300; her arm on the
// picture's right hangs behind it all, its sleeve painted in under the panel (600 to 680) from 620 out to 760.
const profile = { enabled: true, blend: 1, centerX: 500, radiusX: 200, radiusZ: 150, neckDepth: 0.25 }
const away = { active: true, yawCosine: Math.cos(0.45), yawSine: Math.sin(0.45) }
const toward = { active: true, yawCosine: Math.cos(0.45), yawSine: -Math.sin(0.45) }
const sleeve = { name: 'handwear-R', role: 'handwear', x: 610, y: 200, w: 160, h: 500, z: 1 }
const cardigan = { name: 'topwear', role: 'topwear', x: 300, y: 200, w: 400, h: 300, z: 2 }

function painted(width: number, height: number, drawn: (x: number, y: number) => boolean) {
  const pixels = new Uint8ClampedArray(width * height * 4)
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (drawn(x, y)) pixels[(y * width + x) * 4 + 3] = 255
    }
  }
  return { width, height, pixels }
}
const sleeveArt = painted(160, 500, (x) => x >= 10 && x < 150)
const open = painted(400, 300, (x, y) => (x >= 20 && x < 100) || (x >= 300 && x < 380) || (y < 100 && x >= 100 && x < 300))
const closed = painted(400, 300, (x) => x >= 20 && x < 380)

const columns = 16
const rows = 25
const rest = new Float32Array(Array.from({ length: (columns + 1) * (rows + 1) }, (_, i) => [610 + (i % (columns + 1)) * 10, 200 + Math.floor(i / (columns + 1)) * 20]).flat())
function bind(garment: ReturnType<typeof painted> | null, over = cardigan, arm = sleeveArt) {
  return bindLimbColumn(rest, sleeve, [sleeve, over], (layer = sleeve) => (layer === sleeve ? arm : garment), undefined)!
}
/** Where the turn draws a vertex, and where it would without the garment's say. */
function turned(column: ReturnType<typeof bind>, vertex: number, rotation = away): [number, number] {
  const frame = { figure: { turn: null }, neckBottom: 100, chestRegionCenterY: 200, torsoProfile: profile, torsoShellRotation: rotation, torsoShellBlend: 1 } as unknown as Anime25DSecondaryDeformationFrame
  const at = (figureColumn: typeof column) => {
    const point = { x: rest[vertex * 2]!, y: rest[vertex * 2 + 1]! }
    turnWithTorso(point, point.x, point.y, vertex, { figureColumn, torsoShellMode: 'sleeve', bodyTurnKeyform: null } as unknown as Anime25DSecondaryDeformationBinding, frame, 1)
    return point.x
  }
  return [at(column), at({ ...column, cover: null })]
}
const vertex = (x: number, y: number) => ((y - 200) / 20) * (columns + 1) + (x - 610) / 10
const panel = (x: number, rotation = away) => x + anime25DTorsoShellOffsetX(x, profile, rotation, 1, 1)

test('turned away, a sleeve painted in under an open panel stays under it, and what shows of it is where it was', () => {
  const column = bind(open)
  assert.equal(column.cover!.side, 1)
  assert.deepEqual([column.cover!.inner, column.cover!.outer, column.cover!.arm, column.cover!.share].map(values => values[vertex(650, 400)]), [600, 680, 620, 1])
  // Its inner edge came out past the panel's front edge, and now does not.
  const [now, before] = turned(column, vertex(620, 400))
  assert.ok(before < panel(600) - 1, `${before} against ${panel(600)}`)
  // (By an eighth of the panel's width, near enough: it was drawn a quarter of it in.)
  assert.ok(Math.abs(now - (panel(600) + 0.12 * (panel(680) - panel(600)))) < 1e-3, `${now} against ${panel(600)}`)
  // Drawn in over the panel's width alone, in order, and not at all outside it.
  let last = -Infinity
  for (let x = 620; x <= 760; x += 10) {
    const [at, was] = turned(column, vertex(x, 400))
    assert.ok(at > last, `${x}`)
    last = at
    if (was >= panel(680)) assert.equal(at, was)
    else assert.ok(at >= was)
  }
  assert.equal(turned(column, vertex(750, 400))[0], turned(column, vertex(750, 400))[1])
})

test('it says nothing on the side turned toward the viewer, facing front, or down where nothing covers the arm', () => {
  const column = bind(open)
  for (let v = 0; v < rest.length / 2; v += 1) assert.equal(...turned(column, v, toward))
  for (let v = 0; v < rest.length / 2; v += 1) assert.equal(turned(column, v, { active: false, yawCosine: 1, yawSine: 0 })[0], rest[v * 2])
  // It lets go gradually below the panel's hem.
  const share = [480, 520, 540, 700].map(y => column.cover!.share[vertex(650, y)]!)
  assert.equal(share[0], 1)
  assert.ok(share[1]! < 1 && share[1]! > share[2]! && share[2]! > 0, `${share}`)
  assert.equal(share[3], 0)
  assert.equal(...turned(column, vertex(620, 700)))
})

test('a garment closed across the body, one behind the arm, or none that can be read leaves the arm as it was', () => {
  const column = bind(closed)
  for (let v = 0; v < rest.length / 2; v += 1) assert.equal(...turned(column, v))
  assert.equal(bind(null).cover, null)
  assert.equal(bind(painted(400, 300, () => false)).cover, null)
  assert.equal(bind(open, { ...cardigan, name: 'topwear-lining' }).cover, null)
  assert.equal(bind(open, { ...cardigan, z: 0 }).cover, null)
})

test('an arm drawn out past the panel is left where it is there, and comes back under it with no step', () => {
  // A cardigan set further out (640 to 700), and the arm under it from 650 but for a hand across the opening, from 610, at 400 to 440.
  const wide = { ...cardigan, x: 300 }
  const set = painted(400, 300, (x, y) => (x >= 340 && x < 400) || (y < 100 && x < 340))
  const across = painted(160, 500, (x, y) => x < 150 && x >= (y >= 200 && y < 240 ? 0 : 40))
  const column = bind(set, wide, across)
  for (let x = 610; x <= 770; x += 10) assert.equal(...turned(column, vertex(x, 420)))
  assert.equal(column.cover!.share[vertex(650, 300)], 1)
  const shares = Array.from({ length: 26 }, (_, r) => column.cover!.share[r * 17]!)
  // (Two rows and a little of its reading to a row of this mesh.)
  for (let r = 1; r < shares.length; r += 1) assert.ok(Math.abs(shares[r]! - shares[r - 1]!) <= 2 / 6 + 1e-6, `${shares}`)
  // A strip of cloth over the middle of the arm is no panel it hides under.
  const strip = bind(painted(400, 300, (x) => x >= 340 && x < 344))
  for (let v = 0; v < rest.length / 2; v += 1) assert.equal(...turned(strip, v))
})

test('the arm goes by its own lag in a turn, the garment over it by the trunk\'s', () => {
  const column = bind(open)
  const at = vertex(620, 400)
  const lagged = (arm: number, trunk: number) => {
    const frame = { figure: { turn: { active: true, armLag: () => arm, trunkLag: () => trunk, legLag: 0 } }, neckBottom: 100, chestRegionCenterY: 200, torsoProfile: profile, torsoShellRotation: away, torsoShellBlend: 1 } as unknown as Anime25DSecondaryDeformationFrame
    const point = { x: 620, y: 400 }
    turnWithTorso(point, 620, 400, at, { figureColumn: column, torsoShellMode: 'sleeve', bodyTurnKeyform: null } as unknown as Anime25DSecondaryDeformationBinding, frame, 1)
    return point.x
  }
  // Drawn in under the panel, its edge is the panel's to say: where the trunk has it, however far ahead of it or behind the arm is.
  const under = (lag: number) => {
    const yaw = 0.45 + lag
    const rotation = { active: true, yawCosine: Math.cos(yaw), yawSine: Math.sin(yaw) }
    return panel(600, rotation) + 0.12 * (panel(680, rotation) - panel(600, rotation))
  }
  assert.ok(Math.abs(lagged(0, 0) - under(0)) < 1e-3)
  assert.ok(Math.abs(lagged(0.1, 0) - under(0)) < 1e-3, `${lagged(0.1, 0)} against ${under(0)}`)
  assert.ok(Math.abs(lagged(-0.1, 0) - under(0)) < 1e-3)
  assert.ok(Math.abs(lagged(0, -0.05) - under(-0.05)) < 1e-3, `${lagged(0, -0.05)} against ${under(-0.05)}`)
})
