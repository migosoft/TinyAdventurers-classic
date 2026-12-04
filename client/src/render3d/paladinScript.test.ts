import { describe, expect, it } from 'vitest';
import { ANIM, MOVE_MODE } from '../generated/defs';
import { BUILT_ACTS, PALADIN_ACTS, PALADIN_SCRIPT, actPeriod, paladinAct, paladinDev, playable } from './paladinScript';

describe('the Paladin\'s acts (?r3d=paladin)', () => {
  it('strike and smite play three blows 0.6 s apart, each a Melee anim of 0.25 s with its clock from the blow', () => {
    for (const a of ['strike', 'smite'] as const) {
      expect(actPeriod(a)).toBe(PALADIN_SCRIPT.strike.loop);
      for (const [at, melee] of [[0.1, true], [0.3, false], [0.7, true], [1.3, true], [1.6, false]] as const) expect(paladinAct(a, at).anim === ANIM.Melee, `${a} ${at}`).toBe(melee);
      expect(paladinAct(a, 0.7).animMs).toBeCloseTo(100, 6);
    }
  });

  it('judgement is a Shoot anim, the cast a Cast anim', () => {
    expect(paladinAct('judgement', 0.1).anim).toBe(ANIM.Shoot);
    expect(paladinAct('judgement', 0.5).anim).toBe(ANIM.Idle);
    expect(paladinAct('cast', 0.4).anim).toBe(ANIM.Cast);
    expect(paladinAct('cast', 1).anim).toBe(ANIM.Idle);
  });

  it('the ritual is a Channel of `len` s, ended earlier by `cut`', () => {
    expect(paladinAct('ritual', 0.1).anim).toBe(ANIM.Channel);
    expect(paladinAct('ritual', 3.9).anim).toBe(ANIM.Channel);
    expect(paladinAct('ritual', 4.1).anim).toBe(ANIM.Idle);
    expect(paladinAct('ritual', 1.4, 1.5).anim).toBe(ANIM.Channel);
    expect(paladinAct('ritual', 1.6, 1.5).anim).toBe(ANIM.Idle);
    expect(actPeriod('ritual')).toBe(PALADIN_SCRIPT.ritual.loop);
  });

  it('lists the plan\'s eighteen acts once each, stand first', () => {
    expect(new Set(PALADIN_ACTS).size).toBe(PALADIN_ACTS.length);
    expect(PALADIN_ACTS).toHaveLength(18);
    expect(PALADIN_ACTS[0]).toBe('stand');
    expect(PALADIN_ACTS).toEqual(expect.arrayContaining(['strike', 'smite', 'judgement', 'cast', 'ritual', 'wade', 'lying']));
  });

  it('stand and the shared motion\'s acts are built, and every other act plays as stand', () => {
    expect(BUILT_ACTS).toEqual(['stand', 'walk', 'strike', 'smite', 'judgement', 'cast', 'ritual', 'hurt', 'frozen', 'stone', 'entangled', 'sleep']);
    for (const a of PALADIN_ACTS) expect(playable(a)).toBe(BUILT_ACTS.includes(a) ? a : 'stand');
  });

  it('stand is an idle Paladin on the ground, its clock running through the loop and repeating', () => {
    expect(actPeriod('stand')).toBe(PALADIN_SCRIPT.stand);
    expect(paladinAct('stand', 1)).toEqual({ anim: ANIM.Idle, animMs: 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0, blow: null });
    expect(paladinAct('stand', PALADIN_SCRIPT.stand + 1).animMs).toBeCloseTo(1000, 6);
    expect(paladinAct('wade', 1)).toEqual(paladinAct('stand', 1));
  });

  it('the page does nothing to a standing Paladin: no turn, no move, the page\'s own aim', () => {
    expect(paladinDev('stand', 1)).toEqual({ turn: 0, x: 0, z: 0, aim: null });
  });

  it('walk moves the Paladin round a ring and the second lap leaves its aim to the page', () => {
    expect(paladinAct('walk', 1).anim).toBe(ANIM.Move);
    expect(paladinDev('walk', 0)).toEqual({ turn: 0, x: 0, z: 0, aim: 0 });
    expect(paladinDev('walk', 1).x).not.toBe(0);
    expect(paladinDev('walk', actPeriod('walk') * 0.75).aim).toBeNull();
  });

  it('hurt blows come from the front, behind, the left and the right in turn, each with the flag up at its start', () => {
    const E = PALADIN_SCRIPT.hurt.every;
    expect([0, 1, 2, 3].map((n) => paladinAct('hurt', n * E + 0.01).blow)).toEqual([Math.PI, 0, Math.PI / 2, -Math.PI / 2]);
    expect(paladinAct('hurt', 0.01).flags).not.toBe(0);
    expect(paladinAct('hurt', E - 0.01).flags).toBe(0);
  });

  it('frozen and stone are held in the middle of a lap, entangled and asleep inside their windows', () => {
    const held = PALADIN_SCRIPT.held;
    for (const a of ['frozen', 'stone'] as const) { expect(paladinAct(a, 0.5).effects).toBe(0); expect(paladinAct(a, held[0] + 0.1).effects).not.toBe(0); }
    expect(paladinAct('entangled', 1).effects).not.toBe(0);
    expect(paladinAct('entangled', 0.1).effects).toBe(0);
    expect(paladinAct('sleep', 1).effects).not.toBe(0);
  });
});
