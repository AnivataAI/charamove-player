// What a head painted in layers is to the vNext player: the player asks it for its picture and puts it on the figure's
// neck. head.ts makes one of a package of the player of src/index.ts; nothing here reads it, so that a page without
// such heads does not carry that player.

import type { Anime25DDriver } from '../motion/driver'
import type { Bent } from './bend'

/** The driver's values that belong to the figure below the neck, or that its pose gives. */
type Bodily = 'headYaw' | 'headPitch' | 'headRoll' | 'bodyLean' | 'torsoFollow' | 'torsoTurn' | 'bodyLift' | 'bodyPitch' | 'bust' | 'bustY' | 'armY' | 'armPos'
  | `armRaise${'L' | 'R'}` | `armSwing${'L' | 'R'}` | `hand${'Wave' | 'WaveRate' | 'WaveReach' | 'Point' | 'Chest' | 'Chin'}${'L' | 'R'}`
  | 'breathing' | 'torsoBreath' | 'idleSway' | 'followPointer' | 'thinking' | 'singing' | 'talking'

/** What a face does (docs/driver.json): lids, gaze, brows, mouth, stickers, and the hair's sway. */
export type VnextFace = Omit<Anime25DDriver, Bodily>

/** How the head is turned, against the picture's own plane, in radians: to the picture's right, face down, and leaning to its left. */
export interface HeadTurn { yaw: number, nod: number, roll: number }

/**
 * The pictures of a head: what hangs behind the figure, and all the rest, with what of the hair behind shows through the
 * top of the face. Each `over` is the hair alone that lies
 * over an ornament, or over several; `ears` the ears alone, that the arms of glasses go behind; and `face` the bare
 * face, with those, or while an ornament has gone past it.
 */
export type HeadPicture = 'back' | 'front' | 'face' | 'ears' | `over${number}`

/** An ornament the head's pictures leave to a surface of the figure's own. */
export interface HeldOrnament {
  /** What the figure's part calls it. */
  key: string
  /** The points of the drawing it is held by, the first where it is fixed; for glasses the two eyes. */
  at: readonly (readonly [number, number])[]
  /** It hangs behind the figure. */
  behind: boolean
  /** The picture of the hair that lies over it; null for none. */
  over: HeadPicture | null
  /** What of it goes on back along the head goes behind the ears. */
  ears: boolean
  /** Whether of that the left side in the picture, and the right, comes before the hair once the head has turned to show it. */
  arms: readonly [boolean, boolean]
  /** Whether it is glasses: worn before two eyes, with arms that go behind the face on the side turned away. */
  glasses: boolean
  /** Where its left arm in the picture, and the right one, lies on an ear, in the drawing; null for one that is held by none. */
  rests?: readonly [readonly [number, number] | null, readonly [number, number] | null]
  /** Of either arm that goes under some of the hair and over the rest with the head turned to show it, the picture of that some, null for none; `false` for one that goes by `over` and `arms`. */
  under: readonly [HeadPicture | null | false, HeadPicture | null | false]
}

/**
 * How far each of an ornament's points has been taken, in drawing pixels, right and down; and whether it has gone past the
 * face, which hides it there, or is `gone`, or hangs `behind` the head, with one drawn from the side. One with `fit` is worn before both eyes: it is narrowed across till its two points are as
 * far from each other as told, and leans as they do; and `rests` tells how far the ears have taken what lies on them.
 */
export interface Held { key: string, moved: [number, number][], past: boolean, gone?: true, behind?: true, fit?: true, rests?: [[number, number] | null, [number, number] | null] }

/** A part of the drawing, in drawing pixels. */
export interface Region { x: number, y: number, w: number, h: number }

/** A picture bent to be seen from a little beside where it was drawn (bend.ts): on its package's canvas, which `place` puts in the drawing, and leaning by `roll` about `pivot` with the head. */
export interface Bending { bent: Readonly<Bent>, place: Readonly<{ scale: number, x: number, y: number }>, pivot: readonly [number, number], roll: number }

/** A head made ready for one player. */
export interface HeadPainter {
  /** Sets how many pixels a drawing pixel gets, about; the pictures are to be asked for again. */
  resize: (scale: number) => void
  /** Tells what part of the drawing can be seen, by where its pictures lie: they need not cover more. */
  frame: (seen: Readonly<Region>) => void
  /**
   * Moves the head on by `seconds`. `face` is written as it is; without, the face eases to what setFace asked. `cut`
   * lets the head and its hair come to rest first, out of the wind, and ends a blink. `wind` is the pose's.
   */
  update: (turn: HeadTurn, seconds: number, options: { cut?: boolean, face?: Partial<VnextFace>, wind?: number }) => void
  setFace: (face: Partial<VnextFace>, immediate: boolean) => void
  /**
   * Draws its pictures as it stands and hands them over one by one, in whichever order comes cheapest; a canvas holds
   * its picture only during the call, and has nothing outside `within`, in its pixels: left, top, right and bottom. One with nothing behind the figure has its front alone. False, and none handed over, while it is not ready().
   */
  pictures: (take: (which: HeadPicture, canvas: HTMLCanvasElement, within?: Readonly<[number, number, number, number]>) => void) => boolean
  /** Whether it can be drawn: not while its context is lost, or if its atlas could not be read again after that. */
  ready: () => boolean
  /** The point it turns about on the neck, in the drawing. */
  pivot: readonly [number, number]
  /** The colour its face is outlined with, 0…255, if that is known: the line round the neck has it too. */
  ink?: readonly [number, number, number]
  /** The part of the drawing it can come to be in. */
  region: () => Region
  /** The part of the drawing its pictures cover: of its region at least what frame() told. */
  pictured: () => Region
  /**
   * Of one drawn from several sides, which of them its pictures are now and how those are bent; and `before`, while one
   * gives way to the next, the last whose pictures were handed over: which it is, where they lay in the drawing, how they are bent now, and how much the new one is there already.
   */
  bending?: () => { side: number, now: Bending | null, before: { side: number, pictured: Region, share: number, bending: Bending | null } | null }
  /** The ornaments it holds. */
  ornaments: readonly HeldOrnament[]
  /** How far the head is turned as it now stands, which may be less than it was asked, and where it has taken its ornaments. */
  holding: () => { turn: HeadTurn, ornaments: readonly Held[] }
  /** The head as last drawn, as data restore() draws again, also once it has been through JSON; null before. */
  state: () => unknown
  /** False for the state of another head. */
  restore: (state: unknown) => boolean
  dispose: () => void
}

/** A head as loaded: any number of players may open it. */
export interface VnextHead {
  /** `changed` is called when the head's context is lost, and when it can be drawn again: what ready() says has changed. */
  open: (changed: () => void) => Promise<HeadPainter>
}
