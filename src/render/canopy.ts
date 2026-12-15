// The tree crowns over the map: pieces of the painting half a tile wide (tools/map_canopy.py), each drawn in
// order with the objects and heroes by the tile row its trees stand in, so things can stand partly behind
// trees. The crowns fade round every hero and object, so nothing you can click is ever hidden. Pure: no Pixi.

import { TILE } from '../sim/world';
import CANOPY from '../data/canopy.json';

export interface CanopyDef {
  atlas: string;    // the crowns atlas, under public/assets
  ground: string;   // the painting with the ground under the trees painted in
  scale: number;    // game px per atlas px
  pieces: number[][]; // [atlas x, atlas y, w, h (atlas px), map x, map y (game px), z (bottom of the trees' tile row)]
}

export const canopyFor = (image: string): CanopyDef | undefined => (CANOPY as Record<string, CanopyDef>)[image];
/** The same map under snow (tools/map_winter.py): its ground, crowns (cut at the same places) and small map. */
export const winterOf = (image: string) => ({ ground: `scenes/${image}-winter-ground.webp`, atlas: `scenes/${image}-winter-crowns.webp`, small: `scenes/${image}-winter.webp` });

/** A box on the map and its draw order (zIndex in the map's object layer). */
export interface Box { x0: number; y0: number; x1: number; y1: number; z: number }

/** Where a piece goes on the map. It draws in front of anything standing in a row above its trees' row. */
export function pieceBox(def: CanopyDef, p: number[]): Box {
  const [, , w, h, x, y, z] = p;
  return { x0: x, y0: y, x1: x + w * def.scale, y1: y + h * def.scale, z: z - TILE / 2 };
}

/** How see-through crowns get over a hero or object (anything you can click), and how far beyond it the fade
 *  reaches. The shader in canopyMesh.ts does the fading; map_inplace.py draws the same. */
export const FADE = 0.3;
export const REACH = TILE * 0.6;
