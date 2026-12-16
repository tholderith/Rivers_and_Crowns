// Heroes moving on the map: the view for each direction, the stride by ground covered, and the sheets themselves.

import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import RIDES from '../src/data/ride.json';
import WALKS from '../src/data/walk.json';
import { FRAMES, GALLOP, WALK, facing, moverOf, strideFrame } from '../src/render/ride';
import { ROSTER } from '../src/sim/world';

describe('heroes on the move', () => {
  it('face the way they go, in all eight directions', () => {
    const go = (dx: number, dy: number) => { const f = facing([5, 5], [5 + dx, 5 + dy]); return `${f.view}${f.dir}`; };
    expect([go(1, 0), go(-1, 0), go(1, 1), go(-1, 1), go(1, -1), go(-1, -1), go(0, 1), go(0, -1)])
      .toEqual(['e1', 'e-1', 'se1', 'se-1', 'ne1', 'ne-1', 's1', 'n1']);
    expect(facing([5, 5], [5, 4], -1)).toEqual({ view: 'n', dir: -1 }); // straight up keeps the side it faced
  });

  it('step by the ground they cover: every frame in turn, once a stride', () => {
    for (const gait of [GALLOP, WALK]) {
      const seen = Array.from({ length: 60 }, (_, i) => strideFrame(gait, (i / 60) * gait.stride));
      expect([...new Set(seen)]).toEqual([0, 1, 2, 3, 4, 5]);
      expect(strideFrame(gait, gait.stride)).toBe(0);
      expect(strideFrame(gait, gait.stride * 2.5)).toBe(strideFrame(gait, gait.stride * 0.5));
      expect(gait.landing.every(f => f >= 0 && f < FRAMES)).toBe(true);
    }
  });

  it('every hero has a sheet of five views and seven pictures each: three ride, the others walk', () => {
    const heroes = Object.values(ROSTER).flat().map(h => h.id);
    expect(Object.keys(RIDES).sort()).toEqual(['en-captain', 'en-colonel', 'fr-elise']);
    expect([...Object.keys(RIDES), ...Object.keys(WALKS)].sort()).toEqual([...heroes].sort());
    for (const id of heroes) {
      const m = moverOf(id)!, { sheet } = m;
      expect(m.gait, id).toBe(id in RIDES ? GALLOP : WALK);
      expect(Object.keys(sheet.views).sort()).toEqual(['e', 'n', 'ne', 's', 'se']);
      const b = readFileSync(`public/assets/sprites/${m.file}.webp`);
      expect(b.toString('ascii', 12, 16)).toBe('VP8X');
      const [w, h] = [1 + b.readUIntLE(24, 3), 1 + b.readUIntLE(27, 3)];
      expect([w, h], id).toEqual([sheet.w * (FRAMES + 1), sheet.h * 5]);
      expect(Math.max(w, h)).toBeLessThanOrEqual(4096); // what every graphics card can hold
    }
  });
});
