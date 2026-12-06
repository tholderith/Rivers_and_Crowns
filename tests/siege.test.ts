import { describe, expect, it } from 'vitest';
import {
  type BattleState, act, alive, begin, createCustomBattle, edgeKey, overWall, preview, reachable, townDefences, walled,
} from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { key } from '../src/sim/hex';
import { createWorld, encounterBattle } from '../src/sim/world';

const hero = { name: 'x', portrait: 'x', attack: 0, defense: 0, command: 0 };

function siege(level: number, left: { unit: string; count: number }[], right: { unit: string; count: number }[], seed = 1): BattleState {
  const st = createCustomBattle('s', seed, { faction: 'haudenosaunee', name: 'A', hero, army: left },
    { faction: 'french', name: 'D', hero, army: right }, 'B-04', [], []);
  const t = townDefences(level);
  st.works = t.works;
  st.barriers = t.barriers;
  st.walls = { faction: 'french', level };
  return st;
}

describe('town walls', () => {
  it('walls 2 close column 8 to the attackers except at the gate', () => {
    const { works, barriers } = townDefences(2);
    expect(works).toEqual(['8,0', '8,1', '8,2', '8,4', '8,5', '8,6']);
    // every edge between column 7 and a wall hex is walled; the gate (7,3)-(8,3) is open
    expect(barriers).toContain(edgeKey({ col: 7, row: 1 }, { col: 8, row: 1 }));
    expect(barriers).toContain(edgeKey({ col: 7, row: 3 }, { col: 8, row: 2 }));
    expect(barriers).toContain(edgeKey({ col: 7, row: 3 }, { col: 8, row: 4 }));
    expect(barriers).not.toContain(edgeKey({ col: 7, row: 3 }, { col: 8, row: 3 }));
    // inside the column the wall hexes join freely
    expect(barriers).not.toContain(edgeKey({ col: 8, row: 0 }, { col: 8, row: 1 }));
    expect(barriers.length).toBe(12); // rows 0 and 6 lose an edge to the board side
  });

  it('walls 1 are three strongpoints walled on their NW, W and SW edges, open behind', () => {
    const { works, barriers } = townDefences(1);
    expect(works).toEqual(['8,1', '8,3', '8,5']);
    expect(barriers).toContain(edgeKey({ col: 8, row: 1 }, { col: 8, row: 0 })); // NW
    expect(barriers).toContain(edgeKey({ col: 8, row: 1 }, { col: 7, row: 1 })); // W
    expect(barriers).toContain(edgeKey({ col: 8, row: 1 }, { col: 8, row: 2 })); // SW
    expect(barriers).not.toContain(edgeKey({ col: 8, row: 1 }, { col: 9, row: 1 })); // E: open at the back
    expect(barriers.length).toBe(9);
  });

  it('no one walks through a wall; the way in is the gate', () => {
    const st = siege(2, [{ unit: 'U-HD-04', count: 10 }], [{ unit: 'U-FR-01', count: 10 }]);
    const s = st.stacks[0];
    s.hex = { col: 7, row: 1 };
    const r = reachable(st, s, 3);
    expect(r.has('8,1')).toBe(false); // straight through the wall
    expect(r.has('7,3')).toBe(true);
    const r2 = reachable(st, s, 4);
    expect(r2.has('8,3')).toBe(true); // round by the gate
    expect(r2.get('8,3')!.path.map(key)).toContain('7,3');
    // the defenders can't step out over it either
    const d = st.stacks[1];
    d.hex = { col: 8, row: 1 };
    expect(reachable(st, d, 1).has('7,1')).toBe(false);
  });

  it('a blow struck over the wall does half damage; the strike back over it does not', () => {
    const st = siege(2, [{ unit: 'U-HD-04', count: 20 }], [{ unit: 'U-FR-01', count: 20 }]);
    const [a, d] = st.stacks;
    a.hex = { col: 7, row: 1 };
    d.hex = { col: 8, row: 1 };
    expect(walled(st, a.hex, d.hex)).toBe(true);
    expect(overWall(st, a.hex, d.hex)).toBe(true);
    expect(overWall(st, d.hex, a.hex)).toBe(false);
    const over = preview(st, a, d, false, a.hex);
    expect(over.cover).toBe(true);
    st.barriers = [];
    const open = preview(st, a, d, false, a.hex);
    expect(open.cover).toBe(false);
    expect(over.damage).toBeCloseTo(open.damage / 2, 0);
  });

  it('attackers march for the gate instead of waiting at the wall', () => {
    const st = siege(2, [{ unit: 'U-HD-04', count: 30 }], [{ unit: 'U-FR-03', count: 10 }]);
    const [a, d] = st.stacks;
    d.hex = { col: 10, row: 1 }; // the defenders stand well back from the wall
    a.hex = { col: 6, row: 1 };
    begin(st);
    let toGate = false;
    for (let n = 0; n < 40 && st.winner === null; n++) {
      const ab = chooseAbility(st); if (ab) act(st, ab);
      for (const ev of act(st, chooseAction(st))) {
        if (ev.type === 'move' && ev.stack === a.id && ev.path.some(h => key(h) === '8,3')) toGate = true;
      }
    }
    expect(toGate).toBe(true);
  });

  it('a siege can still be won by the attackers and lost by them', () => {
    const fight = (att: number, def: number, seed: number) => {
      const st = siege(2, [{ unit: 'U-HD-04', count: att }, { unit: 'U-HD-02', count: att }], [{ unit: 'U-FR-01', count: def }, { unit: 'U-FR-03', count: def }], seed);
      begin(st);
      for (let n = 0; n < 3000 && st.winner === null; n++) { const ab = chooseAbility(st); if (ab) act(st, ab); act(st, chooseAction(st)); }
      return st.winner;
    };
    expect(fight(60, 10, 3)).toBe(0);
    expect(fight(10, 40, 4)).toBe(1);
  });

  it('the game and the AI-vs-AI tests set up a walled town the same way', () => {
    const w = createWorld(7);
    const town = w.objects.find(o => o.type === 'town' && o.faction === 'french')!;
    town.built = [...(town.built ?? []).filter(b => b !== 'palisade'), 'stone_rampart'];
    const enemy = w.players.findIndex(p => p.faction !== 'french');
    w.turn = enemy;
    const att = w.players[enemy].heroes[0];
    w.encounter = { kind: 'town', object: town.id, attacker: att.id } as typeof w.encounter;
    const st = encounterBattle(w, 'e', 1);
    expect(st.background).toBe('B-04');
    expect(st.walls?.faction).toBe('french');
    expect(st.barriers?.length ?? 0).toBeGreaterThan(0);
    expect(st.works.length).toBeGreaterThan(0);
    expect(alive(st).some(s => s.side === 1)).toBe(true);
  });
});
