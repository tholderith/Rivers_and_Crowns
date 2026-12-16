#!/usr/bin/env python3
"""Pack the walk of the heroes on foot: every person of a party drawn alone, put together here into one sheet a hero.

The pictures come from the Studio (the wording is in tools/foot_README.md): each shows one person three times in a
row with the legs in three positions, edited from one master, so only the legs change.

    python tools/foot_pack.py collect [person ...] [--pick fr-jb2-e-sbc=<part of a file name> ...]
                                                    # newest Studio pictures -> art/foot/<person>/, with their prompts
    python tools/foot_pack.py build [hero ...] [--preview DIR]
                                                    # -> public/assets/sprites/heroes/<hero>-walk.webp, src/data/walk.json

build cuts every picture out, lines the frames of a view up on the upper body, sets the lower foot on the ground (so
the body rises and sinks with the step), scales everyone by how tall they stand, and places the party on the ground
for each of the five views: the leader ahead, the others behind and to the side, everyone out of step, whoever is
nearer to us in front. Column 0 is the party standing, 1 to 6 the walk (two steps). Needs Pillow, numpy and scipy.
"""
import argparse
import functools
import json
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage as nd

sys.path.insert(0, str(Path(__file__).resolve().parent))
from cut_sprites import background_mask  # noqa: E402
from ride_pack import MODEL, STUDIO, box, rider_offset  # noqa: E402

print = functools.partial(print, flush=True)
ROOT = Path(__file__).resolve().parent.parent
FOOT = ROOT / 'art/foot'
FIGURE = 220  # how tall the leader stands in the sheet, px
# who walks with whom, the leader first, and how tall each stands beside the leader
PARTY = {
    'en-ranger': {'en-ranger1': 1, 'en-ranger2': 1},
    'fr-antoine': {'fr-antoine1': 1, 'fr-antoine2': 0.84},
    'fr-jb': {'fr-jb1': 1, 'fr-jb2': 0.98},
    'hd-captain': {'hd-captain2': 1, 'hd-captain1': 0.93, 'hd-captain3': 0.95},
    'hd-clanmother': {'hd-clanmother1': 0.93, 'hd-captain1': 0.97, 'hd-captain3': 0.99},
    'hd-pathfinder': {'hd-pathfinder1': 1, 'hd-pathfinder2': 1},
    'wb-guide': {'wb-guide1': 1, 'wb-guide2': 1},
    'wb-sagamore': {'wb-sagamore2': 1, 'wb-sagamore1': 0.96, 'wb-sagamore3': 0.96},
    'wb-trader': {'wb-trader2': 0.93, 'wb-trader1': 0.98, 'wb-trader3': 0.98},
}
PEOPLE = sorted({p for party in PARTY.values() for p in party})
# the three drawings in each Studio picture
SETS = {'e-sbc': 'stand b c', 'se-abc': 'a b c', 'ne-abc': 'a b c', 's-slr': 'stand l r', 'n-slr': 'stand l r'}
MASTERS = {'e': 'a', 'se': 'stand', 'ne': 'stand'}  # frames that are the master itself, cut from the line-up
VIEWS = ['e', 'se', 'ne', 's', 'n']
WALK = {'e': 'a b c a b c', 'se': 'a b c a b c', 'ne': 'a b c a b c', 's': 'l l stand r r stand', 'n': 'l l stand r r stand'}
SINK = {'s': [0, 0.012, -0.018] * 2, 'n': [0, 0.012, -0.018] * 2}  # the rise and fall seen straight on, in heights
# where the others stand beside the leader, in the leader's heights across and down the picture. They keep their side
# through a turn: above (further away than) the leader coming towards us, below going away
PLACES = {
    2: {'e': [(-.40, -.15)], 'se': [(-.40, -.17)], 's': [(-.45, -.13)], 'ne': [(-.44, .07)], 'n': [(-.45, .13)]},
    3: {'e': [(-.50, -.14), (.46, -.17)], 'se': [(-.46, -.15), (.46, -.18)], 's': [(-.46, -.15), (.46, -.15)],
        'ne': [(-.46, .05), (.44, .11)], 'n': [(-.45, .13), (.45, .13)]},
}
STEP = [0, 1, 5]  # how far into the walk each of them is


SKIRT = {'wb-trader2'}
# clothes the colour of the parchment they were drawn on: there only flat patches of it count as background
PALE_LEGS = {'fr-antoine1', 'fr-antoine2', 'hd-captain1', 'hd-captain2', 'hd-clanmother1', 'hd-pathfinder1', 'wb-trader1', 'wb-sagamore3'}
PALE_BODY = {'fr-antoine1', 'hd-captain1', 'hd-captain2', 'hd-captain3', 'hd-clanmother1', 'hd-pathfinder1', 'hd-pathfinder2', 'wb-sagamore1', 'wb-sagamore2', 'wb-trader2'}
NO_GAPS = {'wb-trader2', 'hd-clanmother1', 'hd-captain2', ('hd-pathfinder1', 'ne')}  # nothing to cut out: a shawl, a white-patterned coat

# gaps the rules below can't tell from pale clothes: a point inside each, in the picture
GAPS = {('hd-captain3', 'e', 'c'): (194, 505), ('hd-captain1', 'ne', 'b'): (205, 497), ('hd-captain2', 'se', 'b'): (77, 515), ('wb-sagamore1', 'se', 'b'): (131, 508)}


def cut(im: Image.Image, who: str, view: str, frame: str = '') -> Image.Image:
    a = np.array(im.convert('RGBA'))
    rgb = a[..., :3].astype(float)
    bg = background_mask(a, 30)
    base = np.median(rgb[bg], axis=0)
    d = np.sqrt(((rgb - base) ** 2).sum(-1))
    dark = rgb.mean(-1) < 105
    ys, xs = np.nonzero(~bg)
    top, tall = ys.min(), ys.max() - ys.min()
    head = np.median(xs[ys < top + tall * .1])

    def grown(sl, m, by):  # a patch, and room around it
        box_ = tuple(slice(max(0, s.start - by), s.stop + by) for s in sl)
        full = np.zeros(bg.shape, bool); full[sl] = m
        return box_, full[box_]

    # background closed in by arms, legs and what they carry: flat, the background's own colour, and ringed by dark
    # outline (a patch of a pale shirt or stocking lies among more of the same)
    lab, _ = nd.label((d < 14) & ~bg)
    for i, sl in enumerate(nd.find_objects(lab)):
        m = lab[sl] == i + 1
        if m.sum() < 30 or rgb[sl][m].std(0).max() >= 4 or who in NO_GAPS or (who, view) in NO_GAPS:
            continue
        y, x = (sl[0].start - top) / tall, (sl[1].start + sl[1].stop) / 2
        if who in PALE_BODY and y < .45 and abs(x - head) < tall * .1:  # the chest between two straps
            continue
        at, full = grown(sl, m, 8)
        ring = nd.binary_dilation(full, iterations=6) & ~nd.binary_dilation(nd.binary_fill_holes(full), iterations=1) & (d[at] > 48)
        near = nd.binary_dilation(full, iterations=5) & ~nd.binary_dilation(full, iterations=2) & ~bg[at]
        if who in PALE_LEGS | PALE_BODY and (near.sum() == 0 or (d[at][near] < 40).mean() > .3 or dark[at][ring].mean() < .5):
            continue
        bg[at] |= nd.binary_propagation(full, mask=(d[at] < 48) & nd.binary_dilation(full, iterations=8))
    # and patches the drawing tinted a little, where nothing worn is that colour
    low = np.zeros(bg.shape, bool); low[top + int(tall * .66):] = True
    warm = rgb[..., 0] - rgb[..., 2]
    lab, _ = nd.label(~bg & (rgb[..., 0] > 190) & ((d < 50) & (warm > 22) | low & (d < 90) & (warm > 6)))
    for i, sl in enumerate(nd.find_objects(lab)):
        m = lab[sl] == i + 1
        y, x = (sl[0].start - top) / tall, (sl[1].start + sl[1].stop) / 2
        legs = y > .66
        if y < .4 and abs(x - head) < tall * (.075 if y > .13 else .04):  # a collar or a face, not a gap
            continue
        if m.sum() >= (40 if legs else 110) and who not in (PALE_LEGS if legs else PALE_BODY) and d[sl][m].mean() < (80 if legs else 36):
            at, full = grown(sl, m, 2)
            bg[at] |= nd.binary_dilation(full, iterations=1) & (d[at] < 85)
    if (who, view, frame) in GAPS:
        x, y = GAPS[who, view, frame]
        lab, _ = nd.label(~bg & (rgb.mean(-1) > 165))
        bg |= nd.binary_dilation(lab == lab[y, x], iterations=2) & (rgb.mean(-1) > 120)
    lab, n = nd.label(nd.binary_dilation(~bg, iterations=2))
    keep = 1 + int(np.argmax(nd.sum(~bg, lab, range(1, n + 1))))
    a[bg | (lab != keep), 3] = 0
    for _ in range(2):  # the pale rim is a blend with the background
        rim = (a[..., 3] > 0) & nd.binary_dilation(a[..., 3] == 0, iterations=1) & (d < 85)
        a[rim, 3] = 0
    for _ in range(4):  # and so is a light glow round some figures: everything worn has a dark outline
        rim = (a[..., 3] > 0) & nd.binary_dilation(a[..., 3] == 0, iterations=1) & (rgb.mean(-1) > 185)
        a[rim, 3] = 0
    # a hairline of ground under a foot
    solid = a[..., 3] > 0
    low = np.zeros(solid.shape, bool); low[top + int(tall * .9):] = True
    a[solid & low & ~nd.binary_opening(solid, np.ones((7, 1))) & (d < 150), 3] = 0
    return Image.fromarray(a)


def person(who: str) -> dict:
    """Every frame of one person: the picture, where the middle of the body and the ground are in it, and px a height."""
    out = {}
    for v in VIEWS:
        ims = {}
        if v in MASTERS:
            ims[MASTERS[v]] = cut(Image.open(FOOT / who / f'{v}.webp'), who, v, MASTERS[v])
        key = next(k for k in SETS if k.startswith(v + '-'))
        sheet = Image.open(FOOT / who / f'{key}.webp')
        w = sheet.width // 3
        for i, f in enumerate(SETS[key].split()):
            ims.setdefault(f, cut(sheet.crop((i * w, 0, (i + 1) * w, sheet.height)), who, v, f))
        if who in SKIRT and v == 'e':  # she steps in all three: her feet are together in the second
            ims['stand'] = ims['b']
        ref = ims['stand']
        x0, y0, x1, y1 = box(ref)
        a = np.asarray(ref)[..., 3] > 128
        feet = np.nonzero(a[y1 - int((y1 - y0) * .12):y1 + 1].any(0))[0]
        head = np.nonzero(a[y0:y0 + int((y1 - y0) * .14)].any(0))[0]
        cx = (feet.min() + feet.max()) / 2 * .5 + (head.min() + head.max()) / 2 * .5
        for f, im in ims.items():
            dx, _ = rider_offset(ref, im)
            out[v, f] = (im, cx + dx, box(im)[3], y1 - y0)
    return out


def build_hero(hero: str, people: dict, preview: Path | None):
    party = PARTY[hero]
    Q = 2  # worked at twice the final size
    C = 1400
    cells, shadows = {}, {}
    for v in VIEWS:
        at = [(0, 0), *PLACES[len(party)][v]]
        mx = (max(x for x, _ in at) + min(x for x, _ in at)) / 2
        spots = [(y * FIGURE, (x - mx) * FIGURE, who, tall, i) for i, ((who, tall), (x, y)) in enumerate(zip(party.items(), at))]
        low = max(s[0] for s in spots) * .5 + min(s[0] for s in spots) * .5
        for col in range(7):
            can = Image.new('RGBA', (C, C), (0, 0, 0, 0))
            sh = Image.new('L', (C, C), 0)
            dr = ImageDraw.Draw(sh)
            for y, x, who, tall, i in sorted(spots, key=lambda s: s[0]):
                n = (col - 1 + STEP[i]) % 6
                f = 'stand' if not col else WALK[v].split()[n]
                im, cx, foot, height = people[who][v, f]
                k = FIGURE * tall * Q / height
                gx, gy = C / 2 + x * Q, C * .75 + (y - low) * Q
                fig = im.resize((round(im.width * k), round(im.height * k)), Image.LANCZOS)
                bob = SINK[v][n] * FIGURE * Q if col and v in SINK else 0
                can.alpha_composite(fig, (round(gx - cx * k), round(gy - foot * k + bob)))
                rx, ry = FIGURE * .19 * Q, FIGURE * .065 * Q
                dr.ellipse((gx - rx, gy - ry - 7 * Q, gx + rx, gy + ry - 7 * Q), fill=105)
            cells[v, col], shadows[v, col] = can, sh
    L = R = T = B = 0
    for can in cells.values():
        x0, y0, x1, y1 = box(can)
        L, R, T, B = max(L, C / 2 - x0), max(R, x1 - C / 2), max(T, C * .75 - y0), max(B, y1 - C * .75)
    half, up, down = int(max(L, R) / Q) + 4, int(T / Q) + 4, int(B / Q) + 14
    w, h = half * 2, up + down
    sheet = Image.new('RGBA', (w * 7, h * len(VIEWS)), (0, 0, 0, 0))
    for (v, col), can in cells.items():
        at = (C // 2 - half * Q, round(C * .75) - up * Q, C // 2 + half * Q, round(C * .75) + down * Q)
        cell = Image.new('RGBA', (w, h), (22, 22, 14, 0)); cell.putalpha(shadows[v, col].crop(at).resize((w, h), Image.LANCZOS))
        cell.alpha_composite(can.crop(at).resize((w, h), Image.LANCZOS))
        sheet.paste(cell, (col * w, VIEWS.index(v) * h))
    out = ROOT / f'public/assets/sprites/heroes/{hero}-walk.webp'
    sheet.save(out, 'WEBP', quality=90, method=6)
    print(f'{hero}: {sheet.width}x{sheet.height}, cell {w}x{h}, {out.stat().st_size // 1024} KB')
    if preview:
        bg = Image.new('RGB', sheet.size, (255, 0, 255)); bg.paste(sheet, (0, 0), sheet); bg.save(preview / f'{hero}-sheet.png')
    return {'w': w, 'h': h, 'ax': 0.5, 'ay': round(up / h, 4), 'figure': FIGURE, 'views': {v: i for i, v in enumerate(VIEWS)}}


def collect(people: list[str], picks: dict[str, str], masters: Path):
    prov = json.loads((ROOT / 'art/model-provenance.json').read_text(encoding='utf-8'))
    for who in people:
        out = FOOT / who
        out.mkdir(parents=True, exist_ok=True)
        passes = []
        for key in SETS:
            want = picks.get(f'{who}-{key}', f'_game_rc-{who}-{key}_s')
            hits = sorted(STUDIO.glob(f'*{want}*.png'))
            if not hits:
                raise SystemExit(f'no picture for {who} {key}')
            Image.open(hits[-1]).convert('RGB').save(out / f'{key}.webp', 'WEBP', quality=92, method=6)
            j = hits[-1].with_suffix('.json')
            d = json.loads(j.read_text(encoding='utf-8')) if j.exists() else {}
            passes.append({'file': hits[-1].name, **{k: d[k] for k in ('prompt', 'seed', 'reference_mode', 'quality', 'made') if k in d}})
        for v in MASTERS:  # cut from the line-up by the canvas tool
            Image.open(masters / f'{who}-{v}.png').convert('RGB').save(out / f'{v}.webp', 'WEBP', quality=92, method=6)
        prov['assets'][f'art/foot/{who}'] = {'model': MODEL, 'note': 'leg positions of one person in five views, packed into the hero sheets by tools/foot_pack.py', 'passes': passes}
        print(who)
    (ROOT / 'art/model-provenance.json').write_text(json.dumps(prov, indent=1, ensure_ascii=False) + '\n', encoding='utf-8')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('cmd', choices=['collect', 'build'])
    ap.add_argument('names', nargs='*')
    ap.add_argument('--pick', nargs='*', default=[])
    ap.add_argument('--masters', type=Path, help='folder with <person>-<view>.png from tools/foot_canvas.py')
    ap.add_argument('--preview', type=Path)
    a = ap.parse_args()
    if a.cmd == 'collect':
        collect(a.names or PEOPLE, dict(p.split('=', 1) for p in a.pick), a.masters)
    else:
        heroes = a.names or list(PARTY)
        names = sorted({p for h in heroes for p in PARTY[h]})
        with ProcessPoolExecutor(6) as pool:
            people = dict(zip(names, pool.map(person, names)))
        f = ROOT / 'src/data/walk.json'
        data = json.loads(f.read_text(encoding='utf-8'))
        for h in heroes:
            data[h] = build_hero(h, people, a.preview)
        f.write_text(json.dumps(data, indent=1) + '\n', encoding='utf-8')
