"""Draw the app icons (public/icons/*.png) from the same shapes as public/favicon.svg.

    python tools/make_icons.py

No SVG renderer is needed: the crown, band and river are drawn with Pillow at 4x and scaled down.
The maskable icon fills the whole square with the navy ground and keeps the art inside the
central safe zone, so a launcher can crop it to a circle or squircle.
"""
import math
from pathlib import Path

from PIL import Image, ImageDraw

OUT = Path(__file__).resolve().parent.parent / 'public' / 'icons'
NAVY, GOLD, GOLD_HI, RIVER = '#13213d', '#d6b25a', '#f2d68c', '#6fa3d8'
SS = 4  # supersampling


def draw_art(d: ImageDraw.ImageDraw, ox: float, oy: float, s: float, frame: bool) -> None:
    """The favicon's 64-unit drawing, at offset (ox, oy) and s pixels per unit."""
    P = lambda x, y: (ox + x * s, oy + y * s)  # noqa: E731
    if frame:
        d.rounded_rectangle([P(2, 2), P(62, 62)], radius=10 * s, outline=GOLD, width=max(1, round(2 * s)))
    crown = [P(14, 38), P(12, 18), P(23, 27), P(32, 13), P(41, 27), P(52, 18), P(50, 38)]
    d.polygon(crown, fill=GOLD)
    d.line(crown + [crown[0]], fill=GOLD_HI, width=max(1, round(1.5 * s)), joint='curve')
    d.rounded_rectangle([P(14, 38), P(50, 43)], radius=1.5 * s, fill=GOLD_HI)
    # the river: four 12-unit half-waves from x=8 to x=56 around y=52, cresting 2.5 units up or down
    pts = [P(8 + t, 52 - 2.5 * math.sin(math.pi * t / 12)) for t in [i * 0.25 for i in range(193)]]
    r = 1.75 * s  # a thick round-capped stroke, stamped as discs (a wide polyline leaves notches at its joins)
    for x, y in pts:
        d.ellipse([x - r, y - r, x + r, y + r], fill=RIVER)


def icon(size: int, maskable: bool) -> Image.Image:
    big = size * SS
    im = Image.new('RGBA', (big, big), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if maskable:
        d.rectangle([0, 0, big, big], fill=NAVY)
        s = big * 0.72 / 64  # the art inside the 80% safe circle
        off = (big - 64 * s) / 2
        draw_art(d, off, off, s, frame=False)
    else:
        s = big / 64
        d.rounded_rectangle([0, 0, big - 1, big - 1], radius=12 * s, fill=NAVY)
        draw_art(d, 0, 0, s, frame=True)
    return im.resize((size, size), Image.LANCZOS)


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    icon(192, False).save(OUT / 'icon-192.png', optimize=True)
    icon(512, False).save(OUT / 'icon-512.png', optimize=True)
    icon(512, True).save(OUT / 'maskable-512.png', optimize=True)
    icon(180, True).convert('RGB').save(OUT / 'apple-touch-icon.png', optimize=True)  # iOS rounds the corners itself
    print('wrote', ', '.join(p.name for p in sorted(OUT.glob('*.png'))))


if __name__ == '__main__':
    main()
