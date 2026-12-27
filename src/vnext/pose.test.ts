import type { VnextPose } from './pose'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { blendVnextPoses, checkPose, easeVnextPose, patchPose, standingPose, VNEXT_HAND_SHAPES } from './pose'

test('a patch changes what it names and leaves the pose it was given', () => {
  const pose = standingPose()
  const next = patchPose(pose, { yaw: 12, head: { nod: 5 }, left: { twist: 0, fingers: VNEXT_HAND_SHAPES.fist.map(f => [...f]) } })
  assert.deepEqual(pose, standingPose())
  assert.deepEqual([next.yaw, next.head, next.left.twist], [12, { yaw: 0, roll: 0, nod: 5 }, 0])
  assert.deepEqual(next.right, pose.right)
  next.right.fingers[0]![0] = 99
  assert.deepEqual(pose, standingPose())
})

test('a blend ends on its two poses and is half way between them', () => {
  const a = standingPose()
  const b = patchPose(a, { yaw: 20, wind: 1, right: { elbow: [0.5, 0.5, -0.5], forearm: [28, 0, -3] } })
  assert.deepEqual(blendVnextPoses(a, b, 0), a)
  assert.deepEqual(blendVnextPoses(a, b, 1), b)
  const half = blendVnextPoses(a, b, 0.5)
  assert.deepEqual([half.yaw, half.wind, half.right.forearm[0]], [10, 0.5, 104])
})

test('an eased pose arrives', () => {
  const to = patchPose(standingPose(), { yaw: 20, left: { twist: 0, elbow: [0.55, 0.75, -0.35] } })
  let at = standingPose()
  let frames = 0
  for (; at.left.twist !== 0 || at.yaw !== 20; frames++) {
    assert.ok(frames < 200)
    at = easeVnextPose(at, to, 0.12)
  }
  assert.ok(frames > 20)
  assert.deepEqual(at, to)
})

test('a pose that cannot be drawn is refused by name', () => {
  const refused = (field: string, patch: Parameters<typeof patchPose>[1]) => assert.throws(() => patchPose(standingPose(), patch), { name: 'VnextPackageError', field })
  refused('pose', { yaw: Number.NaN })
  refused('left.elbow', { left: { elbow: [0, 0, 0] } })
  refused('right.fingers', { right: { fingers: [[0, 0, 0, 0]] } })
  refused('left.fingers[4]', { left: { fingers: [...VNEXT_HAND_SHAPES.open.slice(0, 4).map(f => [...f]), [1, 2, 3, 4]] } })
  // As a frame stored before there were legs has it.
  for (const field of ['hip', 'leftFoot', 'rightFoot'] as const) {
    const old: Partial<VnextPose> = standingPose()
    delete old[field]
    assert.throws(() => checkPose(old as VnextPose), { name: 'VnextPackageError', field })
  }
  for (const shape of Object.values(VNEXT_HAND_SHAPES)) checkPose(patchPose(standingPose(), { left: { fingers: shape.map(f => [...f]) } }))
})
