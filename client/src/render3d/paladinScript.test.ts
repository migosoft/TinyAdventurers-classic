import { describe, expect, it } from 'vitest';
import { ANIM, CONST, MOVE_MODE } from '../generated/defs';
import { drownOf } from '../wire';
import { BUILT_ACTS, PALADIN_ACTS, PALADIN_PLACES, PALADIN_SCRIPT, actPeriod, paladinAct, paladinDev, paladinFate, playable } from './paladinScript';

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

  it('every act is built and plays as itself', () => {
    expect(BUILT_ACTS).toEqual(PALADIN_ACTS);
    for (const a of PALADIN_ACTS) expect(playable(a)).toBe(a);
  });

  it('stand is an idle Paladin on the ground, its clock running through the loop and repeating', () => {
    expect(actPeriod('stand')).toBe(PALADIN_SCRIPT.stand);
    expect(paladinAct('stand', 1)).toEqual({ anim: ANIM.Idle, animMs: 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0, blow: null });
    expect(paladinAct('stand', PALADIN_SCRIPT.stand + 1).animMs).toBeCloseTo(1000, 6);
    expect(paladinAct('lying', 1)).toEqual(paladinAct('stand', 1));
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

  it('wade: along the shallow lane and back, on the ground', () => {
    const half = actPeriod('wade') / 2, W = PALADIN_PLACES.wade;
    expect(paladinAct('wade', 1)).toMatchObject({ anim: ANIM.Move, mode: MOVE_MODE.Ground, drown: 0 });
    expect(paladinDev('wade', 0)).toMatchObject({ x: W.x - PALADIN_SCRIPT.lane / 2, z: W.z, aim: 0 });
    expect(paladinDev('wade', half).x).toBeCloseTo(W.x + PALADIN_SCRIPT.lane / 2, 6);
    expect(paladinDev('wade', half + 1).aim).toBe(Math.PI);
  });

  it('swim and dive: a lap round the pool in the swimmer\'s and the diver\'s mode, then still where the lap ends', () => {
    for (const [act, mode] of [['swim', MOVE_MODE.Swim], ['dive', MOVE_MODE.Under]] as const) {
      const lap = actPeriod(act) - PALADIN_SCRIPT.still, a = paladinDev(act, 1), b = paladinDev(act, 1.01), P = PALADIN_PLACES.pool;
      expect(paladinAct(act, 1)).toMatchObject({ anim: ANIM.Move, mode });
      expect(drownOf(paladinAct(act, 1).drown ?? 0)!.t).toBeCloseTo(1.1, 6);
      expect((Math.hypot(b.x - a.x, b.z - a.z) * 16) / 0.01).toBeCloseTo(PALADIN_SCRIPT.swim, 0);
      expect(Math.hypot(a.x - P.x, a.z - P.z)).toBeCloseTo(PALADIN_SCRIPT.pond, 6);
      expect(paladinAct(act, lap + 1)).toMatchObject({ anim: ANIM.Idle, mode });
      expect(paladinDev(act, lap + 1)).toEqual(paladinDev(act, lap + 2));
    }
  });

  it('drown: on the ground\'s mode by the clock, under once the head is, then back at its place out of the state', () => {
    expect(paladinAct('drown', 0.5)).toMatchObject({ mode: MOVE_MODE.Ground });
    expect(paladinAct('drown', CONST.HEAD_UNDER + 0.1).mode).toBe(MOVE_MODE.Under);
    expect(paladinDev('drown', 1)).toMatchObject(PALADIN_PLACES.pool);
    expect(paladinAct('drown', PALADIN_SCRIPT.sink + 0.1)).toMatchObject({ mode: MOVE_MODE.Ground, drown: 0 });
    expect(paladinDev('drown', PALADIN_SCRIPT.sink + 0.1)).toMatchObject({ x: 0, z: 0 });
  });

  it('fall: the Sink comes once a loop, the entity is gone a fall\'s time later and back with the next loop', () => {
    const F = PALADIN_SCRIPT.fall, dt = 1 / 30;
    expect(paladinDev('fall', 1)).toMatchObject(PALADIN_PLACES.chasm);
    let sinks = 0, backs = 0;
    for (let i = 0; i < Math.round((2 * F.loop) / dt); i++) { const f = paladinFate('fall', i * dt + 0.01, dt); if (f.sink) sinks++; if (f.back) backs++; }
    expect([sinks, backs]).toEqual([2, 2]);
    expect(paladinFate('fall', F.at + 0.1, dt).gone).toBe(false);
    expect(paladinFate('fall', F.at + CONST.FALL_TIME + 0.05, dt).gone).toBe(true);
    expect(paladinFate('fall', F.loop + 0.1, dt).gone).toBe(false);
    expect(paladinFate('stand', 1, dt)).toEqual({ gone: false, sink: false, back: false, fallen: null });
  });

  it('lying: a fallen hero for its window, the ms left counting down to its end', () => {
    const [from, to] = PALADIN_SCRIPT.down;
    expect(paladinFate('lying', from - 0.1, 0.02).fallen).toBeNull();
    expect(paladinFate('lying', from + 1, 0.02).fallen).toBeCloseTo((to - from - 1) * 1000, 6);
    expect(paladinFate('lying', to + 0.1, 0.02).fallen).toBeNull();
  });
});
