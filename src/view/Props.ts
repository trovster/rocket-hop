import { BufferAttribute, BufferGeometry, CapsuleGeometry, CatmullRomCurve3, Color, ConeGeometry, CylinderGeometry, ExtrudeGeometry, Group, IcosahedronGeometry, LatheGeometry, Mesh, Shape, SphereGeometry, TorusGeometry, TubeGeometry, Vector2, Vector3 } from 'three'
import type { Material } from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { fabric, plain } from './Fabric.ts'
import type { Kind } from './Fabric.ts'
import type { PropName } from './Look.ts'

const TAU = Math.PI * 2
/** Repeatable wobble for a position: a few sines, so the same thing is always the same shape. */
const wobble = (x: number, y: number, z: number, f: number) => Math.sin(x * f + 1.3 * Math.sin(y * f * 0.7)) * Math.sin(y * f * 1.1 + 2) * Math.sin(z * f * 0.9 + 1.7 * Math.sin(x * f * 0.6))

/** Pushes a shape in and out, so it looks stuffed instead of machined. */
export function stuff(g: BufferGeometry, amount: number, f: number, shag = 0) {
  const p = g.getAttribute('position'), n = g.getAttribute('normal')
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i), d = amount * wobble(x, y, z, f) + shag * wobble(x + 9, y, z, f * 7.3)
    p.setXYZ(i, x + n.getX(i) * d, y + n.getY(i) * d, z + n.getZ(i) * d)
  }
  g.computeVertexNormals()
  return g
}
export const ball = (r: number, detail = 28) => new SphereGeometry(r, detail, Math.round(detail * 0.7))
/** A shape cut from thick felt. Its texture is in metres. */
export function cut(points: [number, number][] | Shape, thick: number, soft = 0.07) {
  const shape = points instanceof Shape ? points : new Shape(points.map(p => new Vector2(...p)))
  return new ExtrudeGeometry(shape, { depth: Math.max(0.01, thick - soft * 2), bevelThickness: soft, bevelSize: soft * 0.8, bevelSegments: 3, curveSegments: 14 }).translate(0, 0, soft - thick / 2)
}
export const lathe = (points: [number, number][], around = 28) => new LatheGeometry(points.map(p => new Vector2(...p)), around)
export function cord(points: [number, number, number][], r: number, closed = false, steps = points.length * 8) {
  return new TubeGeometry(new CatmullRomCurve3(points.map(p => new Vector3(...p)), closed), steps, r, 7, closed)
}
/** A ring of stitches round a circle that lies flat, each standing up like blanket stitch or lying along it. */
export function hem(r: number, y: number, count: number, length: number, thick: number, lie = false, tilt = 0) {
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const g = new CapsuleGeometry(thick, length, 2, 5)
    if (lie) g.rotateZ(Math.PI / 2); else g.rotateX(tilt)
    return g.translate(0, y, r).rotateY((i / count) * TAU)
  }))!
}

const cache = new Map<string, Material>()
export function cloth(kind: Kind, color: string, tile = 1, glow = 0) {
  const key = `${kind}${color}${tile}${glow}`
  if (!cache.has(key)) cache.set(key, fabric(kind, color, { tile, ...(glow ? { emissive: new Color(color), emissiveIntensity: glow } : {}) }))
  return cache.get(key)!
}
export function hard(color: string, roughness = 0.35, metalness = 0, glow = 0) {
  const key = `${color}${roughness}${metalness}${glow}`
  if (!cache.has(key)) cache.set(key, plain(color, { roughness, metalness, ...(glow ? { emissive: new Color(color), emissiveIntensity: glow } : {}) }))
  return cache.get(key)!
}

/** Collects shapes by material, so a whole prop takes only a few draw calls. */
export class Maker {
  private parts = new Map<Material, BufferGeometry[]>()
  add(material: Material, ...shapes: BufferGeometry[]) {
    const list = this.parts.get(material) ?? []
    for (const s of shapes) {
      const g = s.index ? s.toNonIndexed() : s
      for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(name)) g.deleteAttribute(name)
      if (!g.getAttribute('uv')) g.setAttribute('uv', new BufferAttribute(new Float32Array(g.getAttribute('position').count * 2), 2))
      list.push(g)
    }
    this.parts.set(material, list)
    return this
  }
  build(shadow = true) {
    const group = new Group()
    for (const [material, shapes] of this.parts) {
      const mesh = new Mesh(mergeGeometries(shapes)!, material)
      mesh.castShadow = mesh.receiveShadow = shadow
      mesh.frustumCulled = false
      group.add(mesh)
    }
    return group
  }
}

const pompom = (r: number, x: number, y: number, z = 0) => stuff(new IcosahedronGeometry(r, 14), r * 0.05, 3 / r, r * 0.075).translate(x, y, z)
const trunk = (r: number, h: number) => new CylinderGeometry(r * 0.85, r, h, 12).translate(0, h / 2, 0)
/** Felt with its hem cut in zigzags. */
function skirt(r: number, h: number, y: number) {
  const g = new ConeGeometry(r, h, 36, 5), p = g.getAttribute('position')
  for (let i = 0; i < p.count; i++) if (p.getY(i) < -h / 2 + 0.01) p.setY(i, p.getY(i) + (Math.round((Math.atan2(p.getX(i), p.getZ(i)) / TAU) * 36) % 2 ? 0.34 : 0))
  g.computeVertexNormals()
  return g.translate(0, y + h / 2, 0)
}
function spiral(turns: number, r: number, cordR: number) {
  const points: [number, number, number][] = []
  for (let i = 0; i <= turns * 12; i++) { const t = i / 12, d = 0.12 + (r - cordR) * (t / turns); points.push([Math.cos(t * TAU) * d, Math.sin(t * TAU) * d, 0.12 * (1 - t / turns)]) }
  return cord(points, cordR, false, turns * 44)
}
/** A closed loop of stitches along a wavy line round something, seen from the front. */
function seam(points: [number, number, number][], every: number, thick: number) {
  const curve = new CatmullRomCurve3(points.map(p => new Vector3(...p))), count = Math.max(2, Math.floor(curve.getLength() / every))
  return mergeGeometries(Array.from({ length: count }, (_, i) => {
    const at = curve.getPointAt((i + 0.5) / count), way = curve.getTangentAt((i + 0.5) / count)
    return new CapsuleGeometry(thick, every * 0.5, 2, 5).rotateZ(Math.atan2(way.y, way.x) - Math.PI / 2).translate(at.x, at.y, at.z)
  }))!
}

const MAKE: Record<PropName, () => Group> = {
  tree_pom: () => new Maker().add(cloth('wood', '#b98650', 1), trunk(0.24, 2.4))
    .add(cloth('felt', '#5f9a35', 3), pompom(1.55, 0, 3.4)).build(),
  tree_fir: () => new Maker().add(cloth('wood', '#a87645', 1), trunk(0.26, 1.3))
    .add(cloth('felt', '#2f6b45', 3), skirt(1.75, 2.5, 0.9), skirt(1.4, 2.3, 2.2), skirt(1, 2.1, 3.5)).build(),
  bush: () => new Maker().add(cloth('felt', '#c9a227', 2), pompom(0.72, -0.5, 0.55)).add(cloth('felt', '#a5c43a', 2), pompom(0.58, 0.55, 0.45, 0.25)).build(),
  toadstool: () => {
    const cap = stuff(new SphereGeometry(1, 30, 14, 0, TAU, 0, Math.PI * 0.55).scale(1, 0.85, 1), 0.03, 3).translate(0, 1.1, 0)
    const spots = [[0, 0.62, 0.33], [-0.55, 0.42, 0.3], [0.6, 0.35, 0.28], [0.2, 0.16, 0.2], [-0.2, 0.92, 0.18]].map(([x, y, r]) => {
      const z = Math.sqrt(Math.max(0, 1 - x! * x! - y! * y!))
      return ball(r!, 14).scale(1, 1, 0.3).lookAt(new Vector3(x, y, z)).translate(x! * 0.98, 1.1 + y! * 0.85, z * 0.98)
    })
    return new Maker().add(cloth('felt', '#d8402f', 2), cap).add(cloth('felt', '#fbf1da', 2), ...spots, lathe([[0.42, 0], [0.32, 0.5], [0.36, 1.2]], 18)).build()
  },
  mesa: () => {
    const slab = (w: number, h: number, y: number, x: number) => stuff(new CylinderGeometry(w * 0.46, w * 0.5, h, 34, 6).scale(1, 1, 0.62), 0.16, 1.1).translate(x, y + h / 2, 0)
    const ring = (w: number, y: number, x: number) => mergeGeometries(Array.from({ length: Math.round(w * 2.2) }, (_, i, ) => {
      const a = (i / Math.round(w * 2.2)) * Math.PI
      return new CapsuleGeometry(0.07, 0.36, 2, 5).translate(x + Math.cos(a) * w * 0.49, y, Math.sin(a) * w * 0.49 * 0.62 + 0.09)
    }))!
    return new Maker().add(cloth('hessian', '#c4602f', 3), slab(8.6, 2.2, 0, 0)).add(cloth('suede', '#e08a4a', 2), slab(6.8, 1.9, 2.1, 0.5))
      .add(cloth('hessian', '#9e4326', 3), slab(4.8, 1.7, 3.9, 0.1)).add(cloth('felt', '#fff0d2'), ring(8.3, 2.15, 0), ring(6.5, 3.95, 0.5)).build()
  },
  boulder: () => new Maker().add(cloth('suede', '#b85a30', 2), stuff(ball(1.25).scale(1, 0.72, 0.8), 0.13, 1.7).translate(0, 0.75, 0))
    .add(cloth('felt', '#ffe9c8'), seam([[-1, 0.5, 0.62], [-0.5, 1, 0.86], [0.2, 1.05, 0.95], [0.9, 0.62, 0.72]], 0.3, 0.045)).build(),
  cactus: () => {
    const lobe = (r: number, h: number, x: number, y: number) => { const g = new SphereGeometry(r, 40, 20).scale(1, h, 1), p = g.getAttribute('position'); for (let i = 0; i < p.count; i++) { const k = 1 + 0.09 * Math.cos(Math.atan2(p.getZ(i), p.getX(i)) * 8); p.setX(i, p.getX(i) * k); p.setZ(i, p.getZ(i) * k) } g.computeVertexNormals(); return g.translate(x, y, 0) }
    const maker = new Maker().add(cloth('felt', '#d9808a', 2), lobe(0.8, 1.75, 0, 1.3), lobe(0.42, 1.5, 1, 1.75), lobe(0.36, 1.4, -0.95, 1.45))
    const pins: [number, number, number, string][] = [[0, 2.7, 0, '#f6f1e4'], [0.35, 2.4, 0.9, '#f0b63a'], [-0.4, 2.2, 0.75, '#37a39a'], [1.05, 2.5, 0.2, '#f6f1e4'], [-1.2, 2.05, 0.3, '#f0b63a']]
    for (const [x, y, lean, color] of pins) maker.add(hard('#d8dadd', 0.25, 0.9), new CylinderGeometry(0.03, 0.03, 0.7, 6).translate(0, 0.35, 0).rotateZ(-lean * Math.sign(x || 1) * 0.6).translate(x, y, 0.3)).add(hard(color, 0.2), ball(0.12, 12).translate(x + Math.sin(lean * 0.6) * 0.7 * Math.sign(x || 1), y + Math.cos(lean * 0.6) * 0.7, 0.3))
    return maker.build()
  },
  wool: () => {
    const yarn = (r: number, x: number, y: number, z: number, turn: number) => stuff(ball(r, 34), r * 0.03, 2 / r).rotateX(turn).rotateZ(turn * 1.7).translate(x, y, z)
    return new Maker().add(cloth('cord', '#e9b45c', 1.4), yarn(1.7, -1.6, 0.6, 0, 0.5), yarn(1, 3.1, 0.1, 0.7, 2))
      .add(cloth('cord', '#fbeed2', 1.4), yarn(1.95, 1.1, 1, -0.5, 1.2), yarn(1.05, -3.3, 0, 0.5, 2.6)).add(cloth('cord', '#c4573a', 1.4), yarn(1.1, -0.2, -0.2, 1.4, 0.2)).build()
  },
  swirl: () => new Maker().add(cloth('cord', '#c1452f', 3), spiral(4, 3, 0.32)).add(cloth('cord', '#fbe9c4', 3), spiral(4, 3, 0.2).rotateZ(Math.PI).translate(0, 0, 0.14)).build(),
  volcano: () => {
    const cone = stuff(new CylinderGeometry(1.35, 4.8, 6.4, 40, 14, true).scale(1, 1, 0.7), 0.24, 0.9).translate(0, 3.2, 0)
    const run = (x: number, w: number) => cord([[x * 0.24, 6.4, 1.05], [x * 0.5 + w, 4.6, 1.75], [x * 0.75 - w, 2.6, 2.5], [x, 0.2, 3.35]], 0.09)
    return new Maker().add(cloth('felt', '#30272f', 3), cone).add(hard('#ff5512', 0.6, 0, 1.1), run(-2.6, 0.3), run(-0.3, -0.35), run(2.3, 0.25), stuff(ball(1.3, 20).scale(1, 0.35, 0.7), 0.1, 3).translate(0, 6.3, 0)).build()
  },
  spire: () => {
    const shards: [number, number][][] = [[[-1.9, 0], [-1.5, 4.4], [-1, 5.6], [-0.7, 3.4], [-0.3, 0]], [[-0.8, 0], [-0.5, 5.4], [0.25, 8], [0.7, 4.8], [1, 0]], [[0.5, 0], [0.9, 3.4], [1.6, 4.9], [1.7, 2.4], [2, 0]]]
    const maker = new Maker()
    shards.forEach((s, i) => {
      maker.add(cloth('felt', ['#3c2c3c', '#2a2229', '#3c2c3c'][i]!, 0.5), cut(s, 0.7).translate(0, 0, i === 1 ? -0.4 : 0.2))
      maker.add(hard('#ff7a26', 0.6, 0, 2.2), seam(s.map(([x, y]) => { const c = (s[0]![0] + s[4]![0]) / 2; return [c + (x - c) * 0.72, y * 0.93 + 0.1, i === 1 ? -0.02 : 0.58] }), 0.5, 0.05))
    })
    return maker.build()
  },
  rosette: () => {
    const petals = [[1.05, 0], [0.78, 0.16], [0.5, 0.3]].flatMap(([r, z], ring) => Array.from({ length: 7 - ring }, (_, i) => ball(r! * 0.5, 14).scale(1, 1, 0.4).translate(0, r!, z!).rotateZ((i / (7 - ring)) * TAU + ring)))
    return new Maker().add(cloth('suede', '#a8467c', 2), ...petals.map(p => p.translate(0, 2.8, 0))).add(hard('#ffc04a', 0.3), ball(0.34, 14).translate(0, 2.8, 0.5))
      .add(hard('#5c4a55', 0.4, 0.5), cord([[0, 0, 0], [0.12, 1, 0], [-0.08, 2, 0], [0, 2.6, 0]], 0.06)).build()
  },
  cloud: () => {
    const puffs: [number, number, number, number][] = [[1.5, 0, 0.2, 0], [1.15, -1.6, -0.2, 0.2], [1.2, 1.55, -0.15, 0.1], [0.8, -2.7, -0.45, 0], [0.85, 2.7, -0.4, 0], [0.9, 0.7, -0.5, 0.7]]
    return new Maker().add(cloth('felt', '#fffaf0', 2), ...puffs.map(([r, x, y, z]) => stuff(new IcosahedronGeometry(r, 9), r * 0.12, 2.4 / r, r * 0.03).translate(x, y, z))).build()
  },
}
const made = new Map<string, Group>()
/** A copy of a prop. Copies share their shapes. */
export function prop(name: PropName, tint?: string) {
  const key = name + (tint ?? '')
  if (!made.has(key)) {
    const group = MAKE[name]()
    if (tint) group.traverse(o => { if (o instanceof Mesh) o.material = cloth('felt', tint, 2) })
    made.set(key, group)
  }
  return made.get(key)!.clone()
}

/** A folded tin star, a wooden bead, or something from the kit, to hang on a thread. */
export function star(r: number) {
  const points: number[] = [], tip = (i: number, k: number) => { const a = (i / 10) * TAU + Math.PI / 2; return [Math.cos(a) * k, Math.sin(a) * k, 0] }
  for (let i = 0; i < 10; i++) for (const z of [0.28, -0.28]) {
    const a = tip(i, i % 2 ? r * 0.42 : r), b = tip(i + 1, i % 2 ? r : r * 0.42), c = [0, 0, z * r]
    points.push(...(z > 0 ? [...c, ...a, ...b] : [...c, ...b, ...a]))
  }
  const g = new BufferGeometry()
  g.setAttribute('position', new BufferAttribute(new Float32Array(points), 3))
  g.computeVertexNormals()
  return g
}
export { MAKE as PROPS, seam, spiral, TorusGeometry }
