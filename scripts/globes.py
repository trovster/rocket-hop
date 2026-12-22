"""The four planets on the title screen, painted as maps to wrap round a ball: public/assets/textures/globe_<planet>.webp (colour),
_n (normals), _h (how far each point is raised) and, for Venus, _e (glow).
Blender's Python has numpy:  blender -b --factory-startup --python-exit-code 1 -P scripts/globes.py -- [planet ...]"""
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'public/assets/textures'
W, H = 2048, 1024
TAU = 2 * np.pi
lon = ((np.arange(W) + 0.5) / W * 2 - 1) * np.pi
lat = (0.5 - (np.arange(H) + 0.5) / H) * np.pi
LON, LAT = np.meshgrid(lon, lat)
COS = np.cos(LAT)
P = np.stack([COS * np.cos(LON), COS * np.sin(LON), np.sin(LAT)], -1)  # every pixel, as a point on the ball
rng = np.random.default_rng(3)


def rgb(h):
    c = np.array([int(h[i:i + 2], 16) for i in (1, 3, 5)]) / 255
    return c


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def blur(a, r):
    fx, fy = np.fft.rfftfreq(W), np.fft.fftfreq(H)
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * r) ** 2 * (fx[None, :] ** 2 + fy[:, None] ** 2)), (H, W))


def waves(freq, count=9, seed=0):
    """Smooth lumps with no seam and no poles, from plane waves through the ball. About -1 to 1."""
    r = np.random.default_rng(seed)
    out = np.zeros((H, W))
    for _ in range(count):
        d = r.standard_normal(3)
        out += np.sin(P @ (d / np.linalg.norm(d)) * freq * r.uniform(0.6, 1.4) + r.uniform(0, TAU) + 1.2 * np.sin(P @ r.standard_normal(3) * freq * 0.4))
    return out / count ** 0.5


def load(name):
    """A fabric made by textures.py, as shading and as height rebuilt from it."""
    im = bpy.data.images.load(str(OUT / f'{name}.webp'))
    im.colorspace_settings.name = 'Non-Color'
    px = np.empty(im.size[0] * im.size[1] * 4, np.float32)
    im.pixels.foreach_get(px)
    return px.reshape(im.size[1], im.size[0], 4)[..., 0]


def wrap(tile, scale):
    """A fabric laid over the ball from three sides, so it never stretches."""
    n = tile.shape[0]

    def pick(u, v):
        x, y = (u * scale % 1) * n, (v * scale % 1) * n
        x0, y0 = x.astype(int), y.astype(int)
        fx, fy = x - x0, y - y0
        a = lambda i, j: tile[(y0 + j) % n, (x0 + i) % n]
        return (a(0, 0) * (1 - fx) + a(1, 0) * fx) * (1 - fy) + (a(0, 1) * (1 - fx) + a(1, 1) * fx) * fy
    w = np.abs(P) ** 10
    w /= w.sum(-1, keepdims=True)
    return pick(P[..., 1], P[..., 2]) * w[..., 0] + pick(P[..., 0], P[..., 2]) * w[..., 1] + pick(P[..., 0], P[..., 1]) * w[..., 2]


def on_ball(lo, la):
    lo, la = np.radians(lo), np.radians(la)
    return np.stack([np.cos(la) * np.cos(lo), np.cos(la) * np.sin(lo), np.sin(la)], -1)


class Planet:
    def __init__(self, name):
        self.name, self.colour, self.high, self.fine = name, np.ones((H, W, 3)), np.zeros((H, W)), np.zeros((H, W))
        self.glow = None

    def cover(self, mask, colour, shade, fine, lift, soft=2.2, shadow=0.5):
        """Lays a piece of fabric on top: a thick one has a rounded edge, and darkens what is beside it."""
        m = blur(mask.astype(float), soft)
        inside = smooth(0.42, 0.58, m)[..., None]
        self.colour *= (1 - shadow * smooth(0, 0.75, blur(mask.astype(float), 9)) * (1 - inside[..., 0]))[..., None]
        edge = smooth(0.4, 0.98, blur(mask.astype(float), soft * 1.5))
        self.colour = self.colour * (1 - inside) + colour * shade[..., None] * (0.78 + 0.22 * edge[..., None]) * inside
        self.fine = self.fine * (1 - inside[..., 0]) + fine * inside[..., 0]
        self.high = np.maximum(self.high, 0) + lift * edge

    def sew(self, points, colour, inset=0.05, long=0.04, gap=0.032, thick=0.0085, lift=0.012):
        """Running stitches just inside a closed line of points on the ball."""
        nxt = np.roll(points, -1, 0)
        step = np.linalg.norm(nxt - points, axis=1)
        along = np.concatenate([[0], np.cumsum(step)])
        count = int(along[-1] / (long + gap))
        if count < 3:
            return
        centre = points.mean(0)
        for s in (np.arange(count) + 0.5) * along[-1] / count:
            i = min(np.searchsorted(along, s) - 1, len(points) - 1)
            p = points[i] + (nxt[i] - points[i]) * (s - along[i]) / max(step[i], 1e-9)
            t = nxt[i] - points[i]
            t = t / max(np.linalg.norm(t), 1e-9)
            n = np.cross(p, t) * self.turn
            self.stitch(p + n * inset, t, colour, long, thick, lift)

    def stitch(self, c, t, colour, long, thick, lift):
        c = c / np.linalg.norm(c)
        la, lo = np.arcsin(np.clip(c[2], -1, 1)), np.arctan2(c[1], c[0])
        reach = long / 2 + thick * 2
        y0, y1 = int((0.5 - (la + reach) / np.pi) * H), int((0.5 - (la - reach) / np.pi) * H) + 1
        half = min(np.pi, reach / max(np.cos(la), 0.05))
        x0, x1 = int(((lo - half) / TAU + 0.5) * W), int(((lo + half) / TAU + 0.5) * W) + 1
        ys, xs = np.arange(max(0, y0), min(H, y1)), np.arange(x0, x1) % W
        if not len(ys) or not len(xs):
            return
        q = P[np.ix_(ys, xs)] - c
        a = np.clip(q @ t, -long / 2, long / 2)
        d = np.linalg.norm(q - a[..., None] * t, axis=-1)
        k = np.clip(1 - (d / thick) ** 2, 0, 1) ** 0.5
        m = smooth(1.0, 0.75, d / thick)[..., None]
        dark = smooth(2.4, 0.9, d / thick)[..., None]
        block = np.ix_(ys, xs)
        twist = 0.86 + 0.14 * np.sin((q @ t) / long * 26 + d / thick * 2)
        self.colour[block] = self.colour[block] * (1 - 0.4 * dark) * (1 - m) + colour * twist[..., None] * m
        self.high[block] += lift * k
        self.fine[block] *= 1 - m[..., 0]
    turn = 1

    def save(self):
        height = self.high + self.fine
        d = np.pi / H
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / (2 * d * np.maximum(COS, 0.12))
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / (2 * d)
        dx, dy = np.clip(dx, -2.2, 2.2), np.clip(dy, -2.2, 2.2)
        dy[0] = dy[-1] = 0
        z = 1 / np.sqrt(dx * dx + dy * dy + 1)
        write(f'globe_{self.name}', np.clip(self.colour, 0, 1), 84)
        write(f'globe_{self.name}_n', np.dstack([-dx * z, dy * z, z]) * 0.5 + 0.5, 80)
        write(f'globe_{self.name}_h', np.dstack([np.clip(blur(self.high, 2.5) / 0.068, 0, 1)] * 3), 90, 512)
        if self.glow is not None:
            write(f'globe_{self.name}_e', np.clip(self.glow, 0, 1), 80, 1024)


def write(name, pixels, quality, width=W):
    rgba = np.dstack([pixels, np.ones((H, W))])[::-1].astype(np.float32)
    im = bpy.data.images.new(name, W, H, alpha=False)
    im.colorspace_settings.name = 'Non-Color'
    im.pixels.foreach_set(rgba.ravel())
    with tempfile.TemporaryDirectory() as folder:
        im.filepath_raw = f'{folder}/a.png'; im.file_format = 'PNG'; im.save()
        subprocess.run(['cwebp', '-quiet', '-q', str(quality), '-m', '6', *(['-resize', str(width), str(width // 2)] if width != W else []), f'{folder}/a.png', '-o', str(OUT / f'{name}.webp')], check=True)
    print(name, (OUT / f'{name}.webp').stat().st_size // 1024, 'KB')


def rounded(points, times=3):
    """Cuts the corners off a shape, as scissors would."""
    p = np.array(points, float)
    for _ in range(times):
        n = np.roll(p, -1, 0)
        p = np.stack([p * 0.75 + n * 0.25, p * 0.25 + n * 0.75], 1).reshape(-1, 2)
    return p


def inside(points):
    """Which pixels are inside a shape given in degrees."""
    x, y, hit = np.degrees(LON), np.degrees(LAT), np.zeros((H, W), bool)
    for (x1, y1), (x2, y2) in zip(points, np.roll(points, -1, 0)):
        if y1 != y2:
            rows = (lat * 180 / np.pi > min(y1, y2)) & (lat * 180 / np.pi <= max(y1, y2))
            hit[rows] ^= x[rows] < (x2 - x1) * (y[rows] - y1) / (y2 - y1) + x1
    return hit


def blob(lo, la, r, wild, seed, squash=1.0):
    """A round, uneven patch. Returns its mask and its outline."""
    c = on_ball(lo, la)
    e = np.cross([0, 0, 1], c); e /= np.linalg.norm(e)
    n = np.cross(c, e)
    k = np.random.default_rng(seed)
    parts = [(i, k.uniform(-1, 1) * wild / i ** 0.7, k.uniform(0, TAU)) for i in range(2, 7)]
    edge = lambda a: r * (1 + sum(w * np.sin(i * a + s) for i, w, s in parts))
    x, y = P @ e, (P @ n) / squash
    d = np.hypot(x, y)
    mask = (d < edge(np.arctan2(y, x))) & (P @ c > 0)
    a = np.linspace(0, TAU, 160, endpoint=False)
    q = edge(a)
    line = c + (np.cos(a) * q)[:, None] * e + (np.sin(a) * q * squash)[:, None] * n
    return mask, line / np.linalg.norm(line, axis=1, keepdims=True), (x, y, d)


felt, suede, hessian = load('felt'), load('suede'), load('hessian')
FELT, SUEDE, HESSIAN = (wrap(t, s) for t, s in ((felt, 1.5), (suede, 1.6), (hessian, 1.9)))
FELT2 = wrap(felt, 2.3)
FUZZ = (FELT2 - FELT2.mean()) * 0.02


def earth():
    g = Planet('earth')
    # A corduroy sea: ribs that run round the ball and wander.
    wander = 0.035 * waves(3.2, 7, 1) + 0.012 * waves(9, 7, 2)
    rib = np.abs(np.sin((LAT + wander) * 58)) ** 0.7
    g.colour = (rgb('#2c6c96') * (0.75 + 0.25 * smooth(-1.2, 1.2, waves(3, 6, 5)))[..., None] + 0.03) * (0.42 + 0.68 * rib ** 0.8)[..., None]
    g.fine = rib * 0.0085
    land = {
        'africa': [(-17, 15), (-16, 21), (-9, 31), (-5, 36), (10, 37), (20, 32), (32, 31), (37, 21), (43, 12), (51, 12), (42, -1), (40, -11), (35, -20), (32, -28), (20, -35), (17, -29), (12, -17), (13, -5), (9, 3), (-7, 4)],
        'eurasia': [(-9, 37), (-9, 44), (-1, 47), (-4, 50), (8, 55), (6, 62), (15, 69), (28, 71), (42, 67), (60, 70), (80, 74), (105, 77), (130, 73), (160, 70), (178, 67), (164, 60), (157, 52), (152, 60), (137, 54), (141, 47), (129, 42), (127, 35), (121, 40), (121, 29), (109, 20), (108, 11), (101, 13), (103, 2), (98, 9), (94, 17), (87, 21), (80, 14), (77, 8), (72, 20), (62, 25), (56, 26), (59, 21), (45, 12), (36, 29), (35, 36), (27, 37), (22, 38), (15, 41), (3, 43), (-1, 37)],
        'namerica': [(-167, 65), (-157, 71), (-125, 71), (-95, 73), (-82, 69), (-94, 60), (-81, 54), (-78, 61), (-64, 60), (-56, 52), (-66, 45), (-75, 37), (-81, 30), (-82, 25), (-86, 31), (-97, 27), (-96, 19), (-88, 20), (-83, 9), (-93, 14), (-106, 22), (-113, 31), (-122, 36), (-125, 48), (-135, 58), (-152, 60), (-163, 56)],
        'samerica': [(-79, 9), (-71, 12), (-60, 9), (-50, 1), (-35, -6), (-39, -18), (-48, -27), (-57, -36), (-65, -43), (-68, -54), (-75, -50), (-72, -34), (-71, -18), (-81, -5)],
        'australia': [(114, -22), (122, -17), (130, -11), (137, -13), (142, -11), (146, -19), (153, -27), (150, -37), (140, -38), (131, -32), (115, -34)],
        'greenland': [(-55, 61), (-44, 60), (-22, 70), (-20, 81), (-45, 83), (-68, 79), (-54, 70)],
        'madagascar': [(44, -17), (50, -14), (49, -23), (44, -25)], 'britain': [(-6, 50), (1, 51), (-2, 58), (-6, 58), (-4, 54)],
        'japan': [(131, 32), (137, 34), (141, 37), (145, 44), (140, 42), (137, 37)], 'borneo': [(109, 1), (115, 5), (118, 3), (115, -4), (110, -3)],
        'sumatra': [(95, 5), (103, 0), (106, -6), (101, -3)], 'guinea': [(131, -1), (141, -3), (149, -9), (142, -8), (134, -4)],
        'zealand': [(172, -35), (178, -38), (174, -42), (167, -46), (171, -41)],
    }
    lines = {k: rounded(v, 3) for k, v in land.items()}
    mask = np.zeros((H, W), bool)
    for k, v in lines.items():
        mask |= inside(v)
    mask |= LAT < np.radians(-71 + 4 * np.sin(LON * 3) + 2 * np.sin(LON * 7))
    tone = smooth(-1.4, 1.4, waves(4, 7, 8))[..., None]
    g.cover(mask, rgb('#6da32c') * (1 - tone) + rgb('#8dbb35') * tone, 0.6 + 0.5 * FELT, FUZZ, 0.036)
    for k, v in lines.items():
        p = on_ball(v[:, 0], v[:, 1])
        area = 0.5 * np.sum(v[:, 0] * np.roll(v[:, 1], -1) - np.roll(v[:, 0], -1) * v[:, 1])
        g.turn = 1 if area > 0 else -1
        if abs(area) > 250:
            g.sew(p, rgb('#eaf0b4'), inset=0.036, long=0.036, gap=0.028, thick=0.0062, lift=0.006)
    # Higher ground, in a second layer.
    high = [([(-12, 17), (-8, 27), (8, 33), (24, 29), (32, 24), (33, 15), (18, 13), (2, 15)], '#d9a62e'), ([(42, 17), (38, 29), (50, 36), (68, 34), (72, 44), (95, 47), (112, 44), (104, 36), (88, 29), (74, 31), (60, 28), (52, 20)], '#d39a2c'),
            ([(80, 60), (100, 68), (128, 66), (134, 58), (110, 54), (90, 53)], '#4e8a2c'), ([(-122, 40), (-120, 50), (-130, 60), (-118, 62), (-108, 48), (-103, 36), (-107, 28), (-114, 34)], '#d9a62e'), ([(-100, 50), (-85, 52), (-72, 50), (-78, 42), (-92, 42)], '#4e8a2c'),
            ([(-77, 2), (-70, 4), (-66, -14), (-66, -30), (-70, -44), (-71, -30), (-74, -14)], '#d39a2c'), ([(-64, 2), (-52, -1), (-46, -10), (-54, -16), (-62, -10)], '#4e8a2c'), ([(119, -22), (131, -17), (141, -22), (140, -30), (127, -30)], '#dba334'), ([(16, -20), (24, -16), (26, -26), (20, -30)], '#d9a62e'), ([(12, 4), (28, 5), (30, -6), (18, -8)], '#4e8a2c')]
    for shape, colour in high:
        v = rounded(shape, 3)
        g.cover(inside(v), rgb(colour), 0.62 + 0.46 * FELT2, FUZZ, 0.024, shadow=0.42)
        area = np.sum(v[:, 0] * np.roll(v[:, 1], -1) - np.roll(v[:, 0], -1) * v[:, 1])
        g.turn = 1 if area > 0 else -1
        g.sew(on_ball(v[:, 0], v[:, 1]), rgb('#fff0be'), inset=0.026, long=0.03, gap=0.024, thick=0.0056, lift=0.005)
    ice = inside(rounded([(-52, 63), (-44, 63), (-27, 71), (-26, 79), (-46, 81), (-62, 78), (-50, 70)], 3)) | (LAT < np.radians(-75 + 3 * np.sin(LON * 3)))
    g.cover(ice, rgb('#f4f1e6'), 0.7 + 0.32 * FELT, FUZZ, 0.02)
    g.save()


def mars():
    g = Planet('mars')
    tone = smooth(-1.3, 1.3, waves(3, 7, 11))[..., None]
    g.colour = (rgb('#c25226') * (1 - tone) + rgb('#d86a30') * tone) * (0.5 + 0.6 * SUEDE)[..., None]
    g.fine = (SUEDE - SUEDE.mean()) * 0.03
    patches = [(-150, 20, 0.62, '#9c3f20', SUEDE), (-60, -18, 0.7, '#e08b42', HESSIAN), (20, 25, 0.6, '#8f3a22', HESSIAN), (100, -12, 0.75, '#e39a50', SUEDE), (165, -35, 0.5, '#a5472a', HESSIAN), (-105, 48, 0.4, '#e39a50', HESSIAN), (60, 52, 0.42, '#d87a3c', SUEDE),
               (-15, -52, 0.45, '#a5472a', SUEDE), (-95, -50, 0.36, '#c9622f', HESSIAN), (140, 30, 0.42, '#d87a3c', HESSIAN), (-20, 12, 0.3, '#efb06a', SUEDE), (75, 14, 0.26, '#8f3a22', SUEDE)]
    for i, (lo, la, r, colour, cloth) in enumerate(patches):
        mask, line, _ = blob(lo, la, r, 0.2, 40 + i, 0.72)
        g.cover(mask, rgb(colour), 0.42 + 0.68 * cloth, (cloth - cloth.mean()) * 0.035, 0.024)
        g.turn = 1
        g.sew(line, rgb('#ffe9c4'), inset=0.04, long=0.05, gap=0.036, thick=0.0085, lift=0.009)
    g.cover(LAT > np.radians(73 + 4 * np.sin(LON * 3 + 1) + 2 * np.sin(LON * 7)), rgb('#fbf3e2'), 0.68 + 0.34 * FELT, FUZZ, 0.02)
    # Craters: a felt ring round a dark hollow.
    for i, (lo, la, r) in enumerate([(-35, 28, 0.15), (48, -28, 0.2), (-128, -8, 0.17), (128, 5, 0.13), (-75, 14, 0.1), (5, -18, 0.12), (88, 34, 0.14), (-165, -30, 0.12), (172, 14, 0.16)]):
        ring, line, (_, _, d) = blob(lo, la, r, 0.03, 80 + i)
        g.cover(ring, rgb('#7c2f1c'), 0.55 + 0.5 * FELT2, FUZZ, 0.022)
        hollow = smooth(r * 0.74, r * 0.6, d) * (ring > 0)
        g.colour = g.colour * (1 - hollow[..., None]) + rgb('#4b1b14') * (0.55 + 0.4 * FELT)[..., None] * hollow[..., None]
        g.high -= hollow * 0.036
        g.sew(line, rgb('#f0b98a'), inset=r * 0.17, long=0.026, gap=0.02, thick=0.006, lift=0.006)
    # Big sewn-on buttons.
    for i, (lo, la, r, colour) in enumerate([(-8, 38, 0.1, '#f2d7a4'), (-52, -30, 0.12, '#2f8f86'), (112, -26, 0.11, '#f2d7a4'), (32, 2, 0.085, '#f0b63a'), (-112, 26, 0.1, '#f0b63a'), (155, -10, 0.09, '#2f8f86')]):
        disc, _, (x, y, d) = blob(lo, la, r, 0, 1)
        gloss = 0.86 + 0.2 * smooth(r, 0, np.hypot(x + r * 0.4, y - r * 0.4))
        g.cover(disc, rgb(colour), gloss, np.zeros((H, W)), 0.036, 1.2)
        g.high -= smooth(r * 0.8, r * 0.7, d) * disc * 0.011
        for sx in (-1, 1):
            for sy in (-1, 1):
                hole = smooth(r * 0.17, r * 0.12, np.hypot(x - sx * r * 0.27, y - sy * r * 0.27)) * disc
                g.colour *= (1 - 0.8 * hole)[..., None]
        c = on_ball(lo, la); e = np.cross([0, 0, 1], c); e /= np.linalg.norm(e); n = np.cross(c, e)
        for sy in (-1, 1):
            g.stitch(c + n * sy * r * 0.27, e, rgb('#fff6e2'), r * 0.56, 0.0095, 0.01)
    g.save()


def jupiter():
    g = Planet('jupiter')
    rows = 64
    row = (LAT / np.pi + 0.5) * rows
    # Fewer stitches in the rows near the ends, as a knitter would do it.
    r0 = np.floor(row)
    middle = np.cos(((r0 + 0.5) / rows - 0.5) * np.pi)
    across = 100 * np.where(middle > 0.62, 1, np.where(middle > 0.3, 0.5, 0.25))
    u = (LON / TAU + 0.5) * across % 1
    side = np.where(u < 0.5, u * 2, 2 - u * 2)
    v = (row - side * 0.8) % 1
    k = np.floor(row - side * 0.8)
    a, b = np.abs(side - 0.5) * 2, np.abs(v - 0.5) * 2
    strand = np.sqrt(np.clip(1 - a ** 2.6, 0, 1)) * np.sqrt(np.clip(1 - b ** 2.4, 0, 1))
    wool = 0.5 + 0.5 * np.sin(TAU * (v * 2 + side * 3))
    names = {'c': '#fbeccb', 'o': '#e3a94f', 'r': '#b8432a', 'b': '#7d3a26', 't': '#cf7d3f', 'y': '#f0c777'}
    pattern = 'bbbttooccootttrrrrcccyyooccccrrrrbbrrrccccooyycccttrrroocctbbtttt'
    colours = np.array([rgb(names[p]) for p in pattern + 'bbbb'])
    ragged = (k + np.round(0.75 * waves(5, 6, 21))).astype(int)
    base = colours[np.clip(ragged, 0, len(pattern) - 1)]
    shade = 0.3 + 0.72 * strand ** 0.7 + 0.1 * wool * strand
    # The red spot: a cord wound round and round.
    c = on_ball(-35, -20)
    e = np.cross([0, 0, 1], c); e /= np.linalg.norm(e); n = np.cross(c, e)
    x, y = P @ e, (P @ n) / 0.68
    d, turn = np.hypot(x, y), np.arctan2(y, x)
    spot = (d < 0.4) & (P @ c > 0)
    coil = d / 0.4 * 6.5 - turn / TAU
    ridge = np.abs(np.sin(np.pi * coil)) ** 0.6
    ply = 0.5 + 0.5 * np.sin(turn * np.maximum(6, np.round(d * 150)) + coil * 5)
    g.colour = base * shade[..., None]
    g.fine = strand * 0.017 + wool * strand * 0.003 + 0.0016 * (FELT - 0.8)
    ringed = np.where((np.floor(coil) % 3 == 2)[..., None], rgb('#fbe3b8'), rgb('#cc3b27'))
    g.cover(spot, ringed, 0.4 + 0.6 * ridge * (0.82 + 0.18 * ply), ridge * 0.017 + ply * ridge * 0.004, 0.035, 1.6, 0.6)
    g.save()


def venus():
    g = Planet('venus')
    r = np.random.default_rng(17)
    jitter = np.stack([waves(6, 7, 30 + i) for i in range(3)], -1) * 0.055 + np.stack([waves(19, 7, 40 + i) for i in range(3)], -1) * 0.018

    def cracks(count, seed):
        s = np.random.default_rng(seed).standard_normal((count, 3)); s /= np.linalg.norm(s, axis=1, keepdims=True)
        q = (P + jitter).astype(np.float32); q /= np.linalg.norm(q, axis=-1, keepdims=True)
        d = 2 - 2 * (q @ s.T)
        two = np.argpartition(d, 1, -1)[..., :2]
        near = np.take_along_axis(d, two, -1)
        # Metres to the line halfway between the two nearest seeds, so a crack is as wide between far ones as between close ones.
        return np.abs(near[..., 1] - near[..., 0]) / (2 * np.linalg.norm(s[two[..., 0]] - s[two[..., 1]], axis=-1)), np.where(near[..., 0] < near[..., 1], two[..., 0], two[..., 1])
    wide, cell = cracks(46, 5)
    thin, _ = cracks(230, 6)
    width = np.maximum(0.012, 0.024 + 0.012 * waves(4, 6, 50))
    big, small = smooth(width * 1.5, width * 0.45, wide), smooth(0.011, 0.004, thin) * smooth(-0.3, 0.9, waves(3.4, 6, 51))
    crack = np.maximum(big, small * 0.8)
    tone = r.uniform(0.7, 1.3, 46)[cell]
    panel = rgb('#2a2029') * tone[..., None] * (0.55 + 0.6 * FELT)[..., None]
    scorch = smooth(0.09, 0.01, wide)[..., None]
    panel = panel * (1 - 0.35 * scorch) + rgb('#6a2417') * 0.35 * scorch
    molten = smooth(0.1, 1, crack)[..., None]
    lava = rgb('#ff5a14') * (1 - molten ** 3) + rgb('#ffc048') * molten ** 3
    g.colour = panel * (1 - molten) + lava * 0.75 * molten
    g.fine = FUZZ * 1.4 * (1 - crack)
    g.high = 0.034 * (1 - smooth(0, 0.9, blur(big, 1.4))) - 0.008 * small
    halo = blur(big, 7)[..., None]
    g.glow = lava * molten * (0.75 + 0.25 * smooth(-1, 1, waves(7, 6, 60)))[..., None] + rgb('#b02a10') * halo * 0.3 * (1 - molten)
    g.save()


chosen = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
for make in (earth, mars, jupiter, venus):
    if not chosen or make.__name__ in chosen:
        make()
