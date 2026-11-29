import { describe, expect, it } from 'vitest';
import { ANIM, FLAG, KIND, SIDE } from '../generated/defs';
import type { EntSnap } from '../generated/EntSnap';
import type { RunStartInfo } from '../generated/RunStartInfo';
import { canBeRevived, reviveTarget, ritualCaster, ritualMs, secondsLeft, windowMs } from './revive';
import type { EntState } from './world';

const body = (id: number, x: number, y: number, over: Partial<EntState> = {}): EntState =>
  ({ id, kind: KIND.Knight, x, y, hp: 0, anim: 0, aim: 0, animMs: 0, flags: FLAG.DEAD, extra: 30000, effects: 0, side: SIDE.Friendly, entangled: 0, ...over });
const from = { x: 0, y: 0 };

describe('reviveTarget', () => {
  it('picks the nearest revivable same-side body under the aim point', () => {
    const a = body(1, 10, 0), b = body(2, 14, 0);
    const r = reviveTarget([a, b], 13, 0, SIDE.Friendly, 64, from);
    expect(r).toEqual({ ent: b });
  });
  it('ignores living, other-side, window-over and far-from-aim bodies', () => {
    const ents = [body(1, 0, 0, { flags: 0 }), body(2, 0, 0, { side: SIDE.Hostile }), body(3, 0, 0, { extra: 0 }), body(4, 100, 0)];
    expect(reviveTarget(ents, 0, 0, SIDE.Friendly, 64, from)).toBe('none');
  });
  it("is 'far' when the picked body is beyond the caster's reach", () => {
    expect(reviveTarget([body(1, 100, 0)], 100, 0, SIDE.Friendly, 64, from)).toBe('far');
  });
});

describe('extra', () => {
  it('unpacks the window and the ritual', () => {
    const extra = 31500 | (4200 << 16);
    expect(windowMs(extra)).toBe(31500);
    expect(ritualMs(extra)).toBe(4200);
    expect(ritualMs(163871500)).toBe(2500);
    expect(secondsLeft(31500)).toBe(32);
    expect(secondsLeft(0)).toBe(0);
  });
});

const ent = (id: number, flags: number, extra = 0, anim = 0, x = 0): EntSnap => [id, KIND.Knight, x, 0, 255, anim, 0, 0, flags, extra, 0, SIDE.Friendly, 0, 128, 0];
const info = { players: [{ ent: 1, name: 'Ann', revives: false }, { ent: 2, name: 'Bo', revives: true }] } as unknown as RunStartInfo;

describe('canBeRevived and ritualCaster', () => {
  it('needs an open own window and a living hero with the ritual', () => {
    expect(canBeRevived(info, [ent(1, FLAG.DEAD, 5000), ent(2, 0)], 1)).toBe(true);
    expect(canBeRevived(info, [ent(1, FLAG.DEAD, 5000), ent(2, FLAG.DEAD, 5000)], 1)).toBe(false);
    expect(canBeRevived(info, [ent(1, FLAG.DEAD, 0), ent(2, 0)], 1)).toBe(false);
    expect(canBeRevived({ players: [{ ent: 1, name: 'Ann', revives: false }] } as unknown as RunStartInfo, [ent(1, FLAG.DEAD, 5000)], 1)).toBe(false);
  });
  it('names the hero in the channel pose', () => {
    expect(ritualCaster(info, [ent(1, FLAG.DEAD, 5000), ent(2, 0, 0, ANIM.Channel)], 1)).toBe('Bo');
    expect(ritualCaster(info, [ent(1, FLAG.DEAD, 5000), ent(2, 0)], 1)).toBeNull();
  });
});
