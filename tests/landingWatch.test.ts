// The landing watch, the town gate and the AI's sense of danger (the Lake Crossing balance pass).
import { describe, expect, it } from 'vitest';
import { type HeroState, type Tile, type WorldState, createWorld, keepsLandingWatch, maxMove, moveHero, shelteringTown, showsHero } from '../src/sim/world';
import { aiTarget, seenEnemies } from '../src/sim/mapAi';

const lake = () => createWorld(1, undefined, ['french', 'wabanaki'], 'lake');
const obj = (st: WorldState, id: string) => st.objects.find(o => o.id === id)!;
const same = (a: Tile | null, b: Tile) => !!a && a[0] === b[0] && a[1] === b[1];
/** A player's starting hero, moved to a tile with a fresh day's movement. */
function put(st: WorldState, p: number, t: Tile, afloat = false): HeroState {
  const h = st.players[p].heroes[0];
  h.tile = [...t] as Tile;
  h.afloat = afloat;
  h.mp = maxMove(st, p, h);
  return h;
}

describe('the landing watch', () => {
  it('each lake town keeps a watch at its own landing', () => {
    const st = lake();
    expect(obj(st, 'landing-w').watch).toBe('town-w');
    expect(obj(st, 'landing-e').watch).toBe('town-e');
    expect(keepsLandingWatch(st, 0)).toBe(true);
    expect(keepsLandingWatch(st, 1)).toBe(true);
    // the basin has no landings, so no watch
    expect(keepsLandingWatch(createWorld(1), 0)).toBe(false);
  });

  it('sees a boat anywhere on the lake, but not a hero on the far shore', () => {
    const st = lake();
    const canoe = put(st, 1, [20, 18], true); // mid-lake, 13 tiles from the west town: beyond its sight
    expect(st.players[0].explored.includes('20,18')).toBe(false);
    expect(seenEnemies(st, 0).some(e => e.hero === canoe)).toBe(true);
    expect(showsHero(st, 0, 1, canoe)).toBe(true);
    canoe.afloat = false; // the same hero ashore (on foot) is hidden by the fog
    expect(seenEnemies(st, 0).some(e => e.hero === canoe)).toBe(false);
    expect(showsHero(st, 0, 1, canoe)).toBe(false);
  });

  it('is lost with the town', () => {
    const st = lake();
    obj(st, 'town-w').owner = 1;
    expect(keepsLandingWatch(st, 0)).toBe(false);
  });
});

describe('a hero at its own gate', () => {
  it('stands with the town: attacking it storms the town', () => {
    const st = lake();
    const gate = st.players[1].heroes[0].tile; // the east hero starts at its town's gate
    expect(shelteringTown(st, 1, st.players[1].heroes[0])?.id).toBe('town-e');
    put(st, 0, [gate[0] - 1, gate[1] + 1]);
    moveHero(st, [gate]);
    expect(st.encounter).toMatchObject({ kind: 'town', object: 'town-e' });
  });

  it('away from the gate it is fought in the field', () => {
    const st = lake();
    const foe = put(st, 1, [30, 22]);
    expect(shelteringTown(st, 1, foe)).toBeUndefined();
    put(st, 0, [29, 22]);
    moveHero(st, [foe.tile]);
    expect(st.encounter).toMatchObject({ kind: 'hero', player: 1 });
  });
});

describe('the map AI and danger', () => {
  it('a hero at home stays there while an army that would beat it is within a day', () => {
    const st = lake();
    st.players[0].resources.coin = 0;
    const main = st.players[0].heroes[0];
    main.army = [{ unit: 'U-FR-01', count: 5 }];
    const foe = put(st, 1, [13, 19]);
    foe.army = [{ unit: 'U-WB-04', count: 40 }];
    expect(aiTarget(st)).toBeNull();
  });

  it('a canoe seen by the watch, a day or two off by water, brings the main army home', () => {
    const st = lake();
    st.players[0].resources.coin = 0;
    const home = obj(st, 'town-w');
    home.army = [{ unit: 'U-FR-01', count: 2 }]; // nothing at home worth collecting, so only a threat calls the army back
    const main = put(st, 0, [13, 27]); // the south shore by the portage, about two days' march from home
    main.army = [{ unit: 'U-FR-01', count: 60 }, { unit: 'U-FR-03', count: 20 }];
    // a canoe army in the middle of the lake: too far to walk home in two days, close enough to paddle it
    const foe = put(st, 1, [30, 16], true);
    foe.army = [{ unit: 'U-WB-04', count: 30 }];
    const before = aiTarget(st);
    expect(before && Math.max(Math.abs(before[0] - home.tile[0]), Math.abs(before[1] - home.tile[1]))).toBeLessThanOrEqual(1);
    // without the watch the canoe goes unseen, and the main army carries on with its own business
    obj(st, 'landing-w').watch = undefined;
    expect(same(aiTarget(st), home.tile)).toBe(false);
  });
});
