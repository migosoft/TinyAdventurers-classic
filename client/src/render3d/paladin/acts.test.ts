// The Paladin's acts (#493 stage 3): the machinery around the poses (clocks, memory, continuity), as the figure draws them frame by frame.
// What the poses look like is Fable's: the tests that need the pose values are `it.todo`s with the plan's numbers.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ANIM, EFFECT } from '../../generated/defs';
import type { BuiltDrawn, BuiltIn } from '../built';
import { CAST_RELEASE, CAST_START } from '../castPhase';
import { HUMAN_BONES } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { GEAR_SLOT } from '../gear/slots';
import { SHIELD, SWORD } from '../gear/shapes';
import { B, GEAR_BASE, GRIP_L, RIG } from './body';
import { PALADIN_ACT, type PaladinActs } from './acts';
import { PALADIN_DEV, PALADIN_FIGURE } from './figure';
import { PAINT_OF } from './paint';
import { PALM_R, type PaladinMotion } from './pose';
import { testPaladinSkin } from './skins.testutil';

const A = PALADIN_ACT, FPS = 60;
const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const reset = (): void => { Object.assign(PALADIN_DEV, { outline: false, helmet: undefined, runes: true, shield: undefined, melee: undefined, castLen: undefined, helmetBelow: undefined }); };
beforeEach(reset);
afterEach(reset);

type Mem = { motion: PaladinMotion };
const actOf = (m: unknown): PaladinActs => (m as Mem).motion.act;
const boneOf = (b: Float32Array, bone: number): number[] => Array.from(b.subarray(bone * 16, bone * 16 + 16));
/** A bone's pivot in the placed pose. */
const joint = (b: Float32Array, name: string): number[] => { const m = B[name] * 16; return [b[m + 12], b[m + 13], b[m + 14]]; };
/** Where a bone's bind point (or `p`, a point in the builder frame riding it) is in the placed pose. */
const at = (b: Float32Array, name: string, p?: readonly number[]): number[] => { const a = RIG.bs.at, i = B[name] * 3, o: [number, number, number] = [0, 0, 0]; onBone(b, B[name], (p ?? [a[i], a[i + 1], a[i + 2]]) as [number, number, number], o); return o; };
const ARMS = ['upperArmL', 'foreArmL', 'handL', 'upperArmR', 'foreArmR', 'handR'];
const armBones = (b: Float32Array): number[] => ARMS.flatMap((n) => boneOf(b, B[n]));
const worst = (a: number[], b: number[]): number => a.reduce((m, v, i) => Math.max(m, Math.abs(v - b[i])), 0);
const FIG = PALADIN_FIGURE;

/** A Paladin seen standing that then begins `anim` at `starts` (s), shown for `secs` of `dur` s each; `each` sees every frame with the seconds. */
function played(anim: number, dur: number, starts: number[], secs: number, o: Partial<BuiltIn> = {}, each?: (d: BuiltDrawn, t: number) => void, m = FIG.newMem()) {
  const s = idle(o);
  let d = FIG.draw(s, 1 / FPS, m);
  for (let k = 0; k <= Math.round(secs * FPS); k++) {
    const t = k / FPS, from = Math.max(-1, ...starts.filter((x) => x <= t + 1e-9)), since = t - from;
    s.anim = from >= 0 && since < dur ? anim : ANIM.Idle; s.animT = since;
    d = FIG.draw(s, 1 / FPS, m);
    each?.(d, t);
  }
  return { d, m, s };
}
/** The motion's pose after a frame: every angle that can leap (the trunk, the head, the arms, the hand points) as numbers. */
const angles = (m: unknown): number[] => { const p = (m as Mem).motion.pose; return [...p.hips, ...p.spine, ...p.head, ...p.arm, ...p.foot]; };

describe('the Paladin strikes', () => {
  it('three blows in a row use the strokes 0, 1, 2 and the fourth 0 again', () => {
    const m = FIG.newMem(), got: number[] = [], s = idle();
    FIG.draw(s, 1 / FPS, m);
    for (let n = 0; n < 4; n++) {
      for (let k = 0; k < 10; k++) { s.anim = ANIM.Melee; s.animT = k / FPS; FIG.draw(s, 1 / FPS, m); if (k === 1) got.push(actOf(m).stroke); }
      s.anim = ANIM.Idle; for (let k = 0; k < 20; k++) FIG.draw(s, 1 / FPS, m);
    }
    expect(got).toEqual([0, 1, 2, 0]);
  });

  it('first seen 0.1 s into a blow: stroke 0 at that instant\'s pose, as a Paladin that saw it from the start', () => {
    const late = FIG.newMem(), dl = FIG.draw(idle({ anim: ANIM.Melee, animT: 0.1 }), 1 / FPS, late);
    expect(actOf(late).stroke).toBe(0);
    const early = FIG.newMem();
    FIG.draw(idle(), 1 / FPS, early);
    let de!: BuiltDrawn;
    for (let k = 0; k <= 6; k++) de = FIG.draw(idle({ anim: ANIM.Melee, animT: k / FPS }), 1 / FPS, early);
    // the act's own memory is the same; the arm bones differ only by the shared motion's breath over those frames
    for (const k of ['blow', 'stroke', 'hand', 'act', 'glow'] as const) expect(actOf(late)[k], k).toBeCloseTo(actOf(early)[k], 6);
    expect(worst(armBones(dl.bones!), armBones(de.bones!))).toBeLessThan(0.02);
    // and it is no blend from standing: the right hand is already off its stance
    const calm = FIG.draw(idle(), 1 / FPS, FIG.newMem());
    expect(worst(boneOf(dl.bones!, B.handR), boneOf(calm.bones!, B.handR))).toBeGreaterThan(0.05);
  });

  it('`guard` s after the last blow the sword hand goes back to the stance\'s', () => {
    const calm = FIG.newMem();
    let still!: BuiltDrawn;
    const end = A.guard + A.settle + 0.1;
    const { d } = played(ANIM.Melee, 0.25, [0], end, {}, () => { still = FIG.draw(idle(), 1 / FPS, calm); });
    expect(actOf(calm).hand).toBe(0);
    // (the shared motion's own sway differs a hair between two Paladins drawn in step only when they are not: here they are;
    // what is left is the trunk's last settling, at the end of the nearly straight sword arm)
    expect(worst(boneOf(d.bones!, B.handR), boneOf(still.bones!, B.handR))).toBeLessThan(2e-3);
    // while on guard (just before `guard`) it is not
    const mid = played(ANIM.Melee, 0.25, [0], A.guard - 0.2);
    expect(mid.d.bones && worst(boneOf(mid.d.bones, B.handR), boneOf(still.bones!, B.handR))).toBeGreaterThan(0.05);
  });

  it('a second blow while the first is still going does not leap', () => {
    const w = FIG.newMem(), s = idle();
    FIG.draw(s, 1 / FPS, w);
    let last: number[] | null = null, most = 0;
    for (let k = 0; k < Math.round(2.2 * FPS); k++) {
      const t = k / FPS, since = t % 0.6;
      s.anim = t < 1.8 ? ANIM.Melee : ANIM.Idle; s.animT = t < 1.8 ? since : t - 1.8;
      FIG.draw(s, 1 / FPS, w);
      const now = [...(w as unknown as Mem).motion.pose.hand.slice(6, 9)];
      if (last && k > 5) most = Math.max(most, worst(last, now));
      last = now;
    }
    // (a blow's hand moves some units a second: a leap would be units in one frame)
    expect(most).toBeLessThan(0.2);
  });
});

describe('Judgement', () => {
  it('is Anim::Shoot: the sword hand is out at once and the muzzle leads the hand\'s way', () => {
    const m = FIG.newMem(), d = FIG.draw(idle({ anim: ANIM.Shoot, animT: 0 }), 1 / FPS, m);
    expect(actOf(m).act).toBe(2);
    expect(actOf(m).hand).toBeGreaterThan(0.99);
    const calm = FIG.draw(idle(), 1 / FPS, FIG.newMem());
    expect(worst(boneOf(d.bones!, B.handR), boneOf(calm.bones!, B.handR))).toBeGreaterThan(0.05);
    expect(d.anchors.muzzle!.every(Number.isFinite)).toBe(true);
  });
});

describe('the cast', () => {
  it('the cast level is above 0.5 at its peak and gone `castOut` after the anim ended', () => {
    const peak: number[] = [];
    let end = 0;
    const { m } = played(ANIM.Cast, A.anim, [0.3], 0.3 + A.anim + A.castOut + 0.05, {}, (d, t) => {
      peak.push(d.paint![PAINT_OF.cast]);
      if (Math.abs(t - (0.3 + A.anim + A.castOut)) < 1e-6) end = d.paint![PAINT_OF.cast];
    });
    expect(Math.max(...peak)).toBeGreaterThan(0.5);
    expect(end).toBeCloseTo(0, 6);
    expect(actOf(m).glow).toBeCloseTo(0, 6);
  });
});

describe('the Revivification Ritual', () => {
  const LEN = 4;
  const chan = (animT: number, o: Partial<BuiltIn> = {}): BuiltIn => idle({ anim: ANIM.Channel, animT, castLen: LEN, ...o });

  it('a Channel of unknown length is in its hold at first sight: kneeling at once', () => {
    const m = FIG.newMem();
    FIG.draw(idle({ anim: ANIM.Channel, animT: 0.1, castLen: undefined }), 1 / FPS, m);
    expect(actOf(m).ritual).toBe(1);
  });

  it('first seen in the hold it kneels at once, and the pose of `u` and of one `holdPeriod` later is the same', () => {
    const a = FIG.newMem(), b = FIG.newMem(), t0 = 1.5;
    const da = FIG.draw(chan(t0), 1 / FPS, a), pa = armBones(da.bones!), ha = joint(da.bones!, 'hips');
    expect(actOf(a).ritual).toBe(1);
    const db = FIG.draw(chan(t0 + A.holdPeriod), 1 / FPS, b);
    expect(worst(pa, armBones(db.bones!))).toBeLessThan(1e-5);
    expect(worst(ha, joint(db.bones!, 'hips'))).toBeLessThan(1e-5);
  });

  it('kneeling: the hips are down, both hands are claimed, the rune light is up', () => {
    const m = FIG.newMem(), d = FIG.draw(chan(2), 1 / FPS, m), calm = FIG.draw(idle(), 1 / FPS, FIG.newMem());
    expect(joint(d.bones!, 'hips')[1]).toBeLessThan(joint(calm.bones!, 'hips')[1] - 0.2);
    expect(Array.from((m as Mem).motion.pose.handOn)).toEqual([1, 1]);
    expect(d.paint![PAINT_OF.cast]).toBeGreaterThan(0.5);
  });

  it('the Channel cut at ten instants across the start, the hold and the release rises without a leap, the hips only going up', () => {
    const cuts = [0.05, 0.15, 0.3, 0.5, 1, 1.7, 2.6, 3.5, 3.8, 3.9];
    for (const cut of cuts) {
      const m = FIG.newMem(), s = chan(0);
      FIG.draw(s, 1 / FPS, m);
      let last: number[] | null = null, lastH = 0, rising = false, most = 0;
      for (let k = 0; k <= Math.round((cut + A.rise + 0.4) * FPS); k++) {
        const t = k / FPS;
        s.anim = t < cut ? ANIM.Channel : ANIM.Idle; s.animT = t < cut ? t : t - cut;
        const d = FIG.draw(s, 1 / FPS, m), now = angles(m), h = joint(d.bones!, 'hips')[1];
        if (last) { most = Math.max(most, worst(last.slice(0, 43), now.slice(0, 43))); if (rising) expect(h).toBeGreaterThan(lastH - 1e-3); }
        if (t >= cut) rising = true;
        last = now; lastH = h;
      }
      expect(most, `cut ${cut}`).toBeLessThan(0.35);
      expect(actOf(m).ritual).toBe(0);
    }
  });

  it('a new ritual begun while it still rises from a cut one goes on without a leap', () => {
    for (const again of [0.05, 0.2, 0.4]) {
      const m = FIG.newMem(), s = chan(0), cut = 1.7;
      FIG.draw(s, 1 / FPS, m);
      let last: number[] | null = null, most = 0;
      for (let k = 0; k <= Math.round((cut + again + 1.2) * FPS); k++) {
        const t = k / FPS, second = t >= cut + again;
        s.anim = t < cut || second ? ANIM.Channel : ANIM.Idle; s.animT = second ? t - cut - again : t < cut ? t : t - cut;
        FIG.draw(s, 1 / FPS, m);
        const now = angles(m);
        if (last) most = Math.max(most, worst(last.slice(0, 43), now.slice(0, 43)));
        last = now;
      }
      expect(most, `again ${again}`).toBeLessThan(0.35);
    }
    expect(CAST_START + CAST_RELEASE).toBeLessThan(LEN);
  });

  it('a Channel that ends eases the kneel out over `rise`, from where it was', () => {
    const m = FIG.newMem(), s = chan(1);
    FIG.draw(s, 1 / FPS, m);
    s.anim = ANIM.Idle;
    for (let k = 0; k < Math.round((A.rise / 2) * FPS); k++) FIG.draw(s, 1 / FPS, m);
    expect(actOf(m).ritual).toBeCloseTo(0.5, 1);
    for (let k = 0; k < Math.round(A.rise * FPS); k++) FIG.draw(s, 1 / FPS, m);
    expect(actOf(m).ritual).toBe(0);
  });
});

describe('every act: holding, long frames, no shield', () => {
  it('Frozen mid-stroke and mid-kneel hold the pose and every clock', () => {
    for (const [anim, at] of [[ANIM.Melee, 0.1], [ANIM.Channel, 1]] as const) {
      const m = FIG.newMem(), s = idle({ anim, animT: at, castLen: 4 });
      FIG.draw(s, 1 / FPS, m);
      for (let k = 0; k < 6; k++) { s.animT = at + k / FPS; FIG.draw(s, 1 / FPS, m); }
      const before = { ...actOf(m), carry: undefined }, bones = Array.from((FIG.draw(s, 0, m)).bones!);
      s.effects = 1 << EFFECT.Frozen;
      for (let k = 0; k < 30; k++) { s.animT += 1 / FPS; s.anim = ANIM.Idle; FIG.draw(s, 1 / FPS, m); }
      const after = { ...actOf(m), carry: undefined };
      expect(after.blow).toBe(before.blow); expect(after.ritual).toBe(before.ritual); expect(after.cast).toBe(before.cast); expect(after.lastAnim).toBe(before.lastAnim);
      const d = FIG.draw(s, 1 / FPS, m);
      expect(worst(Array.from(d.bones!).slice(HUMAN_BONES.length * 16, RIG.n * 16), bones.slice(HUMAN_BONES.length * 16, RIG.n * 16)) < 10).toBe(true);
      expect(worst(armBones(d.bones!), armBones(new Float32Array(bones)))).toBeLessThan(1e-6);
    }
  });

  it('a long frame, a frame of no time and a NaN frame leave every bone finite, in every act', () => {
    const acts: Partial<BuiltIn>[] = [{ anim: ANIM.Melee }, { anim: ANIM.Shoot }, { anim: ANIM.Cast }, { anim: ANIM.Channel, castLen: 4 }, { anim: ANIM.Channel, castLen: undefined }];
    for (const o of acts) for (const shield of [undefined, null] as const) {
      PALADIN_DEV.shield = shield;
      const m = FIG.newMem(), s = idle(o);
      for (const dt of [1 / 60, 0, 0.5, NaN, -1, 1 / 30, 0.5]) {
        s.animT += 0.1;
        const d = FIG.draw(s, dt, m);
        expect(d.bones!.every(Number.isFinite), JSON.stringify(o)).toBe(true);
        expect(Number.isFinite(d.paint![PAINT_OF.cast])).toBe(true);
      }
    }
  });
});

// ---- the pose-dependent tests: Fable's, once the poses are set (numbers from the plan)
describe('pose-dependent (Fable)', () => {
  /** Blow number `n` (stroke `n`) alone after the ones before it have settled; `each` sees every frame of it with the seconds since it began. */
  const blowN = (n: number, secs: number, each: (d: BuiltDrawn, t: number) => void): void => {
    const gap = A.guard + A.settle + 0.5, starts = Array.from({ length: n + 1 }, (_, i) => i * gap);
    const m = FIG.newMem();
    played(ANIM.Melee, 0.25, starts, n * gap + secs, {}, (d, t) => { if (t >= n * gap - 1e-9) { expect(actOf(m).stroke).toBe(n); each(d, t - n * gap); } }, m);
  };

  it('the sword\'s tip travels at least 1 unit during `cut`, in every stroke', () => {
    for (let n = 0; n < 3; n++) {
      let way = 0, last: number[] | null = null;
      blowN(n, A.wind + A.cut, (d, t) => {
        const tip = [...d.anchors.muzzle!];
        if (last && t > A.wind - 1e-9) way += Math.hypot(tip[0] - last[0], tip[1] - last[1], tip[2] - last[2]);
        last = tip;
      });
      expect(way, `stroke ${n}`).toBeGreaterThan(1);
    }
  });

  it('the step\'s front foot goes forward with the blow and is back on its stance point `recover` after it, in every stroke', () => {
    const toe = (d: BuiltDrawn): number[] => at(d.bones!, 'toeL');
    for (let n = 0; n < 3; n++) {
      let home: number[] = [], far = 0, end: number[] = [];
      const done = A.wind + A.cut + A.follow + A.recover;
      blowN(n, done, (d, t) => {
        if (t < 1e-9) home = toe(d);
        far = Math.max(far, toe(d)[0] - home[0]);
        end = toe(d);
      });
      // (anchors and bones are in the aim's frame: ahead is +x)
      expect(far, `stroke ${n}`).toBeGreaterThan(0.15);
      expect(worst(end, home), `stroke ${n}`).toBeLessThan(0.01);
    }
  });
  it('Judgement at animT 0: the vector hand to muzzle is within 0.15 rad of the aim, for four aims, and within 0.3 with the torso twisted to its limit', () => {
    /** The angle between the aim and the way from the hand to the tip, a Paladin that stood aiming `from` releasing at `aim` (the anchors are in the aim's frame: ahead is +x). */
    const off = (from: number, aim: number): number => {
      const m = FIG.newMem(), s = idle({ aim: from });
      for (let k = 0; k < 30; k++) FIG.draw(s, 1 / FPS, m);
      s.aim = aim; s.anim = ANIM.Shoot; s.animT = 0;
      const d = FIG.draw(s, 1 / FPS, m), h = d.anchors.hand, t = d.anchors.muzzle!;
      return Math.acos((t[0] - h[0]) / Math.hypot(t[0] - h[0], t[1] - h[1], t[2] - h[2]));
    };
    for (const aim of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) expect(off(aim, aim), `aim ${aim}`).toBeLessThan(0.15);
    // the trunk turned from the legs as far as it goes standing, to either side, and beyond (the legs follow)
    for (const turn of [0.21, -0.21, 0.3, -0.3, 1]) expect(off(0, turn), `turned ${turn}`).toBeLessThan(0.3);
    // released 0.5 s after a blow: what the stroke's hand was carries nothing into the thrust
    const m = FIG.newMem(), s = idle({ aim: 0 });
    for (let k = 0; k < 30; k++) FIG.draw(s, 1 / FPS, m);
    s.anim = ANIM.Melee; s.animT = 0;
    for (let k = 0; k < 0.5 * FPS; k++) { FIG.draw(s, 1 / FPS, m); s.animT += 1 / FPS; if (s.animT > 0.25) { s.anim = ANIM.Idle; s.animT = 0; } }
    s.anim = ANIM.Shoot; s.animT = 0;
    const d = FIG.draw(s, 1 / FPS, m), h = d.anchors.hand, t = d.anchors.muzzle!;
    expect(Math.acos((t[0] - h[0]) / Math.hypot(t[0] - h[0], t[1] - h[1], t[2] - h[2])), 'after a blow').toBeLessThan(0.15);
  });
  it('ritual at the end of start: the rear knee\'s bone is under 0.15 units, both hands within 0.03 of the hilt, the tip under 0.05 units above the floor, the head\'s nod over 0.3 rad', () => {
    const { d, m } = played(ANIM.Channel, 4, [0], CAST_START + 2 / FPS, { castLen: 4 });
    const b = d.bones!;
    expect(actOf(m).ritual).toBe(1);
    // the rear (right) knee is on the floor, not in it; the front foot stays flat
    const knee = at(b, 'shinR')[1];
    expect(knee).toBeLessThan(0.15); expect(knee).toBeGreaterThan(0.03);
    expect(at(b, 'toeL')[1]).toBeLessThan(0.01);
    // both palms on the hilt: the cross guard's middle down to the pommel (the sword part's own frame: the blade along +y, the grip at the origin)
    const blade = GEAR_BASE + GEAR_SLOT.blade, hi: [number, number, number] = [0, 0, 0], lo: [number, number, number] = [0, 0, 0];
    onBone(b, blade, SWORD.base, hi); onBone(b, blade, [0, SWORD.base[1] - SWORD.grip - 0.05, 0], lo);
    const toHilt = (p: number[]): number => {
      const ax = lo[0] - hi[0], ay = lo[1] - hi[1], az = lo[2] - hi[2], u = Math.max(0, Math.min(1, ((p[0] - hi[0]) * ax + (p[1] - hi[1]) * ay + (p[2] - hi[2]) * az) / (ax * ax + ay * ay + az * az)));
      return Math.hypot(p[0] - hi[0] - ax * u, p[1] - hi[1] - ay * u, p[2] - hi[2] - az * u);
    };
    expect(toHilt(at(b, 'handR', PALM_R))).toBeLessThan(0.03);
    expect(toHilt(at(b, 'handL', GRIP_L))).toBeLessThan(0.03);
    // folded as in prayer: the left fist over the right one, each forearm coming from its own side
    expect(at(b, 'handL', GRIP_L)[1]).toBeGreaterThan(at(b, 'handR', PALM_R)[1] + 0.08);
    expect(at(b, 'foreArmL')[2]).toBeLessThan(at(b, 'handL')[2]); expect(at(b, 'foreArmR')[2]).toBeGreaterThan(at(b, 'handR')[2]);
    // the point on the floor, the blade near upright
    const tip = d.anchors.muzzle![1];
    expect(tip).toBeLessThan(0.05); expect(tip).toBeGreaterThan(-0.05);
    expect(hi[1] - tip).toBeGreaterThan(0.8);
    expect((m as Mem).motion.pose.head[1]).toBeGreaterThan(0.3);
  });

  it('kneeling, the shield is planted at the left side: its point at the floor (within 0.05), upright (within 0.2 rad), its face out to the left, off the forearm; standing again it is back on the arm; a kneel cut short brings it back without a leap', () => {
    const slot = (GEAR_BASE + GEAR_SLOT.shield) * 16, shield = (b: Float32Array) => ({ point: onBone(b, GEAR_BASE + GEAR_SLOT.shield, [0, SHIELD.point, 0], [0, 0, 0]), up: [b[slot + 4], b[slot + 5], b[slot + 6]], face: [b[slot + 8], b[slot + 9], b[slot + 10]], strap: [b[slot + 12], b[slot + 13], b[slot + 14]] });
    const dist = (p: number[], q: number[]): number => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
    const hold = played(ANIM.Channel, 4, [0], CAST_START + 2 / FPS, { castLen: 4 }), h = shield(hold.d.bones!);
    expect(Math.abs(h.point[1])).toBeLessThan(0.05);
    expect(Math.acos(h.up[1])).toBeLessThan(0.2);
    // (model frame: front +x, right +z) the face looks left, the point stands left of the figure's middle, the forearm is away at the hilt
    expect(h.face[2]).toBeLessThan(-0.8); expect(h.point[2]).toBeLessThan(-0.3);
    expect(dist(h.strap, at(hold.d.bones!, 'handL'))).toBeGreaterThan(0.3);
    // a ritual cut in the start, the hold and the release: the shield's point never leaps, and ends on the arm where a Paladin that never knelt has it
    const calm = shield(FIG.draw(idle(), 1 / FPS, FIG.newMem()).bones!);
    for (const cut of [0.1, 0.25, 1.5, 3.9]) {
      let last: number[] | null = null, most = 0;
      const { d } = played(ANIM.Channel, cut, [0], cut + A.rise + 1.5, { castLen: 4 }, (dd) => { const p = shield(dd.bones!).point; if (last) most = Math.max(most, dist(p, last)); last = [...p]; });
      expect(most, `cut ${cut}`).toBeLessThan(0.12);
      // (the two stand at different instants of their idle sway: a few hundredths at the shield's point)
      expect(dist(shield(d.bones!).point, calm.point), `cut ${cut}`).toBeLessThan(0.04);
    }
  });

  it('the sword\'s grip runs through the closed right fist in the stand, mid-stroke and kneeling: the finger plates lie round its axis on three sides and the back of the hand on the fourth, no plate in it', () => {
    // (the user: "the hand does not grip the sword, the sword just somehow is stuck to the open hand")
    const plate = testPaladinSkin().plate, pos = plate.position, fingers: number[] = [], hand: number[] = [];
    for (let k = 0; k < pos.length / 3; k++) { const bone = plate.skinIndex[k * 4]; if (bone === B.fingersR) fingers.push(k); else if (bone === B.handR) hand.push(k); }
    expect(fingers.length).toBeGreaterThan(100);
    const gripped = (b: Float32Array, pose: string): void => {
      // a plate point in the sword's own frame (x: its flat's normal, from the back of the hand through the palm; y: along the grip, the blade +; z: its edge's way, to the fingers' front)
      const s = (GEAR_BASE + GEAR_SLOT.blade) * 16, q: [number, number, number] = [0, 0, 0];
      const inSword = (bone: number, k: number): number[] => {
        onBone(b, bone, [pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]], q);
        return [0, 1, 2].map((c) => (q[0] - b[s + 12]) * b[s + c * 4] + (q[1] - b[s + 13]) * b[s + c * 4 + 1] + (q[2] - b[s + 14]) * b[s + c * 4 + 2]);
      };
      // the finger plates along the grip's middle (the fist is as wide as the grip is long)
      const F = fingers.map((k) => inSword(B.fingersR, k)).filter((p) => Math.abs(p[1]) < SWORD.grip / 2 - 0.01), off = F.map((p) => Math.hypot(p[0], p[2]));
      expect(F.length, pose).toBeGreaterThan(50);
      // none in the grip (its half thickness is 0.0134, and that is the way the nearest plate lies: under it), all close round it
      expect(Math.min(...off), pose).toBeGreaterThan(0.0145);
      expect(Math.max(...off), pose).toBeLessThan(0.075);   // (the furthest: the knuckles, over the back of the hand)
      // before it (the fingers' front), under it (the fingers' middle) and behind it (the tips, tucked toward the heel)
      expect(F.some((p) => p[2] > 0.02 && Math.abs(p[0]) < 0.012), pose + ': front').toBe(true);
      expect(F.some((p) => p[0] > 0.016 && Math.abs(p[2]) < 0.012), pose + ': under').toBe(true);
      expect(F.some((p) => p[2] < -0.014 && p[0] > 0), pose + ': tips').toBe(true);
      // and the back of the hand's plate on the other side of it
      expect(hand.map((k) => inSword(B.handR, k)).some((p) => p[0] < -0.04 && Math.abs(p[1]) < 0.03 && Math.abs(p[2]) < 0.03), pose + ': back').toBe(true);
    };
    gripped(FIG.draw(idle(), 1 / FPS, FIG.newMem()).bones!, 'stand');
    gripped(played(ANIM.Melee, 0.25, [0], A.wind + A.cut).d.bones!, 'stroke');
    gripped(played(ANIM.Channel, 4, [0], CAST_START + 2 / FPS, { castLen: 4 }).d.bones!, 'ritual');
  });
});
