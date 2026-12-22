import { CylinderGeometry, Group, Mesh, SphereGeometry, TextureLoader, MeshStandardMaterial, SRGBColorSpace } from 'three'
import type { LoadingManager, Object3D } from 'three'
import { hash } from '../sim/Noise.ts'
import { PLANETS } from '../sim/World.ts'
import { craft } from './Fabric.ts'
import { FAR } from './Land.ts'
import { ball, hard, star } from './Props.ts'

/** Metres between planets, and how far back the ones beside you hang. */
const APART = 14.5
const BACK = 9

/** The title: four planets on threads in a dark room, with the rocket standing on one. */
export class Globes {
  readonly root = new Group()
  /** Where the rocket stands. */
  readonly perch = new Group()
  private balls: Group[] = []
  private hanging: { swing: Group; phase: number }[] = []
  private at = 0
  private speed = 0

  constructor(manager: LoadingManager) {
    const loader = new TextureLoader(manager), folder = `${import.meta.env.BASE_URL}assets/textures/globe_`, shape = new SphereGeometry(5, 192, 96)
    for (const { id } of PLANETS) {
      const map = loader.load(`${folder}${id}.webp`), normalMap = loader.load(`${folder}${id}_n.webp`), displacementMap = loader.load(`${folder}${id}_h.webp`)
      map.colorSpace = SRGBColorSpace; map.anisotropy = normalMap.anisotropy = 8
      const material = new MeshStandardMaterial({ map, normalMap, displacementMap, displacementScale: 0.34, roughness: 0.96 })
      if (id === 'venus') { material.emissive.set('#ffffff'); material.emissiveMap = loader.load(`${folder}venus_e.webp`); material.emissiveMap.colorSpace = SRGBColorSpace; material.emissiveIntensity = 1.05 }
      const globe = new Mesh(shape, craft(material, 0.35)); globe.castShadow = globe.receiveShadow = true
      const group = new Group(), thread = new Mesh(new CylinderGeometry(0.035, 0.035, 40, 6).translate(0, 25, -1), hard('#e9dfc8', 0.9)); thread.frustumCulled = false
      group.add(globe, thread); this.balls.push(group); this.root.add(group)
    }
    this.root.add(this.perch)
    const tints = ['#d8433c', '#f0b63a', '#3f7fae', '#f1ead6', '#9a5fb5']
    for (let i = 0; i < 74; i++) {
      const r = (n: number) => hash(i, n, 42), far = i % 9 !== 0, z = far ? -22 - r(1) * 60 : -4 - r(1) * 9, spread = (60 - z) * 0.62, size = (0.35 + r(2) * 0.7) * (far ? 1.7 : 0.8)
      const swing = new Group(), top = 60, x = (r(3) - 0.5) * 2 * spread, y = (r(4) - 0.42) * spread * 1.35
      if (!far && Math.abs(x) < 7) continue
      const thing: Object3D = r(5) < 0.62 ? new Mesh(star(size), hard('#c9d3dc', 0.32, 0.75, 0)) : new Mesh(ball(size * 0.5, 16), hard(tints[Math.floor(r(6) * 5)]!, 0.3))
      const line = new Mesh(new CylinderGeometry(far ? 0.045 : 0.03, far ? 0.045 : 0.03, top, 5).translate(0, top / 2, 0), hard('#8f8a7c', 0.9)); line.frustumCulled = false
      thing.rotation.y = (r(7) - 0.5) * 1.4; thing.position.y = -top; line.position.y = -top + size * 0.4
      swing.position.set(x, y + top, z); swing.add(thing, line)
      if (far) for (const o of [thing, line]) o.layers.set(FAR)
      this.root.add(swing); this.hanging.push({ swing, phase: r(8) * 6 })
    }
  }
  /** Jumps straight to a planet. */
  jump(index: number) { this.at = index; this.speed = 0 }
  update(index: number, time: number, dt: number, calm: boolean) {
    const n = PLANETS.length
    // The shortest way round, with a little swing at the end.
    let gap = ((index - this.at) % n + n) % n; if (gap > n / 2) gap -= n
    if (calm) { this.at = index; this.speed = 0 } else { this.speed += (gap * 95 - this.speed * 13) * dt; this.at += this.speed * dt }
    this.balls.forEach((g, i) => {
      let d = ((i - this.at) % n + n) % n; if (d > n / 2) d -= n
      const away = Math.min(1, Math.abs(d))
      g.position.set(d * APART, away * 0.6 + (calm ? 0 : 0.06 * Math.sin(time * 0.8 + i * 2)) * away, -away * BACK - Math.max(0, Math.abs(d) - 1) * 14)
      g.rotation.z = -this.speed * 0.02
      g.visible = Math.abs(d) < 1.95
      g.children[0]!.rotation.y = i * 1.7 + (calm ? 0 : time * 0.07)
    })
    this.perch.position.set(0, 4.96, 0); this.perch.rotation.z = -this.speed * 0.045
    if (!calm) for (const h of this.hanging) h.swing.rotation.z = 0.012 * Math.sin(time * 0.6 + h.phase)
  }
}
