#!/usr/bin/env python3
"""Give an empty town base painted grass instead of the flat, quilted fill town_fill.py leaves.

town_fill.py fills each building outline with grass patches copied from the painting, which reads as a flat,
smeared lawn once a town has few buildings. This script takes repainted pieces of the base (Qwen-Image "game"
edit, 1024 px pieces at x 0/448/896 and y 0/64, seed 11; see docs/art-pipeline.md) and puts them back:

  * the pieces are joined with narrow soft seams (middle of each overlap) rather than cross-faded, so two
    different grass textures never ghost over each other;
  * each piece's colour is matched to the original outside the building outlines, where the edit should not
    have changed anything;
  * the result replaces the base only inside the outlines (eroded a little and feathered), so the base still
    equals the built painting outside them and every building layer still joins it without a seam.

  * with --tone K the repainted grass keeps K of the original's broad shading (detail finer than TONE px
    comes from the edit), so it doesn't stand out as patches against the untouched grass next to it.

    python tools/town_meadow.py english [PIECE_DIR] [--tone 1]   # PIECE_DIR holds x0-y0.png ... x896-y64.png

Reads the quilted empty base art/incoming/<empty>.webp, writes public/assets/towns/<name>/base.webp (run it
after town_layers.py, which writes the quilted one there), and keeps the pieces in art/towns/meadow/<name>/
so the base can be made again without PIECE_DIR.
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
PIECE = 1024
XS, YS = (0, 448, 896), (0, 64)
SEAM = 48      # width of the soft join between neighbouring pieces
ERODE = 6      # keep this many px of the original just inside each outline
FEATHER = 3.0
TONE = 10.0    # gaussian sigma (px) splitting broad shading from detail


def cuts(starts, size):
    """Where one piece hands over to the next: the middle of each overlap."""
    return [(starts[i] + PIECE + starts[i + 1]) / 2 for i in range(len(starts) - 1)]


def owner_weights(starts, size):
    """(n, size) weights: piece i owns the span between its cuts, with SEAM-wide smooth joins."""
    c = cuts(starts, size)
    t = np.arange(size, dtype=float)
    w = np.ones((len(starts), size))
    for i, x in enumerate(c):
        s = np.clip((t - (x - SEAM / 2)) / SEAM, 0, 1)
        s = s * s * (3 - 2 * s)
        w[i] *= 1 - s
        w[i + 1] *= s
    return w


def main():
    args = sys.argv[1:]
    tone = 0.0
    if "--tone" in args:
        k = args.index("--tone"); tone = float(args[k + 1]); del args[k:k + 2]
    name = args[0]
    pieces = Path(args[1]) if len(args) > 1 else Path("-")
    cfg = json.loads((ROOT / "art" / "towns" / f"{name}.json").read_text())
    base_path = ROOT / "public" / "assets" / "towns" / name / "base.webp"
    keep = ROOT / "art" / "towns" / "meadow" / name
    keep.mkdir(parents=True, exist_ok=True)
    orig = np.asarray(Image.open(ROOT / "art" / "incoming" / f"{cfg['empty']}.webp").convert("RGB")).astype(float)
    H, W = orig.shape[:2]
    masks = [np.asarray(Image.open(ROOT / b["mask"]).convert("L")) > 127 for b in cfg["buildings"].values()]
    inside = np.logical_or.reduce(masks)
    m = nd.gaussian_filter(nd.binary_erosion(inside, iterations=ERODE).astype(float), FEATHER)

    wx, wy = owner_weights(XS, W), owner_weights(YS, H)
    out = np.zeros_like(orig)
    for i, x in enumerate(XS):
        for j, y in enumerate(YS):
            src = pieces / f"x{x}-y{y}.png"
            if not src.exists():
                src = keep / f"x{x}-y{y}.webp"
            p = Image.open(src).convert("RGB")
            if src.parent != keep:
                p.save(keep / f"x{x}-y{y}.webp", "WEBP", quality=92)
            p = np.asarray(p.resize((PIECE, PIECE), Image.LANCZOS)).astype(float)
            o = orig[y:y + PIECE, x:x + PIECE]
            ref = ~inside[y:y + PIECE, x:x + PIECE]
            if ref.sum() > 5000:  # colour match on what should not have changed
                gain = o[ref].mean(0) / np.maximum(p[ref].mean(0), 1)
                p = p * np.clip(gain, 0.85, 1.15)
            wgt = (wy[j, y:y + PIECE, None] * wx[i, None, x:x + PIECE])[..., None]
            out[y:y + PIECE, x:x + PIECE] += p * wgt
    if tone:
        low = lambda a: np.stack([nd.gaussian_filter(a[..., c], TONE) for c in range(3)], -1)
        out = out + tone * (low(orig) - low(out))
    res = orig * (1 - m[..., None]) + out * m[..., None]
    Image.fromarray(res.clip(0, 255).round().astype(np.uint8)).save(base_path, "WEBP", quality=92)
    outside = ~nd.binary_dilation(inside, iterations=1)
    print(f"{name}: {inside.mean():.0%} of the base repainted; outside the outlines max change "
          f"{np.abs(res - orig)[outside].max():.1f}")


if __name__ == "__main__":
    main()
