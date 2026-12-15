// Battlefields: the woods and rocks of each fight, laid out from its seed, and the river at a ford. Woods and rocks
// are matched column for column on the two sides (in different rows), so the ground favours no one.

import { type Hex, COLS, ROWS, allHexes, key, neighbors } from './hex';
import { nextRandom } from './rng';

export interface Field { background: string; woods: string[]; rocks: string[]; deep?: string[]; shallows?: string[] }

/** How much stands on each painting: pairs of woods and rocks, and the rows and columns left clear of them. */
const PLANS: Record<string, { woods: [number, number]; rocks: [number, number]; from: number; to: number }> = {
  'B-01': { woods: [4, 7], rocks: [1, 2], from: 0, to: 4 }, // the forest edge: fairly open
  'B-02': { woods: [2, 4], rocks: [0, 1], from: 0, to: 3 }, // the banks of the ford
  'B-03': { woods: [5, 9], rocks: [1, 2], from: 0, to: 4 }, // a clearing in deep woods
};
/** The river on the ford painting (B-02): deep above and below, shallow enough to wade between. */
export const RIVER = {
  deep: ['4,0', '5,0', '4,1', '5,1', '4,6', '5,6', '6,6'],
  shallows: ['5,2', '6,2', '5,3', '6,3', '5,4', '6,4', '4,5', '5,5', '6,5'],
};
export const hasPlan = (background: string) => background in PLANS;

/** Lay out a battlefield. In winter the river is frozen right across, and as good as open ground. */
export function layField(background: string, seed: number, winter = false): Field {
  const plan = PLANS[background];
  const rng = { rng: (Math.imul(seed, 2654435761) ^ 0x5bd1e995) | 0 };
  const int = (lo: number, hi: number) => lo + Math.floor(nextRandom(rng) * (hi - lo + 1));
  const river = background === 'B-02' ? RIVER : null; // where its water is: nothing grows there in any season
  const wet = new Set(river ? [...river.deep, ...river.shallows] : []);
  for (let attempt = 0; ; attempt++) {
    const woods = new Set<string>(), rocks = new Set<string>();
    const free = (h: Hex) => h.col >= 0 && h.col < COLS && h.row >= 0 && h.row < ROWS && !wet.has(key(h)) && !woods.has(key(h)) && !rocks.has(key(h));
    /** One thing on the west side and its match on the east: the same distance in, a row of its own. */
    const pair = (into: Set<string>, col: number, row: number) => {
      const w = { col, row };
      const rows = Array.from({ length: ROWS }, (_, r) => ({ col: COLS - 1 - col, row: r })).filter(free);
      if (!free(w) || !rows.length) return false;
      into.add(key(w));
      into.add(key(rows[int(0, rows.length - 1)]));
      return true;
    };
    // rocks stand out in the field, never where the armies form up
    for (let n = int(...plan.rocks), tries = 0; n > 0 && tries < 20; tries++) if (pair(rocks, int(2, plan.to), int(0, ROWS - 1))) n--;
    // woods come in clumps: half the time next to the last ones
    let last: Hex | null = null;
    for (let n = int(...plan.woods), tries = 0; n > 0 && tries < 60; tries++) {
      const by: Hex[] = last && nextRandom(rng) < 0.5 ? neighbors(last).filter(h => h.col >= plan.from && h.col <= plan.to) : [];
      const h: Hex = by.length ? by[int(0, by.length - 1)] : { col: int(plan.from, plan.to), row: int(0, ROWS - 1) };
      if (pair(woods, h.col, h.row)) { last = h; n--; }
    }
    const field: Field = { background, woods: [...woods], rocks: [...rocks] };
    if (river && !winter) { field.deep = [...river.deep]; field.shallows = [...river.shallows]; }
    // guns can't enter woods: there must be a way across for them, and no pocket of ground cut off for anyone
    if (attempt > 40 || (crosses(field, true) && crosses(field, false) === COLS * ROWS - rocks.size - (field.deep?.length ?? 0))) return field;
  }
}

/** Hexes joined to the west edge's middle: with `guns`, whether a gun can get from there to the east edge (as 1 or 0). */
function crosses(f: Field, guns: boolean): number {
  const shut = new Set([...f.rocks, ...(f.deep ?? []), ...(guns ? f.woods : [])]);
  const start = allHexes().filter(h => h.col <= 1 && !shut.has(key(h)));
  if (!start.length) return 0;
  const seen = new Set([key(start[0])]);
  const open = [start[0]];
  for (const h of open) for (const n of neighbors(h)) if (!shut.has(key(n)) && !seen.has(key(n))) { seen.add(key(n)); open.push(n); }
  return guns ? Number(open.some(h => h.col >= COLS - 2)) : seen.size;
}
