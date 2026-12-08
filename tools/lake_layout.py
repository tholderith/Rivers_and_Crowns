#!/usr/bin/env python3
"""Lay out the Lake Crossing map (Phase 4): a terrain grid and a colour sketch for the Studio to paint over.

The layout is point-symmetric through the centre of the map: whatever lies a given way from the west town lies the
same way from the east town, turned half round. The basin map was not, and its west seat won about two games in
three; a symmetric layout keeps the seats even from the start. Only the kind of crossing differs: the north river is
crossed at a ford (ford blockhouse), the south river at a portage (portage camp).

    python tools/lake_layout.py --out art/incoming/lake

Writes layout.json (terrain rows, same letters as src/data/world.json) and sketch.png (flat colours, 2048x1344:
grass, forest, water, rock, ford shallows and the portage trail), plus sketch-grid.png with the tile grid over it.
"""
import argparse
import json
import math
from pathlib import Path

from PIL import Image, ImageDraw

W, H = 48, 32
CX, CY = (W - 1) / 2, (H - 1) / 2  # 23.5, 15.5


def rot(x, y):
    """The point turned half round the map's centre."""
    return 2 * CX - x, 2 * CY - y


def hnoise(x, y, seed=0):
    """Smooth value noise in about [-1, 1]."""
    def h(i, j):
        n = (i * 374761393 + j * 668265263 + seed * 982451653) & 0xFFFFFFFF
        n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
        return (n & 0xFFFF) / 0x8000 - 1
    i, j = math.floor(x), math.floor(y)
    fx, fy = x - i, y - j
    sx, sy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    a = h(i, j) + (h(i + 1, j) - h(i, j)) * sx
    b = h(i, j + 1) + (h(i + 1, j + 1) - h(i, j + 1)) * sx
    return a + (b - a) * sy


def noise(x, y, scale, seed):
    """Noise that is the same at a point and at its half-turn, so shapes built from it stay symmetric."""
    rx, ry = rot(x, y)
    return 0.5 * (hnoise(x / scale, y / scale, seed) + hnoise(rx / scale, ry / scale, seed))


def ellipse(x, y, cx, cy, rx, ry):
    return ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2


def both(f):
    """A feature given for the west half, and its half-turned twin."""
    return lambda x, y: f(x, y) or f(*rot(x, y))


def river_n(x, y):
    """The north river: from the lake's north shore up to the map edge, east of centre, winding a little."""
    if y > 8.5:
        return False
    mid = 28.5 + 1.2 * math.sin(y / 2.6)
    return abs(x - mid) <= 1.0


def terrain():
    g = [['.'] * W for _ in range(H)]
    for y in range(H):
        for x in range(W):
            n1, n2 = noise(x, y, 3.5, 1), noise(x, y, 6.0, 2)
            # woods: a belt round the edges, and patches; open fields round the two towns
            edge = min(x, W - 1 - x, y, H - 1 - y)
            towns = min(ellipse(x, y, 7, 15.5, 5.5, 5.0), ellipse(x, y, *rot(7, 15.5), 5.5, 5.0))
            woods = (edge < 3 + 1.5 * n2) or (n1 + 0.3 * n2 > -0.12 and towns > 1.0)
            t = 'f' if woods else '.'
            # rock ridges in the north-west and south-east
            ridge = both(lambda a, b: ellipse(a, b, 12.5, 2.0, 4.2, 1.6) + 0.5 * noise(a, b, 2, 3) < 1)
            if ridge(x, y):
                t = '^'
            # the lake, its two islets and the central island
            lake = ellipse(x, y, CX, CY, 10.5, 8.0) + 0.35 * noise(x, y, 2.5, 4) < 1
            island = ellipse(x, y, CX, CY, 2.6, 2.1) < 1
            islet = both(lambda a, b: ellipse(a, b, 17.5, 11.0, 1.2, 1.0) < 1)
            if lake and not island and not islet(x, y):
                t = '~'
            elif island or (lake and islet(x, y)):
                t = 'f' if not island or ellipse(x, y, CX, CY, 1.6, 1.2) > 1 else '.'
            if both(river_n)(x, y):
                t = '~'
            g[y][x] = t
    # crossings: the north river's ford (rows 3-4) and the south river's portage (its twin)
    for y in range(H):
        for x in range(W):
            if g[y][x] == '~' and river_n(x, y) and 3 <= y <= 4:
                g[y][x] = 'F'
            rx, ry = rot(x, y)
            rx, ry = round(rx), round(ry)
            if g[y][x] == '~' and river_n(rx, ry) and 3 <= ry <= 4:
                g[y][x] = 'P'
    # the town sites (6x4 footprints above each gate) and their twins: open ground
    for (tx, ty) in TOWN_GATES:
        for (a, b) in [(x, y) for y in range(ty - 3, ty + 1) for x in range(tx - 3, tx + 3)]:
            for (c, d) in ((a, b), (W - 1 - a, H - 1 - b)):
                if g[d][c] in 'f^':
                    g[d][c] = '.'
    # shallows from the central island: north to the north shore, and its twin south
    for y in range(H):
        for x in range(W):
            for (a, b) in ((x, y), tuple(round(v) for v in rot(x, y))):
                if a in (22, 23) and 5 <= b <= 13 and g[y][x] == '~':
                    g[y][x] = 'F'
    # the beach by the west landing, painted as sand and reeds (2026-12-08), and its twin by the east landing
    for (x, y) in ((14, 14), (14, 15), (14, 18)):
        for (a, b) in ((x, y), (W - 1 - x, H - 1 - y)):
            g[b][a] = '.'
    return g


COLOURS = {'.': (150, 170, 80), 'f': (40, 80, 40), '~': (60, 110, 170), '^': (130, 125, 120), 'F': (110, 160, 185), 'P': (165, 135, 90)}


def sketch(g, out: Path, px=(2048, 1344)):
    im = Image.new('RGB', (W, H))
    for y in range(H):
        for x in range(W):
            im.putpixel((x, y), COLOURS[g[y][x]])
    big = im.resize(px, Image.NEAREST)
    big.save(out / 'sketch-tiles.png')
    # Rounded shapes: blur each kind's area and keep the strongest at each pixel, so no tile staircase reaches the
    # painting. Then dab tree crowns over the woods (a flat green came back as a flat dark square).
    import numpy as np
    from scipy import ndimage
    kinds = list(COLOURS)
    lab = np.array([[kinds.index(c) for c in row] for row in g])
    lab = np.asarray(Image.fromarray(lab.astype(np.uint8)).resize(px, Image.NEAREST))
    # wobble the edges: read each pixel's kind from a point nudged by smooth noise (up to about half a tile)
    rs = np.random.default_rng(3)
    tile = px[0] / W
    warp = [ndimage.gaussian_filter(rs.standard_normal((px[1], px[0])), tile * 0.8) for _ in range(2)]
    warp = [w / np.abs(w).max() * tile * 0.55 for w in warp]
    yy, xx = np.mgrid[0:px[1], 0:px[0]]
    lab = ndimage.map_coordinates(lab, [np.clip(yy + warp[1], 0, px[1] - 1), np.clip(xx + warp[0], 0, px[0] - 1)], order=0)
    sigma = px[0] / W * 0.35
    score = np.stack([ndimage.gaussian_filter((lab == i).astype(float), sigma) for i in range(len(kinds))])
    smooth = score.argmax(0)
    rgb = np.zeros((px[1], px[0], 3), np.uint8)
    for i, c in enumerate(kinds):
        rgb[smooth == i] = COLOURS[c]
    im2 = Image.fromarray(rgb)
    d = ImageDraw.Draw(im2)
    import random
    rnd = random.Random(7)
    crowns = [(34, 72, 38), (28, 60, 34), (165, 52, 32), (205, 150, 45), (190, 105, 35), (70, 115, 50)]
    forest = smooth == kinds.index('f')
    tile = px[0] / W
    for _ in range(int(forest.sum() / (tile * tile) * 4)):
        x, y = rnd.randrange(px[0]), rnd.randrange(px[1])
        if not forest[y, x]:
            continue
        r = rnd.uniform(0.22, 0.36) * tile
        c = rnd.choice(crowns)
        d.ellipse([x - r, y - r, x + r, y + r], fill=c, outline=tuple(v // 2 for v in c), width=2)
    im2.save(out / 'sketch.png')
    big = im2
    grid = big.copy()
    d = ImageDraw.Draw(grid)
    for x in range(W + 1):
        d.line([(x * px[0] / W, 0), (x * px[0] / W, px[1])], fill=(0, 0, 0), width=1)
    for y in range(H + 1):
        d.line([(0, y * px[1] / H), (px[0], y * px[1] / H)], fill=(0, 0, 0), width=1)
    grid.save(out / 'sketch-grid.png')




# ---------------------------------------------------------------- objects
# Each west-side object, then its twin turned half round the centre (same strength, its own name and id).
NE = lambda *a: [{'unit': u, 'count': c} for u, c in a]
PAIRS = [
    ({'id': 'town-w', 'type': 'town', 'faction': 'french', 'name': 'Fort Saint-Laurent', 'tile': [7, 16], 'sprite': 'L-01/L-01-01', 'owner': 0},
     {'id': 'town-e', 'faction': 'haudenosaunee', 'name': 'Kanyen Town', 'sprite': 'L-02/L-02-01', 'owner': 1, 'tile': [40, 13]}),
    ({'id': 'mine-saw', 'type': 'mine', 'kind': 'timber', 'name': 'Sawmill', 'income': {'timber': 2}, 'tile': [12, 8], 'sprite': 'L-04/L-04-01'},
     {'id': 'mine-lumber', 'name': 'Lumber Camp'}),
    ({'id': 'mine-farm', 'type': 'mine', 'kind': 'provisions', 'name': 'Farmstead', 'income': {'provisions': 2}, 'tile': [13, 21], 'sprite': 'L-04/L-04-04'},
     {'id': 'mine-farm-e', 'name': 'Homestead'}),
    ({'id': 'mine-weir', 'type': 'mine', 'kind': 'provisions', 'name': 'Fishing Camp', 'income': {'provisions': 2}, 'tile': [13, 11], 'sprite': 'L-04/L-04-05'},
     {'id': 'mine-weir-e', 'name': 'Eel Weir'}),
    ({'id': 'mine-iron', 'type': 'mine', 'kind': 'iron', 'name': 'Iron Mine', 'income': {'iron': 1}, 'tile': [11, 4], 'sprite': 'L-04/L-04-02'},
     {'id': 'mine-iron-e', 'name': 'Bog Iron Pits'}),
    ({'id': 'ford-blockhouse', 'type': 'mine', 'kind': 'route', 'name': 'Ford Blockhouse', 'income': {'coin': 100}, 'tile': [28, 4], 'sprite': 'L-05/L-05-04'},
     {'id': 'portage-camp', 'name': 'Portage Camp', 'sprite': 'L-06/L-06-01'}),
    # the island post one tile east of centre, the satchel one west: the east's road north goes round its own town
    ({'id': 'pk-satchel', 'type': 'pickup', 'give': {'coin': 300}, 'bonus': 'command', 'tile': [23, 15], 'sprite': 'L-07/L-07-06'},
     {'id': 'post-island', 'type': 'mine', 'kind': 'coin', 'name': 'Island Trading Post', 'income': {'coin': 250}, 'sprite': 'L-05/L-05-02', 'give': None, 'bonus': None}),
    # the two fishing villages (Phase 5: communities.json 'fishers': alliance, boatmen, trade)
    ({'id': 'village', 'type': 'village', 'community': 'fishers', 'name': 'Weir Point', 'tile': [15, 24], 'sprite': 'L-03/L-03-01', 'owner': None, 'stock': {'U-WB-01': 8, 'U-WB-02': 6}},
     {'id': 'village-e', 'name': 'Heron Cove'}),
    ({'id': 'tower-west', 'type': 'tower', 'name': 'Lookout Tower', 'radius': 12, 'tile': [4, 4], 'sprite': 'L-05/L-05-03'},
     {'id': 'tower-east'}),
    ({'id': 'pk-chest', 'type': 'pickup', 'give': {'coin': 500}, 'tile': [5, 9], 'sprite': 'L-07/L-07-05'}, {'id': 'pk-chest-e'}),
    ({'id': 'pk-logs', 'type': 'pickup', 'give': {'timber': 5}, 'tile': [9, 12], 'sprite': 'L-07/L-07-02'}, {'id': 'pk-logs-e'}),
    ({'id': 'pk-iron', 'type': 'pickup', 'give': {'iron': 3}, 'tile': [17, 5], 'sprite': 'L-07/L-07-03'}, {'id': 'pk-iron-e'}),
    ({'id': 'pk-corn', 'type': 'pickup', 'give': {'provisions': 5}, 'tile': [5, 27], 'sprite': 'L-07/L-07-04'}, {'id': 'pk-corn-e'}),
    ({'id': 'g-wolves', 'type': 'guard', 'name': 'Wolf pack', 'army': NE(('U-NE-01', 10)), 'tile': [9, 6], 'sprite': 'L-08/L-08-01'}, {'id': 'g-wolves-e'}),
    ({'id': 'g-deserters', 'type': 'guard', 'name': 'Deserters at the ford', 'army': NE(('U-NE-03', 12), ('U-NE-05', 6)), 'tile': [31, 3], 'sprite': 'L-08/L-08-03'},
     {'id': 'g-toughs', 'name': 'River brigands at the portage', 'sprite': 'L-08/L-08-04'}),
    ({'id': 'g-bear', 'type': 'guard', 'name': 'Black bear', 'army': NE(('U-NE-02', 3)), 'tile': [21, 7], 'sprite': 'L-08/L-08-02'},
     {'id': 'g-bear-e', 'name': 'Black bear'}),
    ({'id': 'g-cat-west', 'type': 'guard', 'name': 'Catamounts', 'army': NE(('U-NE-04', 4)), 'tile': [3, 20], 'sprite': 'U-NE-04/U-NE-04-01'}, {'id': 'g-cat-east'}),
    # landing (Phase 5): boats are hired here, on the shore below each town; the jetty faces the lake. Each town
    # keeps a watch at its landing: whoever holds the town sees every boat out on the lake
    ({'id': 'landing-w', 'type': 'landing', 'name': 'Town Landing', 'tile': [13, 15], 'sprite': 'L-13/L-13-01', 'flip': True, 'watch': 'town-w'},
     {'id': 'landing-e', 'flip': None, 'watch': 'town-e'}),
]
# The starts are exact twins; each town's gate is the tile above its start (the town sprite has its gate at the
# bottom, so the towns themselves can't be twins).
STARTS = [[7, 17], [40, 14]]
TOWN_GATES = [(s[0], s[1] - 1) for s in STARTS]


def objects(g):
    out = []
    for west, twin in PAIRS:
        east = {**west, **twin}
        if 'tile' not in twin:
            east['tile'] = [W - 1 - west['tile'][0], H - 1 - west['tile'][1]]
        east = {k: v for k, v in east.items() if v is not None or k == 'owner'}
        out += [west, east]
    for o in out:
        x, y = o['tile']
        if g[y][x] not in '.f':
            raise SystemExit(f"{o['id']} at {o['tile']} stands on '{g[y][x]}'")
    return out


def follow_painting(g, image: str):
    """Meadow or woods as the painting shows them (its mask in src/data/mapMask.json, from tools/map_masks.py), so
    the walkable ground matches what you see. Water, rock, fords, the portage and the town sites stay as laid out."""
    from collections import Counter
    f = Path(__file__).resolve().parent.parent / 'src/data/mapMask.json'
    masks = json.loads(f.read_text(encoding='utf8')) if f.exists() else {}
    if image not in masks:
        print(f'no mask for {image} yet: terrain as laid out')
        return g
    m, k = masks[image]['rows'], 48 // masks[image]['cell']
    sites = {(x, y) for (tx, ty) in TOWN_GATES for y in range(ty - 3, ty + 2) for x in range(tx - 3, tx + 3)}
    changed = 0
    for y in range(H):
        for x in range(W):
            if g[y][x] not in '.f' or (x, y) in sites:
                continue
            c = Counter(m[y * k + dy][x * k + dx] for dy in range(k) for dx in range(k)).most_common(1)[0][0]
            if c in '.f' and c != g[y][x]:
                g[y][x] = c
                changed += 1
    print(f'{changed} tiles changed between meadow and woods to match the painting')
    return g


def write_map(g, path: Path, image: str):
    g = follow_painting([list(r) for r in g], image)
    rows = [''.join(r) for r in g]
    data = {'_note': 'Lake Crossing map (Phase 4), laid out by tools/lake_layout.py: point-symmetric, so neither seat starts '
                     'closer to anything. Terrain letters as in world.json.',
            'image': image, 'tile': 48, 'terrain': rows, 'objects': objects(g), 'players': [{'start': s} for s in STARTS]}
    path.write_text(json.dumps(data, indent=1, ensure_ascii=False) + '\n', encoding='utf8')
    g2 = [list(r) for r in rows]
    for o in data['objects']:
        g2[o['tile'][1]][o['tile'][0]] = {'town': 'T', 'mine': 'M', 'guard': 'G', 'pickup': '*', 'village': 'V', 'tower': 'L', 'landing': 'D'}[o['type']]
    for s in STARTS:
        g2[s[1]][s[0]] = 'S'
    print('\n'.join(f'{i:2} {"".join(r)}' for i, r in enumerate(g2)))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--out', default='art/incoming/lake')
    ap.add_argument('--map', help='also write the map data here (src/data/maps/lake.json)')
    ap.add_argument('--image', default='L-20', help='the painting the map data names')
    a = ap.parse_args()
    out = Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    g = terrain()
    rows = [''.join(r) for r in g]
    (out / 'layout.json').write_text(json.dumps({'terrain': rows}, indent=1))
    sketch(g, out)
    if a.map:
        write_map(g, Path(a.map), a.image)
    else:
        print('\n'.join(f'{i:2} {r}' for i, r in enumerate(rows)))


if __name__ == '__main__':
    main()
