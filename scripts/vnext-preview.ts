// A page for looking at vNext packages: choose a figure and move it with sliders.
//
//   tsx scripts/vnext-preview.ts <packages dir> [--port N]
//
// <packages dir> holds a folder a figure, as scripts/vnext-pack.ts writes them, and the shared hand's in `hand`. The
// painted head of a figure, if it has one, is in the figure's folder `head`. The
// page is bundled again at each load, so a change to the player shows on reloading. It is served to this machine only.

import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { extname, join, resolve, sep } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'

const TYPES: Record<string, string> = { '.json': 'application/json', '.png': 'image/png', '.webp': 'image/webp', '.bin': 'application/octet-stream' }

const PAGE = `<!doctype html>
<html lang="zh-CN">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width">
<title>vNext 播放器预览</title>
<style>
  * { box-sizing: border-box; }
  body { margin: 0; height: 100vh; display: grid; grid-template-columns: minmax(0, 1fr) 340px; font: 14px/1.5 system-ui, sans-serif; color: #24222a; background: #eeedf0; }
  canvas { width: 100%; height: 100vh; display: block; }
  canvas.clear { background: repeating-conic-gradient(#fff 0 25%, #d8d6dd 0 50%) 0 0 / 24px 24px; }
  aside { height: 100vh; overflow: auto; padding: 14px; background: #fff; border-left: 1px solid #d8d6dd; }
  select { width: 100%; font: inherit; padding: 5px; }
  fieldset { border: 0; border-top: 1px solid #e4e2e8; margin: 12px 0 0; padding: 8px 0 0; }
  legend { font-weight: 600; padding: 0 8px 0 0; }
  .row { display: grid; grid-template-columns: 74px 1fr 42px; gap: 8px; align-items: center; }
  .row input { width: 100%; }
  output { text-align: right; font-variant-numeric: tabular-nums; }
  .buttons { display: flex; flex-wrap: wrap; gap: 5px; margin: 5px 0; }
  button { font: inherit; padding: 2px 9px; border: 1px solid #c9c6d0; border-radius: 6px; background: #f8f7f9; cursor: pointer; }
  button:hover { background: #ecebf0; }
  .checks { display: flex; flex-wrap: wrap; gap: 4px 14px; margin-top: 8px; }
  p { margin: 6px 0 0; color: #66626f; font-size: 12px; min-height: 18px; }
  @media (max-width: 760px) { body { grid-template-columns: 1fr; height: auto; } canvas { height: 62vh; position: sticky; top: 0; } aside { height: auto; } }
</style>
<canvas></canvas>
<aside>
  <select id="figure" aria-label="角色"></select>
  <div class="checks">
    <label><input type="checkbox" id="act" checked> 播放示例动作</label>
    <label><input type="checkbox" id="breathing" checked> 呼吸</label>
    <label><input type="checkbox" id="clear"> 看透明底</label>
    <label id="painted"><input type="checkbox" id="head" checked> 用会动的头</label>
  </div>
  <p id="speed"></p>
  <p id="status"></p>
  <div id="dials"></div>
</aside>
<script type="module" src="/page.js"></script>
</html>`

const argv = process.argv.slice(2)
const at = argv.indexOf('--port')
const port = at < 0 ? 4178 : Number(argv[at + 1])
const [dir] = at < 0 ? argv : argv.toSpliced(at, 2)
if (!dir || !existsSync(join(dir, 'hand', 'hand.json'))) throw new Error('usage: vnext-preview <packages dir, with the shared hand in its folder hand> [--port N]')
const root = resolve(dir)

async function script(): Promise<string> {
  const bundled = await build({ entryPoints: [fileURLToPath(new URL('vnext-preview.page.ts', import.meta.url))], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', sourcemap: 'inline', write: false, logLevel: 'warning' })
  return bundled.outputFiles[0]!.text
}

createServer(async (request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://localhost')
  const send = (type: string, body: string | Uint8Array) => response.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }).end(body)
  try {
    if (pathname === '/') return send('text/html; charset=utf-8', PAGE)
    if (pathname === '/page.js') return send('text/javascript; charset=utf-8', await script())
    if (pathname === '/packages.json') return send('application/json', JSON.stringify(readdirSync(root).filter(name => existsSync(join(root, name, 'figure.json'))).sort().map(name => ({ name, head: existsSync(join(root, name, 'head', 'head.json')) }))))
    const path = resolve(root, `.${decodeURIComponent(pathname.replace(/^\/packages\//, '/'))}`)
    if (path.startsWith(root + sep) && TYPES[extname(path)] && existsSync(path)) return send(TYPES[extname(path)]!, readFileSync(path))
    response.writeHead(404).end()
  }
  catch (error) {
    response.writeHead(500).end(String(error))
  }
}).listen(port, '127.0.0.1', () => console.log(`http://localhost:${port}`))
