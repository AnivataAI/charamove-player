/** As many as are put by, at least: one is drawn on while the next head is made ready on another, and two figures may change at once. */
const KEPT = 2

/**
 * The canvases painted heads are drawn on, one head after another on the same few. A page has only so many contexts, 16
 * in WebKit, which counts one let go of too until it is collected, and takes the oldest away, for good, when there are
 * more: with a new canvas for each head, a figure that changed heads often would lose its own. All the page's players
 * share those put by, so that many figures do not keep some each.
 */
export class HeadCanvases {
  private readonly free: HTMLCanvasElement[] = []
  private players = 0
  private kept = KEPT

  /** Called by a player before its first head. */
  enter(): void {
    this.players++
  }

  /** And when it is disposed of: with the last of them goes all that is put by, and what is given back afterwards. */
  leave(): void {
    if (--this.players > 0) return
    for (const canvas of this.free.splice(0)) letGo(canvas)
    this.kept = KEPT
  }

  /** Told of a head drawn on so many at once: the next like it is to find them. */
  expect(together: number): void {
    this.kept = Math.max(this.kept, together)
  }

  take(): HTMLCanvasElement {
    while (this.free.length > 0) {
      const canvas = this.free.pop()!
      if (!contextOf(canvas)!.isContextLost()) return canvas
    }
    const canvas = document.createElement('canvas')
    // What a stage would ask for (stage.ts), but for smoothed edges: a head's layers are soft at theirs.
    canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, stencil: true, antialias: false, preserveDrawingBuffer: true, powerPreference: 'low-power' })
    return canvas
  }

  /** Takes back a canvas on which nothing is left. One that no stage came to be on is not used again, whatever context it may have by then. */
  giveBack(canvas: HTMLCanvasElement, staged: boolean): void {
    if (contextOf(canvas)?.isContextLost() ?? true) return
    if (!staged || this.players === 0 || this.free.length >= this.kept) return letGo(canvas)
    // A picture as large as the head was is not kept with it.
    canvas.width = canvas.height = 1
    this.free.push(canvas)
  }
}

export const HEAD_CANVASES = new HeadCanvases()

/** The one take() made; asked for on a canvas without, it is made here, and not as a stage needs it. */
function contextOf(canvas: HTMLCanvasElement): WebGL2RenderingContext | null {
  return canvas.getContext('webgl2')
}

function letGo(canvas: HTMLCanvasElement): void {
  contextOf(canvas)?.getExtension('WEBGL_lose_context')?.loseContext()
}
