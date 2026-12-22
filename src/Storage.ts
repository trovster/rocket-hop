import { PLANETS } from './sim/World.ts'
import type { PlanetId } from './sim/World.ts'

const NS = 'rocket-hop:'
export interface Best { distance: number; /** Which side of home. */ side: 1 | -1; flown: number }
const read = (key: string) => { try { return localStorage.getItem(NS + key) } catch { return null } }
const write = (key: string, value: string) => { try { localStorage.setItem(NS + key, value) } catch { /* Storage may be full or switched off. */ } }
const metres = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : 0)

/** Bests for every planet. Anything that isn't a sensible number starts fresh. */
export function readBests(): Record<PlanetId, Best> {
  let saved: Record<string, Partial<Best> | undefined> = {}
  try { const v: unknown = JSON.parse(read('best') ?? '{}'); if (v && typeof v === 'object') saved = v as typeof saved } catch { /* Bad data starts fresh. */ }
  return Object.fromEntries(PLANETS.map(({ id }) => [id, { distance: metres(saved[id]?.distance), side: saved[id]?.side === -1 ? -1 : 1, flown: metres(saved[id]?.flown) }])) as Record<PlanetId, Best>
}
export const saveBests = (bests: Record<PlanetId, Best>) => write('best', JSON.stringify(bests))
export const readMuted = () => read('muted') === '1'
export const saveMuted = (muted: boolean) => write('muted', muted ? '1' : '0')
export const readPlanet = () => Math.max(0, PLANETS.findIndex(p => p.id === read('planet')))
export const savePlanet = (id: PlanetId) => write('planet', id)
