import { describe, expect, it } from 'vitest';
import { createWorld, deserializeWorld, serializeWorld } from '../src/sim/world';
import { AI_PROFILES, aiProfile, difficultyOf, newWorld } from '../src/sim/mapAi';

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
});
