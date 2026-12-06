#!/usr/bin/env python3
"""Review walk-cycle frames: a side-by-side comparison sheet and an animated preview.

Each --row is LABEL=FOLDER (a folder of frame-1..6.webp). Rows are drawn on a map-like
ground colour with the idle sprite first, a line at each frame's bottom edge and a box
around each frame, so size, baseline and padding differences show at a glance. The
animation plays each row's cycle side by side, at the game's speed (95 ms a frame), and at
the size the game draws a hero (--game-height px tall).

    python tools/walk_preview.py hd-pathfinder \\
        --row existing=public/assets/sprites/hero-walk-hd-pathfinder \\
        --row new=art/incoming/walk-trial/hd-pathfinder/frames \\
        --sheet art/incoming/walk-trial/hd-pathfinder-compare.png \\
        --anim art/incoming/walk-trial/hd-pathfinder-walk.webp
"""
import argparse
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
GROUND = (196, 186, 150, 255)


def frames_in(folder: Path) -> list[Image.Image]:
    return [Image.open(p).convert("RGBA") for p in sorted(folder.glob("frame-*.webp"))]


def font(size: int):
    try:
        return ImageFont.truetype("arial.ttf", size)
    except OSError:
        return ImageFont.load_default()


def sheet(hero: str, rows: list[tuple[str, list[Image.Image]]], out: Path) -> None:
    idle = Image.open(ROOT / "public/assets/sprites/heroes" / f"{hero}.webp").convert("RGBA")
    gap, label_w = 12, 150
    row_h = max([idle.height] + [f.height for _, fs in rows for f in fs]) + 2 * gap
    width = label_w + max(sum(f.width + gap for f in [idle] + fs) for _, fs in rows) + gap
    can = Image.new("RGBA", (width, row_h * len(rows)), GROUND)
    d = ImageDraw.Draw(can)
    for r, (label, fs) in enumerate(rows):
        y_base = (r + 1) * row_h - gap
        d.text((10, r * row_h + gap), f"{label}\n{len(fs)} frames\n{fs[0].width}x{fs[0].height}" if fs else label,
               fill=(40, 30, 20, 255), font=font(18))
        x = label_w
        for i, f in enumerate([idle] + fs):
            y = y_base - f.height
            can.alpha_composite(f, (x, y))
            d.rectangle([x, y, x + f.width - 1, y_base - 1], outline=(150, 40, 30, 255) if i else (40, 90, 160, 255))
            x += f.width + gap
        d.line([label_w, y_base, width - gap, y_base], fill=(90, 70, 50, 255))
    can.convert("RGB").save(out, quality=92)


def animation(rows: list[tuple[str, list[Image.Image]]], out: Path, game_h: int, loops: int = 0) -> None:
    # each row's frames drawn at the same on-screen height, as mapView does for walk frames
    scaled = []
    for label, fs in rows:
        k = game_h / fs[0].height
        scaled.append([f.resize((round(f.width * k), round(f.height * k)), Image.LANCZOS) for f in fs])
    cell_w = max(f.width for fs in scaled for f in fs) + 24
    W, H = cell_w * len(scaled), game_h + 40
    n = max(len(fs) for fs in scaled)
    out_frames = []
    for i in range(n * 2):  # two cycles so 5- and 6-frame rows both loop cleanly enough
        can = Image.new("RGBA", (W, H), GROUND)
        d = ImageDraw.Draw(can)
        for c, ((label, _), fs) in enumerate(zip(rows, scaled)):
            f = fs[i % len(fs)]
            can.alpha_composite(f, (c * cell_w + (cell_w - f.width) // 2, H - 8 - f.height))
            d.text((c * cell_w + 6, 4), label, fill=(40, 30, 20, 255), font=font(14))
        out_frames.append(can.convert("RGB"))
    kw = dict(save_all=True, append_images=out_frames[1:], duration=95, loop=loops)
    if out.suffix.lower() == ".webp":
        out_frames[0].save(out, "WEBP", quality=90, **kw)
    else:
        out_frames[0].save(out, **kw)


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("hero")
    ap.add_argument("--row", action="append", required=True, help="LABEL=FOLDER of frame-*.webp")
    ap.add_argument("--sheet", type=Path, help="comparison image to write (.png/.jpg)")
    ap.add_argument("--anim", type=Path, help="animation to write (.webp or .gif)")
    ap.add_argument("--game-height", type=int, default=160, help="height of a frame in the animation (default 160)")
    a = ap.parse_args()
    rows = []
    for spec in a.row:
        label, folder = spec.split("=", 1)
        rows.append((label, frames_in(Path(folder))))
    if a.sheet:
        sheet(a.hero, rows, a.sheet)
        print(f"sheet -> {a.sheet}")
    if a.anim:
        animation(rows, a.anim, a.game_height)
        print(f"animation -> {a.anim}")
