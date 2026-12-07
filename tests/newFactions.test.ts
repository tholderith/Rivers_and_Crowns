import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { FACTIONS, FACTION_IDS } from '../src/data/factions';
import { UNITS } from '../src/sim/battle';
import { BUILDINGS, ROSTER, createWorld, endTurn, type WorldState } from '../src/sim/world';
import { aiTurn as playAiTurn } from '../src/sim/mapAi';

describe('four factions', () => {
  it('has the four factions', () => {
    expect(FACTION_IDS).toEqual(['french', 'haudenosaunee', 'english', 'wabanaki']);
  });

  it.each(FACTION_IDS)('%s: every unit is recruitable from a building and has growth', f => {
    const units = Object.keys(UNITS).filter(u => UNITS[u].faction === f);
    expect(units.length).toBe(7);
    const recruitable = new Set<string>(BUILDINGS[f].base);
    for (const b of Object.values(BUILDINGS[f].buildings)) for (const u of b.dwelling ?? []) recruitable.add(u);
    for (const u of units) {
      expect(recruitable.has(u), `${u} recruitable`).toBe(true);
      expect(FACTIONS[f].growth[u], `${u} growth`).toBeGreaterThan(0);
    }
    expect(Object.keys(FACTIONS[f].growth).sort()).toEqual([...units].sort());
    for (const id of FACTIONS[f].aiBuild) expect(BUILDINGS[f].buildings[id], `${f} aiBuild ${id}`).toBeDefined();
    for (const b of Object.values(BUILDINGS[f].buildings)) for (const n of b.needs ?? []) expect(BUILDINGS[f].buildings[n]).toBeDefined();
    expect(ROSTER[f].length).toBe(3);
    expect(Object.values(BUILDINGS[f].buildings).some(b => b.walls === 1 && b.built)).toBe(true);
  });

  it('every unit has a sprite file for each of its four poses', () => {
    const missing = Object.values(UNITS).flatMap(u => Object.values(u.poses).map(n => `public/assets/sprites/${u.id}/${u.id}-${String(n).padStart(2, '0')}.webp`))
      .filter(f => !existsSync(f));
    expect(missing).toEqual([]);
  });

  it('faction colours are distinct', () => {
    const colours = FACTION_IDS.map(f => FACTIONS[f].color);
    expect(new Set(colours).size).toBe(colours.length);
  });

  const pairs = FACTION_IDS.flatMap(a => FACTION_IDS.map(b => [a, b] as [string, string]));
  it.each(pairs)('%s (west) vs %s (east): a few AI turns run', async (a, b) => {
    const w: WorldState = createWorld(3, undefined, [a, b]);
    expect(w.players.map(p => p.faction)).toEqual([a, b]);
    for (let i = 0; i < 12; i++) {
      await playAiTurn(w, { fight: () => { /* battles are not fought here */ } });
      endTurn(w);
    }
    expect(w.day).toBeGreaterThan(1);
  }, 30000); // 12 AI days: up to about 5 s each
});
