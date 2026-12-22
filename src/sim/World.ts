import { clamp, lerp, mulberry32, smooth } from './Noise.ts'

export type PlanetId = 'earth' | 'mars' | 'jupiter' | 'venus'
export interface Planet {
  id: PlanetId
  name: string
  /** A few words for the title screen. */
  feel: string
  gravity: number
  /** Metres that a steady player can fly on one tank. Gaps are a share of this. */
  range: number
  /** Metres across the hardest pads. */
  narrow: number
  /** Metres a second at the first hop and at the hardest. A planet that starts at 0 stays calm until hop 5. */
  wind: [number, number]
}
export const PLANETS: Planet[] = [
  { id: 'earth', name: 'Earth', feel: 'A good place to start', gravity: 5, range: 95, narrow: 5, wind: [0, 8] },
  { id: 'mars', name: 'Mars', feel: 'Long and floaty', gravity: 3, range: 130, narrow: 6, wind: [0, 5] },
  { id: 'jupiter', name: 'Jupiter', feel: 'Heavy and hungry', gravity: 6, range: 82, narrow: 5, wind: [0, 8] },
  { id: 'venus', name: 'Venus', feel: 'The wind decides', gravity: 4.5, range: 92, narrow: 5, wind: [4, 10] },
]

/** Hops until the pads are at their hardest, and until the wind starts on a calm planet. */
const HARDEST = 20
const CALM = 5
/** The wind fades to nothing over the last few metres above the pads. */
const SHELTER = 8
/** Metres either side of a pad over which one gap's wind becomes the next one's. */
const TURN = 6

export interface Pad {
  /** 0 is home, 1 is the first to the right and -1 the first to the left. */
  index: number
  x: number
  y: number
  half: number
}
/** Where a pad's supports stand, from its centre: two for a wide pad, one for a narrow one. */
export const supports = (half: number) => (half > 4 ? [2 - half, half - 2] : [0])
/** The ground under everything, always well below the lowest pad. */
export const ground = (x: number) => -3.6 + 0.7 * Math.sin(x / 17) + 0.5 * Math.sin(x / 41 + 2) + 0.25 * Math.sin(x / 7.3 + 1)

/** One side of the journey: pads and winds, added outwards as they are needed, so the order you explore in changes nothing. */
class Side {
  pads: Pad[]
  /** The wind between pad i and pad i + 1. */
  winds: number[] = []
  private random: () => number
  private planet: Planet
  private sign: 1 | -1
  constructor(planet: Planet, seed: number, sign: 1 | -1, home: Pad) {
    this.planet = planet; this.sign = sign; this.pads = [home]
    this.random = mulberry32(Math.imul(seed, 2) + (sign > 0 ? 1 : 0))
  }
  pad(i: number) { while (this.pads.length <= i) this.grow(); return this.pads[i]! }
  wind(i: number) { this.pad(i + 1); return this.winds[i]! }
  private grow() {
    const { planet, random } = this, hop = this.pads.length - 1, t = Math.min(1, hop / HARDEST), last = this.pads[hop]!
    const gap = planet.range * lerp(0.35, 0.75, t) * (0.88 + 0.24 * random())
    const [calm, strong] = planet.wind, blow = calm ? t : clamp((hop - CALM) / (HARDEST - CALM), 0, 1)
    this.winds.push((random() < 0.5 ? -1 : 1) * lerp(calm, strong, blow) * (0.5 + 0.5 * random()))
    this.pads.push({ index: this.sign * (hop + 1), x: last.x + this.sign * gap, y: random() * lerp(2, 8, t), half: lerp(12, planet.narrow, t) / 2 })
  }
}

/** An endless journey in both directions, worked out from a planet and a seed. */
export class World {
  readonly planet: Planet
  readonly seed: number
  readonly home: Pad = { index: 0, x: 0, y: 1, half: 6 }
  /** Holds the wind at one strength everywhere, for development. */
  held?: number
  private left: Side
  private right: Side
  constructor(planet: Planet, seed: number) {
    this.planet = planet; this.seed = seed
    this.left = new Side(planet, seed, -1, this.home); this.right = new Side(planet, seed, 1, this.home)
  }
  pad(index: number) { return index < 0 ? this.left.pad(-index) : this.right.pad(index) }
  /** The pad at or before x, counting outwards from home. */
  private before(x: number) {
    const side = x < 0 ? this.left : this.right, d = Math.abs(x)
    let i = 0
    while (Math.abs(side.pad(i + 1).x) <= d) i++
    return { side, i }
  }
  /** Every pad between two places. */
  between(from: number, to: number) {
    const all: Pad[] = []
    for (let i = 0; this.pad(i).x <= to; i++) if (this.pad(i).x >= from) all.push(this.pad(i))
    for (let i = -1; this.pad(i).x >= from; i--) if (this.pad(i).x <= to) all.push(this.pad(i))
    return all
  }
  /** The first pad ahead in a direction. */
  next(x: number, way: 1 | -1) {
    let i = this.nearest(x).index
    while ((this.pad(i).x - x) * way <= 0) i += way
    while ((this.pad(i - way).x - x) * way > 0) i -= way
    return this.pad(i)
  }
  nearest(x: number) {
    const { side, i } = this.before(x), a = side.pad(i), b = side.pad(i + 1)
    return Math.abs(a.x - x) < Math.abs(b.x - x) ? a : b
  }
  /** The strength of the wind in the gap at x, however high you are: what the ribbons show. */
  gale(x: number) {
    if (this.held !== undefined) return this.held
    const { side, i } = this.before(x), here = side.wind(i), d = Math.abs(x)
    const near = d - Math.abs(side.pad(i).x), far = Math.abs(side.pad(i + 1).x) - d
    const behind = i > 0 ? side.wind(i - 1) : (side === this.left ? this.right : this.left).wind(0)
    if (near < TURN) return lerp(behind, here, 0.5 + 0.5 * smooth(0, TURN, near))
    if (far < TURN) return lerp(side.wind(i + 1), here, 0.5 + 0.5 * smooth(0, TURN, far))
    return here
  }
  /** The wind that the rocket feels. */
  wind(x: number, y: number) {
    const { side, i } = this.before(x), a = side.pad(i), b = side.pad(i + 1)
    return this.gale(x) * smooth(0, SHELTER, y - lerp(a.y, b.y, (x - a.x) / (b.x - a.x)))
  }
}
