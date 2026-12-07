#!/usr/bin/env python3
"""Place hand-picked cut-outs of an upgraded structure over the footprint of the structure they replace.

The Studio's image editor can draw a nice stone wall from a crop of the palisade, but it doesn't keep the
position. So each edit (drawn on flat parchment) is cut out and fitted to the bounding box of the matching
piece of the old structure; the result is a full-size image of the built painting with the new pieces pasted
in, plus a mask, ready for the "mask" option of an upgrade in tools/town_layers.py.

    python3 tools/town_upgrade.py art/towns/english_upgrade.json
"""
import json, sys
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent


def cut(path, tol=50, dewater=False):
    im = np.asarray(Image.open(path).convert("RGB")).astype(int)
    border = np.concatenate([im[0], im[-1], im[:, 0], im[:, -1]])
    bg = np.median(border, axis=0)
    near = np.abs(im - bg).sum(-1) < tol
    lab, n = nd.label(near)
    edge = set(lab[0]) | set(lab[-1]) | set(lab[:, 0]) | set(lab[:, -1]); edge.discard(0)
    bgm = np.isin(lab, list(edge))
    fg = nd.binary_erosion(~bgm, iterations=1)
    if dewater:  # keep what floats on the water (a boat) but not the water itself: the base already has it
        r, g, b = im[..., 0], im[..., 1], im[..., 2]
        hue = np.degrees(np.arctan2(np.sqrt(3) * (g - b), 2 * r - g - b)) % 360
        sat = (im.max(-1) - im.min(-1)) / np.maximum(im.max(-1), 1)
        wat = (hue > 185) & (hue < 235) & (sat > 0.25)
        wat = nd.binary_closing(wat, iterations=2)
        wat = np.isin(nd.label(wat)[0], [l for l, n in zip(*np.unique(nd.label(wat)[0], return_counts=True)) if l and n > 3000])
        fg &= ~nd.binary_dilation(wat, iterations=2)
        fg = nd.binary_opening(fg, iterations=1)
    lab, n = nd.label(fg)
    if n > 1:
        sizes = nd.sum(fg, lab, range(1, n + 1)); fg = np.isin(lab, 1 + np.where(sizes > 0.02 * sizes.max())[0])
    ys, xs = np.where(fg)
    y0, y1, x0, x1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
    rgba = np.dstack([im[y0:y1, x0:x1], fg[y0:y1, x0:x1] * 255]).astype(np.uint8)
    return Image.fromarray(rgba, "RGBA")


def main(cfgp):
    cfg = json.loads(Path(cfgp).read_text())
    built = Image.open(ROOT / "art" / "incoming" / f"{cfg['built']}.webp").convert("RGBA")
    out = built.copy(); mask = Image.new("L", built.size, 0)
    for piece in cfg["pieces"]:
        x0, y0, x1, y1 = piece["box"]  # where the old structure's piece sat
        c = cut(piece["src"], piece.get("tol", 50), piece.get("dewater", False))
        bw, bh = x1 - x0, y1 - y0
        k = min(bw / c.width, bh / c.height)  # fit inside the old piece's box, standing on its bottom edge
        c = c.resize((max(1, round(c.width * k)), max(1, round(c.height * k))), Image.LANCZOS)
        px = x0 + (0 if piece.get("anchor") == "left" else (bw - c.width) // 2); py = y1 - c.height
        out.alpha_composite(c, (px, py))
        a = Image.new("L", built.size, 0); a.paste(c.getchannel("A").point(lambda v: 255 if v > 127 else 0), (px, py))
        mask = Image.fromarray(np.maximum(np.asarray(mask), np.asarray(a)))
    out.convert("RGB").save(ROOT / "art" / "incoming" / f"{cfg['image']}.webp", "WEBP", quality=92)
    mp = ROOT / cfg["mask"]; mp.parent.mkdir(parents=True, exist_ok=True); mask.save(mp)
    print("wrote", cfg["image"], cfg["mask"])


if __name__ == "__main__":
    main(sys.argv[1])
