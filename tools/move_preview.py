#!/usr/bin/env python3
"""An animation of a packed hero, riding or on foot, as the map plays it: round a loop through all eight directions, at the map's speed.

    python tools/move_preview.py fr-elise [en-captain ...] --out ride.gif [--zoom 1.5] [--map L-10] [--winter]

Uses the numbers of the two gaits in src/render/ride.ts. Needs Pillow.
"""
import argparse
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
TILE = 48
GAIT = {'ride': (1.62, 2.3, 195), 'walk': (1.42, 1.75, 235)}  # height and stride in tiles, ms a tile
LOOP = [(2, 4), (3, 4), (4, 4), (5, 4), (6, 4), (7, 3), (8, 2), (8, 1), (9, 1), (10, 1), (11, 2), (12, 3), (12, 4), (11, 5), (10, 6), (9, 6), (8, 6), (7, 6), (6, 6), (5, 6), (4, 6), (3, 5), (2, 4)]


def view(dx, dy):
    return 'n' if not dx and dy < 0 else 's' if not dx else 'ne' if dy < 0 else 'se' if dy > 0 else 'e'


ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
ap.add_argument('heroes', nargs='+')
ap.add_argument('--out', required=True)
ap.add_argument('--zoom', type=float, default=1.5)
ap.add_argument('--at', default='1,15', help='map tile at the top left')
ap.add_argument('--winter', action='store_true')
a = ap.parse_args()
Z, T = a.zoom, TILE * a.zoom
data = {}
for kind in GAIT:
    for h, d in json.loads((ROOT / f'src/data/{kind}.json').read_text(encoding='utf8')).items():
        data[h] = {**d, 'kind': kind}
ground = Image.open(ROOT / f"public/assets/scenes/L-10-{'winter-ground' if a.winter else 'ground'}.webp").convert('RGB')
k = T * 40 / ground.width
ox, oy = (int(v) for v in a.at.split(','))
cols, rows = 14, 8
bg = ground.crop((round(ox * T / k), round(oy * T / k), round((ox + cols) * T / k), round((oy + rows) * T / k))).resize((round(cols * T), round(rows * T)), Image.LANCZOS)
legs, d = [], 0.0
for p, q in zip(LOOP, LOOP[1:]):
    n = ((q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2) ** .5
    legs.append((p, q, d, n)); d += n
frames, side = [], 1
sheets = {h: Image.open(ROOT / f'public/assets/sprites/heroes/{h}-{data[h]["kind"]}.webp').convert('RGBA') for h in a.heroes}
cells = {}
for h in a.heroes:
  r = data[h]
  tall, stride, pace = GAIT[r['kind']]
  for ms in range(0, int(d * pace), 40):
    far = ms / pace
    p, q, d0, n = next(x for x in reversed(legs) if far >= x[2])
    u = (far - d0) / n
    dx, dy = (q[0] > p[0]) - (q[0] < p[0]), (q[1] > p[1]) - (q[1] < p[1])
    side = dx or side
    f = int(far / stride * 6) % 6
    key = (h, view(dx, dy), f, side)
    if key not in cells:
        c = sheets[h].crop(((f + 1) * r['w'], r['views'][key[1]] * r['h'], (f + 2) * r['w'], (r['views'][key[1]] + 1) * r['h']))
        s = tall * T / r['figure']
        c = c.resize((round(c.width * s), round(c.height * s)), Image.LANCZOS)
        cells[key] = c.transpose(Image.FLIP_LEFT_RIGHT) if side < 0 else c
    c = cells[key]
    x, y = (p[0] + (q[0] - p[0]) * u + .5) * T, (p[1] + (q[1] - p[1]) * u + .92) * T
    im = bg.copy()
    im.paste(c, (round(x - c.width * r['ax']), round(y - c.height * r['ay'])), c)
    frames.append(im)
n = len(a.heroes)
pal = Image.new('RGB', (bg.width, bg.height * n))
for i in range(n):
    pal.paste(frames[(2 * i + 1) * len(frames) // (2 * n)], (0, i * bg.height))
    r = data[a.heroes[i]]
    for j in range(6):  # the riders are small in the picture: show the palette their colours
        c = sheets[a.heroes[i]].crop((0, r['h'], r['w'], 2 * r['h'])).crop((r['w'] // 6, 20, r['w'] * 5 // 6, r['h'] - 40)).resize((160, 150))
        pal.paste(c, (j * 165, i * bg.height), c)
pal = pal.quantize(255)
out = [f.quantize(palette=pal, dither=Image.NONE) for f in frames]
out[0].save(a.out, save_all=True, append_images=out[1:], duration=40, loop=0)
print(a.out, len(out), 'frames', Path(a.out).stat().st_size // 1024, 'KB')
