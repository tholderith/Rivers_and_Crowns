// The tree canopy (tools/map_canopy.py, src/render/canopy.ts): every map has its ground and crowns, the crown
// pieces lie on the map, and they sort with the objects by the tile row their trees stand in.

import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { MAPS, TILE } from '../src/sim/world';
import { canopyFor, pieceBox } from '../src/render/canopy';
import { SPRITE_BOUNDS, placeObject } from '../src/render/placement';

/** Width and height of a WebP file, from its header. */
function webpSize(file: string): [number, number] {
  const b = readFileSync(file);
  const kind = b.toString('ascii', 12, 16);
  if (kind === 'VP8X') return [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
  if (kind === 'VP8L') { const v = b.readUInt32LE(21); return [(v & 0x3fff) + 1, ((v >> 14) & 0x3fff) + 1]; }
  return [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff];
}

describe.each(Object.keys(MAPS))('canopy: %s', mapId => {
  const world = MAPS[mapId];
  const def = canopyFor(world.image)!;
  const MW = world.terrain[0].length * TILE;

  it('has a ground painting and a crowns atlas', () => {
    expect(def, `${world.image} has no canopy: run tools/map_canopy.py`).toBeDefined();
    expect(existsSync(`public/assets/${def.ground}`)).toBe(true);
    expect(existsSync(`public/assets/${def.atlas}`)).toBe(true);
    expect(def.pieces.length).toBeGreaterThan(100);
  });

  it('every piece comes from inside the atlas and lies on the map', () => {
    const [aw, ah] = webpSize(`public/assets/${def.atlas}`);
    // the painting is drawn as wide as the map; the basin's runs a little past its bottom edge
    const [gw, gh] = webpSize(`public/assets/${def.ground}`);
    const MH = (gh * MW) / gw;
    for (const p of def.pieces) {
      const [ax, ay, w, h] = p;
      expect(ax + w <= aw && ay + h <= ah, `piece ${p} outside the ${aw}x${ah} atlas`).toBe(true);
      const b = pieceBox(def, p);
      expect(b.x0 >= -0.5 && b.y0 >= -0.5 && b.x1 <= MW + 0.5 && b.y1 <= MH + 0.5, `piece ${p} off the map`).toBe(true);
      expect(b.z % TILE).toBe(TILE / 2); // halfway down a tile row, like the objects and heroes standing in it
    }
  });

  it('crowns from a row of trees further down the map draw in front of an object, and those above it behind', () => {
    const o = world.objects.find(x => x.type === 'mine')!;
    const pl = placeObject({ ...o, tile: o.tile as [number, number] }, SPRITE_BOUNDS[o.sprite]);
    const below = def.pieces.map(p => pieceBox(def, p)).filter(b => b.z > pl.z);
    const above = def.pieces.map(p => pieceBox(def, p)).filter(b => b.z < pl.z);
    expect(below.every(b => b.z >= (o.tile[1] + 1) * TILE)).toBe(true);
    expect(above.every(b => b.z <= o.tile[1] * TILE)).toBe(true);
  });
});
