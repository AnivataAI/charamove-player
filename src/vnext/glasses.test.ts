import type { VnextOrnament } from './format'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { alongHead, armsAway, armsNear, armsOf, armsOut, armsSeen, armsShown, beforeHead, COMING, frontsOf, restsOf, tipsGone, upTo, wayBack } from './glasses'

const DEG = Math.PI / 180

test('the arms of glasses are told from their rims, all the way to the hinge', () => {
  // Rims that curve back a little to either side, and an arm from there on the right only.
  const rims = Array.from({ length: 41 }, (_, i) => (i - 20) * 5).flatMap(x => [x, 0, -x * x / 600])
  const arm = Array.from({ length: 12 }, (_, i) => [98 + i * 0.3, 0, -20 - i * 7]).flat()
  const positions = Float32Array.from([...rims, ...arm])
  const glasses: VnextOrnament = { key: 'glasses', seat: { at: [0, 0, 0], out: [0, 0, 1], up: [0, 1, 0] }, box: [-100, -30, 100, 30], fine: 1 }
  const along = Array.from(alongHead(positions, glasses))
  assert.ok(along.slice(41).every(side => side === 1), 'all of the arm')
  assert.ok(along.slice(0, 41).filter(Boolean).length <= 2, 'and none of the rims but where it is hinged')
  assert.deepEqual(armsOf(Float32Array.from(along)).map(({ length }) => length > 0), [false, true])
  assert.ok(Array.from(beforeHead(positions, glasses)).length >= 41, 'the rims lie before the head')
  // Without an arm nothing goes on back.
  assert.ok(alongHead(Float32Array.from(rims), glasses).every(side => side === 0))
  // One bent down at its end is told by how near that is, up to twice as much and on to its tip.
  const bent = Array.from(alongHead(Float32Array.from([...positions, ...[1, 2, 3, 4].flatMap(i => [101.5, -i * 5, -97 - i])]), glasses)).slice(41)
  assert.deepEqual([bent[0], ...bent.slice(-5)], [1, 2, 2, 2, 2, 2])
  assert.ok(bent.every((v, i) => i === 0 || v >= bent[i - 1]!), String(bent))
})

test('an arm of glasses comes before the hair on the side turned to the viewer, and its end goes into it as the head is raised', () => {
  const at = (yaw: number, nod: number, arms = [true, true]) => armsShown(arms, { yaw: yaw * DEG, nod: nod * DEG })
  assert.deepEqual(at(0, 0).map(v => v + 0), [0, 0, 0])
  assert.deepEqual(at(20, 10).map(v => v + 0), [1, 0, 0])
  assert.deepEqual(at(-20, -10).map(v => v + 0), [0, 1, 1])
  assert.deepEqual(at(-20, -3, [true, false]).map(v => v + 0), [0, 0, 0])
})

test('how far back a vertex of an arm lies is told from its hinge on, whether the arm is a piece of its own or not', () => {
  // Rims of two rows; an arm of two rows with a hinge before it, which reaches in under the rim's end.
  const strip = (points: number[][]) => points.flatMap(([x, z]) => [[x!, 1, z!], [x!, -1, z!]]).flat()
  const quads = (from: number, count: number) => Array.from({ length: count - 1 }, (_, i) => from + i * 2).flatMap(v => [v, v + 1, v + 2, v + 2, v + 1, v + 3])
  const rims = Array.from({ length: 41 }, (_, i) => (i - 20) * 5).map(x => [x, -x * x / 600])
  const arm = [[92, -12], [99, -12], ...Array.from({ length: 11 }, (_, i) => [100, -20 - i * 8])]
  const positions = Float32Array.from([...strip(rims), ...strip(arm)])
  const glasses: VnextOrnament = { key: 'glasses', seat: { at: [0, 0, 0], out: [0, 0, 1], up: [0, 1, 0] }, box: [-100, -30, 100, 30], fine: 1 }
  const along = alongHead(positions, glasses)
  const own = [...quads(0, rims.length), ...quads(rims.length * 2, arm.length)]
  const way = Array.from(wayBack(positions, own, along, glasses))
  assert.ok(way.slice(0, rims.length * 2).every(v => v === 0), 'none of the rims')
  const its = way.slice(rims.length * 2)
  assert.deepEqual([its[0], its[2], its.at(-1)], [1, 1, 2], 'its hinge is the front of it')
  assert.ok(its.every((v, i) => i === 0 || v >= its[i - 1]!), String(its))
  assert.ok(Math.abs(its[2 * 7]! - (1 + (20 + 5 * 8 - 12) / 88)) < 1e-6)
  // Moved by its rest an arm stays straight: as much of that as it is on the way there, and all of it from there on.
  const rests = (z: number) => restsOf(positions, own, { ...glasses, armRests: [null, [100, 0, z]] })
  const far = (z: number) => Array.from(rests(z).shares)
  const shares = far(-68)
  assert.ok(shares.slice(0, rims.length * 2).every(v => v === 0), 'none of the rims')
  const back = shares.slice(rims.length * 2)
  arm.forEach(([, z], i) => assert.ok(Math.abs(back[i * 2]! - Math.min(1, (-12 - z!) / 56)) < 1e-6, String(back)))
  // What is fixed to it goes just as far, between its vertices too; and what is fixed to a rim does not, however far back.
  const { at } = rests(-68)
  for (const z of [-12, -31, -50, -68, -90]) assert.ok(Math.abs(at([101, 2, z]) - Math.min(1, (-12 - z) / 56)) < 1e-6, String(at([101, 2, z])))
  assert.equal(at([-100, 1, -16]), 0)
  assert.ok(Math.abs(at([90, 1, -13.5])) < 1e-9)
  // One said to lie on the ear at its hinge does not come off that; one of the other side alone moves nothing here.
  assert.ok(Math.abs(far(-13)[rims.length * 2 + 4]! - 8 / 22) < 1e-6)
  assert.ok(restsOf(positions, own, { ...glasses, armRests: [[-100, 0, -68], null] }).shares.every(v => v === 0))
  // Joined to the rims it is told by itself, and starts where it is seen to.
  const joined = wayBack(positions, [...own, rims.length * 2 - 1, rims.length * 2 - 2, rims.length * 2], along, glasses)
  assert.ok(Array.from(joined).every((v, i) => v === 0 ? along[i] === 0 : along[i] !== 0))
  // And that whatever of its end is a piece of its own.
  const cut = [...own.slice(0, -12), ...own.slice(-6), rims.length * 2 - 1, rims.length * 2 - 2, rims.length * 2]
  assert.deepEqual(wayBack(positions, cut, along, glasses), joined)
  // A small piece beside its hinge, a screw say, does not stand for it.
  const screwed = Float32Array.from([...positions, ...strip([[101, -21], [101, -27]])])
  const screw = quads(positions.length / 3, 2)
  const besides = wayBack(screwed, [...own, rims.length * 2 - 1, rims.length * 2 - 2, rims.length * 2, ...screw], alongHead(screwed, glasses), glasses)
  assert.deepEqual(besides.slice(0, joined.length), joined)
  // With the glasses turned about their own height it is told as well, hinge and all.
  const turned = positions.slice()
  const [c, s] = [Math.cos(0.5), Math.sin(0.5)]
  for (let o = 0; o < turned.length; o += 3) [turned[o], turned[o + 2]] = [positions[o]! * c + positions[o + 2]! * s, positions[o + 2]! * c - positions[o]! * s]
  const seat = { ...glasses.seat, out: [s, 0, c] as [number, number, number] }
  const turnedWay = Array.from(wayBack(turned, own, along, { ...glasses, seat }))
  assert.ok(turnedWay.every((v, i) => Math.abs(v - way[i]!) < 1e-4), String(turnedWay))
  // The other way about it is on the left.
  const left = positions.map((v, o) => o % 3 === 0 ? -v : v)
  assert.deepEqual(Array.from(wayBack(left, own, alongHead(left, glasses), glasses), v => -v + 0), way)
  // What of it comes before the hair is looked at by itself.
  const fronts = (left: number, right: number) => frontsOf(Float32Array.from(way), own, [left, right]).map(({ length }) => length)
  assert.deepEqual(fronts(1, 0), [0, 0])
  assert.deepEqual(fronts(0, 1), [0, its.length], 'to its very end')
  assert.deepEqual([0, 0.25, 1].map(upTo), [0, 1.25, 3])
  assert.deepEqual(fronts(0, 0.5), [0, its.filter(v => v < 1.5).length + 2], 'with the first behind it, which its end is drawn to')
})

test('an arm told what hair it goes under comes out on from its front as the head turns to show it, and not before', () => {
  for (const fronts of [[0, 0], [0.04, 0.4], [1, 0.16]]) {
    const at = (yaw: number, told = [true, true]) => armsOut(fronts, told, yaw * DEG)
    assert.deepEqual(at(0), fronts)
    for (const [i, side] of [[0, 1], [1, -1]] as const) {
      const turned = Array.from({ length: 121 }, (_, k) => at(side * k / 4))
      // Ever more of it, by little at a time; the other stays as it was.
      turned.slice(1).forEach((out, k) => {
        const more = out[i] - turned[k]![i]
        assert.ok(more >= 0 && more < 0.05, `${more} at ${(k + 1) / 4}°`)
        assert.equal(out[1 - i], fronts[1 - i])
      })
      // All of it, and what goes over into the hair past its tip, on a head too that has no keys for its turn and turns no further than this.
      assert.ok(Math.abs(at(side * 11)[i] - COMING - 1) < 1e-9)
    }
    // One that is told nothing is its front alone, however the head is turned.
    assert.deepEqual([at(-20, [false, false]), at(20, [false, false])], [fronts, fronts])
  }
})

test('one so told is as near as its front straight on, and all the way near before much of it is out', () => {
  const told = [true, true]
  assert.deepEqual([0, 20].map(yaw => armsNear(told, yaw * DEG)[1]), [0, 0])
  assert.deepEqual([armsNear(told, 2 * DEG), armsNear(told, -2 * DEG), armsNear([false, false], 2 * DEG)], [[1, 0], [0, 1], [0, 0]])
  assert.ok(armsSeen(2 * DEG)[0] < 0.12)
  assert.deepEqual([0, 11, -11].map(yaw => armsSeen(yaw * DEG)), [[0, 0], [1, 0], [0, 1]])
})

test('the end of an arm painted on an ear goes as the arm itself comes out, and stays where that never does', () => {
  for (const yaw of [-20, -5, 0, 5, 20].map(yaw => yaw * DEG)) {
    assert.deepEqual(tipsGone([false, true], [[], ['a lock']], yaw), armsSeen(yaw))
    assert.deepEqual(tipsGone([true, true], [null, null], yaw), armsShown([true, true], { yaw, nod: 0 }).slice(0, 2))
    assert.deepEqual(tipsGone([true, true], undefined, yaw), tipsGone([true, true], [null, null], yaw))
    assert.deepEqual(tipsGone(undefined, undefined, yaw), [0, 0])
  }
})

test('an arm goes behind the face on the side turned away', () => {
  assert.deepEqual([0, 20, -20].map(yaw => armsAway(yaw * DEG)), [[0, 0, 0, 0], [0, 1, 0, 1], [1, 0, 1, 0]])
  // A head without keys for its turn turns no further than this.
  assert.deepEqual(armsAway(11 * DEG), [0, 1, 0, 1])
  const [, front, , rest] = armsAway(2 * DEG)
  assert.ok(front > 0 && front < rest && rest < 1)
})
