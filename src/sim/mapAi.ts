// The adventure-map AI: where each hero goes, what the towns build and recruit, which skills
// heroes take, and one shared turn loop used by the game and the AI-vs-AI tests. Pure and
// deterministic like the rest of src/sim: no DOM, no Math.random, no clock.

import { UNITS } from './battle';
import { factionOf } from '../data/factions';
import {
  type ArmyStack, type Difficulty, type HeroState, type Res, type Tile, type WObject, type WorldEvent, type WorldState,
  ALLIANCE_COST, BUILDINGS, MAX_HEROES, MAX_STACKS, ROUTE_OBJECTS, SKILL_PRIORITY,
  RESOURCES, agreementDiscount, armyPower, createWorld, build, canPay, canTake, cannotBuild, chooseSkill, findPath, garrisonOf, heroById, heroNear, wallsOf,
  heroPool, hireCost, objectAt, guardsNear, hireHero, isExplored, keepsLandingWatch, maxMove, shelteringTown, moveHero, recruit, recruitAtVillage, scaleCost, selectHero, signAgreement,
  townDefs, townHere, transfer, unitCost, villageOffer, communityOf, type GameOptions, type SiteOption, chooseAtSite, siteOffer, sightOf,
} from './world';

const cheb = (a: Tile, b: Tile) => Math.max(Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]));

// ------------------------------------------------------------------ difficulty

export type { Difficulty };
export const DIFFICULTIES: Difficulty[] = ['easy', 'normal', 'hard'];
export const DIFFICULTY_NAME: Record<Difficulty, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** How an AI player plays at its difficulty. Rules are the same for everyone: difficulty only
 * changes starting resources and how much of an edge the AI wants before it attacks. */
export interface AiProfile {
  /** Added to the player's starting resources by createWorld. */
  startBonus: Partial<Record<Res, number>>;
  /** Army-power ratio the AI wants over a town garrison or a hero before attacking it. */
  attackRatio: number;
  /** Army-power ratio the AI wants over neutral guards before attacking them. */
  guardRatio: number;
  /** Share of (home garrison + main army) power the main army leaves at home when it collects troops. */
  homeReserve: number;
  /** Garrison power the AI wants per point of the strongest enemy hero it sees coming. */
  defendRatio: number;
  /** Army-power ratio the AI wants over an enemy hero standing by a river post while it holds two or more posts. */
  contestRatio: number;
}

// Ratios are army-power ratios (armyPower: about 1.1 is a 70% predicted win, 1.25 about 90%). Defence matters most for
// difficulty: a garrison and reserve that is kept big (Easy) holds the main army back, one kept lean (Hard) lets it press.
// Easy starts short of building materials (fewer early buildings, no quick village alliance; its
// coin is left alone, so it still hires its second hero on day 1) and waits for a much bigger edge (about a 85% predicted win) before
// it fights, so it is slow to take guarded mines and lets the player choose the battles. A reckless
// Easy was tried and made this AI stronger: pressing attacks pays. Hard starts with extra coin,
// iron and provisions (a bigger army and earlier buildings, no new rules) and attacks at a slimmer
// edge. AI-vs-AI results for each are in tests/campaign.test.ts (DIFF / DIFF0).
export const AI_PROFILES: Record<Difficulty, AiProfile> = {
  easy: { startBonus: { timber: -8, iron: -4, provisions: -8 }, attackRatio: 1.22, guardRatio: 1.25, homeReserve: 0.3, defendRatio: 1.3, contestRatio: 1.03 },
  normal: { startBonus: {}, attackRatio: 1.1, guardRatio: 1.15, homeReserve: 0.2, defendRatio: 1, contestRatio: 1.03 },
  hard: { startBonus: { coin: 2000, iron: 2, provisions: 5 }, attackRatio: 1.06, guardRatio: 1.1, homeReserve: 0.15, defendRatio: 0.85, contestRatio: 1.03 },
};

/** The difficulty of player p (normal when unset, e.g. in older saves). */
export const difficultyOf = (st: WorldState, p: number): Difficulty => st.difficulty?.[p] ?? 'normal';
export const aiProfile = (st: WorldState, p: number): AiProfile => AI_PROFILES[difficultyOf(st, p)];

/** A new game with a difficulty per player (only AI players' entries matter): createWorld plus
 * each AI's starting bonus (or penalty, never below zero). Pass 'normal' for human players. */
export function newWorld(seed: number, difficulty: Difficulty[], factions?: readonly string[], scenario?: string, options?: GameOptions): WorldState {
  const st = createWorld(seed, difficulty, factions, scenario, options);
  st.players.forEach((pl, p) => {
    const bonus = aiProfile(st, p).startBonus;
    for (const r of RESOURCES) pl.resources[r] = Math.max(0, pl.resources[r] + (bonus[r] ?? 0));
  });
  return st;
}

// ------------------------------------------------------------------ one AI turn

export interface AiTurnHooks {
  /** Fight out the pending `st.encounter` and report it with resolveBattle. */
  fight(): void | Promise<void>;
  /** Called after each move (to animate it). */
  moved?(heroId: string, from: Tile, events: WorldEvent[]): void | Promise<void>;
  /** Called after the towns are managed at the start of the turn (to redraw). */
  managed?(): void;
}

/** Play the current player's whole turn as the AI (except endTurn): manage towns, move every hero
 * strongest first, fight what they run into, then manage towns again. */
export async function aiTurn(st: WorldState, hooks: AiTurnHooks): Promise<void> {
  aiManageTowns(st);
  hooks.managed?.();
  for (const id of aiHeroes(st)) {
    if (st.winner !== null) break;
    if (!selectHero(st, id)) continue; // fell in an earlier fight
    for (let i = 0; i < 10 && st.winner === null; i++) {
      const h = heroById(st, id);
      if (!h) break; // beaten in battle
      const t = aiTarget(st);
      if (!t) break;
      let r = findPath(st, st.turn, t);
      if (!r && stepAsideBlocker(st, id, t)) r = findPath(st, st.turn, t);
      if (!r) break;
      const from = [...h.hero.tile] as Tile;
      const ev = moveHero(st, r.path);
      if (!ev.length) break;
      await hooks.moved?.(id, from, ev);
      if (st.encounter) await hooks.fight();
      else if (ev.some(e => e.type === 'town')) aiGarrison(st); // at the gate: hand over or collect troops now
      else for (const e of ev) if (e.type === 'site') {
        const i = aiSiteChoice(st, e.object, st.turn, h.hero);
        if (i >= 0) { chooseAtSite(st, e.object, id, i); aiChooseSkills(st, st.turn); }
      }
    }
  }
  aiManageTowns(st);
}

/** A hero standing on a one-tile crossing blocks every other hero of its own side (the rules stop a
 * hero before a friend; nothing swaps or merges on the map). If `goal` is reachable for hero `id`
 * only through a friendly hero, that friend steps to a free neighbouring tile off the route, with
 * its own movement, as a human would do first. Returns whether one moved. */
export function stepAsideBlocker(st: WorldState, id: string, goal: Tile): boolean {
  const p = st.turn, pl = st.players[p];
  const through = findPath(st, p, goal, true);
  if (!through) return false;
  const blocker = pl.heroes.find(h => h.id !== id && through.path.some(t => t[0] === h.tile[0] && t[1] === h.tile[1]));
  if (!blocker) return false;
  const onRoute = new Set(through.path.map(t => `${t[0]},${t[1]}`));
  const taken = new Set(st.players.flatMap(q => q.heroes.map(h => `${h.tile[0]},${h.tile[1]}`)));
  selectHero(st, blocker.id);
  let step: Tile | null = null, best = Infinity;
  for (let dx = -1; dx <= 1; dx++) for (let dy = -1; dy <= 1; dy++) {
    const n: Tile = [blocker.tile[0] + dx, blocker.tile[1] + dy];
    const key = `${n[0]},${n[1]}`;
    if ((!dx && !dy) || onRoute.has(key) || taken.has(key) || objectAt(st, n) || guardsNear(st, n).length) continue;
    const r = findPath(st, p, n);
    if (r && r.path.length === 1 && r.cost[0] <= blocker.mp && r.cost[0] < best) { step = n; best = r.cost[0]; }
  }
  const moved = !!step && moveHero(st, [step]).length > 0;
  selectHero(st, id);
  return moved;
}

// ------------------------------------------------------------------ skills

/** The AI's pick from a pair: skills it already holds first, then the fixed priority order. */
export function aiPickSkill(hero: HeroState, pair: [string, string]): string {
  const ok = pair.filter(s => canTake(hero, s));
  const options = ok.length ? ok : pair;
  const rank = (s: string) => (hero.skills[s] ? 0 : 100) + SKILL_PRIORITY.indexOf(s);
  return [...options].sort((a, b) => rank(a) - rank(b))[0];
}

// ------------------------------------------------------------------ places with a choice

/** What the AI thinks a choice is worth, in tens of coin: what it gives, less what it costs. */
function siteWorth(o: SiteOption): number {
  const worth: Record<Res, number> = { coin: 0.1, timber: 8, iron: 14, provisions: 7 };
  const res = (c?: Partial<Record<Res, number>>) => RESOURCES.reduce((n, r) => n + (c?.[r] ?? 0) * worth[r], 0);
  const c = o.choice;
  return res(c.give) - res(c.cost) + (c.xp ?? 0) / 12 + (c.item ? 60 : 0) + (o.troops ? o.troops.count * unitCost(o.troops.unit) * 0.12 : 0)
    + (c.reveal ? 8 : 0) + (c.rest ? 6 : 0) - (c.day ? 20 : 0);
}
/** The choice the AI would make at a place (its index), or -1 for none. `soon`: as if the hero already stood there. */
export function aiSiteChoice(st: WorldState, siteId: string, p: number, hero: HeroState, soon = false): number {
  const o = st.objects.find(x => x.id === siteId)!;
  const offer = siteOffer(st, siteId, p, soon ? { ...hero, tile: o.tile } : hero) ?? [];
  let best = -1, v = 0;
  offer.forEach((x, i) => { const w = x.available ? siteWorth(x) : 0; if (w > v) { v = w; best = i; } });
  return best;
}

// ------------------------------------------------------------------ hero targets

/** The order the AI moves its heroes in (ids): the main army (its strongest) first, then the others. */
export function aiHeroes(st: WorldState, p = st.turn): string[] {
  return st.players[p].heroes.map((h, i) => ({ id: h.id, i, power: armyPower(h.army) })).sort((a, b) => b.power - a.power || a.i - b.i).map(x => x.id);
}

/** Pick where the active (AI) hero should go next, or null to end its move (or to hold where it
 * stands). The main army collects garrison troops and storms the enemy town when it is strong
 * enough, else plays for the river routes; the others take mines, pickups and the village. Every
 * hero runs home when a seen enemy would beat the garrison, and while all three route posts are
 * held, guards stand by the most exposed ones. Targets near a seen enemy army that outclasses
 * the hero are worth much less. */
export function aiTarget(st: WorldState): Tile | null {
  const p = st.turn, pl = st.players[p], hero = pl.heroes[pl.active];
  if (!hero || st.encounter) return null;
  const order = aiHeroes(st);
  const main = order[0] === hero.id;
  const power = armyPower(hero.army);
  const prof = aiProfile(st, p);
  const seen = seenEnemies(st, p);
  const home = homeTown(st, p);
  const beatable = (e: SeenHero) => power > e.power * prof.attackRatio;
  let best: { t: Tile; v: number } | null = null;
  let stay = 0; // the worth of holding this spot, on the same scale as best.v
  // seen enemy heroes that would happily attack this one; going near them throws the army away
  const hunters = seen.filter(e => e.power > power * prof.attackRatio);
  const risk = (t: Tile) => (home && cheb(t, home.tile) <= 1) || !hunters.some(e => cheb(e.hero.tile, t) <= Math.ceil(dayMarch(st, e.player, e.hero)) + 1) ? 1 : DANGER;
  // where the hero stops tonight: dangerous when it walks out of safety into a hunter's reach, or, already in
  // reach, closer to the hunter than it stands now (moving away, even past it toward a far target, is fine)
  const hunterGap = (t: Tile) => Math.min(99, ...hunters.map(e => cheb(e.hero.tile, t)));
  const nightRisk = (t: Tile) => (risk(t) === 1 || (risk(hero.tile) < 1 && hunterGap(t) >= hunterGap(hero.tile)) ? 1 : DANGER);
  const consider = (t: Tile, value: number) => {
    // a route through a friendly hero counts: aiTurn asks that hero to step aside (stepAsideBlocker)
    const r = findPath(st, p, t) ?? findPath(st, p, t, true);
    if (!r) return;
    // the danger at the target, and where the hero stops for the night on the way (a far, safe target
    // can still leave it camped beside an enemy army tonight: on the lake, by boat, in reach of a canoe)
    let night = hero.tile;
    for (let i = 0; i < r.path.length && r.cost[i] <= hero.mp; i++) night = r.path[i];
    value *= Math.min(risk(t), nightRisk(night));
    // a stable per-game, per-target nudge so AI games don't all play out the same way
    let h = Math.imul(st.seed ^ (t[0] * 73856093) ^ (t[1] * 19349663) ^ (p * 83492791), 2654435761) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    const v = value * (0.75 + 0.5 * (h / 4294967296)) / (r.cost[r.cost.length - 1] / 10 + 8);
    if (!best || v > best.v) best = { t, v };
  };
  const hold = (value: number) => { stay = Math.max(stay, value * risk(hero.tile) / 8); };

  // the enemy town, and what storming it takes: its garrison, plus seen heroes within a day of it
  const foe = st.objects.find(o => o.type === 'town' && !o.gone && o.owner != null && o.owner !== p);
  const foeStrength = foe ? townDefence(foe) + enemiesNear(st, seen, foe.tile, 1).reduce((n, e) => n + e.power, 0) : Infinity;
  // the main army plays for the routes when it can't take the town, even with the troops waiting at home
  const mainHero = pl.heroes.find(h => h.id === order[0])!;
  const mainPower = armyPower(mainHero.army);
  const mainSpare = home ? garrisonSpare(st, p, home, mainPower, seen) : 0;
  const routesPlay = !foe || mainPower + mainSpare <= foeStrength * prof.attackRatio;
  // the main army stands guard on the posts only while no big surplus waits for it at home
  const mainGuards = routesPlay && mainSpare < mainPower * 0.5;

  const routes = ROUTE_OBJECTS.map(id => st.objects.find(o => o.id === id)).filter((o): o is WObject => !!o);
  const routesHeld = routes.filter(o => o.owner === p).length;
  // the rival's grip on the river routes: posts they hold, and turns they have held all three
  const rivalHeld = (q: number) => routes.filter(o => o.owner === q).length;
  const routeValue = (o: WObject) => {
    if (o.owner != null && o.owner !== p) {
      const held = rivalHeld(o.owner);
      if (held === 3) return 300 + 60 * st.players[o.owner].routeDays; // break their hold before it wins
    }
    // an enemy hero camped by the post that this one can't beat just takes it back next turn
    if (seen.some(e => cheb(e.hero.tile, o.tile) <= 2 && power <= e.power * prof.contestRatio)) return 20;
    if (o.owner != null && o.owner !== p && rivalHeld(o.owner) === 2) return 160;
    if (routesHeld === routes.length - 1) return 260; // the last post: the hold starts counting
    // side heroes work the routes harder than the main army does, unless the town is out of reach
    if (!main) return 120 + 45 * routesHeld;
    return routesPlay ? 150 + 60 * routesHeld : 75 + 25 * routesHeld;
  };
  const lacking = home ? buildShortfall(st, p, home) : [];
  for (const o of st.objects) {
    if (o.gone) continue;
    // a find isn't worth walking into an army for
    if ((o.type === 'pickup' || o.type === 'site') && risk(o.tile) < 1) continue;
    if (o.type === 'pickup') consider(o.tile, o.item ? 55 : 30);
    else if (o.type === 'site' && !o.used && cheb(o.tile, hero.tile) > 1 && aiSiteChoice(st, o.id, p, hero, true) >= 0) consider(o.tile, 35);
    else if (o.type === 'mine' && o.owner !== p) {
      // a mine making what the next building lacks is worth a detour, and a long one if nothing else makes it
      const lacks = RESOURCES.filter(r => o.income?.[r] && lacking.includes(r));
      const mineValue = lacks.some(r => !incomeOf(st, p, r)) ? 250 : lacks.length ? 120 : o.kind === 'coin' ? 70 : 45;
      consider(o.tile, ROUTE_OBJECTS.includes(o.id) ? routeValue(o) : mineValue);
    }
    else if (o.type === 'tower' && !isExplored(st, p, [o.tile[0] + 6, o.tile[1]])) consider(o.tile, 12);
    else if (o.type === 'guard' && power > armyPower(o.army!) * prof.guardRatio) consider(o.tile, 25);
    else if (o.type === 'town' && o.owner !== p && power > (o === foe ? foeStrength : townDefence(o)) * prof.attackRatio) consider(o.tile, 400);
    else if (o.type === 'village' && cheb(o.tile, hero.tile) > 1) {
      const kind = communityOf(o);
      if (o.owner === null && kind.agreements.includes('alliance') && canPay(pl, scaleCost(ALLIANCE_COST, agreementDiscount(st, p)))) consider(o.tile, 90);
      else if (o.owner === p && Object.values(o.stock ?? {}).some(n => n > 0) && pl.resources.coin >= 120) consider(o.tile, 40);
      else if (kind.agreements.includes('contract') && pl.resources.coin >= 1200 && !(pl.contracts ?? []).some(c => c.from === o.id && st.day <= c.until)) consider(o.tile, 70);
    }
  }

  // enemy heroes it can see and beat; those closing on home or on the held posts come first
  const nearHome = home ? enemiesNear(st, seen, home.tile, THREAT_DAYS) : [];
  const nearPosts = routesHeld >= 2 ? routes.filter(o => o.owner === p).flatMap(o => enemiesNear(st, seen, o.tile, 1)) : [];
  // a hero camped by a post, re-flagging it every turn, stops the hold from counting: fight it at a lower edge
  const contesting = (e: SeenHero) => routesHeld >= 2 && routes.some(o => cheb(o.tile, e.hero.tile) <= 2);
  for (const e of seen) {
    if (shelteringTown(st, e.player, e.hero)) continue; // at its gate it fights with the town: the town target weighs that
    if (beatable(e)) consider(e.hero.tile, nearHome.includes(e) || nearPosts.includes(e) ? 300 : 120);
    else if (contesting(e) && power > e.power * prof.contestRatio) consider(e.hero.tile, 300);
  }

  if (home) {
    // at home with an army that would beat this hero within a day's reach: stay behind the walls rather
    // than wander out to be caught (a hero that has just handed its troops to the garrison, above all)
    if (cheb(home.tile, hero.tile) <= 1 && hunters.some(e => cheb(e.hero.tile, home.tile) <= Math.ceil(dayMarch(st, e.player, e.hero)) + 1)) hold(SHELTER_VALUE);
    // defend: a seen enemy would beat the garrison, and this hero can't simply beat it in the field
    const deficit = homeNeed(st, p, seen) - townDefence(home);
    if (deficit > 0 && !nearHome.some(beatable)) {
      const worth = DEFEND_VALUE * Math.min(1, (power * wallWorth(home)) / deficit);
      if (cheb(home.tile, hero.tile) <= 1) hold(worth); else consider(home.tile, worth);
    }
    // race home: an army that would take the town reaches it no later than the main army does. This hero could
    // beat it, but chasing a quicker army (by canoe, or through the woods) only leaves the town to it
    if (main && deficit > 0) {
      const myDays = cheb(home.tile, hero.tile) / dayMarch(st, p, hero);
      if (nearHome.some(e => beatable(e) && e.power > townDefence(home) && cheb(e.hero.tile, home.tile) / dayMarch(st, e.player, e.hero) <= myDays + 0.5)) {
        if (cheb(home.tile, hero.tile) <= 1) hold(DEFEND_VALUE); else consider(home.tile, DEFEND_VALUE);
      }
    }
    // go home to collect troops when the garrison holds a meaningful army (the main army only)
    if (main && cheb(home.tile, hero.tile) > 1) {
      const spare = garrisonSpare(st, p, home, power, seen);
      if (spare > 0 && spare >= power * 0.25) consider(home.tile, Math.min(1200, 60 + (150 * spare) / Math.max(1, power))); // a garrison bigger than the army is worth a long walk
    }
  }

  // all the posts held: guards (side heroes, and the main army when it plays for the routes) stand
  // by the posts. The most exposed post (nearest seen enemy, then nearest the enemy town) gets the
  // nearest guard, the next post the nearest guard left, and so on.
  if (routes.length && routesHeld === routes.length && (!main || mainGuards)) {
    const exposure = (o: WObject) => Math.min(99, ...seen.map(e => cheb(e.hero.tile, o.tile) / Math.max(1, dayMarch(st, e.player, e.hero))));
    const away = (o: WObject) => (foe ? cheb(o.tile, foe.tile) : 0);
    const ranked = [...routes].sort((a, b) => exposure(a) - exposure(b) || away(a) - away(b));
    const free = pl.heroes.filter(h => h.id !== order[0] || mainGuards);
    let post: WObject | undefined;
    for (const o of ranked) {
      if (!free.length) break;
      let gi = 0;
      for (let i = 1; i < free.length; i++) if (cheb(free[i].tile, o.tile) < cheb(free[gi].tile, o.tile)) gi = i;
      if (free[gi] === hero) { post = o; break; }
      free.splice(gi, 1);
    }
    if (post) {
      const worth = 150 + 60 * pl.routeDays + (exposure(post) <= THREAT_DAYS ? 100 : 0);
      if (cheb(post.tile, hero.tile) <= 1) hold(worth); else consider(post.tile, worth);
    }
  }

  const b = best as { t: Tile; v: number } | null;
  if (stay > 0 && (!b || stay >= b.v)) return null;
  return b ? b.t : null;
}

/** The AI picks a skill for every pending level-up: skills it already has first, then the priority order. */
export function aiChooseSkills(st: WorldState, p: number) {
  for (const h of st.players[p].heroes) {
    for (let guard = 0; h.pendingSkills.length && guard < 20; guard++) chooseSkill(st, h.id, aiPickSkill(h, h.pendingSkills[0]));
  }
}

// ------------------------------------------------------------------ what the AI sees and fears

/** An enemy hero the AI can see, with its army power. */
export interface SeenHero { player: number; hero: HeroState; power: number }

/** Whether player p sees tile t right now, by the fog's own sight rule: heroes 8 tiles (+ Scouting),
 * towns 9 or their lookout, the allied village 10, other flagged sites 4. The map AI reacts only to
 * enemy heroes it can see. */
export function aiSees(st: WorldState, p: number, t: Tile): boolean {
  const near = (c: Tile, r: number) => (t[0] - c[0]) ** 2 + (t[1] - c[1]) ** 2 <= r * r + r;
  if (st.players[p].heroes.some(h => near(h.tile, sightOf(h)))) return true;
  return st.objects.some(o => o.owner === p && !o.gone && near(o.tile, o.type === 'town' ? Math.max(9, ...townDefs(o).map(b => b.reveal ?? 0)) : o.type === 'village' ? 10 : 4));
}

/** The enemy heroes player p can see right now. */
export function seenEnemies(st: WorldState, p: number): SeenHero[] {
  const out: SeenHero[] = [];
  st.players.forEach((pl, q) => {
    if (q !== p) for (const hero of pl.heroes) if (aiSees(st, p, hero.tile) || (hero.afloat && keepsLandingWatch(st, p))) out.push({ player: q, hero, power: armyPower(hero.army) });
  });
  return out;
}

/** Roughly how many tiles a hero covers in a day: over open ground, or over water at its boat's rate when afloat. */
const dayMarch = (st: WorldState, q: number, h: HeroState) => maxMove(st, q, h) / (h.afloat ? factionOf(st.players[q].faction).boat.water : 20);
/** The seen enemy heroes within `days` days' march of a tile. */
const enemiesNear = (st: WorldState, seen: SeenHero[], t: Tile, days: number) =>
  seen.filter(e => cheb(e.hero.tile, t) <= Math.ceil(days * dayMarch(st, e.player, e.hero)) + 1);
/** How far off (in days' march) an enemy hero counts as a threat to the home town. */
const THREAT_DAYS = 2;
/** What a target is still worth when a seen enemy hero that outclasses the hero is within a day of it. */
const DANGER = 0.25;
/** The worth of going home to save the town (a captured town loses the game). */
const DEFEND_VALUE = 500;
/** The worth of staying home while an army that outclasses the hero is within a day of the town. */
const SHELTER_VALUE = 150;

/** The player's town (each side has one; losing it loses the game). */
export const homeTown = (st: WorldState, p: number) => st.objects.find(o => o.type === 'town' && !o.gone && o.owner === p);

/** What a town's walls are worth to its garrison in a siege, by wall level, as a multiple of the garrison's army power.
 * The siege report (SIEGE=1 tests/siegeReport.test.ts) puts a full wall at 30-40% and the palisade at 0-25% (little
 * for a French garrison). Set lower than that on purpose: at 1.12 / 1.35 the AI counted on its walls, kept too few
 * troops at home and lost its town to armies of 2-4 times the garrison (30 campaigns against a Haudenosaunee Easy AI:
 * French-Haudenosaunee wins 17-13, against 26-4 with these values). The palisade counts for nothing, the full wall
 * for 20%. */
export const WALL_WORTH = [1, 1, 1.2];
/** What a town fights a siege with, in army power: its garrison, made stronger by its walls. (The gun an Artillery
 * adds is left out on purpose: armyPower rates a field gun far above what it does in battle.) */
export const townDefence = (o: WObject): number => armyPower(garrisonOf(o)) * wallWorth(o);
/** The walls' multiplier for a town (WALL_WORTH). Troops move between garrison and heroes in plain army power, so
 * a defence figure is divided by it to say how many troops that takes. */
export const wallWorth = (o: WObject): number => WALL_WORTH[Math.min(2, wallsOf(o))];

/** The army power of the strongest seen enemy hero within THREAT_DAYS' march of p's town (0 if none). */
export function homeThreat(st: WorldState, p: number, seen = seenEnemies(st, p)): number {
  const home = homeTown(st, p);
  return home ? Math.max(0, ...enemiesNear(st, seen, home.tile, THREAT_DAYS).map(e => e.power)) : 0;
}
/** The defence (townDefence) player p wants at home against what it sees coming: homeThreat times defendRatio. */
export const homeNeed = (st: WorldState, p: number, seen = seenEnemies(st, p)): number => homeThreat(st, p, seen) * aiProfile(st, p).defendRatio;

/** Garrison power the main army (of power `heroPower`) leaves at home: its homeReserve share of the
 * two together, or what a seen enemy calls for, whichever is more. */
export function garrisonKeep(st: WorldState, p: number, town: WObject, heroPower: number, seen = seenEnemies(st, p)): number {
  return Math.max(aiProfile(st, p).homeReserve * (townDefence(town) + heroPower), homeNeed(st, p, seen));
}
/** Army power the main army may take from the garrison (plain power, the walls' share taken off). */
const garrisonSpare = (st: WorldState, p: number, town: WObject, heroPower: number, seen?: SeenHero[]) =>
  Math.max(0, townDefence(town) - garrisonKeep(st, p, town, heroPower, seen)) / wallWorth(town);

// ------------------------------------------------------------------ AI town management

/** The resources the town's next planned building (the faction table's aiBuild) is short of. */
function buildShortfall(st: WorldState, p: number, town: WObject): Res[] {
  const defs = BUILDINGS[town.faction!]?.buildings ?? {};
  const built = town.built ?? [];
  const next = factionOf(town.faction).aiBuild.find(id => !built.includes(id) && !(defs[id]?.branch && built.some(b => defs[b]?.branch === defs[id].branch)));
  const cost = next ? defs[next]?.cost ?? {} : {};
  return RESOURCES.filter(r => (cost[r] ?? 0) > st.players[p].resources[r]);
}

/** Player p's daily income of one resource, from its towns' buildings and its mines. */
function incomeOf(st: WorldState, p: number, r: Res): number {
  return st.objects.reduce((n, o) => o.owner !== p || o.gone ? n : n + (o.type === 'town' ? townDefs(o).reduce((m, b) => m + (b.income?.[r] ?? 0), 0) : o.income?.[r] ?? 0), 0);
}

const stackPower = (a: ArmyStack) => armyPower([a]);

/** Move about `amount` army power between a town's garrison and a hero at its gate, strongest stacks
 * first, splitting a stack where needed. Collecting ('garrison', to the hero) stops short of the
 * amount; shoring up ('hero', to the garrison) reaches it, the hero keeping at least one figure. */
function shiftTroops(st: WorldState, town: WObject, hero: HeroState, from: 'garrison' | 'hero', amount: number) {
  const skip = new Set<string>();
  for (let guard = 0; guard < 4 * MAX_STACKS && amount > 0; guard++) {
    const src = from === 'garrison' ? garrisonOf(town) : hero.army;
    let best = -1;
    for (let i = 0; i < src.length; i++) if (!skip.has(src[i].unit) && (best < 0 || stackPower(src[i]) > stackPower(src[best]))) best = i;
    if (best < 0) break;
    const s = src[best], per = stackPower({ unit: s.unit, count: 1 });
    let n = Math.min(s.count, from === 'garrison' ? Math.floor(amount / per) : Math.ceil(amount / per));
    if (from === 'hero') n = Math.min(n, hero.army.reduce((m, a) => m + a.count, 0) - 1);
    if (n <= 0 || !transfer(st, town.id, from, best, n, hero.id)) { skip.add(s.unit); continue; }
    amount -= n * per;
  }
}

const AI_MAX_HEROES = 2;

/** The AI levels up, builds what it can from its plan, hires a second hero, recruits into each garrison, deals with the village, and arms its main army if it is at the gate. */
export function aiManageTowns(st: WorldState) {
  const p = st.turn, pl = st.players[p];
  aiChooseSkills(st, p);
  const communities = st.objects.filter(o => o.type === 'village' && !o.gone);
  // community visits: sign what is worth it (an alliance first), then buy warriors for the hero there
  for (const v of communities) {
    if (!heroNear(st, p, v.tile)) continue;
    const offer = villageOffer(st, v.id, p);
    if (!offer) continue;
    if (offer.alliance?.available) signAgreement(st, v.id, 'alliance');
    // a fur contract pays back its cost and half again within the week; keep coin for recruits
    if (offer.contract?.available && pl.resources.coin >= 1200) signAgreement(st, v.id, 'contract');
    if (offer.scouts?.available && pl.resources.coin >= 900) signAgreement(st, v.id, 'scouts');
    // boatmen: worth it when a hero is afloat or by a landing
    const nearWater = pl.heroes.some(h => h.afloat || st.objects.some(o => o.type === 'landing' && cheb(o.tile, h.tile) <= 4));
    if (offer.boatmen?.available && nearWater && pl.resources.coin >= 900) signAgreement(st, v.id, 'boatmen');
    if (v.owner === p) {
      const hero = heroNear(st, p, v.tile)!;
      for (const unit of Object.keys(v.stock ?? {}).sort((a, b) => UNITS[b].tier - UNITS[a].tier)) {
        const n = Math.min(v.stock![unit], Math.floor(pl.resources.coin / unitCost(unit)));
        if (n > 0) recruitAtVillage(st, v.id, unit, n, hero.id);
      }
    }
  }
  // saving for an alliance: coin a free community's alliance needs stays out of the recruiting
  const allyable = communities.some(v => v.owner === null && communityOf(v).agreements.includes('alliance'));
  const reserve = allyable && pl.resources.provisions >= (ALLIANCE_COST.provisions ?? 0) ? (ALLIANCE_COST.coin ?? 0) : 0;
  for (const o of st.objects) {
    if (o.type !== 'town' || o.owner !== p) continue;
    if (pl.heroes.length < AI_MAX_HEROES && pl.resources.coin >= hireCost(st, p)) {
      const def = heroPool(st, p)[0];
      if (def) hireHero(st, o.id, def.id);
    }
    const next = factionOf(o.faction).aiBuild.find(id => !cannotBuild(st, o.id, id));
    if (next) build(st, o.id, next);
    if (o.stock) {
      const units = Object.keys(o.stock).sort((a, b) => UNITS[b].tier - UNITS[a].tier);
      // no hero on the map: save for a hire first, or the garrison can never take the field
      for (const u of units) {
        const n = Math.min(o.stock[u], Math.floor((pl.resources.coin - reserve - (pl.heroes.length ? 0 : hireCost(st, p))) / unitCost(u)));
        if (n > 0) recruit(st, o.id, u, n);
      }
    }
    // coin left over after recruiting: a third hero to work the mines and hold the river posts
    if (pl.heroes.length < MAX_HEROES && pl.resources.coin - reserve >= hireCost(st, p)) {
      const def = heroPool(st, p)[0];
      if (def) hireHero(st, o.id, def.id);
    }
  }
  aiGarrison(st);
}

/** Balance the home garrison against the heroes at its gate: when a seen enemy would beat the
 * garrison, heroes there hand over troops until it can hold; otherwise the main army collects
 * whatever is above the reserve (garrisonKeep). Runs when the towns are managed and whenever an AI
 * hero reaches its gate. */
export function aiGarrison(st: WorldState) {
  const p = st.turn, pl = st.players[p];
  const home = homeTown(st, p);
  if (!home) return;
  const seen = seenEnemies(st, p);
  // a seen enemy would beat the garrison: heroes at the gate that can't beat it in the field hand
  // over troops until the garrison can hold, the weakest hero first
  const threat = homeThreat(st, p, seen);
  for (const id of [...aiHeroes(st)].reverse()) {
    const deficit = homeNeed(st, p, seen) - townDefence(home);
    if (deficit <= 0) break;
    const h = pl.heroes.find(x => x.id === id)!;
    if (cheb(h.tile, home.tile) <= 1 && armyPower(h.army) <= threat * aiProfile(st, p).attackRatio) shiftTroops(st, home, h, 'hero', deficit / wallWorth(home));
  }
  // only the main army collects the garrison, leaving a reserve behind (garrisonKeep)
  const main = pl.heroes.find(h => h.id === aiHeroes(st)[0]);
  if (main && townHere(st, p, main) === home) {
    const spare = garrisonSpare(st, p, home, armyPower(main.army), seen);
    if (spare > 0) shiftTroops(st, home, main, 'garrison', spare);
  }
}
