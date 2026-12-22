import assert from 'node:assert/strict'
import { after, test } from 'node:test'
import { modules } from './harness.mjs'

const kept = new Map()
globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)) }
const { server, result: [{ readBests, saveBests, readPlanet, savePlanet }] } = await modules(['Storage'])
after(() => server.close())

test('each planet keeps its own bests', () => {
  const bests = readBests()
  assert.deepEqual(bests.mars, { distance: 0, side: 1, flown: 0 })
  bests.mars = { distance: 210.5, side: -1, flown: 400 }; saveBests(bests)
  assert.deepEqual(readBests().mars, { distance: 210.5, side: -1, flown: 400 })
  assert.equal(readBests().earth.distance, 0)
})
test('bad saved data starts fresh', () => {
  for (const bad of ['{', 'null', '7', '[]', '{"earth":null}', '{"earth":{"distance":"far","side":4,"flown":-3}}', '{"earth":{"distance":null}}']) {
    kept.set('rocket-hop:best', bad)
    assert.deepEqual(readBests().earth, { distance: 0, side: 1, flown: 0 }, bad)
  }
})
test('it opens on Earth, then on the last planet', () => {
  assert.equal(readPlanet(), 0)
  savePlanet('venus'); assert.equal(readPlanet(), 3)
  kept.set('rocket-hop:planet', 'pluto'); assert.equal(readPlanet(), 0)
})
