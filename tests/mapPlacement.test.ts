// Map art in place: each object suits the ground the painting shows under it. Uses the same placement as
// the map view (src/render/placement.ts) and the masks from tools/map_masks.py. When this fails after an art
// or map change, run `python tools/map_masks.py`, then `python tools/map_inplace.py` and look at the result.

import { statSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACTIONS, FACTION_IDS } from '../src/data/factions';
import MASKS from '../src/data/mapMask.json';
import { MAPS, TILE } from '../src/sim/world';
import { SPRITE_BOUNDS, placeObject, groundUnder, needsClearing, clearingFor, groundAt, waterOnWater, type Placement } from '../src/render/placement';

/** Logged in docs/STATUS.md under "Map art that doesn't suit the ground under it" (tabled 2026-12-06).
 *  Take an entry out when it is fixed; never add one without logging it there. */
const KNOWN_BY_MAP: Record<string, { dryWater: Set<string>; hidden: Set<string>; wetTiles: Set<string> }> = {
  basin: {
    dryWater: new Set<string>(), // all fixed 2026-12-07: the water was edited out of the sprites (art/model-provenance.json)
    hidden: new Set(['mine-lumber>pk-iron']),
    // walkable tiles the painting shows as deep river: the ford's top row and east edge, the island's south tip,
    // the west bank further south. Heroes there look as if they are swimming.
    wetTiles: new Set(['14,9', '15,9', '16,9', '17,9', '15,10', '16,10', '15,13', '17,15', '16,16', '17,16', '16,17',
      '17,17', '19,18', '20,19', '21,19', '17,23', '16,24', '15,25']),
  },
};

describe.each(Object.keys(MAPS))('map art in place: %s', mapId => {
  const world = MAPS[mapId];
  const IMG = world.image;
  const objects = world.objects.map(o => ({ ...o, tile: o.tile as [number, number] }));
  const placed = objects.map(o => ({ o, p: placeObject(o, SPRITE_BOUNDS[o.sprite]) }));
  const KNOWN = KNOWN_BY_MAP[mapId] ?? { dryWater: new Set<string>(), hidden: new Set<string>(), wetTiles: new Set<string>() };

  it('the masks are up to date', () => {
    const sprites = new Set([...objects.map(o => o.sprite), ...FACTION_IDS.map(f => FACTIONS[f].town.sprite)]);
    for (const s of sprites) {
      const b = SPRITE_BOUNDS[s];
      expect(b, `${s} missing from spriteBounds.json: run tools/map_masks.py`).toBeDefined();
      expect(statSync(`public/assets/sprites/${s}.webp`).size, `${s} changed: run tools/map_masks.py`).toBe(b.bytes);
    }
    const m = (MASKS as Record<string, { cell: number; rows: string[] }>)[IMG];
    expect(m.rows.length * m.cell).toBe(world.terrain.length * TILE);
    expect(m.rows[0].length * m.cell).toBe(world.terrain[0].length * TILE);
  });

  it('every faction\'s town stands on open ground at both sites', () => {
    for (const t of objects.filter(o => o.type === 'town'))
      for (const f of FACTION_IDS) {
        const s = FACTIONS[f].town.sprite;
        const u = groundUnder(IMG, placeObject(t, SPRITE_BOUNDS[s]));
        expect(u['.'] ?? 0, `${t.id} as ${f}: ${JSON.stringify(u)}`).toBeGreaterThan(0.8);
      }
  });

  it('nothing stands in the river except at fords and portages (landings reach out over it a little)', () => {
    for (const { o, p } of placed) {
      const t = world.terrain[o.tile[1]][o.tile[0]] as string;
      if (t === 'F' || t === 'P') continue;
      expect(groundUnder(IMG, p)['~'] ?? 0, o.id).toBeLessThan(o.type === 'landing' ? 0.6 : 0.3);
    }
  });

  it('objects in the woods stand in a clearing that keeps off the water', () => {
    let n = 0;
    for (const { o, p } of placed) {
      if (!needsClearing(o, groundUnder(IMG, p))) continue;
      n++;
      const c = clearingFor(o, p);
      let water = 0, all = 0;
      for (let y = c.y - c.h / 2; y <= c.y + c.h / 2; y += 6)
        for (let x = c.x - c.w / 2; x <= c.x + c.w / 2; x += 6) { all++; if (groundAt(IMG, x, y) === '~') water++; }
      expect(water / all, `${o.id}'s clearing covers water`).toBeLessThan(0.1);
    }
    expect(n).toBeGreaterThan(0); // on the basin: the wolves, the eastern catamount and most pickups stand in the woods
  });

  it('water painted in a sprite lands on the map\'s water', () => {
    const bad: string[] = [];
    const check = (id: string, p: Placement, sprite: string) => {
      const share = waterOnWater(IMG, p, SPRITE_BOUNDS[sprite]);
      if (share !== null && share < 0.5) bad.push(id);
    };
    for (const { o, p } of placed) if (o.type !== 'town') check(o.id, p, o.sprite);
    for (const t of objects.filter(o => o.type === 'town'))
      for (const f of FACTION_IDS) { const s = FACTIONS[f].town.sprite; check(`${t.id}:${s}`, placeObject(t, SPRITE_BOUNDS[s]), s); }
    expect(bad.filter(id => !KNOWN.dryWater.has(id)), 'water on dry land').toEqual([]);
    expect([...KNOWN.dryWater].filter(id => !bad.includes(id)), 'fixed: take these out of KNOWN and STATUS.md').toEqual([]);
  });

  it('walkable tiles are not painted as deep river (portages cross the rapids on purpose)', () => {
    const m = (MASKS as Record<string, { cell: number; rows: string[] }>)[IMG];
    const k = TILE / m.cell;
    const bad: string[] = [];
    world.terrain.forEach((row, y) => [...row].forEach((t, x) => {
      if (t === '~' || t === 'P') return;
      let wet = 0;
      for (let dy = 0; dy < k; dy++) for (let dx = 0; dx < k; dx++) if (m.rows[y * k + dy][x * k + dx] === '~') wet++;
      if (wet / (k * k) >= 0.6) bad.push(`${x},${y}`);
    }));
    expect(bad.filter(id => !KNOWN.wetTiles.has(id)), 'walkable but painted as river').toEqual([]);
    expect([...KNOWN.wetTiles].filter(id => !bad.includes(id)), 'fixed: take these out of KNOWN and STATUS.md').toEqual([]);
  });

  it('no object hides another', () => {
    const area = (b: Placement['box']) => (b.x1 - b.x0) * (b.y1 - b.y0);
    const bad: string[] = [];
    placed.forEach((a, i) => placed.forEach((b, j) => {
      if (i === j || a.o.type === 'town' || b.o.type === 'town') return;
      const front = a.p.z > b.p.z || (a.p.z === b.p.z && i > j);
      if (!front) return;
      const ix = Math.max(0, Math.min(a.p.box.x1, b.p.box.x1) - Math.max(a.p.box.x0, b.p.box.x0));
      const iy = Math.max(0, Math.min(a.p.box.y1, b.p.box.y1) - Math.max(a.p.box.y0, b.p.box.y0));
      if ((ix * iy) / area(b.p.box) > 0.3) bad.push(`${a.o.id}>${b.o.id}`);
    }));
    expect(bad.filter(id => !KNOWN.hidden.has(id)), 'hidden behind another object').toEqual([]);
    expect([...KNOWN.hidden].filter(id => !bad.includes(id)), 'fixed: take these out of KNOWN and STATUS.md').toEqual([]);
  });
});
