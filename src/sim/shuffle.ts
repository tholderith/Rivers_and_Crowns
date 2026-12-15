// A fresh layout of a map for one game: mines, finds, wild guards and places move, what the finds hold changes
// hands, and wild guards change kind. Fair by construction: an object may only move to ground that takes about as
// long to reach from each town as its drawn place did, what was open without a fight stays open, and finds only
// trade contents with others on the same side of the map. Deterministic: the game's seed decides everything.

import { nextRandom } from './rng';
import { type ArmyStack, type Tile, type WObject, type WorldState, ROUTE_OBJECTS, armyPower, inMap, terrainAt, townFootprint } from './world';

/** How much nearer or further (in tenths of a movement point; open ground is 20 a tile) an object may end up from either town. */
export const LEEWAY = 110;
const COST: Record<string, number> = { '.': 20, f: 30, F: 45, P: 45 };
const WILD: { name: string; sprite: string; unit: string }[] = [
  { name: 'Wolf pack', sprite: 'L-08/L-08-01', unit: 'U-NE-01' },
  { name: 'Black bear', sprite: 'L-08/L-08-02', unit: 'U-NE-02' },
  { name: 'Catamounts', sprite: 'U-NE-04/U-NE-04-01', unit: 'U-NE-04' },
];
const FISHING = 'L-04/L-04-05';
const isWild = (o: WObject) => o.type === 'guard' && !o.fixed && !!o.army?.every(a => WILD.some(w => w.unit === a.unit));
const key = (x: number, y: number) => y * 1000 + x;
const cheb = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

/** Travel cost from a tile to everywhere for an ordinary traveller (no faction's habits), not entering `blocked`. */
export function travel(st: WorldState, from: Tile, blocked: Set<number> = new Set()): Map<number, number> {
  const dist = new Map<number, number>([[key(...from), 0]]);
  // buckets of five: every cost is a multiple of it or close enough, so this is a plain bucket queue
  const buckets: Tile[][] = [[from]];
  for (let b = 0; b < buckets.length; b++) for (const cur of buckets[b] ?? []) {
    const d0 = dist.get(key(...cur))!;
    if (Math.floor(d0 / 5) !== b) continue;
    for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
      const n: Tile = [cur[0] + dx, cur[1] + dy];
      if ((!dx && !dy) || !inMap(st, n) || blocked.has(key(...n))) continue;
      const c = COST[terrainAt(st, n)];
      if (!c) continue;
      const d = d0 + (dx && dy ? Math.round(c * 1.4) : c);
      if (d >= (dist.get(key(...n)) ?? Infinity)) continue;
      dist.set(key(...n), d);
      (buckets[Math.floor(d / 5)] ??= []).push(n);
    }
  }
  return dist;
}

const big = (o: WObject) => o.type === 'mine' || o.type === 'site' || o.type === 'village' || o.type === 'tower' || o.type === 'landing';

/** Where each town's people can go without a fight: the tiles they reach going round every guard and object. */
function openGround(st: WorldState, towns: WObject[]): Set<number>[] {
  const blocked = new Set<number>();
  for (const o of st.objects) {
    if (o.gone) continue;
    if (o.type === 'town') for (const t of townFootprint(o)) blocked.add(key(...t));
    else if (o.type !== 'landing') blocked.add(key(...o.tile));
    if (o.type === 'guard') for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) blocked.add(key(o.tile[0] + x, o.tile[1] + y));
  }
  return towns.map(t => new Set(travel(st, [t.tile[0], t.tile[1] + 1], blocked).keys()));
}
/** The objects a town's people can walk up to without a fight. */
const within = (st: WorldState, open: Set<number>) => new Set(st.objects.filter(o => {
  for (let y = -1; y <= 1; y++) for (let x = -1; x <= 1; x++) if (open.has(key(o.tile[0] + x, o.tile[1] + y))) return true;
  return false;
}).map(o => o.id));

/** Lay the map out afresh. Leaves it as drawn if no fair layout turns up in a fair number of tries. Returns whether it did. */
export function shuffleMap(st: WorldState): boolean {
  const rng = { rng: (st.seed * 7919 + 17) | 0 };
  const pick = <T>(a: T[]): T => a[Math.floor(nextRandom(rng) * a.length)];
  const towns = st.objects.filter(o => o.type === 'town' && o.owner != null).sort((a, b) => a.owner! - b.owner!);
  const body = new Set(towns.flatMap(t => townFootprint(t)).map(t => key(...t)));
  const far = towns.map(t => travel(st, t.tile, body));
  const before = openGround(st, towns).map(g => within(st, g));
  const drawn = new Map(st.objects.map(o => [o.id, [...o.tile] as Tile]));

  const moves = (o: WObject) => !o.fixed && !o.gone && !ROUTE_OBJECTS.includes(o.id)
    && (o.type === 'mine' || o.type === 'pickup' || isWild(o) || (o.type === 'site' && o.kind !== 'canoe'));
  const movers = st.objects.filter(moves);
  // a guard goes with the finds it stands over
  const ward = new Map<string, WObject>();
  for (const g of movers) if (g.type === 'guard') {
    const w = movers.find(o => o.type === 'pickup' && cheb(o.tile, g.tile) === 1 && ![...ward.values()].includes(o));
    if (w) ward.set(g.id, w);
  }
  const order = [...movers.filter(o => o.type === 'mine'), ...movers.filter(o => o.type === 'site'),
    ...movers.filter(o => o.type === 'pickup'), ...movers.filter(o => o.type === 'guard')];

  // ground an object can stand on: land all round it, clear of the towns
  const land: Tile[] = [];
  st.terrain.forEach((row, y) => [...row].forEach((c, x) => {
    if (c !== '.' && c !== 'f') return;
    if (towns.some(t => x >= t.tile[0] - 4 && x <= t.tile[0] + 3 && y >= t.tile[1] - 4 && y <= t.tile[1] + 3)) return;
    if (x < 1 || y < 1 || y > st.terrain.length - 2 || x > row.length - 2) return;
    for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) if (!'.f'.includes(st.terrain[y + dy][x + dx])) return;
    land.push([x, y]);
  }));
  const near = (o: WObject, t: Tile, leeway: number) => far.every(f => {
    const a = f.get(key(...drawn.get(o.id)!)), b = f.get(key(...t));
    return a === undefined || b === undefined ? a === b : Math.abs(a - b) <= leeway;
  });

  // fishing camps keep to the water
  const byWater = (o: WObject, t: Tile) => o.sprite !== FISHING || st.terrain.some((row, y) => Math.abs(y - t[1]) <= 4 && /[~F]/.test(row.slice(Math.max(0, t[0] - 4), t[0] + 5)));

  for (let attempt = 0; attempt < 60; attempt++) {
    const placed = st.objects.filter(o => !movers.includes(o) && !o.gone);
    const clear = (o: WObject, t: Tile) => placed.every(p => p === ward.get(o.id)
      || (p.type === 'town' || cheb(p.tile, t) >= (big(o) && big(p) ? 3 : p.type === 'guard' || o.type === 'guard' ? 3 : 2)));
    let ok = true;
    for (const o of order) {
      const w = ward.get(o.id);
      const spots = land.filter(t => (w ? cheb(w.tile, t) === 1 && near(o, t, LEEWAY * 2) : near(o, t, LEEWAY)) && byWater(o, t) && clear(o, t));
      // nowhere else as fair: it stays, if what has been placed leaves it room
      if (!spots.length && clear(o, drawn.get(o.id)!)) spots.push(drawn.get(o.id)!);
      if (!spots.length) { ok = false; break; }
      o.tile = [...pick(spots)] as Tile;
      placed.push(o);
    }
    // everything a town could walk to without a fight, it still can
    const after = ok ? openGround(st, towns).map(g => within(st, g)) : [];
    if (ok && before.every((ids, i) => [...ids].every(id => after[i].has(id)))) {
      tradeFinds(movers.filter(o => o.type === 'pickup' && !o.gone), far, pick);
      for (const g of movers) if (g.type === 'guard') changeKind(g, pick(WILD));
      return true;
    }
    for (const o of order) o.tile = [...drawn.get(o.id)!] as Tile;
  }
  return false;
}

/** Finds nearer to one town trade what they hold among themselves. */
function tradeFinds(finds: WObject[], far: Map<number, number>[], pick: <T>(a: T[]) => T) {
  for (let side = 0; side < far.length; side++) {
    const mine = finds.filter(o => {
      const d = far.map(f => f.get(key(...o.tile)) ?? Infinity);
      return d.indexOf(Math.min(...d)) === side;
    });
    const held = mine.map(o => ({ give: o.give, bonus: o.bonus, item: o.item, sprite: o.sprite }));
    for (const o of mine) {
      const h = pick(held);
      held.splice(held.indexOf(h), 1);
      Object.assign(o, h);
    }
  }
}

/** Wild guards of another kind, as strong as the old ones were. */
function changeKind(g: WObject, kind: typeof WILD[number]) {
  const power = armyPower(g.army!);
  const one = armyPower([{ unit: kind.unit, count: 1 }]);
  g.army = [{ unit: kind.unit, count: Math.max(1, Math.round(power / one)) }] as ArmyStack[];
  g.name = kind.name;
  g.sprite = kind.sprite;
}
