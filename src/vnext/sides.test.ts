import type { HeadTurn } from './face'
import type { Side, SidePainter } from './sides'
import assert from 'node:assert/strict'
import { Buffer } from 'node:buffer'
import { test } from 'node:test'
import { HeadBend } from './bend'
import { DEG } from './math'
import { SidedPainter, sideSeen, turnedAside } from './sides'

const RANGES = [{ from: -30, to: 30 }, { from: 30, to: 73 }, { from: 73, to: 90 }]
const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-9, `${a} is not ${b}`)

function painter(log: string[], name: string): SidePainter {
  let turn: HeadTurn = { yaw: 0, nod: 0, roll: 0 }
  const at: [number, number][] = [[10, 0]]
  return {
    pivot: [0, 0],
    place: { scale: 2, x: 0, y: 0 },
    ornaments: [{ key: 'star', at }] as unknown as SidePainter['ornaments'],
    seen: false,
    ready: () => !log.includes(`${name} lost`),
    resize: () => {},
    region: () => ({ x: 0, y: 0, w: 1, h: 1 }),
    frame: () => {},
    pictured: () => ({ x: 0, y: 0, w: 1, h: 1 }),
    update: (next: HeadTurn) => {
      turn = log.includes(`${name} most 0.42`) ? { ...next, roll: Math.max(-0.42, Math.min(0.42, next.roll)) } : next
      log.push(name)
    },
    warm: (_: HeadTurn, seconds: number, still: boolean) => { log.push(`${name} ${still ? 'stills' : seconds > 0.2 ? 'rests' : 'warms'}`) },
    setFace: () => {},
    pictures: () => true,
    holding: () => ({ turn, ornaments: [{ key: 'star', past: false, moved: [[0, 0]] }] }),
    state: () => ({ name }),
    restore: (given: unknown) => (given as { name?: string })?.name === name,
    dispose: () => {},
  } as unknown as SidePainter
}

function sided(log: string[] = []): SidedPainter {
  const still = Buffer.from(new Int16Array(2 * 2 * 2 * 2).buffer).toString('base64')
  const bend = (yaws: [number, number], held: Record<string, ([number, number][] | null)[]>) => new HeadBend({ columns: 2, rows: 2, x: 0, y: 0, w: 1, h: 1, yaws, by: still, held })
  const sides: Side[] = [
    { ...RANGES[0]!, painter: painter(log, 'front'), bend: null },
    { ...RANGES[1]!, painter: painter(log, 'aside'), bend: bend([30, 73], { star: [[[0, 0]], [[20, 4]]] }) },
    { ...RANGES[2]!, painter: painter(log, 'side'), bend: bend([73, 90], { star: [null, null] }) },
  ]
  return new SidedPainter(sides)
}

const to = (yaw: number, roll = 0): HeadTurn => ({ yaw: yaw * DEG, nod: 0, roll })

test('a side is seen a little beyond where the next begins, so that a head standing there does not go to and fro', () => {
  assert.equal(sideSeen(RANGES, 31, 0), 0)
  assert.equal(sideSeen(RANGES, 32, 0), 1)
  assert.equal(sideSeen(RANGES, 29, 1), 1)
  assert.equal(sideSeen(RANGES, 28, 1), 0)
  assert.equal(sideSeen(RANGES, 120, 0), 2)
})

test('a nod goes on as it was from the front and leans the head from the side', () => {
  const front = turnedAside({ yaw: 10 * DEG, nod: 0.2, roll: 0.1 })
  close(front.nod, 0.2)
  close(front.roll, 0.1)
  for (const way of [-1, 1]) {
    const side = turnedAside({ yaw: way * 90 * DEG, nod: 0.2, roll: 0 })
    close(side.nod, 0)
    close(side.roll, -0.2 * way)
  }
})

const drawn = (head: SidedPainter) => head.pictures(() => {})

test('only the side seen plays, the next is made ready, and the one before is gone within a few frames', () => {
  const log: string[] = []
  const head = sided(log)
  head.update(to(20), 1 / 60, { cut: true })
  assert.deepEqual(log, ['front'])
  for (let i = 0; i < 22; i++) head.update(to(20), 1 / 60, {})
  assert.deepEqual(log.filter(did => did.startsWith('aside')), [...Array.from({ length: 20 }, () => 'aside rests'), 'aside warms', 'aside warms'])
  drawn(head)
  head.update(to(40), 1 / 60, {})
  assert.equal(head.bending().side, 1)
  assert.equal(head.bending().before!.side, 0)
  for (let i = 0; i < 4; i++) head.update(to(40), 1 / 60, {})
  assert.equal(head.bending().before, null)
  drawn(head)
  head.update(to(85), 1 / 60, { cut: true })
  assert.equal(head.bending().before, null)
  // One come to all at once hangs still.
  log.length = 0
  head.update(to(0), 1 / 60, {})
  assert.equal(log[0], 'front stills')
})

test('a head that trembles where a side is made ready does not begin it anew', () => {
  const log: string[] = []
  const head = sided(log)
  for (let i = 0; i < 60; i++) head.update(to(18 + (i % 2 ? 0.3 : -0.3)), 1 / 60, {})
  assert.equal(log.filter(did => did === 'aside rests').length, 20)
})

test('what gives way is what was drawn last, whatever came and went unseen', () => {
  const head = sided()
  head.update(to(20), 1 / 60, { cut: true })
  drawn(head)
  head.update(to(40), 1 / 60, {})
  for (let i = 0; i < 6; i++) head.update(to(20), 1 / 60, {})
  assert.equal(head.bending().side, 0)
  assert.equal(head.bending().before, null)
  head.update(to(40), 1 / 60, {})
  for (let i = 0; i < 4; i++) head.update(to(40), 1 / 60, {})
  head.update(to(85), 1 / 60, {})
  assert.equal(head.bending().side, 2)
  assert.equal(head.bending().before!.side, 0)
  const unseen = sided()
  unseen.update(to(40), 1 / 60, {})
  assert.equal(unseen.bending().before, null)
})

test('a side whose context is lost is not turned to', () => {
  const log = ['aside lost']
  const head = sided(log)
  head.update(to(40), 1 / 60, {})
  assert.equal(head.bending().side, 0)
  assert.equal(head.ready(), true)
  log.length = 0
  head.update(to(40), 1 / 60, {})
  assert.equal(head.bending().side, 1)
})

test('a head goes no further down or over from the side than from the front', () => {
  const head = sided()
  for (const yaw of [0, 50]) {
    head.update({ yaw: yaw * DEG, nod: 2, roll: -2 }, 1 / 60, { cut: true })
    const { turn } = head.holding()
    if (yaw > 0) assert.ok(turn.nod < 0.3 && turn.roll > -0.6)
  }
})

test('an ornament goes as the side tells, leans with the head, and is gone where that has none', () => {
  const head = sided()
  head.update(to(73), 1 / 60, { cut: true })
  assert.deepEqual(head.holding().ornaments[0], { key: 'star', past: false, moved: [[40, 8]] })
  head.update(to(73, 20 * DEG), 1 / 60, {})
  const [x, y] = head.holding().ornaments[0]!.moved[0]!
  close(x!, 50 * Math.cos(20 * DEG) + 8 * Math.sin(20 * DEG) - 10)
  close(y!, 8 * Math.cos(20 * DEG) - 50 * Math.sin(20 * DEG))
  head.update(to(90), 1 / 60, { cut: true })
  assert.equal(head.holding().ornaments[0]!.gone, true)
})

test('what was kept of one side is taken up by that alone', () => {
  const head = sided()
  head.update(to(50), 1 / 60, { cut: true })
  const kept = head.state()
  const other = sided()
  assert.equal(other.restore(kept), true)
  assert.equal(other.bending().side, 1)
  for (const wrong of [null, {}, { side: 7, turn: to(0), head: {} }, { side: 1, turn: to(NaN), head: { name: 'aside' } }, { side: 2, turn: to(0), head: { name: 'aside' } }]) assert.equal(other.restore(wrong), false)
})

test('with no time going by a side is there at once', () => {
  const head = sided()
  head.update(to(0), 0, { cut: true })
  drawn(head)
  for (const [yaw, side] of [[40, 1], [85, 2], [0, 0]] as const) {
    head.update(to(yaw), 0, {})
    drawn(head)
    assert.equal(head.bending().side, side)
    assert.equal(head.bending().before, null)
  }
})

test('nothing from before a cut gives way after it', () => {
  const head = sided()
  head.update(to(0), 1 / 60, { cut: true })
  drawn(head)
  head.update(to(25), 1 / 60, { cut: true })
  head.update(to(40), 1 / 60, {})
  assert.equal(head.bending().before, null)
})

test('a nod that leans the head further than it goes is told as far as it went', () => {
  const head = sided(['side most 0.42'])
  head.update({ yaw: 90 * DEG, nod: 0.2, roll: -0.42 }, 1 / 60, { cut: true })
  const { turn } = head.holding()
  close(turn.roll, -0.42)
  close(turn.nod, 0)
})
