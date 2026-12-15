import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createWorld, scenarioOf, encounterArmies, encounterBattle, endTurn, heroById, resolveBattle, type WorldState } from '../src/sim/world';
import { type AiProfile, type Difficulty, AI_PROFILES, DIFFICULTIES, aiTurn as playAiTurn, newWorld } from '../src/sim/mapAi';
import { act, begin } from '../src/sim/battle';
import { DEFAULT_FACTIONS, FACTIONS, FACTION_IDS, factionName } from '../src/data/factions';
import { chooseAbility, chooseAction } from '../src/sim/ai';

function fightOut(world: WorldState, seed: number) {
  const d = encounterArmies(world);
  if (!d.army.some(a => a.count > 0)) { // nobody home: walk in unopposed, as in the game
    resolveBattle(world, true, heroById(world, d.attacker)!.hero.army.map(a => a.count), []);
    return;
  }
  const st = encounterBattle(world, 't', seed); // the game's own setup: battlefield, town command, walls
  begin(st);
  for (let n = 0; n < 3000 && st.winner === null; n++) { const ab = chooseAbility(st); if (ab) act(st, ab); act(st, chooseAction(st)); }
  resolveBattle(world, st.winner === 0, st.stacks.filter(s => s.side === 0).map(s => s.count), st.stacks.filter(s => s.side === 1).map(s => s.count));
}

/** One AI turn for the current player (the game's own loop), battles fought out by the battle AI. */
export function aiTurn(w: WorldState, nextSeed: () => number) {
  return playAiTurn(w, { fight: () => fightOut(w, nextSeed()) });
}

/** The factions of the west and east starts from the environment (FACTIONS=french,haudenosaunee), default the usual pair. */
function envFactions(): [string, string] {
  const v = process.env.FACTIONS;
  if (!v) return [...DEFAULT_FACTIONS];
  const f = v.split(',').map(s => s.trim());
  if (f.length !== 2 || f.some(x => !FACTION_IDS.includes(x))) throw new Error(`FACTIONS must be two of ${FACTION_IDS.join(', ')}, comma separated`);
  return [f[0], f[1]];
}

/** A player's difficulty from the environment (DIFF0 for the west start, DIFF for the east), or undefined. */
function envDifficulty(name: string): Difficulty | undefined {
  const v = process.env[name];
  if (!v) return undefined;
  if (!DIFFICULTIES.includes(v as Difficulty)) throw new Error(`${name} must be one of ${DIFFICULTIES.join(', ')}`);
  return v as Difficulty;
}

const median = (a: number[]) => [...a].sort((x, y) => x - y)[Math.floor(a.length / 2)] ?? 0;

describe.skipIf(!process.env.CAMPAIGN)('campaign', () => {
  it('AI vs AI campaigns finish', async () => {
    const d0 = envDifficulty('DIFF0'), d1 = envDifficulty('DIFF');
    // tuning aid: TUNE='{"hard":{"attackRatio":1.25}}' overrides profile fields for this run only
    const tune = JSON.parse(process.env.TUNE ?? '{}') as Partial<Record<Difficulty, Partial<AiProfile>>>;
    for (const d of DIFFICULTIES) Object.assign(AI_PROFILES[d], tune[d]);
    // boat tuning aid: BOATS='{"wabanaki":{"water":14}}' overrides faction boat fields for this run only
    for (const [f, b] of Object.entries(JSON.parse(process.env.BOATS ?? '{}') as Record<string, object>)) Object.assign(FACTIONS[f].boat, b);
    // movement tuning aid: MOVE='{"wabanaki":{"ford":30}}' overrides faction move costs for this run only
    for (const [f, m] of Object.entries(JSON.parse(process.env.MOVE ?? '{}') as Record<string, object>)) Object.assign(FACTIONS[f].move, m);
    // faction tuning aid: FAC='{"wabanaki":{"campGrowth":{"per":0.05,"max":0.25}}}' overrides top-level faction fields for this run only
    for (const [f, v] of Object.entries(JSON.parse(process.env.FAC ?? '{}') as Record<string, object>)) Object.assign(FACTIONS[f], v);
    // unset: the plain createWorld game, exactly as before difficulty existed
    const factions = envFactions();
    const scen = process.env.SCENARIO; // a scenario id (scenarios.json), default the basin
    // scenario tuning aid: SCEN='{"routeDays":6}' overrides the scenario's fields for this run only
    Object.assign(scenarioOf(scen), JSON.parse(process.env.SCEN ?? '{}'));
    const options = { shuffle: !!process.env.FRESH, winter: process.env.WINTER !== '0' }; // FRESH=1: a fresh layout each game; WINTER=0: autumn only
    const make = (seed: number) => (d0 || d1 ? newWorld(seed, [d0 ?? 'normal', d1 ?? 'normal'], factions, scen, options) : createWorld(seed, undefined, factions, scen, options));
    const turnMs: number[] = [];
    const rows: { winner: number | null; how: string | null; day: number; xp: number; heroes: number }[] = [];
    for (let g = 0; g < Number(process.env.GAMES ?? 10); g++) {
      const w = make(g + 1);
      let seed = g * 100;
      for (let turn = 0; turn < 400 && w.winner === null; turn++) {
        const t0 = performance.now();
        await aiTurn(w, () => seed++);
        turnMs.push(performance.now() - t0);
        endTurn(w);
      }
      rows.push({ winner: w.winner, how: w.winReason, day: w.day, xp: w.players.reduce((n, p) => n + p.heroes.reduce((m, h) => m + h.xp, 0), 0), heroes: w.players.reduce((n, p) => n + p.heroes.length, 0) });
    }
    const done = rows.filter(r => r.winner !== null);
    const count = (f: (r: typeof rows[number]) => boolean) => rows.filter(f).length;
    const report = [
      `scenario: ${scen ?? 'basin'}; AI turn time: median ${median(turnMs).toFixed(0)} ms, slowest ${Math.max(...turnMs).toFixed(0)} ms`,
      `difficulty: ${factionName(factions[0])} ${d0 ?? 'normal'}, ${factionName(factions[1])} ${d1 ?? 'normal'}${process.env.TUNE ? ` (tuned: ${process.env.TUNE})` : ''}`,
      ...rows.map((r, i) => `game ${i + 1}: ${r.winner === null ? 'none' : factions[r.winner]} (${r.how ?? '-'}) day ${r.day}, xp on the map ${r.xp}, heroes left ${r.heroes}`),
      `finished ${done.length}/${rows.length}; ${factionName(factions[0])} ${count(r => r.winner === 0)}, ${factionName(factions[1])} ${count(r => r.winner === 1)}, stalemates ${count(r => r.winner === null)}`,
      `by town ${count(r => r.how === 'town')}, by routes ${count(r => r.how === 'routes')}, elimination ${count(r => r.how === 'elimination')}`,
      `average length of finished games: ${(done.reduce((n, r) => n + r.day, 0) / Math.max(1, done.length)).toFixed(1)} days`,
    ].join('\n');
    console.log(report);
    if (process.env.OUT) writeFileSync(process.env.OUT, report + '\n'); // vitest may swallow console output when piped
    expect(done.length).toBeGreaterThan(0);
    expect(rows.some(r => r.xp > 0)).toBe(true);
  }, 3600000);
});
