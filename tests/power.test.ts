// Army-strength calibration: how well does a metric's ratio predict who wins a battle?
// Run with:  POWER=1 npx vitest run tests/power.test.ts --reporter=verbose
// Options:   POWER_N=<random army pairs, default 400>  POWER_SEEDS=<battle seeds per pair, default 2>
//            POWER_SEED=<army generator seed, default 12345>  POWER_DUMP=<file> also writes the fought pairs as
//            JSON, for fitting a metric offline
//
// Random army pairs (French, Haudenosaunee and neutral stacks; counts from the towns' weekly growth
// and guard-sized neutrals) are fought out by the battle AI. Every pair is fought from both sides, so
// "win" is the left army's share of wins (0, 0.5 or 1 per seed) and deployment side does not matter.
// For each candidate metric: accuracy (the stronger side by the metric is the one that wins), then a
// logistic fit P(win) = 1 / (1 + exp(-slope x ln ratio)) and the ratios at which the stronger side
// wins 60/70/75/80/90% of the time (used to set the AI thresholds). A ratio of 1.0 is an even fight
// by construction of the symmetrical fit; "bias" reports the French vs Haudenosaunee residual (the
// mean predicted minus actual win share of French armies in French-vs-Haudenosaunee pairs; 0 = fair).
import { writeFileSync } from 'node:fs';
import { describe, it, expect } from 'vitest';
import { act, begin, createCustomBattle, battleInfo, UNITS, type ArmySetup } from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { armyPower } from '../src/sim/world';

type Army = { unit: string; count: number }[];
const HERO = { name: 'x', portrait: 'x', attack: 0, defense: 0, command: 3 };
const FOREST = battleInfo('forest-edge');
const TERRAIN = [{ woods: [] as string[], rocks: [] as string[] }, { woods: FOREST.woods, rocks: FOREST.rocks }];

const GROWTH: Record<string, number> = {
  'U-FR-01': 12, 'U-FR-02': 6, 'U-FR-03': 5, 'U-FR-04': 2, 'U-FR-05': 1, 'U-FR-06': 3, 'U-FR-07': 4,
  'U-HD-01': 9, 'U-HD-02': 8, 'U-HD-03': 5, 'U-HD-04': 4, 'U-HD-05': 2, 'U-HD-06': 3, 'U-HD-07': 4,
  'U-NE-01': 8, 'U-NE-02': 2, 'U-NE-03': 6, 'U-NE-04': 3, 'U-NE-05': 5,
};
const byFaction = (f: string) => Object.keys(UNITS).filter(u => UNITS[u].faction === f);

/** A small deterministic generator. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

function randomArmy(r: () => number, faction: string): Army {
  const pool = byFaction(faction);
  const n = 2 + Math.floor(r() * 4);
  const picked = [...pool].sort(() => r() - 0.5).slice(0, Math.min(n, pool.length));
  const weeks = 1 + r() * 4; // 1 to 5 weeks of growth, or a guard-sized stack
  return picked.map(unit => ({ unit, count: Math.max(1, Math.round(GROWTH[unit] * weeks * (0.6 + r() * 0.6))) }));
}

function fightOut(seed: number, left: Army, lf: string, right: Army, rf: string, terrain: { woods: string[]; rocks: string[] }): 0 | 1 | 0.5 {
  const side = (faction: string, army: Army): ArmySetup => ({ faction, name: faction, hero: HERO, army });
  const st = createCustomBattle('p', seed, side(lf, left), side(rf, right), 'B-01', terrain.woods, terrain.rocks);
  begin(st);
  for (let n = 0; n < 3000 && st.winner === null; n++) { const ab = chooseAbility(st); if (ab) act(st, ab); act(st, chooseAction(st)); }
  return st.winner === null ? 0.5 : st.winner === 0 ? 1 : 0;
}

// ------------------------------------------------------------------ candidate metrics

type U = typeof UNITS[string];
const avg = (u: U) => (u.dmg[0] + u.dmg[1]) / 2;
type Metric = (a: Army) => number;
const sum = (a: Army, f: (u: U, n: number) => number) => a.reduce((t, s) => t + f(UNITS[s.unit], s.count), 0);

const threatAi = (u: U) => avg(u) * (1 + 0.05 * (u.attack - 5)) * (u.traits.includes('grapeshot') ? 1.3 : 1);
const METRICS: Record<string, Metric> = {
  'old: sum n*hp*dmg': a => sum(a, (u, n) => n * u.hp * avg(u)),
  'linear figure value': a => sum(a, (u, n) => n * Math.sqrt(u.hp * threatAi(u)) * (u.range > 0 ? 1.2 : 1)),
  'lanchester (sum n*sqrt(hp*threat))^2': a => sum(a, (u, n) => n * Math.sqrt(u.hp * threatAi(u)) * (u.range > 0 ? 1.2 : 1)) ** 2,
  'lanchester, plain (no atk/range)': a => sum(a, (u, n) => n * Math.sqrt(u.hp * avg(u))) ** 2,
};
// family: figure = sqrt(hp x (1+d(def-5)) x dmg x (1+k(atk-5)) x grapeshot) x shooter ; metric = (sum n x figure)^p
const family = (k: number, d: number, shoot: number, p: number): Metric => a =>
  sum(a, (u, n) => n * Math.sqrt(u.hp * (1 + d * (u.defense - 5)) * avg(u) * (1 + k * (u.attack - 5)) * (u.traits.includes('grapeshot') ? 1.3 : 1)) * (u.range > 0 ? shoot : 1)) ** p;
for (const [k, d, shoot, p] of [[0.05, 0.03, 1.2, 2], [0.05, 0.05, 1.2, 2], [0.05, 0.08, 1.2, 2], [0.08, 0.05, 1.2, 2], [0.05, 0.05, 1.0, 2], [0.05, 0.05, 1.4, 2], [0.05, 0.05, 1.2, 1.5], [0.05, 0.05, 1.2, 1]] as const) {
  METRICS[`fig k=${k} d=${d} shoot=${shoot} p=${p}`] = family(k, d, shoot, p);
}
if (process.env.POWER_FAMILY) { // POWER_FAMILY=k,d,shoot,p adds a custom candidate
  const [k, d, s, p] = process.env.POWER_FAMILY.split(',').map(Number);
  METRICS[`custom k=${k} d=${d} shoot=${s} p=${p}`] = family(k, d, s, p);
}

describe.skipIf(!process.env.POWER)('army power calibration', () => {
  it('which metric predicts battles', () => {
    const N = Number(process.env.POWER_N ?? 400), SEEDS = Number(process.env.POWER_SEEDS ?? 2);
    const r = rng(Number(process.env.POWER_SEED ?? 12345));
    const factions = ['french', 'haudenosaunee', 'neutral'];
    const games: { left: Army; right: Army; win: number; lf: string; rf: string }[] = [];
    for (let i = 0; i < N; i++) {
      const lf = factions[Math.floor(r() * 3)], rf = factions[Math.floor(r() * 3)];
      if (lf === 'neutral' && rf === 'neutral') { i--; continue; }
      const left = randomArmy(r, lf), right = randomArmy(r, rf);
      let w = 0;
      for (let s = 0; s < SEEDS; s++) {
        const t = TERRAIN[(i + s) % 2];
        w += fightOut(900 + i * 31 + s, left, lf, right, rf, t) + (1 - fightOut(900 + i * 31 + s, right, rf, left, lf, t));
      }
      games.push({ left, right, win: w / (2 * SEEDS), lf, rf });
    }
    if (process.env.POWER_DUMP) writeFileSync(process.env.POWER_DUMP, JSON.stringify(games));
    const decisive = games.filter(g => g.win !== 0.5);
    const lines = [`${games.length} army pairs, ${SEEDS} seeds x 2 sides each; ${decisive.length} with a clear favourite`,
      'metric                                   accuracy  slope  bias(FR v HD)  ratio for 60%/70%/75%/80%/90% win'];
    const report = (name: string, m: Metric) => {
      const xs = games.map(g => Math.log(m(g.left) / m(g.right))), ys = games.map(g => g.win);
      const acc = decisive.filter(g => (g.win > 0.5) === (m(g.left) > m(g.right))).length / decisive.length;
      let b = 1;
      for (let it = 0; it < 100; it++) { let g = 0, h = 1e-9; xs.forEach((x, i) => { const p = 1 / (1 + Math.exp(-b * x)); g += (ys[i] - p) * x; h += p * (1 - p) * x * x; }); b += g / h; }
      const at = (p: number) => Math.exp(Math.log(p / (1 - p)) / b).toFixed(2);
      const fh = games.map((g, i) => ({ g, x: xs[i], sign: 1 })).filter(e => (e.g.lf === 'french' && e.g.rf === 'haudenosaunee') || (e.g.lf === 'haudenosaunee' && e.g.rf === 'french'));
      const bias = fh.reduce((t, e) => { const frShare = e.g.lf === 'french' ? e.g.win : 1 - e.g.win; const frPred = 1 / (1 + Math.exp(-b * (e.g.lf === 'french' ? e.x : -e.x))); return t + frPred - frShare; }, 0) / Math.max(1, fh.length);
      lines.push(`${name.padEnd(40)} ${(acc * 100).toFixed(1).padStart(6)}%  ${b.toFixed(2)}  ${bias.toFixed(3).padStart(8)}      ${[0.6, 0.7, 0.75, 0.8, 0.9].map(at).join(' / ')}`);
    };
    for (const [name, m] of Object.entries(METRICS)) report(name, m);
    report('SHIPPED armyPower', a => armyPower(a.map(s => ({ ...s })) as never));
    console.log(lines.join('\n'));
    expect(games.length).toBe(N);
  }, 3600000);
});
