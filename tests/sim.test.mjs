import assert from 'node:assert/strict'
import { after, before, describe, test } from 'node:test'
import { modules } from './harness.mjs'
import { SKILL, hop } from './pilot.mjs'

let server, World, PLANETS, ground, Flight, TUNE, STEP, Run, mulberry32
before(async () => {
  const m = await modules(['sim/World', 'sim/Flight', 'sim/Run', 'sim/Noise'])
  server = m.server
  ;({ World, PLANETS, ground } = m.result[0]); ({ Flight, TUNE, STEP } = m.result[1]); ({ Run } = m.result[2]); ({ mulberry32 } = m.result[3])
})
after(() => server.close())
const planet = id => PLANETS.find(p => p.id === id)
const still = { up: false, side: 0 }

describe('every pad can be reached', () => {
  for (const id of ['earth', 'mars', 'jupiter', 'venus']) test(id, () => {
    for (const seed of [1, 2, 3]) for (const way of [1, -1]) for (let i = 0; i < 45; i++) {
      const random = mulberry32(seed * 1000 + i)
      let tries = 0
      while (!hop(new Run(planet(id), seed, undefined, i * way), way, random, SKILL.good)) assert.ok(++tries < 12, `seed ${seed}, pad ${(i + 1) * way}`)
    }
  })
})

describe('landing', () => {
  /** Drops the rocket onto the home pad exactly as described. */
  const drop = ({ vy = -1, vx = 0, lean = 0, x = 0, fuel = 5 }) => {
    const events = [], run = new Run(planet('earth'), 1, e => events.push(e))
    run.step({ up: true, side: 0 })
    Object.assign(run.flight, { x, y: run.world.home.y + 0.001, vx, vy, lean, fuel })
    run.step(still)
    return { run, events, last: events.at(-1) }
  }
  test('inside each limit is safe', () => {
    for (const o of [{ vy: -3.9 }, { vx: 1.95 }, { vx: -1.95 }, { lean: 0.17 }, { x: 4.7 }, { fuel: 0 }]) assert.equal(drop(o).last.type, 'land', JSON.stringify(o))
  })
  test('outside each limit ends the run, and says why', () => {
    for (const [o, end] of [[{ vy: -4.1 }, 'fast'], [{ vx: 2.2 }, 'sideways'], [{ lean: 0.25 }, 'tilted'], [{ x: 4.9 }, 'edge'], [{ x: -7 }, 'edge']]) assert.equal(drop(o).run.end, end, JSON.stringify(o))
  })
  test('the marker shows only when it would land', () => {
    const run = new Run(planet('earth'), 1), { home } = run.world
    assert.equal(run.landing, false, 'on the pad')
    run.step({ up: true, side: 0 })
    const at = o => { Object.assign(run.flight, { x: 0, y: home.y + 5, vx: 0, vy: -1, lean: 0 }, o); return run.landing }
    for (const o of [{}, { vy: -3.9 }, { x: 4.7 }]) assert.equal(at(o), true, JSON.stringify(o))
    for (const o of [{ vy: 1 }, { vy: -4.1 }, { vx: 2.2 }, { lean: 0.25 }, { x: 4.9 }, { x: 16 }, { y: home.y - 1 }]) assert.equal(at(o), false, JSON.stringify(o))
  })
  test('fills the tank, and a new pad\'s bullseye fills it to 110%', () => {
    assert.equal(drop({ x: 3 }).run.flight.fuel, TUNE.tank)
    assert.equal(drop({}).run.flight.fuel, TUNE.tank, 'bouncing on the same pad earns nothing')
    const events = [], run = new Run(planet('earth'), 1, e => events.push(e)), pad = run.world.pad(1)
    run.step({ up: true, side: 0 })
    Object.assign(run.flight, { x: pad.x, y: pad.y + 0.001, vx: 0, vy: -1 })
    run.step(still)
    assert.equal(events.at(-1).bullseye, true)
    assert.equal(run.flight.fuel, TUNE.tank * 1.1)
    assert.equal(run.landings, 1)
  })
  test('the side of a pad and the ground both end the run', () => {
    const run = new Run(planet('earth'), 1)
    run.step({ up: true, side: 0 })
    Object.assign(run.flight, { x: -7, y: 0, vx: 3, vy: 0 })
    for (let i = 0; i < 30 && !run.end; i++) run.step(still)
    assert.equal(run.end, 'side')
    const low = new Run(planet('earth'), 1)
    low.step({ up: true, side: 0 })
    Object.assign(low.flight, { x: 16, y: 4, fuel: 0 })
    for (let i = 0; i < 300 && !low.end; i++) low.step(still)
    assert.equal(low.end, 'fuel')
  })
})

describe('flight', () => {
  const calm = { gravity: 5, wind: () => 0 }
  test('letting go of a nudge brings it upright, and drifting is free', () => {
    const f = new Flight(); f.y = 30
    for (let i = 0; i < 60; i++) f.step({ up: false, side: 1 }, calm)
    assert.ok(f.lean > 0.3 && f.vx > 2)
    const { fuel } = f
    for (let i = 0; i < 60; i++) f.step(still, calm)
    assert.ok(Math.abs(f.lean) < 0.01)
    assert.equal(f.fuel, fuel)
  })
  test('the ceiling holds on every planet', () => {
    for (const p of PLANETS) {
      const f = new Flight(); let top = 0
      for (let i = 0; i < 60 * 40; i++) { f.fuel = 8; f.step({ up: true, side: 0 }, { gravity: p.gravity, wind: () => 0 }); top = Math.max(top, f.y) }
      assert.ok(top > 50 && top < 65, `${p.id} reached ${top}`)
    }
  })
  test('an empty tank does nothing', () => {
    const f = new Flight(); f.fuel = 0; f.y = 20
    f.step({ up: true, side: 1 }, calm)
    assert.equal(f.burning, 0); assert.equal(f.nudging, 0); assert.ok(f.vy < 0)
  })
  test('out of fuel, it tips the way it is going: upright enough to land at first, then into a nose dive', () => {
    for (const vx of [3, -3]) {
      const f = new Flight(); Object.assign(f, { fuel: 0, y: 60, vx })
      const after = seconds => { for (let i = 0; i < seconds * 60; i++) f.step(still, calm); return f.lean * Math.sign(vx) }
      const early = after(0.5), late = after(3)
      assert.ok(early > 0 && early < TUNE.safe.lean, `${early} after half a second`)
      assert.ok(late > 2.8 && late <= Math.PI, `${late} after three more`)
      f.fuel = 2
      assert.ok(Math.abs(after(1.5)) < 0.01, 'more fuel rights it')
    }
  })
  test('a nose dive ends as out of fuel, even onto a pad', () => {
    for (const x of [0, 16]) {
      const run = new Run(planet('earth'), 1)
      run.step({ up: true, side: 0 })
      Object.assign(run.flight, { x, y: 35, vx: 0, vy: 0, fuel: 0 })
      while (!run.end) run.step(still)
      assert.equal(run.end, 'fuel')
      assert.ok(Math.abs(run.flight.lean) > 2.5, `${run.flight.lean}`)
    }
  })
})

describe('world', () => {
  test('the same seed gives the same journey, whichever way you explore first', () => {
    const a = new World(planet('venus'), 7), b = new World(planet('venus'), 7)
    a.pad(30); a.pad(-30); b.pad(-30); b.pad(30)
    for (let i = -30; i <= 30; i++) assert.deepEqual(a.pad(i), b.pad(i))
    assert.notDeepEqual(new World(planet('venus'), 8).pad(1), a.pad(1))
    assert.notEqual(a.pad(3).x, -a.pad(-3).x, 'left is its own journey')
  })
  test('pads never overlap and stay well above the ground', () => {
    for (const p of PLANETS) { const w = new World(p, 3); for (let i = 1; i < 60; i++) {
      const a = w.pad(i - 1), b = w.pad(i)
      assert.ok(b.x - b.half - a.x - a.half > 10); assert.ok(b.y - ground(b.x) > 1.5)
    } }
  })
  test('the wind never jumps, and there is none at pad level', () => {
    for (const p of PLANETS) {
      const w = new World(p, 5)
      for (let x = -900, last = w.wind(x, 40); x < 900; x += 0.1) { const now = w.wind(x, 40); assert.ok(Math.abs(now - last) < 0.6, `${p.id} at ${x}`); last = now }
      for (let i = -20; i <= 20; i++) assert.ok(Math.abs(w.wind(w.pad(i).x, w.pad(i).y)) < 1e-9)
      let top = 0
      for (let x = -3000; x < 3000; x += 5) top = Math.max(top, Math.abs(w.gale(x)))
      assert.ok(top <= p.wind[1] && top > p.wind[1] * 0.8, `${p.id} blows up to ${top}`)
    }
  })
  test('finds the next pad in each direction', () => {
    const w = new World(planet('earth'), 2)
    assert.equal(w.next(0, 1).index, 1); assert.equal(w.next(0, -1).index, -1)
    assert.equal(w.next(w.pad(4).x + 1, 1).index, 5); assert.equal(w.next(w.pad(4).x + 1, -1).index, 4)
    assert.equal(w.next(w.pad(-4).x - 1, 1).index, -4)
  })
})

describe('run', () => {
  test('turning back adds to flown, never to distance', () => {
    const run = new Run(planet('mars'), 4), random = mulberry32(9)
    while (!hop(run, 1, random)) assert.ok(!run.end)
    const { distance, flown } = run
    assert.ok(distance >= run.world.pad(1).x - 1)
    hop(run, -1, random)
    assert.equal(run.side, 1)
    assert.ok(run.flown > flown + 20)
    assert.ok(run.distance < distance + 3)
  })
  test('the surprise comes once a flight, after three seconds up high', () => {
    let seen = 0
    const run = new Run(planet('mars'), 1, e => { if (e.type === 'surprise') seen++ })
    run.step({ up: true, side: 0 })
    for (let i = 0; i < 60 * 12; i++) { Object.assign(run.flight, { x: 0, y: 36, vy: 0, vx: 0 }); run.step(still); assert.equal(seen, i * STEP < 2.9 ? 0 : Math.min(1, seen)) }
    assert.equal(seen, 1)
  })
  test('the surprise brings two seconds of fuel, even to an empty tank, but never more than a bullseye does', () => {
    for (const [before, after] of [[0, 2], [3, 5], [8, 8.8]]) {
      const run = new Run(planet('mars'), 1, e => { if (e.type === 'surprise') seen = true })
      let seen = false
      run.step({ up: true, side: 0 })
      while (!seen) { Object.assign(run.flight, { x: 0, y: 36, vy: 0, vx: 0, fuel: before }); run.step(still) }
      assert.ok(Math.abs(run.flight.fuel - after) < 1e-9, `${before} became ${run.flight.fuel}`)
    }
  })
  test('nothing moves after the end', () => {
    const run = new Run(planet('jupiter'), 1)
    run.step({ up: true, side: 0 })
    run.flight.x = 20
    while (!run.end) run.step(still)
    const { x, y } = run.flight
    run.step({ up: true, side: 1 })
    assert.deepEqual([run.flight.x, run.flight.y], [x, y])
  })
})
