#!/usr/bin/env python3
"""Work out what each part of the painted map shows, and how big the map sprites are.

Writes two files the game and tests read:

- src/data/mapMask.json: for each map painting, a grid of 12 px cells (4 per tile), one letter each:
  '.' open ground (grass, paths), 'f' treetops, '~' water, '^' rock. Made from colour and texture:
  grass and paths are smooth and yellow-green or tan, treetops are busy, water is blue, rock is grey. On a map
  with a canopy (tools/map_canopy.py) the ground comes from the painting under the trees and the treetops from
  the crown mask.
- src/data/spriteBounds.json: each map sprite's size, the box around its visible pixels, where it has water
  painted in, and its file size so the tests notice when the art changes and this needs running again.

Run it after changing a map painting or any sprite placed on the map, then check the overlay:

    python tools/map_masks.py --overlay C:/tmp/mask.png

Needs Pillow, numpy and scipy.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
T = 48
CELL = 12  # px at game scale; 4 cells to a tile
LETTERS = '.f~^'  # ground, treetops, water, rock


def classify(img: Image.Image, cols: int, rows: int) -> np.ndarray:
    rgb = img.convert('RGB').resize((cols * T, rows * T), Image.LANCZOS)
    a = np.asarray(rgb).astype(float)
    hsv = np.asarray(rgb.convert('HSV')).astype(float)
    edges = np.asarray(rgb.convert('L').filter(ImageFilter.FIND_EDGES)).astype(float)
    h, w = rows * T // CELL, cols * T // CELL

    def cell(x):
        return x.reshape(h, CELL, w, CELL, *x.shape[2:]).mean(axis=(1, 3))

    edge, hue, sat, val = cell(edges), cell(hsv[..., 0]), cell(hsv[..., 1]), cell(hsv[..., 2])
    r, g, b = (cell(a[..., i]) for i in range(3))
    water = (b > r + 25) & (b >= g) & (val > 80)
    rock = (sat < 70) & ~water
    path = ~water & ~rock & (hue > 14) & (hue < 40) & (sat < 150) & (val > 140) & (r > g)
    grass = ~water & ~rock & (((edge < 22) & (val > 110) & (hue > 30) & (hue < 52)) | path)
    cls = np.where(water, 2, np.where(rock, 3, np.where(grass, 0, 1)))

    def tidy(kind, smallest, to):  # drop specks: lone bushes on grass, sunlit gaps in the woods
        lab, n = ndimage.label(cls == kind)
        sizes = ndimage.sum(np.ones_like(lab), lab, range(1, n + 1))
        for i, s in enumerate(sizes, 1):
            if s < smallest:
                cls[lab == i] = to

    tidy(1, 6, 0)
    tidy(0, 4, 1)
    return cls


def sprite_water(im: Image.Image) -> list:
    """Where a sprite has water painted in it (ponds, mill races, harbours): the centres of the blue cells,
    in sprite pixels, on a grid of about 64 x 64 cells. The tests check these land on the map's water."""
    a = np.asarray(im).astype(float)
    r, g, b, al = a[..., 0], a[..., 1], a[..., 2], a[..., 3]
    val = a[..., :3].max(-1)
    blue = (b > r + 25) & (b >= g - 25) & (val > 80) & (al > 200)  # teal too: the English harbour
    step = max(4, max(im.size) // 64)
    out = []
    for y in range(0, im.height - step + 1, step):
        for x in range(0, im.width - step + 1, step):
            if blue[y:y + step, x:x + step].mean() > 0.3:
                out.append([x + step // 2, y + step // 2])
    return out if len(out) >= 4 else []  # a few blue pixels (a bead, a flag) are not water


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--overlay', type=Path, help='also write the map with the mask tinted over it')
    a = ap.parse_args()

    # every map: the basin (world.json) and the others in src/data/maps/
    maps = [json.loads(f.read_text(encoding='utf8')) for f in [ROOT / 'src/data/world.json', *sorted((ROOT / 'src/data/maps').glob('*.json'))]]
    factions = json.loads((ROOT / 'src/data/factions.json').read_text(encoding='utf8'))['factions']
    mask, painted = {}, []
    for world in maps:
        cols, rows = len(world['terrain'][0]), len(world['terrain'])
        paint = Image.open(ROOT / f"public/assets/scenes/{world['image']}-hd.webp")
        ground = ROOT / f"public/assets/scenes/{world['image']}-ground.webp"
        crowns = ROOT / f"art/canopy/{world['image']}-crownmask.png"
        if ground.exists() and crowns.exists():
            # a map with a canopy (tools/map_canopy.py): the ground from the painting under the trees, and
            # treetops wherever the crowns cover most of a cell
            cls = classify(Image.open(ground), cols, rows)
            cls[cls == 1] = 0
            cm = np.asarray(Image.open(crowns).convert('L').resize((cols * T, rows * T), Image.BILINEAR), float) / 255
            h, w = rows * T // CELL, cols * T // CELL
            cover = cm.reshape(h, CELL, w, CELL).mean(axis=(1, 3))
            cls[(cover >= 0.5) & (cls != 2)] = 1
        else:
            cls = classify(paint, cols, rows)
        mask[world['image']] = {'cell': CELL, 'rows': [''.join(LETTERS[v] for v in row) for row in cls]}
        painted.append((world, paint, cls, cols, rows))
    (ROOT / 'src/data/mapMask.json').write_text(json.dumps(mask, indent=1) + '\n', encoding='utf8')

    sprites = {o['sprite'] for w in maps for o in w['objects']} | {f['town']['sprite'] for f in factions.values()}
    # what a game may draw for a '?': any equipment, any kind of place
    load = lambda n: json.loads((ROOT / f'src/data/{n}.json').read_text(encoding='utf8'))
    sprites |= {v['sprite'] for k, v in load('equipment').items() if not k.startswith('_')} | set(load('events')['_places'].values())
    bounds = {}
    for s in sorted(sprites):
        f = ROOT / f'public/assets/sprites/{s}.webp'
        im = Image.open(f).convert('RGBA')
        box = np.argwhere(np.asarray(im)[..., 3] > 40)
        (y0, x0), (y1, x1) = box.min(0), box.max(0) + 1
        bounds[s] = {'w': im.width, 'h': im.height, 'box': [int(x0), int(y0), int(x1), int(y1)], 'bytes': f.stat().st_size}
        water = sprite_water(im)
        if water and not s.startswith('I-'):  # equipment: a compass card or a chart's rivers are not water
            bounds[s]['water'] = water
    (ROOT / 'src/data/spriteBounds.json').write_text(json.dumps(bounds, indent=1) + '\n', encoding='utf8')
    print(f"masks for {', '.join(w['image'] for w in maps)}; {len(bounds)} sprites")

    if a.overlay:  # one file per map: <name>-<image>.png
        tint = np.array([[255, 255, 0], [255, 0, 0], [0, 0, 255], [128, 128, 128]], np.uint8)
        for world, paint, cls, cols, rows in painted:
            base = paint.convert('RGB').resize((cols * T, rows * T), Image.LANCZOS)
            ov = Image.fromarray(tint[cls]).resize(base.size, Image.NEAREST)
            Image.blend(base, ov, 0.35).save(a.overlay.with_name(f"{a.overlay.stem}-{world['image']}{a.overlay.suffix}"))


if __name__ == '__main__':
    main()
