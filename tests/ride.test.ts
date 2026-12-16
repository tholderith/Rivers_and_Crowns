// Riders on the map: the view for each direction, the gallop by ground covered, and the sheets themselves.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import RIDES from '../src/data/ride.json';
import { GALLOP, LANDING, STRIDE, type Ride, facing, gallopFrame, rideOf } from '../src/render/ride';
import { ROSTER } from '../src/sim/world';

describe('riders', () => {
  it('face the way they go, in all eight directions', () => {
    const go = (dx: number, dy: number) => { const f = facing([5, 5], [5 + dx, 5 + dy]); return `${f.view}${f.dir}`; };
    expect([go(1, 0), go(-1, 0), go(1, 1), go(-1, 1), go(1, -1), go(-1, -1), go(0, 1), go(0, -1)])
      .toEqual(['e1', 'e-1', 'se1', 'se-1', 'ne1', 'ne-1', 's1', 'n1']);
    expect(facing([5, 5], [5, 4], -1)).toEqual({ view: 'n', dir: -1 }); // straight up keeps the side it faced
  });

  it('gallop by the ground they cover: every frame in turn, once a stride', () => {
    const seen = Array.from({ length: 60 }, (_, i) => gallopFrame((i / 60) * STRIDE));
    expect([...new Set(seen)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(gallopFrame(STRIDE)).toBe(0);
    expect(gallopFrame(STRIDE * 2.5)).toBe(gallopFrame(STRIDE * 0.5));
    expect(LANDING.every(f => f >= 0 && f < GALLOP)).toBe(true);
  });

  it('every rider is a hero, with a sheet of five views and seven pictures each', () => {
    const heroes = Object.values(ROSTER).flat().map(h => h.id);
    expect(Object.keys(RIDES).sort()).toEqual(['en-captain', 'en-colonel', 'fr-elise']);
    for (const [id, r] of Object.entries(RIDES as Record<string, Ride>)) {
      expect(heroes).toContain(id);
      expect(rideOf(id)).toBe(r);
      expect(Object.keys(r.views).sort()).toEqual(['e', 'n', 'ne', 's', 'se']);
      const b = readFileSync(`public/assets/sprites/heroes/${id}-ride.webp`);
      expect(b.toString('ascii', 12, 16)).toBe('VP8X');
      const [w, h] = [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      expect([w, h]).toEqual([r.w * (GALLOP + 1), r.h * 5]);
      expect(Math.max(w, h)).toBeLessThanOrEqual(4096); // what every graphics card can hold
    }
  });
});
