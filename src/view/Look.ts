import type { PlanetId } from '../sim/World.ts'
import type { Kind } from './Fabric.ts'

export interface Layer {
  /** The front of this sheet of fabric. 0 is where the rocket flies, and more is nearer the camera. */
  z: number
  /** Height of its edge, and the waves in it: metres high, metres long, and where they start. */
  y: number
  waves: [height: number, length: number, start: number][]
  fabric: Kind
  color: string
  /** Metres for one repeat of the texture. */
  scale: number
  stitch?: string
  /** Glows, like the seams on Venus. */
  glow?: number
  /** Drawn in the soft-focus pass behind everything. */
  far?: boolean
  props?: { names: PropName[]; /** Metres between them, roughly. */ every: number; size?: number; /** How far behind the front edge. */ back?: number; lift?: number }
}
export type PropName = 'tree_pom' | 'tree_fir' | 'bush' | 'toadstool' | 'mesa' | 'boulder' | 'cactus' | 'wool' | 'swirl' | 'volcano' | 'spire' | 'rosette' | 'cloud'
export interface Look {
  /** Sky at the horizon, above, and high up. */
  sky: [low: string, mid: string, high: string]
  light: { key: string; power: number; above: string; below: string; fill: number }
  /** The first layer is the ground that the pads stand on. */
  layers: Layer[]
  clouds: { name: PropName; color?: string; size: number; every: number }
  threads: string[]
  ribbons: string[]
}

export const LOOKS: Record<PlanetId, Look> = {
  earth: {
    sky: ['#cfd6ae', '#3f8790', '#0d1830'],
    light: { key: '#ffe7c0', power: 3.3, above: '#a9d2dc', below: '#5a5a34', fill: 1.05 },
    layers: [
      { z: 4, y: 0, waves: [], fabric: 'felt', color: '#7fae3c', scale: 9, stitch: '#f2ecc4', props: { names: ['tree_pom', 'bush', 'toadstool', 'tree_fir', 'bush'], every: 13, back: 8 } },
      { z: 4.9, y: -6.8, waves: [[0.8, 23, 1], [0.5, 9, 0]], fabric: 'felt', color: '#4c7f33', scale: 8, stitch: '#cfdc8e' },
      { z: 5.8, y: -9.8, waves: [[0.5, 14, 2]], fabric: 'cord', color: '#3e7f9e', scale: 10 },
      { z: -13, y: 1.2, waves: [[2.2, 46, 0.6], [0.8, 19, 2]], fabric: 'felt', color: '#d6a63a', scale: 11, stitch: '#fff3cd', props: { names: ['tree_fir', 'tree_pom', 'tree_pom'], every: 17, size: 1.2, back: 3 } },
      { z: -30, y: 4, waves: [[3.4, 71, 2], [1.2, 30, 0]], fabric: 'felt', color: '#5c9450', scale: 15, stitch: '#dcebb4', far: true, props: { names: ['tree_fir'], every: 22, size: 1.7, back: 3 } },
      { z: -55, y: 7, waves: [[4.5, 118, 4], [1.6, 52, 1]], fabric: 'cord', color: '#4b8ea6', scale: 24, far: true },
    ],
    clouds: { name: 'cloud', size: 1.5, every: 34 },
    threads: ['#d8433c', '#f0b63a', '#3f7fae', '#f1ead6'],
    ribbons: ['#ffffff', '#ffd97a', '#ff8fa8'],
  },
  mars: {
    sky: ['#f6c58d', '#b2604a', '#23111f'],
    light: { key: '#ffdcae', power: 3.4, above: '#e9a98a', below: '#6b2f22', fill: 0.95 },
    layers: [
      { z: 4, y: 0, waves: [], fabric: 'suede', color: '#d8672f', scale: 11, stitch: '#ffe9c8', props: { names: ['boulder', 'cactus', 'boulder', 'mesa'], every: 21, back: 8 } },
      { z: 4.9, y: -6.8, waves: [[0.9, 27, 0], [0.4, 11, 3]], fabric: 'hessian', color: '#b04c26', scale: 6, stitch: '#f3c58f' },
      { z: 5.8, y: -10, waves: [[0.7, 19, 1]], fabric: 'suede', color: '#7e2f1d', scale: 11 },
      { z: -13, y: 1.6, waves: [[2.6, 58, 1], [1, 23, 0]], fabric: 'hessian', color: '#e79a4d', scale: 8, stitch: '#fff0d2', props: { names: ['mesa', 'cactus', 'boulder'], every: 26, size: 1.1, back: 3 } },
      { z: -30, y: 4, waves: [[4, 83, 3], [1.4, 35, 1]], fabric: 'suede', color: '#c0532e', scale: 18, stitch: '#f5c99a', far: true, props: { names: ['mesa'], every: 44, size: 1.8, back: 3 } },
      { z: -55, y: 7.5, waves: [[5.5, 131, 0], [2, 60, 2]], fabric: 'suede', color: '#9a4433', scale: 24, far: true },
    ],
    clouds: { name: 'cloud', color: '#f0c3a0', size: 1.1, every: 60 },
    threads: ['#f3e2c2', '#7a3b8f', '#2f8f86', '#f0b63a'],
    ribbons: ['#ffe2b8', '#ff9d5c', '#ffffff'],
  },
  jupiter: {
    sky: ['#f7e3b4', '#c98a55', '#2c1622'],
    light: { key: '#ffe6bb', power: 3.2, above: '#f0cfa0', below: '#7a4030', fill: 1.05 },
    layers: [
      { z: 4, y: 0, waves: [], fabric: 'knit', color: '#e8b768', scale: 7, props: { names: ['wool', 'wool'], every: 19, back: 6, lift: -0.6 } },
      { z: 4.9, y: -6.6, waves: [[0.8, 31, 0], [0.4, 13, 1]], fabric: 'knit', color: '#fbeccb', scale: 7 },
      { z: 5.8, y: -9.2, waves: [[0.7, 24, 2]], fabric: 'knit', color: '#b9492f', scale: 7 },
      { z: 6.7, y: -11.8, waves: [[0.6, 21, 4]], fabric: 'knit', color: '#7a3526', scale: 7 },
      { z: -13, y: 2.4, waves: [[2.4, 63, 0], [0.9, 25, 2]], fabric: 'knit', color: '#c65a38', scale: 9, props: { names: ['wool'], every: 31, size: 1.2, back: 3, lift: -0.8 } },
      { z: -28, y: 7, waves: [[3, 88, 2], [1.2, 37, 1]], fabric: 'knit', color: '#f6e2b9', scale: 13, far: true, props: { names: ['swirl'], every: 70, size: 1.9, back: -0.6, lift: -7 } },
      { z: -50, y: 13, waves: [[3.6, 121, 4], [1.4, 49, 0]], fabric: 'knit', color: '#d9985a', scale: 18, far: true },
      { z: -75, y: 20, waves: [[4, 160, 1], [1.6, 66, 2]], fabric: 'knit', color: '#a9543a', scale: 24, far: true },
    ],
    clouds: { name: 'wool', size: 0.9, every: 48 },
    threads: ['#f7e9cc'],
    ribbons: ['#fff4da', '#e8683f', '#f0c063'],
  },
  venus: {
    sky: ['#f58a35', '#7d2b3f', '#150b1b'],
    light: { key: '#ffd2a1', power: 3, above: '#b06a80', below: '#ff6a24', fill: 1.15 },
    layers: [
      { z: 4, y: 0, waves: [], fabric: 'felt', color: '#3a323c', scale: 9, stitch: '#ff5a12', glow: 1.15, props: { names: ['spire', 'rosette', 'volcano', 'rosette'], every: 19, back: 8 } },
      { z: 4.9, y: -7, waves: [[0.9, 21, 0], [0.6, 8, 2]], fabric: 'knit', color: '#ff6420', scale: 6, glow: 0.85 },
      { z: 5.8, y: -8.5, waves: [[1, 21, 0.4], [0.7, 8, 2.6]], fabric: 'felt', color: '#292229', scale: 8, stitch: '#ff5a12', glow: 1.15 },
      { z: -13, y: 1.6, waves: [[2.4, 49, 1], [1.2, 17, 0]], fabric: 'felt', color: '#4b2c42', scale: 11, stitch: '#ff7a22', glow: 1, props: { names: ['volcano', 'spire', 'spire'], every: 27, size: 1.1, back: 3 } },
      { z: -30, y: 4, waves: [[4, 77, 2], [1.6, 31, 3]], fabric: 'felt', color: '#6d3148', scale: 16, far: true, props: { names: ['volcano'], every: 50, size: 1.9, back: 3 } },
      { z: -55, y: 8, waves: [[5, 126, 0], [2, 47, 1]], fabric: 'felt', color: '#94434a', scale: 24, far: true },
    ],
    clouds: { name: 'cloud', color: '#d9773f', size: 1.5, every: 40 },
    threads: ['#f0b63a', '#7d3f8c', '#e8502c', '#f3e2c2'],
    ribbons: ['#ffd36a', '#ff7f3a', '#f7a6c4'],
  },
}
