import { describe, expect, it } from 'vitest';
import { DEFAULT_FACTIONS, FACTIONS, FACTION_IDS, factionOf } from '../src/data/factions';
import { BUILDINGS, ROSTER, createWorld, endTurn, scenarioOf, stepCost } from '../src/sim/world';
import { newWorld } from '../src/sim/mapAi';
import { UNITS } from '../src/sim/battle';

describe('faction table', () => {
  it('every faction names real units, a hero roster and buildings', () => {
    for (const id of FACTION_IDS) {
      const f = FACTIONS[id];
      for (const a of [...f.garrison, ...f.startArmy]) expect(UNITS[a.unit], `${id} ${a.unit}`).toBeDefined();
      for (const u of Object.keys(f.growth)) expect(UNITS[u], `${id} ${u}`).toBeDefined();
      expect(ROSTER[id]?.length, `${id} heroes`).toBeGreaterThan(0);
    }
  });

  it('the default pair is New France in the west and the Haudenosaunee in the east', () => {
    const w = createWorld();
    expect(w.players.map(p => p.faction)).toEqual([...DEFAULT_FACTIONS]);
    expect(w.players[0].heroes[0].army).toEqual(FACTIONS[DEFAULT_FACTIONS[0]].startArmy);
    expect(w.objects.filter(o => o.type === 'town').map(o => [o.id, o.faction, o.owner])).toEqual([['town-fr', 'french', 0], ['town-hd', 'haudenosaunee', 1]]);
  });

  it('the faction of each start is chosen at the start of the game', () => {
    const w = createWorld(1, undefined, ['haudenosaunee', 'french']);
    expect(w.players.map(p => p.faction)).toEqual(['haudenosaunee', 'french']);
    expect(w.players.map(p => p.heroes[0].id)).toEqual([ROSTER.haudenosaunee[0].id, ROSTER.french[0].id]);
    expect(w.players[0].heroes[0].army).toEqual(factionOf('haudenosaunee').startArmy);
    // the basin gives the east seat a little extra (scenarios.json), to even out the map
    const start = factionOf('french').startResources, bonus = scenarioOf('basin').bonus?.[1] ?? {};
    expect(w.players[1].resources).toEqual(Object.fromEntries(Object.entries(start).map(([r, n]) => [r, n + ((bonus as Record<string, number>)[r] ?? 0)])));
    const towns = w.objects.filter(o => o.type === 'town');
    expect(towns.map(o => [o.faction, o.owner, o.name])).toEqual([['haudenosaunee', 0, 'Kanyen Town'], ['french', 1, 'Fort Saint-Laurent']]);
    for (const t of towns) expect(t.built!.every(b => b in BUILDINGS[t.faction!].buildings)).toBe(true);
    for (const t of towns) expect(Object.keys(t.stock!).every(u => u in factionOf(t.faction).growth)).toBe(true);
    expect(newWorld(1, ['normal', 'hard'], ['french', 'french']).players.map(p => p.faction)).toEqual(['french', 'french']);
    expect(() => createWorld(1, undefined, ['norse', 'french'])).toThrow(/Unknown faction/);
  });

  it('movement costs come from the faction', () => {
    const w = createWorld();
    const forest = (() => { for (let y = 0; y < w.terrain.length; y++) { const x = w.terrain[y].indexOf('f'); if (x >= 0) return [x, y] as [number, number]; } throw new Error('no forest'); })();
    expect(stepCost(w, 'french', forest, false)).toBe(30);
    expect(stepCost(w, 'haudenosaunee', forest, false)).toBe(20);
  });
});

describe('seasonal camps', () => {
  it('weekly growth gains per site held, capped, for a faction with campGrowth', () => {
    const grown = (held: number) => {
      const w = createWorld();
      const town = w.objects.find(o => o.id === 'town-fr')!;
      const mines = w.objects.filter(o => o.type === 'mine');
      mines.forEach((m, i) => { m.owner = i < held ? 0 : null; });
      const unit = Object.keys(FACTIONS.french.growth)[0];
      town.stock![unit] = 0;
      while (w.day % 7 !== 0) endTurn(w), endTurn(w); // stop on the day before a week begins
      const before = town.stock![unit];
      endTurn(w); endTurn(w);
      return { gain: town.stock![unit] - before, base: FACTIONS.french.growth[unit], mines: mines.length };
    };
    FACTIONS.french.campGrowth = { per: 0.1, max: 0.5 };
    try {
      const zero = grown(0), two = grown(2), seven = grown(7);
      expect(seven.mines).toBeGreaterThanOrEqual(7);
      expect(two.gain).toBe(Math.round(two.base * 1.2));
      expect(seven.gain).toBe(Math.round(seven.base * 1.5));
      expect(zero.gain).toBe(zero.base);
    } finally { delete FACTIONS.french.campGrowth; }
  });
});
