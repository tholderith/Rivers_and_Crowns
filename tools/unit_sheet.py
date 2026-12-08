"""Regenerate a battle unit's four poses with Qwen-Image 2.1 as one sheet, so the men stay the same.

    python tools/unit_sheet.py build U-HD-04 --out <folder>
        Lays the unit's current ready, attack, reload and defeated poses (from src/data/units.json) out
        as a 2x2 sheet on flat parchment (#F0E2C0), feet on each cell's bottom line, and writes
        <folder>/<unit>-sheet.png. Give that to studio_image (style 'game', reference_mode 'edit',
        transparent true) with the repaint instruction.

    python tools/unit_sheet.py cut U-HD-04 "<studio png or name fragment>" [--chain <earlier passes>] [--note ...]
        Cuts a transparent Studio sheet back into the four poses: each opaque piece goes to the cell its
        centre falls in, so a musket or a flag that crosses a cell line stays whole. Writes the pose files
        the unit uses (public/assets/sprites/<unit>/<unit>-NN.webp), a full sheet in art/cutouts/full/,
        and an entry in art/model-provenance.json.

    python tools/unit_sheet.py preview U-HD-04 --out <folder>
        The four poses on magenta at full size and at game size (118 px tall ready pose), for review.

    python tools/unit_sheet.py crop U-FR-03 "<studio sheet>" 2 --out <folder>
        One cell of a transparent Studio sheet (0 top left, 1 top right, 2 bottom left, 3 bottom right:
        ready, attack, reload, defeated) on parchment, as <folder>/<unit>-q<cell>.png. Edits aimed at one
        figure in a whole sheet often do nothing or change the wrong pose; edit the cell alone instead.

    python tools/unit_sheet.py paste U-FR-03 "<studio sheet>" 0 "<edit of cell 0>" 2 "<edit of cell 2>" --out <folder>
        The sheet with those cells replaced by their (transparent) edits, resized to the cell, as
        <folder>/<unit>-patched.png. Cut that, with the sheet and the edits in --chain.

    python tools/unit_sheet.py holes [U-FR-03 ...]
        Lists see-through holes inside each pose's silhouette (blobs of 30 px or more), to catch cut-out
        faults the eye misses on a busy background.

Needs Pillow, numpy and scipy.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

sys.path.insert(0, str(Path(__file__).resolve().parent))
from fit_sprite import MODEL, PROV, LICENCE, find, sidecar  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
POSES = ["ready", "attack", "reload", "defeated"]
PARCHMENT = (0xF0, 0xE2, 0xC0)
PAD = 40


def unit_poses(unit: str) -> dict[str, Path]:
    u = json.loads((ROOT / "src/data/units.json").read_text(encoding="utf-8"))[unit]
    return {p: ROOT / f"public/assets/sprites/{unit}/{unit}-{u['poses'][p]:02d}.webp" for p in POSES}


def build(unit: str, out: Path) -> Path:
    ims = {p: Image.open(f).convert("RGBA") for p, f in unit_poses(unit).items()}
    cw = max(i.width for i in ims.values()) + 2 * PAD
    ch = max(i.height for i in ims.values()) + 2 * PAD
    sheet = Image.new("RGBA", (cw * 2, ch * 2), PARCHMENT + (255,))
    for k, p in enumerate(POSES):
        i = ims[p]
        cx, cy = (k % 2) * cw, (k // 2) * ch
        sheet.alpha_composite(i, (cx + (cw - i.width) // 2, cy + ch - PAD - i.height))
    out.mkdir(parents=True, exist_ok=True)
    f = out / f"{unit}-sheet.png"
    sheet.convert("RGB").save(f)
    print(f)
    return f


def split(sheet: Image.Image) -> list[Image.Image]:
    a = np.array(sheet.convert("RGBA"))
    solid = a[..., 3] > 40
    lab, n = ndimage.label(solid, structure=np.ones((3, 3)))
    h, w = solid.shape
    sizes = ndimage.sum(solid, lab, range(1, n + 1))
    keep = [i + 1 for i, s in enumerate(sizes) if s >= 30]
    cells: list[list[int]] = [[] for _ in POSES]
    for i, (sy, sx) in zip(keep, ndimage.center_of_mass(solid, lab, keep)):
        cells[int(sy >= h / 2) * 2 + int(sx >= w / 2)].append(i)
    out = []
    for ids in cells:
        m = np.isin(lab, ids)
        # keep the soft edge and faint smoke around the pieces: grow the mask a little
        m = ndimage.binary_dilation(m, iterations=3)
        piece = a.copy()
        piece[~m] = 0
        ys, xs = np.nonzero(piece[..., 3] > 8)
        out.append(Image.fromarray(piece[ys.min():ys.max() + 1, xs.min():xs.max() + 1], "RGBA"))
    return out


def add_shadow(im: Image.Image) -> Image.Image:
    """A soft contact shadow under the figure, the same for every unit. Qwen paints shadows as solid black
    discs, so the repaint prompt asks for none and they are added here instead."""
    from PIL import ImageFilter
    a = np.array(im)[..., 3] > 40
    h = im.height
    band = a[int(h * 0.8):]
    cols = np.nonzero(band.any(0))[0]
    if not len(cols):
        return im
    x0, x1 = cols.min(), cols.max()
    w = float(x1 - x0) * 1.08 + 10
    sh = max(10.0, w * 0.2)
    pad = int(sh)
    out = Image.new("RGBA", (im.width + 2 * pad, h + 2 * pad), (0, 0, 0, 0))
    shadow = Image.new("L", out.size, 0)
    cx, cy = pad + (x0 + x1) / 2, pad + h - sh * 0.2
    ImageDraw.Draw(shadow).ellipse((cx - w / 2, cy - sh / 2, cx + w / 2, cy + sh / 2), fill=95)
    shadow = shadow.filter(ImageFilter.GaussianBlur(sh / 5))
    out.putalpha(shadow)
    out.alpha_composite(im, (pad, pad))
    ys, xs = np.nonzero(np.array(out)[..., 3] > 4)
    return out.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))


def cut(unit: str, src_arg: str, chain: list[str], note: str) -> None:
    src = find(src_arg)
    sheet = Image.open(src).convert("RGBA")
    if sheet.getextrema()[3][0] == 255:
        raise SystemExit(f"{src.name} has no transparency: generate it with transparent=true")
    pieces = [add_shadow(p) for p in split(sheet)]
    files = unit_poses(unit)
    # keep the game's pixel size: scale so the new ready pose is as tall as the old one
    old_ready = Image.open(files["ready"]).height
    k = old_ready / pieces[0].height
    for p, im in zip(POSES, pieces):
        im = im.convert("RGBa").resize((max(1, round(im.width * k)), max(1, round(im.height * k))), Image.LANCZOS).convert("RGBA")
        a = np.array(im)
        a[a[..., 3] < 8] = 0
        Image.fromarray(a, "RGBA").save(files[p], quality=90, method=4)
        print(f"{files[p].relative_to(ROOT).as_posix()}: {im.size}")
    (ROOT / "art/cutouts/full").mkdir(parents=True, exist_ok=True)
    sheet.save(ROOT / f"art/cutouts/full/{unit}-sheet.webp", quality=90, method=4)
    prov = json.loads(PROV.read_text(encoding="utf-8")) if PROV.exists() else {"_about": {"model": MODEL, "licence": LICENCE}, "assets": {}}
    for p in POSES:
        prov["assets"][files[p].relative_to(ROOT).as_posix()] = {
            "model": MODEL, "note": f"{p} pose; {note}".rstrip("; "),
            "passes": [sidecar(find(c)) for c in chain] + [sidecar(src)]}
    PROV.write_text(json.dumps(prov, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")


def preview(unit: str, out: Path) -> Path:
    ims = [Image.open(f).convert("RGBA") for f in unit_poses(unit).values()]
    H = max(i.height for i in ims)
    g = 118 / ims[0].height
    game = [i.resize((max(1, int(i.width * g)), max(1, int(i.height * g))), Image.LANCZOS) for i in ims]
    W = sum(i.width + 20 for i in ims) + 20
    s = Image.new("RGBA", (W, H + 190), (255, 0, 255, 255))
    d = ImageDraw.Draw(s)
    d.rectangle((0, H + 40, W, H + 190), fill=(110, 120, 70, 255))
    x = 10
    for p, i, gi in zip(POSES, ims, game):
        s.alpha_composite(i, (x, 30 + H - i.height))
        d.text((x, 8), f"{unit} {p}", fill=(0, 0, 0))
        x += i.width + 20
    x = 10
    for gi in game:
        s.alpha_composite(gi, (x, H + 180 - gi.height))
        x += gi.width + 20
    out.mkdir(parents=True, exist_ok=True)
    f = out / f"{unit}.png"
    s.convert("RGB").save(f)
    print(f)
    return f


def cell_box(im: Image.Image, q: int) -> tuple[int, int, int, int]:
    w, h = im.width // 2, im.height // 2
    return ((q % 2) * w, (q // 2) * h, (q % 2) * w + w, (q // 2) * h + h)


def crop(unit: str, src_arg: str, q: int, out: Path) -> Path:
    sheet = Image.open(find(src_arg)).convert("RGBA")
    c = sheet.crop(cell_box(sheet, q))
    b = Image.new("RGBA", c.size, PARCHMENT + (255,))
    b.alpha_composite(c)
    out.mkdir(parents=True, exist_ok=True)
    f = out / f"{unit}-q{q}.png"
    b.convert("RGB").save(f)
    print(f, c.size)
    return f


def drop_edge_specks(im: Image.Image) -> Image.Image:
    """Qwen edits sometimes leave a small opaque speck in a corner of the picture. A figure never touches the
    edge of its cell, so a small piece that does is clutter: clear it before it joins a pose."""
    a = np.array(im)
    lab, n = ndimage.label(a[..., 3] > 20)
    if n < 2:
        return im
    sizes = ndimage.sum(np.ones(lab.shape), lab, range(1, n + 1))
    edge = set(np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))) - {0}
    for i in edge:
        if sizes[i - 1] < 0.02 * sizes.sum():
            a[ndimage.binary_dilation(lab == i, iterations=3)] = 0
    return Image.fromarray(a, "RGBA")


def paste(unit: str, src_arg: str, edits: list[str], out: Path) -> Path:
    sheet = Image.open(find(src_arg)).convert("RGBA")
    if len(edits) % 2:
        raise SystemExit("paste takes pairs: <cell> <edit>")
    for q, n in zip(edits[::2], edits[1::2]):
        bx = cell_box(sheet, int(q))
        e = Image.open(find(n)).convert("RGBa").resize((bx[2] - bx[0], bx[3] - bx[1]), Image.LANCZOS).convert("RGBA")
        e = drop_edge_specks(e)
        sheet.paste(Image.new("RGBA", e.size, (0, 0, 0, 0)), bx[:2])
        sheet.paste(e, bx[:2])
    out.mkdir(parents=True, exist_ok=True)
    f = out / f"{unit}-patched.png"
    sheet.save(f)
    print(f)
    return f


def holes(units: list[str]) -> None:
    ids = [k for k in json.loads((ROOT / "src/data/units.json").read_text(encoding="utf-8")) if k.startswith("U-")]
    for unit in units or ids:
        found = []
        for f in unit_poses(unit).values():
            a = np.array(Image.open(f).convert("RGBA"))
            alpha, coloured = a[..., 3], a[..., :3].max(-1) > 30  # the added shadow is black: not a hole
            closed = ndimage.binary_closing(alpha > 200, structure=np.ones((3, 3)), iterations=4)
            inner = ndimage.binary_erosion(closed, iterations=2)
            bad = ndimage.binary_opening(inner & (alpha < 180) & (alpha > 15) & coloured, iterations=1)
            lab, n = ndimage.label(bad)
            sizes = ndimage.sum(bad, lab, range(1, n + 1)) if n else []
            found.append(sorted((int(s) for s in sizes if s >= 30), reverse=True)[:4])
        print(unit, dict(zip(POSES, found)))


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("cmd", choices=["build", "cut", "preview", "crop", "paste", "holes"])
    ap.add_argument("unit", nargs="?")
    ap.add_argument("src", nargs="?", help="for cut, crop and paste: the Studio sheet (path or name fragment)")
    ap.add_argument("rest", nargs="*", help="for crop: the cell; for paste: cell and edit pairs; for holes: more units")
    ap.add_argument("--out", type=Path, default=ROOT / "art/cutouts/sheets")
    ap.add_argument("--chain", nargs="*", default=[])
    ap.add_argument("--note", default="")
    a = ap.parse_args()
    if a.cmd == "holes":
        holes([u for u in [a.unit, a.src, *a.rest] if u])
        return
    if not a.unit:
        raise SystemExit(f"{a.cmd} needs a unit")
    if a.cmd in ("crop", "paste") and (not a.src or not a.rest):
        raise SystemExit(f"{a.cmd} needs the Studio sheet and {'a cell' if a.cmd == 'crop' else 'cell and edit pairs'}")
    if a.cmd == "crop":
        crop(a.unit, a.src, int(a.rest[0]), a.out)
    elif a.cmd == "paste":
        paste(a.unit, a.src, a.rest, a.out)
    elif a.cmd == "build":
        build(a.unit, a.out)
    elif a.cmd == "preview":
        preview(a.unit, a.out)
    else:
        if not a.src:
            raise SystemExit("cut needs the Studio image")
        cut(a.unit, a.src, a.chain, a.note)


if __name__ == "__main__":
    main()
