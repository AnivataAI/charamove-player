// What is painted on a head's face but does not go with it as the head turns: the shadow a lock of hair casts there,
// which goes with that lock. A package made from a picture taken apart has each as a layer `facedetail-N` with a turn
// key of its own, `facedetail:N`. The other player gives a layer of that role the face's key, and lets it go on past
// the face's edge; but it knows pieces that take a key of their own, and layers cut to others, so it is told so here.

import type { Anime25DPlaybackDocument } from '../src/package/types'
import { drawingOf } from '../src/package/drawing'
import { readAnime25DPlayback, writeAnime25DPlayback } from '../src/package/packageFormat'

/** A layer painted on the face, by its name, and which it is. */
const ON_FACE = /^facedetail-(\d+)$/

/** The name its key has for a piece of the skin: one may not end in a number alone. */
const pieceOf = (n: string) => `skin:cast-n${n}`

/**
 * Has each such layer turn by its own key and show nowhere but on the face. A document with none is given back, and so
 * is one whose layers of that name have no key: they are of the face, and stay so. So does one the package itself says is
 * a piece, or cuts to another layer.
 */
export function castOnFace(document: Anime25DPlaybackDocument): { document: Anime25DPlaybackDocument, cast: string[] } {
  const keys = document.turnKeyforms ?? {}
  const given = readAnime25DPlayback(document)
  const drawing = drawingOf(given)
  const told = new Set(drawing?.clips?.flatMap(({ layers }) => layers))
  const numbers = new Map(given.layers.flatMap((layer) => {
    const n = layer.group === 'head' && layer.role === 'facedetail' && layer.piece === undefined && !told.has(layer.name) ? ON_FACE.exec(layer.name)?.[1] : undefined
    return n !== undefined && Object.hasOwn(keys, `facedetail:${n}`) ? [[layer.name, n] as const] : []
  }))
  const face = document.layers.filter(layer => layer.group === 'head' && layer.role === 'face').map(({ name }) => name)
  if (numbers.size === 0 || face.length === 0) return { document, cast: [] }
  // The first version whose packages say what a layer is cut to.
  const playback = writeAnime25DPlayback(given, 10)
  const taken = new Map([...numbers.values()].map(n => [`facedetail:${n}`, pieceOf(n)]))
  const cast = [...numbers.keys()]
  return {
    cast,
    document: {
      ...playback,
      layers: playback.layers.map(layer => numbers.has(layer.name) ? { ...layer, piece: pieceOf(numbers.get(layer.name)!) } : layer),
      turnKeyforms: Object.fromEntries(Object.entries(keys).map(([name, key]) => [taken.get(name) ?? name, key])),
      pieces: { version: 1, pieces: [...playback.pieces?.pieces ?? [], ...[...numbers].map(([name, n]) => ({ id: pieceOf(n), label: name, kind: 'body' as const, follow: 'own' as const, source: 'none' as const }))] },
      drawing: { ...drawing, version: 1, clips: [...drawing?.clips ?? [], { layers: cast, inside: [...new Set(face)] }] },
    },
  }
}
