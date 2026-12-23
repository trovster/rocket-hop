import { smooth } from './Noise.ts'

export const STEP = 1 / 60
const DEG = Math.PI / 180

/** The feel of the rocket, in metres and seconds. PLAN.md §4 says how these were chosen. */
export const TUNE = {
  burn: 14, nudge: 4, lean: 18 * DEG, leanTime: 0.2,
  /** How fast the rocket settles to the speed of the air. */
  air: 0.25,
  climb: 10,
  /** Out of fuel, it topples: how fast that starts, in radians a second, and how fast it builds. */
  topple: [0.1, 2] as const,
  tank: 8, nudgeCost: 0.3,
  /** The engine starts to fade at the first height and is dead at the second. */
  thin: [40, 55] as const,
  /** The hardest landing it survives. */
  safe: { down: 4, sideways: 2, lean: 10 * DEG },
}
/** Half the rocket's width across its feet, half its body, and its height. */
export const FEET = 1.2
export const BODY = 0.85
export const TALL = 3.2

export interface Controls { up: boolean; /** -1 left to 1 right. */ side: number }
export interface Air { gravity: number; wind(x: number, y: number): number }

export class Flight {
  x = 0; y = 0; vx = 0; vy = 0
  /** Radians, leaning right. */
  lean = 0
  fuel = TUNE.tank
  /** What the engine and the side jets really did in the last step, after fuel and height. */
  burning = 0
  nudging = 0

  /** 1 near the ground to 0 where the engine gives nothing. */
  get breath() { return 1 - smooth(TUNE.thin[0], TUNE.thin[1], this.y) }
  /** Slow and upright enough to land. The legs fold out to show it. */
  get safe() {
    const { down, sideways, lean } = TUNE.safe
    return this.vy >= -down && Math.abs(this.vx) <= sideways && Math.abs(this.lean) <= lean
  }
  step(controls: Controls, air: Air) {
    const up = controls.up && this.fuel > 0 ? 1 : 0, side = this.fuel > 0 ? Math.sign(controls.side) : 0
    this.fuel = Math.max(0, this.fuel - (up + Math.abs(side) * TUNE.nudgeCost) * STEP)
    if (this.fuel > 0) this.lean += (side * TUNE.lean - this.lean) * (1 - Math.exp(-STEP / TUNE.leanTime))
    else {
      // It tips the way it's going, slowly enough at first to still land, until it points straight down.
      const way = Math.sign(this.lean + this.vx * 0.1) || 1, [start, build] = TUNE.topple
      this.lean = Math.max(-Math.PI, Math.min(Math.PI, this.lean + way * (start + build * Math.sin(Math.abs(this.lean))) * STEP))
    }
    const thrust = up * TUNE.burn * this.breath
    this.vx += (thrust * Math.sin(this.lean) + side * TUNE.nudge - TUNE.air * (this.vx - air.wind(this.x, this.y))) * STEP
    this.vy += (thrust * Math.cos(this.lean) - air.gravity - TUNE.air * this.vy) * STEP
    this.vy = Math.min(this.vy, TUNE.climb)
    this.x += this.vx * STEP; this.y += this.vy * STEP
    this.burning = up; this.nudging = side
  }
}
