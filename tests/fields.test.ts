// Battlefields laid out from the seed, and the river at a ford.

import { describe, expect, it } from 'vitest';
import { WADING, begin, canDig, createCustomBattle, damageRoll, inShallows, reachable, type BattleState } from '../src/sim/battle';
import { RIVER, layField } from '../src/sim/fields';
import { fromKey, key } from '../src/sim/hex';
import { fightOut } from '../src/sim/ai';
import { createWorld, encounterBattle } from '../src/sim/world';

const hero = { name: 'x', portrait: '', attack: 0, defense: 0, command: 0 };
const side = (faction: string, army: { unit: string; count: number }[]) => ({ faction, name: faction, hero, army });
const ford = (seed: number, winter = false): BattleState => {
  const f = layField('B-02', seed, winter);
  return createCustomBattle('f', seed, side('french', [{ unit: 'U-FR-01', count: 20 }, { unit: 'U-FR-04', count: 8 }]), side('haudenosaunee', [{ unit: 'U-HD-04', count: 12 }, { unit: 'U-HD-01', count: 16 }]), 'B-02', f.woods, f.rocks, f);
};

describe('battlefields', () => {
  it.each(['B-01', 'B-02', 'B-03'])('%s: every fight has its own ground, the same for the same seed', bg => {
    const all = Array.from({ length: 60 }, (_, s) => layField(bg, s + 1));
    expect(new Set(all.map(f => [...f.woods].sort().join(' ') + '|' + f.rocks.join(' '))).size).toBeGreaterThan(50);
    expect(layField(bg, 9)).toEqual(layField(bg, 9));
    for (const f of all) {
      const col = (ks: string[], c: number) => ks.filter(k => fromKey(k).col === c).length;
      for (let c = 0; c < 5; c++) { // the two sides get the same, column for column
        expect(col(f.woods, c)).toBe(col(f.woods, 10 - c));
        expect(col(f.rocks, c)).toBe(col(f.rocks, 10 - c));
      }
      expect(f.rocks.some(k => [0, 1, 9, 10].includes(fromKey(k).col))).toBe(false);
      const used = [...f.woods, ...f.rocks, ...(f.deep ?? []), ...(f.shallows ?? [])];
      expect(new Set(used).size).toBe(used.length);
      expect(f.woods.length).toBeGreaterThan(3);
    }
  });

  it('no one swims, wading is slow, and a unit in the shallows takes more', () => {
    const st = ford(3);
    begin(st);
    const s = st.stacks[0], foe = st.stacks[2];
    s.hex = { col: 4, row: 3 };
    const r = reachable(st, s, 99);
    for (const k of RIVER.deep) expect(r.has(k)).toBe(false);
    expect(reachable(st, s, 2).get('5,3')?.cost).toBe(2);
    expect(reachable(st, s, 1).has('5,3')).toBe(false);
    st.woods = []; 
    const hit = (h: string) => { foe.hex = fromKey(h); return damageRoll(st, s, foe, { ranged: true, from: s.hex, moved: 0, average: true }).damage; };
    expect(hit('5,3') / hit('7,3')).toBeCloseTo(1 + WADING, 1);
    expect(canDig(st, { col: 5, row: 4 })).toBe(false);
    expect(inShallows(st, { col: 5, row: 4 })).toBe(true);
  });

  it('in winter the river is ice, and open ground to everyone', () => {
    const st = ford(3, true);
    begin(st);
    const s = st.stacks[0];
    s.hex = { col: 4, row: 3 };
    expect(reachable(st, s, 1).has('5,3')).toBe(true);
    expect(reachable(st, s, 99).has('5,0')).toBe(true);
  });

  it('the AI crosses the river and fights it out', () => {
    for (let seed = 1; seed <= 24; seed++) {
      const st = ford(seed);
      begin(st);
      fightOut(st);
      expect(st.winner, `seed ${seed}`).not.toBe('draw');
      expect(st.round).toBeLessThan(45);
    }
  });

  it('a fight on a ford tile is fought at the river', () => {
    const st = createWorld(1);
    const h = st.players[0].heroes[0];
    h.tile = [13, 13];
    st.encounter = { kind: 'guard', attacker: h.id, object: 'g-deserters' };
    const b = encounterBattle(st, 'm', 5);
    expect(b.background).toBe('B-02');
    expect(b.shallows).toEqual(RIVER.shallows);
    expect(b.stacks.every(s => !RIVER.deep.includes(key(s.hex)))).toBe(true);
    st.day = 30;
    expect(encounterBattle(st, 'm', 5).shallows).toBeUndefined();
    expect(encounterBattle(st, 'm', 5).winter).toBe(true);
  });
});
