import { describe, expect, it } from 'vitest';
import { ANIM, MOVE_MODE } from '../generated/defs';
import { BUILT_ACTS, PALADIN_ACTS, PALADIN_SCRIPT, actPeriod, paladinAct, paladinDev, playable } from './paladinScript';

describe('the Paladin\'s acts (?r3d=paladin)', () => {
  it('lists the plan\'s eighteen acts once each, stand first', () => {
    expect(new Set(PALADIN_ACTS).size).toBe(PALADIN_ACTS.length);
    expect(PALADIN_ACTS).toHaveLength(18);
    expect(PALADIN_ACTS[0]).toBe('stand');
    expect(PALADIN_ACTS).toEqual(expect.arrayContaining(['strike', 'smite', 'judgement', 'cast', 'ritual', 'wade', 'lying']));
  });

  it('only stand is built so far, and every other act plays as it', () => {
    expect(BUILT_ACTS).toEqual(['stand']);
    expect(playable('stand')).toBe('stand');
    for (const a of PALADIN_ACTS) expect(playable(a)).toBe('stand');
  });

  it('stand is an idle Paladin on the ground, its clock running through the loop and repeating', () => {
    expect(actPeriod('stand')).toBe(PALADIN_SCRIPT.stand);
    expect(paladinAct('stand', 1)).toEqual({ anim: ANIM.Idle, animMs: 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0 });
    expect(paladinAct('stand', PALADIN_SCRIPT.stand + 1).animMs).toBeCloseTo(1000, 6);
    expect(paladinAct('walk', 1)).toEqual(paladinAct('stand', 1));
  });

  it('the page does nothing to a standing Paladin: no turn, no move, the page\'s own aim', () => {
    expect(paladinDev('stand', 1)).toEqual({ turn: 0, x: 0, z: 0, aim: null });
  });
});
