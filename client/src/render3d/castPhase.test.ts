import { describe, expect, it } from 'vitest';
import { castLenFor, castPhase } from './castPhase';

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

describe('castLenFor', () => {
  it('ignores a Channel that was running before the cast arrived (a disciple winding up a bolt)', () => {
    expect(castLenFor({ len: 0.5, at: 10 }, 2, 10.02)).toBeUndefined();
  });
  it('uses the length for a Channel that began after the cast arrived', () => {
    expect(castLenFor({ len: 5, at: 10 }, 0.3, 10.4)).toBe(5);
    expect(castLenFor(undefined, 0.3, 10.4)).toBeUndefined();
  });
});

describe('castPhase with no length', () => {
  it('does not give NaN', () => {
    expect(castPhase(0, 0).phase).toBe('release');
    expect(Number.isNaN(castPhase(0.2, -1).u)).toBe(false);
  });
});
