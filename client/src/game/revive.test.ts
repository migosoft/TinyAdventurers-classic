import { describe, expect, it } from 'vitest';
import { ANIM, FLAG, KIND, SIDE, MOVE_MODE } from '../generated/defs';
import type { EntSnap } from '../generated/EntSnap';
import type { RunStartInfo } from '../generated/RunStartInfo';
import { canBeRevived, fallenAlpha, fallenLabel, reviveTarget, ritualCaster, ritualMs, secondsLeft, WindowClock, windowMs, type FallenView } from './revive';
import type { EntState } from './world';

const body = (id: number, x: number, y: number, over: Partial<EntState> = {}): EntState =>
  ({ id, kind: KIND.Knight, x, y, hp: 0, anim: 0, aim: 0, animMs: 0, flags: FLAG.DEAD, extra: 30000, effects: 0, side: SIDE.Friendly, entangled: 0, mode: MOVE_MODE.Ground, ...over });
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
  it('finds a fallen hero (heroes have no HITBOX row; the server uses the player radius)', () => {
    expect(reviveTarget([body(1, 24, 0, { kind: KIND.Paladin })], 24, 0, SIDE.Friendly, 64, from)).toEqual({ ent: expect.objectContaining({ id: 1 }) });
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

const ent = (id: number, flags: number, extra = 0, anim = 0, x = 0): EntSnap => [id, KIND.Knight, x, 0, 255, anim, 0, 0, flags, extra, 0, SIDE.Friendly, 0, 128, 0, MOVE_MODE.Ground];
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

describe('the fallen on view (WindowClock, fallenLabel)', () => {
  const nowS = 10;
  it('ticks the window down between snapshots and starts over at a new one', () => {
    const clock = new WindowClock();
    const out = new Map<number, FallenView>();
    const e = body(1, 0, 0, { extra: 30000 | (4000 << 16) });
    clock.view([e], nowS, null, out);
    expect(out.get(1)).toEqual({ ms: 30000, ritual: 4000, lit: false });
    clock.view([e], nowS + 1.5, null, out);
    expect(out.get(1)).toEqual({ ms: 30000, ritual: 2500, lit: false }); // the server freezes the window during a ritual
    clock.view([{ ...e, extra: 28400 }], nowS + 1.6, 1, out);
    expect(out.get(1)).toEqual({ ms: 28400, ritual: 0, lit: true });
    clock.view([{ ...e, extra: 28400 }], nowS + 2.6, 1, out);
    expect(out.get(1)).toEqual({ ms: 27400, ritual: 0, lit: true });
  });
  it('drops living bodies, closed windows and ones that ran out by the clock', () => {
    const clock = new WindowClock();
    const out = new Map<number, FallenView>();
    const ents = [body(1, 0, 0, { flags: 0 }), body(2, 0, 0, { extra: 0 }), body(3, 0, 0, { extra: 500 })];
    clock.view(ents, nowS, null, out);
    expect([...out.keys()]).toEqual([3]);
    clock.view(ents, nowS + 0.6, null, out);
    expect(out.size).toBe(0);
  });
  it('fades over the last second', () => {
    expect(fallenAlpha(2500)).toBe(1);
    expect(fallenAlpha(250)).toBe(0.25);
    expect(fallenAlpha(-5)).toBe(0);
  });
  it('words the label: grey with the seconds, "being revived" under a ritual, white when picked', () => {
    expect(fallenLabel('Mira', { ms: 31200, ritual: 0, lit: false })).toEqual({ text: 'Mira 32 s', color: '#9a9a9a' });
    expect(fallenLabel('Mira', { ms: 31200, ritual: 3100, lit: false })).toEqual({ text: 'Mira being revived 4 s', color: '#9a9a9a' });
    expect(fallenLabel('Mira', { ms: 31200, ritual: 0, lit: true }).color).toBe('#ffffff');
  });
});
