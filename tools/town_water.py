#!/usr/bin/env python3
"""Even out the water under the English harbour: a Studio repaint's ripples over one smooth colour.

The empty town's bay was filled from pieces of the painting and showed as dark blocks with leftover bits of the
ship. The repaint (Qwen-Image "game" edit of the base's bottom-right 1024 px, kept in art/towns/meadow/english/)
gives the ripples; their colour is a plane fitted to the untouched river around the harbour's outline, so the two
meet without a seam. Only water inside the outline changes: the harbour layer still joins the base.

    python tools/town_water.py [REPAINT.png]     # run after town_meadow.py english; safe to run again
"""
import json
import sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
AT = (896, 64)
base_path = ROOT / 'public/assets/towns/english/base.webp'
keep = ROOT / 'art/towns/meadow/english/water.webp'
if len(sys.argv) > 1:
    Image.open(sys.argv[1]).convert('RGB').resize((1024, 1024), Image.LANCZOS).save(keep, 'WEBP', quality=92)
base = np.asarray(Image.open(base_path).convert('RGB')).astype(float)
H, W = base.shape[:2]
mask = np.asarray(Image.open(ROOT / 'art/towns/masks/english/harbour.png').convert('L')) > 127
new = base.copy()
x, y = AT
new[y:y + 1024, x:x + 1024] = np.asarray(Image.open(keep).convert('RGB')).astype(float)

blue = lambda a: (a[..., 2] > a[..., 0] + 40) & (a[..., 2] > a[..., 1])
river = nd.binary_opening(blue(new), iterations=2)          # the repaint's water
river = nd.binary_fill_holes(nd.binary_closing(river, iterations=4))
river[:520] = False
near = nd.binary_dilation(mask, iterations=160) & ~mask & blue(base)
near[:560] = False
yy, xx = np.mgrid[0:H, 0:W] / 1000.0
A = np.stack([xx[near], yy[near], np.ones(near.sum())], 1)
# blur within the water only, so the bank doesn't leave a bright rim; then the same ripple strength everywhere
inner = nd.binary_erosion(river, iterations=3)
wsum = np.maximum(nd.gaussian_filter(inner.astype(float), 14), 1e-3)
soft = lambda ch, s=14: nd.gaussian_filter(np.where(inner, ch, 0.0), s) / wsum
detail = np.stack([new[..., c] - soft(new[..., c]) for c in range(3)], -1) * inner[..., None]
spread = np.sqrt(np.maximum(soft((detail ** 2).mean(-1)), 1))
# where the repaint came back flat, ripples tiled from a good stretch of the bay
typical = np.median(spread[inner])
good = detail[700:940, 1240:1680]
tile = np.concatenate([np.concatenate([good, good[:, ::-1]], 1), np.concatenate([good[::-1], good[::-1, ::-1]], 1)], 0)
tiled = np.tile(tile, (H // tile.shape[0] + 1, W // tile.shape[1] + 1, 1))[:H, :W]
flat = np.clip((0.85 - spread / typical) / 0.2, 0, 1) * inner
flat = nd.gaussian_filter(nd.maximum_filter(flat, 41), 8)
flat[:, :1300] *= 0  # the left of the bay is fine
flat = flat[..., None]
detail = detail * (1 - flat) + tiled * flat
spread = spread * (1 - flat[..., 0]) + typical * flat[..., 0]
detail *= np.clip(np.median(spread[inner]) / spread, 0.6, 2.5)[..., None]
out = base.copy()
for c in range(3):
    k, *_ = np.linalg.lstsq(A, base[..., c][near], rcond=None)
    k[0] *= 0.35                                              # the river barely changes colour across the bay
    k[2] = base[..., c][near].mean() - k[0] * xx[near].mean() - k[1] * yy[near].mean()
    out[..., c] = k[0] * xx + k[1] * yy + k[2] + detail[..., c] * 0.75
# the outline has a notch between the wharf and the ship, where the base always shows: it gets the same water
yn, xn = np.mgrid[0:H, 0:W]
whole = nd.binary_dilation(mask, iterations=10) | ((yn > 900) & (xn > 1200))
m = nd.gaussian_filter((river & whole).astype(float), 1.2)[..., None]
res = base * (1 - m) + out * m
# half a soldier left standing where the ranger camp's outline cut him: the grass beside him instead
m2 = np.zeros((H, W)); m2[140:182, 1121:1143] = 1
m2 = nd.gaussian_filter(m2, 2)[..., None]
res = res * (1 - m2) + np.roll(res, -30, axis=1) * m2
# the palisade's stumps behind the steeple: grass from beside it, round the spire itself
m3 = np.zeros((H, W)); m3[42:106, 744:804] = 1
py, px = np.mgrid[0:H, 0:W]
m3[(py > 61) & (np.abs(px - 770) < (py - 60) * 0.72 + 3)] = 0   # the spire
m3 = nd.gaussian_filter(m3, 1)[..., None]
res = res * (1 - m3) + np.roll(res, -64, axis=1) * m3
res[36:63, 770:772] = (58, 48, 44)                              # the rod up to the gilt ball
Image.fromarray(res.clip(0, 255).round().astype(np.uint8)).save(base_path, 'WEBP', quality=92)
# and the harbour layer covers the notch with the built painting's own water
layer_path = base_path.with_name('harbour.webp')
lay = json.loads(base_path.with_name('layers.json').read_text())['layers']['harbour']
L = np.asarray(Image.open(layer_path).convert('RGBA')).copy()
lx, ly = round(lay['left'] * W), round(lay['top'] * H)
built = np.asarray(Image.open(ROOT / 'art/incoming/TC-01.webp').convert('RGB').resize((W, H)))
h, w = L.shape[:2]
hole = ((yn > 900) & (xn > 1200) & river)[ly:ly + h, lx:lx + w] & (L[..., 3] < 255)
L[hole, :3] = built[ly:ly + h, lx:lx + w][hole]
L[hole, 3] = 255
Image.fromarray(L).save(layer_path, 'WEBP', quality=92)
print(f'water repainted on {m.mean():.0%} of the base')
