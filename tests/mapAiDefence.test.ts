import { describe, expect, it } from 'vitest';
import { type HeroState, type Tile, type WorldState, ROSTER, findPath, armyPower, createWorld, garrisonOf, heroById, selectHero } from '../src/sim/world';
import { aiManageTowns, aiProfile, aiSees, aiTarget, aiTurn, homeNeed, stepAsideBlocker, townDefence } from '../src/sim/mapAi';

const town = (st: WorldState, id: string) => st.objects.find(o => o.id === id)!;
const obj = (st: WorldState, id: string) => st.objects.find(o => o.id === id)!;
const same = (a: Tile | null, b: Tile) => !!a && a[0] === b[0] && a[1] === b[1];
const near = (a: HeroState, b: Tile) => Math.max(Math.abs(a.tile[0] - b[0]), Math.abs(a.tile[1] - b[1])) <= 1;

/** Haudenosaunee's starting hero, moved to a tile and given a big army. */
function raider(st: WorldState, tile: Tile, clubs = 55): HeroState {
  const h = st.players[1].heroes[0];
  h.tile = [...tile] as Tile;
  h.army = [{ unit: 'U-HD-04', count: clubs }]; // about 1120 power
  return h;
}

/** A second French hero standing on a tile (the side hero: weaker than the starting army). */
function sideHero(st: WorldState, tile: Tile): HeroState {
  const base = st.players[0].heroes[0];
  const def = ROSTER.french[1];
  const h: HeroState = { ...base, id: def.id, name: def.name, tile: [...tile] as Tile, home: [...tile] as Tile, army: [{ unit: 'U-FR-01', count: 8 }, { unit: 'U-FR-02', count: 4 }], skills: {}, pendingSkills: [] };
  st.players[0].heroes.push(h);
  return h;
}

describe('the map AI keeps a home garrison', () => {
  it('the main army leaves its reserve share at home instead of all but the weakest stack', () => {
    const st = createWorld(1);
    const home = town(st, 'town-fr');
    st.players[0].resources.coin = 0; // no recruits or hires muddying the sums
    const armyBefore = armyPower(st.players[0].heroes[0].army);
    const before = armyPower(garrisonOf(home)) + armyBefore;
    const defenceBefore = townDefence(home) + armyBefore; // the reserve is a share of the defence (walls count)
    aiManageTowns(st);
    const main = heroById(st, 'fr-elise')!.hero;
    const g = armyPower(garrisonOf(home));
    expect(armyPower(main.army)).toBeGreaterThan(armyBefore); // it did collect
    expect(g + armyPower(main.army)).toBeCloseTo(before, 6); // power is additive over stacks
    expect(townDefence(home)).toBeGreaterThanOrEqual(aiProfile(st, 0).homeReserve * defenceBefore - 1e-6);
    expect(g).toBeGreaterThan(Math.min(...garrisonOf(createWorld(1).objects.find(o => o.id === 'town-fr')!).map(a => armyPower([a]))));
  });

  it('a main army that walks home collects the surplus at the gate, not only when it ends its turn there', async () => {
    const st = createWorld(1);
    st.players[0].resources.coin = 0;
    const home = town(st, 'town-fr');
    home.army = [{ unit: 'U-FR-03', count: 80 }];
    const big = armyPower(home.army); // far more than the army
    const main = st.players[0].heroes[0];
    main.tile = [9, 16];
    const before = armyPower(main.army);
    await aiTurn(st, { fight: () => { throw new Error('no fights expected'); } });
    expect(armyPower(main.army)).toBeGreaterThan(before + big * 0.3);
    expect(armyPower(garrisonOf(home))).toBeGreaterThanOrEqual(aiProfile(st, 0).homeReserve * (before + big) - 1e-6);
  });

  it('with no hero on the map, it saves its coin for a hire instead of recruiting', () => {
    const st = createWorld(1);
    st.players[0].heroes = [];
    st.players[0].resources = { coin: 1000, timber: 0, iron: 0, provisions: 0 }; // nothing to build
    aiManageTowns(st);
    expect(st.players[0].resources.coin).toBe(1000);
  });
});

describe('the map AI defends its town', () => {
  it('ignores an enemy army it cannot see, and runs home from one it can', () => {
    const st = createWorld(1);
    const home = town(st, 'town-fr');
    const main = st.players[0].heroes[0];
    main.tile = [8, 21];
    // out of sight of the town and the hero, but within two days' march
    const foe = raider(st, [36, 14]);
    const calm = aiTarget(st); // what it does with the enemy far away
    foe.tile = [18, 14];
    expect(aiSees(st, 0, foe.tile)).toBe(false);
    expect(homeNeed(st, 0)).toBe(0);
    expect(aiTarget(st)).toEqual(calm); // nothing changes for an army it cannot see
    // now in sight of the town walls, stronger than the garrison and too strong to fight in the field
    foe.tile = [10, 13];
    expect(aiSees(st, 0, foe.tile)).toBe(true);
    expect(homeNeed(st, 0)).toBeGreaterThan(townDefence(home));
    expect(same(aiTarget(st), home.tile)).toBe(true);
  });

  it('holds at the gate and hands troops to the garrison until it can hold', () => {
    const st = createWorld(1);
    st.players[0].resources.coin = 0; // no recruits or hires muddying the sums
    const home = town(st, 'town-fr');
    const main = st.players[0].heroes[0];
    expect(near(main, home.tile)).toBe(true);
    const foe = raider(st, [10, 13]);
    expect(aiTarget(st)).toBeNull(); // stay home
    aiManageTowns(st);
    expect(townDefence(home)).toBeGreaterThanOrEqual(armyPower(foe.army) * aiProfile(st, 0).defendRatio);
    expect(main.army.reduce((n, a) => n + a.count, 0)).toBeGreaterThan(0);
    // the threat goes away: the main army takes the surplus back, leaving the reserve
    foe.tile = [36, 14];
    const total = townDefence(home) + armyPower(main.army);
    aiManageTowns(st);
    expect(armyPower(garrisonOf(home))).toBeLessThan(armyPower(foe.army));
    expect(townDefence(home)).toBeGreaterThanOrEqual(aiProfile(st, 0).homeReserve * total - 1e-6);
  });

  it('attacks a seen enemy near home instead of hiding when it can beat it', () => {
    const st = createWorld(1);
    st.players[0].resources.coin = 0;
    const foe = raider(st, [10, 13], 10); // about 200 power: the starting army beats it easily
    expect(same(aiTarget(st), foe.tile)).toBe(true);
  });
});

describe('the map AI and the river routes', () => {
  const holdAll = (st: WorldState, p: number) => { for (const id of ['ford-blockhouse', 'portage-camp', 'post-island']) obj(st, id).owner = p; };

  it('a side hero guards the most exposed held post, and holds there', () => {
    const st = createWorld(1);
    holdAll(st, 0);
    st.players[0].routeDays = 2;
    const side = sideHero(st, [30, 14]);
    raider(st, [29, 18]); // closing on the portage camp, seen from it
    const camp = obj(st, 'portage-camp');
    selectHero(st, side.id);
    expect(same(aiTarget(st), camp.tile)).toBe(true);
    side.tile = [27, 16];
    expect(aiTarget(st)).toBeNull();
  });

  it('retakes the last post when it holds the other two', () => {
    const st = createWorld(1);
    holdAll(st, 0);
    obj(st, 'post-island').owner = 1;
    const side = sideHero(st, [17, 14]);
    selectHero(st, side.id);
    expect(same(aiTarget(st), obj(st, 'post-island').tile)).toBe(true);
  });

  it('the main army storms a weak town but plays for the routes when the town is too strong', () => {
    const st = createWorld(1);
    const foeTown = town(st, 'town-hd');
    const main = st.players[0].heroes[0];
    main.tile = [30, 12];
    main.army = [{ unit: 'U-FR-03', count: 40 }]; // 1600
    st.players[1].heroes[0].tile = [36, 24];
    foeTown.army = [{ unit: 'U-HD-01', count: 5 }];
    expect(same(aiTarget(st), foeTown.tile)).toBe(true);
    foeTown.army = [{ unit: 'U-HD-04', count: 60 }];
    obj(st, 'ford-blockhouse').owner = 0;
    obj(st, 'post-island').owner = 0;
    expect(same(aiTarget(st), obj(st, 'portage-camp').tile)).toBe(true);
  });

  it('leaves a post alone while an enemy army it cannot beat is camped beside it', () => {
    const st = createWorld(1);
    const main = st.players[0].heroes[0];
    main.tile = [29, 14];
    main.army = [{ unit: 'U-FR-03', count: 40 }]; // 1600
    town(st, 'town-hd').army = [{ unit: 'U-HD-04', count: 60 }]; // out of reach: routes play
    obj(st, 'ford-blockhouse').owner = 0;
    obj(st, 'post-island').owner = 0;
    obj(st, 'portage-camp').owner = 1;
    raider(st, [27, 16]); // 1600, camped by the portage camp
    expect(same(aiTarget(st), obj(st, 'portage-camp').tile)).toBe(false);
    st.players[1].heroes[0].tile = [36, 24]; // gone: worth taking again
    expect(same(aiTarget(st), obj(st, 'portage-camp').tile)).toBe(true);
  });
});

describe('the map AI keeps its heroes out of harm', () => {
  it('a weak side hero does not walk up to an enemy army that would crush it', () => {
    const st = createWorld(1);
    const side = sideHero(st, [30, 13]);
    selectHero(st, side.id);
    const first = aiTarget(st)!; // something close by: the portage camp or a pickup
    expect(Math.max(Math.abs(first[0] - 30), Math.abs(first[1] - 13))).toBeLessThanOrEqual(6);
    const foe = raider(st, [first[0] + 1, first[1] + 2]);
    const t = aiTarget(st);
    expect(t === null || Math.max(Math.abs(t[0] - foe.tile[0]), Math.abs(t[1] - foe.tile[1])) > 12).toBe(true);
  });
});

describe('a friendly hero parked on a one-tile ford', () => {
  /** Two land banks joined by a single ford tile at (10,10); the main army west of it, a side hero on it. */
  function fordWorld() {
    const st = createWorld(1);
    st.terrain = st.terrain.map((row, y) => [...row].map((_, x) => (y >= 8 && y <= 12 && ((x >= 3 && x <= 9) || (x >= 11 && x <= 17)) ? '.' : y === 10 && x === 10 ? '.' : '~')).join(''));
    st.players[1].heroes = [];
    st.objects = st.objects.filter(o => !(o.tile[1] >= 5 && o.tile[1] <= 15 && o.tile[0] <= 20));
    const main = st.players[0].heroes[0];
    main.tile = [5, 10];
    const side = sideHero(st, [10, 10]);
    return { st, main, side };
  }

  it('blocks findPath, so the main army has no way across', () => {
    const { st } = fordWorld();
    expect(findPath(st, 0, [15, 10])).toBeNull();
    expect(findPath(st, 0, [15, 10], true)).not.toBeNull();
  });

  it('steps off the ford (with its own movement) so the main army can cross', () => {
    const { st, main, side } = fordWorld();
    expect(stepAsideBlocker(st, main.id, [15, 10])).toBe(true);
    expect(side.tile).not.toEqual([10, 10]);
    expect(st.players[0].heroes[st.players[0].active].id).toBe(main.id);
    expect(findPath(st, 0, [15, 10])).not.toBeNull();
  });

  it('leaves a hero alone that does not block the way', () => {
    const { st, main, side } = fordWorld();
    side.tile = [6, 12];
    expect(stepAsideBlocker(st, main.id, [15, 10])).toBe(false);
    expect(side.tile).toEqual([6, 12]);
  });
});
