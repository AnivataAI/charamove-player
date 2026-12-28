import type { Anime25DGpuLayer } from '../bind/layerGpuBinding'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fakePage } from '../bind/atlasReads.test-support'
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
