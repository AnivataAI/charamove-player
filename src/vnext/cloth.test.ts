import type { ClothNet } from './cloth'
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { CLOTH_RATE, fabricOf, HangingCloth, PLEATED } from './cloth'
import { madeOf } from './garment'

const MIDDLE = 100
const across = 24

/** A round skirt, `long` metres of cloth from the waist. */
function skirt(long: number, rows = 10, metre = 1000): ClothNet {
  const rest = new Float64Array(rows * across * 3)
  for (let i = 0; i < rows * across; i++) {
    const down = Math.floor(i / across) / (rows - 1) * long * metre
    const angle = 2 * Math.PI * (i % across) / across
    rest.set([MIDDLE + (90 + 0.5 * down) * Math.cos(angle), -Math.sqrt(0.75) * down, (90 + 0.5 * down) * Math.sin(angle)], i * 3)
  }
  return { across, rows, closed: true, rest, metre }
}

const eased = (u: number) => Math.min(1, Math.max(0, u)) ** 2 * (3 - 2 * Math.min(1, Math.max(0, u)))

/** Goes through a move, given the poses `ticks` a second; what there is `at` each frame. */
function go(cloth: HangingCloth, seconds: number, drive: (t: number) => { turn?: number, x?: number }, each: (t: number) => void = () => {}, ticks = 120): void {
  const goal = new Float64Array(cloth.net.rest)
  for (let k = 0; k <= seconds * ticks; k++) {
    const { turn = 0, x = 0 } = drive(k / ticks)
    for (let o = 0; o < goal.length; o += 3) goal[o] = cloth.net.rest[o]! + x
    cloth.advance({ goal, turn, middle: MIDDLE, wind: 0 }, k ? 1 / ticks : 0)
    each(k / ticks)
  }
}

const apart = (p: ArrayLike<number>, a: number, b: number) => Math.hypot(p[a * 3]! - p[b * 3]!, p[a * 3 + 1]! - p[b * 3 + 1]!, p[a * 3 + 2]! - p[b * 3 + 2]!)
const turnAndStop = (t: number) => ({ turn: 0.52 * eased((t - 0.1) / 0.45) })

/** How far a row is behind the waist, in radians. */
function behind({ points, net: { rest } }: HangingCloth, row: number): number {
  let sum = 0
  for (let o = row * across * 3; o < (row + 1) * across * 3; o += 3) {
    const [x, z, u, w] = [points[o]! - MIDDLE, points[o + 2]!, rest[o]! - MIDDLE, rest[o + 2]!]
    sum += (z * u - x * w) / (u * u + w * w) / across
  }
  return sum
}

test('cloth does not grow longer, nor wider than its folds allow', () => {
  const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
  const { rest, rows } = cloth.net
  let [down, round] = [0, 0]
  go(cloth, 2, turnAndStop, () => {
    for (let i = across; i < rows * across; i++) {
      const next = (i + 1) % across ? i + 1 : i + 1 - across
      down = Math.max(down, Math.abs(apart(cloth.points, i, i - across) / apart(rest, i, i - across) - 1))
      round = Math.max(round, apart(cloth.points, i, next) / apart(rest, i, next) - 1)
    }
  })
  assert.ok(down < 0.005)
  assert.ok(round < 0.01)
})

test('cloth comes after a turn from the top down, goes past it once and less the second time', () => {
  const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
  const hem: number[] = []
  const most = Array.from({ length: cloth.net.rows }, () => ({ far: 0, at: 0 }))
  go(cloth, 3, turnAndStop, (t) => {
    hem.push(behind(cloth, cloth.net.rows - 1))
    for (const [r, m] of most.entries()) {
      const far = behind(cloth, r)
      if (far > m.far) Object.assign(m, { far, at: t })
    }
  })
  for (let r = 2; r < most.length; r++) {
    assert.ok(most[r]!.far > most[r - 1]!.far)
    assert.ok(most[r]!.at >= most[r - 1]!.at)
  }
  const past = Math.min(...hem)
  const back = Math.max(...hem.slice(hem.indexOf(past)))
  assert.ok(past < -0.05)
  assert.ok(back < -0.4 * past)
})

test('cloth swings as fast as its length says', () => {
  const half = (long: number) => {
    const cloth = new HangingCloth(skirt(long), PLEATED, null)
    const at: number[] = []
    let last = 0
    go(cloth, 4, t => ({ x: 100 * eased(t / 0.1) }), (t) => {
      const far = cloth.moved[(cloth.net.rows - 1) * across * 3 + across / 4 * 3]!
      if (t > 0.15 && far * last < 0) at.push(t)
      last = far
    }, CLOTH_RATE)
    return at[1]! - at[0]!
  }
  const ratio = half(0.7) / half(0.35)
  assert.ok(ratio > 1.41 * 0.75)
  assert.ok(ratio < 1.41 * 1.25)
})

test('cloth comes to rest just as it was drawn, and sleeps', () => {
  const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
  go(cloth, 5, turnAndStop)
  assert.ok(cloth.asleep)
  assert.ok(cloth.moved.every(v => v === 0))
})

test('cloth is the same to the bit however many frames are drawn, and each time', () => {
  const ends = [30, 60, 120, 30].map((frames) => {
    const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
    const seen: Float64Array[] = []
    go(cloth, 1.2, turnAndStop, t => Math.round(t * 120) % (120 / frames) === 0 && Math.round(t * 120) % 4 === 0 && seen.push(cloth.points.slice()))
    return seen
  })
  for (const other of ends.slice(1)) assert.deepEqual(other, ends[0])
})

test('once round is no more to cloth where the angle is told anew from the other side', () => {
  const [on, told] = [0, 1].map((anew) => {
    const cloth = new HangingCloth(skirt(300), PLEATED)
    let furthest = 0
    go(cloth, 6, (t) => {
      const turn = 2 * Math.PI * eased(t / 4)
      return { turn: anew && turn > Math.PI ? turn - 2 * Math.PI : turn }
    }, () => { furthest = Math.max(furthest, Math.abs(behind(cloth, 9))) })
    return { points: Array.from(cloth.points), furthest }
  })
  assert.ok(Math.abs(told!.furthest - on!.furthest) < 1e-6, `${told!.furthest} against ${on!.furthest}`)
  const off = Math.max(...told!.points.map((v, i) => Math.abs(v - on!.points[i]!)))
  assert.ok(off < 0.05, `${off} off`)
})

test('cloth stays out of what is under it', () => {
  const net = skirt(0.35)
  const least = (i: number) => Math.hypot(net.rest[i * 3]! - MIDDLE, net.rest[i * 3 + 2]!) - 5
  const cloth = new HangingCloth(net, PLEATED, {
    at: () => {},
    push: (p, o, i) => {
      const far = Math.hypot(p[o]! - MIDDLE, p[o + 2]!)
      if (far >= least(i)) return false
      p[o] = MIDDLE + (p[o]! - MIDDLE) * least(i) / far
      p[o + 2] = p[o + 2]! * least(i) / far
      return true
    },
  })
  go(cloth, 2, t => ({ x: 60 * eased(t / 0.2) - 60 * eased((t - 0.4) / 0.2) }), () => {
    for (let i = across; i < net.rows * across; i++) assert.ok(Math.hypot(cloth.points[i * 3]! - MIDDLE, cloth.points[i * 3 + 2]!) > least(i) - 1)
  })
})

/** Breath: up to 4 px a second here, where a metre is 1000. */
const breath = (t: number) => Math.sin(2 * Math.PI * t / 3.6) * 2.3

test('breath does not stir cloth, that goes along with it as drawn and still comes to rest', () => {
  const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
  go(cloth, 2, t => ({ x: breath(t) }), () => assert.ok(cloth.home))
  const swung = new HangingCloth(skirt(0.35), PLEATED, null)
  let far = 0
  go(swung, 5, t => ({ ...turnAndStop(t), x: breath(t) }), () => { far = Math.max(far, ...swung.moved.map(Math.abs)) })
  assert.ok(far > 10)
  assert.ok(swung.home)
})

test('cloth sewn to a chest that has breathed in does not jump as it is woken', () => {
  const cloth = new HangingCloth(skirt(0.35), PLEATED, null)
  const { rest } = cloth.net
  // Broadest at the top, and nothing of it left half way down.
  const goal = rest.map((v, o) => o % 3 === 1 ? v : v + (v - (o % 3 ? 0 : MIDDLE)) * 0.01 * Math.max(0, 1 + rest[o - o % 3 + 1]! / 150))
  for (let k = 0; k < 90; k++) cloth.advance({ goal, turn: 0, middle: MIDDLE, wind: 0 }, k ? 1 / 30 : 0)
  assert.ok(cloth.asleep)
  cloth.advance({ goal, turn: 1e-3, middle: MIDDLE, wind: 0 }, 1 / 30)
  assert.ok(!cloth.asleep)
  assert.ok(cloth.moved.every(v => Math.abs(v) < 0.5), `${cloth.moved.reduce((a, b) => Math.max(a, Math.abs(b)), 0)}`)
})

/** One front of a coat: an open sheet, round the trunk from the side to the middle of the chest. */
function front(): ClothNet {
  const [wide, rows] = [12, 12]
  const rest = new Float64Array(rows * wide * 3)
  for (let i = 0; i < rows * wide; i++) {
    const angle = Math.PI / 2 * (i % wide) / (wide - 1)
    rest.set([MIDDLE + 130 * Math.cos(angle), -500 * Math.floor(i / wide) / (rows - 1), 130 * Math.sin(angle)], i * 3)
  }
  return { across: wide, rows, closed: false, rest, metre: 1000 }
}
const COAT = { ...PLEATED, weight: 0.35, bend: 5000, fold: 600, closes: 0.2 }

test('the free edge of a front that is stiff round it as well does not turn over as the trunk turns fast', () => {
  /** The sharpest its edge has been turned from how it was drawn, as the cosine of that. */
  const sharpest = (bendRound: number) => {
    const cloth = new HangingCloth(front(), { ...COAT, bendRound }, null)
    const { across: wide, rows, rest } = cloth.net
    let least = 1
    go(cloth, 2, t => ({ turn: 1.2 * eased((t - 0.1) / 0.3) - 1.2 * eased((t - 0.8) / 0.3) }), () => {
      for (let r = 1; r < rows; r++) {
        // Against how what is next to it lies: that takes the turn of the whole out.
        const turned = (p: ArrayLike<number>) => {
          const [a, b, c] = [2, 1, 3].map(k => (r * wide + wide - k) * 3) as [number, number, number]
          const [ux, uz, wx, wz] = [p[b]! - p[a]!, p[b + 2]! - p[a + 2]!, p[a]! - p[c]!, p[a + 2]! - p[c + 2]!]
          return Math.atan2(wx * uz - wz * ux, wx * ux + wz * uz)
        }
        least = Math.min(least, Math.cos(turned(cloth.points) - turned(rest)))
      }
    })
    return least
  }
  const [soft, stiff] = [sharpest(0), sharpest(30000)]
  assert.ok(stiff > 0.7, `${stiff}`)
  assert.ok(stiff > soft, `${stiff} ${soft}`)
})

test('what a sleeve lies on goes along with the trunk, the rest of that front still swings, and all of it comes to rest', () => {
  const swung = (leaning: boolean) => {
    const cloth = new HangingCloth(front(), COAT, null)
    const { across: wide, rows, rest } = cloth.net
    const leans = leaning ? Float64Array.from({ length: rest.length / 3 }, (_, i) => i % wide < 3 ? 1 : 0) : undefined
    const far = [0, 0]
    const goal = new Float64Array(rest)
    for (let k = 0; k <= 120 * 5; k++) {
      for (let o = 0; o < goal.length; o += 3) goal[o] = rest[o]! + 60 * eased(k / 120 / 0.3)
      cloth.advance({ goal, turn: 0, middle: MIDDLE, wind: 0, leans }, k ? 1 / 120 : 0)
      for (const [n, c] of [0, wide - 1].entries()) far[n] = Math.max(far[n]!, Math.abs(cloth.moved[((rows - 1) * wide + c) * 3]!))
    }
    assert.ok(cloth.home)
    return far as [number, number]
  }
  const [free, lain] = [swung(false), swung(true)]
  assert.ok(lain[0] < free[0] / 2, `${lain} ${free}`)
  assert.ok(lain[1] > 5, `${lain}`)
})

/** A front of knit, held 40 off how it was drawn by something it has caught on, that trembles by `by`; where it was drawn is free unless `barred`. */
function caught(by: number, barred = false): HangingCloth {
  const net = front()
  const { of } = madeOf({ garments: [{ id: 'a', fabric: 'knit_fine', make: 'single' }], garmentsOnTrial: true }, { garment: 'a', name: 'a', role: 'trunk' }, PLEATED, PLEATED)!
  let asDrawn = false
  let step = 0
  let there = false
  const cloth = new HangingCloth(net, fabricOf(of!), {
    drawn: () => { asDrawn = true },
    at: () => {
      asDrawn = false
      step++
    },
    push: (p, o, i) => {
      if (!there || (asDrawn && !barred) || i < 8 * net.across) return false
      const least = net.rest[o]! + 40 + (step % 3 ? 0 : by)
      if (p[o]! >= least) return false
      p[o] = least
      return true
    },
  })
  // Only once it has learnt how it hangs.
  there = true
  return cloth
}

test('cloth that has caught on something goes back once it hangs, tremble as it may, if nothing is where it was drawn and she stands as drawn', () => {
  const goes = (cloth: HangingCloth, leant = 0) => {
    const { rest } = cloth.net
    const goal = Float64Array.from(rest, (v, o) => o % 3 === 2 ? v - leant * rest[o - 1]! : v)
    for (let k = 0; k <= 30 * 7; k++) cloth.advance({ goal, turn: 0, middle: MIDDLE, wind: 0, stirred: k < 6 }, k ? 1 / 30 : 0)
    return cloth
  }
  for (const by of [0, 0.1]) {
    const cloth = goes(caught(by))
    assert.ok(cloth.home && cloth.moved.every(v => v === 0), `${by}: ${Math.max(...cloth.moved)}`)
  }
  // Else it stays where it is; but it comes to rest there.
  for (const cloth of [goes(caught(0.1, true)), goes(caught(0.1), 0.5)]) assert.ok(!cloth.home && cloth.asleep && Math.max(...cloth.moved) > 30)
})

test('a short stiff piece left askew on a chest that has breathed in goes home, and on one leant over it does not', () => {
  const { of } = madeOf({ garments: [{ id: 'a', fabric: 'shirting_plain', make: 'double' }], garmentsOnTrial: true }, { garment: 'a', name: 'a', role: 'trunk' }, PLEATED, PLEATED)!
  const whole = front()
  // The top of a front, no longer than a collar: 3% of it is next to nothing.
  const rows = 3
  const net = { ...whole, rows, rest: whole.rest.slice(0, rows * whole.across * 3) }
  const tall = Math.abs(net.rest[net.rest.length - 2]! - net.rest[1]!)
  assert.ok(tall * 0.03 < 5, `${tall}`)
  for (const swells of [0, 7, 40]) {
    const cloth = new HangingCloth(net, { ...fabricOf(of!), stiff: true }, null)
    const goal = Float64Array.from(net.rest, (v, o) => o % 3 === 2 ? v + swells * Math.abs(net.rest[o - 1]! - net.rest[1]!) / tall : v)
    const drive = { goal, turn: 0, middle: MIDDLE, wind: 0 }
    cloth.advance(drive, 0)
    // Off by more than 3% of it, and at rest there.
    cloth.restore(drive, Array.from(goal, (v, o) => v + cloth.hangs[o]! + (o % 3 === 2 ? 6 * Math.floor(o / 3 / net.across) / (rows - 1) : 0)))
    ;(cloth as any).step = () => {}
    let was = cloth.moved.slice()
    let fast = 0
    for (let k = 1; k <= 300; k++) {
      cloth.advance(drive, 1 / 30)
      fast = Math.max(fast, ...cloth.moved.map((v, o) => Math.abs(v - was[o]!)))
      was = cloth.moved.slice()
    }
    assert.equal(cloth.home, swells < 40, `${swells}`)
    assert.ok(cloth.home ? cloth.moved.every(v => v === 0) && fast < 0.1 : Math.max(...cloth.moved) > 5, `${swells} ${fast}`)
  }
})

test('a small stiff piece that trembles goes back too slowly to be seen to, goes along with the least breath, and is not taken to be still while she moves', () => {
  const { of } = madeOf({ garments: [{ id: 'a', fabric: 'shirting_plain', make: 'double' }], garmentsOnTrial: true }, { garment: 'a', name: 'a', role: 'trunk' }, PLEATED, PLEATED)!
  const net = front()
  let step = 0
  let there = false
  const cloth = new HangingCloth(net, { ...fabricOf(of!), stiff: true }, {
    drawn: () => { there = false },
    at: () => {
      there = step > 0
      step++
    },
    // Something under its hem that shakes it by a tenth.
    push: (p, o, i) => {
      if (!there || i < (net.rows - 1) * net.across) return false
      const least = net.rest[o]! + 1.5 + (step % 3 ? 0 : 0.1)
      if (p[o]! >= least) return false
      p[o] = least
      return true
    },
  })
  const goal = net.rest.slice()
  const go = (x: number, k: number) => {
    for (let o = 0; o < goal.length; o += 3) goal[o] = net.rest[o]! + x
    cloth.advance({ goal, turn: 0, middle: MIDDLE, wind: 0 }, k ? 1 / 30 : 0)
  }
  // While she moves, however evenly, it is neither home nor asleep.
  for (let k = 0; k <= 60; k++) {
    go(20 * Math.sin(k / 6), k)
    if (k > 3) assert.ok(!cloth.home && !cloth.asleep && !cloth.going, `${k}`)
  }
  const last = 20 * Math.sin(10)
  let was = cloth.moved.slice()
  let fast = 0
  for (let k = 1; k <= 700; k++) {
    const went = cloth.going
    go(last, k)
    if (went) fast = Math.max(fast, ...cloth.moved.map((v, o) => Math.abs(v - was[o]!)))
    was = cloth.moved.slice()
  }
  assert.ok(cloth.home && cloth.moved.every(v => v === 0))
  assert.ok(fast < 0.1, `${fast}`)
  // The least breath: it goes all of its way along, and stays as drawn on her.
  for (let k = 1; k <= 120; k++) {
    go(last + 0.3 * Math.sin(k / 17), k)
    for (let o = 0; o < goal.length; o++) assert.ok(Math.abs(cloth.points[o]! - goal[o]! - cloth.hangs[o]!) < 1e-9, `${k}`)
  }
})

test('rubbing does not leave cloth askew once she stands as drawn, though it holds it as she moves or leans', () => {
  const net = front()
  const { of } = madeOf({ garments: [{ id: 'a', fabric: 'knit_fine', make: 'single' }], garmentsOnTrial: true }, { garment: 'a', name: 'a', role: 'trunk' }, PLEATED, PLEATED)!
  const left = (settles: boolean) => {
    const cloth: any = new HangingCloth(net, fabricOf(of!), null)
    const [hem, before] = [(net.rows - 1) * net.across * 3, net.rest.slice()]
    // Pressed on, one of its points has slid by a hundredth of what holds it, and is a tenth of its length off.
    cloth.points.set(cloth.goalNow.map((v: number, o: number) => v + cloth.hangs[o]))
    cloth.points[hem + 1] += 50
    before.set(cloth.points)
    before[hem + 1] -= 0.01
    cloth.from.set(before)
    cloth.out.fill(0)
    cloth.out[hem + 2] = 1
    cloth.settles = settles
    cloth.rubs(0, MIDDLE)
    return cloth.points[hem + 1] - cloth.from[hem + 1]
  }
  assert.ok(Math.abs(left(false)) < 1e-9)
  assert.ok(Math.abs(left(true) - 0.01) < 1e-9)
})
