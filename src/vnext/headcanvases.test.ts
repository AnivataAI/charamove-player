import assert from 'node:assert/strict'
import { test } from 'node:test'
import { HeadCanvases } from './headcanvases'

test('heads are drawn on the same few canvases, and none is given a context that is lost', (t) => {
  class Canvas {
    width = 300
    height = 150
    lost = 0
    readonly gl = { isContextLost: () => this.lost > 0, getExtension: () => ({ loseContext: () => void this.lost++ }) }
    getContext = () => this.gl
  }
  const made: Canvas[] = []
  const { document } = globalThis
  globalThis.document = { createElement: () => made[made.push(new Canvas()) - 1] } as unknown as Document
  t.after(() => void (globalThis.document = document))
  const canvases = new HeadCanvases()
  canvases.enter()

  // The next head is made ready before the one there is let go.
  let on = canvases.take()
  for (let i = 0; i < 40; i++) {
    const next = canvases.take()
    assert.notEqual(next, on)
    canvases.giveBack(on, true)
    on = next
  }
  assert.equal(made.length, 2)
  assert.deepEqual(made.map(canvas => canvas.lost), [0, 0])
  canvases.giveBack(on, true)
  assert.deepEqual(made.map(canvas => [canvas.width, canvas.height]), [[1, 1], [1, 1]])

  // Several asked for at once have one each; no more are kept than are needed.
  const four = Array.from({ length: 4 }, () => canvases.take())
  assert.equal(new Set(four).size, 4)
  for (const canvas of four) canvases.giveBack(canvas, true)
  assert.deepEqual(made.map(canvas => canvas.lost).toSorted(), [0, 0, 1, 1])

  // One lost while it was put by, or while it was drawn on, is not used again, nor lost once more.
  const kept = made.filter(canvas => canvas.lost === 0)
  for (const canvas of kept) canvas.lost++
  const fresh = canvases.take() as unknown as Canvas
  assert.equal(fresh, made[4])
  fresh.lost++
  canvases.giveBack(fresh as unknown as HTMLCanvasElement, true)
  assert.equal(canvases.take() as unknown, made[5])
  assert.deepEqual(made.map(canvas => canvas.lost), [1, 1, 1, 1, 1, 0])

  // One on which no stage came to be is let go of.
  const bare = new HeadCanvases()
  bare.enter()
  const count = made.length
  bare.giveBack(bare.take(), false)
  assert.equal(made[count]!.lost, 1)
  assert.notEqual(bare.take() as unknown, made[count])
  made.length = count

  // With the last player go those put by, and those that come back later.
  const late = canvases.take()
  canvases.enter()
  canvases.leave()
  assert.equal(made[6]!.lost, 0)
  canvases.giveBack(made[5] as unknown as HTMLCanvasElement, true)
  assert.equal(made[5]!.lost, 0)
  canvases.leave()
  canvases.giveBack(late, true)
  assert.deepEqual(made.map(canvas => canvas.lost), [1, 1, 1, 1, 1, 1, 1])
})
