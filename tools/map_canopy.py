#!/usr/bin/env python3
"""Split a map painting into the ground and the tree crowns, so heroes and objects can stand under the trees.

The Studio takes every tree off the painting (Qwen-Image 2.1 edits keep everything else pixel for pixel), in
overlapping 1024 px pieces. The difference between the painting and the treeless version is where the trees
are. From that this tool writes:

- public/assets/scenes/<MAP>-ground.webp: the painting with the ground under the trees painted in (the
  treeless edit inside the trees, the original painting everywhere else);
- public/assets/scenes/<MAP>-crowns.webp: an atlas of the crowns, cut into pieces half a tile wide, one per
  tile row of where their trees stand, so the map can draw each piece in order with the objects and heroes;
- src/data/canopy.json: where each piece goes on the map and its draw order;
- art/canopy/<MAP>-crownmask.png and <MAP>-treeless.webp: the tree mask (tools/map_masks.py reads it) and
  the stitched edit, kept so the map can be rebuilt without asking the Studio again.

    python tools/map_canopy.py pieces L-10 --out <folder>     # the pieces to give the Studio (prints the prompt)
    # studio_image: style game, reference_mode edit, image_paths [<folder>/L-10-p0.png], name rc-canopy-L-10-p0
    python tools/map_canopy.py build L-10                     # finds the newest rc-canopy-L-10-p<i> of each piece
    python tools/map_canopy.py build L-10 --pick 3=rc-canopy-L-10-p3b   # use another try for one piece
    python tools/map_canopy.py preview L-10 --out <folder>    # the crowns on magenta, and faded over the ground

Every piece is listed in art/model-provenance.json (Qwen-Image 2.1: personal, non-commercial use only).
Needs Pillow, numpy and scipy.
"""
from __future__ import annotations

import argparse
import json
import math
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
STUDIO = Path.home() / "Pictures" / "Osprey Studio"
SCENES = ROOT / "public" / "assets" / "scenes"
KEEP = ROOT / "art" / "canopy"
DATA = ROOT / "src" / "data" / "canopy.json"
PROV = ROOT / "art" / "model-provenance.json"
MAPS = {"L-10": ROOT / "src" / "data" / "world.json", "L-20": ROOT / "src" / "data" / "maps" / "lake.json"}
MODEL = "Qwen-Image 2.1 (Osprey Studio 'game' style)"
TILE = 48           # game px per tile
PIECE = 1024        # Studio piece size, hd px
OVERLAP = 256       # least overlap between pieces
TREE_TILES = 3.0    # a gap in the crowns this close below a crown pixel is where its tree stands, in tiles
DEEP_TILES = 1.6    # deeper in the woods, its tree stands this far below it
COL_TILES = 0.5     # width of a crown piece, in tiles
PAD = 2             # atlas padding, each side (edge pixels repeated)
ATLAS_W = 4096

PROMPT = ("Remove every tree from this map painting: all the pine trees and all the autumn trees, their trunks "
          "and their shadows. In their place paint the forest floor that was under them: autumn grass, darker and "
          "mossier under where the woods were, with scattered fallen leaves in red, orange and yellow, a few ferns, "
          "small bushes, low roots and fallen twigs, so the ground keeps a varied texture and is not flat. Keep the "
          "dirt paths, the river, the lake, the rocks, the reeds and the open grass exactly as they are, in the same "
          "place, in the same crisp pixel-art style with painterly shading and the same 3/4 overhead camera.")


def painting(name: str) -> Image.Image:
    return Image.open(SCENES / f"{name}-hd.webp").convert("RGB")


def grid(name: str) -> tuple[int, int]:
    t = json.loads(MAPS[name].read_text(encoding="utf-8"))["terrain"]
    return len(t[0]), len(t)


def starts(size: int) -> list[int]:
    if size <= PIECE:
        return [0]
    n = math.ceil((size - PIECE) / (PIECE - OVERLAP)) + 1
    return [round(i * (size - PIECE) / (n - 1)) for i in range(n)]


def layout(name: str) -> list[tuple[int, int]]:
    w, h = painting(name).size
    return [(x, y) for y in starts(h) for x in starts(w)]


def find(frag: str) -> Path:
    p = Path(frag)
    if p.exists():
        return p
    hits = sorted(STUDIO.glob(f"*_game_{frag}_s*.png"))
    if not hits:
        raise SystemExit(f"no Studio image matches {frag!r} in {STUDIO}")
    return hits[-1]


# ------------------------------------------------------------------ pieces

def cmd_pieces(a):
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    im = painting(a.map)
    for i, (x, y) in enumerate(layout(a.map)):
        im.crop((x, y, x + PIECE, y + PIECE)).save(out / f"{a.map}-p{i}.png")
        print(f"{out / f'{a.map}-p{i}.png'}  at ({x},{y})  name rc-canopy-{a.map}-p{i}")
    print("\nPrompt:\n" + PROMPT)


# ------------------------------------------------------------------ build

def stitch(name: str, picks: dict[int, str]) -> tuple[np.ndarray, list[Path]]:
    im = painting(name)
    W, H = im.size
    acc = np.zeros((H, W, 3))
    wsum = np.zeros((H, W))
    used = []
    for i, (x, y) in enumerate(layout(name)):
        src = find(picks.get(i, f"rc-canopy-{name}-p{i}"))
        used.append(src)
        p = Image.open(src).convert("RGB")
        if p.size != (PIECE, PIECE):
            p = p.resize((PIECE, PIECE), Image.LANCZOS)
        # weight: distance to the piece's inner edges (an edge on the map's border doesn't count), sharpened
        yy, xx = np.mgrid[0:PIECE, 0:PIECE].astype(float)
        d = np.full((PIECE, PIECE), 1e9)
        if x > 0: d = np.minimum(d, xx)
        if y > 0: d = np.minimum(d, yy)
        if x + PIECE < W: d = np.minimum(d, PIECE - 1 - xx)
        if y + PIECE < H: d = np.minimum(d, PIECE - 1 - yy)
        wgt = np.clip(np.minimum(d, 4000) + 1, 1, None) ** 6
        acc[y:y + PIECE, x:x + PIECE] += np.asarray(p, float) * wgt[..., None]
        wsum[y:y + PIECE, x:x + PIECE] += wgt
    return acc / wsum[..., None], used


def tree_mask(orig: np.ndarray, treeless: np.ndarray) -> tuple[np.ndarray, np.ndarray]:
    """The trees: where the treeless edit differs clearly from the painting. Returns (core, alpha)."""
    d = np.abs(orig - treeless).sum(2)
    core = ndimage.gaussian_filter(d, 2.5) > 80
    core = ndimage.binary_opening(core, iterations=2)
    # drop specks, and the redrawn outlines of the river and lake (a tree is not mostly water-blue)
    r, g, b = orig[..., 0], orig[..., 1], orig[..., 2]
    water = (b > r + 25) & (b >= g)
    lab, n = ndimage.label(core)
    if n:
        idx = range(1, n + 1)
        sizes = ndimage.sum(core, lab, idx)
        wet = ndimage.mean(water, lab, idx)
        core = np.isin(lab, 1 + np.nonzero((sizes >= 800) & (wet < 0.3))[0])
    core = ndimage.binary_closing(core, iterations=5)
    holes = ndimage.binary_fill_holes(core) & ~core  # gaps in the woods stay with the crowns
    lab, n = ndimage.label(holes)
    if n:
        sizes = ndimage.sum(holes, lab, range(1, n + 1))
        core |= np.isin(lab, 1 + np.nonzero(sizes < 8000)[0])
    alpha = np.clip(ndimage.gaussian_filter(core.astype(float), 1.2), 0, 1)
    alpha[core] = np.maximum(alpha[core], 0.5)
    return core, alpha


def base_rows(core: np.ndarray, tree_px: float, deep_px: float) -> np.ndarray:
    """For each crown pixel, the y where its tree stands: the first gap below it if that is within a tall tree's
    height (lone trees, the edge of the woods), else a typical tree's height below it (deep in the woods)."""
    H, W = core.shape
    gap = np.empty((H, W), dtype=np.int32)
    nxt = np.full(W, H, dtype=np.int32)
    for y in range(H - 1, -1, -1):
        nxt = np.where(core[y], nxt, y)
        gap[y] = nxt
    ys = np.arange(H, dtype=np.int32)[:, None]
    return np.where(gap - ys <= tree_px, gap, ys + int(deep_px))


def pack(sizes: list[tuple[int, int]]) -> tuple[list[tuple[int, int]], int]:
    """Shelf packing, tallest first. Returns each box's top-left and the atlas height."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    pos: list[tuple[int, int]] = [(0, 0)] * len(sizes)
    x = y = shelf = 0
    for i in order:
        w, h = sizes[i]
        if x + w > ATLAS_W:
            x, y, shelf = 0, y + shelf, 0
        pos[i] = (x, y)
        x += w
        shelf = max(shelf, h)
    return pos, y + shelf


def cmd_build(a):
    picks = dict((int(k), v) for k, v in (p.split("=", 1) for p in a.pick))
    im = painting(a.map)
    W, H = im.size
    cols, rows = grid(a.map)
    hd = W / (cols * TILE)  # hd px per game px
    orig = np.asarray(im, float)
    treeless, used = stitch(a.map, picks)
    core, alpha = tree_mask(orig, treeless)

    # ground: the treeless edit inside the trees (the seam tucked under the crowns), the painting elsewhere
    m = np.clip(ndimage.gaussian_filter(ndimage.binary_erosion(core, iterations=2).astype(float), 1.5), 0, 1)
    ground = treeless * m[..., None] + orig * (1 - m[..., None])
    KEEP.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.uint8(np.clip(ground, 0, 255) + 0.5)).save(SCENES / f"{a.map}-ground.webp", quality=92, method=6)
    Image.fromarray(np.uint8(np.clip(treeless, 0, 255) + 0.5)).save(KEEP / f"{a.map}-treeless.webp", quality=92, method=6)
    Image.fromarray(np.uint8(core) * 255).convert("1").save(KEEP / f"{a.map}-crownmask.png", optimize=True)

    # crown pieces: half a tile wide, one per tile row of where their trees stand
    tile_hd = TILE * hd
    base = base_rows(core, TREE_TILES * tile_hd, DEEP_TILES * tile_hd)
    band = np.floor(base / tile_hd).astype(np.int32)
    # the soft rim just outside the trees goes with the nearest tree pixel
    _, (iy, ix) = ndimage.distance_transform_edt(~core, return_indices=True)
    band = band[iy, ix]
    col = np.floor(np.arange(W) / (COL_TILES * tile_hd)).astype(np.int32)
    on = alpha > 0.02
    rgba = np.dstack([orig, alpha * 255]).round().clip(0, 255).astype(np.uint8)
    rgba[~on] = 0
    boxes = []
    for c in range(col.max() + 1):
        x0 = int(np.searchsorted(col, c)); x1 = int(np.searchsorted(col, c + 1))
        if x1 <= x0:
            continue
        sl_on, sl_band = on[:, x0:x1], band[:, x0:x1]
        for b in np.unique(sl_band[sl_on]):
            sel = sl_on & (sl_band == b)
            ys = np.nonzero(sel.any(1))[0]
            y0, y1 = int(ys[0]), int(ys[-1]) + 1
            boxes.append((x0, y0, x1, y1, int(b), sel[y0:y1]))
    sizes = [(x1 - x0 + 2 * PAD, y1 - y0 + 2 * PAD) for x0, y0, x1, y1, _, _ in boxes]
    pos, ah = pack(sizes)
    atlas = np.zeros((ah, ATLAS_W, 4), np.uint8)
    pieces = []
    for (x0, y0, x1, y1, b, sel), (ax, ay) in zip(boxes, pos):
        part = rgba[y0:y1, x0:x1].copy()
        part[~sel] = 0
        part = np.pad(part, ((PAD, PAD), (PAD, PAD), (0, 0)), mode="edge")
        atlas[ay:ay + part.shape[0], ax:ax + part.shape[1]] = part
        z = (b + 1) * TILE  # the bottom of the tile row its trees stand in, game px
        pieces.append([ax + PAD, ay + PAD, x1 - x0, y1 - y0, round(x0 / hd, 2), round(y0 / hd, 2), z])
    Image.fromarray(atlas, "RGBA").save(SCENES / f"{a.map}-crowns.webp", quality=92, method=6, exact=True)

    data = json.loads(DATA.read_text(encoding="utf-8")) if DATA.exists() else {}
    data[a.map] = {"atlas": f"scenes/{a.map}-crowns.webp", "ground": f"scenes/{a.map}-ground.webp",
                   "scale": round(1 / hd, 6), "pieces": pieces}
    DATA.write_text(json.dumps(data, separators=(",", ":")) + "\n", encoding="utf-8")

    # check: the crowns over the ground give back the painting
    back = np.asarray(Image.open(SCENES / f"{a.map}-ground.webp").convert("RGB"), float)
    comp = orig * alpha[..., None] + back * (1 - alpha[..., None])
    err = np.abs(comp - orig).sum(2)
    print(f"{a.map}: {len(pieces)} pieces, atlas {ATLAS_W}x{ah}; crowns cover {core.mean():.0%} of the map; "
          f"rebuilt painting differs by more than 30 on {np.mean(err > 30):.2%} of pixels")
    provenance(a.map, used)


def provenance(name: str, used: list[Path]):
    prov = json.loads(PROV.read_text(encoding="utf-8"))
    passes = []
    for p in used:
        j = p.with_suffix(".json")
        d = json.loads(j.read_text(encoding="utf-8")) if j.exists() else {}
        passes.append({"file": p.name, **{k: d[k] for k in ("prompt", "seed", "reference_mode", "quality", "made") if k in d}})
    for asset in (f"public/assets/scenes/{name}-ground.webp", f"public/assets/scenes/{name}-crowns.webp"):
        prov["assets"][asset] = {"model": MODEL, "note": "the ground under the trees, painted by taking every tree off the map "
                                 "painting in overlapping pieces (tools/map_canopy.py); the crowns are the original painting",
                                 "passes": passes}
    PROV.write_text(json.dumps(prov, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


# ------------------------------------------------------------------ preview

def cmd_preview(a):
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    d = json.loads(DATA.read_text(encoding="utf-8"))[a.map]
    ground = Image.open(ROOT / "public" / "assets" / d["ground"]).convert("RGBA")
    atlas = Image.open(ROOT / "public" / "assets" / d["atlas"]).convert("RGBA")
    hd = 1 / d["scale"]
    crowns = Image.new("RGBA", ground.size, (0, 0, 0, 0))
    for ax, ay, w, h, x, y, z in d["pieces"]:
        crowns.alpha_composite(atlas.crop((ax, ay, ax + w, ay + h)), (round(x * hd), round(y * hd)))
    mag = Image.new("RGBA", ground.size, (255, 0, 255, 255))
    mag.alpha_composite(crowns)
    mag.convert("RGB").save(out / f"{a.map}-crowns-magenta.png")
    ground.convert("RGB").save(out / f"{a.map}-ground.png")
    faded = crowns.copy()
    faded.putalpha(crowns.getchannel("A").point(lambda v: int(v * 0.35)))
    g = ground.copy(); g.alpha_composite(faded)
    g.convert("RGB").save(out / f"{a.map}-faded.png")
    print("wrote", out / f"{a.map}-crowns-magenta.png", out / f"{a.map}-ground.png", out / f"{a.map}-faded.png")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pieces"); p.add_argument("map", choices=MAPS); p.add_argument("--out", required=True); p.set_defaults(fn=cmd_pieces)
    p = sub.add_parser("build"); p.add_argument("map", choices=MAPS); p.add_argument("--pick", nargs="*", default=[]); p.set_defaults(fn=cmd_build)
    p = sub.add_parser("preview"); p.add_argument("map", choices=MAPS); p.add_argument("--out", required=True); p.set_defaults(fn=cmd_preview)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
