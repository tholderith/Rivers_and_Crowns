# Write the approved siege-wall pieces to public/assets/sprites/B-10/ (WebP, 2x on-screen size)
# and print the width/anchor table used in src/render/assets.ts (SIEGE_WALLS).
# usage: python make_game.py
import os
import sys
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from mockup import ground_line, HW
from compose import load_piece, wall_width

HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
REPO = os.path.dirname(os.path.dirname(os.path.dirname(HERE)))
OUT = os.path.join(REPO, 'public', 'assets', 'sprites', 'B-10')

# card number: (cut-out, piece whose on-screen scale it shares or None)
PIECES = {
    1: ('fr-l1-palisade-A-edit', None),      # French palisade, walls 1
    2: ('fr-l2-rampart-A-edit', None),       # French stone rampart, walls 2
    3: ('fr-l2-gate', 'fr-l2-rampart-A-edit'),  # French rampart gateway (open hex in walls 2)
    4: ('hd-l1-palisade-A-edit', None),      # Haudenosaunee palisade, walls 1
    5: ('hd-l2-fortified-B-moss', None),     # Haudenosaunee fortified palisade, walls 2
    6: ('hd-l2-entrance', 'hd-l2-fortified-B-moss'),  # Haudenosaunee entrance (open hex in walls 2)
}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for n, (name, share) in PIECES.items():
        p = load_piece(name)
        if share:
            # same screen px per source px as its wall piece (the edit kept the source's scale;
            # cropping changes the width, not the scale)
            ref = load_piece(share)
            w = p.width * wall_width(ref) / ref.width
        else:
            w = wall_width(p)
        s = 2 * w / p.width
        g = p.resize((round(p.width * s), round(p.height * s)), Image.LANCZOS)
        lower, upper, _h = ground_line(g)
        ax = (lower[0] + upper[0]) / 2 / g.width
        ay = (lower[1] + upper[1]) / 2 / g.height
        g.save(os.path.join(OUT, f'B-10-{n:02d}.webp'), quality=92, method=6)
        print(f"{n}: {name:26s} size {g.size} width {w:.1f} ({w / HW:.2f} HW) anchor ({ax:.3f}, {ay:.3f})")
