import type { Anime25DPlayback } from '../package/types'
import { resolveAnime25DLayerSemantics } from '../package/anime25dLayerSemantics'

/**
 * A package's layers with no brow of its head under its face (docs/format.md §5.2). An import orders the layers it cuts
 * a drawing into by how far off it finds each, and a brow half under the fringe can come out farther off than the face:
 * drawn there it would never be seen. Such brows are drawn just over the face, in their own order, still under all that
 * is drawn over the face; the rest stays as it is. The playback itself, where there is none.
 */
export function browsOverFace(playback: Anime25DPlayback): Anime25DPlayback {
  const { layers } = playback
  const is = (role: string) => (layer: typeof layers[number]) => {
    const own = resolveAnime25DLayerSemantics(layer)
    return own.role === role && own.group === 'head'
  }
  const face = layers.findIndex(is('face'))
  const under = layers.slice(0, Math.max(0, face))
  const brows = under.filter(is('eyebrow'))
  if (!brows.length) return playback
  return { ...playback, layers: [...under.filter(layer => !brows.includes(layer)), layers[face]!, ...brows, ...layers.slice(face + 1)] }
}
