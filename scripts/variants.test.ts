import type { Anime25DGpuLayer } from '../src/bind/layerGpuBinding'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { fakePage } from '../src/bind/atlasReads.test-support'
import { IDENTITY_DRIVER } from '../src/motion/driver'
import { isAnime25DPlayback } from '../src/package/types'
import { FigurePlayer } from '../src/player/player'
import { fakeCanvas, installStagePage } from '../src/stage/stage.test-support'
import { readPng } from './parity'
import { NAMES, variant } from './variants'

test('every variant is a package by the format, and none is the one before it', () => {
  const seen = new Set<string>()
  for (const name of NAMES) {
    const playback = variant(name)
    assert.ok(isAnime25DPlayback(playback), name)
    seen.add(JSON.stringify(playback))
  }
  assert.equal(seen.size, NAMES.length)
})

/**
 * A layer the shader carries whole and that moves in its own place besides (a head's features with her head's shell
 * off) is worked out there only when what moves it there has changed (deformationDependencies.ts): what it is worked
 * out with is all of what moves it there, so she is drawn as she would be were every layer worked out every frame.
 */
test('a layer carried whole is drawn as it would be were it worked out every frame', async () => {
  const names = ['shell-off', 'shell-off-bust', 'shell-unblended-bust', 'shell-off-face-sways', 'head-keys-shell-off', 'head-keys-shell-unblended']
  const frames = Array.from({ length: 50 }, (_, i) => ({
    ...IDENTITY_DRIVER,
    physics: true,
    breathing: true,
    // She looks aside, then only turns and nods her head, leans and turns her body: her eyes are not moved again.
    gazeX: 0.7,
    gazeY: -0.5,
    jaw: 0.3,
    headYaw: i < 20 ? 0 : 0.8 * Math.min(1, (i - 20) / 10),
    headPitch: i < 25 ? 0 : 0.5,
    torsoTurn: i < 30 ? 0 : 0.9,
    bodyLean: i < 35 ? 0 : -0.6,
  }))
  for (const name of names) {
    const drawn = async (everyFrame: boolean) => {
      const page = fakePage({ width: 300, height: 680 })
      const restore = installStagePage(page, true)
      const player = new FigurePlayer(fakeCanvas({ live: {}, draws: 0 }), variant(name), undefined, () => 0.5)
      try {
        await player.loadAtlas('atlas.png')
        player.resize(300, 680, 1)
        const layers = (player as unknown as { stage: { layers: Anime25DGpuLayer[] } }).stage.layers
        const carried = layers.filter(layer => layer.deformationPlan.cacheable).length
        if (everyFrame) {
          for (const layer of layers) layer.deformationPlan.cacheable = false
        }
        const seen: number[][][] = []
        for (const frame of frames) {
          player.set(frame)
          player.tick(1 / 15)
          seen.push(layers.map(layer => [...layer.deformed, ...layer.layerTransform]))
        }
        return { carried, seen }
      }
      finally {
        player.dispose()
        restore()
      }
    }
    const kept = await drawn(false)
    assert.ok(kept.carried > 0, `${name}: has layers carried whole that move in their own place`)
    const fresh = await drawn(true)
    kept.seen.forEach((layers, frame) => layers.forEach((layer, index) => assert.deepEqual(layer, fresh.seen[frame]![index], `${name}, frame ${frame}, layer ${index}`)))
  }
})

/**
 * A layer carried whole gives with her head's jelly as its middle does, in its layer transform (`writeRigidLayerTransform`),
 * and not again where it stands: so where it stands is the same whether her head gives or not.
 */
test('a layer carried whole gives with her head once', async () => {
  const frames = Array.from({ length: 30 }, (_, i) => ({
    ...IDENTITY_DRIVER,
    breathing: true,
    headYaw: i < 5 ? 0 : 0.8,
    headPitch: i < 10 ? 0 : 0.5,
    torsoTurn: i < 15 ? 0 : 0.9,
  }))
  for (const name of ['shell-off', 'head-keys-shell-off']) {
    const drawn = async (physics: boolean) => {
      const page = fakePage({ width: 300, height: 680 })
      const restore = installStagePage(page, true)
      const player = new FigurePlayer(fakeCanvas({ live: {}, draws: 0 }), variant(name), undefined, () => 0.5)
      try {
        await player.loadAtlas('atlas.png')
        player.resize(300, 680, 1)
        const layers = (player as unknown as { stage: { layers: Anime25DGpuLayer[] } }).stage.layers
        const carried = layers.filter(layer => layer.deformationPlan.cacheable)
        for (const layer of carried) layer.deformationPlan.cacheable = false
        const seen: number[][][] = []
        const moved: number[][] = []
        for (const frame of frames) {
          player.set({ ...frame, physics })
          player.tick(1 / 15)
          seen.push(carried.map(layer => [...layer.deformed]))
          moved.push(carried.flatMap(layer => [...layer.layerTransform]))
        }
        return { carried: carried.length, seen, moved }
      }
      finally {
        player.dispose()
        restore()
      }
    }
    const still = await drawn(false)
    const giving = await drawn(true)
    assert.ok(still.carried > 0, name)
    assert.notDeepEqual(giving.moved, still.moved, `${name}: her head gives`)
    giving.seen.forEach((layers, frame) => layers.forEach((layer, index) => assert.deepEqual(layer, still.seen[frame]![index], `${name}, frame ${frame}, layer ${index}`)))
  }
})

/**
 * What is worn on a layer goes as that layer has gone this frame, wherever it is drawn: bound before what it is worn on is,
 * a pin drawn behind it still reads it as it is laid, not at rest.
 */
test('a pin goes as one like it in the same place, drawn behind what they are worn on or over it', async () => {
  const { width, height, rgba } = readPng(readFileSync(new URL('../src/fixtures/test-figure/atlas.png', import.meta.url)))
  const pixel = (x: number, y: number) => [...rgba.subarray((y * width + x) * 4, (y * width + x) * 4 + 4)] as [number, number, number, number]
  // On a gem cut out of a layer, which bends as it hangs; on a necklace held by her neck and her top both; on an ornament that turns by keys.
  for (const [name, host, x, y] of [['worn-on-cut-pieces', 'bottomwear', 140, 410], ['worn-on-cut-pieces', 'neckwear', 147, 273], ['as-dressed', 'neckwear', 147, 273], ['head-keys-back-hair-ornaments', 'headwear-pin', 219, 209]] as const) {
    const playback = variant(name)
    const at = playback.layers.findIndex((layer: { name: string }) => layer.name === host)
    const worn = playback.layers[at]
    const bow = playback.layers.find((layer: { name: string }) => layer.name === 'headwear-bow')
    // (By a name of its own where its role is none a mount says.)
    if (worn.role === 'headwear') worn.name = 'headwear:pin'
    const pin = (called: string) => ({ ...bow, name: called, role: 'objects', side: undefined, mount: worn.name, x, y, w: 6, h: 6 })
    playback.layers.splice(at, 1, pin('behind'), worn, pin('over'))
    playback.layers.forEach((layer: { z: number }, z: number) => { layer.z = z })
    const restore = installStagePage(fakePage({ width, height, pixel }), true)
    const player = new FigurePlayer(fakeCanvas({ live: {}, draws: 0 }), playback, undefined, () => 0.5)
    try {
      await player.loadAtlas('atlas.png')
      player.resize(300, 680, 1)
      const layers = (player as unknown as { stage: { layers: Anime25DGpuLayer[] } }).stage.layers
      const [behind, over] = ['behind', 'over'].map(called => layers.find(layer => layer.source.name === called)!)
      assert.equal(behind.attachmentHosts![0], over.attachmentHosts![0], `${name}: worn on one layer`)
      const on = behind.attachmentHosts![0]!
      assert.ok(on.source.name === worn.name || on.source.name.endsWith(':gem'), `${name}: worn on ${on.source.name}`)
      let bent = false
      for (let i = 0; i < 24; i++) {
        player.set({ ...IDENTITY_DRIVER, physics: true, breathing: true, headYaw: Math.sin(i / 3) * 0.8, torsoTurn: Math.sin(i / 3) * 0.7, bodyLean: 0.4 })
        player.tick(1 / 15)
        bent ||= on.deformed.some((v, k) => Math.abs(v - on.rest[k]!) > 0.1)
        assert.deepEqual(behind.layerTransform, over.layerTransform, `${name}, on ${on.source.name}, frame ${i}`)
      }
      assert.ok(bent, `${name}: ${on.source.name} moves in its own place`)
    }
    finally {
      player.dispose()
      restore()
    }
  }
})
