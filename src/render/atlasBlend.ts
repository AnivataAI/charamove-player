import type { AtlasPixelPatch } from './webglRuntime'
import { ANIME25D_ATLAS_MIP_GUTTER_PX, anime25DAtlasMaxMipLevel } from './webglRuntime'

/**
 * Other colours for some pixels of an atlas's texture (createAtlasTexture), which can be gone over to by degrees: a
 * patch's own alpha is how much of its colour a pixel has in the end. The atlas's alpha stays as it is, and with none of
 * the patch its pixels are to the bit what they were.
 */
export class AtlasBlend {
  /** What is under each patch, premultiplied, as the card has it. */
  private readonly under: Uint8Array[]
  private readonly shares: number[]

  constructor(private readonly gl: WebGL2RenderingContext, private readonly texture: WebGLTexture, private readonly patches: readonly AtlasPixelPatch[]) {
    const frame = gl.createFramebuffer()
    const last = gl.getParameter(gl.FRAMEBUFFER_BINDING) as WebGLFramebuffer | null
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame)
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
    this.under = patches.map(({ x, y, width, height }) => {
      const pixels = new Uint8Array(width * height * 4)
      gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      return pixels
    })
    gl.bindFramebuffer(gl.FRAMEBUFFER, last)
    gl.deleteFramebuffer(frame)
    this.shares = patches.map(() => 0)
  }

  /** Goes over to each patch by so much, 0 to 1. */
  set(shares: readonly number[]): void {
    const { gl, patches } = this
    // In as many steps as a colour has.
    const next = patches.map((_, i) => Math.round(Math.max(0, Math.min(1, shares[i] ?? 0)) * 255) / 255)
    if (next.every((share, i) => share === this.shares[i])) return
    gl.activeTexture(gl.TEXTURE0)
    gl.bindTexture(gl.TEXTURE_2D, this.texture)
    // They are premultiplied already (uploadPatches does the same).
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 0)
    patches.forEach(({ x, y, width, height, pixels }, i) => {
      if (next[i] === this.shares[i]) return
      gl.texSubImage2D(gl.TEXTURE_2D, 0, x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, blended(this.under[i], pixels, next[i]))
      this.shares[i] = next[i]
    })
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, 1)
    if (anime25DAtlasMaxMipLevel(ANIME25D_ATLAS_MIP_GUTTER_PX) > 0) gl.generateMipmap(gl.TEXTURE_2D)
  }
}

/** `under`, premultiplied, gone over to the straight colours of `over` by `share` of the alpha those have; its own alpha stays. */
export function blended(under: Uint8Array, over: Uint8ClampedArray, share: number): Uint8Array {
  const out = under.slice()
  for (let i = 0; i < out.length; i += 4) {
    const by = over[i + 3] / 255 * share
    if (by === 0) continue
    const alpha = under[i + 3] / 255
    for (let c = 0; c < 3; c++) out[i + c] = Math.round(under[i + c] + (over[i + c] * alpha - under[i + c]) * by)
  }
  return out
}
