import type { Anime25DGpuLayer } from '../bind/layerGpuBinding'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fakePage } from '../bind/atlasReads.test-support'
import { IDENTITY_DRIVER } from '../motion/driver'
import { FigurePlayer } from '../player/player'
import { conformancePackage, fakeCanvas, installStagePage, newGlLedger } from './stage.test-support'

// Front hair's locks kept together (hairTogether.ts), as a whole player binds them, over a face from 12 to 78, its middle at 45.

test('a lock cut off the hair it lies on is held by no hairline, and goes by the rest all the same', async () => {
  const restore = installStagePage(fakePage({ width: 100, height: 120 }), true)
  try {
    const playback = conformancePackage()
    const [face] = playback.layers
    const lock = (name: string, y: number) => ({ ...face, name, role: 'front-hair', x: 20, y, w: 60, h: 40, phys: 'hair', strands: [{ x: 35, rootY: y + 1, tipY: y + 39 }, { x: 65, rootY: y + 1, tipY: y + 39 }] })
    playback.layers.push(lock('front-hair-1', 40) as never, lock('front-hair-2', 50) as never)
    const player = new FigurePlayer(fakeCanvas(newGlLedger()), playback, undefined, () => 0.5)
    try {
      await player.loadAtlas('atlas.png')
      const { layers } = (player as unknown as { stage: { layers: Anime25DGpuLayer[] } }).stage
      const [rooted, cut] = ['front-hair-1', 'front-hair-2'].map(name => layers.find(({ source }) => source.name === name)!.secondaryDeformation)
      assert.ok(rooted.hairlinePinWeights)
      assert.equal(cut.hairlinePinWeights, null)
      assert.ok(rooted.hairTogether && rooted.hairTogether.going === cut.hairTogether?.going)
    } finally {
      player.dispose()
    }
  } finally {
    restore()
  }
})

test('front hair drawn finer for the keys it turns by swings, and is held at the hairline, as it was', async (t) => {
  const oracle = JSON.parse(readFileSync(new URL('../../rust/fixtures/hair-standing-oracle.json', import.meta.url), 'utf8'))
  t.after(installStagePage(fakePage({ width: 64, height: 64 })))
  const [hair] = oracle.runs[0].playback.layers
  const lock = (name: string, x: number, w: number, h: number) => ({ ...hair, name, role: 'front-hair', x, y: 40, w, h, z: 1, strands: [{ x: x + w * 0.3, rootY: 48, tipY: 40 + h }, { x: x + w * 0.7, rootY: 50, tipY: 36 + h }] })
  // The head is only rolled: how far the keys bend the locks tells in how finely they are drawn, and in nothing else.
  const rolled = async (bend: number) => {
    const box = [0, -10, 300, 390]
    const key = (by: number) => ({ box, grid: 9, back: Array.from({ length: 162 }, (_, n) => n % 2 ? 0 : by * Math.sin((n >> 1) * 2)) })
    const keys = { plus: key(bend), minus: key(-bend), up: key(bend), down: key(-bend) }
    const playback = { ...oracle.runs[0].playback, layers: [hair, lock('front-hair-1', 90, 60, 120), lock('front-hair-2', 130, 70, 90)], turnKeyforms: { 'front-hair:1': keys, 'front-hair:2': keys } }
    const player = new FigurePlayer(fakeCanvas(newGlLedger()), playback, undefined, () => 0.5)
    t.after(() => player.dispose())
    player.resize(300, 400, 1)
    await player.loadAtlas('https://figure.test/atlas.png')
    const locks = (player as unknown as { stage: { layers: Anime25DGpuLayer[] } }).stage.layers.filter(({ source }) => source.role === 'front-hair')
    const frames = Array.from({ length: 90 }, (_, n) => {
      player.set({ ...IDENTITY_DRIVER, ...oracle.switches, headRoll: 0.9 * Math.sin(n / 12) }, { immediate: true })
      player.tick(1 / 60)
      return locks.map(({ deformed }) => Array.from(deformed))
    })
    return { locks, frames }
  }
  const [plain, fine] = [await rolled(0), await rolled(12)]
  assert.equal(plain.locks.length, 2)
  let swung = 0
  plain.locks.forEach(({ rest, secondaryDeformation: { hairlinePinWeights: pins } }, k) => {
    const other = fine.locks[k]
    assert.ok(other.rest.length > rest.length * 2)
    for (let v = 0; v < rest.length / 2; v++) {
      const same = Array.from({ length: other.rest.length / 2 }, (_, n) => n).find(n => Math.hypot(rest[v * 2] - other.rest[n * 2], rest[v * 2 + 1] - other.rest[n * 2 + 1]) < 1e-3)!
      assert.ok(Math.abs(pins![v] - other.secondaryDeformation.hairlinePinWeights![same]) < 1e-5)
      plain.frames.forEach((frame, n) => {
        for (const c of [0, 1]) {
          const off = Math.abs(frame[k][v * 2 + c] - fine.frames[n][k][same * 2 + c])
          assert.ok(off < 0.01, `lock ${k}, frame ${n}: ${off}`)
          swung = Math.max(swung, Math.abs(frame[k][v * 2 + c] - plain.frames[0][k][v * 2 + c]))
        }
      })
    }
  })
  assert.ok(swung > 10, `${swung}`)
})
