// Battle AI: when the hero orders Fieldworks, Rally or Coordinated Volley.
import { describe, expect, it } from 'vitest';
import { act, activeStack, begin, createBattle, type Action, type BattleState, type Stack } from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { distance, key } from '../src/sim/hex';

/** A cleared field holding only the named units (by unit id, first stack of each), the first one to act. */
function field(units: { unit: string; at: [number, number]; loaded?: boolean; count?: number }[]) {
  const st = createBattle('forest-edge', 11);
  st.woods = []; st.rocks = [];
  const stacks: Stack[] = units.map(({ unit, at, loaded = true, count }) => {
    const s = st.stacks.find(o => o.unit === unit)!;
    s.hex = { col: at[0], row: at[1] };
    s.loaded = loaded;
    if (count) s.count = s.startCount = count;
    return s;
  });
  st.stacks = stacks;
  st.active = stacks[0].id;
  st.queue = stacks.slice(1).map(s => s.id);
  return { st, stacks };
}

const endOf = (st: BattleState, a: Action): string => {
  const s = activeStack(st)!;
  if (a.type === 'move') return key(a.to);
  if (a.type === 'reload') return key(a.to ?? s.hex);
  if (a.type === 'fire' || a.type === 'attack') return key(a.from ?? s.hex);
  return key(s.hex);
};

describe('battle AI: Fieldworks', () => {
  it('raises works where a drilled line will reload under enemy fire, then stands in them', () => {
    // Troupes de la Marine, unloaded in the open, out of charge reach of loaded Musket Warriors and Bowmen
    const { st, stacks: [marine] } = field([
      { unit: 'U-FR-03', at: [2, 3], loaded: false },
      { unit: 'U-FR-01', at: [1, 1] },
      { unit: 'U-HD-03', at: [9, 3] },
      { unit: 'U-HD-02', at: [8, 2] },
    ]);
    const ab = chooseAbility(st);
    expect(ab).toMatchObject({ type: 'ability', ability: 'fieldworks' });
    if (ab?.type !== 'ability' || !ab.hex) throw new Error('no works hex');
    expect(distance(ab.hex, marine.hex)).toBeLessThanOrEqual(2);
    act(st, ab);
    expect(st.works).toContain(key(ab.hex));
    expect(st.sides[0].hero.command).toBe(3);
    const a = chooseAction(st);
    expect(endOf(st, a)).toBe(key(ab.hex));
    act(st, a);
    expect(key(marine.hex)).toBe(key(ab.hex));
  });

  it('does not dig in against an enemy with no shooters (works only stop shot)', () => {
    const { st } = field([
      { unit: 'U-FR-03', at: [2, 3], loaded: false },
      { unit: 'U-FR-01', at: [1, 1] },
      { unit: 'U-HD-04', at: [8, 3] },
    ]);
    expect(chooseAbility(st)).toBeNull();
  });

  it('does not dig in for a unit that is going nowhere', () => {
    // a loaded line fires from where it stands: no hex to fortify ahead of it
    const { st } = field([
      { unit: 'U-FR-01', at: [2, 3] },
      { unit: 'U-HD-03', at: [7, 3] },
    ]);
    const ab = chooseAbility(st);
    expect(ab?.type === 'ability' && ab.ability === 'fieldworks').toBe(false);
  });

  it('prefers a Coordinated Volley when several loaded shooters are still to fire', () => {
    const { st } = field([
      { unit: 'U-FR-01', at: [3, 1] },
      { unit: 'U-FR-03', at: [3, 3] },
      { unit: 'U-FR-02', at: [3, 5] },
      { unit: 'U-HD-03', at: [7, 3] },
      { unit: 'U-HD-02', at: [7, 1] },
    ]);
    expect(chooseAbility(st)).toMatchObject({ type: 'ability', ability: 'volley' });
  });

  it('rallies a strong wavering unit, but does not waste command on a remnant', () => {
    const strong = field([
      { unit: 'U-FR-01', at: [3, 1] },
      { unit: 'U-FR-03', at: [3, 3] },
      { unit: 'U-HD-03', at: [7, 3] },
    ]);
    strong.stacks[1].wavering = true;
    expect(chooseAbility(strong.st)).toMatchObject({ type: 'ability', ability: 'rally', target: strong.stacks[1].id });
    const remnant = field([
      { unit: 'U-FR-01', at: [3, 1], loaded: false },
      { unit: 'U-FR-03', at: [3, 3], count: 1 },
      { unit: 'U-HD-03', at: [7, 3] },
    ]);
    remnant.stacks[1].wavering = true;
    expect(chooseAbility(remnant.st)).toBeNull();
  });

  it('a skirmisher does not step into charge reach just to fire from closer', () => {
    // Voyageurs could step up 2 hexes to bring the Musket Warriors into full range, but Club Warriors wait beyond
    const { st, stacks: [voy, , club] } = field([
      { unit: 'U-FR-02', at: [2, 3] },
      { unit: 'U-HD-03', at: [9, 2] },
      { unit: 'U-HD-04', at: [10, 4] },
    ]);
    const a = chooseAction(st);
    expect(a.type).toBe('fire');
    const end = a.type === 'fire' && a.from ? a.from : voy.hex;
    expect(distance(end, club.hex)).toBeGreaterThan(7); // Club Warriors move 6 and strike
  });

  it('aims for the firepower it can strip, not for hit points', () => {
    // 10 Troupes take ~9 of 15 Voyageurs (~36 damage a turn) or ~2.5 of 5 of the Band (~25 a turn): shoot the Voyageurs
    const { st, stacks: [, voy] } = field([
      { unit: 'U-FR-03', at: [3, 3], count: 10 },
      { unit: 'U-FR-02', at: [8, 2], count: 15 },
      { unit: 'U-HD-05', at: [8, 4], count: 5 },
    ]);
    voy.side = 1;
    expect(chooseAction(st)).toMatchObject({ type: 'fire', target: voy.id });
  });

  it('orders Fieldworks in ordinary AI-vs-AI battles, always legally', () => {
    let works = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const st = createBattle('forest-edge', seed, seed % 2 ? 'french' : 'haudenosaunee', seed % 2 ? 'haudenosaunee' : 'french');
      begin(st);
      for (let n = 0; n < 2000 && st.winner === null; n++) {
        const ab = chooseAbility(st);
        if (ab) act(st, ab); // throws if the order is illegal
        act(st, chooseAction(st));
      }
      expect(st.winner).not.toBeNull();
      works += st.works.length;
    }
    expect(works).toBeGreaterThan(0);
  });
});
