# Copy the chosen Studio outputs into raw/ (WebP q95) and cut them out to cutouts/ (PNG).
import os
import sys
from PIL import Image
sys.path.insert(0, os.path.dirname(__file__))
from cutout import cut, soften_shadow

STUDIO = r'C:\Users\torey\Pictures\Osprey Studio'
HERE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

PICKS = {
    # id: (studio file, tolerance)
    'fr-l1-palisade-A-edit': ('20261206-101340_edit_rc-siege-palisade-edit-2_s1447930542.png', 40),
    'fr-l1-palisade-B-moss': ('20261206-103335_moss_rc-siege-fr-palisade-moss-1_s314536846.png', 44),
    'fr-l2-rampart-A-edit': ('20261206-102028_edit_rc-siege-fr-rampart-edit-2_s1447930542.png', 40),
    'fr-l2-rampart-B-moss': ('20261206-102920_moss_rc-siege-fr-rampart-moss-2_s314536846.png', 44),
    'hd-l1-palisade-A-edit': ('20261206-102147_edit_rc-siege-hd-palisade-edit-2_s995481149.png', 40),
    'hd-l1-palisade-B-moss': ('20261206-103129_moss_rc-siege-hd-palisade-moss-1_s1019254447.png', 44),
    'hd-l2-fortified-A-edit': ('20261206-102226_edit_rc-siege-hd-fortified-edit-1_s995481149.png', 40, 48),
    # MOSS 1019254447, then one edit pass (seed 1554482143) to drop the golden grass strip at the base
    'hd-l2-fortified-B-moss': ('20261206-103811_edit_rc-siege-hd-fortified-moss-1-edit-1_s1554482143.png', 40),
    # phase 2 entrance pieces (edits of the accepted walls-2 pieces)
    'fr-l2-gate': ('20261206-110413_edit_rc-siege-fr-gate-edit-1_s1447930542.png', 40),
    'hd-l2-entrance': ('20261206-110437_edit_rc-siege-hd-entrance-edit-1_s1554482143.png', 40),
}

if __name__ == '__main__':
    os.makedirs(os.path.join(HERE, 'raw'), exist_ok=True)
    os.makedirs(os.path.join(HERE, 'cutouts'), exist_ok=True)
    only = sys.argv[1:]
    for pid, (fn, tol, *holes) in PICKS.items():
        if only and pid not in only:
            continue
        im = Image.open(os.path.join(STUDIO, fn))
        im.convert('RGB').save(os.path.join(HERE, 'raw', pid + '.webp'), quality=95)
        c = cut(im, tol, holes[0] if holes else 0)
        if pid.startswith('hd-l2'):
            c = soften_shadow(c)
        c.save(os.path.join(HERE, 'cutouts', pid + '.png'))
        print(pid, c.size)
