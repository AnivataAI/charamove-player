// Draws a made-up vNext figure on a real WebGL2 (Chromium, Firefox or WebKit) and fails when a program does not build,
// the context reports an error, objects are left on the card, a frame comes out empty or not premultiplied, a raised arm, a turn or blood changes
// nothing, a painted head is not put on, turned, covered or taken off again, or a stored frame, or the one before the context was lost, is not drawn again as it was.
//
//   tsx scripts/vnext-check-gl.ts [--software] [--engine chromium|firefox|webkit]
//
// --software draws Chromium with SwiftShader. Browsers come from `pnpm exec playwright install <engine>`.

import type { VnextGlReport } from './vnext-check-gl.page'
import { readFileSync } from 'node:fs'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium, firefox, webkit } from 'playwright'

/** The made-up figure of the other player, whose head is painted in layers. */
const PAINTED = new URL('../src/fixtures/test-figure/', import.meta.url)

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const software = argv.includes('--software')
  const at = argv.indexOf('--engine')
  const engine = at >= 0 ? argv[at + 1] : 'chromium'
  const browserType = { chromium, firefox, webkit }[engine ?? '']
  if (!browserType) throw new Error(`no engine ${engine}: chromium, firefox or webkit`)
  const bundled = await build({ entryPoints: [fileURLToPath(new URL('vnext-check-gl.page.ts', import.meta.url))], bundle: true, format: 'iife', globalName: 'VnextGl', platform: 'browser', target: 'es2022', write: false, logLevel: 'warning' })
  const browser = await browserType.launch({
    args: engine === 'chromium' && software ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [],
    ...(engine === 'chromium' && !software ? { channel: 'chromium' } : {}),
    ...(engine === 'firefox' ? { firefoxUserPrefs: { 'webgl.force-enabled': true } } : {}),
  })
  try {
    const errors: string[] = []
    const { anime25dPlayback } = JSON.parse(readFileSync(new URL('manifest.json', PAINTED), 'utf8')) as { anime25dPlayback: unknown }
    const atlas = `data:image/png;base64,${readFileSync(new URL('atlas.png', PAINTED)).toString('base64')}`
    const failures: string[] = []
    for (const part of ['run', 'runOrnaments', 'runOnFace']) {
      const page = await browser.newPage()
      page.on('pageerror', error => errors.push(error.message))
      page.on('console', message => message.type() === 'error' && errors.push(message.text()))
      await page.addScriptTag({ content: bundled.outputFiles[0]!.text })
      const report = await page.evaluate(([part, playback, atlas]) => (globalThis as any).VnextGl[part as string](playback, atlas), [part, anime25dPlayback, atlas]) as Omit<VnextGlReport, 'renderer'> & Partial<VnextGlReport>
      if (report.renderer) console.log(report.renderer)
      for (const [name, count] of Object.entries(report.counts)) console.log(`${name.padEnd(42)} ${String(count).padStart(7)} pixels`)
      failures.push(...report.failures)
      await page.close()
    }
    failures.push(...errors)
    for (const failure of failures) console.error(`FAILED ${failure}`)
    if (failures.length > 0) process.exitCode = 1
  }
  finally {
    await browser.close()
  }
}

await main()
