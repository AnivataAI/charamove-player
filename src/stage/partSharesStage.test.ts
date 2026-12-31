import type { Anime25DRenderableLayer } from '../render/renderer'
import type { GlLedger } from './stage.test-support'
import assert from 'node:assert/strict'
import test from 'node:test'
import { fakePage } from '../bind/atlasReads.test-support'
import { FigurePlayer } from '../player/player'
import { drawnRoles, partShares } from '../render/partShares'
import { __layerShaderSourcesForTests } from '../render/webglRuntime'
import { conformancePackage, fakeCanvas, installStagePage } from './stage.test-support'

// What is on the canvas is checked on a real WebGL2 (scripts/check-gl.ts): here, when it is drawn and what is left after.

const ATLAS = 'atlas.png'

async function withPlayer(run: (player: FigurePlayer, ledger: GlLedger & { sources: string[] }) => Promise<void>, ledger: GlLedger = { live: {}, draws: 0 }): Promise<void> {
  const restore = installStagePage(fakePage({ width: 200, height: 240 }))
  const kept = Object.assign(ledger, { sources: [] as string[] })
  const player = new FigurePlayer(fakeCanvas(kept), conformancePackage(), undefined, () => 0.5)
  try {
    await run(player, kept)
  } finally {
    player.dispose()
    restore()
  }
}

async function shown(player: FigurePlayer): Promise<void> {
  await player.loadAtlas(ATLAS)
  player.resize(300, 400, 1)
  player.tick(1 / 60)
}

const never = () => assert.fail('nothing was drawn to read')

test('the parts are drawn for the frame there is, read, and the frame drawn back; nothing is made until asked', async () => {
  await withPlayer(async (player, ledger) => {
    assert.equal(player.renderParts([['face']], never), false, 'before the atlas')
    await shown(player)
    const before = { ...ledger.live }
    const compiled = ledger.sources.length
    const frame = ledger.draws
    player.tick(1 / 60)
    const inFrame = ledger.draws - frame
    assert.equal(ledger.sources.length, compiled)
    const from = ledger.draws
    let atRead = 0
    assert.equal(player.renderParts([player.partRoles()], () => { atRead = ledger.draws }), true)
    assert.deepEqual([atRead - from, ledger.draws - atRead], [inFrame, inFrame])
    // (Then again in the variant the atlas is read in at this size.)
    const made = ledger.sources.slice(compiled)
    assert.deepEqual(made.slice(0, 2), [__layerShaderSourcesForTests.vertex, __layerShaderSourcesForTests.shares])
    assert.ok(made.every(source => source.includes('gl_Position') || source.includes('u_multiply * out_color.a')))
    assert.equal(player.renderParts([], () => {}), true)
    assert.equal(ledger.sources.length, compiled + made.length, 'compiled once')
    assert.deepEqual({ ...ledger.live, Program: ledger.live.Program! - 1 }, before)
  })
})

test('a shown pose is what the parts are drawn of, and stays shown', async () => {
  await withPlayer(async (player) => {
    await shown(player)
    const pose = player.getPose()!
    assert.ok(player.renderPose(pose))
    assert.equal(player.renderParts([['face']], () => {}), true)
    assert.equal(player.hitTestTouch(1, 1), null)
    assert.ok(player.renderPose(pose))
  })
})

test('a pose shown with no frame of her own drawn yet has its parts, once there is a size to draw at', async () => {
  let pose: ReturnType<FigurePlayer['getPose']> = null
  await withPlayer(async (player) => {
    await shown(player)
    pose = player.getPose()!
    await player.loadAtlas(ATLAS)
    assert.equal(player.renderParts([['face']], never), false, 'another outfit, nothing drawn of it')
    assert.ok(player.renderPose(pose))
    assert.equal(player.renderParts([['face']], () => {}), true)
  })
  await withPlayer(async (player) => {
    await player.loadAtlas(ATLAS)
    assert.ok(player.renderPose(pose!))
    assert.equal(player.renderParts([['face']], never), false, 'before resize')
  })
})

test('what reading does to her holds: a frame drawn meanwhile is the one drawn back, and one done away with is left', async () => {
  await withPlayer(async (player, ledger) => {
    await shown(player)
    let atRead = 0
    assert.equal(player.renderParts([['face']], () => {
      player.tick(1 / 60)
      atRead = ledger.draws
    }), true)
    assert.ok(ledger.draws > atRead)
    assert.equal(player.renderParts([['face']], () => {
      player.dispose()
      atRead = ledger.draws
    }), true)
    assert.equal(ledger.draws, atRead)
  })
})

test('the frame is drawn back when reading fails, and what failed is thrown', async () => {
  await withPlayer(async (player, ledger) => {
    await shown(player)
    let atRead = 0
    assert.throws(() => player.renderParts([['face']], () => {
      atRead = ledger.draws
      throw new Error('not copied')
    }), /not copied/)
    assert.ok(ledger.draws > atRead)
  })
})

test('where the shader does not compile there are no parts, and it is not tried again', async () => {
  await withPlayer(async (player, ledger) => {
    await shown(player)
    const { draws } = ledger
    assert.equal(player.renderParts([['face']], never), false)
    const compiled = ledger.sources.length
    assert.equal(player.renderParts([['face']], never), false)
    assert.deepEqual([ledger.sources.length, ledger.draws], [compiled, draws])
  }, { live: {}, draws: 0, compiles: source => source !== __layerShaderSourcesForTests.shares })
})

test('a role is drawn in the groups that ask for it, a gesture\'s arm as handwear, and a fourth group is refused', () => {
  const shares = partShares([['front-hair', 'back-hair'], ['handwear'], ['face', 'handwear']])
  assert.deepEqual(['back-hair', 'handwear', 'arm-variant', 'arm-variant-hand', 'face', 'topwear'].map(shares), [[1, 0, 0], [0, 1, 1], [0, 1, 1], [0, 1, 1], [0, 0, 1], [0, 0, 0]])
  assert.deepEqual(partShares([['arm-variant']])('handwear'), [1, 0, 0])
  assert.throws(() => partShares([[], [], [], []]), RangeError)
  const layer = (role: string, indexCount = 6) => ({ source: { role }, renderKind: role === 'neck' ? 'neck' : 'layer', vao: indexCount ? {} : null, indexCount }) as unknown as Anime25DRenderableLayer
  const layers = [layer('back-hair'), layer('eyewear', 0), layer('handwear'), layer('arm-variant'), layer('neck', 0), layer('back-hair')]
  assert.deepEqual(drawnRoles(layers, false), ['back-hair', 'handwear'])
  assert.deepEqual(drawnRoles(layers, true), ['back-hair', 'handwear', 'neck'])
})

test('the parts\' shader is the layers\' own but for its colours', () => {
  const { fragment, shares } = __layerShaderSourcesForTests
  const [as, own] = [shares.split('\n'), fragment.split('\n')]
  assert.deepEqual(as.filter((line, i) => line !== own[i]), ['  out_color.rgb = u_multiply * out_color.a;'])
  assert.equal(as.length, own.length)
})
