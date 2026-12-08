// The Lake Crossing map (src/data/maps/lake.json, made by tools/lake_layout.py) and the scenarios.
import { describe, expect, it } from 'vitest';
import {
  MAPS, ROUTE_OBJECTS, SCENARIOS, type Tile, activeHero, createWorld, findPath, mapHeight, mapImage, mapWidth, routeDaysToWin, terrainAt,
} from '../src/sim/world';
import { FACTION_IDS } from '../src/data/factions';

const lake = MAPS.lake;
const W = lake.terrain[0].length, H = lake.terrain.length;
const rot = (t: Tile): Tile => [W - 1 - t[0], H - 1 - t[1]];

describe('the lake map', () => {
  it('is larger than the basin and every row is the same length', () => {
    expect(W * H).toBeGreaterThan(40 * 26);
    expect(lake.terrain.every(r => r.length === W)).toBe(true);
  });

  it('has its water and rock the same turned half round (a ford one way is the portage the other)', () => {
    // meadow and woods follow the painting (tools/lake_layout.py follow_painting), so only those may differ
    const kind = (c: string) => ('.f'.includes(c) ? 'land' : 'FP'.includes(c) ? 'crossing' : c);
    const same = (a: string, b: string) => kind(a) === kind(b);
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      const [rx, ry] = rot([x, y]);
      expect(same(lake.terrain[y][x], lake.terrain[ry][rx]), `${x},${y}`).toBe(true);
    }
  });

  it('puts every object on open ground or woods, and has all three route posts', () => {
    for (const o of lake.objects) expect('.f'.includes(lake.terrain[o.tile[1]][o.tile[0]]), o.id).toBe(true);
    for (const id of ROUTE_OBJECTS) expect(lake.objects.some(o => o.id === id), id).toBe(true);
  });

  it('cannot be crossed by land without a ford or the portage', () => {
    const seen = new Set<string>();
    const start = lake.players[0].start;
    const todo: Tile[] = [start];
    seen.add(`${start}`);
    while (todo.length) {
      const t = todo.pop()!;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const n: Tile = [t[0] + dx, t[1] + dy];
        if (n[0] < 0 || n[1] < 0 || n[0] >= W || n[1] >= H || seen.has(`${n}`) || !'.f'.includes(lake.terrain[n[1]][n[0]])) continue;
        seen.add(`${n}`); todo.push(n);
      }
    }
    expect(seen.has(`${lake.players[1].start}`)).toBe(false);
  });

  it('puts the route posts as far from one start as from the other, for every faction', () => {
    // Each town stands north of its start, so each side has one post it reaches without going round its own town:
    // the posts can't all match one for one, but the nearest, middle and furthest come within 60 and all three
    // together within 3%.
    for (const f of FACTION_IDS) {
      const st = createWorld(1, undefined, [f, f], 'lake');
      st.objects = st.objects.filter(o => o.type !== 'guard');
      for (const pl of st.players) pl.resources.coin = 0; // on foot (boats: the next test)
      const cost = (p: number, id: string) => {
        const o = st.objects.find(x => x.id === id)!;
        const r = findPath(st, p, o.tile, true);
        return r ? r.cost[r.cost.length - 1] : Infinity;
      };
      const west = ROUTE_OBJECTS.map(id => cost(0, id)).sort((a, b) => a - b);
      const east = ROUTE_OBJECTS.map(id => cost(1, id)).sort((a, b) => a - b);
      west.forEach((c, i) => { expect(isFinite(c), `${f} ${i}`).toBe(true); expect(Math.abs(c - east[i]), `${f}: ${west} vs ${east}`).toBeLessThanOrEqual(60); });
      const sum = (a: number[]) => a.reduce((n, x) => n + x, 0);
      expect(Math.abs(sum(west) - sum(east)) / sum(west), `${f}: ${west} vs ${east}`).toBeLessThan(0.03);
    }
  });
});

describe('boats on the lake', () => {
  it('a boat from either town landing reaches the route posts at much the same cost', () => {
    for (const f of FACTION_IDS) {
      const st = createWorld(1, undefined, [f, f], 'lake');
      st.objects = st.objects.filter(o => o.type !== 'guard');
      const cost = (p: number, id: string) => {
        const o = st.objects.find(x => x.id === id)!;
        const r = findPath(st, p, o.tile, true);
        return r ? r.cost[r.cost.length - 1] : Infinity;
      };
      const sum = (p: number) => ROUTE_OBJECTS.reduce((n, id) => n + cost(p, id), 0);
      expect(Math.abs(sum(0) - sum(1)) / sum(0), f).toBeLessThan(0.08);
    }
  });
});

describe('scenarios', () => {
  it('each makes a world on its own map with the chosen factions', () => {
    for (const sc of SCENARIOS) {
      const st = createWorld(3, undefined, ['english', 'wabanaki'], sc.id);
      expect(st.scenario).toBe(sc.id);
      expect(mapImage(st)).toBe(MAPS[sc.map].image);
      expect([mapWidth(st), mapHeight(st)]).toEqual([MAPS[sc.map].terrain[0].length, MAPS[sc.map].terrain.length]);
      expect(st.players.map(p => p.faction)).toEqual(['english', 'wabanaki']);
      for (const p of [0, 1]) expect('.f'.includes(terrainAt(st, activeHero(st, p)!.tile))).toBe(true);
    }
  });

  it('the Village Treaty: two heroes a side, the village with the east, more coin for the west, no routes win', () => {
    const st = createWorld(3, undefined, ['french', 'haudenosaunee'], 'treaty');
    const plain = createWorld(3, undefined, ['french', 'haudenosaunee'], 'basin');
    expect(st.players.map(p => p.heroes.length)).toEqual([2, 2]);
    const [a, b] = st.players[0].heroes;
    expect(a.tile).not.toEqual(b.tile);
    expect(st.objects.find(o => o.id === 'village')!.owner).toBe(1);
    expect(st.players[0].resources.coin).toBe(plain.players[0].resources.coin + 1000);
    expect(routeDaysToWin(st)).toBe(0);
    expect(routeDaysToWin(plain)).toBe(4);
    expect(routeDaysToWin(createWorld(3, undefined, undefined, 'lake-race'))).toBe(3);
  });

  it('old saves without a map or scenario play the basin', () => {
    const st = createWorld(3);
    delete st.map; delete st.scenario;
    expect(mapImage(st)).toBe('L-10');
    expect(routeDaysToWin(st)).toBe(4);
  });
});
