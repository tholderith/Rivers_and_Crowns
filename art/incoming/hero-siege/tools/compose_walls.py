"""Compose a siege review: background scaled as the game does (cover into 1600x900), hex grid over it, wall slices placed
by WALL_SLICE.  python compose_walls.py <scene.webp> <wall prefix> <level 1|2> <out.png> [--dir sprites/B-10 dir] [--nogrid]"""
import sys, math
from pathlib import Path
from PIL import Image, ImageDraw
ROOT = Path(__file__).resolve().parents[4]
W, H, R = 1600, 900, 64
HW = math.sqrt(3) * R; COLS = 11
X0 = (W - (COLS * HW + HW / 2)) / 2 + HW / 2; Y0 = 222; RS = R * 1.5
def compose(scene, prefix, level, wall_dir=None, grid=True, wall_hexes=True):
    wall_dir = Path(wall_dir or ROOT / 'public/assets/sprites/B-10')
    bg = Image.open(scene).convert('RGBA'); s = max(W / bg.width, H / bg.height)
    bg = bg.resize((round(bg.width * s), round(bg.height * s)), Image.LANCZOS)
    im = Image.new('RGBA', (W, H)); im.alpha_composite(bg, (round((W - bg.width) / 2), round((H - bg.height) / 2)))
    if grid:
        d = ImageDraw.Draw(im, 'RGBA')
        for row in range(7):
            for col in range(COLS):
                cx = X0 + col * HW + (HW / 2 if row & 1 else 0); cy = Y0 + row * RS
                pts = [(cx + R * math.cos(math.radians(60 * i - 30)), cy + R * math.sin(math.radians(60 * i - 30))) for i in range(6)]
                d.polygon(pts, outline=(255, 255, 255, 110))
                if col == 8:
                    d.polygon(pts, outline=(255, 60, 60, 200))
    rows = [1, 3, 5] if level == 1 else range(7)
    items = []
    for r in rows:
        f = wall_dir / f'{prefix}{level}-r{r}.webp'
        if not f.exists(): continue
        sp = Image.open(f).convert('RGBA'); k = 160 / sp.width
        sp = sp.resize((160, round(sp.height * k)), Image.LANCZOS)
        cy = Y0 + r * RS
        items.append((cy, sp, (round(X0 + 8 * HW + HW / 4 - 100), round(cy - 132))))
    for cy, sp, pos in sorted(items): im.alpha_composite(sp, pos)
    return im
if __name__ == '__main__':
    a = sys.argv
    compose(a[1], a[2], int(a[3]), grid='--nogrid' not in a, wall_dir=a[a.index('--dir') + 1] if '--dir' in a else None).convert('RGB').save(a[4])
