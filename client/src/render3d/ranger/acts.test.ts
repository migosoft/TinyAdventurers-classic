// The Ranger's acts (#486 stage 3): shoot, melee and cast as the figure draws them, frame by frame at 60 fps.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ANIM, EFFECT } from '../../generated/defs';
import type { BuiltDrawn, BuiltIn, V3 } from '../built';
import { BOW } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { HUMAN } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { B, GEAR_BASE, RIG } from './body';
import { RANGER_DEV, RANGER_FIGURE } from './figure';
import { PAINT_OF } from './paint';
import { RANGER_ACT, RANGER_MOTION, RANGER_STANCE, type RangerMotion } from './pose';

const A = RANGER_ACT, FPS = 60, ANIM_FOR = 0.25;
const idle = (o: Partial<BuiltIn> = {}): BuiltIn => ({ anim: ANIM.Idle, animT: 0, effects: 0, flags: 0, aim: 0, look: null, x: 3, z: 4, ...o });
const reset = (): void => { RANGER_DEV.ranged = undefined; RANGER_DEV.melee = undefined; RANGER_DEV.outline = false; RANGER_DEV.hood = false; };
beforeEach(reset);
afterEach(reset);

type Mem = { motion: RangerMotion };
const actOf = (m: unknown) => (m as Mem).motion.act;
/** A slot bone's place in the model frame. */
const slotAt = (b: Float32Array, slot: number): V3 => { const k = (GEAR_BASE + slot) * 16; return [b[k + 12], b[k + 13], b[k + 14]]; };
const slotOf = (b: Float32Array, slot: number): number[] => Array.from(b.subarray((GEAR_BASE + slot) * 16, (GEAR_BASE + slot) * 16 + 16));
const boneOf = (b: Float32Array, bone: number): number[] => Array.from(b.subarray(bone * 16, bone * 16 + 16));
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** Where the string lies in the drawing hand: a rest point on the right hand's bone. */
const HOOK: V3 = (() => {
  const at = RIG.bs.at, f = B.fingersR * 3, s = Math.sin(HUMAN.armOut), c = Math.cos(HUMAN.armOut);
  return [at[f] - s * A.hook[0] + c * A.hook[1], at[f + 1] - c * A.hook[0] - s * A.hook[1], at[f + 2]];
})();

/**
 * A Ranger seen standing, that then begins `anim` (the server shows it for 0.25 s, then idle) and is drawn at 60 fps for `secs`;
 * `each` sees every frame with the seconds since the act began. `again`: further starts of the same anim (s).
 */
function acted(anim: number, secs: number, o: Partial<BuiltIn> = {}, each?: (d: BuiltDrawn, m: unknown, t: number) => void, again: number[] = [], m = RANGER_FIGURE.newMem()) {
  const s = idle(o), starts = [0, ...again];
  let d = RANGER_FIGURE.draw(s, 1 / FPS, m);
  for (let k = 0; k <= Math.round(secs * FPS); k++) {
    const t = k / FPS, since = t - Math.max(...starts.filter((x) => x <= t + 1e-9));
    s.anim = since < ANIM_FOR ? anim : ANIM.Idle; s.animT = since < ANIM_FOR ? since : since - ANIM_FOR;
    d = RANGER_FIGURE.draw(s, 1 / FPS, m);
    each?.(d, m, t);
  }
  return { d, m, s };
}

describe('the Ranger shoots', () => {
  it('lays the cloak over the Rapier\'s sheath where the shot\'s turned chest puts it: the sheath swing sits on the columns cape.sheath names', () => {
    const C = RANGER_STANCE.cape, o = new Float64Array(9), m = RANGER_FIGURE.newMem(), mo = (m as Mem).motion;
    const w = (c: number, under: number) => Math.max(0, 1 - Math.abs(c - under) / C.sheathOver);
    const s = idle({ anim: ANIM.Shoot });
    for (let k = 0; k < 20; k++) RANGER_FIGURE.draw(s, 1 / FPS, m);
    // the chest's turn over the hips, read from the pose the figure was drawn with
    const turn = mo.pose.spine[0] + mo.pose.spine[3] - RANGER_STANCE.spine[0] - RANGER_STANCE.spine[3], under = 1 + turn * C.sheathBy;
    expect(turn).toBeGreaterThan(0.5);
    // columns 1 to 3 have no arm share: bone x = hang + sheath * weight + the cloth link's bend
    for (let c = 1; c <= 3; c++) for (let r = 0; r < 4; r++) {
      mo.pose.extra(B[`cape${c}${r}`], o);
      const bend = mo.cape[c][r * 2 + 1] * RANGER_MOTION.cloth.bend[r];
      expect(-Math.asin(o[7])).toBeCloseTo(C.hang[c][r][0] + C.sheath[r] * w(c, under) + bend, 6);
    }
    // it sits on the right half: nothing on column 1, something on 3
    expect(w(1, under)).toBe(0);
    expect(w(3, under)).toBeGreaterThan(0);
  });

  it('standing still the bow lies level in the resting hand; walking and a shot\'s arms take it out of that hold smoothly, and it comes back', () => {
    const m = RANGER_FIGURE.newMem(), s = idle();
    /** The bow's upper limb's rise (model frame: up is y), 0 level, 1 upright. */
    const rise = (d: BuiltDrawn): number => d.bones![(GEAR_BASE + GEAR_SLOT.bowGrip) * 16 + 5];
    let d = RANGER_FIGURE.draw(s, 1 / FPS, m);
    for (let k = 0; k < 30; k++) d = RANGER_FIGURE.draw(s, 1 / FPS, m);
    expect(actOf(m).rest).toBe(1);
    expect(Math.abs(rise(d))).toBeLessThan(0.17);
    // it walks off: the hold goes with the gait, no frame jumps
    s.anim = ANIM.Move;
    let last = actOf(m).rest, step = 0;
    for (let k = 0; k < 90; k++) { s.x += 7 / 10 / FPS; d = RANGER_FIGURE.draw(s, 1 / FPS, m); step = Math.max(step, Math.abs(actOf(m).rest - last)); last = actOf(m).rest; }
    expect(last).toBeLessThan(0.05);
    expect(step).toBeLessThan(0.12);
    expect(rise(d)).toBeGreaterThan(0.4);
    // it stops, and the bow comes down again
    s.anim = ANIM.Idle;
    for (let k = 0; k < 120; k++) d = RANGER_FIGURE.draw(s, 1 / FPS, m);
    expect(actOf(m).rest).toBeGreaterThan(0.95);
    // a shot: the hold is the shooting one while the bow is up, and the resting one again after it is lowered
    const shot = acted(ANIM.Shoot, 1, {}, undefined, [], m);
    expect(actOf(shot.m).rest).toBe(0);
    const after = acted(ANIM.Idle, A.lower + A.relax + A.settle + 1, {}, undefined, [], m);
    expect(actOf(after.m).rest).toBeGreaterThan(0.95);
  });

  it('first seen 0.1 s into a shot: the arrow is gone and the string is at rest, the bow up on the aim', () => {
    const m = RANGER_FIGURE.newMem(), d = RANGER_FIGURE.draw(idle({ anim: ANIM.Shoot, animT: 0.1 }), 1 / FPS, m), b = d.bones!;
    expect(d.show! & GEAR_BIT.arrow).toBe(0);
    expect(actOf(m).draw).toBe(0);
    expect(dist(slotAt(b, GEAR_SLOT.stringUp), onBone(b, GEAR_BASE, BOW.bow.nock, [0, 0, 0]))).toBeLessThan(1e-4);
    // no blend from standing: the bow hand is already out ahead (model x), at the shoulders' height
    const grip = slotAt(b, GEAR_SLOT.bowGrip);
    expect(grip[0]).toBeGreaterThan(0.6);
    expect(grip[1]).toBeGreaterThan(1.25);
  });

  it('starts at full draw and lets the string snap forward; the arrow has left at once', () => {
    const draws: number[] = [];
    acted(ANIM.Shoot, 0.2, {}, (d, m, t) => { draws.push(actOf(m).draw); if (t < A.nock) expect(d.show! & GEAR_BIT.arrow).toBe(0); });
    expect(draws[0]).toBeGreaterThan(0.7);
    expect(draws[Math.round((A.release + 0.02) * FPS)]).toBe(0);
    // (the full draw is as long as the bow arm reaches, which the breathing chest moves a hair)
    for (let i = 1; i < draws.length; i++) expect(draws[i]).toBeLessThanOrEqual(draws[i - 1] + 0.01);
  });

  it('nocks a new arrow and waits at the half draw; `lower` s after the last shot the bow goes down to the stance', () => {
    const { d, m } = acted(ANIM.Shoot, A.half + 0.02);
    expect(d.show! & GEAR_BIT.arrow).not.toBe(0);
    expect(actOf(m).draw).toBeCloseTo(A.halfDraw, 5);
    // a Ranger that never shot, drawn in step: its bow arm is where the shooter's comes back to
    const calm = RANGER_FIGURE.newMem(), shooter = RANGER_FIGURE.newMem();
    let still: BuiltDrawn | null = null;
    const after = A.lower + A.relax + A.settle + 0.05;
    RANGER_FIGURE.draw(idle(), 1 / FPS, calm);
    const end = acted(ANIM.Shoot, after, {}, () => { still = RANGER_FIGURE.draw(idle(), 1 / FPS, calm); }, [], shooter);
    // (the shooter was drawn last: `still`'s bones are the other memory's own array)
    expect(actOf(shooter).draw).toBe(0);
    expect(end.d.show! & GEAR_BIT.arrow).toBe(0);
    const a = boneOf(end.d.bones!, B.handL), c = boneOf(still!.bones!, B.handL);
    for (let i = 0; i < 16; i++) expect(a[i]).toBeCloseTo(c[i], 4);
  });

  it('keeps the string in the drawing hand whenever an arrow is on it: standing, aiming off the legs, running, with the longbow', () => {
    const check = (o: Partial<BuiltIn>, run = 0): void => {
      let seen = 0;
      const s0 = { ...o };
      acted(ANIM.Shoot, A.lower + A.relax, s0, (d, m) => {
        if (!actOf(m).arrow) return;
        seen++;
        expect(dist(slotAt(d.bones!, GEAR_SLOT.stringUp), onBone(d.bones!, B.handR, HOOK, [0, 0, 0]))).toBeLessThan(0.01);
      }, [0.7, 1.4]);
      expect(seen).toBeGreaterThan(100);
      void run;
    };
    check({});
    check({ aim: 0.5 });
    check({ weapon: 'weapon_bow_2' });
    // running east while it aims north-east
    const m = RANGER_FIGURE.newMem(), s = idle({ aim: -0.7, anim: ANIM.Move });
    RANGER_FIGURE.draw(s, 1 / FPS, m);
    let seen = 0;
    for (let k = 0; k < 3 * FPS; k++) {
      const t = k / FPS;
      s.x += 72 / FPS / 16; s.anim = t < ANIM_FOR ? ANIM.Shoot : ANIM.Move; s.animT = t;
      const d = RANGER_FIGURE.draw(s, 1 / FPS, m);
      expect(d.bones!.every(Number.isFinite)).toBe(true);
      if (!actOf(m).arrow) continue;
      seen++;
      expect(dist(slotAt(d.bones!, GEAR_SLOT.stringUp), onBone(d.bones!, B.handR, HOOK, [0, 0, 0]))).toBeLessThan(0.01);
    }
    expect(seen).toBeGreaterThan(100);
  });

  it('the muzzle is the bow\'s arrow rest: at the shot it lies ahead of the left hand, on the aim', () => {
    for (const aim of [0, 0.6, -0.6]) {
      const m = RANGER_FIGURE.newMem();
      RANGER_FIGURE.draw(idle({ aim }), 1 / FPS, m);
      const d = RANGER_FIGURE.draw(idle({ aim, anim: ANIM.Shoot }), 1 / FPS, m), b = d.bones!, at = RIG.bs.at, h = B.handL * 3;
      const muzzle = d.anchors.muzzle!, wrist = onBone(b, B.handL, [at[h], at[h + 1], at[h + 2]], [0, 0, 0]), eyes = d.anchors.eyes!;
      expect(muzzle).toEqual(onBone(b, GEAR_BASE, BOW.bow.rest, [0, 0, 0]));
      // the model's front (+x) is the legs' heading `d.yaw`; the aim lies `aim - yaw` to its right (+z)
      const off = aim - d.yaw, ahead = (p: V3) => p[0] * Math.cos(off) + p[2] * Math.sin(off), aside = (p: V3) => -p[0] * Math.sin(off) + p[2] * Math.cos(off);
      expect(ahead(muzzle)).toBeGreaterThan(ahead(wrist));
      expect(ahead(muzzle)).toBeGreaterThan(ahead(eyes) + 0.5);
      // the arrow's line (nock to rest) runs along the aim, past the face
      const nock = slotAt(b, GEAR_SLOT.stringUp);
      expect(Math.abs(aside(muzzle) - aside(nock))).toBeLessThan(0.03);
      expect(Math.abs(aside(nock) - aside(eyes))).toBeLessThan(0.12);
    }
  });

  it('Frozen mid-shot holds the string, the arrow and every bone; it goes on from there', () => {
    const { d, m, s } = acted(ANIM.Shoot, 0.6);
    const bones = Float32Array.from(d.bones!), draw = actOf(m).draw, shot = actOf(m).shot;
    expect(draw).toBeGreaterThan(0);
    s.effects = 1 << EFFECT.Frozen;
    for (let i = 0; i < 30; i++) RANGER_FIGURE.draw(s, 1 / FPS, m);
    expect(Array.from(d.bones!)).toEqual(Array.from(bones));
    expect(actOf(m).draw).toBe(draw);
    expect(actOf(m).shot).toBe(shot);
    expect(d.show! & GEAR_BIT.arrow).not.toBe(0);
    s.effects = 0;
    RANGER_FIGURE.draw(s, 1 / FPS, m);
    expect(actOf(m).shot).toBeCloseTo(shot + 1 / FPS, 6);
  });

  it('a long frame and a frame of no time leave no NaN, and no joint leaps while the bow goes up and down', () => {
    const m = RANGER_FIGURE.newMem(), s = idle({ anim: ANIM.Shoot });
    for (const dt of [0.016, 0, 0.5, NaN, 0.016]) expect(RANGER_FIGURE.draw({ ...s, animT: 0.05 }, dt, m).bones!.every(Number.isFinite)).toBe(true);
    // from the nocking on (the snap of the shot itself is at once by design): the hands and elbows move a little per frame
    const joints = [B.handL, B.foreArmL, B.handR, B.foreArmR], last = joints.map((): V3 => [0, 0, 0]);
    let worst = 0;
    acted(ANIM.Shoot, A.lower + A.relax + A.settle + 0.3, {}, (d, _m, t) => {
      joints.forEach((j, i) => {
        const at = RIG.bs.at, p = onBone(d.bones!, j, [at[j * 3], at[j * 3 + 1], at[j * 3 + 2]], [0, 0, 0]);
        if (t > A.release + A.hold + 0.02) worst = Math.max(worst, dist(p, last[i]));
        last[i] = p;
      });
    });
    // (the fastest is the hand between the quiver and the string: about 0.1 units a frame)
    expect(worst).toBeLessThan(0.14);
  });
});

describe('the Ranger strikes', () => {
  const bowBits = GEAR_BIT.bow | GEAR_BIT.longbow | GEAR_BIT.string | GEAR_BIT.quiver | GEAR_BIT.arrow;

  it('first seen mid-blow the blade is in the right hand, out ahead; any melee weapon shows a blade and never throws', () => {
    for (const meleeWeapon of [undefined, 'weapon_knife', 'weapon_big_hammer', 'weapon_duel_sword']) {
      const m = RANGER_FIGURE.newMem(), d = RANGER_FIGURE.draw(idle({ anim: ANIM.Melee, animT: 0.1, meleeWeapon }), 1 / FPS, m), b = d.bones!;
      expect(b.every(Number.isFinite)).toBe(true);
      expect(d.show! & (GEAR_BIT.rapier | GEAR_BIT.knife)).not.toBe(0);
      expect(actOf(m).inHand).toBe(true);
      expect(slotOf(b, GEAR_SLOT.blade)).not.toEqual(slotOf(b, GEAR_SLOT.sheath));
      expect(dist(slotAt(b, GEAR_SLOT.blade), d.anchors.hand)).toBeLessThan(0.15);
      expect(slotAt(b, GEAR_SLOT.blade)[0]).toBeGreaterThan(0.5);
    }
  });

  it('a melee-only loadout strikes without a bow, the left hand free', () => {
    const { d } = acted(ANIM.Melee, 0.1, { weapon: 'weapon_knife', meleeWeapon: 'weapon_knife' });
    expect(d.show! & bowBits).toBe(0);
    expect(d.show! & GEAR_BIT.knife).not.toBe(0);
  });

  it('lunges with a step in and comes back: the front foot and the hips go forward and return', () => {
    const at = RIG.bs.at, toe = B.toeL * 3, hip = B.hips * 3;
    const foot = (d: BuiltDrawn) => onBone(d.bones!, B.toeL, [at[toe], at[toe + 1], at[toe + 2]], [0, 0, 0])[0], hips = (d: BuiltDrawn) => onBone(d.bones!, B.hips, [at[hip], at[hip + 1], at[hip + 2]], [0, 0, 0]);
    const rest = RANGER_FIGURE.draw(idle(), 1 / FPS, RANGER_FIGURE.newMem()), f0 = foot(rest), h0 = hips(rest).slice();
    const out = acted(ANIM.Melee, A.lunge).d;
    expect(foot(out) - f0).toBeGreaterThan(0.15);
    expect(hips(out)[0] - h0[0]).toBeGreaterThan(0.08);
    expect(hips(out)[1]).toBeLessThan(h0[1] - 0.03);
    const back = acted(ANIM.Melee, A.lunge + A.recover + 0.1).d;
    expect(foot(back) - f0).toBeLessThan(0.01);
    expect(hips(back)[0] - h0[0]).toBeLessThan(0.01);
  });

  it('keeps the blade out between blows and sheathes it `sheathe` s after the last one', () => {
    let out = 0;
    const { d, m } = acted(ANIM.Melee, 0.6 + A.sheathe - 0.05, {}, (_d, mem) => { if (!actOf(mem).inHand) out++; }, [0.6]);
    expect(out).toBe(0);
    expect(slotOf(d.bones!, GEAR_SLOT.blade)).not.toEqual(slotOf(d.bones!, GEAR_SLOT.sheath));
    expect(actOf(m).inHand).toBe(true);
    const put = acted(ANIM.Melee, A.sheathe + A.stow + 0.02);
    expect(actOf(put.m).inHand).toBe(false);
    expect(slotOf(put.d.bones!, GEAR_SLOT.blade)).toEqual(slotOf(put.d.bones!, GEAR_SLOT.sheath));
    // the hand has brought it there: the grip is by the sheath's mouth when it lets go
    const near = acted(ANIM.Melee, A.sheathe + A.stow - 0.02).d;
    expect(dist(slotAt(near.bones!, GEAR_SLOT.blade), slotAt(near.bones!, GEAR_SLOT.sheath))).toBeLessThan(0.08);
  });

  it('the right hand does one thing: a blow lets the string go, a shot puts the blade away', () => {
    const m = RANGER_FIGURE.newMem();
    acted(ANIM.Shoot, A.half + 0.1, {}, undefined, [], m);
    expect(actOf(m).arrow).toBe(true);
    const s = idle({ anim: ANIM.Melee });
    let d = RANGER_FIGURE.draw(s, 1 / FPS, m);
    expect(actOf(m).arrow).toBe(false);
    expect(actOf(m).draw).toBe(0);
    expect(actOf(m).inHand).toBe(true);
    expect(d.show! & GEAR_BIT.arrow).toBe(0);
    d = RANGER_FIGURE.draw(idle({ anim: ANIM.Shoot }), 1 / FPS, m);
    expect(actOf(m).inHand).toBe(false);
    expect(slotOf(d.bones!, GEAR_SLOT.blade)).toEqual(slotOf(d.bones!, GEAR_SLOT.sheath));
  });
});

describe('the Ranger casts', () => {
  it('raises the right hand and the paint\'s cast level, which is gone `castOut` s after the anim ended', () => {
    const rest = RANGER_FIGURE.draw(idle(), 1 / FPS, RANGER_FIGURE.newMem()).anchors.hand[1];
    let top = 0;
    const { d } = acted(ANIM.Cast, A.cast, {}, (f) => { top = Math.max(top, f.paint![PAINT_OF.cast]); });
    expect(top).toBeGreaterThan(0.5);
    expect(d.anchors.hand[1]).toBeGreaterThan(rest + 0.3);
    const end = acted(ANIM.Cast, A.cast + A.castOut + 0.02).d;
    expect(end.paint![PAINT_OF.cast]).toBe(0);
    expect(end.anchors.hand[1]).toBeCloseTo(rest, 1);
  });

  it('first seen mid-cast it shows the gesture at once; a cast lets the string go but keeps a drawn blade', () => {
    const d = RANGER_FIGURE.draw(idle({ anim: ANIM.Cast, animT: 0.2 }), 1 / FPS, RANGER_FIGURE.newMem());
    expect(d.paint![PAINT_OF.cast]).toBeGreaterThan(0.5);
    expect(d.anchors.hand[1]).toBeGreaterThan(1.2);
    const m = RANGER_FIGURE.newMem();
    acted(ANIM.Melee, 0.4, {}, undefined, [], m);
    RANGER_FIGURE.draw(idle({ anim: ANIM.Cast }), 1 / FPS, m);
    expect(actOf(m).inHand).toBe(true);
    const n = RANGER_FIGURE.newMem();
    acted(ANIM.Shoot, A.half + 0.1, {}, undefined, [], n);
    RANGER_FIGURE.draw(idle({ anim: ANIM.Cast }), 1 / FPS, n);
    expect(actOf(n).arrow).toBe(false);
  });
});
