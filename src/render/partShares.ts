import type { AtlasDensity } from './atlasSampling'
import type { Anime25DRenderableLayer, Anime25DRendererBindings } from './renderer'
import { AtlasSamplingProgram } from './atlasSamplingProgram'
import { anime25DLayerUsesOwnGeometry, createAnime25DRendererBindings } from './renderer'
import { compileProgram } from './webglRuntime'

/** What a part is drawn as in place of its colours: 1 in the channel of each group it is of, 0 in the others. */
export type PartShare = readonly [r: number, g: number, b: number]

/** As many groups of parts as a picture has colours. */
export const MOST_PART_GROUPS = 3

/** The role a layer is asked for by: a gesture's drawn arm, and the hand of it, are the arm as the portrait's own is. */
export function partRole(role: string): string {
  return role === 'arm-variant' || role === 'arm-variant-hand' ? 'handwear' : role
}

/** What a part of each role is drawn as, for `groups` of roles. */
export function partShares(groups: readonly (readonly string[])[]): (role: string) => PartShare {
  if (groups.length > MOST_PART_GROUPS) throw new RangeError(`at most ${MOST_PART_GROUPS} groups of parts, not ${groups.length}`)
  const of = [0, 1, 2].map(at => new Set(groups[at]?.map(partRole)))
  const shares = new Map<string, PartShare>()
  return (role) => {
    let share = shares.get(role)
    if (!share) {
      const asked = partRole(role)
      shares.set(role, share = [Number(of[0]!.has(asked)), Number(of[1]!.has(asked)), Number(of[2]!.has(asked))])
    }
    return share
  }
}

/** The roles there is something to draw of among `layers`, in drawing order; a neck under a `collar` that clips it has no mesh of its own. */
export function drawnRoles(layers: readonly Anime25DRenderableLayer[], collar: boolean): string[] {
  return [...new Set(layers.filter(layer => (layer.vao && layer.indexCount > 0) || !anime25DLayerUsesOwnGeometry(layer.renderKind, collar))
    .map(layer => partRole(layer.source.role)))]
}

/**
 * The layer program once more, drawing which part of the figure each pixel shows (FigurePlayer.renderParts): the same
 * layers, masks, order and blending, so the same coverage and the same hiding, but each layer in its share instead of
 * its colours. Made when first asked for.
 */
export class PartSharesProgram {
  private made: { program: WebGLProgram, bindings: Anime25DRendererBindings, sampling: AtlasSamplingProgram } | null = null
  private failed = false

  /**
   * The program and its bindings for these `shares`, with the figure's own masks (`own`) and the atlas read as
   * the figure's is; null where it does not link.
   */
  ready(gl: WebGL2RenderingContext, own: Readonly<Anime25DRendererBindings>, shares: (role: string) => PartShare, magnification: number, finer: Readonly<AtlasDensity> | undefined): { program: WebGLProgram, bindings: Anime25DRendererBindings } | null {
    if (this.failed || gl.isContextLost()) return null
    const shareOf = (layer: Anime25DRenderableLayer) => shares(layer.source.role)
    if (!this.made) {
      let program: WebGLProgram
      try {
        program = compileProgram(gl, true)
      }
      catch {
        this.failed = true
        return null
      }
      const bindings = createAnime25DRendererBindings(gl, program, shareOf)
      this.made = { program, bindings, sampling: new AtlasSamplingProgram(gl, program, bindings) }
    }
    const { program, bindings, sampling } = this.made
    Object.assign(bindings, { shareOf, eyeMask: own.eyeMask, clipMasks: own.clipMasks, finerSampler: own.finerSampler })
    sampling.update(magnification, finer)
    return { program, bindings }
  }

  /** The program alone: the masks and the sampler are the figure's. */
  dispose(gl: WebGL2RenderingContext): void {
    if (this.made) gl.deleteProgram(this.made.program)
    this.made = null
  }
}
