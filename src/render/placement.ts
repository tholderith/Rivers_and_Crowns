// Where map objects are drawn, and what ground they stand on. Pure: no Pixi, so the tests use the same
// numbers as the map view. tools/map_inplace.py mirrors this; change both together.

import { TILE, type Tile } from '../sim/world';
import MASKS from '../data/mapMask.json';
import BOUNDS from '../data/spriteBounds.json';

/** Sprite width in tiles. Towns fill their 6×4 footprint. */
export const SIZE: Record<string, number> = { town: 6.6, mine: 2.2, tower: 2.0, pickup: 1.2, guard: 1.8, hero: 1.7, village: 2.6, landing: 1.9 };

export interface Bounds { w: number; h: number; box: [number, number, number, number]; bytes?: number; water?: number[][] }
export const SPRITE_BOUNDS = BOUNDS as unknown as Record<string, Bounds>;

export interface Placement {
  x: number; y: number;             // the anchor point on the map
  anchorX: number; anchorY: number;
  scale: number;
  z: number;                        // draw order: higher draws in front
  box: { x0: number; y0: number; x1: number; y1: number }; // the visible pixels, on the map
  foot: { x: number; y: number; w: number };               // the middle of where it stands, and how wide
}

/** Where an object's sprite goes: centred on its tile (towns: on their footprint, feet at the entrance row). */
export function placeObject(o: { type: string; tile: Tile; flip?: boolean }, b: Bounds): Placement {
  let scale = (TILE * (SIZE[o.type] ?? 1.5)) / b.w;
  let x: number, y: number, ax: number, ay: number, z: number;
  if (o.type === 'town') {
    x = o.tile[0] * TILE; y = (o.tile[1] + 1) * TILE; ax = 0.5; ay = 0.95;
    z = y - TILE; // heroes at the gate draw in front
  } else {
    if (b.h * scale > TILE * 2.4) scale = (TILE * 2.4) / b.h;
    x = o.tile[0] * TILE + TILE / 2; y = o.tile[1] * TILE + TILE / 2 + TILE * 0.35; ax = 0.5; ay = 0.82;
    z = o.tile[1] * TILE + TILE / 2;
  }
  const left = x - b.w * scale * ax, top = y - b.h * scale * ay;
  // a mirrored sprite (flip) has its visible pixels mirrored about the sprite's middle
  const [bx0, bx1] = o.flip ? [b.w - b.box[2], b.w - b.box[0]] : [b.box[0], b.box[2]];
  const box = { x0: left + bx0 * scale, y0: top + b.box[1] * scale, x1: left + bx1 * scale, y1: top + b.box[3] * scale };
  // the feet: the bottom of the visible pixels, less a little for the shadow
  const foot = { x: (box.x0 + box.x1) / 2, y: box.y1 - TILE * 0.12, w: (box.x1 - box.x0) * 0.6 };
  return { x, y, anchorX: ax, anchorY: ay, scale, z, box, foot };
}

/** What the painting shows at a map point: '.' ground, 'f' treetops, '~' water, '^' rock. */
export function groundAt(image: string, x: number, y: number): string {
  const m = (MASKS as Record<string, { cell: number; rows: string[] }>)[image];
  if (!m) return '.';
  return m.rows[Math.floor(y / m.cell)]?.[Math.floor(x / m.cell)] ?? '~';
}

/** Share of each kind of ground under an object's feet (a strip across them, a quarter-tile deep). */
export function groundUnder(image: string, p: Placement): Record<string, number> {
  const n: Record<string, number> = {};
  let all = 0;
  for (let dy = -TILE * 0.125; dy <= TILE * 0.125; dy += 4)
    for (let dx = -p.foot.w / 2; dx <= p.foot.w / 2; dx += 4) {
      const g = groundAt(image, p.foot.x + dx, p.foot.y + dy);
      n[g] = (n[g] ?? 0) + 1; all++;
    }
  for (const k in n) n[k] /= all;
  return n;
}

/** Objects standing mostly on treetops get a clearing drawn under them, so they stand in a gap in the woods. */
export const needsClearing = (o: { type: string }, under: Record<string, number>) =>
  o.type !== 'town' && o.type !== 'landing' && (under.f ?? 0) >= 0.4; // landings stand on the shore: a clearing would spill onto the water

/** The clearing under an object: a ragged oval of grass wider than the object, centred on its feet, in one
 *  of three versions (by tile) so neighbouring clearings don't repeat. */
export function clearingFor(o: { tile: Tile }, p: Placement): { sprite: string; x: number; y: number; w: number; h: number } {
  const w = Math.max(TILE * 2, (p.box.x1 - p.box.x0) * 1.5);
  return { sprite: `clearing-${((o.tile[0] * 7 + o.tile[1] * 3) % 3) + 1}`, x: p.foot.x, y: p.foot.y - TILE * 0.1, w, h: w * 0.6 };
}

/** Share of the water painted in a sprite (mill races, ponds, harbours) that lands on the map's water.
 *  Null when the sprite has no water in it. */
export function waterOnWater(image: string, p: Placement, b: Bounds): number | null {
  if (!b.water?.length) return null;
  const left = p.x - b.w * p.scale * p.anchorX, top = p.y - b.h * p.scale * p.anchorY;
  const on = b.water.filter(([x, y]) => groundAt(image, left + x * p.scale, top + y * p.scale) === '~').length;
  return on / b.water.length;
}
