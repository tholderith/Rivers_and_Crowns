"""Put a Studio 'game' image (Qwen-Image 2.1, transparent) into the game, and record where it came from.

Fits the image onto a sprite's canvas so an edited sprite keeps its place and scale on the map: the map
scales every sprite by its full canvas width (src/render/placement.ts), so a sprite whose canvas changes
size moves and grows. Resizes with premultiplied alpha (no dark fringes), clears stray near-zero alpha,
and writes:

- the game sprite (WebP, quality 90) at the canvas size of the sprite it replaces, or --size WxH;
- a full-size copy in art/cutouts/full/<name>.webp;
- an entry in art/model-provenance.json with every pass's prompt, seed and mode, read from the Studio's
  .json sidecars. Qwen-Image 2.1 is under a research licence (personal, non-commercial use only), so
  every asset made with it must be listed there.

    python tools/fit_sprite.py "<studio png of the last pass>" public/assets/sprites/L-04/L-04-01.webp \\
        --chain "<studio png of an earlier pass>" --note "stream and waterwheel removed"

Studio files are looked up in ~/Pictures/Osprey Studio when given as a name fragment (e.g. rc-L-04-01-dry2).

Needs Pillow and numpy.
"""
from __future__ import annotations

import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
STUDIO = Path.home() / "Pictures" / "Osprey Studio"
PROV = ROOT / "art" / "model-provenance.json"
MODEL = "Qwen-Image 2.1 (Osprey Studio 'game' style)"
LICENCE = "research licence: personal, non-commercial use only; redo before any commercial release"


def find(arg: str) -> Path:
    p = Path(arg)
    if p.exists():
        return p
    hits = sorted(STUDIO.glob(f"*{arg}_s*.png"))
    if not hits:
        raise SystemExit(f"no Studio image matches {arg!r} in {STUDIO}")
    return hits[-1]


def fit(im: Image.Image, size: tuple[int, int]) -> Image.Image:
    im = im.convert("RGBA").convert("RGBa").resize(size, Image.LANCZOS).convert("RGBA")
    a = np.array(im)
    a[a[..., 3] < 8] = 0
    return Image.fromarray(a, "RGBA")


def sidecar(png: Path) -> dict:
    j = png.with_suffix(".json")
    d = json.loads(j.read_text(encoding="utf-8")) if j.exists() else {}
    keep = ("prompt", "seed", "reference_mode", "quality", "transparent", "made")
    return {"file": png.name, **{k: d[k] for k in keep if k in d}}


def main() -> None:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("src", help="the Studio PNG of the last pass (path or name fragment)")
    ap.add_argument("sprite", help="game sprite to write, e.g. public/assets/sprites/L-04/L-04-01.webp")
    ap.add_argument("--size", help="canvas WxH for a new sprite (default: the existing sprite's size)")
    ap.add_argument("--chain", nargs="*", default=[], help="earlier passes, oldest first")
    ap.add_argument("--note", default="", help="what changed, for the provenance file")
    ap.add_argument("--trim", action="store_true",
                    help="crop to the figure and keep its proportions at the old height (for portraits, which are not placed on the map)")
    a = ap.parse_args()

    src = find(a.src)
    out = Path(a.sprite)
    if a.size:
        w, h = (int(v) for v in a.size.lower().split("x"))
    elif out.exists():
        w, h = Image.open(out).size
    else:
        raise SystemExit(f"{out} does not exist yet: give --size WxH")

    full = Image.open(src).convert("RGBA")
    if full.getextrema()[3][0] == 255:
        raise SystemExit(f"{src.name} has no transparency: generate it with transparent=true")
    if a.trim:
        ys, xs = np.nonzero(np.array(full)[..., 3] > 8)
        full = full.crop((max(0, xs.min() - 4), max(0, ys.min() - 4), min(full.width, xs.max() + 5), min(full.height, ys.max() + 5)))
        w = round(h * full.width / full.height)
    out.parent.mkdir(parents=True, exist_ok=True)
    fit(full, (w, h)).save(out, quality=90, method=4)
    (ROOT / "art" / "cutouts" / "full").mkdir(parents=True, exist_ok=True)
    full.save(ROOT / "art" / "cutouts" / "full" / out.name, quality=90, method=4)

    prov = json.loads(PROV.read_text(encoding="utf-8")) if PROV.exists() else {"_about": {"model": MODEL, "licence": LICENCE}, "assets": {}}
    key = out.relative_to(ROOT).as_posix() if out.is_absolute() else out.as_posix()
    prov["assets"][key] = {"model": MODEL, "note": a.note, "passes": [sidecar(find(c)) for c in a.chain] + [sidecar(src)]}
    PROV.write_text(json.dumps(prov, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"{key}: {src.name} -> {w}x{h}")


if __name__ == "__main__":
    main()
