import { describe, expect, it } from 'vitest';
import { ANIM, EFFECT, FLAG, MOVE_MODE } from '../generated/defs';
import { BUILT_ACTS, RANGER_ACTS, RANGER_SCRIPT, actPeriod, playable, rangerAct, rangerDev } from './rangerScript';

describe('the Ranger\'s acts (?r3d=ranger)', () => {
  it('lists every act once, the plan\'s sixteen, stand first', () => {
    expect(new Set(RANGER_ACTS).size).toBe(RANGER_ACTS.length);
    expect(RANGER_ACTS).toHaveLength(16);
    expect(RANGER_ACTS[0]).toBe('stand');
    expect(RANGER_ACTS).not.toContain('volley');
  });

  it('shoot, melee, cast: the act\'s anim for a moment after each start, its clock from that start, idle between; the loops repeat', () => {
    for (const [act, anim] of [['shoot', ANIM.Shoot], ['melee', ANIM.Melee], ['cast', ANIM.Cast]] as const) {
      const S = RANGER_SCRIPT[act];
      for (const from of S.at) {
        expect(rangerAct(act, from + 0.1)).toMatchObject({ anim, flags: 0, effects: 0, blow: null });
        expect(rangerAct(act, from + 0.1).animMs).toBeCloseTo(100, 6);
        expect(rangerAct(act, from + RANGER_SCRIPT.anim + 0.01).anim).toBe(ANIM.Idle);
      }
      expect(actPeriod(act)).toBe(S.loop);
      expect(rangerAct(act, S.loop + S.at[0] + 0.1)).toMatchObject({ anim });
      expect(rangerAct(act, S.loop + S.at[0] + 0.1).animMs).toBeCloseTo(100, 6);
      expect(rangerDev(act, 1)).toEqual({ turn: 0, x: 0, z: 0, aim: null });
    }
  });

  it('stand, the shared motion\'s acts and shoot, melee, cast are built so far; an act not built plays as stand', () => {
    expect(BUILT_ACTS).toEqual(['stand', 'walk', 'shoot', 'melee', 'cast', 'hurt', 'frozen', 'stone', 'entangled', 'sleep']);
    expect(playable('shoot')).toBe('shoot');
    expect(playable('wade')).toBe('stand');
    expect(rangerAct('swim', 1)).toEqual(rangerAct('stand', 1));
    expect(playable('stand')).toBe('stand');
    for (const a of RANGER_ACTS) expect(BUILT_ACTS).toContain(playable(a));
  });

  it('stand: idle, on the ground, animMs the seconds into the loop, which repeats', () => {
    expect(rangerAct('stand', 0)).toEqual({ anim: ANIM.Idle, animMs: 0, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0, blow: null });
    expect(rangerAct('stand', 1.5).animMs).toBeCloseTo(1500, 6);
    expect(rangerAct('stand', actPeriod('stand') + 1.5).animMs).toBeCloseTo(1500, 6);
    expect(rangerAct('stand', -0.5).animMs).toBeCloseTo((actPeriod('stand') - 0.5) * 1000, 6);
  });

  it('the page does nothing to a standing Ranger', () => {
    expect(rangerDev('stand', 2)).toEqual({ turn: 0, x: 0, z: 0, aim: null });
    for (const a of ['hurt', 'entangled', 'sleep'] as const) expect(rangerDev(a, 1.3)).toEqual({ turn: 0, x: 0, z: 0, aim: null });
  });

  it('walk: it runs a ring at the class\'s speed and is back at its place after each lap; the first lap it aims where it runs, the second the page aims', () => {
    const lap = actPeriod('walk') / 2, dt = 0.01, a = rangerDev('walk', 1), b = rangerDev('walk', 1 + dt);
    expect((Math.hypot(b.x - a.x, b.z - a.z) * 16) / dt).toBeCloseTo(RANGER_SCRIPT.speed, 0);
    for (const t of [0, lap, 2 * lap]) { const p = rangerDev('walk', t); expect(Math.hypot(p.x, p.z)).toBeLessThan(1e-6); }
    expect(rangerAct('walk', 1).anim).toBe(ANIM.Move);
    // the aim is the way it runs (it sets off east and turns south)
    expect(a.aim).toBeCloseTo(Math.atan2(b.z - a.z, b.x - a.x), 1);
    expect(rangerDev('walk', lap + 1).aim).toBeNull();
  });

  it('hurt: four blows a loop, from the front, behind, the left and the right, each told by the flag for a moment', () => {
    const every = RANGER_SCRIPT.hurt.every;
    expect([0, 1, 2, 3].map((n) => rangerAct('hurt', n * every + 0.01).blow)).toEqual([Math.PI, 0, Math.PI / 2, -Math.PI / 2]);
    expect(rangerAct('hurt', 0.01).flags).toBe(FLAG.HURT);
    expect(rangerAct('hurt', every - 0.01).flags).toBe(0);
  });

  it('frozen and stone: held mid-stride, standing still meanwhile, then it runs on from there', () => {
    const [from, to] = RANGER_SCRIPT.held;
    for (const [act, effect] of [['frozen', EFFECT.Frozen], ['stone', EFFECT.Petrified]] as const) {
      expect(rangerAct(act, from - 0.1)).toMatchObject({ anim: ANIM.Move, effects: 0 });
      expect(rangerAct(act, from + 0.1).effects).toBe(1 << effect);
      expect(rangerAct(act, to + 0.1).effects).toBe(0);
      expect(rangerDev(act, from + 0.1)).toEqual(rangerDev(act, to - 0.1));
      expect(rangerDev(act, to + 0.1)).not.toEqual(rangerDev(act, to - 0.1));
      // the loop closes: at its end it is back at its place
      const end = rangerDev(act, actPeriod(act) - 1e-6);
      expect(Math.hypot(end.x, end.z)).toBeLessThan(1e-3);
    }
  });

  it('entangled and sleep: the effect for a stretch of the loop, free before and after', () => {
    expect([0.1, 2, 3.9].map((t) => rangerAct('entangled', t).effects)).toEqual([0, 1 << EFFECT.Entangled, 0]);
    expect([0.1, 2, 5.5].map((t) => rangerAct('sleep', t).effects)).toEqual([0, 1 << EFFECT.Sleep, 0]);
  });
});
