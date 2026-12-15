// The factions' own commands, and handing a battle to the AI (Finish battle).
import { describe, expect, it } from 'vitest';
import { ABILITIES, type Stack, abilityAllowed, abilityUsable, act, activeStack, begin, commandsOf, createBattle, createCustomBattle, hasActed } from '../src/sim/battle';
import { chooseAbility, fightOut } from '../src/sim/ai';
import { FACTION_IDS } from '../src/data/factions';

/** A cleared field with these stacks, the first one to act, then the rest in order. Side 0 is `left`, side 1 `right`. */
function field(left: string, right: string, units: { side: 0 | 1; unit: string; at: [number, number]; count?: number; loaded?: boolean }[]) {
  const army = (s: 0 | 1) => units.filter(u => u.side === s).map(u => ({ unit: u.unit, count: u.count ?? 20 }));
  const hero = { name: 'Hero', portrait: '', attack: 0, defense: 0, command: 5 };
  const st = createCustomBattle('t', 7, { faction: left, name: left, hero, army: army(0) }, { faction: right, name: right, hero, army: army(1) }, 'B-01', [], []);
  const next = [0, 0];
  const stacks: Stack[] = units.map(u => {
    const id = `${u.side}-${next[u.side]++}`;
    const s = st.stacks.find(x => x.id === id)!;
    s.hex = { col: u.at[0], row: u.at[1] };
    s.loaded = u.loaded ?? true;
    return s;
  });
  st.active = stacks[0].id;
  st.queue = stacks.slice(1).map(s => s.id);
  return { st, stacks };
}

describe('faction commands', () => {
  it('gives every faction the shared three and one of its own, and neutrals only the shared three', () => {
    const own = FACTION_IDS.map(f => commandsOf(f)[3]);
    expect(own).toEqual(['pressOn', 'rush', 'makeReady', 'slipAway']);
    expect(commandsOf('neutral')).toEqual(['rally', 'volley', 'fieldworks']);
    const { st } = field('french', 'english', [{ side: 0, unit: 'U-FR-01', at: [0, 3] }, { side: 1, unit: 'U-EN-02', at: [10, 3] }]);
    expect(abilityAllowed(st, 0, 'pressOn')).toBe(true);
    expect(abilityAllowed(st, 0, 'makeReady')).toBe(false);
    expect(() => act(st, { type: 'ability', ability: 'rush' })).toThrow('not available');
  });

  it('Press On brings back a unit that has acted, reloaded, and only once a round', () => {
    const { st, stacks: [militia, marines] } = field('french', 'haudenosaunee', [
      { side: 0, unit: 'U-FR-01', at: [1, 3] }, { side: 0, unit: 'U-FR-03', at: [1, 1] }, { side: 1, unit: 'U-HD-04', at: [9, 3] },
    ]);
    expect(abilityUsable(st, 0, 'pressOn')).toBe(false); // no one has acted yet
    expect(() => act(st, { type: 'ability', ability: 'pressOn', target: marines.id })).toThrow('already acted');
    act(st, { type: 'fire', target: '1-0' });
    expect(militia.loaded).toBe(false);
    expect(hasActed(st, militia)).toBe(true);
    act(st, { type: 'ability', ability: 'pressOn', target: militia.id });
    expect(militia.loaded).toBe(true);
    expect(st.queue.at(-1)).toBe(militia.id);
    expect(st.sides[0].hero.command).toBe(5 - ABILITIES.pressOn.cost);
    expect(abilityUsable(st, 0, 'pressOn')).toBe(false); // one order a round
    expect(activeStack(st)!.id).toBe(marines.id); // and the unit to move keeps its turn
  });

  it('Sudden Rush stops strike-backs at melee units until the round ends', () => {
    const { st, stacks: [club, bows, militia] } = field('haudenosaunee', 'french', [
      { side: 0, unit: 'U-HD-04', at: [5, 3] }, { side: 0, unit: 'U-HD-02', at: [0, 0] }, { side: 1, unit: 'U-FR-04', at: [6, 3], count: 60 },
    ]);
    act(st, { type: 'ability', ability: 'rush' });
    expect(club.rush).toBe(true);
    expect(bows.rush).toBeFalsy();
    const before = club.count;
    const events = act(st, { type: 'attack', target: militia.id });
    expect(events.filter(e => e.type === 'melee')).toHaveLength(1);
    expect(club.count).toBe(before);
    const round = st.round;
    while (st.round === round && st.winner === null) act(st, { type: 'defend' });
    expect(club.rush).toBe(false);
  });

  it('Make Ready reloads every unloaded unit but those with an enemy next to them', () => {
    const { st, stacks: [, line, pinned] } = field('english', 'haudenosaunee', [
      { side: 0, unit: 'U-EN-02', at: [1, 1] }, { side: 0, unit: 'U-EN-01', at: [1, 5], loaded: false }, { side: 0, unit: 'U-EN-06', at: [5, 3], loaded: false },
      { side: 1, unit: 'U-HD-04', at: [6, 3] },
    ]);
    const events = act(st, { type: 'ability', ability: 'makeReady' });
    expect(events.map(e => e.type)).toEqual(['ability', 'reload']);
    expect(line.loaded).toBe(true);
    expect(pinned.loaded).toBe(false);
  });

  it('Slip Away frees a pinned unit, which still takes its turn', () => {
    const { st, stacks: [hunters, clubs] } = field('wabanaki', 'haudenosaunee', [
      { side: 0, unit: 'U-WB-01', at: [4, 3] }, { side: 1, unit: 'U-HD-04', at: [5, 3] },
    ]);
    expect(() => act(st, { type: 'fire', target: clubs.id })).toThrow('cannot fire');
    expect(() => act(st, { type: 'ability', ability: 'slipAway', hex: { col: 0, row: 3 } })).toThrow('cannot reach');
    expect(st.sides[0].hero.command).toBe(5); // a refused order costs nothing
    act(st, { type: 'ability', ability: 'slipAway', hex: { col: 2, row: 3 } });
    expect(activeStack(st)!.id).toBe(hunters.id);
    expect(act(st, { type: 'fire', target: clubs.id })[0].type).toBe('fire');
  });

  it('Slip Away needs an enemy next to the unit', () => {
    const { st } = field('wabanaki', 'french', [{ side: 0, unit: 'U-WB-01', at: [1, 3] }, { side: 1, unit: 'U-FR-01', at: [9, 3] }]);
    expect(abilityUsable(st, 0, 'slipAway')).toBe(false);
    expect(() => act(st, { type: 'ability', ability: 'slipAway', hex: { col: 2, row: 3 } })).toThrow('an enemy next to');
  });

  it('the AI readies an emptied English line', () => {
    const { st } = field('english', 'french', [
      { side: 0, unit: 'U-EN-01', at: [2, 2], loaded: false }, { side: 0, unit: 'U-EN-06', at: [2, 4], loaded: false }, { side: 0, unit: 'U-EN-02', at: [1, 3], loaded: false },
      { side: 1, unit: 'U-FR-01', at: [7, 3], count: 40 }, { side: 1, unit: 'U-FR-03', at: [7, 2], count: 20 },
    ]);
    expect(chooseAbility(st)).toMatchObject({ ability: 'makeReady' });
  });
});

describe('Finish battle', () => {
  it('plays a battle out from any point, the same way every time', () => {
    const play = () => {
      const st = createBattle('forest-edge', 21);
      begin(st);
      for (let i = 0; i < 4; i++) act(st, { type: 'defend' });
      return fightOut(st);
    };
    const a = play();
    expect(a.winner).not.toBeNull();
    expect(a.active).toBeNull();
    expect(play()).toEqual(a);
    expect(fightOut(a)).toBe(a); // nothing left to do
  });
});
