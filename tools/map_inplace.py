#!/usr/bin/env python3
"""Draw every map object onto the painted map the way the game does, and crop around each one.

Use it to check map art in place: water features on real water, nothing standing on tree crowns,
no object hiding another, towns that suit the ground under them. Sizes and anchors follow
src/render/mapView.ts (SIZE, townPos, the 0.82 / 0.95 anchors); update both together.

    python tools/map_inplace.py --out C:/tmp/inplace
    python tools/map_inplace.py --out C:/tmp/inplace --factions english,wabanaki

Objects standing mostly on treetops get the clearing sprite under them, as in the game
(src/render/placement.ts: groundUnder, needsClearing, clearingFor; mask from tools/map_masks.py).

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
SIZE = {'town': 6.6, 'mine': 2.2, 'tower': 2.0, 'pickup': 1.2, 'guard': 1.8, 'hero': 1.7, 'village': 2.6, 'landing': 1.9}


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
    bg = Image.open(ROOT / f"public/assets/scenes/{world['image']}-hd.webp").convert('RGBA').resize((cols * T, rows * T), Image.LANCZOS)
    m = bg.copy()
    mask = json.loads((ROOT / 'src/data/mapMask.json').read_text(encoding='utf8'))[world['image']]
    bounds = json.loads((ROOT / 'src/data/spriteBounds.json').read_text(encoding='utf8'))
    clearings = [Image.open(ROOT / f'public/assets/sprites/clearing-{i}.webp').convert('RGBA') for i in (1, 2, 3)]
    placed = []
    for o in world['objects']:
        sp = Image.open(ROOT / f"public/assets/sprites/{o['sprite']}.webp").convert('RGBA')
        s = T * SIZE.get(o['type'], 1.5) / sp.width
        if o['type'] == 'town':
            px, py, ax, ay = o['tile'][0] * T, (o['tile'][1] + 1) * T, 0.5, 0.95
            z = py - T
        else:
            if sp.height * s > T * 2.4:
                s = T * 2.4 / sp.height
            px, py, ax, ay = o['tile'][0] * T + T / 2, o['tile'][1] * T + T / 2 + T * 0.35, 0.5, 0.82
            z = o['tile'][1] * T + T / 2
        if o.get('flip'):
            sp = sp.transpose(Image.FLIP_LEFT_RIGHT)
        w, h = int(sp.width * s), int(sp.height * s)
        placed.append((z, sp.resize((w, h), Image.LANCZOS), (int(px - w * ax), int(py - h * ay))))
        if o['type'] != 'town':
            b = list(bounds[o['sprite']]['box'])
            if o.get('flip'):
                bw = bounds[o['sprite']]['w']
                b[0], b[2] = bw - b[2], bw - b[0]
            left, top = px - sp.width * s * ax, py - sp.height * s * ay
            x0, x1, y1 = left + b[0] * s, left + b[2] * s, top + b[3] * s
            fx, fy, fw = (x0 + x1) / 2, y1 - T * 0.12, (x1 - x0) * 0.6
            cells = [mask['rows'][int((fy + dy) // mask['cell'])][int((fx + dx) // mask['cell'])]
                     for dy in frange(-T * 0.125, T * 0.125) for dx in frange(-fw / 2, fw / 2)]
            if o['type'] != 'landing' and cells.count('f') / len(cells) >= 0.4:
                cw = max(T * 2, (x1 - x0) * 1.5)
                clearing = clearings[(o['tile'][0] * 7 + o['tile'][1] * 3) % 3]
                c = clearing.resize((int(cw), int(cw * 0.6)), Image.LANCZOS)
                m.alpha_composite(c, (int(fx - c.width / 2), int(fy - T * 0.1 - c.height / 2)))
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
