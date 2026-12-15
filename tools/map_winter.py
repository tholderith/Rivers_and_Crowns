#!/usr/bin/env python3
"""The winter version of a map: its ground, tree crowns and small map under the first snow.

The Studio repaints the map painting and its treeless ground as winter, in the same overlapping 1024 px pieces
as tools/map_canopy.py (Qwen-Image 2.1 "game" edits keep every tree, bank and rock where it was). This joins the
pieces, evens out their brightness, and cuts the crowns at exactly the places the autumn crowns were cut, so
src/data/canopy.json serves both seasons. Writes public/assets/scenes/<MAP>-winter-ground.webp,
<MAP>-winter-crowns.webp and <MAP>-winter.webp (small, for the minimap).

    python tools/map_winter.py pieces L-10 --out <folder>   # L-10-h<i>.png (with trees), L-10-g<i>.png (without)
    # studio_image: style game, reference_mode edit, one piece each, names rc-winter-L-10-h<i> / -g<i>
    # (the prompts are in art/model-provenance.json, under the files this writes)
    python tools/map_winter.py build L-10 [--pick g3=rc-winter-L-10-g3b ...]
    python tools/map_winter.py field B-01 [--pick name]     # a battlefield: <FIELD>-winter.webp

Needs Pillow, numpy and scipy.
"""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

import map_canopy as mc

P = mc.PIECE


def join(name: str, kind: str, picks: dict[str, str]) -> tuple[np.ndarray, list[Path]]:
    W, H = mc.painting(name).size
    at = mc.layout(name)
    used = [mc.find(picks.get(f'{kind}{i}', f'rc-winter-{name}-{kind}{i}')) for i in range(len(at))]
    ims = []
    for f in used:
        p = Image.open(f).convert('RGB')
        ims.append(np.asarray(p if p.size == (P, P) else p.resize((P, P), Image.LANCZOS), float))
    # one gain per piece and channel, so neighbours agree where they overlap (least squares on the logs)
    n = len(at)
    gain = np.ones((n, 3))
    for c in range(3):
        rows, rhs = [], []
        for i in range(n):
            for j in range(i + 1, n):
                x0, y0 = max(at[i][0], at[j][0]), max(at[i][1], at[j][1])
                x1, y1 = min(at[i][0], at[j][0]) + P, min(at[i][1], at[j][1]) + P
                if x1 - x0 < 32 or y1 - y0 < 32:
                    continue
                cut = lambda k: ims[k][y0 - at[k][1]:y1 - at[k][1], x0 - at[k][0]:x1 - at[k][0]]
                pa, pb = cut(i), cut(j)
                snow = (pa.min(2) > 150) & (pb.min(2) > 150)  # matched on the snow: water and woods differ too much
                if snow.sum() < 2000:
                    continue
                a, b = pa[..., c][snow].mean(), pb[..., c][snow].mean()
                r = np.zeros(n); r[i], r[j] = 1, -1
                rows.append(r); rhs.append(np.log(b / a))
        rows.append(np.ones(n)); rhs.append(0)
        gain[:, c] = np.exp(np.linalg.lstsq(np.array(rows), np.array(rhs), rcond=None)[0])
    gain /= gain.max(0)  # never brighter than painted: snow would burn out
    print(f'{name} {kind}: gains {gain.min():.2f}..{gain.max():.2f}')
    acc, wsum = np.zeros((H, W, 3)), np.zeros((H, W))
    yy, xx = np.mgrid[0:P, 0:P].astype(float)
    for (x, y), im, g in zip(at, ims, gain):
        d = np.full((P, P), 1e9)
        if x > 0: d = np.minimum(d, xx)
        if y > 0: d = np.minimum(d, yy)
        if x + P < W: d = np.minimum(d, P - 1 - xx)
        if y + P < H: d = np.minimum(d, P - 1 - yy)
        w = np.clip(np.minimum(d, 4000) + 1, 1, None) ** 6
        acc[y:y + P, x:x + P] += im * g * w[..., None]
        wsum[y:y + P, x:x + P] += w
    return acc / wsum[..., None], used


def ice(name: str, full: np.ndarray) -> np.ndarray:
    """Where the game has a ford, the water is frozen: what the pieces left blue there turns to pale ice."""
    H, W = full.shape[:2]
    rows = json.loads(mc.MAPS[name].read_text(encoding='utf-8'))['terrain']
    s = W / len(rows[0])
    tiles = np.array([[c == 'F' for c in r] for r in rows])
    yy, xx = np.minimum((np.arange(H) / s).astype(int), len(rows) - 1), np.minimum((np.arange(W) / s).astype(int), len(rows[0]) - 1)
    m = ndimage.gaussian_filter(tiles[yy][:, xx].astype(float), s * 0.3)
    r, g, b = full[..., 0], full[..., 1], full[..., 2]
    blue = np.clip((b - r - 20) / 40, 0, 1)
    frost = 0.5 + 0.5 * np.clip(ndimage.gaussian_filter(np.random.default_rng(7).normal(size=(H, W)), 14) * 26, -1, 1)
    k = (m * blue * (0.6 + 0.25 * frost))[..., None]
    return full * (1 - k) + np.array([214., 230., 246.]) * k


def save(a: np.ndarray, f: Path, size=None, quality=88):
    im = Image.fromarray(np.uint8(np.clip(a, 0, 255) + 0.5))
    if size:
        im = im.resize(size, Image.LANCZOS)
    im.save(f, 'WEBP', quality=quality, method=6)


def provenance(assets: dict[str, tuple[str, list[Path]]]):
    prov = json.loads(mc.PROV.read_text(encoding='utf-8'))
    for asset, (note, used) in assets.items():
        passes = []
        for p in used:
            j = p.with_suffix('.json')
            d = json.loads(j.read_text(encoding='utf-8')) if j.exists() else {}
            passes.append({'file': p.name, **{k: d[k] for k in ('prompt', 'seed', 'reference_mode', 'quality', 'made') if k in d}})
        prov['assets'][asset] = {'model': mc.MODEL, 'note': note, 'passes': passes}
    mc.PROV.write_text(json.dumps(prov, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')


def build(a):
    picks = dict(p.split('=', 1) for p in a.pick)
    full, used_h = join(a.name, 'h', picks)
    ground, used_g = join(a.name, 'g', picks)
    H, W = full.shape[:2]
    full = ice(a.name, full)
    # only the ground under the trees comes from the treeless pieces; everything in the open is the painting itself
    core = np.asarray(Image.open(mc.KEEP / f'{a.name}-crownmask.png').convert('L')) > 127
    near = ndimage.binary_dilation(core, iterations=14) & ~ndimage.binary_dilation(core, iterations=4)
    ground *= full[near].mean(0) / ground[near].mean(0)
    m = np.clip(ndimage.gaussian_filter(ndimage.binary_dilation(core, iterations=3).astype(float), 2), 0, 1)[..., None]
    ground = ground * m + full * (1 - m)
    save(ground, mc.SCENES / f'{a.name}-winter-ground.webp')
    save(full, mc.SCENES / f'{a.name}-winter.webp', (640, round(640 * H / W)), 85)
    d = json.loads(mc.DATA.read_text(encoding='utf-8'))[a.name]
    old = np.asarray(Image.open(mc.ROOT / 'public/assets' / d['atlas']).convert('RGBA'))
    atlas = old.copy()
    hd = 1 / d['scale']
    for ax, ay, w, h, x, y, _ in d['pieces']:
        X, Y = round(x * hd), round(y * hd)
        part = np.pad(full[Y:Y + h, X:X + w], ((mc.PAD, mc.PAD), (mc.PAD, mc.PAD), (0, 0)), mode='edge')
        atlas[ay - mc.PAD:ay + h + mc.PAD, ax - mc.PAD:ax + w + mc.PAD, :3] = np.uint8(np.clip(part, 0, 255) + 0.5)
    atlas[old[..., 3] == 0] = 0
    Image.fromarray(atlas, 'RGBA').save(mc.SCENES / f'{a.name}-winter-crowns.webp', quality=88, method=6, exact=True)
    s = 'public/assets/scenes/' + a.name
    provenance({f'{s}-winter-ground.webp': ('the ground under the trees, repainted as winter in pieces (tools/map_winter.py)', used_g),
                f'{s}-winter-crowns.webp': ('the map repainted as winter in pieces; the crowns cut where the autumn ones were', used_h),
                f'{s}-winter.webp': ('the same, small, for the minimap', used_h)})


def field(a):
    f = mc.find(a.pick[0] if a.pick else f'rc-winter-{a.name}')
    size = Image.open(mc.SCENES / f'{a.name}.webp').size
    Image.open(f).convert('RGB').resize(size, Image.LANCZOS).save(mc.SCENES / f'{a.name}-winter.webp', 'WEBP', quality=88, method=6)
    provenance({f'public/assets/scenes/{a.name}-winter.webp': ('the battlefield repainted as winter', [f])})
    print(a.name, '<-', f.name)


def pieces(a):
    out = Path(a.out); out.mkdir(parents=True, exist_ok=True)
    g = Image.open(mc.SCENES / f'{a.name}-ground.webp').convert('RGB')
    for i, (x, y) in enumerate(mc.layout(a.name)):
        mc.painting(a.name).crop((x, y, x + P, y + P)).save(out / f'{a.name}-h{i}.png')
        g.crop((x, y, x + P, y + P)).save(out / f'{a.name}-g{i}.png')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cmd', choices=['pieces', 'build', 'field'])
    ap.add_argument('name')
    ap.add_argument('--out', default='.')
    ap.add_argument('--pick', nargs='*', default=[])
    a = ap.parse_args()
    {'pieces': pieces, 'build': build, 'field': field}[a.cmd](a)
