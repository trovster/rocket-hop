import type { Controls } from './sim/Flight.ts'

type Control = 'up' | 'left' | 'right'
const KEYS: Record<string, Control> = { ArrowUp: 'up', KeyW: 'up', Space: 'up', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' }
interface Actions { /** A control has just gone down. */ press(control: Control): void; pause(): void; mute(): void; /** The first touch. */ touched(): void }

/** Keys and thumbs. Each is its own source, so letting go of one never lets go of another. */
export class Input {
  private held = new Map<string, Control>()
  private act: Actions
  private zone: HTMLElement
  private keys: Record<Control, HTMLElement>
  private controller = new AbortController()

  /** `zone` is the area that thumbs can use: the left half nudges and the right half burns. */
  constructor(zone: HTMLElement, act: Actions) {
    this.act = act; this.zone = zone
    this.keys = { up: zone.querySelector('.up')!, left: zone.querySelector('.left')!, right: zone.querySelector('.right')! }
    const options = { signal: this.controller.signal }
    addEventListener('keydown', e => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const control = KEYS[e.code]
      // Space presses whichever button has the focus.
      if (control && !(e.code === 'Space' && e.target instanceof HTMLButtonElement && e.target.matches(':focus-visible'))) { e.preventDefault(); if (!e.repeat) this.down(e.code, control) }
      else if (e.repeat) return
      else if (e.code === 'KeyP' || e.code === 'Escape') act.pause()
      else if (e.code === 'KeyM') act.mute()
    }, options)
    addEventListener('keyup', e => this.up(e.code), options)
    addEventListener('blur', () => this.clear(), options)
    addEventListener('pointerdown', e => { if (e.pointerType !== 'mouse') act.touched() }, options)

    zone.addEventListener('pointerdown', e => {
      if (e.button) return
      e.preventDefault()
      zone.setPointerCapture(e.pointerId)
      this.down(`p${e.pointerId}`, this.under(e))
    }, options)
    zone.addEventListener('pointermove', e => {
      const id = `p${e.pointerId}`, was = this.held.get(id)
      // A thumb can slide between the two nudges, but a burn stays a burn.
      if (was && was !== 'up') { const now = this.under(e); if (now !== was && now !== 'up') this.down(id, now) }
    }, options)
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) zone.addEventListener(type, e => this.up(`p${e.pointerId}`), options)
    zone.addEventListener('contextmenu', e => e.preventDefault(), options)
  }
  private under(e: PointerEvent): Control {
    const box = this.zone.getBoundingClientRect()
    if (e.clientX - box.left > box.width / 2) return 'up'
    const left = this.keys.left.getBoundingClientRect(), right = this.keys.right.getBoundingClientRect()
    return e.clientX < (left.right + right.left) / 2 ? 'left' : 'right'
  }
  private down(source: string, control: Control) {
    const fresh = !this.has(control)
    this.held.set(source, control); this.show()
    if (fresh) this.act.press(control)
  }
  private up(source: string) { if (this.held.delete(source)) this.show() }
  private has(control: Control) { return [...this.held.values()].includes(control) }
  private show() { for (const c of ['up', 'left', 'right'] as const) this.keys[c].classList.toggle('held', this.has(c)) }
  /** What the rocket reads. */
  read(): Controls { return { up: this.has('up'), side: Number(this.has('right')) - Number(this.has('left')) } }
  clear() { this.held.clear(); this.show() }
  dispose() { this.controller.abort() }
}
