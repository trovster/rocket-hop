import { BODY, FEET, Flight, STEP, TALL, TUNE } from './Flight.ts'
import type { Air, Controls } from './Flight.ts'
import { World, ground, supports } from './World.ts'
import type { Pad, Planet } from './World.ts'

/** How a run ended. */
export type End = 'fast' | 'sideways' | 'tilted' | 'edge' | 'side' | 'ground' | 'fuel'
export type Event =
  | { type: 'takeoff'; pad: Pad }
  | { type: 'land'; pad: Pad; /** Soft and central. */ bullseye: boolean; /** Not just a bounce on the same pad. */ fresh: boolean; speed: number }
  | { type: 'crash'; end: End }
  | { type: 'surprise' }

/** Thickness of a pad. */
export const SLAB = 0.7
const BULLSEYE = { off: 0.8, speed: 1.5, tank: 1.1 }
/** Stay above this height for this many seconds for a surprise, which brings some seconds of fuel. */
const HIGH = { height: 35, time: 3, fuel: 2 }

/** One go: from the home pad until it goes wrong. */
export class Run {
  readonly world: World
  readonly flight = new Flight()
  readonly planet: Planet
  pad: Pad | undefined
  end: End | undefined
  /** Metres: the furthest from home, which is the score, and every metre travelled. */
  distance = 0
  flown = 0
  landings = 0
  /** The side of home that the furthest point is on. */
  side: 1 | -1 = 1
  private lastPad = 0
  private high = 0
  private seen = false
  private air: Air
  private tell: (event: Event) => void

  constructor(planet: Planet, seed: number, tell: (event: Event) => void = () => {}, start = 0) {
    this.planet = planet; this.tell = tell
    this.world = new World(planet, seed)
    this.air = { gravity: planet.gravity, wind: (x, y) => this.world.wind(x, y) }
    this.pad = this.world.pad(start)
    this.lastPad = start
    this.flight.x = this.pad.x; this.flight.y = this.pad.y
    this.distance = Math.abs(this.pad.x)
  }

  /** Coming down safely with both feet over a pad: it would land if the pad were right here. */
  get landing() {
    const f = this.flight, pad = this.world.nearest(f.x)
    return !this.pad && !this.end && f.safe && f.vy <= 0 && f.y >= pad.y && Math.abs(f.x - pad.x) <= pad.half - FEET
  }

  step(controls: Controls) {
    if (this.end) return
    const f = this.flight
    if (this.pad) {
      f.burning = f.nudging = 0
      f.lean *= Math.exp(-STEP / TUNE.leanTime)
      if (!controls.up || f.fuel <= 0) return
      this.tell({ type: 'takeoff', pad: this.pad })
      this.pad = undefined; this.high = 0; this.seen = false
    }
    const { x, y } = f
    f.step(controls, this.air)
    this.flown += Math.hypot(f.x - x, f.y - y)
    if (Math.abs(f.x) > this.distance) { this.distance = Math.abs(f.x); this.side = f.x < 0 ? -1 : 1 }
    this.high = f.y > HIGH.height ? this.high + STEP : 0
    if (this.high >= HIGH.time && !this.seen) {
      this.seen = true
      f.fuel = Math.min(f.fuel + HIGH.fuel, TUNE.tank * BULLSEYE.tank)
      this.tell({ type: 'surprise' })
    }
    this.touch(y)
  }

  /** Meets the pads and the ground. `from` is the height a step ago. */
  private touch(from: number) {
    const f = this.flight
    for (const pad of this.world.between(f.x - 12, f.x + 12)) {
      const off = Math.abs(f.x - pad.x)
      if (from >= pad.y && f.y <= pad.y && f.vy <= 0 && off < pad.half + FEET) return off > pad.half - FEET ? this.crash('edge', pad.y) : this.land(pad, off)
      const slab = off < pad.half + BODY && f.y < pad.y && f.y + TALL > pad.y - SLAB
      const post = this.planet.id !== 'jupiter' && f.y < pad.y && supports(pad.half).some(s => Math.abs(f.x - pad.x - s) < 0.9 + BODY)
      if (slab || post) return this.crash('side')
    }
    const floor = ground(f.x)
    if (f.y <= floor) this.crash(f.fuel <= 0 ? 'fuel' : 'ground', floor)
  }
  private land(pad: Pad, off: number) {
    const f = this.flight, { down, sideways, lean } = TUNE.safe, speed = -f.vy
    if (speed > down) return this.crash('fast', pad.y)
    if (Math.abs(f.vx) > sideways) return this.crash('sideways', pad.y)
    if (Math.abs(f.lean) > lean) return this.crash('tilted', pad.y)
    const bullseye = off <= BULLSEYE.off && speed <= BULLSEYE.speed, fresh = pad.index !== this.lastPad
    f.y = pad.y; f.vx = f.vy = 0; f.burning = f.nudging = 0
    f.fuel = TUNE.tank * (bullseye && fresh ? BULLSEYE.tank : 1)
    this.pad = pad; this.lastPad = pad.index
    if (fresh) this.landings++
    this.tell({ type: 'land', pad, bullseye: bullseye && fresh, fresh, speed })
  }
  private crash(end: End, y = this.flight.y) {
    // However it hits, toppling over with an empty tank is about the fuel.
    if (this.flight.fuel <= 0 && Math.abs(this.flight.lean) > TUNE.safe.lean) end = 'fuel'
    this.flight.y = y
    this.flight.burning = this.flight.nudging = 0
    this.end = end
    this.tell({ type: 'crash', end })
  }
}
