// A head drawn from several sides: one package for each, all with one face. The one drawn nearest to how the head is
// turned is played, bent the rest of the way (bend.ts), and where another comes nearer that takes over within a few
// frames. Only the one seen moves; the next is given a moment to let its hair hang before it is.

import type { HeadBend } from './bend'
import type { Bending, HeadPainter, HeadTurn, Held, HeldOrnament, Region, VnextFace } from './face'
import { clamp, DEG, smoothstep } from './math'

/** One side as it is played. */
export interface SidePainter extends HeadPainter {
  /** Its hair goes on by `seconds` in that turn, unseen, and the face is left as it is; `still` lets it come to rest first. */
  warm: (turn: HeadTurn, seconds: number, still: boolean) => void
  /** The place of its package's canvas in the drawing. */
  readonly place: Readonly<{ scale: number, x: number, y: number }>
}

export interface Side {
  painter: SidePainter
  /** From which turn to which it is seen, in degrees to the picture's right. */
  from: number
  to: number
  /** Null for the one from the front, which turns by itself. */
  bend: HeadBend | null
}

/** How much further than where another begins a side is still seen, in degrees: a head that stands right there does not go to and fro. */
const LINGER = 1.25
/** How long one takes to give way to the next, in seconds. */
const GIVES_WAY = 0.06
/** How far from where a side begins it is made ready, in degrees. */
const NEARLY = 12
/** From this turn to this, in degrees, a nod comes to be seen from the side: the head leans in the picture in place of going up and down. */
const ASIDE = [28, 62] as const

/** How a side is to be turned for a head turned so: the turn itself is in its picture. */
export function turnedAside({ yaw, nod, roll }: HeadTurn): HeadTurn {
  const aside = smoothstep(ASIDE[0], ASIDE[1], Math.abs(yaw) / DEG)
  return { yaw: 0, nod: nod * (1 - aside * (1 - Math.cos(yaw))), roll: roll - nod * Math.sin(yaw) * aside }
}

/** Which side is seen with the head turned by `yaw` degrees, if `last` was. */
export function sideSeen(sides: readonly Pick<Side, 'from' | 'to'>[], yaw: number, last: number): number {
  const { from, to } = sides[last]!
  if (yaw >= from - LINGER && yaw <= to + LINGER) return last
  const away = sides.map(side => Math.max(side.from - yaw, yaw - side.to, 0))
  return away.indexOf(Math.min(...away))
}

interface SidedState { side: number, turn: HeadTurn, head: unknown }

export class SidedPainter implements HeadPainter {
  private seen = 0
  private before: { side: number, pictured: Region, share: number } | null = null
  private turn: HeadTurn = { yaw: 0, nod: 0, roll: 0 }
  private readonly warmed = new Set<number>()
  readonly pivot
  readonly ink
  readonly ornaments: readonly HeldOrnament[]

  /** The first of them is the one from the front, which tells of the ornaments. */
  constructor(private readonly sides: readonly Side[]) {
    const { painter } = sides[0]!
    this.pivot = painter.pivot
    if (painter.ink) this.ink = painter.ink
    this.ornaments = painter.ornaments
  }

  private get now(): Side {
    return this.sides[this.seen]!
  }

  ready(): boolean {
    return this.sides.every(({ painter }) => painter.ready())
  }

  resize(scale: number): void {
    for (const { painter } of this.sides) painter.resize(scale)
    this.before = null
  }

  region(): Region {
    const all = this.sides.map(({ painter }) => painter.region())
    const [x, y] = [Math.min(...all.map(r => r.x)), Math.min(...all.map(r => r.y))]
    return { x, y, w: Math.max(...all.map(r => r.x + r.w)) - x, h: Math.max(...all.map(r => r.y + r.h)) - y }
  }

  frame(seen: Readonly<Region>): void {
    const { painter, bend } = this.now
    // What is seen at the edge was drawn as far beyond it as it is bent.
    const more = bend ? bend.at(this.turn.yaw / DEG).most * painter.place.scale : 0
    painter.frame({ x: seen.x - more, y: seen.y - more, w: seen.w + more * 2, h: seen.h + more * 2 })
  }

  pictured(): Region {
    return this.now.painter.pictured()
  }

  update(turn: HeadTurn, seconds: number, options: { cut?: boolean, face?: Partial<VnextFace>, wind?: number }): void {
    const { sides } = this
    const yaw = clamp(turn.yaw / DEG, Math.min(...sides.map(side => side.from)), Math.max(...sides.map(side => side.to)))
    const next = sideSeen(sides, yaw, this.seen)
    if (this.before) this.before.share += seconds / GIVES_WAY
    if (this.before && this.before.share >= 1) this.before = null
    if (next !== this.seen) {
      this.before = options.cut ? null : { side: this.seen, pictured: this.pictured(), share: Math.min(0.99, seconds / GIVES_WAY) }
      this.seen = next
    }
    if (options.cut) this.before = null
    this.turn = { ...turn, yaw: yaw * DEG }
    const turned = (side: Side) => side.bend ? turnedAside(this.turn) : this.turn
    this.now.painter.update(turned(this.now), seconds, options)
    if (!this.now.bend) this.turn = { ...this.turn, yaw: this.now.painter.holding().turn.yaw }
    for (const [i, side] of sides.entries()) {
      const near = i !== this.seen && !options.cut && Math.max(side.from - yaw, yaw - side.to) < NEARLY
      if (near) side.painter.warm(turned(side), seconds, !this.warmed.has(i))
      if (near || i === this.seen) this.warmed.add(i)
      else this.warmed.delete(i)
    }
  }

  setFace(face: Partial<VnextFace>, immediate: boolean): void {
    // They share it.
    this.now.painter.setFace(face, immediate)
  }

  pictures(take: Parameters<HeadPainter['pictures']>[0]): boolean {
    return this.now.painter.pictures(take)
  }

  bending(): ReturnType<NonNullable<HeadPainter['bending']>> {
    const of = (i: number): Bending | null => {
      const { bend, painter } = this.sides[i]!
      return bend && { bent: bend.at(this.turn.yaw / DEG), place: painter.place, pivot: this.pivot, roll: painter.holding().turn.roll }
    }
    const { before } = this
    return { side: this.seen, now: of(this.seen), before: before && { pictured: before.pictured, share: before.share, bending: of(before.side) } }
  }

  holding(): { turn: HeadTurn, ornaments: readonly Held[] } {
    const { bend, painter } = this.now
    const held = painter.holding()
    if (!bend) return held
    const { scale } = painter.place
    // It is told upright, and leans with the picture.
    const [cos, sin] = [Math.cos(held.turn.roll), -Math.sin(held.turn.roll)]
    const [px, py] = this.pivot
    return { turn: this.turn, ornaments: this.ornaments.map(({ key, at }) => {
      const moved = bend.heldAt(key, this.turn.yaw / DEG)
      if (moved?.length !== at.length) return { key, past: false, gone: true, moved: at.map(() => [0, 0]) }
      return { key, past: false, ...(bend.hangsBehind(key) && { behind: true as const }), moved: at.map(([x, y], k): [number, number] => {
        const [across, down] = [x + moved[k]![0] * scale - px, y + moved[k]![1] * scale - py]
        return [px + across * cos - down * sin - x, py + across * sin + down * cos - y]
      }) }
    }) }
  }

  state(): unknown {
    const head = this.now.painter.state()
    return head && { side: this.seen, turn: this.turn, head } satisfies SidedState
  }

  restore(given: unknown): boolean {
    const { side, turn, head } = (given ?? {}) as Partial<SidedState>
    if (!Number.isInteger(side) || !this.sides[side!] || !turn || ![turn.yaw, turn.nod, turn.roll].every(Number.isFinite)) return false
    if (!this.sides[side!]!.painter.restore(head)) return false
    this.seen = side!
    this.turn = turn
    this.before = null
    return true
  }

  dispose(): void {
    for (const { painter } of this.sides) painter.dispose()
  }
}
