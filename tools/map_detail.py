#!/usr/bin/env python3
"""Paint a map at full size from a ~1 megapixel painting: upscale it, have the Studio redraw it in overlapping
pieces with more detail, and stitch the pieces back along seams where they differ least.

    python tools/map_detail.py cut  PAINTING --size 3072x2048 --out DIR     # up.png and piece-R-C.png (1152 px)
    # studio_image, style game, reference_mode edit, each piece: "keep this picture exactly ... only sharper"
    python tools/map_detail.py stitch DIR --pieces 'R-C=path' ...           # writes DIR/stitched.png

Each redrawn piece is first matched in colour to its part of the upscale (mean and spread per channel), so one
piece doesn't come back bluer than its neighbour. Neighbouring pieces are joined along the path through their
overlap where the two differ least (dynamic programming, as in image quilting), with a few pixels of feathering,
so a tree drawn twice slightly differently shows once, not as a ghost. Look at the joins at full size.
"""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

PIECE = 1152


def grid(size):
    w, h = size
    xs = list(range(0, w - PIECE + 1, 960)) or [0]
    if xs[-1] + PIECE < w:
        xs.append(w - PIECE)
    ys = list(range(0, h - PIECE + 1, 896)) or [0]
    if ys[-1] + PIECE < h:
        ys.append(h - PIECE)
    return xs, ys


def cut(a):
    w, h = map(int, a.size.split('x'))
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    up = Image.open(a.painting).convert('RGB').resize((w, h), Image.LANCZOS)
    up.save(out / 'up.png')
    xs, ys = grid((w, h))
    for r, y in enumerate(ys):
        for c, x in enumerate(xs):
            up.crop((x, y, x + PIECE, y + PIECE)).save(out / f'piece-{r}-{c}.png')
    print(f'{len(ys)} rows x {len(xs)} columns of {PIECE} px pieces at x {xs}, y {ys}')


def match(piece, ref):
    """Match each channel's mean and spread to the reference."""
    p, q = piece.astype(float), ref.astype(float)
    for i in range(3):
        ps, qs = p[..., i].std() or 1, q[..., i].std()
        p[..., i] = (p[..., i] - p[..., i].mean()) / ps * qs + q[..., i].mean()
    return np.clip(p, 0, 255)


def seam_mask(err):
    """For an overlap (rows x cols) of squared differences, a 0/1 mask: 1 left of the cheapest top-to-bottom path."""
    h, w = err.shape
    cost = err.copy()
    for y in range(1, h):
        prev = cost[y - 1]
        best = np.minimum(prev, np.minimum(np.r_[np.inf, prev[:-1]], np.r_[prev[1:], np.inf]))
        cost[y] += best
    path = np.zeros(h, int)
    path[-1] = int(cost[-1].argmin())
    for y in range(h - 2, -1, -1):
        x = path[y + 1]
        lo, hi = max(0, x - 1), min(w, x + 2)
        path[y] = lo + int(cost[y, lo:hi].argmin())
    m = np.zeros((h, w))
    for y in range(h):
        m[y, :path[y]] = 1
    return ndimage.gaussian_filter(m, 3)


def join(a_img, b_img, overlap, vertical):
    """Join two images that overlap by `overlap` px: side by side (vertical seam) or one above the other."""
    if not vertical:
        a_img, b_img = a_img.transpose(1, 0, 2), b_img.transpose(1, 0, 2)
    oa, ob = a_img[:, -overlap:], b_img[:, :overlap]
    err = ((oa - ob) ** 2).sum(-1)
    err = ndimage.gaussian_filter(err, 1.5)
    m = seam_mask(err)[..., None]
    # two bands: the broad tone cross-fades over the whole overlap (no step in flat water), the fine detail follows
    # the seam (no ghosted trees)
    blur = lambda x: np.stack([ndimage.gaussian_filter(x[..., i], 16) for i in range(3)], -1)
    la, lb = blur(oa), blur(ob)
    ramp = np.linspace(1, 0, overlap)[None, :, None]
    mid = (la * ramp + lb * (1 - ramp)) + ((oa - la) * m + (ob - lb) * (1 - m))
    out = np.concatenate([a_img[:, :-overlap], mid, b_img[:, overlap:]], axis=1)
    return out if vertical else out.transpose(1, 0, 2)


def stitch(a):
    d = Path(a.dir)
    up = np.asarray(Image.open(d / 'up.png').convert('RGB'))
    h, w = up.shape[:2]
    xs, ys = grid((w, h))
    given = dict(p.split('=', 1) for p in a.pieces)
    rows = []
    for r, y in enumerate(ys):
        row = None
        for c, x in enumerate(xs):
            ref = up[y:y + PIECE, x:x + PIECE]
            src = given.get(f'{r}-{c}')
            if src:
                pc = np.asarray(Image.open(src).convert('RGB').resize((PIECE, PIECE), Image.LANCZOS))
                pc = match(pc, ref)
            else:
                pc = ref.astype(float)
            if row is None:
                row = pc
            else:
                ov = xs[c - 1] + PIECE - x
                row = join(row, pc, ov, vertical=True)
        rows.append(row)
    img = rows[0]
    for r in range(1, len(rows)):
        ov = ys[r - 1] + PIECE - ys[r]
        img = join(img, rows[r], ov, vertical=False)
    Image.fromarray(np.clip(img, 0, 255).astype(np.uint8)).save(d / 'stitched.png')
    print('wrote', d / 'stitched.png', img.shape[1], 'x', img.shape[0])


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('cut')
    c.add_argument('painting')
    c.add_argument('--size', default='3072x2048')
    c.add_argument('--out', required=True)
    s = sub.add_parser('stitch')
    s.add_argument('dir')
    s.add_argument('--pieces', nargs='*', default=[])
    a = ap.parse_args()
    cut(a) if a.cmd == 'cut' else stitch(a)


if __name__ == '__main__':
    main()
