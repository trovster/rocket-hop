import { BoxGeometry, Color, CylinderGeometry, DynamicDrawUsage, Group, IcosahedronGeometry, InstancedMesh, Matrix4, Mesh, PlaneGeometry, Quaternion, Vector3 } from 'three'
import type { BufferGeometry, Material, Object3D } from 'three'
import type { World } from '../sim/World.ts'
import { craft, fabric } from './Fabric.ts'
import { Maker, ball, cloth, cut, hard, lathe, seam, star, stuff } from './Props.ts'

const m = new Matrix4(), q = new Quaternion(), p = new Vector3(), s = new Vector3(), axis = new Vector3(), tint = new Color()
interface Bit { x: number; y: number; z: number; vx: number; vy: number; vz: number; turn: number; spin: number; life: number; age: number; size: number; grow: number; fall: number; ax: number }

/** A pool of small things that fly about and shrink away. */
class Bits {
  readonly mesh: InstancedMesh
  private bits: (Bit | undefined)[]
  private next = 0
  constructor(shape: BufferGeometry, material: Material, count: number) {
    this.mesh = new InstancedMesh(shape, material, count)
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage)
    this.mesh.castShadow = true; this.mesh.frustumCulled = false
    this.bits = Array.from({ length: count })
    m.makeScale(0, 0, 0)
    for (let i = 0; i < count; i++) { this.mesh.setMatrixAt(i, m); this.mesh.setColorAt(i, tint.set('#fff')) }
  }
  add(color: string, bit: Partial<Bit>) {
    const i = this.next; this.next = (this.next + 1) % this.bits.length
    this.bits[i] = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, turn: Math.random() * 6, spin: (Math.random() - 0.5) * 9, life: 0.8, age: 0, size: 1, grow: 0, fall: 0, ax: Math.random() * 6, ...bit }
    this.mesh.setColorAt(i, tint.set(color)); this.mesh.instanceColor!.needsUpdate = true
  }
  update(dt: number, wind: number) {
    this.bits.forEach((b, i) => {
      if (!b) return
      b.age += dt
      const drag = Math.exp(-dt * 1.4)
      b.vx = (b.vx - wind) * drag + wind; b.vy = b.vy * drag - b.fall * dt; b.vz *= drag
      b.x += b.vx * dt; b.y += b.vy * dt; b.z += b.vz * dt; b.turn += b.spin * dt
      const t = b.age / b.life, k = t >= 1 ? 0 : b.size * (1 + b.grow * t) * Math.min(1, (1 - t) * 3)
      this.mesh.setMatrixAt(i, m.compose(p.set(b.x, b.y, b.z), q.setFromAxisAngle(axis.set(Math.sin(b.ax), Math.cos(b.ax), 0.6).normalize(), b.turn), s.setScalar(k)))
      if (t >= 1) this.bits[i] = undefined
    })
    this.mesh.instanceMatrix.needsUpdate = true
  }
  clear() { m.makeScale(0, 0, 0); this.bits.fill(undefined); for (let i = 0; i < this.bits.length; i++) this.mesh.setMatrixAt(i, m); this.mesh.instanceMatrix.needsUpdate = true }
}

const RIBBONS = 34
interface Ribbon { x: number; y: number; z: number; pace: number; long: number }
const EMBERS = ['#ff4f6e', '#ff7d92', '#ff9a2e', '#ffc531', '#f0397a']
const any = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!

export class Effects {
  readonly root = new Group()
  private scraps = new Bits(new BoxGeometry(0.42, 0.42, 0.09), fabric('felt', '#ffffff', { tile: 1 }), 130)
  private fluff = new Bits(stuff(new IcosahedronGeometry(0.4, 3), 0.07, 6), fabric('felt', '#ffffff', { tile: 1 }), 110)
  private buttons = new Bits(new CylinderGeometry(0.24, 0.24, 0.08, 16), hard('#fffffe', 0.25), 26)
  private ribbons: InstancedMesh
  private flock: Ribbon[] = []
  private visitors: { sort: string; root: Object3D }[]
  private visit?: { root: Object3D; t: number; way: number; x: number; y: number }
  private owed = { burn: 0, left: 0, right: 0 }

  constructor() {
    // Each ribbon waves as it flies. The wave is worked out on the graphics card.
    const strip = new PlaneGeometry(1, 0.2, 22, 1), wave = `
      #ifdef USE_INSTANCING
        float along = instanceMatrix[0][0];
        float seed = instanceMatrix[3][1] * 3.1 + instanceMatrix[3][2];
        transformed.y += sin(transformed.x * along * 1.15 - uTime * 7.0 + seed) * 0.34 * smoothstep(-0.55, 0.6, transformed.x * sign(instanceMatrix[0][1] + 1.0)) ;
        transformed.z += cos(transformed.x * along * 0.9 - uTime * 6.0 + seed) * 0.3;
      #endif`
    const cloth = fabric('felt', '#ffffff', { tile: 1, side: 2 })
    this.ribbons = new InstancedMesh(strip, craft(cloth, 0.3, wave), RIBBONS)
    this.ribbons.frustumCulled = false
    for (let i = 0; i < RIBBONS; i++) this.flock.push({ x: 1e9, y: 0, z: 0, pace: 0.8 + Math.random() * 0.5, long: 0.7 + Math.random() * 0.6 })
    this.visitors = [{ sort: 'satellite', root: satellite() }, { sort: 'star', root: shootingStar() }]
    for (const v of this.visitors) { v.root.visible = false; this.root.add(v.root) }
    this.root.add(this.scraps.mesh, this.fluff.mesh, this.buttons.mesh, this.ribbons)
  }
  paint(ribbons: string[]) { for (let i = 0; i < RIBBONS; i++) this.ribbons.setColorAt(i, tint.set(ribbons[i % ribbons.length]!)); this.ribbons.instanceColor!.needsUpdate = true; this.clear() }
  clear() { this.scraps.clear(); this.fluff.clear(); this.buttons.clear(); for (const r of this.flock) r.x = 1e9; if (this.visit) { this.visit.root.visible = false; this.visit = undefined } }

  /** The engine and the side jets, for one frame. */
  exhaust(o: { x: number; y: number; lean: number; vx: number; vy: number; power: number; side: number; dt: number; floor: number }) {
    const sin = Math.sin(o.lean), cos = Math.cos(o.lean), nx = o.x - sin * 0.1, ny = o.y + 0.3
    this.owed.burn += o.power * o.dt * 46
    while (this.owed.burn > 1) {
      this.owed.burn--
      const v = 9 + Math.random() * 6, spread = (Math.random() - 0.5) * 2.6, stop = Math.max(0, ny - o.floor) // so none of it falls through a pad
      this.scraps.add(any(EMBERS), { x: nx + (Math.random() - 0.5) * 0.4, y: ny - Math.random() * 0.5, z: (Math.random() - 0.5) * 0.4, vx: o.vx - sin * v + spread * cos, vy: o.vy - cos * v, vz: (Math.random() - 0.5) * 2, life: Math.min(0.55 + Math.random() * 0.5, 0.06 + stop / Math.max(1, cos * v - o.vy)), size: 0.7 + Math.random() * 0.8, grow: 0.5 })
      if (Math.random() < 0.34) this.fluff.add('#fff6e4', { x: nx, y: ny - 0.8, z: -0.2, vx: o.vx * 0.5 + spread, vy: o.vy * 0.4 - 6, life: Math.min(0.9 + Math.random() * 0.5, 0.06 + stop / 6), size: 0.5, grow: 1.6 })
    }
    // Close to something solid, the exhaust spreads out along it.
    if (o.power > 0.1 && o.y - o.floor < 5 && Math.random() < o.dt * 40) this.fluff.add('#fff6e4', { x: o.x, y: o.floor + 0.3, z: 0.6, vx: (Math.random() < 0.5 ? -1 : 1) * (5 + Math.random() * 5), vy: 0.8, vz: 1, life: 0.8, size: 0.6, grow: 1.4 })
    if (o.side) {
      this.owed.left += o.dt * 26
      while (this.owed.left > 1) { this.owed.left--; this.fluff.add('#ffffff', { x: o.x - o.side * 0.95, y: o.y + 1.2, z: 0.3, vx: o.vx - o.side * (6 + Math.random() * 4), vy: o.vy + (Math.random() - 0.5) * 2, life: 0.35 + Math.random() * 0.2, size: 0.34, grow: 1.6 }) }
    }
  }
  cough(x: number, y: number) { for (let i = 0; i < 3; i++) this.fluff.add('#8d8894', { x: x + (Math.random() - 0.5) * 0.5, y: y + 0.2, vx: (Math.random() - 0.5) * 3, vy: -4, life: 0.7, size: 0.5, grow: 1.5 }) }
  dust(x: number, y: number, strength: number) { for (let i = 0; i < 6 + strength * 8; i++) { const side = i % 2 ? 1 : -1; this.fluff.add('#fff6e4', { x: x + side * 0.9, y: y + 0.2, z: 0.5, vx: side * (2 + Math.random() * 5 * strength + 1), vy: 0.6 + Math.random() * 1.6, vz: Math.random() * 1.5, life: 0.5 + Math.random() * 0.5, size: 0.35 + strength * 0.3, grow: 1 }) } }
  confetti(x: number, y: number, colors: string[]) { for (let i = 0; i < 26; i++) { const a = Math.random() * Math.PI, v = 7 + Math.random() * 7; this.scraps.add(any(colors), { x, y: y + 1, z: 0.8, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: Math.random() * 3, life: 1.2 + Math.random() * 0.7, size: 0.45 + Math.random() * 0.4, fall: 13 }) } }
  /** It bursts at the seams: stuffing, buttons and scraps of its own felt. */
  burst(x: number, y: number, vx: number) {
    for (let i = 0; i < 44; i++) { const a = Math.random() * Math.PI, v = 3 + Math.random() * 11; this.fluff.add(any(['#fffaf0', '#fff2dc', '#ffffff']), { x, y: y + 1.2, z: 0.4, vx: Math.cos(a) * v + vx * 0.4, vy: Math.sin(a) * v, vz: (Math.random() - 0.3) * 5, life: 1.3 + Math.random() * 1.4, size: 0.7 + Math.random() * 1.1, grow: 0.3, fall: 7 }) }
    for (let i = 0; i < 24; i++) { const a = Math.random() * Math.PI, v = 5 + Math.random() * 11; this.scraps.add(any(['#f0397a', '#fdf3dd', '#ffc531', '#f0397a']), { x, y: y + 1.2, z: 0.6, vx: Math.cos(a) * v + vx * 0.4, vy: Math.sin(a) * v, vz: Math.random() * 5, life: 1.4 + Math.random(), size: 0.6 + Math.random() * 0.7, fall: 15 }) }
    for (let i = 0; i < 9; i++) { const a = 0.4 + Math.random() * 2.3, v = 9 + Math.random() * 8; this.buttons.add(any(['#d8303f', '#ffc531', '#37a39a', '#ffffff']), { x, y: y + 1, z: 1, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vz: 1 + Math.random() * 3, life: 1.9, size: 0.8 + Math.random() * 0.8, fall: 16 }) }
  }
  /** Something crosses the sky, fast. It passes below the rocket, which is near the top of the picture up here. */
  surprise(x: number, y: number, sort?: string) {
    const v = this.visitors.find(a => a.sort === sort) ?? any(this.visitors)
    this.visit = { root: v.root, t: 0, way: Math.random() < 0.5 ? 1 : -1, x, y: y - 15 }
    v.root.visible = true
    v.root.scale.x = Math.abs(v.root.scale.x) * this.visit.way
    return v.sort
  }

  update(o: { dt: number; time: number; x: number; y: number; reach: number; tall: number; wind: number; calm: boolean }, world?: World) {
    this.scraps.update(o.dt, o.wind); this.fluff.update(o.dt, o.wind); this.buttons.update(o.dt, 0)
    if (world) {
      this.flock.forEach((r, i) => {
        const width = o.reach * 2 + 30
        if (Math.abs(r.x - o.x) > width / 2 + 1) {
          // New ones start anywhere in view; ones that leave come back in on the other side.
          r.x = Math.abs(r.x) > 1e8 ? o.x + (Math.random() - 0.5) * width : o.x - Math.sign(r.x - o.x) * width / 2
          r.y = world.nearest(r.x).y + 3.5 + Math.random() ** 1.5 * Math.max(20, o.tall); r.z = -5 + Math.random() * 7
        }
        const gale = world.gale(r.x), power = Math.min(1, Math.abs(gale) / 3.2), size = power * power
        r.x += gale * 2.1 * r.pace * o.dt * (o.calm ? 0.4 : 1)
        const long = (1.5 + Math.abs(gale) * 0.62) * r.long * size
        this.ribbons.setMatrixAt(i, m.compose(p.set(r.x, r.y, r.z), q.identity(), s.set(Math.max(0.0001, long), size, size)))
      })
      this.ribbons.instanceMatrix.needsUpdate = true
    }
    const v = this.visit
    if (v) {
      v.t += o.dt
      const span = o.reach + 14, t = v.t / 1.9
      v.root.position.set(o.x + v.way * (t * 2 - 1) * span, v.y + Math.sin(t * Math.PI) * 3, -4)
      v.root.rotation.z = v.way * (0.12 - t * 0.3) + 0.06 * Math.sin(o.time * 9)
      if (t > 1) { v.root.visible = false; this.visit = undefined }
    }
  }
}

/** A tin can with card and foil wings. */
function satellite() {
  const maker = new Maker().add(hard('#cfd4da', 0.25, 0.85), lathe([[0, -1.1], [0.72, -1.1], [0.76, -1], [0.72, -0.9], [0.72, 0.9], [0.76, 1], [0.72, 1.1], [0, 1.1]], 28).rotateZ(Math.PI / 2))
    .add(cloth('felt', '#f0943a', 2), new CylinderGeometry(0.74, 0.74, 0.5, 28, 1, true).rotateZ(Math.PI / 2))
  for (const side of [-1, 1]) {
    maker.add(cloth('wood', '#d9a66a', 1), new CylinderGeometry(0.07, 0.07, 1.1, 8).rotateZ(Math.PI / 2).translate(side * 1.6, 0, 0))
    maker.add(cloth('cord', '#3f6fc4', 1.5), new BoxGeometry(2.1, 1.5, 0.1).translate(side * 3, 0, 0))
    maker.add(cloth('felt', '#fdf3dd', 2), ...[-0.35, 0.35].map(x => new BoxGeometry(0.06, 1.5, 0.13).translate(side * 3 + x, 0, 0)))
  }
  maker.add(hard('#e9ecf0', 0.3, 0.5), lathe([[0, 0], [0.4, 0.06], [0.75, 0.3], [0.7, 0.34], [0.38, 0.14], [0, 0.08]], 24).rotateX(0.5).translate(0, 1.15, 0.2)).add(hard('#d8303f', 0.25), ball(0.13, 12).translate(0, 1.75, 0.5))
  const root = maker.build(), line = new Mesh(new CylinderGeometry(0.05, 0.05, 60, 5).translate(0, 31, 0), hard('#d9d2c0', 0.9))
  root.add(line)
  return root
}
/** A gold star with a tail of felt streamers. */
function shootingStar() {
  const tail = ['#ffc531', '#ff7d92', '#fdf3dd'].map((color, i) => ({ color, g: cut([[-1, 0.5 - i * 0.5], [-7.5 + i * 0.9, 0.9 - i * 0.75], [-6.6 + i * 0.9, 0.5 - i * 0.6], [-1, 0.1 - i * 0.5]], 0.08, 0.02) }))
  const maker = new Maker().add(hard('#ffd24a', 0.3, 0.5, 0.5), star(1.5))
  for (const { color, g } of tail) maker.add(cloth('felt', color, 0.6, 0.25), g)
  maker.add(cloth('felt', '#fdf3dd', 2), seam([[-1.6, 0.3, 0.07], [-6, 0.62, 0.07]], 0.4, 0.04))
  const root = maker.build()
  root.add(new Mesh(new CylinderGeometry(0.05, 0.05, 60, 5).translate(0, 31, 0), hard('#d9d2c0', 0.9)))
  return root
}
