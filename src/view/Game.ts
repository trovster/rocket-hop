import { CylinderGeometry, Group, LoadingManager, PerspectiveCamera, Vector3 } from 'three'
import { Haptics } from '../Haptics.ts'
import { Input } from '../Input.ts'
import { Sound } from '../Sound.ts'
import { readBests, readMuted, readPlanet, saveBests, saveMuted, savePlanet } from '../Storage.ts'
import { STEP, TALL, TUNE } from '../sim/Flight.ts'
import { clamp, lerp, smooth } from '../sim/Noise.ts'
import { Run } from '../sim/Run.ts'
import type { End, Event } from '../sim/Run.ts'
import { PLANETS, ground } from '../sim/World.ts'
import type { Pad } from '../sim/World.ts'
import { Effects } from './Effects.ts'
import { bend, clock, loadFabrics } from './Fabric.ts'
import { Globes } from './Globes.ts'
import { Land } from './Land.ts'
import { LOOKS } from './Look.ts'
import type { Look } from './Look.ts'
import { Maker, ball, cloth, cut, hard, seam } from './Props.ts'
import { Rocket } from './Rocket.ts'
import { Stage } from './Stage.ts'
import { Zip } from './Zip.ts'

type State = 'title' | 'playing' | 'crashed' | 'results' | 'paused'
const ROOM: Look = {
  ...LOOKS.earth, sky: ['#33406e', '#1f2950', '#0f1530'],
  light: { key: '#ffdfb0', power: 3.5, above: '#8c9ad6', below: '#4a2b3c', fill: 0.85 },
}
const ENDS: Record<End, [title: string, advice: string]> = {
  fast: ['Too fast!', 'Burn sooner on the way down.'],
  sideways: ['Skidded off!', 'Nudge back the other way before you touch down.'],
  tilted: ['Toppled over!', 'Let go of the nudge just before you land.'],
  edge: ['One boot off!', 'Both feet have to be on the pad.'],
  side: ['Bonk!', 'That was the side of the pad.'],
  ground: ['Missed the pad!', 'Little rockets only land on pads.'],
  fuel: ['Out of fuel!', 'Drifting is free. Burn in short bursts.'],
}
/** Vibration: milliseconds on, off, on… A landing is one boot, then the other, and is worked out from its speed. */
const FEEL = { burn: [25, 25], nudge: [15, 65], both: [40, 15], crash: [300, 50, 140, 60, 90, 70, 50] }
/** Seconds for the cloth to cover the picture, and before a press can start another go. */
const WIPE = 0.42
const TUMBLE = 0.85
/** The height of the rocket's tip on the title screen. */
const NOSE = 8.6
const RAD = Math.PI / 180

export class Game {
  static async create(app: HTMLElement, progress: (part: number) => void, ready: () => void) {
    const manager = new LoadingManager()
    const loaded = new Promise<void>((done, fail) => {
      manager.onProgress = (_, now, all) => progress(now / all * 0.9)
      manager.onLoad = done; manager.onError = url => fail(new Error(`Couldn't load ${url}`))
    })
    loadFabrics(manager)
    const globes = new Globes(manager)
    // The ruler and its numbers are drawn with the font.
    await Promise.all([loaded, document.fonts.load('700 36px "Grandstander Variable"')])
    const game = new Game(app, globes)
    await game.stage.renderer.compileAsync(game.stage.scene, game.stage.camera)
    progress(1)
    game.start(ready)
    return game
  }

  readonly stage: Stage
  readonly input: Input
  private app: HTMLElement
  private globes: Globes
  private rocket = new Rocket()
  private effects = new Effects()
  private zip: Zip
  private sound?: Sound
  private haptics = new Haptics(document.getElementById('thumbs')!)
  private state: State = 'title'
  private planet = readPlanet()
  private bests = readBests()
  private muted = readMuted()
  private calm = matchMedia('(prefers-reduced-motion: reduce)')
  private options = new URLSearchParams(location.search)

  run!: Run
  private land?: Land
  private flag = new Group()
  /** The best on this planet when the run began. */
  private goal = 0
  private passed = false
  private was = { x: 0, y: 0, lean: 0 }
  private owed = 0
  private since = 0
  private time = 0
  private last = 0
  private wreck = { x: 0, y: 0, vx: 0, vy: 0, turn: 0, spin: 0, floor: 0 }
  private glee = 0
  private coughed = 0
  private jolt = 0
  private view = { x: 0, y: 0, wide: 0, ahead: 0, tall: 0 }
  private leaving?: { at: number; then: () => void }
  private lift = 0
  private toastEnds = 0
  private controller = new AbortController()
  private watch: ResizeObserver
  private frame = 0
  private stats?: HTMLElement
  private pace = { time: 0, frames: 0 }
  private ui: Record<'title' | 'name' | 'feel' | 'best' | 'go' | 'distance' | 'goal' | 'toast' | 'hint' | 'before' | 'after' | 'land' | 'end' | 'advice' | 'far' | 'flown' | 'pads' | 'farBest' | 'flownBest' | 'again' | 'mute' | 'pause' | 'resume' | 'wipe' | 'results' | 'medal', HTMLElement>

  private constructor(app: HTMLElement, globes: Globes) {
    this.app = app; this.globes = globes
    const ids = ['title', 'name', 'feel', 'best', 'go', 'distance', 'goal', 'toast', 'hint', 'before', 'after', 'land', 'end', 'advice', 'far', 'flown', 'pads', 'farBest', 'flownBest', 'again', 'mute', 'pause', 'resume', 'wipe', 'results', 'medal'] as const
    this.ui = Object.fromEntries(ids.map(id => [id, document.getElementById(id)!])) as typeof this.ui
    const canvas = app.querySelector('canvas')!
    this.stage = new Stage(canvas)
    this.zip = new Zip(document.getElementById('zip') as HTMLCanvasElement)
    this.stage.scene.add(globes.root, this.effects.root, this.flag, this.rocket.root)
    this.flag.add(pin()); this.flag.visible = false

    this.input = new Input(document.getElementById('thumbs')!, {
      press: control => {
        this.wake()
        if (this.state !== 'title' && this.state !== 'results') return
        if (control === 'up') this.go(); else this.turn(control === 'left' ? -1 : 1)
      },
      pause: () => (this.state === 'paused' ? this.resume() : this.pause()),
      mute: () => this.mute(),
      touched: () => app.classList.add('touch'),
    })
    if (matchMedia('(pointer: coarse)').matches || this.options.has('touch')) app.classList.add('touch')

    const on = (id: string, act: () => void) => document.getElementById(id)!.addEventListener('click', act, { signal: this.controller.signal })
    on('go', () => this.go()); on('again', () => this.go()); on('resume', () => this.resume()); on('pause', () => this.pause()); on('mute', () => this.mute())
    on('previous', () => this.turn(-1)); on('next', () => this.turn(1)); on('restart', () => this.go()); on('planets', () => this.home()); on('leave', () => this.home())
    // On the title and the results, a swipe turns to another planet and a tap starts.
    let from: { x: number; y: number } | undefined
    const { signal } = this.controller
    app.addEventListener('pointerdown', e => { from = (e.target as Element).closest('button, .card, #thumbs') ? undefined : { x: e.clientX, y: e.clientY } }, { signal })
    app.addEventListener('pointercancel', () => { from = undefined }, { signal })
    app.addEventListener('pointerup', e => {
      this.wake()
      if (!from || (this.state !== 'title' && this.state !== 'results')) return
      const dx = e.clientX - from.x, still = Math.hypot(dx, e.clientY - from.y) < 14, side = (e.clientX / app.clientWidth - 0.5) * 2
      from = undefined
      if (Math.abs(dx) > 36) this.turn(dx < 0 ? 1 : -1)
      else if (still && this.state === 'title' && Math.abs(side) > 0.62) this.turn(Math.sign(side) as 1 | -1)
      else if (still) this.go()
    }, { signal })
    for (const type of ['keydown', 'click'] as const) addEventListener(type, () => this.wake(), { signal })
    addEventListener('blur', () => this.pause(), { signal })
    addEventListener('pagehide', () => this.keep(), { signal })
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); else this.sound?.setActive(this.state !== 'paused') }, { signal })

    this.watch = new ResizeObserver(() => this.fit()); this.watch.observe(canvas)
    if (this.options.has('stats')) { this.stats = document.createElement('div'); this.stats.className = 'stats'; app.append(this.stats) }
    this.showMute(); this.haptics.button(this.ui.go)
    const id = PLANETS.findIndex(p => p.id === this.options.get('planet'))
    if (id >= 0) this.planet = id
    this.globes.jump(this.planet)
    this.enterTitle()
    this.fit()
    if (['hop', 'height', 'seed', 'wind'].some(k => this.options.has(k))) this.launch()
  }
  private start(ready: () => void) {
    this.last = performance.now()
    let first = true
    const loop = (now: number) => {
      this.frame = requestAnimationFrame(loop)
      const ms = now - this.last; this.last = now
      this.tick(Math.min(0.1, Math.max(0, ms / 1000)))
      if (first) { first = false; ready() } else this.stage.pace(ms)
      if (this.stats) this.count(ms)
    }
    this.frame = requestAnimationFrame(loop)
  }
  private count(ms: number) {
    const p = this.pace, { info } = this.stage.renderer
    p.time += ms; p.frames++
    if (p.time > 500) { this.stats!.textContent = `${Math.round(p.frames / p.time * 1000)} fps  ${info.render.calls} calls  ${Math.round(info.render.triangles / 1000)}k triangles`; p.time = p.frames = 0 }
  }
  /** Tells the page how much room there is for the logo above the rocket. */
  private space() {
    const nose = Math.round(0.31 * this.stage.height)
    if (nose !== this.nose) { this.nose = nose; this.app.style.setProperty('--nose', `${nose}px`) }
  }
  private nose = 0
  private fit() {
    const canvas = this.stage.renderer.domElement
    if (canvas.clientWidth && canvas.clientHeight) this.stage.resize(canvas.clientWidth, canvas.clientHeight)
  }

  // Screens

  private set(state: State) { this.state = state; this.since = 0; this.app.dataset.state = state }
  /** Sound can only start inside a press. */
  private wake() {
    try { this.sound ??= new Sound(this.muted) } catch { return }
    if (this.state !== 'paused') this.sound.setActive(true)
  }
  private mute() { this.muted = !this.muted; saveMuted(this.muted); this.wake(); this.sound?.setMuted(this.muted); this.showMute() }
  private showMute() { this.ui.mute.setAttribute('aria-pressed', String(this.muted)) }

  private enterTitle() {
    this.set('title')
    this.land?.dispose(); if (this.land) this.stage.scene.remove(this.land.root)
    this.land = undefined; this.flag.visible = false; this.lift = 0
    this.effects.clear(); this.effects.root.visible = false
    this.globes.root.visible = true; this.globes.perch.add(this.rocket.root)
    this.rocket.root.position.set(0, 0, 0); this.rocket.root.rotation.set(0, 0, 0); this.rocket.root.visible = true
    this.rocket.fly(false); this.rocket.feel('open')
    this.stage.dress(ROOM); this.stage.sky.dark = 0.35; this.stage.sky.rise = 0; bend.value.set(0, 0, 0)
    this.showPlanet(); this.sound?.setActive(true)
  }
  private showPlanet() {
    const planet = PLANETS[this.planet]!, best = this.bests[planet.id]
    this.app.dataset.planet = planet.id
    this.ui.name.textContent = planet.name; this.ui.feel.textContent = planet.feel
    this.ui.best.textContent = best.distance ? `Best ${metres(best.distance)}` : ''
  }
  /** Another planet. From the results it goes back to the title first. */
  private turn(way: 1 | -1) {
    if (this.leaving || (this.state === 'results' && this.since < 0.4)) return
    this.planet = (this.planet + way + PLANETS.length) % PLANETS.length
    savePlanet(PLANETS[this.planet]!.id)
    if (this.state === 'results') { this.globes.jump(this.planet); this.home(); return }
    this.sound?.swing(way); this.showPlanet()
  }
  private home() { this.cover(() => { this.globes.jump(this.planet); this.enterTitle() }) }
  private go() {
    if (this.leaving || (this.state === 'results' && this.since < 0.4)) return
    if (this.state === 'title') this.sound?.dive()
    this.cover(() => this.launch())
  }
  /** Draws a cloth over the picture, changes what's behind it, then draws it away. */
  private cover(then: () => void) {
    if (this.leaving) return
    this.leaving = { at: this.time + WIPE, then }
    this.ui.wipe.dataset.on = 'in'
  }

  private launch() {
    const planet = PLANETS[this.planet]!, look = LOOKS[planet.id], { options } = this
    savePlanet(planet.id); this.app.dataset.planet = planet.id
    const seed = Number(options.get('seed')) || Math.floor(Math.random() * 1e9), hop = Math.trunc(Number(options.get('hop')) || 0)
    this.run = new Run(planet, seed, e => this.hear(e), hop)
    if (options.has('wind')) this.run.world.held = Number(options.get('wind'))
    if (options.has('height')) { this.run.pad = undefined; this.run.flight.y = Number(options.get('height')) || 0 }
    this.land?.dispose(); if (this.land) this.stage.scene.remove(this.land.root)
    this.land = new Land(this.run.world, look); this.stage.scene.add(this.land.root)
    this.globes.root.visible = false; this.effects.root.visible = true
    this.stage.scene.add(this.rocket.root)
    this.rocket.root.rotation.set(0, 0, 0); this.rocket.root.visible = true; this.rocket.fly(false); this.rocket.feel('open')
    this.effects.paint(look.ribbons); this.stage.dress(look)
    const best = this.bests[planet.id], f = this.run.flight
    this.goal = best.distance; this.passed = false; this.owed = 0; this.glee = 0; this.jolt = 0
    this.flag.visible = best.distance > 20
    this.flag.position.set(best.side * best.distance, ground(best.side * best.distance), -1.4)
    this.was = { x: f.x, y: f.y, lean: 0 }
    this.view = { x: f.x, y: f.y, wide: 0, ahead: 0, tall: 0 }
    this.ui.goal.textContent = best.distance ? `Best ${metres(best.distance)}` : planet.name
    this.toast('')
    this.set('playing')
    this.input.clear(); this.sound?.setActive(true)
  }
  private pause() {
    this.input.clear()
    if (this.state !== 'playing' || this.leaving) return
    this.keep(); this.set('paused')
    this.haptics.stop(); this.sound?.quiet(); this.sound?.setActive(false)
    this.ui.resume.focus({ preventScroll: true })
  }
  private resume() { if (this.state !== 'paused' || this.leaving) return; this.set('playing'); this.input.clear(); this.sound?.setActive(true); (document.activeElement as HTMLElement | null)?.blur() }

  /** Saves the bests so far. */
  private keep() {
    if (!this.run || this.state === 'title' || this.options.has('hop') || this.options.has('height')) return
    const { run } = this, best = this.bests[run.planet.id]
    if (run.distance <= best.distance && run.flown <= best.flown) return
    if (run.distance > best.distance) { best.distance = run.distance; best.side = run.side }
    best.flown = Math.max(best.flown, run.flown)
    saveBests(this.bests)
  }
  private results() {
    const { run, ui } = this, best = this.bests[run.planet.id], [title, advice] = ENDS[run.end!]
    ui.end.textContent = title; ui.advice.textContent = advice
    ui.far.textContent = metres(run.distance); ui.flown.textContent = metres(run.flown); ui.pads.textContent = String(run.landings)
    ui.farBest.textContent = metres(best.distance); ui.flownBest.textContent = metres(best.flown)
    ui.medal.hidden = !(run.distance >= best.distance && run.distance > 0)
    this.set('results')
    if (!this.app.classList.contains('touch')) ui.again.focus({ preventScroll: true })
  }
  private toast(text: string) { const { toast } = this.ui; toast.textContent = text; toast.toggleAttribute('data-show', !!text); this.toastEnds = this.time + 1.7 }

  // Playing

  private hear(event: Event) {
    const f = this.run.flight, { effects, rocket, sound, haptics } = this, calm = this.calm.matches
    if (event.type === 'takeoff') { effects.dust(f.x, f.y, 0.8); rocket.feel('open'); (document.activeElement as HTMLElement | null)?.blur() }
    else if (event.type === 'land') {
      const strength = event.speed / TUNE.safe.down
      effects.dust(f.x, f.y, strength); if (!calm) rocket.bump(0.25 + strength * 0.75)
      sound?.land(strength, event.fresh); haptics.play([30 + Math.round(strength * 50), 45, 20])
      if (event.bullseye) { sound?.bullseye(); this.toast('Bullseye! Extra fuel'); effects.confetti(f.x, f.y, ['#ffc531', '#d8303f', '#fff3dc']) }
      rocket.feel('happy'); this.glee = 1.1
    } else if (event.type === 'surprise') { sound?.surprise(); this.toast(`${effects.surprise(f.x, f.y) === 'star' ? 'Shooting star' : 'Satellite'}! Extra fuel`) }
    else {
      sound?.crash(); haptics.play(FEEL.crash); effects.burst(f.x, f.y, f.vx); rocket.feel('dizzy')
      if (!calm) this.jolt = 1
      this.wreck = { x: f.x, y: f.y, vx: f.vx * 0.5 - Math.sign(f.vx || 1) * 1.5, vy: Math.min(9, 5 + Math.abs(f.vy) * 0.4), turn: -f.lean, spin: (f.vx < 0 ? 1 : -1) * (4 + Math.random() * 3), floor: this.under(f.x, f.y) }
      this.keep(); this.set('crashed')
    }
  }
  /** The height of whatever is straight below. */
  private under(x: number, y: number) {
    const pad = this.run.world.nearest(x)
    return Math.abs(x - pad.x) < pad.half + 0.6 && y >= pad.y - 0.3 ? pad.y : ground(x)
  }
  private play(dt: number) {
    const { run } = this, f = run.flight, controls = this.input.read()
    this.owed += dt
    while (this.owed >= STEP && !run.end) { this.owed -= STEP; this.was = { x: f.x, y: f.y, lean: f.lean }; run.step(controls) }
    if (this.goal > 20 && !this.passed && run.distance > this.goal && !run.end) {
      this.passed = true; this.flag.visible = false; this.rocket.fly(true)
      this.toast('New best!'); this.sound?.record(); this.effects.confetti(f.x, f.y + 1, ['#ffc531', '#f0397a', '#37a39a', '#ffffff'])
    }
  }
  /** The rocket after a crash: it bounces, tumbles and comes to rest. */
  private tumble(dt: number) {
    const w = this.wreck
    w.vy -= 20 * dt; w.x += w.vx * dt; w.y += w.vy * dt; w.turn += w.spin * dt
    const pad = this.run.world.nearest(w.x), on = Math.abs(w.x - pad.x) < pad.half + 0.5 && w.y > pad.y - 1.2, floor = on ? pad.y : ground(w.x)
    if (w.y < floor && w.vy < 0) {
      w.y = floor; w.vy = Math.abs(w.vy) > 2.5 ? -w.vy * 0.36 : 0; w.vx *= 0.6
      // It ends up lying on one side.
      const rest = Math.round((w.turn - Math.PI / 2) / Math.PI) * Math.PI + Math.PI / 2
      w.spin = w.vy ? w.spin * 0.6 : (rest - w.turn) * 9
    }
  }

  private tick(dt: number) {
    const { stage, state } = this, calm = this.calm.matches
    if (this.leaving && this.time >= this.leaving.at) {
      const { then } = this.leaving
      this.leaving = undefined; then(); this.ui.wipe.dataset.on = 'out'
    }
    if (state !== 'paused' || this.leaving) { this.time += dt; this.since += dt }
    clock.value = this.time
    if (this.toastEnds && this.time > this.toastEnds) { this.toastEnds = 0; this.ui.toast.removeAttribute('data-show') }
    if (this.state === 'title') this.drawTitle(dt, calm)
    else {
      if (this.state === 'playing') this.play(dt)
      else if (this.state === 'crashed') { this.tumble(dt); if (this.since > TUMBLE) this.results() } else if (this.state === 'results') this.tumble(dt)
      if (this.state !== 'paused') this.drawRun(dt, calm)
    }
    stage.render(calm ? 0.8 : 1)
  }

  private drawTitle(dt: number, calm: boolean) {
    const { stage, rocket } = this, { camera } = stage, aspect = stage.width / stage.height, off = !!this.leaving
    const tall = Math.max(13.5, 11.8 / aspect), y = NOSE - 0.19 * tall, d = tall / 2 / Math.tan(camera.fov / 2 * RAD)
    camera.position.set(0, y + d * 0.05, d); camera.lookAt(0, y, 0)
    this.globes.update(this.planet, this.time, dt, calm)
    this.space()
    // Off it goes, up out of the picture.
    this.lift = off ? this.lift + dt : 0
    rocket.root.position.y = this.lift * this.lift * 60
    rocket.update({ lean: 0, burning: off, legs: !off, power: off ? 1 : 0, time: this.time, dt, wind: 0, calm })
    stage.shine(0, 2, 26)
    this.sound?.quiet()
  }

  private drawRun(dt: number, calm: boolean) {
    const { run, stage, rocket, effects, view, wreck } = this, { camera } = stage, f = run.flight, dead = !!run.end
    const t = this.owed / STEP, x = dead ? wreck.x : lerp(this.was.x, f.x, t), y = dead ? wreck.y : lerp(this.was.y, f.y, t), lean = dead ? 0 : lerp(this.was.lean, f.lean, t)
    const wind = run.world.wind(f.x, f.y), floor = this.under(x, y), power = f.burning * f.breath

    // Face, legs and flames.
    if (!dead) {
      this.glee = Math.max(0, this.glee - dt)
      const fall = Math.max(0.1, -f.vy), soon = !run.pad && !f.safe && f.vy < 0 && (y - floor) / fall < 1.3
      if (!this.glee) { const mood = soon || (f.fuel <= 0 && !run.pad) ? 'wide' : 'open'; if (mood !== this.mood) { this.mood = mood; rocket.feel(mood) } } else this.mood = 'happy'
      if (f.burning && f.breath < 0.5 && this.time > this.coughed) { this.coughed = this.time + 0.16; effects.cough(f.x, f.y) }
      if (f.burning || f.nudging) effects.exhaust({ x, y, lean, vx: f.vx, vy: f.vy, power, side: f.nudging, dt, floor })
    } else this.mood = 'dizzy'
    // The wreck turns about its middle.
    rocket.root.rotation.z = dead ? wreck.turn : 0
    const middle = dead ? 1.05 : 0
    rocket.root.position.set(x + Math.sin(rocket.root.rotation.z) * middle * 1.4, y + middle - Math.cos(rocket.root.rotation.z) * middle * 1.4, dead ? 0.6 : 0)
    rocket.update({ lean, burning: f.burning > 0, legs: !!run.pad || f.safe, power, time: this.time, dt, wind, calm })

    // The camera: close in by a pad, further out in flight, and further still up high.
    const aspect = stage.width / stage.height, base = 45 * clamp((aspect / 1.78) ** 0.45, 0.5, 1.12), k = (rate: number) => 1 - Math.exp(-dt * rate)
    const pad = run.world.nearest(x), out = run.pad || dead ? 0 : clamp(Math.max((y - pad.y - 5) / 20, (Math.abs(x - pad.x) - pad.half - 3) / 24), 0, 1)
    view.wide += (out - view.wide) * k(out > view.wide ? 1.5 : 1.1)
    const width = base * (1 + 0.55 * smooth(0, 1, view.wide)), low = width / aspect, high = Math.max(low, Math.min(low * 1.55, (y + 14) * 1.12))
    view.tall += (high - view.tall) * (view.tall ? k(2) : 1)
    const tall = view.tall, across = tall * aspect, aside = this.state === 'results' && aspect > 1 // the card is on the right
    view.ahead += (clamp(f.vx * 1.5, -0.24 * across, 0.24 * across) * (dead ? 0.4 : 1) + (aside ? 0.2 * across : 0) - view.ahead) * k(aside ? 2.5 : 1.2)
    // How much of the picture the ground may fill: more on a phone held upright, where thumbs cover it.
    const deep = lerp(0.31, 0.25, smooth(0.5, 1.4, aspect)) * tall
    // Up high it looks down, to keep the pads in sight.
    view.y = Math.max(y + TALL / 2 - 0.31 * tall * smooth(12, 40, y), tall / 2 - deep)
    view.x = x + view.ahead
    const jolt = this.jolt * this.jolt; this.jolt = Math.max(0, this.jolt - dt * 2.2)
    const d = tall / 2 / Math.tan(camera.fov / 2 * RAD), shake = (n: number) => jolt * 0.9 * Math.sin(this.time * n)
    camera.position.set(view.x + shake(61), view.y + d * 0.06 + shake(73), d); camera.lookAt(view.x + shake(61), view.y + shake(73), 0)
    camera.updateMatrixWorld()

    const spread = Math.tan(camera.fov / 2 * RAD) * aspect
    bend.value.set(0.0042 * smooth(18, 55, y), x, 0)
    stage.sky.dark = smooth(8, 50, y); stage.sky.rise = clamp(y / 90, 0, 0.5)
    stage.shine(view.x, view.y - tall * 0.12, Math.max(across, Math.min(tall, 60)) * 1.12)
    this.land!.update(view.x, d, spread, this.time, calm)
    effects.update({ dt, time: this.time, x: view.x, y: view.y, reach: across / 2, tall, wind, calm }, run.world)

    // Everything on top of the picture.
    this.write('distance', metres(run.distance))
    this.zip.draw(f.fuel / TUNE.tank, this.time, calm)
    this.point('before', -1, x, camera); this.point('after', 1, x, camera)
    const nose = SPOT.set(x, y + TALL, 0).project(camera)
    this.ui.land.toggleAttribute('data-show', run.landing)
    this.ui.land.style.translate = `${((nose.x + 1) / 2 * stage.width).toFixed(1)}px ${((1 - nose.y) / 2 * stage.height - 32).toFixed(1)}px`
    const hint = this.state !== 'playing' || !run.pad || run.landings ? '' : this.app.classList.contains('touch') ? 'Hold right to burn, left to nudge' : 'Hold ↑ to burn, ← or → to nudge'
    this.write('hint', hint)
    // Up high, the engine is felt until it has lost half its power.
    this.haptics.loop(power > 0.5 ? (f.nudging ? FEEL.both : FEEL.burn) : f.nudging ? FEEL.nudge : undefined)
    this.sound?.hum({ burn: f.burning, breath: f.breath, side: f.nudging, wind: dead ? 0 : run.world.gale(f.x) * 0.8, speed: dead ? 0 : Math.hypot(f.vx, f.vy), low: !dead && !run.pad && f.fuel > 0 && f.fuel < TUNE.tank * 0.25 })
  }
  private mood = ''
  private write(id: 'distance' | 'hint', text: string) { const e = this.ui[id]; if (e.textContent !== text) { e.textContent = text; if (id === 'hint') e.toggleAttribute('data-show', !!text) } }

  /** A felt arrow at the edge of the picture, for the next pad each way when it can't be seen. */
  private point(id: 'before' | 'after', way: 1 | -1, x: number, camera: PerspectiveCamera) {
    const { run, stage } = this, arrow = this.ui[id], pad: Pad = run.pad ? run.world.pad(run.pad.index + way) : run.world.next(x, way)
    const p = SPOT.set(pad.x, pad.y - bend.value.x * (pad.x - x) ** 2, 0).project(camera), edge = pad.half / (stage.camera.position.z * Math.tan(camera.fov / 2 * RAD) * camera.aspect)
    const hidden = this.state === 'playing' && (Math.abs(p.x) - edge > 0.97 || p.y < -0.97)
    arrow.toggleAttribute('data-show', hidden)
    if (!hidden) return
    const w = stage.width, h = stage.height, margin = 46, px = clamp((p.x + 1) / 2 * w, margin, w - margin), py = clamp((1 - p.y) / 2 * h, 120, Math.min(h * 0.8, h - (this.app.classList.contains('touch') ? 165 : 40)))
    ;(arrow.firstElementChild as SVGElement).style.rotate = `${Math.atan2((1 - p.y) / 2 * h - py, Math.abs((p.x + 1) / 2 * w - px) + 1) * way}rad`
    arrow.style.translate = `${px.toFixed(1)}px ${py.toFixed(1)}px`
    const label = arrow.lastElementChild!, text = `${Math.max(1, Math.round(Math.abs(pad.x - x) - pad.half))} m`
    if (label.textContent !== text) label.textContent = text
  }

  dispose() {
    cancelAnimationFrame(this.frame); this.controller.abort(); this.input.dispose(); this.watch.disconnect(); this.stats?.remove()
    this.land?.dispose(); this.stage.dispose(); this.haptics.stop(); this.sound?.setActive(false)
  }
}
const SPOT = new Vector3()
const metres = (m: number) => `${Math.floor(m).toLocaleString('en-GB')} m`

/** A dressmaker's pin with a pennant, where your best run ended. */
function pin() {
  return new Maker().add(hard('#d5dae0', 0.25, 0.85), new CylinderGeometry(0.09, 0.09, 13, 8).translate(0, 6.5, 0)).add(hard('#f0397a', 0.25), ball(0.5, 20).translate(0, 13.2, 0))
    .add(cloth('felt', '#ffc531', 0.6), cut([[0.05, 12.4], [4.2, 11.2], [0.05, 9.9]], 0.16, 0.05)).add(cloth('felt', '#fff3dc', 2), seam([[0.4, 12, 0.1], [3.5, 11.2, 0.1], [0.4, 10.3, 0.1]], 0.34, 0.045)).build()
}
