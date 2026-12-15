#!/usr/bin/env python3
"""Draw every map object onto the painted map the way the game does, and crop around each one.

Use it to check map art in place: water features on real water, no object hiding another, towns that
suit the ground under them. Sizes and anchors follow src/render/mapView.ts (SIZE, townPos, the 0.82 / 0.95
anchors); update both together.

    python tools/map_inplace.py --out C:/tmp/inplace
    python tools/map_inplace.py --out C:/tmp/inplace --factions english,wabanaki

On a map with a canopy (tools/map_canopy.py) the objects stand on the ground painting, and the tree crowns
are drawn in order with them, faded round each one, as in the game (src/render/canopy.ts).

Writes map-all.png (the whole map with every object) and inplace-N.png sheets of six crops,
each labelled with the object id and sprite. Open every sheet at full size.

Needs Pillow.
"""
import argparse
import json
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parent.parent
T = 48
SIZE = {'town': 6.6, 'mine': 2.2, 'tower': 2.0, 'pickup': 1.2, 'guard': 1.8, 'hero': 1.7, 'village': 2.6, 'landing': 1.9, 'site': 2.0}


def frange(a, b, step=4):
    while a <= b:
        yield a
        a += step


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', type=Path, required=True, help='output folder')
    ap.add_argument('--map', default='src/data/world.json', help='map file (default: the basin, src/data/world.json)')
    ap.add_argument('--only', help='crop sheets for this object type only, e.g. landing')
    ap.add_argument('--factions', help='west,east faction ids, to draw their town sprites (default: world.json)')
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)

    world = json.loads((ROOT / a.map).read_text(encoding='utf8'))
    factions = json.loads((ROOT / 'src/data/factions.json').read_text(encoding='utf8'))['factions']
    picks = a.factions.split(',') if a.factions else None
    towns = [o for o in world['objects'] if o['type'] == 'town']
    towns.sort(key=lambda o: o['tile'][0])  # west first
    if picks:
        for o, f in zip(towns, picks):
            o['sprite'] = factions[f]['town']['sprite']

    cols, rows = len(world['terrain'][0]), len(world['terrain'])
    canopy = json.loads((ROOT / 'src/data/canopy.json').read_text(encoding='utf8')).get(world['image'])
    ground = canopy['ground'] if canopy else f"scenes/{world['image']}-hd.webp"
    bg = Image.open(ROOT / 'public/assets' / ground).convert('RGBA').resize((cols * T, rows * T), Image.LANCZOS)
    m = bg.copy()
    bounds = json.loads((ROOT / 'src/data/spriteBounds.json').read_text(encoding='utf8'))
    placed, boxes = [], []
    for o in world['objects']:
        sp = Image.open(ROOT / f"public/assets/sprites/{o['sprite']}.webp").convert('RGBA')
        s = T * SIZE.get(o['type'], 1.5) / sp.width
        if o['type'] == 'town':
            px, py, ax, ay = o['tile'][0] * T, (o['tile'][1] + 1) * T, 0.5, 0.95
            z = py - T
        else:
            tall = T * (1.35 if o['type'] == 'pickup' else 2.4)
            if sp.height * s > tall:
                s = tall / sp.height
            px, py, ax, ay = o['tile'][0] * T + T / 2, o['tile'][1] * T + T / 2 + T * 0.35, 0.5, 0.82
            z = o['tile'][1] * T + T / 2
        if o.get('flip'):
            sp = sp.transpose(Image.FLIP_LEFT_RIGHT)
        w, h = int(sp.width * s), int(sp.height * s)
        placed.append((z, sp.resize((w, h), Image.LANCZOS), (int(px - w * ax), int(py - h * ay))))
        b = list(bounds[o['sprite']]['box'])
        if o.get('flip'):
            bw = bounds[o['sprite']]['w']
            b[0], b[2] = bw - b[2], bw - b[0]
        left, top = px - sp.width * s * ax, py - sp.height * s * ay
        boxes.append((left + b[0] * s, top + b[1] * s, left + b[2] * s, top + b[3] * s, z))
    if canopy:  # the crowns, faded round each object (src/render/canopy.ts, canopyMesh.ts)
        atlas = Image.open(ROOT / 'public/assets' / canopy['atlas']).convert('RGBA')
        k = canopy['scale']
        for ax_, ay_, w, h, x, y, z in canopy['pieces']:
            pz, x1, y1 = z - T / 2, x + w * k, y + h * k
            alpha = 1.0
            for bx0, by0, bx1, by1, bz in boxes:
                d = (max(0, bx0 - x1, x - bx1) ** 2 + max(0, by0 - y1, y - by1) ** 2) ** 0.5
                if d < T * 0.6:
                    alpha = min(alpha, 0.3 + 0.7 * d / (T * 0.6))
            piece = atlas.crop((ax_, ay_, ax_ + w, ay_ + h)).resize((max(1, round(w * k)), max(1, round(h * k))), Image.LANCZOS)
            if alpha < 1:
                piece.putalpha(piece.getchannel('A').point(lambda v, a=alpha: int(v * a)))
            placed.append((pz, piece, (round(x), round(y))))
    for _, im, xy in sorted(placed, key=lambda p: p[0]):  # the game's zIndex order
        m.alpha_composite(im, xy)
    m.convert('RGB').save(a.out / 'map-all.png')

    crops = []
    for o in world['objects']:
        if a.only and o['type'] != a.only:
            continue
        cx, cy = o['tile'][0] * T + T // 2, o['tile'][1] * T + T // 2
        r = (260, 330, 260, 130) if o['type'] == 'town' else (170, 150, 170, 110)
        c = m.crop((cx - r[0], cy - r[1], cx + r[2], cy + r[3])).resize((425, 325), Image.LANCZOS)
        d = ImageDraw.Draw(c)
        d.rectangle((0, 0, 425, 16), fill=(0, 0, 0))
        d.text((4, 2), f"{o['id']} {o['sprite']}", fill='white')
        crops.append(c)
    for i in range(0, len(crops), 6):
        sheet = Image.new('RGB', (3 * 430, 2 * 330))
        for j, c in enumerate(crops[i:i + 6]):
            sheet.paste(c.convert('RGB'), ((j % 3) * 430, (j // 3) * 330))
        sheet.save(a.out / f'inplace-{i // 6}.png')
    print(f'{len(crops)} objects -> {a.out}')


if __name__ == '__main__':
    main()
