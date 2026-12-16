// Snow worked out from the autumn sprites (src/render/snow.ts).

import { describe, expect, it } from 'vitest';
import { existsSync } from 'node:fs';
import { snowPixels } from '../src/render/snow';
import { winterOf } from '../src/render/canopy';
import { FACTIONS, FACTION_IDS } from '../src/data/factions';
import { MAPS } from '../src/sim/world';

/** A picture of one colour, see-through at the top row. */
const block = (rgb: number[], w = 4, h = 40) => {
  const px = new Uint8ClampedArray(w * h * 4);
  for (let i = w; i < w * h; i++) px.set([...rgb, 255], i * 4);
  return px;
};
const at = (px: Uint8ClampedArray, y: number, w = 4) => [...px.slice(y * w * 4, y * w * 4 + 4)];
const bright = (c: number[]) => (c[0] + c[1] + c[2]) / 3;

describe('snow on sprites', () => {
  it('turns grass white and leaves wood and stone their colour', () => {
    const grass = block([130, 140, 50]), wood = block([130, 90, 55]);
    snowPixels(grass, 4, 40, false);
    snowPixels(wood, 4, 40, false);
    expect(bright(at(grass, 20))).toBeGreaterThan(170);
    expect(Math.abs(bright(at(wood, 20)) - 92)).toBeLessThan(12);
  });
  it('lies on top, under the outline, and keeps what is see-through', () => {
    const roof = block([110, 80, 60]);
    snowPixels(roof, 4, 40, true);
    expect(at(roof, 0)).toEqual([0, 0, 0, 0]);
    expect(bright(at(roof, 1))).toBeLessThan(120); // the outline
    expect(bright(at(roof, 3))).toBeGreaterThan(220);
    expect(bright(at(roof, 30))).toBeLessThan(120);
  });
});

describe('winter paintings', () => {
  it('every map and battlefield has one', () => {
    for (const m of Object.values(MAPS)) for (const f of Object.values(winterOf(m.image))) expect(existsSync(`public/assets/${f}`), f).toBe(true);
    for (const b of ['B-01', 'B-02', 'B-03', ...FACTION_IDS.map(f => FACTIONS[f].siegeBackground)]) expect(existsSync(`public/assets/scenes/${b}-winter.webp`), b).toBe(true);
  });
});
