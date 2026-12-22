"""Fabric textures, seamless in both directions: public/assets/textures/<name>.webp (greyscale shading, to multiply with a colour)
and <name>_n.webp (normals, for the light to catch).
Blender's Python has numpy, so:  blender -b --factory-startup --python-exit-code 1 -P scripts/textures.py"""
import subprocess
import tempfile
from pathlib import Path

import bpy
import numpy as np

OUT = Path(__file__).resolve().parent.parent / 'public/assets/textures'
N = 512
rng = np.random.default_rng(7)
y, x = np.mgrid[0:N, 0:N] / N
TAU = 2 * np.pi


def blur(a, radius):
    """A Gaussian blur that wraps round the edges."""
    f = np.fft.fftfreq(N) * N
    k = np.exp(-2 * (np.pi * radius / N) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def unit(a):
    return (a - a.min()) / (a.max() - a.min())


def noise(radius):
    return unit(blur(rng.standard_normal((N, N)), radius))


def fibres(count, length, width=1.0, spread=np.pi, angle=0.0, curl=0.02):
    """Short, curling hairs lying in all directions, or near one."""
    a = np.zeros((N, N))
    px, py = rng.random(count) * N, rng.random(count) * N
    t = angle + (rng.random(count) - 0.5) * 2 * spread
    bend = rng.standard_normal(count) * curl
    lift = 0.4 + 0.6 * rng.random(count)
    for _ in range(length):
        np.maximum.at(a, (py.astype(int) % N, px.astype(int) % N), lift)
        px += np.cos(t); py += np.sin(t); t = t + bend
    return blur(a, width)


def save(name, height, depth, shade, low=0.72):
    """`depth` is how strongly the light catches it. `shade` runs from 0 to 1, and is drawn from `low` to 1."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * depth
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * depth
    z = 1 / np.sqrt(dx * dx + dy * dy + 1)
    normal = np.dstack([-dx * z, dy * z, z]) * 0.5 + 0.5  # rows run down the picture, and green points up
    grey = low + (1 - low) * np.clip(shade, 0, 1)
    OUT.mkdir(parents=True, exist_ok=True)
    for file, pixels, quality in ((name, np.dstack([grey] * 3), 78), (name + '_n', normal, 86)):
        rgba = np.dstack([pixels, np.ones((N, N))])[::-1].astype(np.float32)
        image = bpy.data.images.new(file, N, N, alpha=False)
        image.colorspace_settings.name = 'Non-Color'
        image.pixels.foreach_set(rgba.ravel())
        with tempfile.TemporaryDirectory() as folder:
            image.filepath_raw = f'{folder}/a.png'; image.file_format = 'PNG'; image.save()
            subprocess.run(['cwebp', '-quiet', '-q', str(quality), '-m', '6', f'{folder}/a.png', '-o', str(OUT / f'{file}.webp')], check=True)
        print(file, (OUT / f'{file}.webp').stat().st_size // 1024, 'KB')


# Felt: matted hairs, lumpy underneath.
hairs = fibres(9000, 46, 0.7) + 0.6 * fibres(5000, 30, 1.2)
save('felt', hairs * 1.1 + noise(14) * 1.6 + noise(5) * 0.7, 2.6, unit(hairs) * 0.55 + noise(18) * 0.3 + noise(3) * 0.35, 0.66)

# Corduroy: ribs along x that wander a little, like the sea on a felt globe.
wander = 0.012 * np.sin(TAU * (x + 0.1)) + 0.007 * np.sin(TAU * (2 * x + y)) + 0.012 * (noise(40) - 0.5)
rib = np.abs(np.sin(np.pi * 22 * (y + wander))) ** 0.7
tuft = fibres(9000, 9, 0.8, 0.5)
save('cord', rib * 5 + tuft * 1.3, 1.5, rib ** 0.8 * 0.75 + tuft * 0.35, 0.42)

# Knitting: columns of V stitches. Each V is two fat, twisted strands leaning together.
cols, rows = 12, 16
u = x * cols % 1
side = np.where(u < 0.5, u * 2, 2 - u * 2)  # 0 at the edge of a column, 1 in its middle
v = (y * rows - side * 0.85 + 0.03 * np.sin(TAU * x * 3)) % 1
across, along = np.abs(side - 0.5) * 2, np.abs(v - 0.5) * 2
strand = np.sqrt(np.clip(1 - across ** 2.6, 0, 1)) * np.sqrt(np.clip(1 - along ** 2.4, 0, 1))
twist = 0.5 + 0.5 * np.sin(TAU * (v * 2 + side * 3))
fuzz = fibres(5000, 22, 0.8)
save('knit', strand * 9 + twist * strand * 1.3 + fuzz * 0.9, 1.35, strand ** 0.7 * 0.85 + twist * strand * 0.12 + fuzz * 0.15, 0.34)

# Hessian: a loose, uneven plain weave.
n = 34
wx, wy = x + 0.004 * (noise(30) - 0.5) * 6, y + 0.004 * (noise(30) - 0.5) * 6
over = (np.floor(wx * n) + np.floor(wy * n)) % 2
warp = np.sqrt(np.clip(1 - np.abs(wx * n % 1 - 0.5) ** 2 * 5.2, 0, 1)) * (0.72 + 0.28 * np.sin(np.pi * (wy * n % 1)) * (over * 2 - 1))
weft = np.sqrt(np.clip(1 - np.abs(wy * n % 1 - 0.5) ** 2 * 5.2, 0, 1)) * (0.72 - 0.28 * np.sin(np.pi * (wx * n % 1)) * (over * 2 - 1))
slub = unit(blur(rng.standard_normal((N, N)), 2) + 2 * blur(rng.standard_normal((N, N)), 9))
weave = np.maximum(warp, weft)
save('hessian', weave * 4 + slub * 1.6, 1.5, weave * 0.75 + slub * 0.35, 0.4)

# Suede: a soft nap with brushed patches.
nap = fibres(16000, 12, 0.7, 0.9, 1.2)
save('suede', nap * 0.8 + noise(9) * 1.4, 1.7, noise(26) * 0.55 + noise(6) * 0.25 + nap * 0.3, 0.7)

# Wood: straight grain along x, for rulers.
grain = unit(blur(np.repeat(rng.standard_normal((N, 1)), N, 1) + 0.35 * rng.standard_normal((N, N)), 1.1) + 0.6 * np.sin(TAU * (5 * y + 0.25 * np.sin(TAU * x))))
save('wood', grain * 1.2, 1.2, grain, 0.78)
