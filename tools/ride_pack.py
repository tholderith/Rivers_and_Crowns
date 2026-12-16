#!/usr/bin/env python3
"""Pack a rider's gallop: five views, a standing picture and six gallop frames each, into one sheet.

The pictures come from the Studio (Qwen-Image 2.1 "game" edits; the wording is in tools/ride_README.md), each view's
frames edited from one master so the rider and the horse's body stay the same and only the legs and tail change.

    python tools/ride_pack.py collect fr-elise        # newest Studio pictures rc-<hero>-<view>-<frame> -> art/ride/<hero>/
    python tools/ride_pack.py collect en-captain --pick ne-c=<part of a file name> ...
    python tools/ride_pack.py build [--preview DIR]   # art/ride/* -> public/assets/sprites/heroes/<hero>-ride.webp, src/data/ride.json

build, for every hero: cuts each picture out, lines the frames of a view up on the rider, scales the views to one size
by how tall the horse and rider stand, tips the horse nose down as the front feet land and nose up as the hind feet
do, sets the landing feet on the ground and lifts the horse between them, and paints a soft shadow that stays on the
ground. Views: e (side), se and ne (three-quarter, towards and away), s and n (straight towards and away); the map
mirrors e, se and ne for the other side. Needs Pillow, numpy and scipy.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cut_sprites import background_mask  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
STUDIO = Path.home() / 'Pictures' / 'Osprey Studio'
RIDE = ROOT / 'art/ride'
MODEL = "Qwen-Image 2.1 (Osprey Studio 'game' style)"
# the drawn frames of each view
DRAWN = {'e': 'stand a b c d e f', 'se': 'stand a b c d e f', 'ne': 'stand a b c d e f', 's': 'stand l d', 'n': 'stand l a'}
# one stride, six frames: from the side the six phases of a gallop; straight on, two bounds, the second mirrored ('-')
STRIDE = {'e': 'a b c d e f', 'se': 'a b c d e f', 'ne': 'a b c d e f', 's': 'd l stand d- l- stand', 'n': 'a l stand a- l- stand'}
PITCH = {'e': {'b': -2.5, 'c': -1, 'd': 1, 'e': 3, 'f': 2}, 'se': {'b': -2, 'd': 1, 'e': 2, 'f': 1}, 'ne': {'b': -2, 'd': 1, 'e': 2, 'f': 1}}
SIZE = {'e': 1.0, 'se': 1.0, 'ne': 1.03, 's': 1.02, 'n': 1.05}  # by eye, on top of the standing height
LIFT = {'a': 0.020, 'b': 0, 'c': 0.010, 'd': 0.030, 'e': 0, 'f': 0.010, 'l': 0.010, 'stand': 0}  # off the ground, in standing heights
FIGURE = 330  # standing height in the sheet, px (as tall as the other heroes' sprites)
SHADOW = {'e': (0.66, 0.085, 0, 2), 'se': (0.60, 0.12, 12, 10), 'ne': (0.56, 0.12, -14, 18), 's': (0.30, 0.13, 0, 6), 'n': (0.30, 0.13, 0, 6)}  # width, height, turn, how far above the lowest hoof


# background closed in by the reins and legs is only looked for below this much of the figure: above it, what matches
# the background is the blaze on the horse's face or a pale coat
HOLES = {'e': 0.37, 'se': 0.395, 'ne': 0.2, 's': 0.64, 'n': 0.64}


def cut(p: Path, view: str) -> Image.Image:
    a = np.array(Image.open(p).convert('RGBA'))
    bg = background_mask(a, 34)
    base = np.median(a[bg][:, :3].astype(float), axis=0)
    # background closed in by legs, reins and tail: flat and exactly the background's colour (a pale coat is not)
    d = np.sqrt(((a[..., :3].astype(float) - base) ** 2).sum(-1))
    ys = np.nonzero((~bg).any(1))[0]
    low = np.zeros(bg.shape, bool); low[int(ys.min() + (ys.max() - ys.min()) * HOLES[view]):] = True
    lab, n = nd.label((d < 17) & ~bg & low)
    if n:
        big = nd.sum(d < 17, lab, range(1, n + 1)) >= 60
        hole = np.isin(lab, 1 + np.nonzero(big)[0])
        bg |= nd.binary_dilation(hole, iterations=2) & (d < 60)
    # one figure: drop specks
    lab, n = nd.label(nd.binary_dilation(~bg, iterations=3))
    keep = 1 + int(np.argmax(nd.sum(~bg, lab, range(1, n + 1))))
    a[bg | (lab != keep), 3] = 0
    # the rim is a blend with the background: take the background's share out
    rim = (a[..., 3] > 0) & nd.binary_dilation(a[..., 3] == 0, iterations=1) & (d < 70)
    a[rim, 3] = 0
    return Image.fromarray(a)


def box(im: Image.Image):
    ys, xs = np.nonzero(np.asarray(im)[..., 3] > 128)
    return int(xs.min()), int(ys.min()), int(xs.max()), int(ys.max())


def rider_offset(ref: Image.Image, im: Image.Image) -> tuple[int, int]:
    """How far `im` is shifted from `ref`, matched on the rider (the top third of the figure, the part that never changes)."""
    x0, y0, x1, y1 = box(ref)
    y1 = y0 + int((y1 - y0) * 0.36)
    M = 60  # how far to look
    grey = lambda i: np.pad(np.where(np.asarray(i)[..., 3] > 128, np.asarray(i.convert('L'), float), 128.0), M * 2, constant_values=128.0)
    r = grey(ref)[y0 + M * 2:y1 + M * 2, x0 + M * 2:x1 + M * 2][::3, ::3]
    g = grey(im)
    at = (0, max(-M, min(M, box(im)[1] - y0)))
    best = 1e18
    for step, span in ((6, 54), (2, 6), (1, 2)):
        cx, cy = at
        for dy in range(cy - span, cy + span + 1, step):
            for dx in range(cx - span, cx + span + 1, step):
                yy, xx = y0 + dy + M * 2, x0 + dx + M * 2
                s = g[yy:yy + y1 - y0, xx:xx + x1 - x0][::3, ::3]
                if s.shape != r.shape:
                    continue
                e = np.abs(s - r).mean()
                if e < best:
                    best, at = e, (dx, dy)
    return at


def build_hero(hero: str, preview: Path | None):
    src = RIDE / hero
    ims = {v: {f: cut(src / f'{v}-{f}.webp', v) for f in DRAWN[v].split()} for v in DRAWN}
    tall = {}
    for v in ims:
        x0, y0, x1, y1 = box(ims[v]['stand'])
        tall[v] = y1 - y0
    # every picture on a big canvas: the standing horse's feet on the ground line, the rider in the middle
    C, G = 1600, 1200
    placed = {}
    for v, frames in ims.items():
        ref = frames['stand']
        x0, y0, x1, y1 = box(ref)
        a = np.asarray(ref)[..., 3] > 128
        body = np.nonzero(a[y0 + int((y1 - y0) * .55):y0 + int((y1 - y0) * .72)].any(0))[0]
        cx = (body.min() + body.max()) / 2 if v in ('s', 'n') else float(np.nonzero(a[y0:y0 + int((y1 - y0) * .35)])[1].mean())
        if v in ('e', 'se', 'ne'):  # between the rider and the middle of the legs
            legs = np.nonzero(a[y1 - int((y1 - y0) * .1):y1 + 1].any(0))[0]
            cx = cx * .15 + (legs.min() + legs.max()) / 2 * .85
        k = FIGURE / tall[v] * SIZE[v] * 2  # worked at twice the final size
        off = {f: rider_offset(ref, im) for f, im in frames.items()}
        feet = {f: box(im)[3] - off[f][1] for f, im in frames.items()}
        ground = y1
        drop = {'stand': 0.0}
        if v in ('e', 'se', 'ne'):
            ob, oe = ground - feet['b'], ground - feet['e']  # what sets the landing feet on the ground
            drop.update(b=ob, c=ob + (oe - ob) / 3, d=ob + (oe - ob) * 2 / 3, e=oe, f=oe + (ob - oe) / 3, a=oe + (ob - oe) * 2 / 3)
        for f, im in frames.items():
            dy = drop.get(f, 0.0) - LIFT[f] * tall[v]
            for flip in ((False, True) if v in ('s', 'n') else (False,)):
                fig = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
                px, py = (cx + off[f][0]) * k, (ground + off[f][1] - dy) * k
                can = Image.new('RGBA', (C, G + 200), (0, 0, 0, 0))
                if flip:
                    fig = fig.transpose(Image.FLIP_LEFT_RIGHT); px = fig.width - px
                can.paste(fig, (round(C / 2 - px), round(G - py)))
                turn = PITCH.get(v, {}).get(f, 0)
                if turn:
                    can = can.rotate(turn, Image.BICUBIC, center=(C / 2, G - FIGURE * 0.9))
                placed[v, f + ('-' if flip else '')] = (can, LIFT[f])
    # one cell size for the whole sheet
    L = T = R = 0
    for can, _ in placed.values():
        x0, y0, x1, _ = box(can)
        L, R, T = max(L, C / 2 - x0), max(R, x1 - C / 2), max(T, G - y0)
    half, up, down = int(max(L, R) / 2) + 4, int(T / 2) + 4, 26
    w, h = half * 2, up + down
    cols = 7
    sheet = Image.new('RGBA', (w * cols, h * len(DRAWN)), (0, 0, 0, 0))
    for r, v in enumerate(DRAWN):
        for c, f in enumerate(['stand', *STRIDE[v].split()]):
            can, lift = placed[v, f]
            sw, sh, turn, above = SHADOW[v]
            air = 1 - lift * 3.2
            q = 4
            sd = Image.new('L', (w * q // 2, h * q // 2), 0)
            mx, my = w * q / 4, (up - above) * q / 2
            ImageDraw.Draw(sd).ellipse((mx - sw * FIGURE * air * q / 4, my - sh * FIGURE * air * q / 4, mx + sw * FIGURE * air * q / 4, my + sh * FIGURE * air * q / 4), fill=int(112 * (0.45 + 0.55 * air)))
            if turn:
                sd = sd.rotate(-turn, Image.BICUBIC, center=(mx, my))
            sd = sd.resize((w, h), Image.LANCZOS)
            cell = Image.new('RGBA', (w, h), (22, 22, 14, 0)); cell.putalpha(sd)
            fig = can.crop((C // 2 - half * 2, G - up * 2, C // 2 + half * 2, G + down * 2)).resize((w, h), Image.LANCZOS)
            cell.alpha_composite(fig)
            sheet.paste(cell, (c * w, r * h))
    out = ROOT / f'public/assets/sprites/heroes/{hero}-ride.webp'
    sheet.save(out, 'WEBP', quality=90, method=6)
    print(f'{hero}: {sheet.width}x{sheet.height}, cell {w}x{h}, {out.stat().st_size // 1024} KB')
    if preview:
        bg = Image.new('RGB', sheet.size, (255, 0, 255)); bg.paste(sheet, (0, 0), sheet); bg.save(preview / f'{hero}-sheet.png')
    return {'w': w, 'h': h, 'ax': 0.5, 'ay': round(up / h, 4), 'figure': FIGURE, 'views': {v: i for i, v in enumerate(DRAWN)}}


def collect(hero: str, picks: dict[str, str]):
    out = RIDE / hero
    out.mkdir(parents=True, exist_ok=True)
    prov = json.loads((ROOT / 'art/model-provenance.json').read_text(encoding='utf-8'))
    passes = []
    for v, fs in DRAWN.items():
        for f in fs.split():
            want = picks.get(f'{v}-{f}')
            hits = sorted(STUDIO.glob(f'*{want}*.png' if want else f'*_game_rc-{hero}-{v}-{f}_s*.png'))
            if not hits:
                raise SystemExit(f'no picture for {hero} {v}-{f}')
            p = hits[-1]
            Image.open(p).convert('RGB').save(out / f'{v}-{f}.webp', 'WEBP', quality=95, method=6)
            j = p.with_suffix('.json')
            d = json.loads(j.read_text(encoding='utf-8')) if j.exists() else {}
            passes.append({'file': p.name, **{k: d[k] for k in ('prompt', 'seed', 'reference_mode', 'quality', 'made') if k in d}})
    prov['assets'][f'public/assets/sprites/heroes/{hero}-ride.webp'] = {'model': MODEL, 'note': 'gallop frames in five views, packed by tools/ride_pack.py (sources in art/ride)', 'passes': passes}
    (ROOT / 'art/model-provenance.json').write_text(json.dumps(prov, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')
    print(f'{hero}: {len(passes)} pictures')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cmd', choices=['collect', 'build'])
    ap.add_argument('hero', nargs='?')
    ap.add_argument('--pick', nargs='*', default=[])
    ap.add_argument('--preview', type=Path)
    a = ap.parse_args()
    if a.cmd == 'collect':
        collect(a.hero, dict(p.split('=', 1) for p in a.pick))
    else:
        f = ROOT / 'src/data/ride.json'
        data = json.loads(f.read_text(encoding='utf-8')) if f.exists() else {}
        for d in sorted(p.name for p in RIDE.iterdir() if p.is_dir() and (not a.hero or p.name == a.hero)):
            data[d] = build_hero(d, a.preview)
        f.write_text(json.dumps(data, indent=1) + '\n', encoding='utf-8')
