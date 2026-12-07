#!/usr/bin/env python3
"""Draw every map object onto the painted map the way the game does, and crop around each one.

Use it to check map art in place: water features on real water, nothing standing on tree crowns,
no object hiding another, towns that suit the ground under them. Sizes and anchors follow
src/render/mapView.ts (SIZE, townPos, the 0.82 / 0.95 anchors); update both together.

    python tools/map_inplace.py --out C:/tmp/inplace
    python tools/map_inplace.py --out C:/tmp/inplace --factions english,wabanaki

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
SIZE = {'town': 6.6, 'mine': 2.2, 'tower': 2.0, 'pickup': 1.2, 'guard': 1.8, 'hero': 1.7, 'village': 2.6}


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--out', type=Path, required=True, help='output folder')
    ap.add_argument('--factions', help='west,east faction ids, to draw their town sprites (default: world.json)')
    a = ap.parse_args()
    a.out.mkdir(parents=True, exist_ok=True)

    world = json.loads((ROOT / 'src/data/world.json').read_text(encoding='utf8'))
    factions = json.loads((ROOT / 'src/data/factions.json').read_text(encoding='utf8'))['factions']
    picks = a.factions.split(',') if a.factions else None
    towns = [o for o in world['objects'] if o['type'] == 'town']
    towns.sort(key=lambda o: o['tile'][0])  # west first
    if picks:
        for o, f in zip(towns, picks):
            o['sprite'] = factions[f]['town']['sprite']

    cols, rows = 40, 26
    bg = Image.open(ROOT / 'public/assets/scenes/L-10-hd.webp').convert('RGBA').resize((cols * T, rows * T), Image.LANCZOS)
    m = bg.copy()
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
        w, h = int(sp.width * s), int(sp.height * s)
        placed.append((z, sp.resize((w, h), Image.LANCZOS), (int(px - w * ax), int(py - h * ay))))
    for _, im, xy in sorted(placed, key=lambda p: p[0]):  # the game's zIndex order
        m.alpha_composite(im, xy)
    m.convert('RGB').save(a.out / 'map-all.png')

    crops = []
    for o in world['objects']:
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
