import { BufferAttribute, BufferGeometry, CanvasTexture, Color, CylinderGeometry, Group, Mesh, MeshStandardMaterial, SRGBColorSpace, Vector2 } from 'three'
import type { Material, Object3D } from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { hash, lerp } from '../sim/Noise.ts'
import { SLAB } from '../sim/Run.ts'
import { ground, supports } from '../sim/World.ts'
import type { Pad, World } from '../sim/World.ts'
import { craft, fabric, plain, sew } from './Fabric.ts'
import type { Stitch } from './Fabric.ts'
import type { Layer, Look } from './Look.ts'
import { Maker, ball, cloth, hard, hem, lathe, prop, star } from './Props.ts'

const TAU = Math.PI * 2
/** three.js layers: 1 is the soft-focus pass behind everything. */
export const FAR = 1
const everything = (o: Object3D, act: (o: Object3D) => void) => { act(o); for (const c of o.children) everything(c, act) }
const isFar = (z: number) => z < -20

const height = (layer: Layer, first: boolean, x: number) => first ? ground(x) : layer.waves.reduce((y, [h, length, start]) => y + h * Math.sin((x / length) * TAU + start), layer.y)

/** The rounded edge of a sheet of fabric, from the back over the top and down the front: how far back, how far down, and which way it faces. */
const EDGE = [[14, 0, 0], [0.8, 0, 0], [0.45, 0.05, 0.35], [0.15, 0.25, 0.8], [0, 0.6, 1.4], [0, 1.4, Math.PI / 2], [0, 34, Math.PI / 2]] as const
function sheet(layer: Layer, first: boolean, from: number, to: number) {
  const steps = Math.ceil((to - from) / 1.25), rows = EDGE.length, position: number[] = [], normal: number[] = [], uv: number[] = [], index: number[] = []
  for (let i = 0; i <= steps; i++) {
    const x = lerp(from, to, i / steps), y = height(layer, first, x), slope = (height(layer, first, x + 0.1) - height(layer, first, x - 0.1)) / 0.2
    let along = 0
    EDGE.forEach(([back, down, face], r) => {
      if (r) along += Math.hypot(EDGE[r - 1]![0] - back, EDGE[r - 1]![1] - down)
      const ny = Math.cos(face), nz = Math.sin(face), n = Math.hypot(slope * ny, ny, nz)
      position.push(x, y - down, layer.z - back); normal.push(-slope * ny / n, ny / n, nz / n); uv.push(x / layer.scale, -along / layer.scale)
    })
    if (i) for (let r = 1; r < rows; r++) { const a = (i - 1) * rows + r - 1, b = i * rows + r - 1; index.push(a, a + 1, b, b, a + 1, b + 1) }
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(position), 3))
  g.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3))
  g.setAttribute('uv', new BufferAttribute(new Float32Array(uv), 2))
  g.setIndex(index)
  return g
}

/** The front of a wooden ruler, 12 m long. */
function ruler() {
  const canvas = document.createElement('canvas'), W = 1536, H = 90
  canvas.width = W; canvas.height = H
  const c = canvas.getContext('2d')!
  c.fillStyle = '#eebb58'; c.fillRect(0, 0, W, H)
  for (let i = 0; i < 90; i++) { c.fillStyle = `rgba(${i % 3 ? '120,70,20' : '255,235,170'},${0.05 + 0.06 * hash(i, 1, 5)})`; c.fillRect(0, hash(i, 2, 5) * H, W, 1 + hash(i, 3, 5) * 2.4) }
  c.fillStyle = '#3a2414'
  for (let i = 0; i <= 120; i++) c.fillRect(i * W / 120 - 1.5, 0, 3, i % 10 === 0 ? 42 : i % 5 === 0 ? 31 : 20)
  c.font = '700 36px Grandstander Variable, sans-serif'; c.textAlign = 'center'
  for (let i = 1; i < 12; i++) c.fillText(String(i), i * W / 12, 80)
  const map = new CanvasTexture(canvas)
  map.colorSpace = SRGBColorSpace; map.anisotropy = 8
  return map
}

interface Hanging { swing: Group; phase: number }
interface Piece { root: Group; hanging: Hanging[]; /** What to free when it goes. */ own: { dispose(): void }[] }

/** The ground, the pads and everything around them, added and taken away as you travel. */
export class Land {
  readonly root = new Group()
  private world: World
  private look: Look
  private pieces = new Map<string, Piece>()
  private sheets: Material[]
  private threads: (MeshStandardMaterial | undefined)[]
  private marks = ruler()
  private wood = fabric('wood', '#eebb58', { tile: 1 })
  private button?: Group
  private reel?: { wood: Group; thread: BufferGeometry }

  constructor(world: World, look: Look) {
    this.world = world; this.look = look
    this.sheets = look.layers.map(l => fabric(l.fabric, l.color, { emissive: new Color(l.glow && !l.stitch ? l.color : '#000'), emissiveIntensity: l.stitch ? 0 : l.glow ?? 0 }))
    this.threads = look.layers.map(l => l.stitch ? plain(l.glow ? '#2a0800' : l.stitch, { roughness: 0.9, ...(l.glow ? { emissive: new Color(l.stitch), emissiveIntensity: l.glow } : {}) }) : undefined)
  }

  /** Makes whatever can be seen around x, and drops what can't. `spread` is how many metres are visible for each metre away from the camera. */
  update(x: number, distance: number, spread: number, time: number, calm: boolean) {
    const wanted = new Set<string>()
    const want = (key: string, make: () => Piece) => {
      wanted.add(key)
      if (this.pieces.has(key)) return
      const piece = make()
      this.pieces.set(key, piece); this.root.add(piece.root)
    }
    this.look.layers.forEach((layer, l) => {
      const reach = (distance - layer.z) * spread + 6, size = layer.far ? 80 : 40
      for (let i = Math.floor((x - reach) / size); i * size < x + reach; i++) want(`${l}:${i}`, () => this.stretch(layer, l, i, size))
    })
    const reach = distance * spread + 10
    for (const pad of this.world.between(x - reach, x + reach)) want(`pad${pad.index}`, () => this.pad(pad))
    const sky = (distance + 45) * spread + 8
    for (let i = Math.floor((x - sky) / 8); i * 8 < x + sky; i++) want(`sky${i}`, () => this.sky(i))

    for (const [key, piece] of this.pieces) {
      if (!wanted.has(key)) { this.root.remove(piece.root); for (const g of piece.own) g.dispose(); this.pieces.delete(key) }
      else if (!calm) for (const h of piece.hanging) h.swing.rotation.z = 0.02 * Math.sin(time * 0.7 + h.phase) + 0.004 * this.world.gale(h.swing.getWorldPosition(h.swing.position.clone()).x)
    }
  }

  private stretch(layer: Layer, l: number, i: number, size: number): Piece {
    const root = new Group(), first = l === 0, from = i * size, own: Piece['own'] = []
    const g = sheet(layer, first, from, from + size), mesh = new Mesh(g, this.sheets[l])
    own.push(g)
    mesh.receiveShadow = !layer.far; mesh.castShadow = l > 0 && !layer.far; mesh.frustumCulled = false
    root.add(mesh)
    if (this.threads[l]) {
      const every = layer.far ? 2.6 : 1.5, stitches: Stitch[] = []
      for (let x = from + every / 2; x < from + size; x += every) {
        const y = height(layer, first, x), dy = height(layer, first, x + 0.3) - height(layer, first, x - 0.3)
        stitches.push({ x, y: y - (layer.far ? 1.3 : 0.95) + 0.06 * (hash(Math.round(x * 10), l, 3) - 0.5), z: layer.z + 0.03, angle: Math.atan2(dy, 0.6) + 0.16 * (hash(Math.round(x * 10), l, 4) - 0.5), length: layer.far ? 1.5 : 0.85 })
      }
      const thread = sew(stitches, this.threads[l]!, layer.far ? 1.7 : 1.15)
      own.push(thread); root.add(thread)
    }
    if (layer.props) {
      const { names, every, size: scale = 1, back = 2, lift = 0 } = layer.props
      for (let c = Math.ceil(from / every); c * every < from + size; c++) {
        const rnd = (n: number) => hash(c * 7 + n, l * 31, this.world.seed), x = c * every + (rnd(1) - 0.5) * every * 0.7
        if (rnd(2) < 0.18) continue
        const name = names[Math.floor(rnd(3) * names.length)]!, pad = this.world.nearest(x)
        if (first && Math.abs(pad.x - x) < pad.half + (name === 'mesa' || name === 'volcano' ? 6 : 1.5)) continue
        const thing = prop(name), k = scale * (0.8 + 0.45 * rnd(4))
        thing.scale.set(rnd(5) < 0.5 ? k : -k, k, k)
        thing.position.set(x, height(layer, first, x) - 0.12 + lift, layer.z - back - rnd(6) * 2)
        thing.rotation.y = (rnd(7) - 0.5) * 0.5
        root.add(thing)
      }
    }
    if (layer.far) everything(root, o => o.layers.set(FAR))
    return { root, hanging: [], own }
  }

  /** Clouds low down, and stars and beads higher up, each on its own thread. */
  private sky(i: number): Piece {
    const root = new Group(), hanging: Hanging[] = [], own: BufferGeometry[] = [], { clouds, threads } = this.look
    const rnd = (n: number) => hash(i * 13 + n, 977, this.world.seed)
    const hang = (thing: Object3D, x: number, y: number, z: number, thread: string, top: number) => {
      const swing = new Group(), string = new CylinderGeometry(0.05, 0.05, 60, 5).translate(0, 30, 0), far = isFar(z)
      own.push(string)
      swing.position.set(x, y + 60, z)
      thing.position.y = -60
      const line = new Mesh(string, hard(thread, 0.9)); line.position.y = -60 + top; line.frustumCulled = false
      if (far) line.scale.set(1.3, 1, 1.3)
      swing.add(thing, line); root.add(swing)
      if (far) everything(swing, o => o.layers.set(FAR))
      hanging.push({ swing, phase: rnd(20) * TAU })
    }
    if (rnd(1) < 8 / clouds.every) {
      const cloud = prop(clouds.name, clouds.color), k = clouds.size * (0.7 + 0.6 * rnd(2)), z = rnd(3) < 0.45 ? -8 : -24 - rnd(4) * 14
      cloud.scale.setScalar(k * (isFar(z) ? 1.5 : 1))
      hang(cloud, i * 8 + rnd(5) * 8, 15 + rnd(6) * 16 + (isFar(z) ? 6 : 0), z, '#f4ecd8', 1)
    }
    const count = 1 + Math.floor(rnd(7) * 2.4)
    for (let n = 0; n < count; n++) {
      const r = (k: number) => rnd(30 + n * 10 + k), z = r(1) < 0.3 ? -7 - r(2) * 6 : -24 - r(2) * 24, y = 27 + r(3) * 46, size = (0.45 + r(4) * 0.75) * (isFar(z) ? 1.5 : 1)
      const tint = threads[Math.floor(r(5) * threads.length)]!, g = r(6) < 0.6 ? star(size) : ball(size * 0.55, 16)
      own.push(g)
      const mesh = new Mesh(g, r(6) < 0.6 ? hard('#c9d3dc', 0.32, 0.75) : hard(tint, 0.3)); mesh.frustumCulled = false
      mesh.rotation.y = r(7) * 1.2 - 0.6
      const holder = new Group(); holder.add(mesh)
      hang(holder, i * 8 + r(8) * 8, y, z, '#d9d2c0', size * 0.5)
    }
    return { root, hanging, own }
  }

  private pad(pad: Pad): Piece {
    const root = new Group(), width = pad.half * 2, own: Piece['own'] = [], tint = this.look.threads[Math.abs(pad.index) % this.look.threads.length]!
    root.position.set(pad.x, pad.y, 0)
    const map = this.marks.clone(); map.repeat = new Vector2(width / 12, 1)
    const front = craft(new MeshStandardMaterial({ map, roughness: 0.5 })), box = new RoundedBoxGeometry(width, SLAB, 4.4, 3, 0.1).translate(0, -SLAB / 2, 0)
    own.push(box, front, map)
    const slab = new Mesh(box, [this.wood, this.wood, this.wood, this.wood, front, this.wood])
    slab.castShadow = slab.receiveShadow = true
    root.add(slab)
    // The button in the middle is what a bullseye aims for.
    this.button ??= new Maker().add(hard('#d8303f', 0.22), lathe([[0.84, 0], [0.84, 0.13], [0.76, 0.19], [0.62, 0.18], [0.5, 0.1], [0, 0.1]], 30), new CylinderGeometry(0.36, 0.36, 0.1, 26).rotateX(Math.PI / 2).translate(0, -SLAB / 2, 2.22))
      .add(cloth('felt', '#fff3dc'), hem(0.2, 0.12, 4, 0.2, 0.05, true), new CylinderGeometry(0.15, 0.15, 0.1, 18).rotateX(Math.PI / 2).translate(0, -SLAB / 2, 2.25)).build()
    root.add(this.button.clone())
    if (this.world.planet.id === 'jupiter') {
      const line = new CylinderGeometry(0.07, 0.07, 90, 6).translate(0, 45, 0)
      own.push(line)
      for (const side of [-1, 1]) for (const z of [-1.7, 1.7]) {
        if (z > 0) continue // the near threads would cross in front of the rocket
        const thread = new Mesh(line, hard(tint, 0.9)); thread.position.set(side * (pad.half - 0.5), 0, z); thread.castShadow = true; thread.frustumCulled = false
        const knot = new Mesh(ball(0.24, 12), hard(tint, 0.9)); knot.position.copy(thread.position); own.push(knot.geometry)
        root.add(thread, knot)
      }
    } else for (const s of supports(pad.half)) {
      this.reel ??= {
        wood: new Maker().add(cloth('wood', '#d9a66a', 1), lathe([[0, 0], [0.98, 0], [1, 0.06], [1, 0.24], [0.94, 0.3], [0.62, 0.42]], 30), lathe([[0.62, 1.58], [0.94, 1.7], [1, 1.76], [1, 1.94], [0.98, 2], [0, 2]], 30)).build(),
        thread: lathe([[0.62, 0.4], [0.8, 0.44], [0.84, 0.7], [0.82, 1], [0.85, 1.3], [0.8, 1.56], [0.62, 1.6]], 30),
      }
      const floor = ground(pad.x + s) - pad.y
      for (let y = -SLAB - 2, n = 0; y > floor - 2; y -= 2, n++) {
        const wood = this.reel.wood.clone(), spool = new Mesh(this.reel.thread, cloth('cord', this.look.threads[(Math.abs(pad.index) + n + (s > 0 ? 1 : 0)) % this.look.threads.length]!, 1))
        spool.castShadow = spool.receiveShadow = true; spool.frustumCulled = false
        wood.add(spool); wood.position.set(s + 0.06 * (hash(pad.index, n, 8) - 0.5), y, 0); wood.rotation.y = hash(pad.index, n, 9) * TAU
        root.add(wood)
      }
    }
    return { root, hanging: [], own }
  }

  dispose() {
    for (const piece of this.pieces.values()) for (const g of piece.own) g.dispose()
    this.pieces.clear(); this.root.clear(); this.marks.dispose()
    for (const m of [...this.sheets, ...this.threads, this.wood]) m?.dispose()
  }
}
