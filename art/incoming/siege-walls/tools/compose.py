# Build the comparison images: candidate wall pieces composited at true game scale onto real
# BattleView renders (background, hex grid, rock props) with unit sprites placed exactly as
# battleView.ts places them, depth-sorted like Pixi's zIndex.
# usage: python compose.py SHOTS_DIR   (SHOTS_DIR holds siege-fr-empty.png / siege-hd-empty.png)
import os
import sys
from PIL import Image, ImageDraw, ImageFont
sys.path.insert(0, os.path.dirname(__file__))
from mockup import center, place_uniform, unit_sprite, HW, ground_line

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
SPR = os.path.join(REPO, 'public', 'assets', 'sprites')
SHOTS = sys.argv[1] if len(sys.argv) > 1 else None
CUT = os.path.join(HERE, 'cutouts')
OUT = os.path.join(HERE, 'comparison')
os.makedirs(OUT, exist_ok=True)

LEVEL1 = [1, 3, 5]
LEVEL2 = [0, 1, 2, 4, 5, 6]
WALL_H = 84          # target on-screen wall height in px (unit sprites are 118 px tall)
DX, DY = -10, 30     # wall ground-line midpoint relative to the hex centre

POSES = {'U-FR-01': 1, 'U-FR-02': 1, 'U-FR-03': 1, 'U-FR-04': 3, 'U-FR-05': 1,
         'U-HD-01': 1, 'U-HD-02': 1, 'U-HD-03': 1, 'U-HD-04': 1, 'U-HD-05': 1}
ARMY = {'french': ['U-FR-03', 'U-FR-01', 'U-FR-05', 'U-FR-02', 'U-FR-04'],
        'haudenosaunee': ['U-HD-01', 'U-HD-02', 'U-HD-03', 'U-HD-04', 'U-HD-05']}
DEPLOY5 = [0, 2, 3, 4, 6]

try:
    FONT = ImageFont.truetype('georgiab.ttf', 30)
    SMALL = ImageFont.truetype('georgia.ttf', 22)
except OSError:
    FONT = SMALL = ImageFont.load_default()


def wall_width(piece):
    """Screen width that gives the piece WALL_H px of wall height, clamped to sane hex widths."""
    _, _, hgt = ground_line(piece)
    w = WALL_H * piece.width / hgt
    return max(0.95 * HW, min(1.45 * HW, w))


def scene(faction, piece, rows, extra_units=True, line=False):
    """faction = defender. Returns a full 1600x900 frame. line=True pulls every piece onto one
    straight vertical line (x of the even-row centres + HW/4) instead of each hex centre."""
    att = 'haudenosaunee' if faction == 'french' else 'french'
    base = Image.open(os.path.join(SHOTS, f"siege-{'fr' if faction == 'french' else 'hd'}-empty.png")).convert('RGBA')
    items = []  # (z, fn)
    width = wall_width(piece)
    for r in rows:
        cx, cy = center(8, r)
        if line:
            cx = center(8, 0)[0] + HW / 4
        at = (cx + DX, cy + DY)
        items.append((cy + 39, lambda cv, at=at: place_uniform(cv, piece, at, width)))

    def unit(uid, col, row, side):
        cx, cy = center(col, row)
        sp = unit_sprite(os.path.join(SPR, uid, f'{uid}-{POSES[uid]:02d}.webp'))
        if side == 1:
            sp = sp.transpose(Image.FLIP_LEFT_RIGHT)
        items.append((cy + 40, lambda cv: cv.alpha_composite(sp, (round(cx - sp.width / 2), round(cy + 40 - sp.height)))))

    for n, uid in enumerate(ARMY[att]):
        unit(uid, 1 if n % 2 else 0, DEPLOY5[n], 0)
    for n, uid in enumerate(ARMY[faction]):
        unit(uid, 9 if n % 2 else 10, DEPLOY5[n], 1)
    if extra_units:  # one defender holding a wall hex, one attacker closing in
        unit(ARMY[faction][2 if faction == 'haudenosaunee' else 0], 8, rows[1], 1)
        unit(ARMY[att][3], 7, 3, 0)
    for _, fn in sorted(items, key=lambda t: t[0]):
        fn(base)
    return base


def label(im, text, sub=None):
    d = ImageDraw.Draw(im)
    d.rectangle((0, 0, im.width, 44 if not sub else 74), fill=(11, 20, 40, 220))
    d.text((14, 6), text, font=FONT, fill=(242, 214, 140))
    if sub:
        d.text((14, 44), sub, font=SMALL, fill=(255, 246, 224))
    return im


# Horizontal crop (fractions of the cutout width) to turn long wall runs into one hex-sized piece.
CROPS = {
    'fr-l1-palisade-B-moss': (0.0, 0.6),
    'fr-l2-rampart-A-edit': (0.28, 1.0),
    'fr-l2-rampart-B-moss': (0.45, 1.0),
    'hd-l1-palisade-A-edit': (0.0, 0.5),
    'hd-l1-palisade-B-moss': (0.0, 0.8),
    'hd-l2-fortified-A-edit': (0.5, 1.0),
}


def load_piece(name):
    im = Image.open(os.path.join(CUT, name + '.png')).convert('RGBA')
    if name in CROPS:
        a, b = CROPS[name]
        im = im.crop((round(a * im.width), 0, round(b * im.width), im.height))
        im = im.crop(im.getbbox())
    return im


CANDS = {
    'french': {'L1': ('fr-l1-palisade', 'Palisade'), 'L2': ('fr-l2-rampart', 'Stone Rampart')},
    'haudenosaunee': {'L1': ('hd-l1-palisade', 'Palisade'), 'L2': ('hd-l2-fortified', 'Fortified Palisade')},
}
RECOMMENDED = {'fr-l1-palisade-A-edit', 'fr-l2-rampart-A-edit', 'hd-l1-palisade-A-edit', 'hd-l2-fortified-B-moss'}
SETS = {'A-edit': 'A: edit of existing B-07/B-08 art', 'B-moss': 'B: MOSS, prompt only'}

if __name__ == '__main__':
    CROP = (640, 150, 1600, 900)
    for fac, levels in CANDS.items():
        cw, ch = CROP[2] - CROP[0], CROP[3] - CROP[1]
        grid = Image.new('RGBA', (cw * 2 + 10, ch * 2 + 10), (11, 20, 40, 255))
        for j, (lv, (pid, name)) in enumerate(levels.items()):
            rows = LEVEL1 if lv == 'L1' else LEVEL2
            for i, (sk, sname) in enumerate(SETS.items()):
                piece = load_piece(f'{pid}-{sk}')
                full = scene(fac, piece, rows, line=True)
                if f'{pid}-{sk}' in RECOMMENDED:
                    full.convert('RGB').save(os.path.join(OUT, f'full-{pid}-{sk}.png'))
                tile = label(full.crop(CROP), f'{name} (walls {lv[1]}) - {sname}')
                grid.alpha_composite(tile, (i * (cw + 10), j * (ch + 10)))
        tag = 'fr' if fac == 'french' else 'hd'
        grid.convert('RGB').save(os.path.join(OUT, f'compare-{tag}.png'))
        print('saved compare', tag)

    # reference: the existing, never-used B-07/B-08 sprites dropped in as they are
    EXIST = {'french': [('B-07', 1, 'L1', 'Palisade'), ('B-07', 4, 'L2', 'Stone Rampart')],
             'haudenosaunee': [('B-08', 1, 'L1', 'Palisade'), ('B-08', 4, 'L2', 'Fortified Palisade')]}
    cw, ch = CROP[2] - CROP[0], CROP[3] - CROP[1]
    grid = Image.new('RGBA', (cw * 2 + 10, ch * 2 + 10), (11, 20, 40, 255))
    for i, (fac, lst) in enumerate(EXIST.items()):
        for j, (card, n, lv, name) in enumerate(lst):
            p = Image.open(os.path.join(SPR, card, f'{card}-{n:02d}.webp')).convert('RGBA')
            full = scene(fac, p, LEVEL1 if lv == 'L1' else LEVEL2, line=True)
            tile = label(full.crop(CROP), f'{name} (walls {lv[1]}) - existing {card}-{n:02d} as is')
            grid.alpha_composite(tile, (i * (cw + 10), j * (ch + 10)))
    grid.convert('RGB').save(os.path.join(OUT, 'compare-existing-B07-B08.jpg'))
    print('saved existing')

    # game-ready pieces: cropped, at 2x their on-screen width, with the ground-line anchor
    import json
    GAME = os.path.join(HERE, 'game')
    os.makedirs(GAME, exist_ok=True)
    meta = {}
    for fac, levels in CANDS.items():
        for lv, (pid, name) in levels.items():
            for sk in SETS:
                p = load_piece(f'{pid}-{sk}')
                w = wall_width(p)
                s = 2 * w / p.width
                g = p.resize((round(p.width * s), round(p.height * s)), Image.LANCZOS)
                lower, upper, hgt = ground_line(g)
                g.save(os.path.join(GAME, f'{pid}-{sk}.png'))
                meta[f'{pid}-{sk}'] = {
                    'size': g.size, 'screen_width': round(w, 1),
                    'anchor': [round((lower[0] + upper[0]) / 2 / g.width, 3), round((lower[1] + upper[1]) / 2 / g.height, 3)],
                }
    with open(os.path.join(GAME, 'pieces.json'), 'w') as f:
        json.dump({'_note': 'Pieces at 2x on-screen size. anchor = ground-line midpoint as a fraction of the image '
                   '(Pixi sprite.anchor). Mock-ups put it at (x of even-row col-8 centre + HW/4 - 10, hex centre y + 30), '
                   'drawn at screen_width px.', **meta}, f, indent=1)

    # raw candidates side by side, on battlefield ground, with the original B-07/B-08 art for reference
    ground = Image.open(os.path.join(SHOTS, 'siege-fr-empty.png')).convert('RGBA').crop((900, 330, 1300, 630))
    cells = [('Existing B-07-01', Image.open(os.path.join(SPR, 'B-07', 'B-07-01.webp'))),
             ('Existing B-07-04', Image.open(os.path.join(SPR, 'B-07', 'B-07-04.webp'))),
             ('Existing B-08-01', Image.open(os.path.join(SPR, 'B-08', 'B-08-01.webp'))),
             ('Existing B-08-04', Image.open(os.path.join(SPR, 'B-08', 'B-08-04.webp')))]
    for sk in SETS:
        for fac, levels in CANDS.items():
            for lv, (pid, name) in levels.items():
                cells.append((f'{pid}-{sk}', Image.open(os.path.join(CUT, f'{pid}-{sk}.png'))))
    cw, chh = 400, 330
    sheet = Image.new('RGBA', (cw * 4, chh * 3), (11, 20, 40, 255))
    for i, (t, im) in enumerate(cells):
        tile = ground.resize((cw - 6, chh - 6)).copy()
        im = im.convert('RGBA')
        im.thumbnail((cw - 30, chh - 60), Image.LANCZOS)
        tile.alpha_composite(im, ((tile.width - im.width) // 2, 40 + (tile.height - 40 - im.height) // 2))
        d = ImageDraw.Draw(tile)
        d.rectangle((0, 0, tile.width, 32), fill=(11, 20, 40, 220))
        d.text((8, 4), t, font=SMALL, fill=(242, 214, 140))
        sheet.alpha_composite(tile, ((i % 4) * cw + 3, (i // 4) * chh + 3))
    sheet.convert('RGB').save(os.path.join(OUT, 'candidates-sheet.jpg'))
    print('saved sheet')
