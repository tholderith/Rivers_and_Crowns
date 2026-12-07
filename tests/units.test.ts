// Unit stat harness: how each unit fares for its cost, fought out by the battle AI.
// Run with:  UNITS=1 npx vitest run tests/units.test.ts --reporter=verbose
// Options:   UNITS_N=<seeds per pairing, default 24>  UNITS_MIXED=<mixed battles, default 300>
//
// 1. Duels: one stack against one stack of equal cost (TIER_COST), over many seeds,
//    alternating sides and terrain (open field / the forest edge). Every faction unit meets
//    every unit of the other faction, every other unit of its own faction, and the neutral
//    guards within one tier of it. This measures raw stats. The two factions are not equal
//    per coin (the standard armies give the Haudenosaunee more coin's worth), so judge a unit
//    mainly by "own" (worth buying over its stablemates?) and "tier" (lopsided matchups).
// 2. Mixed armies: 4 random units a side, each stack 3 weeks of its town growth (how campaign
//    armies are built), faction against faction. Per unit: surviving share, "pull" (share of the
//    kills relative to share of the cost) and "focus" (share of the losses relative to share of
//    the cost; 1 = fair share). Low survival with fair pull and high focus is a role issue (the
//    enemy goes for it); low pull is a stats issue.
// 3. Map guards: each guard group on the world map against the starting armies and a fresh
//    hired hero's army (8 tier-1 + 4 tier-2), so their placement can be judged.
// 4. Standard battle: the same forest-edge battle as tests/balance.test.ts (UNITS_STD battles,
//    default 200), so a stat change can be checked against the faction balance in one run.
//
// Trying stats without editing units.json: UNITS_PATCH='{"U-HD-01":{"dmg":[2,3]}}' patches the
// unit table in memory for this run only.  A single section: add  -t duels  (or mixed, guards, standard).
import { describe, it } from 'vitest';
import { act, alive, battleInfo, begin, createBattle, createCustomBattle, UNITS, unitOf, type ArmySetup, type BattleState } from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { unitCost } from '../src/sim/world';
import worldJson from '../src/data/world.json';
import { DEFAULT_FACTIONS, FACTIONS } from '../src/data/factions';

if (process.env.UNITS_PATCH) for (const [u, p] of Object.entries(JSON.parse(process.env.UNITS_PATCH))) Object.assign(UNITS[u], p);

const FOREST = battleInfo('forest-edge');
const TERRAIN: { woods: string[]; rocks: string[] }[] = [{ woods: [], rocks: [] }, { woods: FOREST.woods, rocks: FOREST.rocks }];
const HERO = { name: 'x', portrait: 'x', attack: 1, defense: 1, command: 3 };

const ids = Object.keys(UNITS);
const nameOf = (u: string) => UNITS[u].name;
const factionOf = (u: string) => UNITS[u].faction;
const tierOf = (u: string) => UNITS[u].tier;

interface Result { winner: 0 | 1 | 'draw'; lost: [number, number]; startCost: [number, number]; byUnit: Map<string, { side: 0 | 1; start: number; end: number; kills: number; lostCost: number }> }

/** Fight a battle out with the battle AI and tally costs. */
function fight(seed: number, left: ArmySetup, right: ArmySetup, terrain: { woods: string[]; rocks: string[] }): Result {
  const st: BattleState = createCustomBattle('u', seed, left, right, 'B-01', terrain.woods, terrain.rocks);
  const kills = new Map<string, number>();
  const credit = (id: string, target: string, killed: number) => {
    const t = st.stacks.find(s => s.id === target)!;
    kills.set(id, (kills.get(id) ?? 0) + killed * unitCost(t.unit));
  };
  begin(st);
  for (let n = 0; n < 3000 && st.winner === null; n++) {
    const ab = chooseAbility(st);
    if (ab) act(st, ab);
    for (const e of act(st, chooseAction(st))) {
      if (e.type === 'melee') credit(e.stack, e.target, e.killed);
      if (e.type === 'fire') {
        credit(e.stack, e.target, e.killed);
        for (const x of e.extra ?? []) credit(e.stack, x.target, x.killed);
      }
    }
  }
  const lost: [number, number] = [0, 0], startCost: [number, number] = [0, 0];
  const byUnit = new Map<string, { side: 0 | 1; start: number; end: number; kills: number; lostCost: number }>();
  for (const s of st.stacks) {
    const c = unitCost(s.unit);
    lost[s.side] += (s.startCount - s.count) * c;
    startCost[s.side] += s.startCount * c;
    byUnit.set(s.id, { side: s.side, start: s.startCount, end: s.count, kills: kills.get(s.id) ?? 0, lostCost: (s.startCount - s.count) * c });
  }
  return { winner: st.winner === null ? 'draw' : st.winner, lost, startCost, byUnit };
}

/** Weekly town growth, a copy of GROWTH in src/sim/world.ts (not exported there); keep in step. */
const GROWTH: Record<string, number> = {
  'U-FR-01': 12, 'U-FR-02': 6, 'U-FR-03': 5, 'U-FR-04': 2, 'U-FR-05': 1, 'U-FR-06': 3, 'U-FR-07': 4,
  'U-HD-01': 9, 'U-HD-02': 8, 'U-HD-03': 5, 'U-HD-04': 4, 'U-HD-05': 2, 'U-HD-06': 3, 'U-HD-07': 4,
};
const WEEKS = 3;

const side = (faction: string, army: { unit: string; count: number }[]): ArmySetup => ({ faction, name: faction, hero: HERO, army });
const pct = (x: number) => (x * 100).toFixed(0).padStart(4) + '%';
const num = (x: number, d = 2) => x.toFixed(d).padStart(6);

describe.skipIf(!process.env.UNITS)('unit stats', () => {
  const N = Number(process.env.UNITS_N ?? 24);
  const BUDGET = 2400; // per stack: 80 tier-1, 40 tier-2, 21 tier-3, 12 tier-4, 4 tier-5 (+ rounding)

  it('duels at equal cost', () => {
    // every faction unit meets every other unit of both factions (any tier, equal cost),
    // and every neutral guard within one tier of it
    const pairs: [string, string][] = [];
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const [a, b] = [ids[i], ids[j]];
      const fa = factionOf(a), fb = factionOf(b);
      if (fa === 'neutral' && fb === 'neutral') continue;
      if (fa !== 'neutral' && fb !== 'neutral') pairs.push([a, b]);
      else if (Math.abs(tierOf(a) - tierOf(b)) <= 1) pairs.push([a, b]);
    }
    type Tally = { games: number; wins: number };
    type Row = { tier: Tally; all: Tally; own: Tally; guard: Tally; surv: number; games: number; dealt: number; lost: number; vs: Map<string, Tally> };
    const t0 = (): Tally => ({ games: 0, wins: 0 });
    const rows = new Map<string, Row>(ids.map(u => [u, { tier: t0(), all: t0(), own: t0(), guard: t0(), surv: 0, games: 0, dealt: 0, lost: 0, vs: new Map() }]));
    const count = (u: string) => Math.max(1, Math.round(BUDGET / unitCost(u)));
    for (const [a, b] of pairs) {
      for (let i = 0; i < N; i++) {
        const [l, r] = i % 2 === 1 ? [b, a] : [a, b];
        const res = fight(5000 + i * 7919, side(factionOf(l), [{ unit: l, count: count(l) }]), side(factionOf(r), [{ unit: r, count: count(r) }]), TERRAIN[(i >> 1) % 2]);
        const tally = (u: string, s: 0 | 1, o: string) => {
          const row = rows.get(u)!;
          const w = res.winner === s ? 1 : res.winner === 'draw' ? 0.5 : 0;
          const me = [...res.byUnit.values()].find(x => x.side === s)!;
          const add = (t: Tally) => { t.games++; t.wins += w; };
          const neutral = factionOf(u) === 'neutral' || factionOf(o) === 'neutral';
          const mirror = factionOf(u) === factionOf(o);
          if (mirror) { add(row.own); return; }
          if (neutral) add(row.guard); else add(row.all);
          if (!neutral && tierOf(u) === tierOf(o)) add(row.tier);
          if (neutral || tierOf(u) === tierOf(o)) {
            row.games++; row.surv += me.end / me.start;
            row.dealt += res.lost[1 - s]; row.lost += res.lost[s];
            if (!row.vs.has(o)) row.vs.set(o, t0());
            add(row.vs.get(o)!);
          }
        };
        tally(l, 0, r);
        tally(r, 1, l);
      }
    }
    const rate = (t: Tally) => (t.games ? pct(t.wins / t.games) : '    -');
    const lines = [`DUELS (one stack each, ${BUDGET} coin a side, ${N} seeds per pairing, half open field / half forest edge; draws count half)`,
      'tier  = win% against the units of the other faction with the same tier',
      'all   = win% against every unit of the other faction at equal cost (cost efficiency across tiers)',
      'own   = win% against the other units of its own faction at equal cost (is it worth buying over its stablemates?)',
      'guard = win% against neutral guards within one tier;  surv / eff over same-tier and guard duels (eff = enemy cost destroyed / own cost lost)',
      'unit                     T   tier   all   own  guard   surv    eff   same-tier and guard opponents (win%)'];
    const order = [...ids].sort((a, b) => factionOf(a).localeCompare(factionOf(b)) || tierOf(a) - tierOf(b));
    const sum: Record<string, Tally> = {};
    for (const u of order) {
      const r = rows.get(u)!;
      const f = factionOf(u);
      sum[f] ??= t0();
      sum[f].games += r.all.games; sum[f].wins += r.all.wins;
      const vs = [...r.vs.entries()].map(([o, t]) => `${nameOf(o)} ${Math.round(100 * t.wins / t.games)}`).join(', ');
      lines.push(`${nameOf(u).padEnd(24)} ${tierOf(u)} ${rate(r.tier)} ${rate(r.all)} ${rate(r.own)} ${rate(r.guard)} ${pct(r.surv / Math.max(1, r.games))} ${num(r.dealt / Math.max(1, r.lost))}   ${vs}`);
    }
    lines.push('faction average "all": ' + Object.entries(sum).filter(([f]) => f !== 'neutral').map(([f, t]) => `${f} ${rate(t).trim()}`).join(', '));
    console.log(lines.join('\n'));
  }, 600000);

  it('mixed armies: role versus stats', () => {
    const M = Number(process.env.UNITS_MIXED ?? 300);
    const pool = (f: string) => ids.filter(u => factionOf(u) === f);
    type Row = { games: number; surv: number; pull: number; focus: number };
    const rows = new Map<string, Row>(ids.map(u => [u, { games: 0, surv: 0, pull: 0, focus: 0 }]));
    const wins = { french: 0, haudenosaunee: 0, draw: 0 };
    let seed = 77;
    const rnd = (n: number) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >>> 16) % n; };
    for (let g = 0; g < M; g++) {
      const pick = (f: string) => {
        const p = pool(f).slice();
        const out: string[] = [];
        while (out.length < 4) out.push(p.splice(rnd(p.length), 1)[0]);
        return out.sort((a, b) => tierOf(a) - tierOf(b)).map(u => ({ unit: u, count: WEEKS * GROWTH[u] }));
      };
      const flip = g % 2 === 1;
      const fr = side('french', pick('french')), hd = side('haudenosaunee', pick('haudenosaunee'));
      const res = fight(9000 + g * 31, flip ? hd : fr, flip ? fr : hd, TERRAIN[(g >> 1) % 2]);
      const w = res.winner === 'draw' ? 'draw' : (res.winner === 0) !== flip ? 'french' : 'haudenosaunee';
      wins[w]++;
      const stacks = [...res.byUnit.entries()];
      const sideKills = [0, 0];
      for (const [, x] of stacks) sideKills[x.side] += x.kills;
      for (const [id, x] of stacks) {
        const army = (x.side === 0) !== flip ? fr.army : hd.army;
        const unit = army[Number(id.split('-')[1])].unit;
        const row = rows.get(unit)!;
        const costShare = (x.start * unitCost(unit)) / res.startCost[x.side];
        row.games++;
        row.surv += x.end / x.start;
        row.pull += sideKills[x.side] > 0 ? (x.kills / sideKills[x.side]) / costShare : 1;
        row.focus += res.lost[x.side] > 0 ? (x.lostCost / res.lost[x.side]) / costShare : 1;
      }
    }
    const lines = [`MIXED ARMIES (${M} battles, 4 random units a side, ${WEEKS} weeks of town growth each): wins ${JSON.stringify(wins)}`,
      'pull  = its share of the enemy cost its side destroyed / its share of the cost of its side (1 = pulls its weight per coin)',
      'focus = its share of the losses of its side / its share of the cost of its side (above 1 = the enemy goes for it)',
      'unit                     tier games  surv   pull  focus  verdict'];
    for (const u of ids) {
      const r = rows.get(u)!;
      if (!r.games) continue;
      const surv = r.surv / r.games, pull = r.pull / r.games, focus = r.focus / r.games;
      const verdict = pull < 0.6 ? 'weak for its cost' : pull > 1.6 ? 'strong for its cost' : surv < 0.2 && focus > 1.15 ? 'role: focused' : '';
      lines.push(`${nameOf(u).padEnd(24)} ${String(tierOf(u)).padStart(4)} ${String(r.games).padStart(5)} ${pct(surv)} ${num(pull)} ${num(focus)}  ${verdict}`);
    }
    console.log(lines.join('\n'));
  }, 600000);

  it('map guards against early armies', () => {
    const wj = worldJson as unknown as { objects: { type: string; name: string; army?: { unit: string; count: number }[]; tile: number[] }[]; };
    const guards = wj.objects.filter(o => o.type === 'guard');
    const attackers = [
      ...DEFAULT_FACTIONS.map(f => ({ label: `${f} start`, faction: f, army: FACTIONS[f].startArmy })),
      { label: 'french hired', faction: 'french', army: [{ unit: 'U-FR-01', count: 8 }, { unit: 'U-FR-02', count: 4 }] },
      { label: 'haudenosaunee hired', faction: 'haudenosaunee', army: [{ unit: 'U-HD-01', count: 8 }, { unit: 'U-HD-02', count: 4 }] },
    ];
    const G = Math.max(8, Math.round(N / 2));
    const lines = [`MAP GUARDS (${G} seeds each; attacker win% and attacker cost lost / its army cost)`,
      'guard (tile, cost)'.padEnd(44) + attackers.map(a => a.label.padStart(22)).join('')];
    for (const g of guards) {
      const cost = g.army!.reduce((n, a) => n + a.count * unitCost(a.unit), 0);
      const cells = attackers.map(a => {
        let wins = 0, lost = 0, total = 0;
        for (let i = 0; i < G; i++) {
          const res = fight(300 + i * 13, { faction: a.faction, name: a.label, hero: HERO, army: a.army },
            { faction: 'neutral', name: g.name, hero: { ...HERO, attack: 0, defense: 0, command: 3 }, army: g.army! }, TERRAIN[i % 2]);
          if (res.winner === 0) wins++;
          lost += res.lost[0]; total += res.startCost[0];
        }
        return `${pct(wins / G)} / ${pct(lost / total)}`.padStart(22);
      });
      lines.push(`${g.name} (${g.tile.join(',')}, ${cost})`.padEnd(44) + cells.join(''));
    }
    console.log(lines.join('\n'));
  }, 600000);

  it('standard battle (as tests/balance.test.ts)', () => {
    const S = Number(process.env.UNITS_STD ?? 200);
    const wins: Record<string, number> = { french: 0, haudenosaunee: 0, draw: 0 };
    const seat = { left: 0, right: 0 };
    const surv: Record<string, number> = {};
    let rounds = 0;
    for (let i = 0; i < S; i++) {
      const flip = i % 2 === 1;
      const st = createBattle('forest-edge', 1000 + i, flip ? 'haudenosaunee' : 'french', flip ? 'french' : 'haudenosaunee');
      begin(st);
      for (let n = 0; n < 3000 && st.winner === null; n++) {
        const ab = chooseAbility(st);
        if (ab) act(st, ab);
        act(st, chooseAction(st));
      }
      rounds += st.round;
      wins[st.winner === 'draw' || st.winner === null ? 'draw' : st.sides[st.winner].faction]++;
      if (typeof st.winner === 'number') seat[st.winner === 0 ? 'left' : 'right']++;
      for (const s of alive(st)) surv[unitOf(s).name] = (surv[unitOf(s).name] ?? 0) + s.count / s.startCount;
    }
    const units = [...new Set(createBattle('forest-edge', 1).stacks.map(s => unitOf(s).name))];
    console.log(`STANDARD BATTLE (${S}): wins ${JSON.stringify(wins)}, by seat ${JSON.stringify(seat)}, avg rounds ${(rounds / S).toFixed(1)}\nsurviving share: ` +
      units.map(u => `${u} ${((surv[u] ?? 0) / S).toFixed(2)}`).join(', '));
  }, 600000);
});
