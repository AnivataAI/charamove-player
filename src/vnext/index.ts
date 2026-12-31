// The vNext player: a figure of layered surfaces on a shared skeleton with a modelled hand (docs/vnext-format.md).
// It stands beside the player of src/index.ts and shares with it its errors and, for a figure given one, its painted head
// (head.ts, which a page imports for itself: only then does it carry that player too). In development: names and
// shapes here change without notice.

export type { HeadPainter, VnextFace, VnextHead } from './face'
export type { VnextArm, VnextHandManifest, VnextManifest, VnextPart } from './format'
export { readVnextHandManifest, readVnextManifest, VNEXT_FORMAT, VNEXT_HAND_FORMAT, VNEXT_VERSION, VnextPackageError } from './format'
export type { VnextUnread } from './garment'
export { unreadGarments, unreadInWords } from './garment'
export type { VnextFigure, VnextHand } from './load'
export { closeVnext, loadVnextFigure, loadVnextHand } from './load'
export type { VnextCloth } from './motion'
export type { VnextFrame, VnextPlayerOptions } from './player'
export { VnextPlayer } from './player'
export type { VnextArmPose, VnextFootPose, VnextPose, VnextPosePatch } from './pose'
export { blendVnextPoses, hangingArm, patchPose, standingFoot, standingPose, VNEXT_HAND_SHAPES } from './pose'
export type { VnextView } from './renderer'
