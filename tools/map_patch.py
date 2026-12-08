#!/usr/bin/env python3
"""Paste a Studio edit of a piece of a map painting back in place: resized to the piece, matched in colour to it,
and faded in over its outer `--feather` pixels so the join doesn't show.

    python tools/map_patch.py PAINTING PATCH X Y W H --out OUT [--feather 48]
"""
import argparse

import numpy as np
from PIL import Image
from scipy import ndimage


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('painting')
    ap.add_argument('patch')
    ap.add_argument('box', nargs=4, type=int, help='x y w h of the piece the patch was made from')
    ap.add_argument('--out', required=True)
    ap.add_argument('--feather', type=int, default=48)
    a = ap.parse_args()
    x, y, w, h = a.box
    base = np.asarray(Image.open(a.painting).convert('RGB')).astype(float)
    ref = base[y:y + h, x:x + w]
    p = np.asarray(Image.open(a.patch).convert('RGB').resize((w, h), Image.LANCZOS)).astype(float)
    # match the broad tone to the original piece near its edges, where the patch should be unchanged
    edge = np.zeros((h, w), bool)
    f = a.feather
    edge[:f], edge[-f:], edge[:, :f], edge[:, -f:] = True, True, True, True
    for i in range(3):
        p[..., i] += ref[..., i][edge].mean() - p[..., i][edge].mean()
    m = np.ones((h, w))
    m[:f], m[-f:], m[:, :f], m[:, -f:] = 0, 0, 0, 0
    m = ndimage.gaussian_filter(m, f / 3)[..., None]
    base[y:y + h, x:x + w] = p * m + ref * (1 - m)
    Image.fromarray(np.clip(base, 0, 255).astype(np.uint8)).save(a.out)


if __name__ == '__main__':
    main()
