import { describe, expect, it } from 'vitest';
import { ANIM, MOVE_MODE } from '../generated/defs';
import { BUILT_ACTS, RANGER_ACTS, actPeriod, playable, rangerAct, rangerDev } from './rangerScript';

describe('the Ranger\'s acts (?r3d=ranger)', () => {
  it('lists every act once, the plan\'s sixteen, stand first', () => {
    expect(new Set(RANGER_ACTS).size).toBe(RANGER_ACTS.length);
    expect(RANGER_ACTS).toHaveLength(16);
    expect(RANGER_ACTS[0]).toBe('stand');
    expect(RANGER_ACTS).not.toContain('volley');
  });

  it('only stand is built so far; an act not built plays as stand', () => {
    expect(BUILT_ACTS).toEqual(['stand']);
    expect(playable('stand')).toBe('stand');
    for (const a of RANGER_ACTS) expect(BUILT_ACTS).toContain(playable(a));
  });

  it('stand: idle, on the ground, animMs the seconds into the loop, which repeats', () => {
    expect(rangerAct('stand', 0)).toEqual({ anim: ANIM.Idle, animMs: 0, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0 });
    expect(rangerAct('stand', 1.5).animMs).toBeCloseTo(1500, 6);
    expect(rangerAct('stand', actPeriod('stand') + 1.5).animMs).toBeCloseTo(1500, 6);
    expect(rangerAct('stand', -0.5).animMs).toBeCloseTo((actPeriod('stand') - 0.5) * 1000, 6);
  });

  it('the page does nothing to a standing Ranger', () => {
    expect(rangerDev('stand', 2)).toEqual({ turn: 0, along: 0 });
  });
});
