// What each faction's own command is worth: equal armies of every pairing fought out by the battle AI, once with
// the commands and once with that faction's command taken away.
// Run with:  COMMANDS=1 npx vitest run tests/commandReport.test.ts --reporter=verbose   (COMMANDS_N=<seeds, default 20>)
import { describe, it } from 'vitest';
import { act, activeStack, begin, createCustomBattle, type ArmySetup } from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { BATTLEFIELDS, armyPower } from '../src/sim/world';
import { FACTIONS, FACTION_IDS } from '../src/data/factions';

const POWER = 1500; // about a main army in week 3
/** `weeks` picks the mix: every unit's weekly growth, or only the cheaper half of the roster. */
function army(faction: string, early: boolean) {
  const all = Object.entries(FACTIONS[faction].growth).map(([unit, count]) => ({ unit, count }));
  const picked = early ? all.sort((a, b) => b.count - a.count).slice(0, 4) : all;
  const k = POWER / armyPower(picked);
  return picked.map(a => ({ unit: a.unit, count: Math.max(1, Math.round(a.count * k)) }));
}

describe.skipIf(!process.env.COMMANDS)('faction commands', () => {
  it('reports win rates with and without each command', () => {
    const N = Number(process.env.COMMANDS_N ?? 20);
    const used: Record<string, number> = {};
    const run = (a: string, b: string): number => {
      let wins = 0, n = 0;
      for (let i = 0; i < N; i++) for (const early of [true, false]) for (const flip of [false, true]) {
        const side = (f: string): ArmySetup => ({ faction: f, name: f, hero: { name: f, portrait: '', attack: 1, defense: 1, command: 5 }, army: army(f, early) });
        const field = BATTLEFIELDS[['B-01', 'B-02', 'B-03'][i % 3]];
        const st = createCustomBattle('c', 500 + i, side(flip ? b : a), side(flip ? a : b), 'B-01', field.woods, field.rocks);
        begin(st);
        for (let t = 0; t < 3000 && st.winner === null; t++) {
          const ab = chooseAbility(st);
          if (ab?.type === 'ability') { used[`${st.sides[activeStack(st)!.side].faction} ${ab.ability}`] = (used[`${st.sides[activeStack(st)!.side].faction} ${ab.ability}`] ?? 0) + 1; act(st, ab); }
          act(st, chooseAction(st));
        }
        n++;
        wins += st.winner === 'draw' || st.winner === null ? 0.5 : st.sides[st.winner].faction === a ? 1 : 0;
      }
      return wins / n;
    };
    const pct = (x: number) => `${Math.round(100 * x)}%`.padStart(5);
    const lines: string[] = [];
    for (const f of FACTION_IDS) {
      const rivals = FACTION_IDS.filter(x => x !== f);
      const command = FACTIONS[f].command;
      const withIt = rivals.map(r => run(f, r));
      FACTIONS[f].command = undefined;
      const without = rivals.map(r => run(f, r));
      FACTIONS[f].command = command;
      const avg = (v: number[]) => v.reduce((x, y) => x + y, 0) / v.length;
      lines.push(`${f.padEnd(14)} ${String(command).padEnd(10)} with ${pct(avg(withIt))}  without ${pct(avg(without))}   vs ${rivals.map((r, i) => `${r} ${pct(withIt[i])} (${pct(without[i]).trim()})`).join(', ')}`);
    }
    const battles = N * 4 * 3 * 2 * 4;
    console.log(lines.join('\n') + `\nordered over ${battles} battles: ${JSON.stringify(used)}`);
  }, 3_600_000);
});
