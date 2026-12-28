/** One is drawn on while the next head is made ready on the other. */
const KEPT = 2

/**
 * The canvases a player's painted heads are drawn on, one head after another on the same few. A page has only so many
 * contexts, 16 in WebKit, which counts one given back too until it is collected, and takes the oldest away, for good,
 * when there are more: with a new canvas for each head, a figure that changed heads often would lose its own.
 */
export class HeadCanvases {
  private readonly free: HTMLCanvasElement[] = []
  private closed = false

  take(): HTMLCanvasElement {
    while (this.free.length > 0) {
      const canvas = this.free.pop()!
      if (!contextOf(canvas)?.isContextLost()) return canvas
    }
    return document.createElement('canvas')
  }

  /** Takes back a canvas on which nothing is left. */
  giveBack(canvas: HTMLCanvasElement): void {
    if (contextOf(canvas)?.isContextLost()) return
    if (this.closed || this.free.length >= KEPT) return letGo(canvas)
    // A picture as large as the head was is not kept with it.
    canvas.width = canvas.height = 1
    this.free.push(canvas)
  }

  /** Lets go of all of them, and from now on of each that is given back. */
  close(): void {
    this.closed = true
    for (const canvas of this.free.splice(0)) letGo(canvas)
  }
}

function contextOf(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  return canvas.getContext('webgl2')
}

function letGo(canvas: HTMLCanvasElement): void {
  const gl = contextOf(canvas)
  if (gl && !gl.isContextLost()) gl.getExtension('WEBGL_lose_context')?.loseContext()
}
