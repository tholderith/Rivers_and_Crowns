// Every texture the battle needs, loaded once up front.
import { Assets, type Texture } from 'pixi.js';
import { UNITS } from '../sim/battle';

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

/** A siege-wall sprite: drawn `width` px wide, anchored at the midpoint of its ground line. */
export interface WallPiece { url: string; width: number; anchor: [number, number] }
const wall = (n: number, width: number, ax: number, ay: number): WallPiece => ({ url: sprite('B-10', n), width, anchor: [ax, ay] });

/** Town walls by defending faction: one piece per wall hex for each wall level, plus the open entrance
 * drawn in the gap of the upgraded walls. Widths and anchors come from art/incoming/siege-walls/tools/make_game.py. */
export const SIEGE_WALLS: Record<string, { levels: Record<number, WallPiece>; entrance: WallPiece }> = {
  french: { levels: { 1: wall(1, 125.5, 0.498, 0.85), 2: wall(2, 148.7, 0.497, 0.733) }, entrance: wall(3, 206.4, 0.499, 0.797) },
  haudenosaunee: { levels: { 1: wall(4, 153.3, 0.498, 0.768), 2: wall(5, 160.7, 0.498, 0.79) }, entrance: wall(6, 160.9, 0.497, 0.73) },
};

export type Pose = 'ready' | 'attack' | 'reload' | 'defeated';
export const poseUrl = (unit: string, pose: Pose): string => sprite(unit, UNITS[unit].poses[pose]);

export async function loadBattleTextures(background: string): Promise<Record<string, Texture>> {
  const urls: string[] = [asset(`scenes/${background}.webp`), ...Object.values(PROPS)];
  for (const w of Object.values(SIEGE_WALLS)) urls.push(...Object.values(w.levels).map(p => p.url), w.entrance.url);
  for (const id of Object.keys(UNITS)) for (const p of ['ready', 'attack', 'reload', 'defeated'] as Pose[]) urls.push(poseUrl(id, p));
  const loaded = await Assets.load(urls);
  return loaded as Record<string, Texture>;
}
