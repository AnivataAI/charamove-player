import type { Anime25DPlaybackDocument, Anime25DPlaybackLayer } from '../src/package/types'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { deflateSync } from 'node:zlib'
import { madeFigure } from '../src/vnext/figure.test-support'
import { readVnextHandManifest, readVnextManifest } from '../src/vnext/format'
import { headLayers, layersBehind, readVnextHeadManifest } from '../src/vnext/head'
import { Lens } from '../src/vnext/lens'
import { readHandMesh, readSurfaces } from '../src/vnext/load'
import { paintedHead } from './vnext-align'
import { headAlone } from './vnext-headatlas'
import { expressionEyesWithEye, featuresOverFace, leadsOf, partAtWaist, readPng } from './vnext-pack'

const SCRIPT = fileURLToPath(new URL('vnext-pack.ts', import.meta.url))
function pack(...args: string[]) {
  return spawnSync(process.execPath, ['--import', 'tsx', SCRIPT, ...args], { encoding: 'utf8' })
}
function read(path: string): ArrayBuffer {
  return Uint8Array.from(readFileSync(path)).buffer
}

/** The pipeline's scene.bin, a run at a time. */
class Bin {
  private readonly runs: Buffer[] = []
  length = 0
  add(data: Float32Array | Uint32Array | Uint8Array): number {
    const at = this.length
    const padded = Buffer.alloc(Math.ceil(data.byteLength / 4) * 4)
    padded.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength))
    this.runs.push(padded)
    this.length += padded.length
    return at
  }

  bytes = () => Buffer.concat(this.runs)
}

/** A trunk's skin, two arms of one ring and a bit, the hand and a palm on it, with a picture that is bloody at one texel. */
function writeScene(dir: string): void {
  const bin = new Bin()
  // 12 by 10 texels, clear but for 7 by 5 of them from (3, 2).
  const rgba = Uint8Array.from({ length: 480 }, (_, i) => {
    const [x, y] = [(i >> 2) % 12, Math.floor((i >> 2) / 12)]
    return i % 4 === 3 ? (x >= 3 && x < 10 && y >= 2 && y < 7 ? 255 : 0) : 10 * x + y
  })
  const bloody = Uint8Array.from({ length: 360 }, (_, i) => rgba[Math.floor(i / 3) * 4 + i % 3]!)
  bloody[(4 * 12 + 4) * 3] = 200
  const tex = { x: 500, y: 300, w: 12, h: 10, a: bin.add(rgba), b: bin.add(bloody) }
  const mesh = (count: number, stride: number, at: (v: number, c: number) => number) => ({
    nv: count,
    nt: 1,
    v: bin.add(Float32Array.from({ length: count * stride }, (_, i) => at(Math.floor(i / stride), i % stride))),
    t: bin.add(Uint32Array.of(0, 1, 2)),
    tex,
  })
  // Of a sleeve that is cloth all the way round, larger than its own picture and clear at the edges like it.
  const grown = (dx: number) => ({ ...tex, x: 500 - dx, w: 12, h: 10 })
  const along = (from: number) => Array.from({ length: 1024 }, (_, x) => from + x / 8)
  const ofHand = (v: number, c: number) => c < 3 ? v * 10 + c : 0
  const parts = [
    { key: 'skin', kind: 'trunk', cls: 1, neck: [[204, 480, 620], [230, 470, 630]], ...mesh(3, 6, (v, c) => v * 100 + c) },
    ...[0, 1].flatMap(side => [
      { key: `arm${side}`, kind: `arm${side}`, cls: 1, ...(side === 0 && { under: along(400), over: null }), ...(side === 1 && { under: along(400), over: along(300) }), ...mesh(112, 30, (v, c) => c === 28 ? v : c) },
      { key: `hand${side}`, kind: `arm${side}`, cls: 7, hand: 1, ...mesh(5, 30, ofHand), tex: null },
    ]),
    { key: 'sleeve1', kind: 'arm1', cls: 4, order: 3, ring: 1, round: 1, plain: tex, back: grown(20), up: grown(30), lining: [9, 8, 7], near: along(500), far: along(520), ...mesh(112, 30, (v, c) => c === 28 ? v : c) },
    { key: 'palm0', kind: 'arm0', cls: 3, order: 2, palm: 1, ...mesh(3, 30, (v, c) => c < 3 ? ofHand(4 - v, c) : c) },
    { key: 'end', kind: 'strip', cls: 3, on: 'arm1', nr: 4, nc: 2, line: [0, 1, 2, 3].map(r => [50, 100 + r * 10, 5]), ...mesh(8, 4, (v, c) => [50 + (v % 2 ? 3 : -3), 100 + Math.floor(v / 2) * 10, 0, 1][c]!) },
  ]
  const arm = { S: [420, -300, 0], k: 0.5, E: [400, 500], W: [390, 700], wide: 60, hole: [[430, 290], [440, 380]] }
  writeFileSync(join(dir, 'scene.json'), JSON.stringify({
    dx: 12,
    cy: 640,
    lm: { chin: 200, base: 240, sh: 300, pit: 380, waist: 600, h: 1200 },
    trunk: [[200, 400, 700, 50, 9], [600, 420, 680, 40, 9]],
    cloth: [[600, 400, 700, 50], [1200, 400, 700, 50]],
    arm: { 0: arm, 1: arm },
    hand: [{ len: 1, wrist: 1, broad: 1 }, { len: 1, wrist: 1, broad: 1, tone: [1, 2, 3] }],
    tone: [200, 150, 120],
    parts,
  }))
  writeFileSync(join(dir, 'scene.bin'), bin.bytes())
}

/**
 * Below that trunk two legs, a foot with a bow on it, a pelvis and a skirt, each of two rings. The scene's own picture is
 * a square of 12 by 10 at (500, 300) in all of them; the skirt's plain one has a hem that rises to the right.
 */
function writeLegs(dir: string): void {
  const bin = new Bin()
  const picture = (w: number, h: number, alpha: (x: number, y: number) => number) => bin.add(Uint8Array.from({ length: w * h * 4 }, (_, i) => i % 4 === 3 ? alpha((i >> 2) % w, Math.floor((i >> 2) / w)) : 90))
  const rings = (count: number) => ({
    nr: count,
    nv: count * 48,
    nt: 1,
    v: bin.add(Float32Array.from({ length: count * 48 * 6 }, (_, i) => {
      const [v, c] = [Math.floor(i / 6), i % 6]
      const turn = 2 * Math.PI * (v % 48) / 48
      return [500 + 40 * Math.cos(turn), 700 + 100 * Math.floor(v / 48), 40 * Math.sin(turn), 500 + 40 * Math.cos(turn), 700 + 100 * Math.floor(v / 48), turn > Math.PI ? 1 : 0][c]!
    })),
    t: bin.add(Uint32Array.of(0, 1, 2)),
  })
  const tex = { x: 480, y: 690, w: 20, h: 30, a: picture(20, 30, x => x > 5 && x < 9 ? 255 : 0) }
  const parts = [
    ...[0, 1].flatMap(side => [{ key: `leg${side}`, kind: `leg${side}`, cls: 1, tex, plain: tex }, { key: `foot${side}`, kind: `foot${side}`, cls: 2, tex, plain: tex }]),
    { key: 'loop', kind: 'foot1', cls: 4, bow: 1, tex },
    { key: 'pelvis', kind: 'pelvis', cls: 2, tex },
    { key: 'skirt', kind: 'skirt', cls: 2, tex, open: 1, gaps: 1, plain: { x: 470, y: 690, w: 40, h: 100, a: picture(40, 100, (x, y) => x >= 4 && x < 30 && y < 90 - x ? 255 : 0) } },
  ].map(p => ({ ...p, ...rings(2) }))
  // Of the drawing the column at 505 is the skirt's.
  const beside = { w: 1000, h: 1300, a: bin.add(Uint8Array.from({ length: 1000 * 1300 }, (_, i) => i % 1000 === 505 ? 0 : 1)) }
  const bone = (x: number) => ({ hip: [x, 720, 0.9], knee: [x + 3, 900, 0.9], ankle: [x, 1100, 0.9], w: [40, 30, 20], thigh: [42, 40, 35, 30] })
  writeFileSync(join(dir, 'legs.json'), JSON.stringify({ h: 1250, waist: 303, crotch: 760, trousers: false, bone: [bone(450), bone(550)], beside, parts }))
  writeFileSync(join(dir, 'legs.bin'), bin.bytes())
}

/** An 8-bit RGBA PNG, its checksums left out. */
function png(width: number, height: number, value: number | Uint8Array): Buffer {
  const chunk = (type: string, data: Uint8Array) => {
    const out = Buffer.alloc(data.length + 12)
    out.writeUInt32BE(data.length, 0)
    out.write(type, 4, 'latin1')
    out.set(data, 8)
    return out
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 6], 8)
  const rows = Buffer.alloc((width * 4 + 1) * height, typeof value === 'number' ? value : 0)
  for (let y = 0; y < height; y++) {
    rows[y * (width * 4 + 1)] = 0
    if (typeof value !== 'number') rows.set(value.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1)
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4E, 0x47, 13, 10, 26, 10]), chunk('IHDR', header), chunk('IDAT', deflateSync(rows)), chunk('IEND', new Uint8Array(0))])
}

test('a scene of the pipeline becomes a package the player reads', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vnext-pack-'))
  t.after(() => rmSync(dir, { recursive: true }))
  mkdirSync(join(dir, 'scene'))
  writeScene(join(dir, 'scene'))
  const out = join(dir, 'out')
  const run = pack('figure', join(dir, 'scene'), out)
  assert.equal(run.status, 0, run.stderr)

  const manifest = readVnextManifest(JSON.parse(readFileSync(join(out, 'figure.json'), 'utf8')))
  assert.deepEqual(manifest.parts.map(p => [p.name, p.role, p.side, p.bias]), [
    ['skin', 'body', undefined, 0],
    ['arm0', 'arm', 0, 20],
    ['hand0', 'hand', 0, 20],
    ['arm1', 'arm', 1, 20],
    ['hand1', 'hand', 1, 20],
    ['sleeve1', 'sleeve', 1, 26],
    ['palm0', 'palm', 0, 20.9],
    ['end', 'strand', 1, 0],
  ])
  assert.deepEqual([manifest.arms[0].hand.tone, manifest.arms[1].hand.tone], [[200, 150, 120], [1, 2, 3]])
  assert.deepEqual(manifest.outline.trunk[0], [200, 400, 700, 50])
  assert.deepEqual(manifest.parts[0]!.neck, [[204, 480, 620], [230, 470, 630]])
  // The picture is kept to what is not clear and a texel round it; the blood only as far as it goes.
  const { x, y, w, h, u, v } = manifest.parts[0]!.picture!
  assert.deepEqual([x, y, w, h], [502, 301, 9, 7])
  const [atlas, blood] = [readPng(join(out, 'atlas.png')), readPng(join(out, 'blood.png'))]
  for (const picture of [atlas, blood]) assert.deepEqual([picture.width, picture.height], [manifest.atlas.width, manifest.atlas.height])
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const [tx, ty] = [column + 2, row + 1]
      const o = ((v + row) * atlas.width + u + column) * 4
      const solid = tx >= 3 && tx < 10 && ty >= 2 && ty < 7
      assert.deepEqual([...atlas.rgba.subarray(o, o + 4)], [10 * tx + ty, 10 * tx + ty, 10 * tx + ty, solid ? 255 : 0], `${tx}, ${ty}`)
      const near = Math.abs(tx - 4) <= 1 && Math.abs(ty - 4) <= 1
      const red = tx === 4 && ty === 4 ? 200 : 10 * tx + ty
      assert.deepEqual([...blood.rgba.subarray(o, o + 4)], near ? [red, 10 * tx + ty, 10 * tx + ty, 255] : [0, 0, 0, 0], `blood at ${tx}, ${ty}`)
    }
  }

  const surfaces = readSurfaces(manifest, read(join(out, 'geometry.bin')))
  const near = (a: ArrayLike<number>, b: number[]) => b.forEach((v, i) => assert.ok(Math.abs(a[i]! - v) < 0.01, `${i}: ${a[i]} for ${v}`))
  near(surfaces[0]!.positions, [0, 1, 2, 100, 101, 102, 200, 201, 202])
  near(surfaces[0]!.drawn, [3, 4, 5, 103, 104, 105, 203, 204, 205])
  near(surfaces[1]!.drawn.subarray(0, 6), [27, 0, 29, 27, 1, 29])
  assert.deepEqual([...surfaces[6]!.handVertices!], [4, 3, 2])
  // A sleeve's pictures are kept whole; its edges and the arm's in it are told column by column.
  const { picture, back, raised } = manifest.parts[5]!
  assert.deepEqual([picture!, back!, raised!.picture].map(p => [p.x, p.y, p.w, p.h]), [[500, 300, 12, 10], [480, 300, 12, 10], [470, 300, 12, 10]])
  assert.deepEqual(raised!.lining, [9, 8, 7])
  const told = (i: number) => surfaces[i]!.heights!.map(row => [row.length, Math.round(row[0]!), Math.round(row[800]!)])
  assert.deepEqual([told(5), told(1), told(3)], [[[1024, 500, 600], [1024, 520, 620]], [[1024, -1000, -1000], [1024, 400, 500]], [[1024, 300, 400], [1024, 400, 500]]])
  near(surfaces[7]!.positions, [-3, 0, 1, 3, 0, 1])

  const again = pack('figure', join(dir, 'scene'), out)
  assert.notEqual(again.status, 0)
  assert.match(again.stderr, /already exists/)
})

test('a scene with legs is packed with them, and what is the skirt’s is cut out of the skin', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vnext-pack-'))
  t.after(() => rmSync(dir, { recursive: true }))
  mkdirSync(join(dir, 'scene'))
  writeScene(join(dir, 'scene'))
  writeLegs(join(dir, 'scene'))
  const out = join(dir, 'out')
  const run = pack('figure', join(dir, 'scene'), out)
  assert.equal(run.status, 0, run.stderr)

  const manifest = readVnextManifest(JSON.parse(readFileSync(join(out, 'figure.json'), 'utf8')))
  assert.deepEqual(manifest.parts.slice(0, 8).map(p => [p.name, p.role, p.side, p.bias, p.ring]), [
    ['leg0', 'leg', 0, 0, 48],
    ['foot0', 'foot', 0, 0, 48],
    ['leg1', 'leg', 1, 0, 48],
    ['foot1', 'foot', 1, 0, 48],
    ['loop', 'onFoot', 1, 6, 48],
    ['pelvis', 'pelvis', undefined, -130, 48],
    ['skirt', 'skirt', undefined, 0, 48],
    ['skin', 'body', undefined, 0, undefined],
  ])
  const legs = manifest.legs!
  assert.deepEqual([legs.height, legs.waist, legs.crotch, legs.trousers, legs.bones[1]], [1250, 303, 760, false, { hip: [550, 720], knee: [553, 900], ankle: [550, 1100], widths: [40, 30, 20], thigh: [42, 40, 35, 30] }])
  // The legs' pictures are kept whole, clear edges and all.
  assert.deepEqual([0, 6].map(i => manifest.parts[i]!.picture).map(p => [p!.x, p!.y, p!.w, p!.h]), [[480, 690, 20, 30], [480, 690, 20, 30]])

  const surfaces = readSurfaces(manifest, read(join(out, 'geometry.bin')))
  const skirt = surfaces[6]!
  assert.deepEqual([skirt.part.open, skirt.part.gaps], [true, true])
  // Its lowest row by column: from (4, 85) up by one a column, and level past both ends.
  const hem = skirt.heights![0]!
  ;[[0, 775], [4, 775], [10, 769], [29, 750], [39, 750]].forEach(([column, y]) => assert.ok(Math.abs(hem[column!]! - y!) < 0.01, `${column}: ${hem[column!]}`))
  assert.ok(Math.abs(skirt.part.hemEven! - 0.12 * (775 - 303)) < 1e-6)

  // Through the lens each vertex of a leg is seen where it was drawn.
  const { center: [cx, cy], distance, offsetX } = manifest.drawing
  const lens = new Lens(manifest)
  const { positions, drawn } = surfaces[0]!
  for (let o = 0; o < positions.length; o += 3) {
    const [x, y] = lens.place(drawn[o]! + offsetX, drawn[o + 1]!, positions[o + 2]!)
    assert.ok(Math.hypot(x - positions[o]!, y - positions[o + 1]!) < 0.05)
    assert.ok(Math.abs(cx + (positions[o]! - cx) * distance / (distance - positions[o + 2]!) - offsetX - drawn[o]!) < 0.05)
  }
  assert.ok(cy < 700)

  // The skin's picture, solid from (503, 302) to (509, 306): from two below the waist on the skirt's column is clear.
  const atlas = readPng(join(out, 'atlas.png'))
  const { x, y, w, h, u, v } = manifest.parts[7]!.picture!
  for (let row = 0; row < h; row++) {
    for (let column = 0; column < w; column++) {
      const [ax, ay] = [x + column, y + row]
      const solid = ax >= 503 && ax < 510 && ay >= 302 && ay < 307 && !(ax === 505 && ay >= 305)
      assert.equal(atlas.rgba[((v + row) * atlas.width + u + column) * 4 + 3], solid ? 255 : 0, `${ax}, ${ay}`)
    }
  }
})

/** In place of the scene's own parts a figure's arms, a stiff ornament with two texels to a drawing pixel, and a drop that hangs from it. */
function writeOrnaments(dir: string): void {
  writeScene(dir)
  const scene = JSON.parse(readFileSync(join(dir, 'scene.json'), 'utf8'))
  const bytes = readFileSync(join(dir, 'scene.bin'))
  const bin = new Bin()
  bin.add(Uint8Array.from(bytes))
  const picture = (w: number, h: number, clear = 0) => ({ w, h, a: bin.add(Uint8Array.from({ length: w * h * 4 }, (_, i) => i % 4 === 3 ? (i >> 2) < clear * w ? 0 : 255 : (i >> 2) % w + 10 * (i % 4))) })
  const mesh = (vertices: number[][]) => ({ nv: vertices.length, nt: 1, v: bin.add(Float32Array.from(vertices.flat())), t: bin.add(Uint32Array.of(0, 1, 2)) })
  const seat = { at: [512, -100, 0], out: [0, 0, 1], up: [0, 1, 0] }
  // Vertices at the depth of the drawing, where a drawing's x is 12 less than the figure's.
  const pin = { key: 'pin', kind: 'orn', cls: 6, on: 'head', shape: 'ring', where: 'hair', ride: 'head', seat, box: [495, 95, 505, 105], ...mesh([[508, -96, 0, 991.5, 191.5, 0], [516, -96, 0, 1007.5, 191.5, 0], [508, -104, 0, 991.5, 207.5, 0]]), tex: { x: 988, y: 188, ...picture(24, 24) } }
  // Its rows go on far below what the drop comes to.
  const outline = { on: 'trunk', at: [500, -140, 0], top: 20, step: 5, rows: Array.from({ length: 200 }, (_, i) => [0, 20 + i, 10, 9]), gap: [[3, 3], [4, 2]] }
  const drop = { key: 'drop', kind: 'orn', cls: 6, on: 'head', shape: 'hang', where: 'hair', ride: 'hairback', next: 'pin', stride: 8, order: 12, round: [1, 0], under: [[512, -106, 1], [512, -116, 0], [512, -126, -1]].map(at => ({ at, out: [0, 0, 1], up: [0, 1, 0] })), pin: [0, 0, 0], seat: { ...seat, at: [0, 0, 0] }, joints: [[512, -106, 2], [512, -116, 2], [512, -126, 2]], mass: [1, 2], rad: [3, 4], solid: [{ on: 'head', at: [500, -100, -50], r: [40, 50, 60] }, outline], ...mesh([[512, -106, 0, 500.5, 106.5, 501.5, 0, 0], [512, -116, 0, 500.5, 116.5, 501.5, 1, 0.5], [512, -126, 0, 500.5, 126.5, 501.5, 0.5, 1]]), tex: { x: 498, y: 106, f: 2, ...picture(10, 42) }, window: { x: 497, y: 105, f: 2, ...picture(14, 46) } }
  // At the drawing's top, where half a pixel tells how fine it is; and it does not say how far it reaches.
  const stud = { key: 'stud', kind: 'orn', cls: 6, on: 'head', shape: 'plate', where: 'ear', ride: 'head', seat, ...mesh([[508, -1, 0, 991.5, 2.5, 0], [516, -1, 0, 1007.5, 2.5, 0], [508, -9, 0, 991.5, 18.5, 0]]), tex: { x: 988, y: 0, ...picture(24, 24) } }
  // With a picture of its own, 8 by 8, the first rows clear, and once more below that as it is turned, told by places in it; and a window that is told by the drawing, and finer.
  const band = { key: 'band', kind: 'orn', cls: 6, on: 'head', shape: 'plate', where: 'hair', ride: 'head', seat, ...mesh([[508, -96, 0, 0, 0, 0], [516, -96, 0, 8, 0, 0], [508, -104, 0, 0, 8, 0]]), arms: [{ x: 504, front: 0.25, tip: { x: 507, y: 97, f: 4, ...picture(10, 10) }, ear: [508, 98, -70] }, { x: 497, under: ['a lock'], ear: null }], nods: [30, 45], asideRows: 8, tex: { x: 0, y: 0, f: 1, ...picture(8, 16, 4) }, window: { x: 495, y: 95, f: 4, ...picture(40, 40) } }
  scene.parts.push(stud, pin, drop, band)
  writeFileSync(join(dir, 'scene.json'), JSON.stringify({ ...scene, metre: 900 }))
  writeFileSync(join(dir, 'scene.bin'), bin.bytes())
}

test('what is worn on the head is packed with its seat, what hangs with how it swings', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vnext-pack-'))
  t.after(() => rmSync(dir, { recursive: true }))
  mkdirSync(join(dir, 'scene'))
  writeOrnaments(join(dir, 'scene'))
  const out = join(dir, 'out')
  const run = pack('figure', join(dir, 'scene'), out)
  assert.equal(run.status, 0, run.stderr)
  const manifest = readVnextManifest(JSON.parse(readFileSync(join(out, 'figure.json'), 'utf8')))
  const surfaces = readSurfaces(manifest, read(join(out, 'geometry.bin')))
  const [stud, pin, drop, band] = surfaces.slice(-4)
  assert.deepEqual([pin!, drop!].map(({ part: { name, role, material, side, bias } }) => [name, role, material, side, bias]), [['pin', 'ornament', 'ornament', undefined, 0], ['drop', 'ornament', 'ornament', undefined, 0]])
  const seat = { at: [512, -100, 0], out: [0, 0, 1], up: [0, 1, 0] }
  assert.deepEqual(pin!.part.ornament, { key: 'pin', seat, goesRound: true, box: [495, 95, 505, 105], fine: 2 })
  assert.deepEqual(stud!.part.ornament, { key: 'stud', seat, onEar: true, box: [494, 0, 506, 12], fine: 2 })
  const { window: sight, armTips, ...own } = band!.part.ornament!
  const { u, v, ...tip } = armTips![1]!
  assert.deepEqual([armTips![0], tip], [null, { x: 507, y: 97, w: 10, h: 10, fine: 4 }])
  assert.deepEqual(own, { key: 'band', seat, box: [496, 96, 505, 105], fine: 1, ownPicture: true, armFronts: [0, 0.25], armsUnder: [['a lock'], null], armRests: [null, [508, 98, -70]], nods: [Math.PI / 6, Math.PI / 4], turned: 8, windowFine: 4 })
  assert.deepEqual([sight!.x, sight!.y, sight!.w], [495, 95, 40])
  // Where the one ends and the other begins is told from the top, so none of its clear rows are left out.
  assert.deepEqual([band!.part.picture!.y, band!.part.picture!.h], [0, 16])
  // It goes where the one it hangs from goes, which is not on the hair behind.
  const { sides, window, ...told } = drop!.part.ornament!
  assert.deepEqual(told, { key: 'drop', seat, from: 'pin', box: [498, 106, 503, 127], fine: 2, swing: { joints: [[512, -106, 2], [512, -116, 2], [512, -126, 2]], masses: [1, 2], radii: [3, 4], metre: 900, solids: [{ on: 'head', at: [500, -100, -50], radii: [40, 50, 60] }, { on: 'trunk', at: [500, -140, 0], top: 20, step: 5, rows: [0, 1, 2, 3, 4].map(i => [0, 20 + i, 10, 9]), gaps: [[3, 3], [4, 2]] }], lies: [{ at: [512, -106, 1], out: [0, 0, 1] }, { at: [512, -116, 0], out: [0, 0, 1] }, { at: [512, -126, -1], out: [0, 0, 1] }], round: [true, false] } })
  assert.equal(sides!.count, 3)
  assert.deepEqual([window!.x, window!.y, window!.w, window!.h, pin!.part.ornament!.window], [497, 105, 14, 46, undefined])
  // A drawing's pixels have their middles at whole numbers, whichever way the pipeline tells its texels.
  const near = (values: ArrayLike<number>) => Array.from(values, v => Math.round(v * 1000) / 1000)
  assert.deepEqual(near(band!.drawn), [-0.5, -0.5, 0, 7.5, -0.5, 0, -0.5, 7.5, 0])
  assert.deepEqual(near(pin!.drawn), [495.5, 95.5, 0, 503.5, 95.5, 0, 495.5, 103.5, 0])
  assert.deepEqual(near(drop!.drawn), [500, 106, 0, 500, 116, 0.5, 500, 126, 1])
  assert.deepEqual(near(drop!.sides!), [501, 0, 501, 1, 501, 0.5])
  assert.deepEqual([pin!, drop!].map(({ part: { picture } }) => [picture!.x, picture!.y, picture!.w, picture!.h]), [[494, 94, 24, 24], [498, 106, 10, 42]])
  const atlas = readPng(join(out, 'atlas.png'))
  for (const picture of [pin!.part.picture, drop!.part.picture, window, { u, v }]) assert.deepEqual([...atlas.rgba.subarray((picture!.v * atlas.width + picture!.u + 5) * 4).subarray(0, 4)], [5, 15, 25, 255])
  // So much of an arm of glasses as there is not, or of one on neither side, or twice of one, is not left out without a word.
  const path = join(dir, 'scene', 'scene.json')
  const scene = JSON.parse(readFileSync(path, 'utf8'))
  for (const arms of [[{ x: 504, front: -0.1 }], [{ x: 504, front: 2 }], [{ x: 500.5, front: 0.5 }], [{ front: 0.5 }], [{ x: 504, front: 0.5 }, { x: 503, front: 0.5 }], [{ x: 504, under: ['a lock'] }, { x: 503, front: 0.5 }]]) {
    scene.parts.at(-1).arms = arms
    writeFileSync(path, JSON.stringify(scene))
    const refused = pack('figure', join(dir, 'scene'), join(dir, 'refused'))
    assert.ok(refused.status !== 0 && refused.stderr.includes('band: the front of an arm'), JSON.stringify(arms) + refused.stderr)
  }
})

test('at the waist each of the drawing’s texels is left to the one part that is to show it', () => {
  const SIDE = 20
  const runs: number[] = []
  const add = (of: (x: number, y: number) => number[]) => {
    const a = runs.length
    for (let i = 0; i < SIDE * SIDE; i++) runs.push(...of(i % SIDE, Math.floor(i / SIDE)))
    return { x: 0, y: 0, w: SIDE, h: SIDE, a }
  }
  const sheet = (is: (x: number, y: number) => boolean) => add((x, y) => [Number(is(x, y))])
  const solid = (grey: number) => add(() => [grey, grey, grey, 255])
  const [skin, cloth, buckle, skirt] = [solid(10), solid(50), solid(20), solid(0)]
  const coat = add((x, y) => [30, 30, 30, x >= 12 && x < 16 && y >= 9 && y < 14 ? 255 : 0])
  const ofCloth = (x: number, y: number) => x < 10 || (x === 10 && (y === 10 || y === 11))
  const legs = {
    waist: 5,
    // The drawing's column 4 is the skirt's, and one texel of the coat's is not the coat's but the skirt's.
    beside: sheet(x => x !== 4),
    mine: sheet((x, y) => x === 13 && y === 11),
    // The trunk's loose ends hang by themselves.
    ends: sheet(x => x === 1),
    // The drawing: to the left the cloth's own colour, near enough.
    trim: add((x, y) => ofCloth(x, y) ? [60, 60, 60, 255] : [200, 200, 200, 255]),
    dress: 14,
    parts: [{ key: 'skirt', kind: 'skirt', cls: 2, tex: skirt }],
  }
  const parts = [
    { key: 'skin', kind: 'trunk', cls: 1, tex: skin },
    { key: 'cloth', kind: 'trunk', cls: 2, tex: cloth },
    { key: 'coat', kind: 'trunk', cls: 3, tex: coat },
    { key: 'buckle', kind: 'trunk', cls: 6, tex: buckle },
  ]
  const file = Uint8Array.from(runs)
  partAtWaist(file, { parts } as unknown as Parameters<typeof partAtWaist>[1], legs as unknown as Parameters<typeof partAtWaist>[2])

  const at = (picture: { a: number }, x: number, y: number, z: number) => file[picture.a + (y * SIDE + x) * 4 + z]!
  const cloaked = (x: number, y: number) => x >= 12 && x < 16 && y >= 9 && y < 14
  for (let y = 0; y < SIDE; y++) {
    for (let x = 0; x < SIDE; x++) {
      const nearCoat = [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([i, j]) => cloaked(x + i!, y + j!))
      const kept: [string, { a: number }, boolean][] = [
        ['skin', skin, x !== 1 && y <= 17 && !(y >= 7 && (x === 4 || cloaked(x, y)))],
        ['cloth', cloth, x !== 1 && x !== 4 && !nearCoat],
        ['coat', coat, cloaked(x, y) && y <= 17 && !(x === 13 && y === 11)],
        ['buckle', buckle, true],
        ['skirt', skirt, true],
      ]
      for (const [name, picture, is] of kept) assert.equal(at(picture, x, y, 3), is ? 255 : 0, `${name} at ${x}, ${y}`)
      // Where five of the nine about it are the cloth's, the skirt takes the drawing's colour; the sheet's rim says nothing.
      const inside = (u: number, v: number) => u >= 1 && v >= 1 && u < SIDE - 1 && v < SIDE - 1
      const near = [-1, 0, 1].flatMap(j => [-1, 0, 1].map(i => [x + i, y + j] as const)).filter(([u, v]) => inside(u, v) && ofCloth(u, v)).length
      assert.equal(at(skirt, x, y, 0), !inside(x, y) || near < 5 ? 0 : ofCloth(x, y) ? 60 : 200, `the skirt's colour at ${x}, ${y}`)
    }
  }
})

test('what lies on a part that is drawn as far in front or further is brought before it, in whatever order they come', () => {
  const own = [27, 6, 6, 6, 6]
  const parts = [
    { key: 'pin', lies: ['collar'] },
    { key: 'collar', lies: ['front', 'shoulder'] },
    { key: 'front' },
    { key: 'shoulder' },
    { key: 'bow', lies: ['front'] },
  ]
  const leads = leadsOf(parts, i => [6, 6, 6, 26, 6][i]!)
  assert.deepEqual(leads, [27, 26.5, 6, 26, 6.5])
  assert.deepEqual(leadsOf(parts.toReversed(), i => [6, 26, 6, 6, 6][i]!), leads.toReversed())
  // One that is before what it lies on already stays where it is, and a scene that says nothing of it is as it was.
  assert.deepEqual(leadsOf(parts, i => own[i]!), [27, 6.5, 6, 6, 6.5])
  assert.deepEqual(leadsOf(parts.map(({ key }) => ({ key })), i => [6, 6, 6, 26, 6][i]!), [6, 6, 6, 26, 6])
  assert.throws(() => leadsOf([{ key: 'collar', lies: ['front'] }], () => 6), /lies on front, which there is not/)
  assert.throws(() => leadsOf([{ key: 'a', lies: ['b'] }, { key: 'b', lies: ['a'] }], i => i), /goes round in a circle/)
})

test('a head is put where it lies in the figure’s drawing, and one of another picture is refused', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vnext-pack-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const rig = fileURLToPath(new URL('../src/fixtures/test-figure', import.meta.url))
  const { anime25dPlayback: playback } = JSON.parse(readFileSync(join(rig, 'manifest.json'), 'utf8'))
  const head = paintedHead(playback, readPng(join(rig, 'atlas.png')), new Set(layersBehind(playback)))
  const { manifest } = madeFigure()
  const { width, height } = manifest.atlas
  const figure = (name: string, across: number) => {
    // The head laid into the figure's picture, mirrored for another one's.
    const rgba = new Uint8Array(width * height * 4)
    for (let i = 0; i < head.width * head.height; i++) {
      const column = across > 0 ? i % head.width : Math.floor((head.width - 1 - i % head.width) / 2)
      const at = ((Math.floor(i / head.width) + 60) * width + column + 400) * 4
      const alpha = head.texels[i * 4 + 3]!
      for (let c = 0; c < 3; c++) rgba[at + c] = Math.round(alpha ? head.texels[i * 4 + c]! / alpha * 255 : 0)
      rgba[at + 3] = Math.round(alpha * 255)
    }
    mkdirSync(join(dir, name))
    writeFileSync(join(dir, name, 'figure.json'), JSON.stringify({ ...manifest, atlas: { ...manifest.atlas, file: 'atlas.png' } }))
    writeFileSync(join(dir, name, 'atlas.png'), png(width, height, rgba))
    return join(dir, name)
  }
  const out = join(dir, 'out')
  const run = pack('head', rig, figure('own', 1), out)
  assert.equal(run.status, 0, run.stderr)
  const made = readVnextHeadManifest(JSON.parse(readFileSync(join(out, 'head.json'), 'utf8')))
  assert.deepEqual(made.back, ['back-hair'])
  // It has no keys for a turned head: that is said, and written down.
  assert.match(run.stdout, /no keys for a turned head/)
  assert.equal(made.plainTurn, true)
  // A texel's middle is at a whole number of the drawing, and half way on of the other player's canvas.
  assert.ok(Math.abs(made.place.scale - 1) < 1e-3, String(made.place.scale))
  assert.ok(Math.abs(made.place.x + 150 * made.place.scale - (550 - head.x)) < 0.15, String(made.place.x))
  assert.ok(Math.abs(made.place.y + 135 * made.place.scale - (195 - head.y)) < 0.15, String(made.place.y))
  assert.equal(headLayers(JSON.parse(readFileSync(join(out, 'playback.json'), 'utf8'))).length, headLayers(playback).length)
  // With nothing under its face the document is written as it came, but for what is not the head's (vnext-headatlas.ts).
  const alone = headAlone(playback, readPng(join(rig, 'atlas.png')))!
  assert.deepEqual(readPng(join(out, 'atlas.png')), alone.atlas)
  assert.equal(readFileSync(join(out, 'playback.json'), 'utf8'), JSON.stringify(alone.document))

  // The same head with its brows and nose under the face: they are put back over it.
  const under = join(dir, 'under')
  mkdirSync(under)
  copyFileSync(join(rig, 'atlas.png'), join(under, 'atlas.png'))
  const low = (layer: { role: string }) => ['eyebrow', 'nose'].includes(layer.role)
  const at = playback.layers.findIndex((layer: { role: string }) => layer.role === 'face')
  assert.ok(playback.layers.slice(at).some(low))
  writeFileSync(join(under, 'manifest.json'), JSON.stringify({ anime25dPlayback: { ...playback, layers: [...playback.layers.slice(0, at), ...playback.layers.slice(at).filter(low), ...playback.layers.slice(at).filter((layer: { role: string }) => !low(layer))] } }))
  const again = pack('head', under, join(dir, 'own'), join(dir, 'over'))
  assert.equal(again.status, 0, again.stderr)
  assert.match(again.stdout, new RegExp(`put over the face, which hid them: ${playback.layers.slice(at).filter(low).map((layer: { name: string }) => layer.name).join(', ')}\\n`))
  const { layers } = JSON.parse(readFileSync(join(dir, 'over', 'playback.json'), 'utf8')) as { layers: { role: string }[] }
  assert.ok(layers.findIndex(low) > layers.findIndex(layer => layer.role === 'face'))

  assert.match(pack('head', rig, figure('another', -1), join(dir, 'none')).stderr, /not of the same picture/)
})

test('what is painted on a face goes over it, whatever its name, and nothing else moves', () => {
  const document = (names: string[]) => ({ layers: names.map((name, z) => ({ name, role: name.replace(/-[LR]$/, ''), group: name === 'neck' ? 'body' : 'head', z })) }) as unknown as Pick<Anime25DPlaybackDocument, 'layers'>
  const names = ({ layers }: Pick<Anime25DPlaybackDocument, 'layers'>) => layers.map(layer => layer.name)
  const right = document(['back-hair', 'neck', 'ears', 'face', 'nose', 'eyebrow-L', 'eyewhite-L', 'mouth-open', 'front-hair'])
  assert.equal(featuresOverFace(right), right)

  const wrong = document(['back-hair', 'mouth-open', 'neck', 'eyebrow-R', 'ears', 'earwear', 'eyebrow-L', 'headwear', 'face', 'nose', 'eyewhite-L', 'front-hair'])
  const mended = featuresOverFace(wrong)
  assert.deepEqual(names(mended), ['back-hair', 'neck', 'ears', 'earwear', 'headwear', 'face', 'mouth-open', 'eyebrow-R', 'eyebrow-L', 'nose', 'eyewhite-L', 'front-hair'])
  // By z they lie in the same order, and those that stayed have their own.
  assert.deepEqual(mended.layers.map(layer => layer.z), [0, 2, 4, 5, 7, 8, 8.25, 8.5, 8.75, 9, 10, 11])
  assert.equal(featuresOverFace(mended), mended)
  // What lay under the body too is of the front of the head now.
  assert.deepEqual([wrong, mended].map(({ layers }) => layersBehind({ layers: layers as Anime25DPlaybackLayer[] })), [['back-hair', 'mouth-open'], ['back-hair']])
  // Without a z they are ordered by their places alone.
  const plain = featuresOverFace({ layers: wrong.layers.map(({ z: _, ...layer }) => layer) })
  assert.deepEqual(names(plain), names(mended))
  assert.ok(plain.layers.every(layer => !('z' in layer)))
  // A second face over the hair draws nothing up there after it.
  const two = document(['back-hair', 'neck', 'face', 'nose', 'front-hair', 'face'])
  assert.equal(featuresOverFace(two), two)
  // A head with no face is told of elsewhere.
  const none = document(['eyebrow-L', 'front-hair'])
  assert.equal(featuresOverFace(none), none)
})

test('skin laid behind an ear stays behind it, and what no ear lies on still goes over the face', () => {
  const at = (name: string, role: string, x: number, y: number, w: number, h: number) => ({ name, role, group: 'head', x, y, w, h })
  const [ear, face] = [at('ears', 'ears', 0, 40, 30, 40), at('face', 'face', 20, 0, 100, 100)]
  const names = ({ layers }: Pick<Anime25DPlaybackDocument, 'layers'>) => layers.map(layer => layer.name)
  const document = (...layers: ReturnType<typeof at>[]) => ({ layers: layers.map((layer, z) => ({ ...layer, z })) }) as unknown as Pick<Anime25DPlaybackDocument, 'layers'>
  // The cheek's own line, that the near ear is to cover as the head turns.
  const line = document(at('facedetail-line', 'facedetail', 20, 45, 100, 20), ear, face)
  assert.equal(featuresOverFace(line), line)
  // Beside the ear, over it, or a feature: it is the face that hides it.
  assert.deepEqual(names(featuresOverFace(document(at('blush', 'facedetail', 60, 45, 20, 20), ear, face))), ['ears', 'face', 'blush'])
  assert.deepEqual(names(featuresOverFace(document(ear, at('blush', 'facedetail', 20, 45, 100, 20), face))), ['ears', 'face', 'blush'])
  assert.deepEqual(names(featuresOverFace(document(at('eyebrow', 'eyebrow', 20, 45, 100, 20), ear, face))), ['ears', 'face', 'eyebrow'])
})

test('an expression’s eyes lie with the eye, under the hair, though the lashes are over it', () => {
  const document = (roles: string[]) => ({ layers: roles.map((role, z) => ({ name: role, role, group: role === 'topwear' ? 'body' : 'head', z })) }) as unknown as Pick<Anime25DPlaybackDocument, 'layers'>
  const names = ({ layers }: Pick<Anime25DPlaybackDocument, 'layers'>) => layers.map(layer => layer.name)
  const over = document(['topwear', 'face', 'eyewhite', 'irides', 'headwear', 'front-hair', 'front-hair', 'eyelash', 'eye-close', 'eye-silly-white', 'iris-silly', 'eyebrow', 'lovestruck-heart'])
  const mended = expressionEyesWithEye(over)
  assert.deepEqual(names(mended), ['topwear', 'face', 'eyewhite', 'irides', 'eye-close', 'eye-silly-white', 'iris-silly', 'headwear', 'front-hair', 'front-hair', 'eyelash', 'eyebrow', 'lovestruck-heart'])
  assert.deepEqual(mended.layers.map(layer => layer.z), [0, 1, 2, 3, 3.25, 3.5, 3.75, 4, 5, 6, 7, 11, 12])
  assert.equal(expressionEyesWithEye(mended), mended)
  // One part of an eye under the hair already stays under the other.
  assert.deepEqual(names(expressionEyesWithEye(document(['face', 'eyewhite', 'irides', 'eye-silly-white', 'front-hair', 'eyelash', 'iris-silly']))), ['face', 'eyewhite', 'irides', 'eye-silly-white', 'iris-silly', 'front-hair', 'eyelash'])
  // The lashes under the hair, the whole eye over it, no hair, no eye: as they came.
  for (const roles of [['face', 'eyewhite', 'irides', 'eyelash', 'eye-close', 'front-hair'], ['face', 'front-hair', 'eyewhite', 'irides', 'eyelash', 'eye-close'], ['face', 'eyewhite', 'eye-close'], ['face', 'front-hair', 'eye-close']]) {
    const right = document(roles)
    assert.equal(expressionEyesWithEye(right), right)
  }
  // Without a z they are ordered by their places alone.
  const plain = expressionEyesWithEye({ layers: over.layers.map(({ z: _, ...layer }) => layer) })
  assert.deepEqual(names(plain), names(mended))
  assert.ok(plain.layers.every(layer => !('z' in layer)))
})

test('the pipeline’s hand is cut off above the wrist and its vertices numbered anew', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'vnext-pack-'))
  t.after(() => rmSync(dir, { recursive: true }))
  const from = join(dir, 'hand')
  mkdirSync(from)
  const joints = Array.from({ length: 5 }, () => [[0, 0, 0], [0, 10, 0], [0, 20, 0], [0, 30, 0]])
  writeFileSync(join(from, 'hand.json'), JSON.stringify({ joints, radii: Array.from({ length: 5 }, () => [9, 9, 8, 7]) }))
  // Two vertices of the forearm, then four of the hand; the first triangle hangs on the forearm.
  const vertices = Float32Array.from({ length: 6 * 27 }, (_, i) => {
    const [v, c] = [Math.floor(i / 27), i % 27]
    return c === 0 ? v : c === 1 ? (v < 2 ? -200 : v * 10) : c === 5 || c === 6 ? 1 : 0
  })
  writeFileSync(join(from, 'hand.v'), vertices)
  writeFileSync(join(from, 'hand.t'), Uint32Array.of(0, 1, 2, 2, 3, 4, 3, 4, 5))
  writeFileSync(join(from, 'hand-front.png'), png(40, 137, 255))
  writeFileSync(join(from, 'hand-back.png'), png(40, 137, 255))
  const out = join(dir, 'out')
  const run = pack('hand', from, out)
  assert.equal(run.status, 0, run.stderr)
  const manifest = readVnextHandManifest(JSON.parse(readFileSync(join(out, 'hand.json'), 'utf8')))
  const mesh = readHandMesh(manifest, read(join(out, 'geometry.bin')))
  assert.deepEqual([mesh.count, [...mesh.triangles], [...mesh.tone]], [4, [0, 1, 2, 1, 2, 3], [255, 255, 255]])
  assert.ok(mesh.painted.every(v => v >= 0 && v <= 1))
})

test('the shared hand in the repository is whole', () => {
  const folder = fileURLToPath(new URL('../assets/vnext-hand', import.meta.url))
  const manifest = readVnextHandManifest(JSON.parse(readFileSync(join(folder, 'hand.json'), 'utf8')))
  const { count } = readHandMesh(manifest, read(join(folder, manifest.geometry.file)))
  assert.equal(count, manifest.positions.count)
  const [front, back] = [manifest.front, manifest.back].map(file => readPng(join(folder, file)))
  assert.deepEqual([front!.width, front!.height], [back!.width, back!.height])
})
