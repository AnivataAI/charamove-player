// Which way a painted head goes by its keys: a head whose picture for one side was drawn turned to the other has nothing
// wrong with it straight on, and what is worn on it lies across its eyes once it is turned.

import type { Anime25DPlayback } from '../src/package/types'
import { bindTurnKeyform, turnKeyformOffset } from '../src/head/turnKeyforms'

/** With the head all the way round the tip of the nose moves at least this far, of how far the ears are from each other, against the middle between them. */
const LEAST = 0.04
/** Ears are this many of the face's widths from each other; else that is not where they are, as in a layer as wide as the canvas. */
const APART = [0.5, 1.5] as const

type Drawn = Pick<Anime25DPlayback, 'layers' | 'turnKeyforms'>

/**
 * How far the tip of the nose moves to the picture's right from where it was, against the middle between the ears and of how
 * far these are from each other, by the keys for the head turned all the way to the right, and to the left. Null for a
 * head without a nose, two ears or keys for them, where that cannot be told.
 */
export function turnsOf({ layers, turnKeyforms }: Drawn): { right: number, left: number } | null {
  const width = Math.max(0, ...layers.filter(({ role }) => role === 'face').map(({ w }) => w))
  const nose = layers.filter(({ role }) => role === 'nose').sort((a, b) => b.y + b.h - a.y - a.h)[0]
  const ears = layers.filter(({ role }) => role === 'ears')
  if (!nose || ears.length === 0) return null
  // One layer may show both of them, one at either edge.
  const middles = ears.map(layer => ({ layer, x: layer.x + layer.w / 2, y: layer.y + layer.h / 2 })).sort((a, b) => a.x - b.x)
  const [one, other] = ears.length > 1
    ? [middles[0]!, middles.at(-1)!]
    : [{ ...middles[0]!, x: ears[0]!.x }, { ...middles[0]!, x: ears[0]!.x + ears[0]!.w }]
  const apart = other.x - one.x
  if (!(apart > width * APART[0] && apart < width * APART[1])) return null
  const points = [{ layer: nose, x: nose.x + nose.w / 2, y: nose.y + nose.h }, one, other]
  const bound = points.map(({ layer, x, y }) => bindTurnKeyform(turnKeyforms, layer, Float32Array.of(x, y)))
  if (!bound.every(each => each !== null)) return null
  const at = (amount: number) => {
    const [tip, a, b] = bound.map((each) => {
      const by = { x: 0, y: 0 }
      turnKeyformOffset(each, 0, amount, by)
      return by.x
    }) as [number, number, number]
    return (tip - (a + b) / 2) / apart
  }
  return { right: at(1), left: at(-1) }
}

/** What there is to say of how a head turns; null where it turns as it is to. It refuses one that does not turn to both sides. */
export function turnReport(playback: Drawn): string | null {
  if (!playback.turnKeyforms) return 'no keys for a turned head: its turn is worked out from the front drawing, 11° at most to either side, and glasses go with their own layer, not with the eyes'
  const turns = turnsOf(playback)
  if (!turns) return 'its keys for a turned head are not checked: that takes a nose and two ears that have them'
  const { right, left } = turns
  if (right >= LEAST && left <= -LEAST) return null
  const told = (share: number) => `${Math.abs(share * 100).toFixed(1)}% to the ${share < 0 ? 'left' : 'right'}`
  throw new Error(`the head does not turn to both sides: turned to the right the tip of its nose moves ${told(right)}, against the middle between its ears and of how far those are apart, and turned to the left ${told(left)}. Each is to be at least ${LEAST * 100}% to its own side; one of its turned pictures may be drawn the wrong way`)
}
