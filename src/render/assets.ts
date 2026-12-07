// Every texture the battle needs, loaded once up front.
import { Assets, type Texture } from 'pixi.js';
import { UNITS } from '../sim/battle';
import { FACTIONS } from '../data/factions';

export const asset = (p: string): string => `${import.meta.env.BASE_URL}assets/${p}`;
const sprite = (card: string, n: number): string => asset(`sprites/${card}/${card}-${String(n).padStart(2, '0')}.webp`);

export const PROPS = {
  maples: sprite('B-06', 1),
  pines: sprite('B-06', 2),
  thicket: sprite('B-06', 3),
  boulder: sprite('B-06', 4),
  boulders: sprite('B-06', 5),
  fence: sprite('B-06', 7),
  puff: sprite('B-09', 1),
  smokeBank: sprite('B-09', 2),
  cannonBlast: sprite('B-09', 3),
  flash: sprite('B-09', 5),
  dust: sprite('B-09', 6),
  dirt: sprite('B-09', 7),
  iconCover: sprite('I-05', 7),
  iconWavering: sprite('I-05', 9),
  iconRallied: sprite('I-05', 10),
  iconUnloaded: sprite('I-05', 11),
  iconDefend: sprite('I-05', 1),
} as const;

/** Town walls are drawn as one sprite per hex row of wall column 8 (art/incoming/siege-walls/v5/tools/make_walls_v5.py).
 * The walls follow the attackers' (west) edges of the column-8 hexes, so defenders in those hexes stand behind them.
 * Every slice is a 160 x 192 px canvas whose left edge sits WALL_SLICE.dx px from the wall line (between the
 * column's even and odd row centres) and whose top sits WALL_SLICE.dy px above the row centre; the slices join into
 * one continuous structure. */
export const WALL_SLICE = { w: 160, dx: -100, dy: -132 };
const wallSlice = (kind: string, row: number): string => asset(`sprites/B-10/${kind}-r${row}.webp`);
const rowsOf = (kind: string, rows: number[]): Record<number, string> => Object.fromEntries(rows.map(r => [r, wallSlice(kind, r)]));
const ALL_ROWS = [0, 1, 2, 3, 4, 5, 6];
/** Faction -> wall level -> row -> slice url (walls 2 has a gate/entrance slice in row 3). */
export const SIEGE_WALLS: Record<string, Record<number, Record<number, string>>> = Object.fromEntries(
  Object.entries(FACTIONS).filter(([, f]) => f.walls).map(([id, f]) => [id, { 1: rowsOf(`${f.walls}1`, [1, 3, 5]), 2: rowsOf(`${f.walls}2`, ALL_ROWS) }]));
/** The wall art of a faction; one without its own (walls: "" in factions.json) uses the first faction's. */
export const siegeWallsOf = (faction: string) => SIEGE_WALLS[faction] ?? SIEGE_WALLS[Object.keys(SIEGE_WALLS)[0]];

export type Pose = 'ready' | 'attack' | 'reload' | 'defeated';
export const poseUrl = (unit: string, pose: Pose): string => sprite(unit, UNITS[unit].poses[pose]);

export async function loadBattleTextures(background: string): Promise<Record<string, Texture>> {
  const urls: string[] = [asset(`scenes/${background}.webp`), ...Object.values(PROPS)];
  for (const w of Object.values(SIEGE_WALLS)) for (const lvl of Object.values(w)) urls.push(...Object.values(lvl));
  for (const id of Object.keys(UNITS)) for (const p of ['ready', 'attack', 'reload', 'defeated'] as Pose[]) urls.push(poseUrl(id, p));
  const loaded = await Assets.load(urls);
  return loaded as Record<string, Texture>;
}
