import { describe, expect, it } from 'vitest';
import { RESOURCES, createWorld, deserializeWorld, serializeWorld } from '../src/sim/world';
import { AI_PROFILES, DIFFICULTIES, aiProfile, difficultyOf, newWorld } from '../src/sim/mapAi';

describe('difficulty', () => {
  it('defaults to normal when unset (older saves)', () => {
    const st = createWorld(3);
    expect(st.difficulty).toBeUndefined();
    expect(difficultyOf(st, 1)).toBe('normal');
    expect(aiProfile(st, 1)).toBe(AI_PROFILES.normal);
  });
  it('newWorld stores each player\'s difficulty, applies start bonuses, and survives a save', () => {
    const base = createWorld(3);
    const st = newWorld(3, ['normal', 'hard']);
    expect(difficultyOf(st, 1)).toBe('hard');
    for (const r of Object.keys(base.players[1].resources) as (keyof typeof base.players[1]['resources'])[]) {
      expect(st.players[1].resources[r]).toBe(base.players[1].resources[r] + (AI_PROFILES.hard.startBonus[r] ?? 0));
    }
    expect(deserializeWorld(serializeWorld(st)).difficulty).toEqual(['normal', 'hard']);
  });
  it('normal has no bonus, and wants a smaller edge than easy and a bigger one than hard before it attacks', () => {
    for (const k of ['attackRatio', 'guardRatio'] as const) { expect(AI_PROFILES.easy[k]).toBeGreaterThan(AI_PROFILES.normal[k]); expect(AI_PROFILES.normal[k]).toBeGreaterThan(AI_PROFILES.hard[k]); expect(AI_PROFILES.hard[k]).toBeGreaterThan(1); }
    expect(AI_PROFILES.normal.startBonus).toEqual({});
    const base = createWorld(5), st = newWorld(5, ['normal', 'normal']);
    expect(st.players.map(p => p.resources)).toEqual(base.players.map(p => p.resources));
  });
  it('easy starts poorer, hard richer, and no difficulty starts in debt', () => {
    const base = createWorld(7);
    for (const d of DIFFICULTIES) {
      const st = newWorld(7, [d, d]);
      st.players.forEach((pl, p) => {
        for (const r of RESOURCES) {
          expect(pl.resources[r]).toBeGreaterThanOrEqual(0);
          if (d === 'easy') expect(pl.resources[r]).toBeLessThanOrEqual(base.players[p].resources[r]);
          if (d === 'hard') expect(pl.resources[r]).toBeGreaterThanOrEqual(base.players[p].resources[r]);
        }
      });
    }
    const total = (d: 'easy' | 'hard') => Object.values(AI_PROFILES[d].startBonus).reduce((n, v) => n + v, 0);
    expect(total('easy')).toBeLessThan(0);
    expect(total('hard')).toBeGreaterThan(0);
  });
  it('easy waits for a bigger edge than normal before it fights', () => {
    expect(AI_PROFILES.easy.attackRatio).toBeGreaterThan(AI_PROFILES.normal.attackRatio);
    expect(AI_PROFILES.easy.guardRatio).toBeGreaterThan(AI_PROFILES.normal.guardRatio);
  });
  it('hard attacks at a slimmer edge than normal, but never into a fight it expects to lose', () => {
    expect(AI_PROFILES.hard.attackRatio).toBeLessThan(AI_PROFILES.normal.attackRatio);
    expect(AI_PROFILES.hard.guardRatio).toBeLessThan(AI_PROFILES.normal.guardRatio);
    expect(AI_PROFILES.hard.attackRatio).toBeGreaterThan(1);
    expect(AI_PROFILES.hard.guardRatio).toBeGreaterThan(1);
  });
  it('only the AI side gets its difficulty: a human at normal next to a hard AI starts as usual', () => {
    const base = createWorld(9), st = newWorld(9, ['normal', 'hard']);
    expect(st.players[0].resources).toEqual(base.players[0].resources);
    expect(st.players[1].resources.coin).toBe(base.players[1].resources.coin + AI_PROFILES.hard.startBonus.coin!);
  });
});
