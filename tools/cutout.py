#!/usr/bin/env python3
"""Cut a single subject out of a flat-background Studio image.

Stage 4 of the Mac Studio art pipeline (docs/art-pipeline.md). Removes the flat
parchment background by flood-filling inwards from the image border, drops stray
specks (any separate piece smaller than --keep times the largest), trims to the
subject, and writes two transparent images:

    <out-full>/<name>.png   the cut-out at source resolution
    <out-game>/<name>.png   resized to game size: 128 px per tile of width

    python tools/cutout.py "C:/Users/me/Pictures/Osprey Studio/*rc-sawmill-edit-1*.png" --tiles 2 --name sawmill
    python tools/cutout.py shots/*.png --tol 28 --width 96
    python tools/cutout.py --picks art/cutout_picks.json --src "C:/Users/me/Pictures/Osprey Studio"

Background: the per-channel median of the border pixels, or --bg. A pixel is background
when its summed RGB difference from that colour is at most --tol (about 44 for moss and
edit images, about 28 for standard ones) and it connects to the border through other
background pixels, so pale areas inside the subject are kept.

Picks file (batch mode, same as the original cutout_rc.py dict):

    {"sawmill": ["rc-sawmill-edit-1", 2, 44],
     "scout":   {"match": "rc-scout-moss-1", "tiles": 1, "tol": 44}}

Each entry takes the first PNG in --src whose file name contains the match text.

Needs Pillow and numpy.
"""
import argparse
import glob
import json
import os
import re
import sys
from pathlib import Path

import numpy as np
from PIL import Image

TILE_PX = 128  # game pixels per map tile of width
DEFAULT_SRC = Path.home() / "Pictures" / "Osprey Studio"
DEFAULT_OUT = Path(__file__).resolve().parent.parent / "art" / "cutouts"


# ---------------------------------------------------------------- connectivity helpers

def _runs(mask: np.ndarray):
    """Horizontal runs of True in a 2-D mask. Returns (run id per mask pixel in
    row-major order, number of runs). Runs never cross from one row to the next."""
    h, w = mask.shape
    padded = np.zeros((h, w + 1), bool)
    padded[:, :w] = mask
    flat = padded.ravel()
    starts = flat & ~np.concatenate(([False], flat[:-1]))
    ids = np.cumsum(starts)[flat] - 1  # 0-based run id for each True pixel, in order
    return ids, int(starts.sum())


def flood_from_border(mask: np.ndarray) -> np.ndarray:
    """Pixels of `mask` 4-connected to the image border through `mask` pixels.

    Same result as a BFS from every border pixel, done as alternating row and column
    sweeps: in each sweep, a whole run of mask pixels is reached as soon as any pixel
    in it is reached. Stops when a sweep pair adds nothing."""
    reached = np.zeros_like(mask)
    reached[0, :] = mask[0, :]
    reached[-1, :] = mask[-1, :]
    reached[:, 0] |= mask[:, 0]
    reached[:, -1] |= mask[:, -1]
    row_ids, n_row = _runs(mask)
    col_ids, n_col = _runs(mask.T)
    count = -1
    while True:
        # rows
        hit = np.zeros(n_row, bool)
        hit[row_ids[reached[mask]]] = True
        reached = np.zeros_like(mask)
        reached[mask] = hit[row_ids]
        # columns
        t_mask, t_reached = mask.T, reached.T
        hit = np.zeros(n_col, bool)
        hit[col_ids[t_reached[t_mask]]] = True
        t_new = np.zeros_like(t_mask)
        t_new[t_mask] = hit[col_ids]
        reached = t_new.T
        c = int(reached.sum())
        if c == count:
            return np.ascontiguousarray(reached)
        count = c


def label_components(mask: np.ndarray):
    """4-connected components of `mask`. Returns (label image with 0 = none, sizes),
    where sizes[k] is the pixel count of label k (sizes[0] unused)."""
    h, w = mask.shape
    if not mask.any():
        return np.zeros((h, w), np.int64), np.zeros(1, np.int64)
    row_ids, _ = _runs(mask)
    col_ids, _ = _runs(mask.T)
    # start with each horizontal run as its own label, then repeatedly give every
    # run (horizontal and vertical) the smallest label found in it
    lab = np.zeros((h, w), np.int64)
    lab[mask] = row_ids
    # pixels of one run are contiguous in mask order, so a run's minimum is a reduceat
    row_starts = np.flatnonzero(np.diff(row_ids, prepend=-1))
    col_starts = np.flatnonzero(np.diff(col_ids, prepend=-1))
    t_mask = mask.T
    while True:
        before = lab[mask]
        mins = np.minimum.reduceat(lab.T[t_mask], col_starts)
        lab_t = np.zeros((w, h), np.int64)
        lab_t[t_mask] = mins[col_ids]
        lab = np.ascontiguousarray(lab_t.T)
        mins = np.minimum.reduceat(lab[mask], row_starts)
        lab[mask] = mins[row_ids]
        if np.array_equal(before, lab[mask]):
            break
    uniq, inverse, sizes = np.unique(lab[mask], return_inverse=True, return_counts=True)
    out = np.zeros((h, w), np.int64)
    out[mask] = inverse.ravel() + 1
    return out, np.concatenate(([0], sizes))


# ---------------------------------------------------------------- the cut

def border_median(rgb: np.ndarray) -> tuple:
    """Per-channel median of the border pixels, exactly as cutout_rc.py takes it:
    top row, bottom row, left column, right column (corners counted twice), and the
    upper middle value of the sorted list."""
    border = np.concatenate([rgb[0], rgb[-1], rgb[:, 0], rgb[:, -1]])
    s = np.sort(border, axis=0)
    return tuple(int(v) for v in s[len(border) // 2])


def parse_hex(colour: str) -> tuple:
    c = colour.strip().lstrip("#")
    if len(c) == 3:
        c = "".join(ch * 2 for ch in c)
    if not re.fullmatch(r"[0-9a-fA-F]{6}", c):
        raise argparse.ArgumentTypeError(f"not a hex colour: {colour!r}")
    return tuple(int(c[i:i + 2], 16) for i in (0, 2, 4))


def cut(im: Image.Image, tol: int = 44, keep: float = 0.30, bg=None) -> Image.Image:
    """Transparent, trimmed cut-out of the subject in `im` (see module docstring)."""
    a = np.array(im.convert("RGBA"))
    rgb = a[..., :3].astype(np.int32)
    if bg is None:
        bg = border_median(rgb)
    near = np.abs(rgb - np.array(bg[:3], np.int32)).sum(-1) <= tol
    a[flood_from_border(near)] = 0
    if keep > 0:
        labels, sizes = label_components(a[..., 3] != 0)
        if len(sizes) > 1:
            big = sizes[1:].max()
            drop = sizes < keep * big
            drop[0] = False
            a[drop[labels]] = 0
    out = Image.fromarray(a, "RGBA")
    box = out.getbbox()
    return out.crop(box) if box else out


def game_size(im: Image.Image, width: int) -> Image.Image:
    return im.resize((width, max(1, round(im.height * width / im.width))), Image.LANCZOS)


def default_name(path: Path) -> str:
    """'20261206-072452_edit_rc-sawmill-edit-1_s1391062439' -> 'rc-sawmill-edit-1'."""
    m = re.fullmatch(r"\d{8}-\d{6}_[a-z]+_(.+)_s\d+", path.stem)
    return m.group(1) if m else path.stem


# ---------------------------------------------------------------- CLI

def process(src: Path, name: str, tol: int, keep: float, bg, width, out_full: Path, out_game, fmt: str):
    im = cut(Image.open(src), tol, keep, bg)
    ext = "." + fmt
    save = {"png": {}, "webp": {"quality": 90, "method": 4}}[fmt]
    out_full.mkdir(parents=True, exist_ok=True)
    im.save(out_full / (name + ext), **save)
    msg = f"{name}: {src.name} {im.size}"
    if out_game is not None and width:
        out_game.mkdir(parents=True, exist_ok=True)
        g = game_size(im, width)
        g.save(out_game / (name + ext), **save)
        msg += f" -> {g.size}"
    print(msg, flush=True)


def load_picks(path: Path):
    """{id: [match, tiles, tol]} or {id: {"match", "tiles", "tol", "keep", "bg", "width"}}."""
    raw = json.loads(path.read_text(encoding="utf-8"))
    picks = {}
    for pid, v in raw.items():
        if isinstance(v, list):
            v = dict(zip(("match", "tiles", "tol"), v))
        if "match" not in v:
            raise SystemExit(f"{path}: pick {pid!r} has no match text")
        picks[pid] = v
    return picks


def expand(patterns):
    files = []
    for p in patterns:
        hits = sorted(glob.glob(p)) if glob.has_magic(p) else [p]
        if not hits:
            print(f"SKIP {p}: no files match", file=sys.stderr)
        files += [Path(h) for h in hits]
    return files


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("inputs", nargs="*", help="image files or glob patterns (quote globs on Windows)")
    ap.add_argument("--tol", type=int, default=44,
                    help="summed RGB difference counted as background (default 44; use about 28 for standard-style images)")
    ap.add_argument("--keep", type=float, default=0.30,
                    help="keep separate pieces at least this fraction of the largest (default 0.30; 0 keeps all)")
    ap.add_argument("--bg", type=parse_hex, help="background colour as hex, e.g. F0E2C0 (default: median of the border)")
    size = ap.add_mutually_exclusive_group()
    size.add_argument("--tiles", type=float, help=f"game width in map tiles, {TILE_PX} px each (default 1)")
    size.add_argument("--width", type=int, help="game width in pixels")
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT,
                    help="output root: writes <out>/full and <out>/game (default art/cutouts)")
    ap.add_argument("--out-full", type=Path, help="folder for source-size cut-outs (default <out>/full)")
    ap.add_argument("--out-game", type=Path, help="folder for game-size cut-outs (default <out>/game)")
    ap.add_argument("--no-game", action="store_true", help="write only the source-size cut-out")
    ap.add_argument("--name", help="output name (no extension); single input only")
    ap.add_argument("--format", choices=("png", "webp"), default="png", help="output format (default png)")
    ap.add_argument("--picks", type=Path, help="JSON picks file for batch mode (see above)")
    ap.add_argument("--src", type=Path, default=DEFAULT_SRC, help=f"folder searched by --picks (default {DEFAULT_SRC})")
    args = ap.parse_args(argv)

    out_full = args.out_full or args.out / "full"
    out_game = None if args.no_game else (args.out_game or args.out / "game")

    if args.picks:
        if args.inputs or args.name:
            ap.error("--picks takes its files from the picks file; drop the inputs and --name")
        pngs = sorted(args.src.glob("*.png"))
        for pid, p in load_picks(args.picks).items():
            matches = [f for f in pngs if p["match"] in f.name]
            if not matches:
                print(f"SKIP {pid}: no file matching '{p['match']}'")
                continue
            width = p.get("width") or round(TILE_PX * p.get("tiles", 1))
            bg = parse_hex(p["bg"]) if p.get("bg") else args.bg
            process(matches[0], pid, p.get("tol", args.tol), p.get("keep", args.keep), bg, width,
                    out_full, out_game, args.format)
        return

    files = expand(args.inputs)
    if not files:
        ap.error("give image files, glob patterns or --picks")
    if args.name and len(files) > 1:
        ap.error(f"--name needs exactly one input; {len(files)} matched")
    width = args.width or round(TILE_PX * (args.tiles or 1))
    for f in files:
        process(f, args.name or default_name(f), args.tol, args.keep, args.bg, width,
                out_full, out_game, args.format)


if __name__ == "__main__":
    main()
