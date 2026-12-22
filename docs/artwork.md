# Rocket Hop artwork

Everything here is generated. You need Blender 5.3, `cwebp`, and macOS for `sips`.

## Fabrics and planets

```sh
blender -b --factory-startup --python-exit-code 1 -P scripts/textures.py
blender -b --factory-startup --python-exit-code 1 -P scripts/globes.py -- [earth mars jupiter venus]
```

- **Fabrics** (`public/assets/textures/`): felt, corduroy, knitting, hessian, suede and wood. Each has a pale colour map, which the game tints, and a normal map (`_n`). They repeat without a seam.
- **Planets** (`globe_<planet>.webp`): colour, normals (`_n`), height (`_h`) and, for Venus, glow (`_e`). They are made from the fabrics, so run `textures.py` first.

## Logo

The letters are the game's own font, made from the npm package:

```sh
uv run --no-project --with fonttools --with brotli --with skia-pathops python -c "
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont, OverlapMode
f = TTFont('node_modules/@fontsource-variable/grandstander/files/grandstander-latin-wght-normal.woff2'); f.flavor = None
instantiateVariableFont(f, {'wght': 700}, overlap=OverlapMode.REMOVE).save('/tmp/grandstander-700.ttf')"
blender -b --factory-startup --python-exit-code 1 -P scripts/logo.py -- /tmp/grandstander-700.ttf
cwebp -q 88 -alpha_q 90 -m 6 brand/logo.png -o public/assets/ui/logo.webp
```

## Icons, social card and launch images

```sh
npm run dev        # in one terminal
npm run artwork    # in another (add a URL if the dev server isn't on port 5173: node scripts/artwork.mjs URL)
```

- **Icons** (`public/assets/ui/`) are the rocket on Earth, close up. They are square and full-bleed, because iOS and Android cut their own corners.
- **The social card** (`public/assets/img/og-image.jpg`) is the logo and tagline over a fixed flight.
- **Launch images** (`public/assets/startup/`) come from `npm run startup`, which needs Pillow. They aren't committed: the workflow makes them before each build. The matching `<link>` tags are in `index.html`, so add new devices to both.

The page background, `#splash`, the launch images, the manifest and `theme-color` all use `#1a2145`, and the logo is the same size in each. If you change one, change them all.
