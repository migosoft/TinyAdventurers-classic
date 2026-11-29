import { describe, expect, it } from 'vitest';
import { castPhase } from './castPhase';

describe('castPhase', () => {
  it('starts, holds and releases at the boundaries', () => {
    expect(castPhase(0, 5)).toEqual({ phase: 'start', u: 0 });
    expect(castPhase(0.35, 5).phase).toBe('hold');
    expect(castPhase(4.7, 5)).toEqual({ phase: 'release', u: 0 });
    expect(castPhase(5, 5).u).toBeCloseTo(1, 9);
  });
  it('loops the hold on a fixed period for any length', () => {
    for (const len of [5, 10]) {
      expect(castPhase(0.35 + 1.2 + 0.3, len).u).toBeCloseTo(0.25, 9);
      expect(castPhase(0.35 + 0.6, len).u).toBeCloseTo(0.5, 9);
      expect(castPhase(len - 0.3, len).phase).toBe('release');
    }
  });
  it('a 0.5 s cast still has a start and a release', () => {
    expect(castPhase(0.01, 0.5).phase).toBe('start');
    expect(castPhase(0.49, 0.5).phase).toBe('release');
    expect(castPhase(0.5, 0.5).u).toBeCloseTo(1, 9);
  });
});
