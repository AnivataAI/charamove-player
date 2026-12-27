// The page of scripts/vnext-preview.ts: choose a figure, move it with sliders, or watch it go through a short act.

import type { VnextArmPose, VnextFace, VnextFigure, VnextHand, VnextPose } from '../src/vnext/index'
import { loadVnextHead } from '../src/vnext/head'
import { blendVnextPoses, closeVnext, loadVnextFigure, loadVnextHand, standingPose, VNEXT_HAND_SHAPES, VnextPlayer } from '../src/vnext/index'

type Side = 'left' | 'right'
type Shape = keyof typeof VNEXT_HAND_SHAPES
const DEG = Math.PI / 180

/** An arm as the sliders tell it. */
interface ArmDials { out: number, front: number, bend: number, sway: number, twist: number, flex: number, tilt: number, shape: Shape }
const HANGING: ArmDials = { out: 7, front: 0, bend: 0, sway: -6.6, twist: 38, flex: 0, tilt: 0, shape: 'relaxed' }
const ARMS: Record<string, ArmDials> = {
  垂下: HANGING,
  抬手: { out: 25, front: 13, bend: 152, sway: -3, twist: 0, flex: 0, tilt: 0, shape: 'open' },
  翻手背: { out: 24, front: 13, bend: 154, sway: -6, twist: 170, flex: 0, tilt: 0, shape: 'open' },
  握拳: { out: 30, front: 13, bend: 154, sway: 4, twist: 0, flex: 0, tilt: 0, shape: 'fist' },
  弯肘: { out: 20, front: 16, bend: 110, sway: -52, twist: 40, flex: 0, tilt: 0, shape: 'soft' },
  侧伸: { out: 38, front: 3, bend: 30, sway: -34, twist: 0, flex: 0, tilt: 0, shape: 'soft' },
}

function armOf(d: ArmDials): VnextArmPose {
  const across = Math.cos(d.front * DEG)
  return {
    elbow: [Math.sin(d.out * DEG) * across, Math.cos(d.out * DEG) * across, -Math.sin(d.front * DEG)],
    forearm: [180 - d.bend, 0, d.sway],
    twist: d.twist,
    wrist: [d.flex, d.tilt],
    fingers: VNEXT_HAND_SHAPES[d.shape].map(f => [...f]),
  }
}

/** Poses gone through one after another, and how long the way to each takes, in seconds. */
function act(): [number, VnextPose][] {
  const stand = standingPose()
  const to = (seconds: number, patch: Partial<VnextPose>): [number, VnextPose] => [seconds, { ...stand, ...patch }]
  const head = (yaw: number, roll = 0, nod = 0) => ({ yaw, roll, nod })
  return [
    to(0.6, {}),
    to(0.9, { yaw: -16, head: head(-5, 1) }),
    to(1.2, { yaw: 20, head: head(6, -1) }),
    to(1.1, { yaw: 9, side: 1, head: head(-6, 2, 2), left: armOf(ARMS.抬手!) }),
    to(0.9, { yaw: 9, side: 1, head: head(-6, 2, 2), left: armOf(ARMS.翻手背!) }),
    to(0.7, { yaw: 9, side: 1, head: head(-6, 2, 2), left: armOf(ARMS.握拳!) }),
    to(1.0, { yaw: -8, side: -1, right: armOf(ARMS.弯肘!) }),
    to(0.8, { yaw: -10, side: -1.5, head: head(5, -2), right: armOf(ARMS.握拳!) }),
    to(1.1, { left: armOf(ARMS.侧伸!), right: armOf(ARMS.侧伸!) }),
    to(1.1, {}),
  ]
}

const canvas = document.querySelector<HTMLCanvasElement>('canvas')!
const figureChoice = document.querySelector<HTMLSelectElement>('#figure')!
const status = document.querySelector<HTMLElement>('#status')!
const dials = document.querySelector<HTMLElement>('#dials')!
const playing = document.querySelector<HTMLInputElement>('#act')!
const breathing = document.querySelector<HTMLInputElement>('#breathing')!

let player: VnextPlayer | null = null
let hand: VnextHand
let figure: VnextFigure | null = null
const body = { yaw: 0, side: 0, forward: 0, headYaw: 0, headRoll: 0, headNod: 0, blood: 0, wind: 0 }
const face = { lidL: 1, lidR: 1, gazeX: 0, gazeY: 0, browLift: 0, jaw: 0, lipCurve: 0 } satisfies Partial<VnextFace>
const arms: Record<Side, ArmDials> = { left: { ...HANGING }, right: { ...HANGING } }
const refresh: (() => void)[] = []

function send(immediate = false): void {
  player?.set({
    yaw: body.yaw,
    side: body.side,
    forward: body.forward,
    head: { yaw: body.headYaw, roll: body.headRoll, nod: body.headNod },
    blood: body.blood,
    wind: body.wind,
    left: armOf(arms.left),
    right: armOf(arms.right),
  }, { immediate })
  player?.setFace(face, { immediate })
}

function slider<T extends object>(group: HTMLElement, values: T, key: keyof T, label: string, low: number, high: number, step = 1): void {
  const row = document.createElement('label')
  row.className = 'row'
  const name = document.createElement('span')
  name.textContent = label
  const input = document.createElement('input')
  Object.assign(input, { type: 'range', min: String(low), max: String(high), step: String(step) })
  const number = document.createElement('output')
  const show = (): void => {
    input.value = String(values[key])
    number.textContent = String(Math.round(Number(values[key]) * 100) / 100)
  }
  input.addEventListener('input', () => {
    playing.checked = false;
    (values as Record<keyof T, unknown>)[key] = Number(input.value)
    show()
    send()
  })
  refresh.push(show)
  show()
  row.append(name, input, number)
  group.append(row)
}

function section(title: string): HTMLElement {
  const box = document.createElement('fieldset')
  const legend = document.createElement('legend')
  legend.textContent = title
  box.append(legend)
  dials.append(box)
  return box
}

function buttons(group: HTMLElement, names: string[], choose: (name: string) => void): void {
  const row = document.createElement('div')
  row.className = 'buttons'
  for (const name of names) {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = name
    button.addEventListener('click', () => {
      playing.checked = false
      choose(name)
      refresh.forEach(show => show())
      send()
    })
    row.append(button)
  }
  group.append(row)
}

function makeDials(): void {
  const trunk = section('身体和头')
  slider(trunk, body, 'yaw', '转身', -30, 30)
  slider(trunk, body, 'side', '侧倾', -10, 10, 0.5)
  slider(trunk, body, 'forward', '前倾', -10, 15, 0.5)
  slider(trunk, body, 'headYaw', '转头', -25, 25)
  slider(trunk, body, 'headRoll', '歪头', -15, 15)
  slider(trunk, body, 'headNod', '点头', -12, 12)
  slider(trunk, body, 'wind', '风', -1, 1, 0.05)
  slider(trunk, body, 'blood', '血', 0, 1, 0.05)
  buttons(trunk, ['全部复位'], () => {
    for (const key of Object.keys(body) as (keyof typeof body)[]) body[key] = 0
    Object.assign(arms.left, HANGING)
    Object.assign(arms.right, HANGING)
  })
  const features = section('脸（有会动的头才动）')
  slider(features, face, 'lidL', '左眼睁开', 0, 1, 0.05)
  slider(features, face, 'lidR', '右眼睁开', 0, 1, 0.05)
  slider(features, face, 'gazeX', '看左右', -1, 1, 0.05)
  slider(features, face, 'gazeY', '看上下', -1, 1, 0.05)
  slider(features, face, 'browLift', '抬眉', -1, 1, 0.05)
  slider(features, face, 'jaw', '张嘴', 0, 1, 0.05)
  slider(features, face, 'lipCurve', '嘴角', -1, 1, 0.05)
  for (const [side, title] of [['left', '画面左边的手臂'], ['right', '画面右边的手臂']] as const) {
    const box = section(title)
    buttons(box, Object.keys(ARMS), name => Object.assign(arms[side], ARMS[name]))
    slider(box, arms[side], 'out', '上臂外展', 0, 90)
    slider(box, arms[side], 'front', '上臂前伸', -10, 45)
    slider(box, arms[side], 'bend', '弯肘', 0, 156)
    slider(box, arms[side], 'sway', '前臂摆向', -60, 30)
    slider(box, arms[side], 'twist', '转手', -30, 180)
    slider(box, arms[side], 'flex', '手腕前后', -40, 40)
    slider(box, arms[side], 'tilt', '手腕左右', -25, 25)
    const shapes: Record<string, Shape> = { 自然: 'relaxed', 微弯: 'soft', 张开: 'open', 拳头: 'fist' }
    buttons(box, Object.keys(shapes), name => arms[side].shape = shapes[name]!)
  }
}

/** Whether each figure has a painted head. */
const heads = new Map<string, boolean>()
const withHead = document.querySelector<HTMLInputElement>('#head')!

async function wear(name: string): Promise<void> {
  document.querySelector<HTMLElement>('#painted')!.hidden = !heads.get(name)
  const head = heads.get(name) && withHead.checked ? await loadVnextHead(`/packages/${name}/head/head.json`) : null
  // Another figure may have been chosen meanwhile.
  if (figureChoice.value === name && !(head && !withHead.checked)) await player!.setHead(head)
}

async function choose(name: string): Promise<void> {
  status.textContent = `正在载入 ${name}…`
  const start = performance.now()
  const next = await loadVnextFigure(`/packages/${name}/figure.json`)
  if (player) {
    player.replaceFigure(next)
    if (figure) closeVnext(figure)
  }
  else {
    player = new VnextPlayer(canvas, next, hand)
    player.setBreathing(breathing.checked)
    size()
  }
  figure = next
  await wear(name)
  send(true)
  status.textContent = `${name}：载入 ${Math.round(performance.now() - start)} 毫秒`
}

function size(): void {
  player?.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio)
}

let last = performance.now()
let time = 0
let costs: number[] = []
let gaps: number[] = []
const scenes = act()

/** Where the act is at `time`: eased from pose to pose, round and round. */
function acted(seconds: number): VnextPose {
  let at = seconds % scenes.reduce((sum, [length]) => sum + length, 0)
  let from = scenes.at(-1)![1]
  for (const [length, to] of scenes) {
    if (at <= length) {
      const u = at / length
      return blendVnextPoses(from, to, u * u * u * (u * (6 * u - 15) + 10))
    }
    at -= length
    from = to
  }
  return from
}

function frame(now: number): void {
  const seconds = (now - last) / 1000
  last = now
  if (player) {
    const start = performance.now()
    if (playing.checked) {
      time += Math.min(0.25, seconds)
      const pose = acted(time)
      pose.breath = breathing.checked ? 0.5 - 0.5 * Math.cos(time / 3.4 * 2 * Math.PI) : 0
      player.drawPose({ ...pose, blood: body.blood, wind: body.wind }, seconds)
    }
    else {
      player.tick(seconds)
    }
    costs.push(performance.now() - start)
    gaps.push(seconds * 1000)
    if (gaps.length === 60) {
      const mean = (list: number[]) => list.reduce((a, b) => a + b, 0) / list.length
      document.querySelector('#speed')!.textContent = `每秒 ${(1000 / mean(gaps)).toFixed(0)} 帧，处理器每帧 ${mean(costs).toFixed(1)} 毫秒`
      costs = []
      gaps = []
    }
  }
  requestAnimationFrame(frame)
}

async function main(): Promise<void> {
  makeDials()
  const packages = await (await fetch('/packages.json')).json() as { name: string, head: boolean }[]
  const names = packages.map(({ name }) => name)
  for (const { name, head } of packages) heads.set(name, head)
  figureChoice.append(...names.map(name => new Option(name, name)))
  hand = await loadVnextHand('/hand/hand.json')
  figureChoice.addEventListener('change', () => void choose(figureChoice.value).catch(failed))
  withHead.addEventListener('change', () => void wear(figureChoice.value).catch(failed))
  breathing.addEventListener('change', () => player?.setBreathing(breathing.checked))
  playing.addEventListener('change', () => playing.checked || send())
  document.querySelector<HTMLInputElement>('#clear')!.addEventListener('change', (event) => {
    canvas.classList.toggle('clear', (event.target as HTMLInputElement).checked)
  })
  new ResizeObserver(size).observe(canvas)
  await choose(names[0]!)
  requestAnimationFrame(frame)
}

function failed(error: unknown): void {
  status.textContent = `出错了：${String(error)}`
  console.error(error)
}

main().catch(failed)
