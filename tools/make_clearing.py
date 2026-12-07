#!/usr/bin/env python3
"""Make the clearing sprite drawn under map objects that stand in the woods.

A patch of the map painting's own meadow grass, cut to a ragged oval, with the shade of the
surrounding trees along its top edge and a dark rim, so an object looks like it stands in a gap in
the trees rather than on the treetops. Writes public/assets/sprites/clearing.webp.

    python tools/make_clearing.py [--preview C:/tmp/clearing.png]   (writes clearing-1.png .. -3.png)
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
W, H = 220, 124            # px in the painting's own resolution
MEADOWS = [(420, 660), (576, 1080), (24, 1476)]  # the plainest stretches of grass on L-10-hd (top-left corners)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--preview', type=Path, help='also write the sprite on magenta, 3x size')
    a = ap.parse_args()

    paint = Image.open(ROOT / 'public/assets/scenes/L-10-hd.webp').convert('RGB')
    for i, (mx, my) in enumerate(MEADOWS, 1):
        make(paint, mx, my, i, a.preview)


def make(paint, mx, my, i, preview):
    grass = np.asarray(paint.crop((mx, my, mx + W, my + H))).astype(float)

    rng = np.random.default_rng(7 + i)
    yy, xx = np.mgrid[0:H, 0:W]
    ang = np.arctan2((yy - H / 2) / (H / 2), (xx - W / 2) / (W / 2))
    # a ragged edge: a few slow waves round the oval, plus pixel-scale bumps like the painting's foliage
    wob = sum(rng.uniform(0.02, 0.05) * np.sin(k * ang + rng.uniform(0, 6.3)) for k in (3, 5, 7, 11))
    d = np.hypot((xx - W / 2) / (W / 2), (yy - H / 2) / (H / 2)) / (0.94 + wob)

    alpha = np.clip((1 - d) / 0.035, 0, 1)          # near-hard edge, as in the pixel-art painting
    shade = np.clip((d - 0.55) / 0.4, 0, 1)        # darker towards the rim
    north = np.clip(1 - yy / (H * 0.55), 0, 1)     # trees to the north cast shade into the gap
    k = 1 - 0.35 * shade - 0.25 * shade * north
    rgb = grass * k[..., None]
    rim = (d > 0.9) & (d < 1)                       # a dark line where grass meets the trees
    rgb[rim] = rgb[rim] * 0.55 + np.array([40, 48, 18]) * 0.45

    im = Image.fromarray(np.dstack([rgb, alpha * 255]).astype(np.uint8), 'RGBA')
    im.save(ROOT / f'public/assets/sprites/clearing-{i}.webp', quality=90)
    if preview:
        bg = Image.new('RGBA', im.size, (250, 60, 200, 255))
        bg.alpha_composite(im)
        bg.resize((W * 3, H * 3), Image.NEAREST).save(preview.with_name(f'{preview.stem}-{i}{preview.suffix}'))
    print(f'wrote clearing-{i}.webp', im.size)


if __name__ == '__main__':
    main()
