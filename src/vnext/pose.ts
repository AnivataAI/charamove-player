// How a vNext figure stands in a frame: plain numbers, angles in degrees, that a host writes, blends and stores.
// Left and right are the picture's, as the viewer sees it.

import type { Vec3 } from './math'
import { VnextPackageError } from './format'
import { mix } from './math'

export interface VnextArmPose {
  /**
   * Where the elbow is from the shoulder: a direction, x away from the body, y down, z away from the viewer when
   * positive. Hanging is [0.1225, 0.9925, 0]. Need not be of length one.
   */
  elbow: Vec3
  /** The forearm turned about the elbow by x, then y, then z: [180, 0, −6.6] hangs, [28, 0, −3] is raised. */
  forearm: Vec3
  /** The hand turned about the forearm: 38 as it hangs, 0 the back to the viewer. */
  twist: number
  /** The wrist bent forward, and sideways. */
  wrist: [number, number]
  /**
   * Index to little finger: knuckle, middle joint, end joint, spread. The thumb last: base, middle, end, across the
   * palm, roll, swing.
   */
  fingers: number[][]
  /** Whether thumb and first finger hold what cloth there is between their tips, from 0.5 up: it goes along till they let go. Without, they do not. */
  holds?: number
}

/** Where a foot is from where it was drawn: it stays there whatever the body does. Nothing on a figure without legs. */
export interface VnextFootPose {
  /** In drawing pixels: to the picture's right, up, toward the viewer. */
  x: number
  y: number
  z: number
  /** The toes down when positive, and turned to the picture's right. */
  pitch: number
  yaw: number
}

export interface VnextPose {
  /** The whole figure's turn, feet and all, positive to the picture's right. */
  turn: number
  /** The trunk's turn (positive to the picture's right), lean to the side (positive to its left) and lean forward. */
  yaw: number
  side: number
  forward: number
  /**
   * Where the hips are from where they were drawn, in drawing pixels to the picture's right, up and toward the viewer;
   * and how they are turned: right, sideways and forward. What is above goes along, but does not lean with them. The
   * knees bend by as much as the feet are nearer. Nothing on a figure without legs.
   */
  hip: { x: number, y: number, z: number, yaw: number, roll: number, tilt: number }
  leftFoot: VnextFootPose
  rightFoot: VnextFootPose
  /** Turned to the picture's right, leaning to its left, and face down, on top of the trunk. */
  head: { yaw: number, roll: number, nod: number }
  /** 0 breathed out, 1 breathed in. */
  breath: number
  left: VnextArmPose
  right: VnextArmPose
  /** How much of the figure's blood shows, 0…1; nothing on a figure without any. */
  blood: number
  /** A push on what hangs loose, −1…1 or so across the picture. */
  wind: number
}

/** Any of a pose's values, the rest left as they are. */
export type VnextPosePatch = Partial<Omit<VnextPose, 'head' | 'left' | 'right' | 'hip' | 'leftFoot' | 'rightFoot'>> & {
  hip?: Partial<VnextPose['hip']>
  leftFoot?: Partial<VnextFootPose>
  rightFoot?: Partial<VnextFootPose>
  head?: Partial<VnextPose['head']>
  left?: Partial<VnextArmPose>
  right?: Partial<VnextArmPose>
}

/** Fingers for the common shapes of a hand. */
export const VNEXT_HAND_SHAPES = {
  relaxed: [[18, 22, 12, -1], [22, 26, 14, -3], [27, 30, 15, -6], [32, 34, 16, -10], [22, 16, 14, 2, 0, 0]],
  soft: [[22, 30, 14, 0], [28, 36, 18, -4], [34, 42, 20, -9], [38, 44, 20, -16], [14, 12, 18, 18, 0, 0]],
  open: [[5, 8, 5, 2], [4, 7, 4, 0], [6, 8, 5, -4], [9, 11, 6, -9], [3, 4, 6, 8, 0, 0]],
  fist: [[78, 92, 48, -2], [82, 94, 48, -4], [84, 94, 48, -8], [86, 92, 46, -13], [34, 30, 38, 30, 0, 0]],
} as const satisfies Record<string, readonly (readonly number[])[]>

export function hangingArm(): VnextArmPose {
  return { elbow: [0.1225, 0.9925, 0], forearm: [180, 0, -6.6], twist: 38, wrist: [0, 0], fingers: VNEXT_HAND_SHAPES.relaxed.map(f => [...f]) }
}

export function standingFoot(): VnextFootPose {
  return { x: 0, y: 0, z: 0, pitch: 0, yaw: 0 }
}

/** Standing as drawn, both arms down. */
export function standingPose(): VnextPose {
  return { turn: 0, yaw: 0, side: 0, forward: 0, hip: { x: 0, y: 0, z: 0, yaw: 0, roll: 0, tilt: 0 }, leftFoot: standingFoot(), rightFoot: standingFoot(), head: { yaw: 0, roll: 0, nod: 0 }, breath: 0, left: hangingArm(), right: hangingArm(), blood: 0, wind: 0 }
}

/** `pose` with `patch`'s values in place of its own; neither is changed. */
export function patchPose(pose: Readonly<VnextPose>, patch: VnextPosePatch): VnextPose {
  const next = structuredClone({ ...pose, ...patch, hip: { ...pose.hip, ...patch.hip }, leftFoot: { ...pose.leftFoot, ...patch.leftFoot }, rightFoot: { ...pose.rightFoot, ...patch.rightFoot }, head: { ...pose.head, ...patch.head }, left: { ...pose.left, ...patch.left }, right: { ...pose.right, ...patch.right } })
  checkPose(next)
  return next
}

/** The pose `share` of the way from `a` to `b`. */
export function blendVnextPoses(a: Readonly<VnextPose>, b: Readonly<VnextPose>, share: number): VnextPose {
  return blend(a, b, share) as unknown as VnextPose
}

/** Closer to what was asked for than this, a value is there. */
const THERE = 1e-4

/** As blendVnextPoses, but a value all but at `b`'s is `b`'s: an eased pose arrives, and an arm that has is not worked out again. */
export function easeVnextPose(a: Readonly<VnextPose>, b: Readonly<VnextPose>, share: number): VnextPose {
  return blend(a, b, share, THERE) as unknown as VnextPose
}

type Tree = number | readonly Tree[] | { readonly [key: string]: Tree }
function blend(a: unknown, b: unknown, share: number, there = 0): Tree {
  if (typeof a === 'number') {
    const to = (b ?? a) as number
    const at = mix(a, to, share)
    return Math.abs(to - at) < there ? to : at
  }
  if (Array.isArray(a)) return a.map((v, i) => blend(v, (b as unknown[])[i], share, there))
  return Object.fromEntries(Object.entries(a as object).map(([key, v]) => [key, blend(v, (b as Record<string, unknown>)[key], share, there)]))
}

/** Throws a VnextPackageError naming the first value that is no number, or the finger that is short of one. */
export function checkPose(pose: Readonly<VnextPose>): void {
  const numbers = (values: readonly (number | undefined)[], length: number, field: string) => {
    if (values.length < length || !values.every(Number.isFinite)) throw new VnextPackageError(field, 'This pose is malformed')
  }
  // A frame stored by an older player has neither hips nor feet.
  const hip: Partial<VnextPose['hip']> = pose.hip ?? {}
  numbers([hip.x, hip.y, hip.z, hip.yaw, hip.roll, hip.tilt], 6, 'hip')
  for (const side of ['leftFoot', 'rightFoot'] as const) {
    const foot: Partial<VnextFootPose> = pose[side] ?? {}
    numbers([foot.x, foot.y, foot.z, foot.pitch, foot.yaw], 5, side)
  }
  numbers([pose.turn, pose.yaw, pose.side, pose.forward, pose.breath, pose.blood, pose.wind, pose.head.yaw, pose.head.roll, pose.head.nod], 10, 'pose')
  for (const side of ['left', 'right'] as const) {
    const arm = pose[side]
    numbers(arm.elbow, 3, `${side}.elbow`)
    if (Math.hypot(...arm.elbow) < 1e-6) throw new VnextPackageError(`${side}.elbow`, 'This pose has an elbow at its shoulder')
    numbers(arm.forearm, 3, `${side}.forearm`)
    numbers([arm.twist, ...arm.wrist], 3, `${side}.wrist`)
    numbers([arm.holds ?? 0], 1, `${side}.holds`)
    if (arm.fingers.length !== 5) throw new VnextPackageError(`${side}.fingers`, 'This pose needs five fingers')
    arm.fingers.forEach((finger, i) => {
      numbers(finger, i < 4 ? 4 : 6, `${side}.fingers[${i}]`)
    })
  }
}
