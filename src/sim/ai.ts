// Battle AI: scores every option the active stack has and picks the best one.
// Deterministic (no dice): uses expected damage from `preview`.

import {
  type Action, type BattleState, type Stack, ABILITIES, abilityAllowed, activeStack, adjacentEnemies, alive,
  canFire, firePositions, has, isCover, isShooter, preview, reachable, unitOf,
} from './battle';
import { type Hex, distance, fromKey, key, neighbors, same } from './hex';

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

/** The hero ability to use before this turn's action, if any: Rally, Volley or Fieldworks, whichever pays best for its cost. */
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
    .filter(h => !same(h, s.hex) && !isCover(st, h) && !st.rocks.includes(key(h)) && mine.some(o => distance(o.hex, h) === 1))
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

export function chooseAction(st: BattleState): Action {
  const s = activeStack(st);
  if (!s) throw new Error('no active stack');
  const enemies = alive(st).filter(o => o.side !== s.side);
  const options: Option[] = [{ action: { type: 'defend' }, value: 0.05 }];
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
      const back = left > 0 && !t.retaliated ? preview(st, t, s, false, t.hex).damage * (left / t.count) : 0;
      let v = worth(t, p.damage) + (left === 0 ? 3 : 0) - worth(s, back) * 0.7;
      if (isShooter(s) && !has(s, 'bayonet')) v -= 1 + (h === s.hex ? 0 : (danger(st, s, h, enemies) - here) * 0.5); // shooters belong at range
      options.push({ action: { type: 'attack', target: t.id, from: h }, value: v });
    }
  }

  // reload
  if (has(s, 'musket') && !s.loaded && adjacentEnemies(st, s).length === 0) {
    const spots = has(s, 'drilled') ? [...reachable(st, s, 2).keys()].map(fromKey) : [s.hex];
    for (const h of spots) {
      const shot = bestShot(st, s, h, enemies);
      const v = (shot ? shot.value * 0.75 : 0.2) + (isCover(st, h) ? 0.3 : 0) - danger(st, s, h, enemies) * 0.5;
      options.push({ action: { type: 'reload', to: h }, value: v });
    }
  }

  // move into position
  for (const [k, r] of reach) {
    if (r.cost === 0) continue;
    const h = fromKey(k);
    let v: number;
    if (isShooter(s)) {
      const inRange = enemies.filter(e => distance(e.hex, h) <= unitOf(s).range);
      const adjacent = enemies.some(e => distance(e.hex, h) === 1);
      v = adjacent ? -2 : inRange.length ? 0.4 : 0.1 - nearest(enemies, h) * 0.02;
    } else {
      const d = nearest(enemies, h);
      v = 0.6 - d * 0.08;
    }
    v += isCover(st, h) ? 0.35 : 0; // woods or Fieldworks alike
    v -= danger(st, s, h, enemies) * 0.25;
    options.push({ action: { type: 'move', to: h }, value: v });
  }

  options.sort((a, b) => b.value - a.value);
  return options[0].action;
}

function nearest(enemies: Stack[], h: Hex): number {
  return Math.min(...enemies.map(e => distance(e.hex, h)));
}
