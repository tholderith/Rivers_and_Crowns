// The adventure-map AI: where each hero goes, what the towns build and recruit, which skills
// heroes take, and one shared turn loop used by the game and the AI-vs-AI tests. Pure and
// deterministic like the rest of src/sim: no DOM, no Math.random, no clock.

import { UNITS } from './battle';
import {
  type ArmyStack, type Difficulty, type HeroState, type Res, type Tile, type WObject, type WorldEvent, type WorldState,
  ALLIANCE_COST, MAX_STACKS, ROUTE_OBJECTS, SKILL_PRIORITY,
  RESOURCES, agreementDiscount, armyPower, createWorld, build, canPay, canTake, cannotBuild, chooseSkill, findPath, garrisonOf, heroById, heroNear,
  heroPool, hireCost, hireHero, isExplored, moveHero, recruit, recruitAtVillage, scaleCost, selectHero, signAgreement,
  townHere, transfer, unitCost,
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
}

// Easy starts short of building materials (fewer early buildings, no quick village alliance; its
// coin is left alone, so it still hires its second hero on day 1) and waits for a 2:1 edge before
// it fights, so it is slow to take guarded mines and lets the player choose the battles. A reckless
// Easy was tried and made this AI stronger: pressing attacks pays. Hard starts with extra coin,
// iron and provisions (a bigger army and earlier buildings, no new rules) and attacks at a slimmer
// edge. AI-vs-AI results for each are in tests/campaign.test.ts (DIFF / DIFF0).
export const AI_PROFILES: Record<Difficulty, AiProfile> = {
  easy: { startBonus: { timber: -8, iron: -4, provisions: -8 }, attackRatio: 2.0, guardRatio: 2.2 },
  normal: { startBonus: {}, attackRatio: 1.4, guardRatio: 1.6 },
  hard: { startBonus: { coin: 2000, iron: 2, provisions: 5 }, attackRatio: 1.25, guardRatio: 1.45 },
};

/** The difficulty of player p (normal when unset, e.g. in older saves). */
export const difficultyOf = (st: WorldState, p: number): Difficulty => st.difficulty?.[p] ?? 'normal';
export const aiProfile = (st: WorldState, p: number): AiProfile => AI_PROFILES[difficultyOf(st, p)];

/** A new game with a difficulty per player (only AI players' entries matter): createWorld plus
 * each AI's starting bonus (or penalty, never below zero). Pass 'normal' for human players. */
export function newWorld(seed: number, difficulty: Difficulty[]): WorldState {
  const st = createWorld(seed, difficulty);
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
      const r = findPath(st, st.turn, t);
      if (!r) break;
      const from = [...h.hero.tile] as Tile;
      const ev = moveHero(st, r.path);
      if (!ev.length) break;
      await hooks.moved?.(id, from, ev);
      if (st.encounter) await hooks.fight();
    }
  }
  aiManageTowns(st);
}

// ------------------------------------------------------------------ skills

/** The AI's pick from a pair: skills it already holds first, then the fixed priority order. */
export function aiPickSkill(hero: HeroState, pair: [string, string]): string {
  const ok = pair.filter(s => canTake(hero, s));
  const options = ok.length ? ok : pair;
  const rank = (s: string) => (hero.skills[s] ? 0 : 100) + SKILL_PRIORITY.indexOf(s);
  return [...options].sort((a, b) => rank(a) - rank(b))[0];
}

// ------------------------------------------------------------------ hero targets

/** The order the AI moves its heroes in (ids): the main army (its strongest) first, then the others. */
export function aiHeroes(st: WorldState, p = st.turn): string[] {
  return st.players[p].heroes.map((h, i) => ({ id: h.id, i, power: armyPower(h.army) })).sort((a, b) => b.power - a.power || a.i - b.i).map(x => x.id);
}

/** Pick where the active (AI) hero should go next, or null to end its move. The main army collects garrison troops; the others take mines, pickups and the village. */
export function aiTarget(st: WorldState): Tile | null {
  const p = st.turn, pl = st.players[p], hero = pl.heroes[pl.active];
  if (!hero || st.encounter) return null;
  const main = aiHeroes(st)[0] === hero.id;
  const power = armyPower(hero.army);
  const prof = aiProfile(st, p);
  let best: { t: Tile; v: number } | null = null;
  const consider = (t: Tile, value: number) => {
    const r = findPath(st, p, t);
    if (!r) return;
    // a stable per-game, per-target nudge so AI games don't all play out the same way
    let h = Math.imul(st.seed ^ (t[0] * 73856093) ^ (t[1] * 19349663) ^ (p * 83492791), 2654435761) >>> 0;
    h = (h ^ (h >>> 15)) >>> 0;
    const v = value * (0.75 + 0.5 * (h / 4294967296)) / (r.cost[r.cost.length - 1] / 10 + 8);
    if (!best || v > best.v) best = { t, v };
  };
  const routesHeld = ROUTE_OBJECTS.filter(id => st.objects.find(o => o.id === id)?.owner === p).length;
  // the rival's grip on the river routes: posts they hold, and turns they have held all three
  const rivalHeld = (q: number) => ROUTE_OBJECTS.filter(id => st.objects.find(o => o.id === id)?.owner === q).length;
  const routeValue = (o: WObject) => {
    if (o.owner != null && o.owner !== p) {
      const held = rivalHeld(o.owner);
      if (held === 3) return 300 + 60 * st.players[o.owner].routeDays; // break their hold before it wins
      if (held === 2) return 160;
    }
    // side heroes work the routes harder than the main army does
    return (main ? 75 : 120) + (main ? 25 : 45) * routesHeld;
  };
  for (const o of st.objects) {
    if (o.gone) continue;
    if (o.type === 'pickup') consider(o.tile, 30);
    else if (o.type === 'mine' && o.owner !== p) consider(o.tile, ROUTE_OBJECTS.includes(o.id) ? routeValue(o) : o.kind === 'coin' ? 70 : 45);
    else if (o.type === 'tower' && !isExplored(st, p, [o.tile[0] + 6, o.tile[1]])) consider(o.tile, 12);
    else if (o.type === 'guard' && power > armyPower(o.army!) * prof.guardRatio) consider(o.tile, 25);
    else if (o.type === 'town' && o.owner !== p && power > armyPower(garrisonOf(o)) * prof.attackRatio) consider(o.tile, 400);
    else if (o.type === 'village' && cheb(o.tile, hero.tile) > 1) {
      if (o.owner === null && canPay(pl, scaleCost(ALLIANCE_COST, agreementDiscount(st, p)))) consider(o.tile, 90);
      else if (o.owner === p && Object.values(o.stock ?? {}).some(n => n > 0) && pl.resources.coin >= 120) consider(o.tile, 40);
    }
  }
  for (let i = 0; i < st.players.length; i++) {
    if (i === p) continue;
    for (const other of st.players[i].heroes) if (power > armyPower(other.army) * prof.attackRatio) consider(other.tile, 120);
  }
  // go home to collect troops when the garrison holds a meaningful army (the main army only)
  const home = st.objects.find(o => o.type === 'town' && o.owner === p);
  if (main && home && cheb(home.tile, hero.tile) > 1) {
    const spare = armyPower(garrisonToCollect(home));
    if (spare > 0 && spare >= power * 0.25) consider(home.tile, Math.min(250, 60 + (100 * spare) / Math.max(1, power)));
  }
  return best ? (best as { t: Tile }).t : null;
}

/** The AI picks a skill for every pending level-up: skills it already has first, then the priority order. */
export function aiChooseSkills(st: WorldState, p: number) {
  for (const h of st.players[p].heroes) {
    for (let guard = 0; h.pendingSkills.length && guard < 20; guard++) chooseSkill(st, h.id, aiPickSkill(h, h.pendingSkills[0]));
  }
}

// ------------------------------------------------------------------ AI town management

const AI_BUILD_ORDER: Record<string, string[]> = {
  french: ['barracks', 'sawmill', 'wharf', 'artillery', 'commercial_harbor', 'warehouse', 'stone_rampart', 'watchtower'],
  haudenosaunee: ['three_sisters_fields', 'family_longhouses', 'trade_house', 'gunsmith_forge', 'storehouse', 'canoe_landing', 'fortified_palisade'],
};

/** Garrison stacks the AI would hand to its hero: everything but the weakest stack. */
function garrisonToCollect(o: WObject): ArmyStack[] {
  const g = garrisonOf(o);
  if (g.length < 2) return [];
  const weakest = weakestIndex(g);
  return g.filter((_, i) => i !== weakest);
}
const stackPower = (a: ArmyStack) => armyPower([a]);
function weakestIndex(g: ArmyStack[]): number {
  let w = 0;
  for (let i = 1; i < g.length; i++) if (stackPower(g[i]) < stackPower(g[w])) w = i;
  return w;
}

const AI_MAX_HEROES = 2;

/** The AI levels up, builds what it can from its plan, hires a second hero, recruits into each garrison, deals with the village, and arms its main army if it is at the gate. */
export function aiManageTowns(st: WorldState) {
  const p = st.turn, pl = st.players[p];
  aiChooseSkills(st, p);
  const village = st.objects.find(o => o.type === 'village' && !o.gone);
  // a village visit: sign the alliance when affordable, then buy warriors for the hero there
  if (village) {
    if (village.owner === null && signAgreement(st, village.id, 'alliance')) { /* signed */ }
    if (village.owner === p) {
      const hero = heroNear(st, p, village.tile);
      if (hero) for (const unit of Object.keys(village.stock ?? {}).sort((a, b) => UNITS[b].tier - UNITS[a].tier)) {
        const n = Math.min(village.stock![unit], Math.floor(pl.resources.coin / unitCost(unit)));
        if (n > 0) recruitAtVillage(st, village.id, unit, n, hero.id);
      }
    }
  }
  const reserve = village && village.owner === null && pl.resources.provisions >= (ALLIANCE_COST.provisions ?? 0) ? (ALLIANCE_COST.coin ?? 0) : 0;
  for (const o of st.objects) {
    if (o.type !== 'town' || o.owner !== p) continue;
    if (pl.heroes.length < AI_MAX_HEROES && pl.resources.coin >= hireCost(st, p)) {
      const def = heroPool(st, p)[0];
      if (def) hireHero(st, o.id, def.id);
    }
    const next = (AI_BUILD_ORDER[o.faction!] ?? []).find(id => !cannotBuild(st, o.id, id));
    if (next) build(st, o.id, next);
    if (o.stock) {
      const units = Object.keys(o.stock).sort((a, b) => UNITS[b].tier - UNITS[a].tier);
      for (const u of units) {
        const n = Math.min(o.stock[u], Math.floor((pl.resources.coin - reserve) / unitCost(u)));
        if (n > 0) recruit(st, o.id, u, n);
      }
    }
  }
  // only the main army collects the garrison
  const main = pl.heroes.find(h => h.id === aiHeroes(st)[0]);
  const town = main && townHere(st, p, main);
  if (main && town) {
    const g = garrisonOf(town);
    const skip = new Set<string>();
    // strongest first, always leaving the weakest stack behind
    for (let guard = 0; guard < 2 * MAX_STACKS && g.length > 1; guard++) {
      const weakest = weakestIndex(g);
      let best = -1;
      for (let i = 0; i < g.length; i++) {
        if (i === weakest || skip.has(g[i].unit)) continue;
        if (best < 0 || stackPower(g[i]) > stackPower(g[best])) best = i;
      }
      if (best < 0) break;
      const unit = g[best].unit;
      if (!transfer(st, town.id, 'garrison', best, g[best].count, main.id)) skip.add(unit);
    }
  }
}
