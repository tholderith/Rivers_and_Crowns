// How a hero moves on the map: which of the five drawn views to show for a direction (the others are mirrored), and
// which frame of the stride, from the ground covered. Riders gallop, parties on foot walk; both are the same kind of
// sheet. Pure: no Pixi. The sheets come from tools/ride_pack.py and tools/foot_pack.py.

import RIDES from '../data/ride.json';
import WALKS from '../data/walk.json';
import { TILE, type Tile } from '../sim/world';

export type View = 'e' | 'se' | 'ne' | 's' | 'n';
export interface Facing { view: View; dir: 1 | -1 } // dir -1: mirrored, facing left
/** A hero's sheet: the size of a cell, where the ground under the hero is in it, how tall the standing figure is
 * (px), and the row of each view. Column 0 is the standing picture, 1 to 6 the stride. */
export interface Sheet { w: number; h: number; ax: number; ay: number; figure: number; views: Record<View, number> }

export const FRAMES = 6;
/** How tall the standing figure is drawn and how far one stride goes (game px), the time per tile straight on (longer
 * on the diagonal, which is further), and the frames in which feet land. */
export interface Gait { tall: number; stride: number; ms: number; landing: number[] }
/** One stride of a gallop: the front pair lands, then the hind pair. */
export const GALLOP: Gait = { tall: TILE * 1.62, stride: TILE * 2.3, ms: 195, landing: [1, 4] };
/** Two steps of a brisk walk. */
export const WALK: Gait = { tall: TILE * 1.42, stride: TILE * 1.75, ms: 235, landing: [0, 3] };

/** A hero's sheet and gait, if it has been drawn. */
export function moverOf(heroId: string): { sheet: Sheet; gait: Gait; file: string } | undefined {
  const ride = (RIDES as Record<string, Sheet>)[heroId], walk = (WALKS as Record<string, Sheet>)[heroId];
  if (ride) return { sheet: ride, gait: GALLOP, file: `heroes/${heroId}-ride` };
  return walk && { sheet: walk, gait: WALK, file: `heroes/${heroId}-walk` };
}

/** The view of a hero going from one tile to the next. Straight up or down it keeps the side it faced (`was`). */
export function facing(from: Tile, to: Tile, was: 1 | -1 = 1): Facing {
  const dx = Math.sign(to[0] - from[0]), dy = Math.sign(to[1] - from[1]);
  return { view: !dx ? (dy < 0 ? 'n' : 's') : dy < 0 ? 'ne' : dy > 0 ? 'se' : 'e', dir: dx < 0 ? -1 : dx > 0 ? 1 : was };
}

/** The frame of the stride (0 to 5) after covering this much ground. */
export const strideFrame = (gait: Gait, covered: number): number => Math.floor((covered / gait.stride) * FRAMES) % FRAMES;
