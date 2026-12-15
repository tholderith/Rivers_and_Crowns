// Battle AI: scores every option the active stack has and picks the best one.
// Deterministic (no dice): uses expected damage from `preview`.

import {
  type Action, type BattleState, type Stack, ABILITIES, abilityAllowed, act, activeStack, alive, engagedBy, hasActed, readyable, slipHexes,
  WALL_COL, blocked, canDig, canFire, firePositions, has, isCover, isShooter, preview, reachable, unitOf, walled,
} from './battle';
import { type Hex, allHexes, distance, fromKey, key, neighbors, same } from './hex';

/**
 * What one figure is worth: its fighting strength, sqrt(hp x threat) as in Lanchester's square law
 * (a figure matters both for what it deals and for how long it lasts). Threat is its average damage,
 * raised by its attack (about +5% a point over an average defence of 5) and by grapeshot's splash;
 * shooters count a little more. Scaled so a Habitant Militia figure is worth about 1.
 */
const perFigure = (s: Stack): number => {
  const u = unitOf(s);
  const threat = (u.dmg[0] + u.dmg[1]) / 2 * (1 + 0.05 * (u.attack - 5)) * (u.traits.includes('grapeshot') ? 1.3 : 1);
  return Math.sqrt(u.hp * threat) * (u.range > 0 ? 1.2 : 1) * 0.3;
};
/** Worth of dealing damage to a stack: expected figures killed x worth per figure. */
const worth = (s: Stack, damage: number): number => (Math.min(damage, hpLeft(s)) / unitOf(s).hp) * perFigure(s);
const hpLeft = (s: Stack): number => (s.count - 1) * unitOf(s).hp + s.topHp;

interface Option { action: Action; value: number }

/** What a command point held back for later is worth: an ability must beat cost x this to be ordered. */
const POINT = 2;
/** Rounds a shooter is expected to keep standing in its Fieldworks: line troops hold, skirmishers shift about as they fire. */
const HOLD = 2;
const HOLD_SKIRMISH = 1;

/** The hero ability to use before this turn's action, if any: one of the shared three or the faction's own, whichever pays best for its cost. */
export function chooseAbility(st: BattleState): Action | null {
  const s = activeStack(st);
  if (!s) return null;
  const mine = alive(st).filter(o => o.side === s.side);
  const enemies = alive(st).filter(o => o.side !== s.side);
  const options: Option[] = [];
  if (abilityAllowed(st, s.side, 'rally')) {
    // a wavering unit falters often and hits for 3/4; Rally fixes both and adds morale for two rounds
    const shaken = mine.filter(o => o.wavering).map(o => ({ o, v: 0.6 * output(st, o, enemies) / 0.75 })).sort((a, b) => b.v - a.v)[0];
    if (shaken) options.push({ action: { type: 'ability', ability: 'rally', target: shaken.o.id }, value: shaken.v });
  }
  if (abilityAllowed(st, s.side, 'volley')) {
    const ready = mine.filter(o => isShooter(o) && (!has(o, 'musket') || o.loaded) && (st.queue.includes(o.id) || o.id === s.id) && canFire(st, o));
    if (ready.length >= 2) options.push({ action: { type: 'ability', ability: 'volley' }, value: 0.3 * ready.reduce((sum, o) => sum + output(st, o, enemies), 0) });
  }
  if (abilityAllowed(st, s.side, 'fieldworks')) {
    const spot = fieldworksSpot(st, s, mine, enemies);
    if (spot) options.push({ action: { type: 'ability', ability: 'fieldworks', hex: spot.hex }, value: spot.value });
  }
  if (abilityAllowed(st, s.side, 'pressOn')) {
    // the unit with most to gain from a second turn, once it has had its first
    const again = mine.filter(o => o.id !== s.id).map(o => ({ o, v: secondTurn(st, o, enemies) })).sort((a, b) => b.v - a.v)[0];
    if (again && hasActed(st, again.o)) options.push({ action: { type: 'ability', ability: 'pressOn', target: again.o.id }, value: again.v });
  }
  if (abilityAllowed(st, s.side, 'rush')) {
    const value = mine.filter(o => !isShooter(o) && (o.id === s.id || st.queue.includes(o.id))).reduce((sum, o) => sum + strikeBack(st, o, enemies), 0);
    if (value > 0) options.push({ action: { type: 'ability', ability: 'rush' }, value });
  }
  if (abilityAllowed(st, s.side, 'makeReady')) {
    // every unit reloaded saves the turn it would spend reloading: now if it has still to act, else next round
    const value = readyable(st, s.side).reduce((sum, o) => sum + loadedShot(st, o, enemies) * (hasActed(st, o) ? 0.75 : 0.9), 0);
    if (value > 0) options.push({ action: { type: 'ability', ability: 'makeReady' }, value });
  }
  if (abilityAllowed(st, s.side, 'slipAway')) {
    const spot = slipSpot(st, s, enemies);
    if (spot) options.push({ action: { type: 'ability', ability: 'slipAway', hex: spot.hex }, value: spot.value });
  }
  let best: Option | null = null;
  for (const o of options) {
    if (o.action.type !== 'ability') continue;
    const net = o.value - ABILITIES[o.action.ability].cost * POINT;
    if (net > 0 && (!best || net > best.value)) best = { action: o.action, value: net };
  }
  return best?.action ?? null;
}

/** Expected worth of the best blow a stack could strike at any enemy from where it stands. */
function output(st: BattleState, s: Stack, enemies: Stack[]): number {
  const ranged = isShooter(s) && (!has(s, 'musket') || s.loaded);
  let best = 0;
  for (const t of enemies) best = Math.max(best, worth(t, preview(st, s, t, ranged, s.hex).damage));
  return best;
}

/** Can a melee stack get to this enemy in one turn (as the crow flies)? */
const inReach = (s: Stack, t: Stack): boolean => distance(s.hex, t.hex) <= unitOf(s).speed + 1;

/** Worth of a musket or gun's best shot from where it stands, as if it were loaded. */
function loadedShot(st: BattleState, s: Stack, enemies: Stack[]): number {
  let best = 0;
  for (const t of enemies) best = Math.max(best, worth(t, preview(st, s, t, true, s.hex).damage));
  return best;
}

/** What one more turn this round is worth to a stack: another shot, or a blow it can reach. */
function secondTurn(st: BattleState, s: Stack, enemies: Stack[]): number {
  if (isShooter(s)) {
    if (engagedBy(st, s).length) return 0;
    return loadedShot(st, s, enemies); // Press On reloads a musket, so it fires again
  }
  let best = 0;
  for (const t of enemies) if (inReach(s, t)) best = Math.max(best, worth(t, preview(st, s, t, false, t.hex).damage));
  return best;
}

/** What a melee stack would lose to the strike-back for its best blow this round. */
function strikeBack(st: BattleState, s: Stack, enemies: Stack[]): number {
  let best = 0, back = 0;
  for (const t of enemies) {
    if (!inReach(s, t)) continue;
    const p = preview(st, s, t, false, t.hex), v = worth(t, p.damage);
    if (v <= best) continue;
    best = v;
    back = t.retaliated || p.killed >= t.count ? 0 : worth(s, preview(st, t, s, false, t.hex).damage * (t.count - p.killed) / t.count);
  }
  return back;
}

/**
 * Where the active stack should slip away to before its turn: most often a pinned shooter, to a hex it can fire or
 * reload from. Worth what its best action gains, less the new danger.
 */
function slipSpot(st: BattleState, s: Stack, enemies: Stack[]): { hex: Hex; value: number } | null {
  const now = bestOption(st);
  if (!slipHexes(st).length) return null; // no enemy next to it
  const home = s.hex, here = danger(st, s, home, enemies);
  let best: { hex: Hex; value: number } | null = null;
  for (const h of slipHexes(st)) {
    s.hex = h;
    const then = bestOption(st);
    const value = then.value - now.value - (danger(st, s, h, enemies) - here) * 0.5;
    s.hex = home;
    if (!best || value > best.value) best = { hex: h, value };
  }
  return best;
}

/** Enemy fire a stack could expect per round standing on h in the open, shared with the targets at least as close. */
function exposure(st: BattleState, s: Stack, h: Hex, mine: Stack[], enemies: Stack[]): number {
  const saved = s.hex;
  s.hex = h;
  let d = 0;
  for (const e of enemies) {
    if (!isShooter(e)) continue;
    const ready = !has(e, 'musket') || e.loaded ? 1 : 0.6;
    const reach = Math.max(unitOf(e).range, distance(h, e.hex));
    const targets = Math.max(1, mine.filter(o => distance(o.hex, e.hex) <= reach).length);
    d += worth(s, preview(st, e, s, true, e.hex).damage) * ready / targets;
  }
  s.hex = saved;
  return d;
}

/** Where an action leaves the active stack. */
function endHex(s: Stack, a: Action): Hex {
  if (a.type === 'move') return a.to;
  if (a.type === 'reload') return a.to ?? s.hex;
  if (a.type === 'fire' || a.type === 'attack') return a.from ?? s.hex;
  return s.hex;
}

/**
 * Fieldworks for the active shooter: an open hex under enemy fire that it can reach this turn and would
 * actually choose to stand on once fortified (moving up, a drilled reload, a skirmisher's move-and-fire).
 * Works only halve shots, so they are never raised against melee.
 */
function fieldworksSpot(st: BattleState, s: Stack, mine: Stack[], enemies: Stack[]): { hex: Hex; value: number } | null {
  if (!isShooter(s) || !enemies.some(isShooter)) return null;
  const spots = [...reachable(st, s).keys()].map(fromKey)
    .filter(h => !same(h, s.hex) && canDig(st, h) && mine.some(o => distance(o.hex, h) === 1))
    .map(h => ({ hex: h, value: 0.5 * (has(s, 'skirmish') ? HOLD_SKIRMISH : HOLD) * exposure(st, s, h, mine, enemies) }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
  for (const spot of spots) {
    st.works.push(key(spot.hex));
    const a = chooseAction(st);
    st.works.pop();
    if (same(endHex(s, a), spot.hex)) return spot;
  }
  return null;
}

function bestShot(st: BattleState, s: Stack, from: Hex, enemies: Stack[]): Option | null {
  let best: Option | null = null;
  for (const t of enemies) {
    const p = preview(st, s, t, true, from);
    const v = worth(t, p.damage) + (p.killed >= t.count ? 3 : 0);
    if (!best || v > best.value) best = { action: { type: 'fire', target: t.id, from }, value: v };
  }
  return best;
}

/** Danger of standing on a hex: expected fire from loaded enemy shooters and reach of melee enemies. */
function danger(st: BattleState, s: Stack, h: Hex, enemies: Stack[]): number {
  const saved = s.hex;
  s.hex = h; // so the preview sees the cover at h, not where the stack stands now
  let d = 0;
  for (const e of enemies) {
    const dist = distance(e.hex, h);
    if (isShooter(e) && (!has(e, 'musket') || e.loaded) && dist <= unitOf(e).range) {
      d += worth(s, preview(st, e, s, true, e.hex).damage) * 0.35;
    } else if (!isShooter(e) && dist <= unitOf(e).speed + 1) {
      d += worth(s, preview(st, e, s, false, e.hex, 3).damage) * 0.3;
    }
  }
  s.hex = saved;
  return d;
}

export const chooseAction = (st: BattleState): Action => bestOption(st).action;

/** Let the AI play every side to the end: battles no one is watching, and the Finish battle button. Starts from the battle as it stands. */
export function fightOut(st: BattleState): BattleState {
  for (let n = 0; n < 3000 && st.winner === null; n++) {
    const ab = chooseAbility(st);
    if (ab) act(st, ab);
    act(st, chooseAction(st));
  }
  return st;
}

function bestOption(st: BattleState): Option {
  const s = activeStack(st);
  if (!s) throw new Error('no active stack');
  const enemies = alive(st).filter(o => o.side !== s.side);
  const options: Option[] = [{ action: { type: 'defend' }, value: 0.05 + holdsGate(st, s, s.hex, enemies) }];
  const reach = reachable(st, s);

  // a stack that moves before it strikes answers for the extra danger where it ends up
  const here = danger(st, s, s.hex, enemies);

  // shoot (a skirmisher may step up to 2 hexes first)
  if (isShooter(s) && (!has(s, 'musket') || s.loaded)) {
    for (const [k] of firePositions(st, s)) {
      const from = fromKey(k);
      const saved = s.hex;
      s.hex = from;
      const ok = canFire(st, s);
      const shot = ok ? bestShot(st, s, from, enemies) : null;
      s.hex = saved;
      if (shot) {
        shot.value += isCover(st, from) ? 0.3 : 0;
        if (k !== key(s.hex)) shot.value -= 0.05 + (danger(st, s, from, enemies) - here) * 0.5;
        options.push(shot);
      }
    }
  }

  // melee
  for (const t of enemies) {
    for (const h of [s.hex, ...neighbors(t.hex)]) {
      if (distance(h, t.hex) !== 1) continue;
      const r = reach.get(key(h));
      if (!r) continue;
      const p = preview(st, s, t, false, h, r.cost);
      const left = Math.max(0, t.count - p.killed);
      const back = left > 0 && !t.retaliated && !s.rush ? preview(st, t, s, false, t.hex).damage * (left / t.count) : 0;
      let v = worth(t, p.damage) + (left === 0 ? 3 : 0) - worth(s, back) * 0.7 - sally(st, s, h) + holdsGate(st, s, h, enemies);
      if (isShooter(s) && !has(s, 'bayonet')) v -= 1 + (h === s.hex ? 0 : (danger(st, s, h, enemies) - here) * 0.5); // shooters belong at range
      options.push({ action: { type: 'attack', target: t.id, from: h }, value: v });
    }
  }

  // reload
  if (has(s, 'musket') && !s.loaded && engagedBy(st, s).length === 0) {
    const spots = has(s, 'drilled') ? [...reachable(st, s, 2).keys()].map(fromKey) : [s.hex];
    for (const h of spots) {
      const shot = bestShot(st, s, h, enemies);
      const v = (shot ? shot.value * 0.75 : 0.2) + (isCover(st, h) ? 0.3 : 0) - danger(st, s, h, enemies) * 0.5;
      options.push({ action: { type: 'reload', to: h }, value: v });
    }
  }

  // move into position
  const march = !isShooter(s) && (st.barriers?.length || st.deep?.length) ? marchField(st, enemies) : null;
  // a long stand-off: melee troops stop hanging back under cover and close in
  const press = isShooter(s) ? 1 : Math.min(4, 1 + Math.max(0, st.round - 8) * 0.25);
  for (const [k, r] of reach) {
    if (r.cost === 0) continue;
    const h = fromKey(k);
    let v: number;
    if (isShooter(s)) {
      const inRange = enemies.filter(e => distance(e.hex, h) <= unitOf(s).range);
      const adjacent = enemies.some(e => distance(e.hex, h) === 1);
      v = adjacent ? -2 : inRange.length ? 0.4 : 0.1 - nearest(enemies, h) * 0.02;
    } else {
      const d = march ? march.get(k)! : nearest(enemies, h);
      const now = march ? march.get(key(s.hex))! : nearest(enemies, s.hex);
      v = 0.6 - d * 0.08 + (press - 1) * 0.2 * Math.min(8, now - d);
    }
    v += isCover(st, h) ? 0.35 / press : 0; // woods, Fieldworks or a town's wall alike
    v -= sally(st, s, h);
    v += holdsGate(st, s, h, enemies);
    v -= danger(st, s, h, enemies) * 0.25 / press;
    options.push({ action: { type: 'move', to: h }, value: v });
  }

  options.sort((a, b) => b.value - a.value);
  return options[0];
}

/**
 * Steps from every hex to the nearest enemy, walking round rocks, deep water and walls (other stacks ignored, they move): the
 * march distance a melee stack should close, so attackers head for a town's gate instead of piling up against
 * its wall. A hex next to an enemy, over a wall or not, counts 1 (a blow can be struck over a wall).
 */
function marchField(st: BattleState, enemies: Stack[]): Map<string, number> {
  const dist = new Map<string, number>();
  let frontier: Hex[] = [];
  for (const e of enemies) for (const n of neighbors(e.hex)) {
    if (blocked(st, n) || dist.has(key(n))) continue;
    dist.set(key(n), 1);
    frontier.push(n);
  }
  while (frontier.length) {
    const next: Hex[] = [];
    for (const h of frontier) {
      const d = dist.get(key(h))! + 1;
      for (const n of neighbors(h)) {
        if (dist.has(key(n)) || blocked(st, n) || walled(st, h, n)) continue;
        dist.set(key(n), d);
        next.push(n);
      }
    }
    frontier = next;
  }
  for (const h of allHexes()) if (!dist.has(key(h))) dist.set(key(h), 99);
  return dist;
}

/** What a town's defenders give up by stepping out beyond their walls (they fight there without the walls' help). */
const SALLY = 0.8;
/** The cost of ending on h for a stack of the side holding the walls, if it starts inside them and h is outside. */
function sally(st: BattleState, s: Stack, h: Hex): number {
  if (!st.walls || s.side !== 1) return 0;
  const inside = (x: Hex) => x.col >= WALL_COL;
  return inside(s.hex) && !inside(h) ? SALLY : 0;
}

/** What holding the way into a walled town is worth to a melee stack of the garrison, while enemy melee is about. */
const HOLD_GATE = 2.5;
/** The ways in through a town's walls: the gate, or the gaps between strongpoints. */
function wayIn(st: BattleState, h: Hex): boolean {
  if (!st.walls || h.col !== WALL_COL) return false;
  return st.walls.level >= 2 ? h.row === 3 : h.row % 2 === 0;
}
function holdsGate(st: BattleState, s: Stack, h: Hex, enemies: Stack[]): number {
  if (!st.walls || s.side !== 1 || isShooter(s) || !enemies.some(e => !isShooter(e))) return 0;
  return wayIn(st, h) ? HOLD_GATE : 0;
}

function nearest(enemies: Stack[], h: Hex): number {
  return Math.min(...enemies.map(e => distance(e.hex, h)));
}
