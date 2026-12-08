#!/usr/bin/env python3
"""Turn generated walk poses into the game's walk-cycle frames.

Input is either six images, one pose each, in cycle order (the Studio `edit` pipeline in
tools/walk_README.md), or one sheet with all six poses side by side (the old 4:1 Nano Banana
sheets in art/incoming/walk-sheet-*.webp). Each pose is on a flat parchment background.

For every pose: cut the figure out of the background (tools/cut_sprites.py's edge flood fill,
then painted ground shadows become real half-transparent shadows), drop specks, then

  * scale ALL frames by one factor, chosen so the median figure height is --size times the
    idle sprite's figure height (one factor, so the natural rise and fall of the stride is
    kept). The default 1.045 is what the existing frames use: the game draws a walk frame's
    whole canvas at 95% of the idle sprite's height, so a slightly larger figure comes out
    about the same size on screen
  * align them on a common baseline: the lowest solid pixel (the planted foot) sits 5 px
    above the bottom edge, as in the existing frames
  * centre them on the upper body: the centroid of the top half of the figure is placed
    where the idle sprite has it (relative to the image centre), so the hero does not jump
    sideways when the game swaps the idle sprite for the walk frames (both are anchored at
    the horizontal centre)
  * pad every frame to one common canvas, sized like the existing frames, and write
    frame-1.webp .. frame-6.webp (RGBA WebP, quality 90)

    python tools/walk_normalise.py hd-pathfinder f1.png f2.png f3.png f4.png f5.png f6.png \\
        --out art/incoming/walk-trial/hd-pathfinder/frames
    python tools/walk_normalise.py hd-pathfinder art/incoming/walk-sheet-hd-pathfinder.webp \\
        --out /tmp/check

Needs Pillow, numpy and scipy.
"""
import argparse
import sys
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cut_sprites import background_mask, soften_shadows  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SOLID = 200       # alpha above this counts as the figure itself (shadows stay below ~190)
PAD = 4           # transparent margin left, right and top
FOOT_PAD = 5      # rows between the planted foot and the bottom edge (existing frames: 4-5)


def cut_figures(im: np.ndarray, tolerance: float, expect: int, join: int = 10) -> list[np.ndarray]:
    """Cut the figures out of one image: returns `expect` RGBA crops, left to right."""
    bg = background_mask(im, tolerance)
    base = np.median(im[..., :3][bg].astype(np.float32), axis=0) if bg.any() else np.zeros(3, np.float32)
    im = im.copy()
    im[bg, 3] = 0
    fg = ~bg
    # pieces close together are one figure (a musket barrel crossing a gap, a lifted foot)
    labels, n = ndimage.label(ndimage.binary_dilation(fg, iterations=join))
    objs = []
    for i, sl in enumerate(ndimage.find_objects(labels)):
        mine = (labels[sl] == i + 1) & fg[sl]
        objs.append((int(mine.sum()), sl, i + 1))
    objs.sort(key=lambda o: -o[0])
    if len(objs) < expect:
        raise SystemExit(f"found {len(objs)} figures, expected {expect}: try another --tolerance")
    biggest = objs[0][0]
    keep = [o for o in objs[:expect] if o[0] >= 0.3 * biggest]
    if len(keep) < expect:
        raise SystemExit(f"only {len(keep)} figures are of a similar size, expected {expect}")
    keep.sort(key=lambda o: o[1][1].start)  # left to right
    out = []
    for _, (ys, xs), lab in keep:
        crop = im[ys, xs].copy()
        mine = (labels[ys, xs] == lab) & fg[ys, xs]
        crop[..., 3] = np.where(mine, crop[..., 3], 0)
        soften_shadows(crop, ~mine, base, from_row=int(crop.shape[0] * 0.6))
        out.append(crop)
    return out


def solid_box(a: np.ndarray) -> tuple[int, int, float]:
    """Top row, bottom row and upper-body centre x of the solid part of an alpha channel."""
    ys, xs = np.nonzero(a > SOLID)
    top, bottom = int(ys.min()), int(ys.max())
    upper = ys < top + (bottom - top) * 0.5
    return top, bottom, float(xs[upper].mean())


def normalise(hero: str, inputs: list[Path], out_dir: Path, tolerance: float = 38, size: float = 1.045, join: int = 10) -> list[Path]:
    idle = np.array(Image.open(ROOT / "public/assets/sprites/heroes" / f"{hero}.webp").convert("RGBA"))
    i_top, i_bot, i_cx = solid_box(idle[..., 3])
    idle_h = i_bot - i_top
    idle_dx = i_cx - idle.shape[1] / 2  # upper body sits this far right of the image centre

    if len(inputs) == 1:
        figs = cut_figures(np.array(Image.open(inputs[0]).convert("RGBA")), tolerance, 6)
    else:
        figs = [cut_figures(np.array(Image.open(p).convert("RGBA")), tolerance, 1, join)[0] for p in inputs]

    heights = [solid_box(f[..., 3])[1] - solid_box(f[..., 3])[0] for f in figs]
    k = size * idle_h / float(np.median(heights))
    frames = []
    for f in figs:
        img = Image.fromarray(f)
        img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.LANCZOS)
        a = np.array(img)
        top, bottom, cx = solid_box(a[..., 3])
        ys, xs = np.nonzero(a[..., 3] > 8)
        frames.append(dict(img=img, bottom=bottom, cx=cx,
                           left=int(xs.min()), right=int(xs.max()), top=int(ys.min()), low=int(ys.max())))

    # common canvas: each upper body goes to the anchor x = W/2 + idle_dx (scaled like the
    # figure), the same place relative to the centre as on the idle sprite
    idle_dx *= size
    half_l = max(fr["cx"] - fr["left"] for fr in frames)
    half_r = max(fr["right"] - fr["cx"] for fr in frames)
    # canvas wide enough that anchor = W/2 + idle_dx fits both sides
    W = int(np.ceil(2 * max(half_l + idle_dx, half_r - idle_dx))) + 2 * PAD
    anchor_x = W / 2 + idle_dx
    above = max(fr["bottom"] - fr["top"] for fr in frames)     # tallest figure above its foot
    below = max(fr["low"] - fr["bottom"] for fr in frames)     # shadow below the foot
    foot_y = PAD + above
    H = foot_y + max(FOOT_PAD, below + 1) + 1

    out_dir.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, fr in enumerate(frames, 1):
        canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
        canvas.alpha_composite(fr["img"], (round(anchor_x - fr["cx"]), foot_y - fr["bottom"]))
        p = out_dir / f"frame-{i}.webp"
        canvas.save(p, "WEBP", quality=90, method=6)
        paths.append(p)
    print(f"{hero}: {len(frames)} frames, scale {k:.3f}, canvas {W}x{H} -> {out_dir}")
    return paths


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("hero", help="hero id, e.g. hd-pathfinder (its idle sprite sets size and centre)")
    ap.add_argument("inputs", type=Path, nargs="+", help="six pose images in cycle order, or one sheet of six")
    ap.add_argument("--out", type=Path, required=True, help="folder for frame-1..6.webp")
    ap.add_argument("--tolerance", type=float, default=38, help="colour distance counted as background (default 38)")
    ap.add_argument("--join", type=int, default=10, help="pixels of gap still counted as one figure (default 10; raise it for a group the edit spread apart)")
    ap.add_argument("--size", type=float, default=1.045, help="figure height relative to the idle sprite's (default 1.045, as the existing frames)")
    a = ap.parse_args()
    if len(a.inputs) not in (1, 6):
        ap.error("give six pose images, or one sheet")
    normalise(a.hero, a.inputs, a.out, a.tolerance, a.size, a.join)
