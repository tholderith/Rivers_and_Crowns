// What lies on the map: equipment heroes carry, places with a choice, fresh layouts, and winter.

import { describe, expect, it } from 'vitest';
import { EVENTS, ITEMS, ITEM_IDS, PLACES, itemSum } from '../src/sim/finds';
import {
  MAPS, SCENARIOS, SNOW_MOVE, WINTER_DAY, type WObject, type WorldState, armyPower, battleHero, chooseAtSite, createWorld, deserializeWorld, endTurn, findPath, isWinter,
  logOf, maxMove, moveHero, moveMods, resolveBattle, serializeWorld, siteOffer, stepCost, swapItem, takeItem, makeHero, ROSTER, boatStep,
} from '../src/sim/world';
import { LEEWAY, travel } from '../src/sim/shuffle';
import { SPRITE_BOUNDS, groundUnder, placeObject } from '../src/render/placement';
import { existsSync } from 'node:fs';

const obj = (st: WorldState, id: string) => st.objects.find(o => o.id === id)!;
/** Stand the active hero next to an object, with a clear day. */
function standBy(st: WorldState, o: WObject) {
  const h = st.players[st.turn].heroes[0];
  h.tile = [o.tile[0] - 1, o.tile[1]];
  h.mp = maxMove(st, st.turn, h);
  return h;
}

describe('equipment', () => {
  it('every item and place has its picture, and every place kind has events', () => {
    for (const i of Object.values(ITEMS)) expect(existsSync(`public/assets/sprites/${i.sprite}.webp`), i.name).toBe(true);
    for (const [k, s] of Object.entries(PLACES)) {
      expect(existsSync(`public/assets/sprites/${s}.webp`), k).toBe(true);
      expect(Object.values(EVENTS).some(e => e.kind === k), k).toBe(true);
    }
    for (const e of Object.values(EVENTS)) { expect(PLACES[e.kind], e.name).toBeDefined(); expect(e.choices.length).toBe(2); }
  });

  it('each game draws different equipment, never the same piece twice', () => {
    const lay = (seed: number) => createWorld(seed).objects.filter(o => o.item).map(o => o.item);
    for (let s = 1; s <= 20; s++) { const l = lay(s); expect(new Set(l).size).toBe(l.length); for (const i of l) expect(ITEM_IDS).toContain(i); }
    expect(new Set(Array.from({ length: 10 }, (_, s) => lay(s + 1).join())).size).toBeGreaterThan(5);
    expect(lay(3)).toEqual(lay(3));
  });

  it('a hero picks it up and it counts in battle and on the march', () => {
    const st = createWorld(1);
    const o = obj(st, 'it-west-far');
    o.item = 'sword';
    const h = standBy(st, o);
    const before = battleHero(st, h.id).attack;
    const ev = moveHero(st, [o.tile]);
    expect(ev.some(e => e.type === 'collect' && e.text.includes('small sword'))).toBe(true);
    expect(h.items).toEqual(['sword']);
    expect(o.gone).toBe(true);
    expect(battleHero(st, h.id).attack).toBe(before + 2);
    const mv = maxMove(st, 0, h), mp = h.mp;
    takeItem(st, 0, h, 'boots');
    expect(maxMove(st, 0, h)).toBe(mv + ITEMS.boots.effect.move!);
    expect(h.mp).toBe(mp + ITEMS.boots.effect.move!);
    takeItem(st, 0, h, 'river-chart');
    expect(stepCost(st, 'french', [13, 13], false, moveMods(st, 0, h))).toBe(stepCost(st, 'french', [8, 14], false));
    expect(itemSum(h, 'attack')).toBe(2);
  });

  it('heroes side by side can hand it over', () => {
    const st = createWorld(1);
    const a = st.players[0].heroes[0];
    const b = makeHero(ROSTER.french[1], [a.tile[0] + 1, a.tile[1]], [{ unit: 'U-FR-01', count: 5 }]);
    st.players[0].heroes.push(b);
    a.items = ['boots', 'sword'];
    a.mp = maxMove(st, 0, a);
    expect(swapItem(st, a.id, b.id, 'boots')).toBe(true);
    expect([a.items, b.items]).toEqual([['sword'], ['boots']]);
    expect(a.mp).toBe(maxMove(st, 0, a));
    expect(swapItem(st, a.id, b.id, 'boots')).toBe(false);
    b.tile = [a.tile[0] + 3, a.tile[1]];
    expect(swapItem(st, a.id, b.id, 'sword')).toBe(false);
  });

  it('a beaten hero\'s equipment goes to the winner, or stays with the guards until they are cleared', () => {
    const st = createWorld(1);
    const h = st.players[0].heroes[0], foe = st.players[1].heroes[0];
    foe.items = ['gorget'];
    st.encounter = { kind: 'hero', attacker: h.id, player: 1, hero: foe.id };
    resolveBattle(st, true, h.army.map(a => a.count), foe.army.map(() => 0));
    expect(h.items).toEqual(['gorget']);
    st.encounter = { kind: 'guard', attacker: h.id, object: 'g-wolves' };
    resolveBattle(st, false, h.army.map(() => 0), [4]);
    expect(obj(st, 'g-wolves').loot).toEqual(['gorget']);
    const again = makeHero(ROSTER.french[1], [5, 14], [{ unit: 'U-FR-01', count: 50 }]);
    st.players[0].heroes.push(again);
    st.encounter = { kind: 'guard', attacker: again.id, object: 'g-wolves' };
    resolveBattle(st, true, [50], [0]);
    expect(again.items).toEqual(['gorget']);
  });
});

describe('places with a choice', () => {
  it('the first choice settles a place, and both choices do what they say', () => {
    for (const id of Object.keys(EVENTS)) for (let i = 0; i < 2; i++) {
      const st = createWorld(5);
      const o = obj(st, 'site-west');
      o.event = id;
      const h = standBy(st, o), pl = st.players[0];
      for (const r of ['coin', 'timber', 'iron', 'provisions'] as const) pl.resources[r] = 1000;
      h.mp = 50;
      const ev = moveHero(st, [o.tile]);
      expect(ev.some(e => e.type === 'site')).toBe(true);
      const c = EVENTS[id].choices[i];
      const seen = pl.explored.length, xp = h.xp, figures = h.army.reduce((n, a) => n + a.count, 0);
      const r = chooseAtSite(st, o.id, h.id, i);
      expect(r, `${id} ${i}`).not.toBeNull();
      expect(r!.text).not.toMatch(/undefined|NaN/);
      expect(pl.resources.coin).toBe(1000 - (c.cost?.coin ?? 0) + (c.give?.coin ?? 0));
      expect(pl.resources.provisions).toBe(1000 - (c.cost?.provisions ?? 0) + (c.give?.provisions ?? 0));
      if (c.item) expect(h.items).toHaveLength(1);
      if (c.troops) expect(h.army.reduce((n, a) => n + a.count, 0)).toBe(figures + c.troops.count);
      if (c.xp) expect(h.xp).toBe(xp + c.xp);
      if (c.reveal) expect(pl.explored.length).toBeGreaterThan(seen);
      if (c.day) expect(h.mp).toBe(0);
      if (c.rest) expect(h.mp).toBe(maxMove(st, 0, h));
      expect(siteOffer(st, o.id, 0, h)).toBeNull();
      expect(chooseAtSite(st, o.id, h.id, 1 - i)).toBeNull();
    }
  });

  it('a choice that can\'t be paid for, or from far away, is refused', () => {
    const st = createWorld(5);
    const o = obj(st, 'site-west');
    o.event = 'trapper';
    const h = st.players[0].heroes[0];
    expect(siteOffer(st, o.id, 0, h)!.map(x => x.reason)).toEqual(['No hero here', 'No hero here']);
    standBy(st, o);
    st.players[0].resources.provisions = 0;
    expect(siteOffer(st, o.id, 0, h)![0].available).toBe(false);
    expect(chooseAtSite(st, o.id, h.id, 0)).toBeNull();
    expect(o.used).toBeFalsy();
  });

  it('no game has the same event twice', () => {
    for (const map of ['basin', 'lake']) for (let s = 1; s <= 30; s++) {
      const ev = createWorld(s, undefined, undefined, map).objects.filter(o => o.type === 'site').map(o => o.event);
      expect(ev.every(Boolean)).toBe(true);
      expect(new Set(ev).size).toBe(ev.length);
    }
  });

  it('the log keeps a side\'s own business from its rival', () => {
    const st = createWorld(5);
    const o = obj(st, 'site-west');
    o.event = 'old-battlefield';
    const h = standBy(st, o);
    chooseAtSite(st, o.id, h.id, 0);
    expect(logOf(st, 0, 5)[0]).toContain('an old battlefield');
    expect(logOf(st, 1, 5)).toEqual([]);
  });
});

describe.each(['basin', 'lake'])('a fresh layout: %s', map => {
  const worlds = Array.from({ length: 25 }, (_, i) => createWorld(i + 1, undefined, undefined, map, { shuffle: true }));
  const plain = createWorld(1, undefined, undefined, map);

  it('really moves things, and differently each game', () => {
    const at = (w: WorldState) => w.objects.map(o => o.tile.join()).join(' ');
    expect(new Set(worlds.map(at)).size).toBeGreaterThan(22);
    const moved = worlds.map(w => w.objects.filter(o => o.tile.join() !== obj(plain, o.id).tile.join()).length);
    expect(Math.min(...moved)).toBeGreaterThan(8);
    expect(at(createWorld(4, undefined, undefined, map, { shuffle: true }))).toBe(at(worlds[3]));
  });

  it('leaves the towns, crossings and river posts where they are', () => {
    for (const w of worlds) for (const id of w.objects.filter(o => o.type === 'town' || o.type === 'landing' || o.type === 'village' || o.fixed).map(o => o.id).concat('ford-blockhouse', 'portage-camp', 'post-island')) {
      expect(obj(w, id).tile).toEqual(obj(plain, id).tile);
    }
  });

  it('keeps every mine about as far from each town, on dry ground, hiding nothing', () => {
    for (const w of worlds) {
      const towns = w.objects.filter(o => o.type === 'town');
      const far = towns.map(t => travel(w, t.tile));
      for (const o of w.objects) if (o.type === 'mine') for (const f of far) {
        const d = (x: WObject) => f.get(x.tile[1] * 1000 + x.tile[0])!;
        expect(Math.abs(d(o) - d(obj(plain, o.id)))).toBeLessThanOrEqual(LEEWAY + 60); // the town bodies stand in the way in the game's own measure
      }
      const img = MAPS[map].image;
      for (const o of w.objects) {
        const t = w.terrain[o.tile[1]][o.tile[0]];
        if (t === 'F' || t === 'P' || o.type === 'landing' || o.type === 'town') continue;
        expect(groundUnder(img, placeObject(o, SPRITE_BOUNDS[o.sprite]))['~'] ?? 0, `${o.id} at ${o.tile}`).toBeLessThan(0.3);
      }
      const at = new Set(w.objects.map(o => o.tile.join()));
      expect(at.size).toBe(w.objects.length);
    }
  });

  it('keeps the wild guards as strong, and the finds on each side the same in all', () => {
    for (const w of worlds) {
      for (const o of w.objects) if (o.type === 'guard') {
        const a = armyPower(o.army!), b = armyPower(obj(plain, o.id).army!);
        expect(a / b).toBeGreaterThan(0.8); expect(a / b).toBeLessThan(1.25);
      }
      const sum = (x: WorldState) => x.objects.reduce((n, o) => n + (o.give?.coin ?? 0), 0);
      expect(sum(w)).toBe(sum(plain));
      expect(w.objects.filter(o => o.item).length).toBe(plain.objects.filter(o => o.item).length);
    }
  });

  it('every mine can still be reached once the guards are beaten', () => {
    for (const w of worlds.slice(0, 8)) {
      const peace = { ...w, objects: w.objects.filter(o => o.type !== 'guard') };
      for (const o of w.objects) if (o.type === 'mine') expect(findPath(peace, 0, o.tile), `${o.id} at ${o.tile}`).not.toBeNull();
    }
  });
});

describe('winter', () => {
  const at = (day: number, map = 'basin', options = {}) => { const st = createWorld(1, undefined, undefined, map, options); st.day = day; return st; };

  it('comes in week three, unless the game was set to stay in autumn', () => {
    expect(isWinter(at(WINTER_DAY - 1))).toBe(false);
    expect(isWinter(at(WINTER_DAY))).toBe(true);
    expect(isWinter(at(200, 'basin', { winter: false }))).toBe(false);
    const old = deserializeWorld(serializeWorld(at(200)));
    delete old.winterFrom;
    expect(isWinter(old)).toBe(false); // saves from before winter existed
    for (const s of SCENARIOS) expect(createWorld(1, undefined, undefined, s.id).winterFrom).toBeGreaterThan(7);
  });

  it('freezes the fords and slows every march but the snowshoes\'', () => {
    const a = at(1), w = at(WINTER_DAY);
    for (const f of ['french', 'english', 'haudenosaunee', 'wabanaki']) {
      expect(stepCost(w, f, [13, 13], false)).toBeLessThanOrEqual(stepCost(w, f, [8, 14], false));
      expect(stepCost(w, f, [13, 13], false)).toBeLessThanOrEqual(stepCost(a, f, [13, 13], false));
    }
    const h = w.players[0].heroes[0];
    expect(maxMove(w, 0, h)).toBe(Math.round(maxMove(a, 0, a.players[0].heroes[0]) * SNOW_MOVE));
    h.items = ['snowshoes'];
    expect(maxMove(w, 0, h)).toBe(maxMove(a, 0, a.players[0].heroes[0]));
  });

  it('halves the fields, spares the fishing camps, and lifts the price of furs', () => {
    const st = at(WINTER_DAY);
    st.turn = 1;
    obj(st, 'mine-farm').owner = 0;
    obj(st, 'mine-weir').owner = 0;
    st.players[0].contracts = [{ from: 'traders', until: 99, income: { coin: 100 } }];
    const day = endTurn(st).find(e => e.type === 'day')!;
    const base = endTurn(Object.assign(at(1), { turn: 1 })).find(e => e.type === 'day')!;
    if (day.type !== 'day' || base.type !== 'day') throw new Error('no day');
    expect((day.income[0].provisions ?? 0) - (base.income[0].provisions ?? 0)).toBe(1 + 2);
    expect((day.income[0].coin ?? 0) - (base.income[0].coin ?? 0)).toBe(150);
  });

  it('stops boats at the ice', () => {
    const w = at(WINTER_DAY, 'lake'), a = at(1, 'lake');
    expect(boatStep(a, 'french', [22, 9], false, true, false).afloat).toBe(true);
    const s = boatStep(w, 'french', [22, 9], false, true, false);
    expect(s.afloat).toBe(false);
    expect(Number.isFinite(s.cost)).toBe(true);
  });

  it('tells everyone on its first morning, and puts a boat caught on a ford ashore', () => {
    const st = at(WINTER_DAY - 1, 'lake');
    const h = st.players[0].heroes[0];
    h.tile = [22, 9]; h.afloat = true;
    st.turn = 1;
    const ev = endTurn(st);
    expect(ev.some(e => e.type === 'winter')).toBe(true);
    expect(h.afloat).toBe(false);
    expect(logOf(st, 0, 3).join()).toContain('first snow');
  });
});
