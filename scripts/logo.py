"""The logo: stuffed felt letters sewn to a cream backing, with the rocket's window for the O.
blender -b --factory-startup --python-exit-code 1 -P scripts/logo.py -- <Grandstander 700 as a .ttf> [width] -> brand/logo.png
docs/artwork.md says how to make the .ttf from the npm package."""
import math
import sys
from pathlib import Path

import bpy
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parent.parent
args = sys.argv[sys.argv.index('--') + 1:]
WIDTH = int(args[1]) if len(args) > 1 else 1200
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
font = bpy.data.fonts.load(args[0])


def rgb(h):
    return [((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5))]


def felt(color, tile=0.55, kind='felt', bump=1.0):
    m = bpy.data.materials.new(kind + color)
    m.use_nodes = True
    n, l = m.node_tree.nodes, m.node_tree.links
    b = n['Principled BSDF']
    b.inputs['Roughness'].default_value = 1
    b.inputs['Sheen Weight'].default_value = 0.35
    b.inputs['Sheen Roughness'].default_value = 0.5
    b.inputs['Specular IOR Level'].default_value = 0.1
    at, scale = n.new('ShaderNodeTexCoord'), n.new('ShaderNodeMapping')
    scale.inputs['Scale'].default_value = (tile,) * 3
    l.new(at.outputs['Object'], scale.inputs['Vector'])

    def image(suffix):
        i = n.new('ShaderNodeTexImage')
        i.image = bpy.data.images.load(str(ROOT / f'public/assets/textures/{kind}{suffix}.webp'), check_existing=True)
        if suffix:
            i.image.colorspace_settings.name = 'Non-Color'
        i.projection, i.projection_blend = 'BOX', 0.3
        l.new(scale.outputs['Vector'], i.inputs['Vector'])
        return i
    mix = n.new('ShaderNodeMix'); mix.data_type, mix.blend_type = 'RGBA', 'MULTIPLY'
    mix.inputs[0].default_value = 1
    mix.inputs[6].default_value = (*rgb(color), 1)
    l.new(image('').outputs['Color'], mix.inputs[7]); l.new(mix.outputs[2], b.inputs['Base Color'])
    fuzz, rough = n.new('ShaderNodeTexNoise'), n.new('ShaderNodeBump')
    fuzz.inputs['Scale'].default_value, fuzz.inputs['Detail'].default_value = 38, 6
    rough.inputs['Strength'].default_value, rough.inputs['Distance'].default_value = 0.35 * bump, 0.03
    l.new(at.outputs['Object'], fuzz.inputs['Vector']); l.new(fuzz.outputs['Fac'], rough.inputs['Height']); l.new(rough.outputs['Normal'], b.inputs['Normal'])
    return m


def shiny(color, rough=0.25):
    m = bpy.data.materials.new('shiny' + color); m.use_nodes = True
    b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*rgb(color), 1); b.inputs['Roughness'].default_value = rough
    return m


E = [(0, 0), (1.5, 0.02), (1.53, 0.56), (0.63, 0.55), (0.63, 0.79), (1.3, 0.81), (1.28, 1.27), (0.63, 1.26), (0.63, 1.5), (1.48, 1.51), (1.45, 2.06), (0.02, 2.03)]
BEHIND_E = [E[0], E[1], E[2], (1.34, 1.04), *E[9:]]


def text(body, size, offset=0.0, depth=0.0, bevel=0.0, spin=0.0, at=(0, 0, 0), material=None, spacing=1.0):
    if body == 'E':  # the font's E breaks up when it is made thinner, so this one is cut by hand
        d = bpy.data.curves.new(body, 'CURVE'); d.dimensions, d.fill_mode = '2D', 'BOTH'
        shape = BEHIND_E if offset > 0 else E
        s = d.splines.new('POLY'); s.points.add(len(shape) - 1); s.use_cyclic_u = True
        for p, (x, y) in zip(s.points, shape):
            p.co = ((x - 0.74) * size * 0.29, y * size * 0.29, 0, 1)
    else:
        d = bpy.data.curves.new(body, 'FONT')
        d.body, d.font, d.size, d.align_x, d.space_character = body, font, size, 'CENTER', spacing
    d.offset, d.extrude, d.bevel_depth, d.bevel_resolution, d.resolution_u = offset, depth, bevel, 6, 24
    o = bpy.data.objects.new(body, d); scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(spin, 4, 'Z')
    if material:
        d.materials.append(material)
    return o


thread = None
bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1)
BALL = bpy.context.object.data
BALL.shade_smooth()
bpy.data.objects.remove(bpy.context.object)


def ball(at, scale, material, turn=0.0):
    o = bpy.data.objects.new('ball', BALL)
    o.location, o.scale, o.rotation_euler = at, scale, (0, 0, turn)
    scene.collection.objects.link(o)
    if not BALL.materials:
        BALL.materials.append(None)
    o.material_slots[0].link = 'OBJECT'; o.material_slots[0].material = material


def stitches(points, z, long, gap, thick, closed=True):
    """Running stitches along a line of points."""
    pts = points + ([points[0]] if closed else [])
    lengths = [(b - a).length for a, b in zip(pts, pts[1:])]
    total = sum(lengths); count = max(3, round(total / (long + gap)))
    for s in ((i + 0.5) * total / count for i in range(count)):
        for (a, b), k in zip(zip(pts, pts[1:]), lengths):
            if s <= k:
                break
            s -= k
        p, way = a.lerp(b, s / max(k, 1e-6)), (b - a)
        ball((p.x, p.y, z), (long / 2, thick, thick * 0.9), thread, math.atan2(way.y, way.x))


def outline(o):
    """The outside line of a letter, as points in the scene. The holes are left plain."""
    bpy.context.view_layer.update()
    mesh = o.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
    edges = {}
    for poly in mesh.polygons:
        for k in poly.edge_keys:
            edges[k] = edges.get(k, 0) + 1
    near = {}
    for a, b in (k for k, n in edges.items() if n == 1):
        near.setdefault(a, []).append(b); near.setdefault(b, []).append(a)
    loops, seen = [], set()
    for start in near:
        if start in seen:
            continue
        loop, at = [], start
        while at is not None and at not in seen:
            seen.add(at); loop.append(o.matrix_world @ mesh.vertices[at].co)
            at = next((v for v in near[at] if v not in seen), None)
        loops.append(loop)
    size = lambda loop: (max(p.x for p in loop) - min(p.x for p in loop)) * (max(p.y for p in loop) - min(p.y for p in loop))
    return max(loops, key=size)


PINK, CREAM, GOLD, TEAL, ORANGE, NAVY = '#f0316f', '#fff0d2', '#ffb81c', '#27a99c', '#ff6b2c', '#141c3c'
thread = felt('#fffaf0', 2, bump=0.4)
backing, ring, dark, white = felt('#fffaf0', 0.5, bump=0.6), felt(GOLD, 0.8), felt(NAVY, 0.8), felt('#ffffff', 2, bump=0.4)


def letter(char, size, x, y, spin, color):
    at = Vector((x, y, 0))
    text(char, size, 0.14, 0.05, 0.07, spin, at + Vector((0, 0, -0.16)), backing)
    text(char, size, -0.045, 0.07, 0.1, spin, at + Vector((0, 0, 0.12)), felt(color))
    line = text(char, size, -0.05, 0, 0, spin, at)
    points = outline(line); bpy.data.objects.remove(line)
    stitches(points, 0.3, 0.14, 0.1, 0.024)


for char, x, y, spin, color in (('R', -4.62, 1.42, 0.09, PINK), ('O', -2.82, 1.6, -0.05, GOLD), ('C', -0.98, 1.7, 0.05, TEAL), ('K', 0.86, 1.7, -0.04, ORANGE), ('E', 2.66, 1.6, 0.05, PINK), ('T', 4.3, 1.42, -0.08, GOLD)):
    letter(char, 2.9, x, y, spin, color)
letter('H', 3.5, -2.72, -1.2, 0.05, TEAL)
letter('P', 3.5, 2.72, -1.2, -0.05, ORANGE)


def torus(r, thick, z, material, x=0.0, y=0.0):
    bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=thick, major_segments=96, minor_segments=28, location=(x, y, z))
    bpy.context.object.data.materials.append(material); bpy.ops.object.shade_smooth()


def disc(r, z, deep, material, x=0.0, y=0.0, sx=1.0, sy=1.0):
    ball((x, y, z), (r * sx, r * sy, deep), material)


# The rocket's window is the O.
CY = -0.06
bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=1.56, depth=0.18, location=(0, CY, -0.14))
o = bpy.context.object; o.data.materials.append(backing)
b = o.modifiers.new('soft', 'BEVEL'); b.width, b.segments = 0.08, 6; bpy.ops.object.shade_smooth()
disc(1.2, 0.0, 0.16, dark, 0, CY)
torus(1.12, 0.27, 0.13, ring, 0, CY)
for i in range(22):
    a = i / 22 * math.tau
    ball((math.cos(a) * 1.12, CY + math.sin(a) * 1.12, 0.395), (0.13, 0.028, 0.026), thread, a)
for s in (-1, 1):
    disc(0.27, 0.16, 0.13, white, s * 0.36, CY + 0.02, 0.86, 1.3)
    disc(0.125, 0.27, 0.06, shiny('#0a0f22'), s * 0.33, CY - 0.02, 1, 1.25)
    disc(0.035, 0.325, 0.02, shiny('#ffffff'), s * 0.33 + 0.045, CY + 0.06)

# The rest of the name, on a strip of felt.
strip = [(-5.1, -1.5), (5.1, -1.5), (4.72, -1.98), (5.1, -2.46), (-5.1, -2.46), (-4.72, -1.98)]


def flat(points, z, depth, soft, material):
    d = bpy.data.curves.new('strip', 'CURVE'); d.dimensions, d.fill_mode = '2D', 'BOTH'
    s = d.splines.new('POLY'); s.points.add(len(points) - 1); s.use_cyclic_u = True
    for p, (x, y) in zip(s.points, points):
        p.co = (x, y, 0, 1)
    d.extrude, d.bevel_depth, d.bevel_resolution = depth, soft, 5
    d.materials.append(material)
    o = bpy.data.objects.new('strip', d); o.location.z = z; scene.collection.objects.link(o)


flat(strip, 0.5, 0.03, 0.05, felt(PINK))
stitches([Vector((x, y, 0)) for x, y in ((-4.7, -1.6), (4.7, -1.6))], 0.58, 0.15, 0.1, 0.022, False)
stitches([Vector((x, y, 0)) for x, y in ((-4.7, -2.36), (4.7, -2.36))], 0.58, 0.15, 0.1, 0.022, False)
text('A LITTLE LANDER JOURNEY', 0.69, 0.0, 0.02, 0.014, 0, (0, -2.2, 0.62), felt('#fff6e4', 2, bump=0.4), 1.06)

# One warm lamp, up and to the left, and a cool one to fill the shadows.
for kind, place, size, power, color in (('AREA', (-7, 9, 13), 5, 4300, '#ffe9c8'), ('AREA', (9, -3, 12), 9, 900, '#a9c4ff'), ('AREA', (0, -10, 7), 8, 380, '#ffc0d0')):
    light = bpy.data.lights.new('lamp', kind); light.size, light.energy, light.color = size, power, rgb(color)
    o = bpy.data.objects.new('lamp', light); o.location = place; scene.collection.objects.link(o)
    o.rotation_euler = (Vector((0, -0.4, 0)) - o.location).to_track_quat('-Z', 'Y').to_euler()
scene.world = bpy.data.worlds.new('room'); scene.world.use_nodes = True
scene.world.node_tree.nodes['Background'].inputs[0].default_value = (0.32, 0.34, 0.45, 1); scene.world.node_tree.nodes['Background'].inputs[1].default_value = 0.6
cam = bpy.data.cameras.new('camera'); cam.type, cam.ortho_scale = 'ORTHO', 11.3
o = bpy.data.objects.new('camera', cam); o.location = (-0.06, 0.72, 20); scene.collection.objects.link(o); scene.camera = o

scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
prefs.compute_device_type = 'METAL'; prefs.get_devices()
for d in prefs.devices:
    d.use = d.type == 'METAL'
scene.cycles.device, scene.cycles.samples, scene.cycles.use_denoising = 'GPU', 128 if WIDTH > 800 else 24, True
scene.render.film_transparent = True
scene.view_settings.view_transform = 'Standard'
scene.render.resolution_x, scene.render.resolution_y = WIDTH, WIDTH * 3 // 5
scene.render.image_settings.file_format, scene.render.image_settings.color_mode = 'PNG', 'RGBA'
scene.render.filepath = str(ROOT / 'brand/logo.png')
bpy.ops.render.render(write_still=True)
