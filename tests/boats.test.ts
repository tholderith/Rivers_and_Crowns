// Boats (Phase 5): a hero hires a boat at a landing, moves over water, and steps ashore anywhere.
import { describe, expect, it } from 'vitest';
import { factionOf } from '../src/data/factions';
import { type Tile, type WorldState, createWorld, findPath, maxMove, moveHero, terrainAt, whyUnreachable } from '../src/sim/world';

/** The basin has no landings (boats are a Lake Crossing feature), so the tests put one on its upper river's west bank. */
const SITES: Record<string, Tile> = { 'landing-nw': [13, 8] };
function landing(st: WorldState, id: string): Tile {
  if (!st.objects.some(o => o.id === id)) st.objects.push({ id, type: 'landing', name: 'Landing', tile: [...SITES[id]] as Tile, sprite: 'L-13/L-13-01' });
  return st.objects.find(o => o.id === id)!.tile;
}
/** Player 0's hero, moved to a tile with a fresh day's movement. */
function at(st: WorldState, t: Tile) {
  const h = st.players[0].heroes[0];
  h.tile = [...t] as Tile;
  h.mp = maxMove(st, 0, h);
  return h;
}
/** Move player 0's hero toward a tile day by day until it gets there (at most `days`). */
function travel(st: WorldState, goal: Tile, days = 4) {
  const h = st.players[0].heroes[0];
  for (let d = 0; d < days && !(h.tile[0] === goal[0] && h.tile[1] === goal[1]); d++) {
    if (d) h.mp = maxMove(st, 0, h);
    moveHero(st, findPath(st, 0, goal)!.path);
  }
  return h;
}
const water = (st: WorldState, t: Tile) => terrainAt(st, t) === '~' || terrainAt(st, t) === 'F';

describe('boats', () => {
  it('the lake has a landing below each town, twins of each other', () => {
    const st = createWorld(1, undefined, undefined, 'lake');
    const ls = st.objects.filter(o => o.type === 'landing');
    expect(ls.map(o => o.id).sort()).toEqual(['landing-e', 'landing-w']);
    const [w, e] = ['landing-w', 'landing-e'].map(id => ls.find(o => o.id === id)!.tile);
    expect(e).toEqual([47 - w[0], 31 - w[1]]);
    for (const t of [w, e]) expect([-1, 0, 1].some(dx => [-1, 0, 1].some(dy => terrainAt(st, [t[0] + dx, t[1] + dy]) === '~'))).toBe(true);
  });

  it('a hero at a landing hires a boat, crosses the water and steps ashore', () => {
    const st = createWorld(1);
    st.objects = st.objects.filter(o => o.type !== 'guard');
    const h = at(st, landing(st, 'landing-nw'));
    const coin = st.players[0].resources.coin;
    const goal: Tile = [21, 8]; // the far bank of the upper river
    const r = findPath(st, 0, goal)!;
    expect(r).not.toBeNull();
    expect(r.path.some(t => terrainAt(st, t) === '~')).toBe(true);
    travel(st, goal);
    expect(h.tile).toEqual(goal);
    expect(h.afloat).toBe(false);
    expect(st.players[0].resources.coin).toBe(coin - factionOf('french').boat.fee);
    expect(st.log.some(l => l.includes('bateau'))).toBe(true);
  });

  it('a hero stays afloat when its move ends on the water, and pays only once', () => {
    const st = createWorld(1);
    const h = at(st, landing(st, 'landing-nw'));
    const coin = st.players[0].resources.coin;
    const out: Tile = [16, 6];
    expect(terrainAt(st, out)).toBe('~');
    travel(st, out);
    expect(h.tile).toEqual(out);
    expect(h.afloat).toBe(true);
    // afloat, the next move over water needs no landing and no fee
    const more: Tile = [19, 3];
    expect(water(st, more)).toBe(true);
    travel(st, more);
    expect(h.tile).toEqual(more);
    expect(st.players[0].resources.coin).toBe(coin - factionOf('french').boat.fee);
  });

  it('no boat without the fee, and none away from a landing', () => {
    const st = createWorld(1);
    at(st, landing(st, 'landing-nw'));
    st.players[0].resources.coin = factionOf('french').boat.fee - 1;
    expect(findPath(st, 0, [16, 6])).toBeNull();
    expect(whyUnreachable(st, 0, [16, 6])).toMatch(/landing/);
    st.players[0].resources.coin = 5000;
    const t = landing(st, 'landing-nw');
    at(st, [t[0], t[1] - 2]); // on the bank, but not at the landing
    const r = findPath(st, 0, [16, 6])!;
    expect(r.path[0]).not.toEqual([16, 6]);
    expect(r.path.some(p => p[0] === t[0] && p[1] === t[1])).toBe(true); // it walks to the landing first
  });

  it('boats are faster than walking round, and the Wabanaki canoe is cheapest', () => {
    const st = createWorld(1);
    st.objects = st.objects.filter(o => o.type !== 'guard');
    at(st, landing(st, 'landing-nw'));
    const goal: Tile = [24, 22]; // down the river to the lake's far shore
    const byBoat = findPath(st, 0, goal)!.cost.at(-1)!;
    st.players[0].resources.coin = 0;
    const onFoot = findPath(st, 0, goal)!.cost.at(-1)!;
    expect(byBoat).toBeLessThan(onFoot);
    const wb = factionOf('wabanaki').boat, others = ['french', 'english', 'haudenosaunee'].map(f => factionOf(f).boat);
    for (const b of others) {
      expect(wb.fee).toBeLessThan(b.fee);
      expect(wb.water).toBeLessThan(b.water);
      expect(wb.board).toBeLessThan(b.board);
      expect(b.carried).toBe(false);
    }
    expect(wb.carried).toBe(true);
  });

  it('a Wabanaki canoe is carried over a portage; other boats are left at it', () => {
    const run = (faction: string) => {
      const st = createWorld(1, undefined, [faction, 'english']);
      const h = at(st, [24, 16]); // on the river just above the portage
      h.afloat = true;
      h.mp = 999;
      st.objects = st.objects.filter(o => o.type !== 'guard' && o.id !== 'portage-camp');
      const p: Tile = [24, 18];
      expect(terrainAt(st, p)).toBe('P');
      moveHero(st, findPath(st, 0, p)!.path);
      return h.afloat;
    };
    expect(terrainAt(createWorld(1), [24, 16])).toBe('~');
    expect(run('wabanaki')).toBe(true);
    expect(run('french')).toBe(false);
  });

  it('old saves without the afloat flag load as on foot', () => {
    const st = createWorld(1);
    const h = at(st, [8, 13]);
    delete h.afloat;
    expect(findPath(st, 0, [9, 13])).not.toBeNull();
  });
});

describe('stepping ashore', () => {
  it('ends the day, so the path search counts the rest of the day as spent', () => {
    const st = createWorld(1);
    st.objects = st.objects.filter(o => o.type !== 'guard');
    const h = at(st, landing(st, 'landing-nw'));
    const r = findPath(st, 0, [21, 8])!;
    const ashore = r.path.findIndex((t, i) => i > 0 && terrainAt(st, r.path[i - 1]) === '~' && terrainAt(st, t) !== '~' && terrainAt(st, t) !== 'F');
    expect(ashore).toBeGreaterThan(0);
    // the cost at the landing step is a whole number of days of movement
    const perDay = maxMove(st, 0, h);
    expect((r.cost[ashore] - h.mp) % perDay).toBe(0);
  });
});
