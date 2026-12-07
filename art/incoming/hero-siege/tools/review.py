"""Review sheet: map heroes (map size x2) beside fr-elise / hd-captain, and siege backgrounds with level-2 walls + hex grid."""
import sys
import os; sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from compose_walls import *
from PIL import ImageDraw
out = sys.argv[1]
ids = ['fr-elise', 'hd-captain', 'en-colonel', 'en-captain', 'en-ranger', 'wb-sagamore', 'wb-guide', 'wb-trader']
cv = Image.new('RGB', (1600, 1190), (60, 56, 48)); d = ImageDraw.Draw(cv)
x = 10
for h in ids:
    im = Image.open(ROOT / f'public/assets/sprites/heroes/{h}.webp').convert('RGBA')
    k = 82 / im.width * 2          # map width 1.7 tiles x 48 px, shown at 2x
    k = min(k, 230 / im.height)
    im = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
    bg = Image.new('RGBA', (190, 240), (150, 170, 110, 255)); bg.alpha_composite(im, ((190 - im.width) // 2, 236 - im.height))
    cv.paste(bg.convert('RGB'), (x, 24)); d.text((x, 8), h, fill=(255, 255, 255)); x += 198
panels = [('B-04', 'fr', 'French (B-04) walls 2'), ('B-11', 'en', 'English (B-11) walls 2'),
          ('B-05', 'hd', 'Haudenosaunee (B-05) walls 2'), ('B-12', 'wb', 'Wabanaki (B-12) walls 2')]
for (sc_, pre, t), (px, py) in zip(panels, [(0, 280), (800, 280), (0, 735), (800, 735)]):
    im = compose(ROOT / f'public/assets/scenes/{sc_}.webp', pre, 2).convert('RGB').resize((800, 450), Image.LANCZOS)
    cv.paste(im, (px, py)); d.text((px + 6, py + 4), t, fill=(255, 255, 255))
cv.save(out)
