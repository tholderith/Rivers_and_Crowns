// Siege report (SIEGE=1): how much a town's walls are worth in AI-vs-AI battles.
// For random attacker/garrison pairs from town growth, fights each at walls 0, 1 and 2 and reports the attackers'
// win rate, draws, rounds, and where the defenders' melee stacks end up (inside the wall or out beyond it).
import { describe, expect, it } from 'vitest';
import { type BattleState, act, alive, begin, createCustomBattle, fortify } from '../src/sim/battle';
import { chooseAbility, chooseAction } from '../src/sim/ai';
import { BATTLEFIELDS, armyPower } from '../src/sim/world';

const ON = !!process.env.SIEGE;
const N = Number(process.env.SIEGE_N ?? 120);

const FR = ['U-FR-01', 'U-FR-02', 'U-FR-03', 'U-FR-04', 'U-FR-06'];
const HD = ['U-HD-01', 'U-HD-02', 'U-HD-03', 'U-HD-04', 'U-HD-06'];
const GROW: Record<string, number> = { 'U-FR-01': 12, 'U-FR-02': 8, 'U-FR-03': 6, 'U-FR-04': 3, 'U-FR-06': 4, 'U-HD-01': 10, 'U-HD-02': 9, 'U-HD-03': 6, 'U-HD-04': 7, 'U-HD-06': 4 };

function rng(seed: number) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function army(units: string[], weeks: number, r: () => number) {
  return units.filter(() => r() < 0.8).slice(0, 5).map(u => ({ unit: u, count: Math.max(1, Math.round(GROW[u] * weeks * (0.6 + 0.8 * r()))) }));
}

function fight(st: BattleState) {
  begin(st);
  for (let n = 0; n < 3000 && st.winner === null; n++) { const ab = chooseAbility(st); if (ab) act(st, ab); act(st, chooseAction(st)); }
  return st;
}

describe.skipIf(!ON)('siege report', () => {
  it('walls 0 / 1 / 2', () => {
    const rows: string[] = [];
    for (const [attF, defF, au, du, bg] of [['haudenosaunee', 'french', HD, FR, 'B-04'], ['french', 'haudenosaunee', FR, HD, 'B-05']] as const) {
      const res = [0, 1, 2].map(() => ({ win: 0, draw: 0, rounds: 0, out: 0, melee: 0, fights: [] as [number, boolean][] }));
      for (let i = 0; i < N; i++) {
        const r = rng(i * 7919 + 11);
        const weeks = 1 + r() * 3;
        const A = army([...au], weeks * (0.8 + r() * 1.2), r);
        const D = army([...du], weeks, r);
        const hero = { name: 'x', portrait: 'x', attack: 1, defense: 1, command: 3 };
        for (const level of [0, 1, 2]) {
          const st = createCustomBattle('s', i + 1, { faction: attF, name: 'A', hero, army: A }, { faction: defF, name: 'D', hero: { ...hero, defense: 2 }, army: D },
            bg, BATTLEFIELDS[bg].woods, BATTLEFIELDS[bg].rocks);
          fortify(st, defF, level);
          fight(st);
          const x = res[level];
          if (st.winner === 0) x.win++;
          if (st.winner === 'draw') x.draw++;
          x.rounds += st.round;
          x.fights.push([armyPower(A) / Math.max(1, armyPower(D)), st.winner === 0]);
          if (st.winner === 0) continue;
          for (const s of alive(st).filter(s => s.side === 1)) { x.melee++; if (s.hex.col < 8) x.out++; }
        }
      }
      res.forEach((x, level) => rows.push(`${attF} attack ${defF} walls ${level}: attackers win ${(100 * x.win / N).toFixed(0)}%, draws ${x.draw}, avg rounds ${(x.rounds / N).toFixed(1)}, surviving defenders outside the wall ${x.out}/${x.melee}`));
      // attackers' win rate by power ratio (attacker / garrison): how much more the walls ask for
      const B = [0, 0.8, 1.1, 1.5, 2, 3, 99];
      for (const level of [0, 1, 2]) {
        const cells = B.slice(0, -1).map((lo, k) => {
          const f = res[level].fights.filter(([q]) => q >= lo && q < B[k + 1]);
          return `${lo}-${B[k + 1] === 99 ? '' : B[k + 1]}: ${f.length ? (100 * f.filter(x => x[1]).length / f.length).toFixed(0) + '%' : '-'} (${f.length})`;
        });
        rows.push(`  walls ${level} by ratio  ${cells.join('  ')}`);
      }
    }
    console.log(rows.join('\n'));
    expect(rows.length).toBe(12);
  }, 600_000);
});
