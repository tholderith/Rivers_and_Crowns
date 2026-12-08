// Independent communities (Phase 5): kinds of community in communities.json, each with its own agreements.
import { describe, expect, it } from 'vitest';
import { factionOf } from '../src/data/factions';
import {
  type Tile, type WorldState, BOATMEN_SPEED, CONTRACT_DAYS, CONTRACT_INCOME, COMMUNITIES, SCOUTS_RADIUS, boatFee, communityOf,
  createWorld, deserializeWorld, endTurn, findPath, isExplored, moveHero, serializeWorld, signAgreement, terrainAt, villageOffer,
} from '../src/sim/world';
import { aiManageTowns } from '../src/sim/mapAi';

const rich = (st: WorldState, p = 0) => { st.players[p].resources = { coin: 99999, timber: 999, iron: 999, provisions: 999 }; };
const nextDay = (st: WorldState) => { endTurn(st); endTurn(st); };
const obj = (st: WorldState, id: string) => st.objects.find(o => o.id === id)!;
/** Put player p's first hero beside a community (on a free land tile next to it). */
function beside(st: WorldState, id: string, p = 0) {
  const t = obj(st, id).tile;
  for (const [dx, dy] of [[0, 1], [1, 0], [-1, 0], [0, -1], [1, 1], [-1, 1]]) {
    const n: Tile = [t[0] + dx, t[1] + dy];
    if ('.f'.includes(terrainAt(st, n)) && !st.objects.some(o => o.tile[0] === n[0] && o.tile[1] === n[1])) { st.players[p].heroes[0].tile = n; return; }
  }
  throw new Error(`no room beside ${id}`);
}

describe('communities', () => {
  it('each kind offers its own agreements', () => {
    expect(COMMUNITIES.village.agreements).toEqual(['alliance', 'guides', 'trade']);
    expect(COMMUNITIES.fishers.agreements).toContain('boatmen');
    expect(COMMUNITIES.traders.agreements).toEqual(['contract', 'scouts', 'trade']);
    const st = createWorld(1);
    rich(st);
    beside(st, 'traders');
    const o = villageOffer(st, 'traders', 0)!;
    expect(o.alliance).toBeUndefined();
    expect(o.guides).toBeUndefined();
    expect(o.contract!.available).toBe(true);
    expect(o.trade!.deals.map(d => d.id)).toEqual(['iron', 'timber']);
    expect(signAgreement(st, 'traders', 'alliance')).toBe(false);
    expect(signAgreement(st, 'traders', 'guides')).toBe(false);
  });

  it('the maps: a traders post on the basin, two fishing villages on the lake', () => {
    expect(communityOf(obj(createWorld(1), 'traders')).name).toBe('trading post');
    expect(communityOf(obj(createWorld(1), 'village')).name).toBe('village');
    const lake = createWorld(1, undefined, undefined, 'lake');
    expect(['village', 'village-e'].map(id => communityOf(obj(lake, id)).name)).toEqual(['fishing village', 'fishing village']);
  });

  it('a fur contract pays coin every day for a week, one at a time', () => {
    const st = createWorld(1);
    rich(st);
    beside(st, 'traders');
    const coin = () => st.players[0].resources.coin;
    const before = coin();
    expect(signAgreement(st, 'traders', 'contract')).toBe(true);
    expect(signAgreement(st, 'traders', 'contract')).toBe(false);
    const income = () => { const c = coin(); nextDay(st); return coin() - c; };
    const base = (() => { const s2 = createWorld(1); rich(s2); const c = s2.players[0].resources.coin; nextDay(s2); return s2.players[0].resources.coin - c; })();
    const extra: number[] = [];
    for (let d = 0; d < CONTRACT_DAYS + 2; d++) extra.push(income() - base);
    expect(extra).toEqual([...Array(CONTRACT_DAYS).fill(CONTRACT_INCOME.coin), 0, 0]);
    expect(before).toBeGreaterThan(0);
  });

  it('scouts map the land around the post, once', () => {
    const st = createWorld(1);
    rich(st);
    beside(st, 'traders');
    const t = obj(st, 'traders').tile;
    const far: Tile = [t[0], t[1] + SCOUTS_RADIUS - 1];
    expect(isExplored(st, 0, far)).toBe(false);
    expect(signAgreement(st, 'traders', 'scouts')).toBe(true);
    expect(isExplored(st, 0, far)).toBe(true);
    expect(villageOffer(st, 'traders', 0)!.scouts!.available).toBe(false);
  });

  it('trade is once a week at each community, not once a week in all', () => {
    const st = createWorld(1, undefined, undefined, 'lake');
    rich(st);
    beside(st, 'village');
    expect(signAgreement(st, 'village', 'trade', 'provisions')).toBe(true);
    expect(signAgreement(st, 'village', 'trade', 'provisions')).toBe(false);
    beside(st, 'village-e');
    expect(signAgreement(st, 'village-e', 'trade', 'provisions')).toBe(true);
  });

  it('boatmen make boats free and faster until the week ends', () => {
    const st = createWorld(1, undefined, ['french', 'english'], 'lake');
    rich(st);
    const fee = factionOf('french').boat.fee;
    expect(boatFee(st, 0)).toBe(fee);
    beside(st, 'village');
    expect(signAgreement(st, 'village', 'boatmen')).toBe(true);
    expect(boatFee(st, 0)).toBe(0);
    const land = obj(st, 'landing-w').tile;
    const h = st.players[0].heroes[0];
    h.tile = [...land] as Tile;
    h.mp = 9999;
    const coin = st.players[0].resources.coin;
    const goal: Tile = [land[0] + 3, land[1]];
    expect(terrainAt(st, goal)).toBe('~');
    const r = findPath(st, 0, goal)!;
    moveHero(st, r.path);
    expect(h.afloat).toBe(true);
    expect(st.players[0].resources.coin).toBe(coin);
    expect(BOATMEN_SPEED).toBeGreaterThan(0);
    for (let d = 0; d < 7; d++) nextDay(st);
    expect(boatFee(st, 0)).toBe(fee);
  });

  it('the AI signs a contract and deals with every community its heroes stand by', () => {
    const st = createWorld(1);
    rich(st);
    beside(st, 'traders');
    aiManageTowns(st);
    expect((st.players[0].contracts ?? []).length).toBe(1);
    const lake = createWorld(1, undefined, undefined, 'lake');
    rich(lake);
    beside(lake, 'village-e');
    aiManageTowns(lake);
    expect(obj(lake, 'village-e').owner).toBe(0);
  });

  it('saves keep the new agreements, and old saves without them still load', () => {
    const st = createWorld(1);
    rich(st);
    beside(st, 'traders');
    signAgreement(st, 'traders', 'contract');
    const back = deserializeWorld(serializeWorld(st))!;
    expect(back.players[0].contracts).toEqual(st.players[0].contracts);
    const old = createWorld(1);
    for (const pl of old.players) { delete pl.traded; delete pl.contracts; delete pl.boatmenUntil; delete pl.scouted; }
    rich(old);
    beside(old, 'village');
    expect(signAgreement(old, 'village', 'trade', 'provisions')).toBe(true);
    nextDay(old);
    expect(boatFee(old, 0)).toBe(factionOf(old.players[0].faction).boat.fee);
  });
});
