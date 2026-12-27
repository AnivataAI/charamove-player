// The vNext player: a figure of layered surfaces on a shared skeleton with a modelled hand (docs/vnext-format.md).
// It stands beside the player of src/index.ts and shares nothing with it but its errors. In development: names and
// shapes here change without notice.

export type { VnextArm, VnextHandManifest, VnextManifest, VnextPart } from './format'
export { readVnextHandManifest, readVnextManifest, VNEXT_FORMAT, VNEXT_HAND_FORMAT, VNEXT_VERSION, VnextPackageError } from './format'
export type { VnextFigure, VnextHand } from './load'
export { closeVnext, loadVnextFigure, loadVnextHand } from './load'
export type { VnextFrame, VnextPlayerOptions } from './player'
export { VnextPlayer } from './player'
export type { VnextArmPose, VnextPose, VnextPosePatch } from './pose'
export { blendVnextPoses, hangingArm, patchPose, standingPose, VNEXT_HAND_SHAPES } from './pose'
export type { VnextView } from './renderer'
