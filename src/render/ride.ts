// How a rider moves on the map: which of the five drawn views to show for a direction (the others are mirrored),
// and which frame of the gallop, from the ground covered. Pure: no Pixi. The sheets come from tools/ride_pack.py.

import RIDES from '../data/ride.json';
import { TILE, type Tile } from '../sim/world';

export type View = 'e' | 'se' | 'ne' | 's' | 'n';
export interface Facing { view: View; dir: 1 | -1 } // dir -1: mirrored, facing left
/** A rider's sheet: the size of a cell, where the ground under the horse is in it, how tall the standing figure is
 * (px), and the row of each view. Column 0 is the standing picture, 1 to 6 the gallop. */
export interface Ride { w: number; h: number; ax: number; ay: number; figure: number; views: Record<View, number> }
export const rideOf = (heroId: string): Ride | undefined => (RIDES as Record<string, Ride>)[heroId];

export const GALLOP = 6;
/** How tall a standing rider is drawn, and how far the horse gets in one stride (game px). */
export const RIDER_H = TILE * 1.62;
export const STRIDE = TILE * 2.3;
/** A rider's pace: time per tile straight on (longer on the diagonal, which is further). */
export const RIDE_MS = 195;
/** The frames in which feet land: the front pair, then the hind pair. */
export const LANDING = [1, 4];

/** The view of a horse going from one tile to the next. Straight up or down it keeps the side it faced (`was`). */
export function facing(from: Tile, to: Tile, was: 1 | -1 = 1): Facing {
  const dx = Math.sign(to[0] - from[0]), dy = Math.sign(to[1] - from[1]);
  return { view: !dx ? (dy < 0 ? 'n' : 's') : dy < 0 ? 'ne' : dy > 0 ? 'se' : 'e', dir: dx < 0 ? -1 : dx > 0 ? 1 : was };
}

/** The gallop frame (0 to 5) after covering this much ground. */
export const gallopFrame = (covered: number): number => Math.floor((covered / STRIDE) * GALLOP) % GALLOP;
