/** A bot that plays like a person: it sees the rocket late, misjudges its speed a little, and changes its mind at most ten times a second. */
export const SKILL = { clumsy: { delay: 0.3, noise: 0.2 }, average: { delay: 0.2, noise: 0.1 }, good: { delay: 0.15, noise: 0.05 } }

export function pilot(random, { delay, noise } = SKILL.good) {
  const seen = []
  let tick = 0, controls = { up: true, side: 0 }
  const misjudge = () => 1 + noise * Math.sqrt(-2 * Math.log(random() + 1e-9)) * Math.cos(6.283 * random())
  /** Call once a step, with the flight, the pad to land on and the pad it left. */
  return (flight, pad, from = pad) => {
    if (tick++ % 6 === 0) {
      const at = seen[Math.max(0, seen.length - Math.round(delay * 60))] ?? { ...flight }
      const dx = pad.x - at.x, up = at.y - pad.y, clear = at.y - Math.max(pad.y, from.y), vx = at.vx * misjudge(), vy = at.vy * misjudge(), over = Math.abs(dx) < pad.half - 1.2
      const across = Math.sign(dx) * Math.min(9, Math.sqrt(4.4 * Math.max(0, Math.abs(dx) - 0.5)))
      const down = over || Math.abs(dx) < Math.max(3, Math.abs(vx) * 1.2) ? -Math.min(7, 1.1 + 0.55 * Math.max(0, up)) : Math.max(-7, Math.min(6, (6 - clear) * 0.9))
      const side = up < 1.5 && over ? (Math.abs(vx) > 1.6 ? -Math.sign(vx) : 0) : Math.abs(across - vx) > 0.9 ? Math.sign(across - vx) : 0
      controls = { up: vy < down, side }
    }
    seen.push({ x: flight.x, y: flight.y, vx: flight.vx, vy: flight.vy })
    return controls
  }
}
/** Flies from the pad it is on to the one beside it. Returns true if it lands there. */
export function hop(run, way, random, skill) {
  const fly = pilot(random, skill), from = run.pad, target = run.world.pad(from.index + way)
  run.step({ up: true, side: 0 })
  for (let i = 0; i < 60 * 90 && !run.end && run.pad !== target; i++) run.step(fly(run.flight, target, from))
  return run.pad === target
}
