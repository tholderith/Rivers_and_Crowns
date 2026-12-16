#!/usr/bin/env python3
"""Pack every hero's walk frames into one strip, and work out how to draw them the idle sprite's size.

Reads art/walk/<heroId>/frame-*.webp (tools/walk_normalise.py writes them), writes
public/assets/sprites/heroes/<heroId>-walk.webp (the frames side by side) and src/data/walk.json: per hero the
number of frames, their size, the scale that gives the walking figure the standing figure's height, and the
anchor that puts its planted foot and its upper body where the standing figure has them. So a hero neither
shrinks nor jumps when it starts walking.

    python tools/walk_pack.py            # all heroes
    python tools/walk_pack.py --idle en-captain <studio png> --raw art/incoming/walk-en-captain/raw/pose-*.webp
                                         # first make the idle sprite from a standing pose drawn like the walk

Needs Pillow, numpy and scipy.
"""
import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from walk_normalise import cut_figures, solid_box  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
FRAMES = ROOT / 'art/walk'
HEROES = ROOT / 'public/assets/sprites/heroes'
ANCHOR = (0.5, 0.92)  # the idle sprite's, in src/render/mapView.ts


def make_idle(hero: str, pose: Path, raws: list[Path], join: int):
    """The idle sprite from a pose drawn like the walk poses (`raws`): same cut, the old figure's height."""
    old = np.array(Image.open(HEROES / f'{hero}.webp').convert('RGBA'))
    t, b, _ = solid_box(old[..., 3])
    hs = [solid_box(cut_figures(np.array(Image.open(p).convert('RGBA')), 38, 1, join)[0][..., 3]) for p in raws]
    k = (b - t) / float(np.median([y1 - y0 for y0, y1, _ in hs]))
    fig = Image.fromarray(cut_figures(np.array(Image.open(pose).convert('RGBA')), 38, 1, join)[0])
    fig = fig.resize((round(fig.width * k), round(fig.height * k)), Image.LANCZOS)
    a = np.array(fig)
    ys, xs = np.nonzero(a[..., 3] > 8)
    fig = fig.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
    canvas = Image.new('RGBA', (max(fig.width, old.shape[1]), max(fig.height, old.shape[0])), (0, 0, 0, 0))
    canvas.alpha_composite(fig, ((canvas.width - fig.width) // 2, canvas.height - fig.height))
    canvas.save(HEROES / f'{hero}.webp', 'WEBP', quality=92, method=6)
    print(f'{hero}: idle {old.shape[1]}x{old.shape[0]} -> {canvas.width}x{canvas.height}')


def pack():
    data = {}
    riders = json.loads((ROOT / 'src/data/ride.json').read_text(encoding='utf8'))  # they gallop: tools/ride_pack.py
    for d in sorted(p for p in FRAMES.iterdir() if p.is_dir()):
        hero = d.name
        if hero in riders:
            continue
        frames = [Image.open(f).convert('RGBA') for f in sorted(d.glob('frame-*.webp'))]
        w, h = frames[0].size
        assert all(f.size == (w, h) for f in frames), hero
        strip = Image.new('RGBA', (w * len(frames), h), (0, 0, 0, 0))
        for i, f in enumerate(frames):
            strip.paste(f, (i * w, 0))
        strip.save(HEROES / f'{hero}-walk.webp', 'WEBP', quality=90, method=6)
        idle = np.array(Image.open(HEROES / f'{hero}.webp').convert('RGBA'))[..., 3]
        it, ib, icx = solid_box(idle)
        boxes = [solid_box(np.array(f)[..., 3]) for f in frames]
        foot = float(np.median([b for _, b, _ in boxes]))
        cx = float(np.median([c for _, _, c in boxes]))
        s = (ib - it) / float(np.median([b - t for t, b, _ in boxes]))
        ax = (cx - (icx - ANCHOR[0] * idle.shape[1]) / s) / w
        ay = (foot - (ib - ANCHOR[1] * idle.shape[0]) / s) / h
        data[hero] = {'n': len(frames), 'w': w, 'h': h, 'scale': round(s, 4), 'ax': round(ax, 4), 'ay': round(ay, 4)}
        print(hero, data[hero])
    (ROOT / 'src/data/walk.json').write_text(json.dumps(data, indent=1) + '\n', encoding='utf8')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--idle', nargs=2, metavar=('HERO', 'POSE'))
    ap.add_argument('--raw', nargs='*', type=Path, default=[])
    ap.add_argument('--join', type=int, default=10)
    a = ap.parse_args()
    if a.idle:
        make_idle(a.idle[0], Path(a.idle[1]), a.raw, a.join)
    pack()
