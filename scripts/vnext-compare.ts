// Draws a vNext package in the poses of a job of the pipeline's own renderer and tells how far the two pictures are
// apart. The job is that renderer's JSON (w, h, frames with cam, names if any, and which frames only); the reference its raw RGB frames.
//
//   tsx scripts/vnext-compare.ts <package dir> <hand dir> <job.json> <frames.rgb> [--out DIR] [--samples N] [--bench]
//
// --out writes a picture a frame: the pipeline's, this player's, and four times their difference. --bench times the
// frames after. Chromium comes from `pnpm exec playwright install chromium`; it draws on the machine's own card.

import type { VnextPose } from '../src/vnext/pose'
import { Buffer } from 'node:buffer'
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { chromium } from 'playwright'
import { standingFoot } from '../src/vnext/pose'

const USAGE = 'usage: vnext-compare <package dir> <hand dir> <job.json> <frames.rgb> [--out DIR] [--samples N] [--bench]'
/** A pixel this far off in some channel is counted as clearly wrong. */
const CLEARLY = 24

interface JobArm { to: [number, number, number], arm: [number, number, number], f: number[][], twist?: number, wrist?: [number, number] }
interface JobFrame { yaw: number, side?: number, fwd?: number, head?: { yaw?: number, roll?: number, nod?: number }, breath?: number, L: JobArm, R: JobArm, blood?: number, wind?: number, turn?: number, hip?: Partial<VnextPose['hip']>, foot?: (Partial<VnextPose['leftFoot']> | null)[], cam: { x: number, y: number, s: number } }
interface Job { w: number, h: number, only?: number[], bg?: [number, number, number], names?: string[], frames: JobFrame[] }

function armOf(a: JobArm): VnextPose['left'] {
  return { elbow: a.to, forearm: a.arm, twist: a.twist ?? 0, wrist: a.wrist ?? [0, 0], fingers: a.f.map((f, i) => i < 4 ? f : [...f, 0, 0, 0].slice(0, 6)) }
}
function poseOf(f: JobFrame): VnextPose {
  return {
    turn: f.turn ?? 0,
    hip: { x: 0, y: 0, z: 0, yaw: 0, roll: 0, tilt: 0, ...f.hip },
    leftFoot: { ...standingFoot(), ...f.foot?.[0] },
    rightFoot: { ...standingFoot(), ...f.foot?.[1] },
    yaw: f.yaw,
    side: f.side ?? 0,
    forward: f.fwd ?? 0,
    head: { yaw: f.head?.yaw ?? 0, roll: f.head?.roll ?? 0, nod: f.head?.nod ?? 0 },
    breath: f.breath ?? 0,
    left: armOf(f.L),
    right: armOf(f.R),
    blood: f.blood ?? 0,
    wind: f.wind ?? 0,
  }
}

function option(argv: string[], name: string): string | undefined {
  const at = argv.indexOf(name)
  return at < 0 ? undefined : argv.splice(at, 2)[1]
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2)
  const out = option(argv, '--out')
  const samples = Number(option(argv, '--samples') ?? 2)
  const bench = argv.includes('--bench')
  const [pkg, hand, jobPath, reference] = argv.filter(a => a !== '--bench').map(a => resolve(a))
  if (!pkg || !hand || !jobPath || !reference) throw new Error(USAGE)
  const job = JSON.parse(readFileSync(jobPath, 'utf8')) as Job
  const expected = readFileSync(reference)
  const size = job.w * job.h * 3
  const kept = job.only ?? job.frames.map((_, i) => i)
  if (expected.length !== size * kept.length) throw new Error(`${reference} is not ${kept.length} frames of ${job.w}x${job.h}`)
  const ground = job.bg ?? [238, 237, 240]
  if (out) mkdirSync(out, { recursive: true })

  const bundled = await build({ entryPoints: [fileURLToPath(new URL('vnext.page.ts', import.meta.url))], bundle: true, format: 'iife', globalName: 'Vnext', platform: 'browser', target: 'es2022', write: false, logLevel: 'warning' })
  const browser = await chromium.launch({ channel: 'chromium' })
  try {
    const page = await browser.newPage()
    page.on('console', message => message.type() === 'error' && console.error(`page: ${message.text()}`))
    page.on('pageerror', error => console.error(`page: ${error.message}`))
    await page.route('http://vnext.test/**', (route) => {
      const { pathname } = new URL(route.request().url())
      if (pathname === '/') return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body></body>' })
      const [, which, file] = pathname.split('/')
      return route.fulfill({ path: join(which === 'hand' ? hand : pkg, file!) })
    })
    await page.goto('http://vnext.test/')
    await page.addScriptTag({ content: bundled.outputFiles[0]!.text })
    const view = ({ cam }: JobFrame) => ({ x: cam.x, y: cam.y, scale: cam.s })
    const opened = await page.evaluate(([v, w, h, s]) => (globalThis as any).Vnext.open('/figure/figure.json', '/hand/hand.json', w, h, v, s), [view(job.frames[0]!), job.w, job.h, samples] as const)
    console.log(`${opened.renderer}\nread ${opened.loadMs.toFixed(0)} ms, made ready ${opened.openMs.toFixed(0)} ms`)

    for (const [i, frame] of job.frames.entries()) {
      const encoded = await page.evaluate(([pose, cut]) => (globalThis as any).Vnext.frame(pose, 1 / 24, cut), [poseOf(frame), i === 0] as const) as string
      // Every frame is drawn, for what hangs loose goes on from each to the next; only some are there to compare.
      const at = kept.indexOf(i)
      if (at < 0) continue
      const drawn = Buffer.from(encoded, 'base64')
      const theirs = expected.subarray(at * size, (at + 1) * size)
      const ours = Buffer.alloc(size)
      const apart = Buffer.alloc(size)
      let [figure, sum, wrong, outline] = [0, 0, 0, 0]
      for (let p = 0; p < job.w * job.h; p++) {
        const alpha = drawn[p * 4 + 3]! / 255
        let most = 0
        let there = false
        for (let c = 0; c < 3; c++) {
          const v = Math.round(drawn[p * 4 + c]! + ground[c]! * (1 - alpha))
          ours[p * 3 + c] = v
          const d = Math.abs(v - theirs[p * 3 + c]!)
          most = Math.max(most, d)
          apart[p * 3 + c] = Math.min(255, d * 4)
          there ||= Math.abs(theirs[p * 3 + c]! - ground[c]!) > 2
        }
        if (there !== alpha > 0.02) outline++
        if (!there && alpha <= 0.02) continue
        figure++
        sum += most
        if (most > CLEARLY) wrong++
      }
      const name = job.names?.[i] ?? String(i).padStart(3, '0')
      console.log(`${name.padEnd(10)} off by ${(sum / figure).toFixed(2)} of 255, ${(100 * wrong / figure).toFixed(2)}% clearly, outline ${(100 * outline / figure).toFixed(3)}%`)
      if (out) {
        const raw = Buffer.concat([theirs, ours, apart])
        execFileSync('ffmpeg', ['-v', 'error', '-y', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', `${job.w}x${job.h}`, '-i', '-', '-vf', 'tile=3x1', '-frames:v', '1', join(out, `${name}.png`)], { input: raw })
      }
    }
    if (bench) {
      const times = await page.evaluate(poses => (globalThis as any).Vnext.bench(poses, 8), job.frames.map(poseOf)) as { processor: number[], whole: number[] }
      const middle = (list: number[], share: number) => list.toSorted((a, b) => a - b)[Math.floor(list.length * share)]!.toFixed(1)
      for (const [what, list] of Object.entries(times)) console.log(`${what}: middle ${middle(list, 0.5)} ms, one in twenty over ${middle(list, 0.95)} ms`)
    }
  }
  finally {
    await browser.close()
  }
}

await main()
