import { clamp, lerp, mulberry32 } from './sim/Noise.ts'

const LOUD = 0.9
interface Layer { filter: BiquadFilterNode; gain: GainNode }
export interface Hum { burn: number; /** 0 to 1: how well the engine is breathing. */ breath: number; side: number; wind: number; speed: number; low: boolean }

/** Every sound is synthesised, so there are no recordings to download. */
export class Sound {
  readonly ctx: BaseAudioContext
  private master: GainNode
  /** Single sounds go through here, to stand out over the engine. */
  private shots: GainNode
  private pink: AudioBuffer
  private roar: Layer
  private crackle: Layer
  private puff: Layer
  private air: Layer
  private whistle: Layer
  private nextCough = 0
  private nextRattle = 0

  /** Create this inside the first press: iOS only lets sound start from a touch. */
  constructor(muted = false, ctx: BaseAudioContext = new AudioContext()) {
    this.ctx = ctx
    this.master = ctx.createGain(); this.master.gain.value = muted ? 0 : LOUD
    const limit = ctx.createDynamicsCompressor(); limit.threshold.value = -12; limit.ratio.value = 7
    this.master.connect(limit).connect(ctx.destination)
    this.shots = ctx.createGain(); this.shots.gain.value = 2.3; this.shots.connect(this.master)
    this.pink = this.noise()
    this.roar = this.layer('lowpass', 240, 0.7)
    this.crackle = this.layer('bandpass', 1100, 0.6, 1.37)
    this.puff = this.layer('bandpass', 3200, 0.8, 1.7)
    this.air = this.layer('lowpass', 420, 0.5, 0.8)
    this.whistle = this.layer('bandpass', 720, 5, 0.9)
  }
  /** Paul Kellet's pink noise filter, with the end blended into the start so the loop has no click. */
  private noise() {
    const { ctx } = this, buffer = ctx.createBuffer(1, ctx.sampleRate * 4, ctx.sampleRate), data = buffer.getChannelData(0), random = mulberry32(5)
    let a = 0, b = 0, c = 0
    for (let i = 0; i < data.length; i++) { const w = random() * 2 - 1; a = 0.99765 * a + w * 0.099046; b = 0.963 * b + w * 0.2965164; c = 0.57 * c + w * 1.0526913; data[i] = (a + b + c + w * 0.1848) * 0.16 }
    const fade = Math.floor(ctx.sampleRate / 5)
    for (let i = 0; i < fade; i++) data[data.length - fade + i] = lerp(data[data.length - fade + i]!, data[i]!, i / fade)
    return buffer
  }
  private layer(type: BiquadFilterType, frequency: number, q: number, rate = 1): Layer {
    const { ctx } = this, source = ctx.createBufferSource(), filter = ctx.createBiquadFilter(), gain = ctx.createGain()
    source.buffer = this.pink; source.loop = true; source.playbackRate.value = rate
    filter.type = type; filter.frequency.value = frequency; filter.Q.value = q; gain.gain.value = 0
    source.connect(filter).connect(gain).connect(this.master)
    source.start(0, Math.random() * 3)
    return { filter, gain }
  }
  setMuted(muted: boolean) { this.master.gain.setTargetAtTime(muted ? 0 : LOUD, this.ctx.currentTime, 0.04) }
  setActive(active: boolean) { if (this.ctx instanceof AudioContext) void (active ? this.ctx.resume() : this.ctx.suspend()).catch(() => {}) }

  /** The sounds that go on and on. Call it every frame. */
  hum({ burn, breath, side, wind, speed, low }: Hum) {
    const t = this.ctx.currentTime, set = (p: AudioParam, v: number, ease = 0.05) => p.setTargetAtTime(v, t, ease)
    const weak = 1 - breath, gasp = weak > 0.05 && burn ? 0.55 + 0.45 * Math.sign(Math.sin(t * 34) + 0.5 - weak) : 1
    set(this.roar.gain.gain, burn * 0.62 * breath * gasp, 0.03); set(this.roar.filter.frequency, 190 + 130 * breath)
    set(this.crackle.gain.gain, burn * 0.24 * gasp * (0.4 + 0.6 * breath), 0.03); set(this.crackle.filter.frequency, 800 + 500 * breath)
    set(this.puff.gain.gain, Math.abs(side) * 0.55, 0.025)
    const blow = clamp(Math.abs(wind) / 10, 0, 1)
    set(this.air.gain.gain, 0.04 + blow * 0.3 + clamp(speed / 16, 0, 1) * 0.22, 0.25); set(this.air.filter.frequency, 260 + 420 * blow + speed * 26, 0.3)
    set(this.whistle.gain.gain, blow * blow * 0.36, 0.4); set(this.whistle.filter.frequency, 560 + 420 * blow + 90 * Math.sin(t * 0.9) + 60 * Math.sin(t * 2.3), 0.2)
    if (burn && weak > 0.35 && t > this.nextCough) { this.nextCough = t + 0.18 + Math.random() * 0.3; this.hit(130 + Math.random() * 60, 0.09, 0.4 * weak, 'square', 60) }
    if (low && t > this.nextRattle) { this.nextRattle = t + 0.55; this.tick(1900, 0.05); this.tick(1500, 0.045, 0.08) }
  }
  quiet() { this.hum({ burn: 0, breath: 1, side: 0, wind: 0, speed: 0, low: false }) }

  /** One note that slides. */
  private hit(from: number, length: number, loud: number, type: OscillatorType = 'sine', to = from, wait = 0) {
    const { ctx } = this, t = ctx.currentTime + wait, o = ctx.createOscillator(), g = ctx.createGain()
    o.type = type; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + length)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    o.connect(g).connect(this.shots); o.start(t); o.stop(t + length + 0.02)
  }
  /** A burst of filtered noise that slides. */
  private swish(from: number, to: number, length: number, loud: number, q = 1, wait = 0, type: BiquadFilterType = 'bandpass') {
    const { ctx } = this, t = ctx.currentTime + wait, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain()
    s.buffer = this.pink; f.type = type; f.Q.value = q
    f.frequency.setValueAtTime(from, t); f.frequency.exponentialRampToValueAtTime(to, t + length)
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + Math.min(0.02, length / 4)); g.gain.exponentialRampToValueAtTime(0.0001, t + length)
    s.connect(f).connect(g).connect(this.shots); s.start(t, Math.random() * 3); s.stop(t + length + 0.02)
  }
  private tick(pitch: number, loud: number, wait = 0) { this.hit(pitch, 0.03, loud, 'triangle', pitch * 0.7, wait) }

  /** A soft thump, then the zip doing up. `strength` is 0 to 1. */
  land(strength: number, zip: boolean) {
    this.hit(120, 0.2, 0.5 + strength * 0.4, 'sine', 48); this.swish(700, 180, 0.18, 0.5 + strength * 0.5, 0.7)
    if (zip) for (let i = 0; i < 20; i++) this.tick(900 + i * 95, 0.07, 0.12 + i * 0.019)
  }
  bullseye() { [659, 880, 1109, 1319].forEach((f, i) => this.hit(f, 0.5, 0.17, 'triangle', f, 0.1 + i * 0.075)) }
  record() { [523, 659, 784, 1047, 1319].forEach((f, i) => { this.hit(f, 0.45, 0.15, 'triangle', f, i * 0.085); this.hit(f * 2, 0.3, 0.05, 'sine', f * 2, i * 0.085) }) }
  /** A rip, a pop, and a spring getting loose. */
  crash() {
    this.swish(1800, 300, 0.32, 1.5, 0.8); this.hit(210, 0.24, 0.7, 'square', 40)
    for (let i = 0; i < 11; i++) this.tick(500 + Math.random() * 1500, 0.09, 0.1 + Math.random() * 0.6)
    for (let i = 0; i < 6; i++) this.hit(330 - i * 24, 0.13, 0.2 * (1 - i / 7), 'triangle', 520 - i * 50, 0.18 + i * 0.12)
  }
  surprise() { for (let i = 0; i < 14; i++) this.hit(1300 + i * 130 + Math.random() * 90, 0.35, 0.06, 'sine', 1200 + i * 130, i * 0.05); this.swish(900, 4200, 1.1, 0.35, 2) }
  swing(way: number) { this.swish(way > 0 ? 400 : 900, way > 0 ? 900 : 400, 0.26, 0.9, 1.2); this.tick(720, 0.14, 0.2) }
  dive() { this.swish(260, 2600, 0.7, 1.1, 0.9) }
}
