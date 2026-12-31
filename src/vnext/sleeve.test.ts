import type { Material } from './fabric'
import type { SleeveNet } from './sleeve'
import type { WornOnArm } from './worn'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { RoundHips } from './roundhips'
import { CORE, KNITTED_SLEEVE, SleeveCloth } from './sleeve'
import { endsOf, holdOf, intoOpen } from './sleevenet'
import { hasCuff, pairedCuffs } from './sleeveonarm'

const across = 14
const rows = 22
const LONG = 550
const ELBOW = 0.5
const ARM = 34

/** How wide the sleeve is, so far down it: full over the forearm and drawn in at the cuff. */
const wide = (t: number, full: number) => t > 0.9 ? 40 : 42 + full * Math.sin(Math.PI * Math.min(1, t / 0.9)) ** 2

/** A sleeve hanging straight down, sewn on at the top and at its cuff. */
function sleeve(full: number): SleeveNet {
  const rest = new Float64Array(rows * across * 3)
  const hold = new Float64Array(rows * across)
  for (let i = 0; i < rows * across; i++) {
    const r = Math.floor(i / across)
    const angle = 2 * Math.PI * (i % across) / across
    const t = r / (rows - 1)
    rest.set([wide(t, full) * Math.cos(angle), -LONG * t, wide(t, full) * Math.sin(angle)], i * 3)
    hold[i] = r === 0 || r >= rows - 3 ? 1 : 0
  }
  return { across, rows, rest, hold, inside: new Uint8Array(rows * across), cuff: rows - 3, metre: 1000 }
}

/** Bends what is below the elbow by `angle`, up and to the front, a little at a time. */
function bent(p: Float64Array, angle: number): Float64Array {
  const out = p.slice()
  const parts = 9
  for (let k = 0; k < parts; k++) {
    const y = -LONG * (ELBOW + (k - 4) * 0.012)
    let [py, pz] = [y, 0]
    // Where the hinge has gone by the ones above it.
    for (let j = 0; j < k; j++) {
      const yj = hinges[j]!
      const [c, s] = [Math.cos(angle / parts), Math.sin(angle / parts)]
      const [a, b] = [py - yj[0], pz - yj[1]]
      ;[py, pz] = [yj[0] + a * c + b * s, yj[1] - a * s + b * c]
    }
    hinges[k] = [py, pz]
    const [c, s] = [Math.cos(angle / parts), Math.sin(angle / parts)]
    for (let o = 0; o < p.length; o += 3) {
      if (p[o + 1]! > y) continue
      const [a, b] = [out[o + 1]! - py, out[o + 2]! - pz]
      out[o + 1] = py + a * c + b * s
      out[o + 2] = pz - a * s + b * c
    }
  }
  return out
}
const hinges: [number, number][] = []

const middle = Float64Array.from({ length: CORE * 3 }, (_, o) => o % 3 === 1 ? -LONG * (o - 1) / 3 / (CORE - 1) : 0)
const girth = new Float64Array(CORE).fill(ARM)
const drive = (net: SleeveNet, angle: number) => ({ goal: bent(net.rest, angle), core: bent(middle, angle), girth, near: 1 - Math.min(1, Math.abs(angle) / 0.6), turn: 0, middle: 0, wind: 0 })
const eased = (u: number) => Math.min(1, Math.max(0, u)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, u)))
const upAndDown = (t: number) => 2 * (eased((t - 0.1) / 0.8) - eased((t - 1.8) / 0.8))

function go(cloth: SleeveCloth, seconds: number, each: (t: number) => void = () => {}, ticks = 120): void {
  for (let k = 0; k <= seconds * ticks; k++) {
    cloth.advance(drive(cloth.net, upAndDown(k / ticks)), k ? 1 / ticks : 0)
    each(k / ticks)
  }
}
function made(full: number): SleeveCloth {
  const net = sleeve(full)
  return new SleeveCloth(net, KNITTED_SLEEVE, drive(net, 0))
}
const apart = (p: ArrayLike<number>, a: number, b: number) => Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!)
const most = (p: ArrayLike<number>) => Array.from(p).reduce((a, b) => Math.max(a, Math.abs(b)), 0)

test('a sleeve hangs as drawn till its arm moves, and again when it has come down', () => {
  const cloth = made(35)
  cloth.advance(drive(cloth.net, 0), 0)
  for (let k = 0; k < 60; k++) cloth.advance(drive(cloth.net, 0), 1 / 60)
  assert.ok(cloth.home)
  assert.deepEqual(cloth.points, cloth.net.rest)
  let far = 0
  go(cloth, 6.5, () => { far = Math.max(far, most(cloth.moved)) })
  assert.ok(far > 20)
  assert.ok(cloth.home)
  assert.deepEqual(cloth.points, cloth.net.rest)
})

test('a sleeve is never longer than its cloth nor wider than it was drawn while its arm goes up and down', () => {
  const cloth = made(35)
  const { rest, hold } = cloth.net
  const out: number[] = []
  go(cloth, 4, () => {
    for (let i = across; i < rows * across; i++) {
      const next = (i + 1) % across ? i + 1 : i + 1 - across
      if (hold[i]! < 1 || hold[i - across]! < 1) out.push(apart(cloth.points, i, i - across) / cloth.long[i]! - 1)
      if (hold[i]! < 1) out.push(apart(cloth.points, i, next) / apart(rest, i, next) - 1)
    }
  })
  out.sort((a, b) => a - b)
  assert.ok(out[Math.floor(out.length * 0.99)]! < 0.05)
  assert.ok(out.at(-1)! < 0.1)
})

test('a sleeve held in by its cuff has cloth folded over it, the more the wider it is, and one that is not hardly any', () => {
  const spare = (full: number) => {
    const { long, net: { rest } } = made(full)
    return long.reduce((sum, l, i) => i < across ? sum : sum + (l - apart(rest, i, i - across)) / across, 0)
  }
  assert.ok(spare(35) > 20)
  assert.ok(spare(12) > 2.5 && spare(12) < spare(35) / 2)
  assert.ok(spare(-4) < 6)
})

test('a sleeve without any slack comes to rest as well', () => {
  const cloth = made(-4)
  go(cloth, 6.5)
  assert.ok(cloth.home)
})

test('a sleeve does the same at 30, 60 and 120 frames a second', () => {
  const at = (ticks: number) => {
    // The arm stops between frames: told alike at every rate, it is where it goes that counts.
    const cloth = made(35)
    for (let k = 0; k <= ticks * 2; k++) cloth.advance(drive(cloth.net, 1.5 * Math.min(1, k / ticks)), k ? 1 / ticks : 0)
    return cloth
  }
  const [slow, fast] = [at(30), at(120)]
  assert.equal(slow.steps, fast.steps)
  let off = 0
  for (let o = 0; o < slow.points.length; o++) off = Math.max(off, Math.abs(slow.points[o]! - fast.points[o]!))
  assert.ok(off < 8)
})

test('the top of a sleeve goes round with the trunk however fast that turns', () => {
  const net = sleeve(35)
  // Within the trunk it is not wholly fast, so that a lifted arm can take it along.
  for (let i = 0; i < across; i++) net.hold[i] = 0.6
  const cloth = new SleeveCloth(net, KNITTED_SLEEVE, drive(net, 0))
  const middle_ = -150
  const turned = (p: Float64Array, by: number) => p.map((_, o) => {
    const [x, z] = [p[o - o % 3]! - middle_, p[o - o % 3 + 2]!]
    return o % 3 === 1 ? p[o]! : o % 3 === 0 ? middle_ + x * Math.cos(by) - z * Math.sin(by) : z * Math.cos(by) + x * Math.sin(by)
  })
  let far = 0
  for (let k = 0; k <= 60; k++) {
    const turn = 1.2 * eased(k / 60 / 0.6)
    const d = drive(net, 0)
    cloth.advance({ ...d, goal: turned(d.goal, turn), core: turned(d.core, turn), turn, middle: middle_ }, k ? 1 / 60 : 0)
    far = Math.max(far, most(cloth.moved.subarray(0, across * 3)))
  }
  assert.ok(far < 8)
})

test('a sleeve beside a trunk that has breathed in does not jump as it is woken', () => {
  const net = sleeve(60)
  const trunk = Float32Array.from({ length: 41 * 32 * 3 }, (_, o) => {
    const angle = 2 * Math.PI * (Math.floor(o / 3) % 32) / 32
    return [190 + 180 * Math.cos(angle), 20 - 800 * Math.floor(o / 96) / 40, 110 * Math.sin(angle)][o % 3]!
  })
  // As TrunkMotion has it: broader about the trunk's middle, and only the front swells.
  const breathe = (p: Float64Array) => p.map((v, o) => o % 3 === 0 ? v + (v - 190) * 0.012 : o % 3 === 2 && v > 0 ? v + 7 * Math.min(1, v / 70 + 0.1) : v)
  const still = { ...drive(net, 0), trunk: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0) }
  const cloth = new SleeveCloth(net, KNITTED_SLEEVE, still, new RoundHips(trunk))
  const breathed = { ...still, goal: breathe(net.rest), core: breathe(middle), trunk: Float64Array.of(1.012, 0, 0, -190 * 0.012, 0, 1, 0, 0, 0, 0, 1.07, 0) }
  for (let k = 0; k < 90; k++) cloth.advance(breathed, k ? 1 / 30 : 0)
  assert.ok(cloth.asleep)
  cloth.advance({ ...breathed, turn: 1e-3 }, 1 / 30)
  assert.ok(!cloth.asleep)
  assert.ok(most(cloth.moved) < 0.5, `${most(cloth.moved)}`)
})

test('a sleeve does not turn inside out while its arm goes up and down', () => {
  const cloth = made(35)
  const { points: p } = cloth
  let least = Infinity
  go(cloth, 4, (t) => {
    const { goal } = drive(cloth.net, upAndDown(t))
    for (let r = 1; r < cloth.net.cuff; r++) {
      // What a ring goes round, as its arm has it: turned the other way it would be below nothing.
      const area = (q: ArrayLike<number>) => {
        const sum = [0, 0, 0]
        for (let i = 0; i < across; i++) {
          const [a, b] = [(r * across + i) * 3, (r * across + (i + 1) % across) * 3]
          for (let c = 0; c < 3; c++) sum[c] = sum[c]! + q[a + (c + 1) % 3]! * q[b + (c + 2) % 3]! - q[a + (c + 2) % 3]! * q[b + (c + 1) % 3]!
        }
        return sum
      }
      const [now, was] = [area(p), area(goal)]
      least = Math.min(least, now.reduce((sum, v, c) => sum + v * was[c]!, 0) / was.reduce((sum, v) => sum + v * v, 0))
    }
  })
  assert.ok(least > 0.2, `${least}`)
})

test('cloth that has come out of a bent arm on the wrong side of it is not held there and drawn long', () => {
  for (const [full, r, from] of [[35, 14, 2], [12, 13, 0]] as const) {
    const cloth = made(full)
    const { points: p, net: { hold } } = cloth
    go(cloth, 1.4)
    const up = drive(cloth.net, upAndDown(1.4))
    const off = (i: number, k: number) => Math.hypot(...[0, 1, 2].map(c => p[i * 3 + c]! - up.core[k * 3 + c]!))
    for (let row = r; row < r + 3; row++) {
      for (let i = row * across + from; i < row * across + from + 4; i++) {
        let near = 0
        for (let k = 1; k < CORE; k++) near = off(i, k) < off(i, near) ? k : near
        for (let c = 0; c < 3; c++) p[i * 3 + c] = 2 * up.core[near * 3 + c]! - p[i * 3 + c]!
      }
    }
    for (let k = 0; k < 60; k++) cloth.advance(up, 1 / 120)
    let long = 0
    for (let i = across; i < rows * across; i++) long = Math.max(long, hold[i]! < 1 ? apart(p, i, i - across) / cloth.long[i]! - 1 : 0)
    assert.ok(long < 0.15, `${full} ${r}: ${long}`)
  }
})

/** A thick open sleeve that nothing holds to the wrist, as wide there as above. */
function open(full: number): SleeveCloth {
  const thick: Material = { thick: 0.0021, weight: 0.4, bendDown: 25e-6, bendRound: 14e-6, shear: 40, bendRubs: 4e-5, shearRubs: 0.8, rub: 0.9, opens: 0.1 }
  const net = sleeve(full)
  for (let i = across; i < rows * across; i++) {
    net.hold[i] = 0
    const angle = 2 * Math.PI * (i % across) / across
    const w = 42 + full * eased(2 * Math.floor(i / across) / (rows - 1))
    net.rest[i * 3] = w * Math.cos(angle)
    net.rest[i * 3 + 2] = w * Math.sin(angle)
  }
  net.cuff = rows
  net.falls = true
  return new SleeveCloth(net, { ...KNITTED_SLEEVE, weight: thick.weight, rub: thick.rub, of: thick }, drive(net, 0))
}

test('an open sleeve of cloth as measured is back where it hung soon after its arm is, however far up that was', () => {
  for (const [up, full] of [[1.6, 45], [2.4, 45], [2.4, 30]] as const) {
    const cloth = open(full)
    const at = (t: number) => up * (eased((t - 0.1) / 0.6) - eased((t - 1.6) / 0.6))
    let slid = 0
    for (let k = 0; k <= 3.7 * 120; k++) {
      cloth.advance(drive(cloth.net, at(k / 120)), k ? 1 / 120 : 0)
      if (k === 1.6 * 120) slid = most(cloth.moved)
    }
    assert.ok(slid > 20, `${up} ${full}: ${slid}`)
    assert.ok(most(cloth.moved) < 5, `${up} ${full}: ${most(cloth.moved)}`)
  }
})

/** One gathered at its cuff, of cloth as measured, with as many points round as there are vertices to have them of. */
function gathered(falls: boolean): SleeveCloth {
  const thick: Material = { thick: 0.0021, weight: 0.4, bendDown: 25e-6, bendRound: 14e-6, shear: 40, bendRubs: 4e-5, shearRubs: 0.8, rub: 0.9, opens: 0.1 }
  const net = sleeve(45)
  net.falls = falls
  return new SleeveCloth(net, { ...KNITTED_SLEEVE, weight: thick.weight, rub: thick.rub, of: thick }, drive(net, 0))
}

test('a sleeve that falls hangs under a lifted arm, one that does not stays round it, and both are back as drawn after', () => {
  const [falls, round] = [gathered(true), gathered(false)]
  const at = (t: number) => 1.6 * (eased((t - 0.1) / 0.6) - eased((t - 2.6) / 0.6))
  /** How far below the forearm's middle the middle of what is round it lies. */
  const below = ({ points: p, net: { rest } }: SleeveCloth, angle: number) => {
    const goal = bent(rest, angle)
    let sum = 0
    for (let i = across * 12; i < across * 18; i++) sum += (goal[i * 3 + 1]! - p[i * 3 + 1]!) / (across * 6)
    return sum
  }
  for (let k = 0; k <= 5.2 * 120; k++) {
    for (const cloth of [falls, round]) cloth.advance(drive(cloth.net, at(k / 120)), k ? 1 / 120 : 0)
    if (k === 2.5 * 120) assert.ok(below(falls, at(2.5)) > below(round, at(2.5)) + 5, `${below(falls, at(2.5))} ${below(round, at(2.5))}`)
  }
  for (const cloth of [falls, round]) assert.ok(most(cloth.moved) < 5, `${most(cloth.moved)}`)
})

test('one that falls lies still at last, exactly as drawn, however light its points are', () => {
  const thin: Material = { thick: 0.0021, weight: 0.05, bendDown: 25e-6, bendRound: 14e-6, shear: 40, bendRubs: 4e-5, shearRubs: 0.8, rub: 0.9, opens: 0.1 }
  const net = sleeve(45)
  net.falls = true
  const cloth = new SleeveCloth(net, { ...KNITTED_SLEEVE, weight: thin.weight, rub: thin.rub, of: thin }, drive(net, 0))
  const at = (t: number) => 1.6 * (eased((t - 0.1) / 0.6) - eased((t - 1.6) / 0.6))
  for (let k = 0; k <= 6 * 120; k++) cloth.advance(drive(net, at(k / 120)), k ? 1 / 120 : 0)
  assert.equal(most(cloth.moved), 0)
})

/** How much of its lower half has the inside out, against how it was drawn on the arm. */
function turnedOver({ points: p, net: { rest } }: SleeveCloth, angle: number): number {
  const goal = bent(rest, angle)
  const out = (q: ArrayLike<number>, i: number) => {
    const [a, b, c] = [i * 3, (i % across === across - 1 ? i + 1 - across : i + 1) * 3, (i - across) * 3]
    const [x, y, z] = [0, 1, 2].map(k => q[b + k]! - q[a + k]!) as [number, number, number]
    const [u, v, w] = [0, 1, 2].map(k => q[c + k]! - q[a + k]!) as [number, number, number]
    return [y * w - z * v, z * u - x * w, x * v - y * u] as const
  }
  let turned = 0
  for (let i = across * rows / 2; i < across * rows; i++) {
    const [one, drawn] = [out(p, i), out(goal, i)]
    if (one[0] * drawn[0] + one[1] * drawn[1] + one[2] * drawn[2] < 0) turned++
  }
  return turned / (across * rows / 2)
}

test('an open sleeve of cloth as measured comes down with its arm, and does not turn over on it', () => {
  for (const [up, full] of [[1.6, 45], [2.4, 45], [2.4, 60]] as const) {
    const cloth = open(full)
    const at = (t: number) => up * (eased((t - 0.1) / 0.6) - eased((t - 1.6) / 0.6))
    const some: number[] = []
    for (let k = 0; k <= 2.6 * 120; k++) {
      cloth.advance(drive(cloth.net, at(k / 120)), k ? 1 / 120 : 0)
      if (k > 2.0 * 120) some.push(turnedOver(cloth, at(k / 120)))
    }
    assert.ok(Math.max(...some) < 0.02, `${up} ${full}: ${Math.max(...some)}`)
  }
})

const RING = 8
function flat(rings: number) {
  return Float32Array.from({ length: rings * RING * 3 }, (_, o) => {
  const [r, i] = [Math.floor(o / 3 / RING), Math.floor(o / 3) % RING]
  return [50 + 40 * Math.cos(2 * Math.PI * (i + 0.5) / RING), r * 10, i < RING / 2 ? 1 : 0][o % 3]!
})
}
const painted = (back: number, over: number) => [new Float32Array(100).fill(back), new Float32Array(100).fill(over)]

test('where a sleeve ends is where it is painted no further, before and behind', () => {
  assert.deepEqual(endsOf(flat(20), RING, painted(500, 500)), [19, 19])
  assert.deepEqual(endsOf(flat(20), RING, painted(120, 145)), [12, 14])
  assert.ok(Math.abs(intoOpen(flat(20), RING, 12) - (120 - 40 * Math.cos(Math.PI / 8))) < 1e-3)
})

test('a sleeve narrow only below where it is painted is open, and one drawn in within that has a cuff', () => {
  const rings = 20
  const rest = Float32Array.from({ length: rings * RING * 3 }, (_, o) => {
    const [r, i] = [Math.floor(o / 3 / RING), Math.floor(o / 3) % RING]
    const wide = r < 14 ? 40 + r : 22
    return [wide * Math.cos(2 * Math.PI * i / RING), -r * 10, wide * Math.sin(2 * Math.PI * i / RING)][o % 3]!
  })
  const heights = Array.from({ length: rings }, (_, r) => r * 10)
  const told = (ends?: [number, number]) => holdOf(rest, RING, new Float32Array(rings * RING).fill(1), heights, 0, ends)
  const drawnIn = told()
  assert.ok(drawnIn.cuff < rings, `${drawnIn.cuff}`)
  assert.deepEqual(told([19, 19]), drawnIn)
  const open = told([10, 12])
  assert.equal(open.cuff, rings)
  assert.equal(open.end, 12)
  assert.equal(open.band, drawnIn.cuff)
  assert.ok(open.hold.subarray(8 * RING, 12 * RING).every(v => v < 1))
})

test('of a coat drawn with one cuff plainly narrow and the other just not, both are cuffs, and two open sleeves stay open', () => {
  const sleeve = (end: number, wide = 60) => {
    const drawn = Float32Array.from({ length: 20 * RING * 3 }, (_, o) => {
      const [r, i] = [Math.floor(o / 3 / RING), Math.floor(o / 3) % RING]
      const from = wide * (r < 15 ? 1 : 1 - (1 - end) * Math.min(1, (r - 14) / 2))
      return [from * Math.cos(2 * Math.PI * i / RING), -r * 10, from * Math.sin(2 * Math.PI * i / RING)][o % 3]!
    })
    const worn = { drawn, heights: Float32Array.from({ length: 20 * RING }, (_, v) => Math.floor(v / RING) * 10), follows: new Float32Array(20 * RING).fill(1) } as unknown as WornOnArm
    return { worn, ring: RING, garment: 'coat' }
  }
  const [narrow, wider, open] = [sleeve(0.8), sleeve(0.88), sleeve(1)]
  assert.deepEqual([narrow, wider, open].map(({ worn, ring }) => hasCuff(worn, ring)), [true, false, false])
  const [own, other] = pairedCuffs([narrow, wider])
  assert.equal(own, undefined)
  assert.ok(hasCuff(wider.worn, RING, undefined, other))
  assert.deepEqual(pairedCuffs([narrow, open]), [undefined, undefined])
  assert.deepEqual(pairedCuffs([wider, wider]), [undefined, undefined])
  assert.deepEqual(pairedCuffs([narrow, { ...wider, garment: 'shirt' }]), [undefined, undefined])
  assert.deepEqual(pairedCuffs([narrow, sleeve(0.88, 90)]), [undefined, undefined])
})
