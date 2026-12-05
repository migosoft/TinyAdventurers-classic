import { describe, expect, it } from 'vitest';
import { newHumanPose, placeHuman, type HumanPose } from '../human/skeleton';
import { onBone } from '../skin/bones';
import type { V } from '../skin/sdf';
import { BOW } from '../gear/shapes';
import { GEAR_BIT, GEAR_PARTS } from '../gear/table';
import { B, BONES, FACE, GEAR_BASE, GEAR_SLOTS, RANGER_BUILD, RIG } from './body';
import { placeGear, RANGER_STANCE, standStance } from './pose';

type Gear = Parameters<typeof placeGear>[2];
// (`rest` 1: the standing Ranger's bow lies in the resting hand)
const DEF: Gear = { ranged: 'bow', blade: 'rapier', draw: 0, inHand: false, rest: 1 };
const SLOT = Object.fromEntries(GEAR_SLOTS.map((k, i) => [k, GEAR_BASE + i])) as Record<(typeof GEAR_SLOTS)[number], number>;
const DEG = 180 / Math.PI;

/** The stance placed with its gear; `change` may alter the pose before it is placed. */
function stand(o: Gear = DEF, change?: (pose: HumanPose) => void) {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, o.ranged !== null);
  change?.(pose);
  placeHuman(RIG, pose, bones);
  // the joints' places, read before the next figure is placed on the same rig
  const joints = Float64Array.from(RIG.bs.wp);
  const show = placeGear(RIG, bones, o);
  return { pose, bones, show, joints };
}
/** A rest point carried by a bone, in the builder frame (left, up, front). */
function carried(bones: Float32Array, bone: number, p: V): V {
  const m = onBone(bones, bone, p, [0, 0, 0]);
  return [-m[2], m[1], m[0]];
}
const joint = (j: Float64Array, name: string): V => [j[B[name] * 3], j[B[name] * 3 + 1], j[B[name] * 3 + 2]];
const dist = (a: V, b: V) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const bindOf = (name: string): V => [RIG.bs.at[B[name] * 3], RIG.bs.at[B[name] * 3 + 1], RIG.bs.at[B[name] * 3 + 2]];
/** The knee's bend, degrees (0 a straight leg). */
function knee(j: Float64Array, side: 'L' | 'R'): number {
  const t = joint(j, `thigh${side}`), s = joint(j, `shin${side}`), f = joint(j, `foot${side}`);
  const u = [s[0] - t[0], s[1] - t[1], s[2] - t[2]], w = [f[0] - s[0], f[1] - s[1], f[2] - s[2]];
  return Math.acos((u[0] * w[0] + u[1] * w[1] + u[2] * w[2]) / (Math.hypot(...u) * Math.hypot(...w))) * DEG;
}
/** How far the point `p` is from the stretch a-b. */
function fromStretch(p: V, a: V, b: V): number {
  const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], t = Math.min(1, Math.max(0, ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / (d[0] * d[0] + d[1] * d[1] + d[2] * d[2])));
  return dist(p, [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]);
}

describe('standStance', () => {
  it('is not a symmetric stance: feet, hips, shoulders, head and arms differ left and right', () => {
    const { pose, bones, joints } = stand();
    // a wide, staggered step (the stalking stance, the user 2026-12-03): the left foot well forward, both turned out, the feet wider apart than the hips
    expect(pose.foot[2] - pose.foot[8]).toBeGreaterThan(0.3);
    expect(-pose.foot[3]).toBeGreaterThan(0.2);
    expect(pose.foot[9]).toBeGreaterThan(0.05);
    // a little wider than the hips, and the knees not turned out past the feet (no bow legs: the user, 2026-12-03)
    expect(pose.foot[0] - pose.foot[6]).toBeGreaterThan(RIG.p.hipWidth + 0.04);
    expect(pose.foot[0] - pose.foot[6]).toBeLessThan(RIG.p.hipWidth + 0.08);
    expect(Math.max(pose.kneeOut[0], pose.kneeOut[1])).toBeLessThanOrEqual(0);
    // the hips a little under their bind height (no knee locked, but the legs nearly straight: the user, 2026-12-03); the right hip joint is the higher one; the shoulders answer: the right one is the lower
    expect(joints[B.hips * 3 + 1] - RIG.bs.at[B.hips * 3 + 1]).toBeLessThan(-0.01);
    expect(joints[B.hips * 3 + 1] - RIG.bs.at[B.hips * 3 + 1]).toBeGreaterThan(-0.05);
    expect(joint(joints, 'thighR')[1] - joint(joints, 'thighL')[1]).toBeGreaterThan(0.006);
    expect(joint(joints, 'upperArmL')[1] - joint(joints, 'upperArmR')[1]).toBeGreaterThan(0.006);
    // the left hip comes forward with its foot, the left shoulder does not follow it
    const hipTurn = joint(joints, 'thighL')[2] - joint(joints, 'thighR')[2], shoulderTurn = joint(joints, 'upperArmL')[2] - joint(joints, 'upperArmR')[2];
    expect(hipTurn).toBeGreaterThan(0.015);
    expect(shoulderTurn).toBeLessThan(hipTurn - 0.02);
    // the head looks a little to the left and is tilted: the eyes are neither square to the front nor level
    const eyeL = carried(bones, B.head, FACE.eyeL), eyeR = carried(bones, B.head, FACE.eyeR);
    expect(eyeR[2] - eyeL[2]).toBeGreaterThan(0.008);
    expect(Math.abs(eyeL[1] - eyeR[1])).toBeGreaterThan(0.002);
    // the arms: the hands are not each other's mirror
    const handL = joint(joints, 'handL'), handR = joint(joints, 'handR');
    expect(dist(handL, [-handR[0], handR[1], handR[2]])).toBeGreaterThan(0.04);
  });

  it('stands on both feet, the knees only a little bent', () => {
    for (const o of [DEF, { ...DEF, ranged: null }]) {
      const { bones, joints } = stand(o);
      for (const side of ['L', 'R'] as const) {
        const ball = bindOf(`toe${side}`), heel: V = [ball[0], 0, ball[2] - 0.72 * RIG.p.foot];
        expect(Math.abs(joint(joints, `toe${side}`)[1])).toBeLessThan(0.01);
        expect(Math.abs(carried(bones, B[`toe${side}`], [ball[0], 0, ball[2] + 0.1])[1])).toBeLessThan(0.01);
        // both feet flat: a raised heel needs a bent knee
        const h = carried(bones, B[`foot${side}`], heel)[1];
        expect(h).toBeGreaterThan(-0.002);
        expect(h).toBeLessThan(0.02);
      }
      // neither knee locked, neither bent far
      for (const side of ['L', 'R'] as const) {
        expect(knee(joints, side)).toBeGreaterThan(5);
        expect(knee(joints, side)).toBeLessThan(30);
      }
    }
  });

  it('writes the whole pose in place: no NaN, the same bytes twice, a used pose gives the same as a new one', () => {
    for (const o of [DEF, { ...DEF, ranged: 'longbow' as const, blade: 'knife' as const, draw: 0.7, inHand: true }, { ...DEF, ranged: null }]) {
      const a = stand(o), b = stand(o);
      expect(a.bones.every(Number.isFinite)).toBe(true);
      expect(b.bones).toEqual(a.bones);
      // a pose another stance and a solver have used
      const pose = a.pose, arrays = [pose.hips, pose.spine, pose.head, pose.arm, pose.handOn, pose.hand, pose.elbowOut, pose.foot, pose.kneeOut, pose.legFree, pose.leg];
      for (const arr of arrays) arr.fill(3);
      const extra0 = b.pose.extra, again = new Float32Array(BONES * 16);
      standStance(pose, o.ranged !== null);
      placeHuman(RIG, pose, again);
      expect(placeGear(RIG, again, o)).toBe(a.show);
      expect(again).toEqual(a.bones);
      // nothing new is made: the pose's arrays are the ones it had, its `extra` is the module's one function
      expect([pose.hips, pose.spine, pose.head, pose.arm, pose.handOn, pose.hand, pose.elbowOut, pose.foot, pose.kneeOut, pose.legFree, pose.leg].every((arr, i) => arr === arrays[i])).toBe(true);
      expect(pose.extra).toBe(extra0);
    }
  });

  it('holds the bow in a closed left hand; without a bow the left arm hangs free, unlike the right', () => {
    const bow = stand().pose, free = stand({ ...DEF, ranged: null }).pose;
    expect(Array.from(bow.arm.subarray(0, 7))).toEqual(RANGER_STANCE.bowArm);
    expect(Array.from(free.arm.subarray(0, 7))).toEqual(RANGER_STANCE.freeArm);
    expect(bow.arm[6]).toBeGreaterThan(1);
    expect(free.arm[6]).toBeLessThan(0.8);
    expect(Array.from(free.arm.subarray(7))).toEqual(Array.from(bow.arm.subarray(7)));
    expect(Array.from(free.arm.subarray(0, 7))).not.toEqual(Array.from(free.arm.subarray(7)));
  });

  it('turns the cape with the left arm: its shoulder bone by a quarter of the arm\'s raise over the arm the cape is hung for, the row below hangs back', () => {
    const o = new Float64Array(9);
    for (const [bow, arm] of [[true, RANGER_STANCE.bowArm], [false, RANGER_STANCE.freeArm]] as const) {
      const pose = newHumanPose();
      standStance(pose, bow);
      pose.extra(B.cape00, o);
      // a turn of (x, 0, z): z = atan2(o[1], o[4])
      const C = RANGER_STANCE.cape, raise = (arm[0] + RANGER_BUILD.capeArm) * C.raise;
      expect(Math.atan2(o[1], o[4])).toBeCloseTo(raise + C.hang[0][0][1], 9);
      // the row below settles back by `settle` of that raise
      pose.extra(B.cape01, o);
      expect(Math.atan2(o[1], o[4])).toBeCloseTo(C.hang[0][1][1] - C.settle * raise, 9);
      // hair and skirt are turned, the gear's slots are not (placeGear writes them)
      pose.extra(B.hair0, o);
      expect(o[0]).not.toBe(1);
      pose.extra(B.skirtF, o);
      expect(o[4]).not.toBe(1);
      pose.extra(SLOT.quiver, o);
      expect(Array.from(o, (v) => v + 0)).toEqual([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    }
  });

  it('lets an arm swung back push the cape\'s edge column back, but an arm swung forward does not swing it forward', () => {
    const arm = RANGER_STANCE.bowArm, was = arm[1], o = new Float64Array(9);
    // the x turn of cape00 (z = 0 rows aside: o[7] = -sin x)
    const pitch = (swing: number) => {
      arm[1] = swing;
      try { const pose = newHumanPose(); standStance(pose, true); pose.extra(B.cape00, o); return -Math.asin(o[7]); } finally { arm[1] = was; }
    };
    const C = RANGER_STANCE.cape, still = pitch(0);
    expect(still).toBeCloseTo(C.hang[0][0][0] + C.sheath[0] * 0.375, 9);
    expect(pitch(0.5)).toBeCloseTo(still, 9);
    // own = 1 on row 0: the turn is hang - swing * share, so a swing back (negative) adds to x
    expect(pitch(-0.5)).toBeCloseTo(still + 0.5 * C.swing, 9);
  });

  it('swings the sheath back on column 1 in the stance, fading to the columns beside it (the turned chest\'s case: acts.test.ts)', () => {
    const C = RANGER_STANCE.cape, o = new Float64Array(9);
    const x = (pose: HumanPose, c: number, r: number) => { pose.extra(B[`cape${c}${r}`], o); return -Math.asin(o[7]); };
    const w = (c: number, under: number) => Math.max(0, 1 - Math.abs(c - under) / C.sheathOver);
    // columns 1 and 2 have no arm share: their x turn is hang + sheath * weight
    const still = newHumanPose(); standStance(still, true);
    for (let r = 0; r < 4; r++) {
      expect(x(still, 1, r)).toBeCloseTo(C.hang[1][r][0] + C.sheath[r], 9);
      expect(x(still, 2, r)).toBeCloseTo(C.hang[2][r][0] + C.sheath[r] * w(2, 1), 9);
    }
  });
});

describe('placeGear', () => {
  const palmL = bindOf('bowGrip'), palmR: V = [-palmL[0], palmL[1], palmL[2]];

  it('puts the bow\'s grip in the left palm, the bow low and level, clear of the ground and of the legs', () => {
    for (const key of ['bow', 'longbow'] as const) {
      const { bones, joints } = stand({ ...DEF, ranged: key });
      expect(dist(carried(bones, SLOT.bowGrip, [0, 0, 0]), carried(bones, B.handL, palmL))).toBeLessThan(0.02);
      const W = BOW[key], points = [carried(bones, SLOT.bowUp, W.tipUp), carried(bones, SLOT.bowUp, W.hingeUp), carried(bones, SLOT.bowGrip, [0, 0, 0]), carried(bones, SLOT.bowLow, W.hingeLow), carried(bones, SLOT.bowLow, W.tipLow)];
      for (let i = 0; i < points.length - 1; i++) for (let t = 0; t <= 1; t += 0.125) {
        const a = points[i], b = points[i + 1], p: V = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        // level at the hips: far over the ground, under the chest, off both legs
        expect(p[1]).toBeGreaterThan(0.8);
        expect(p[1]).toBeLessThan(joint(joints, 'chest')[1]);
        for (const side of ['L', 'R']) {
          const hip = joint(joints, `thigh${side}`), kn = joint(joints, `shin${side}`), ankle = joint(joints, `foot${side}`);
          expect(Math.min(fromStretch(p, hip, kn), fromStretch(p, kn, ankle))).toBeGreaterThan(0.12);
        }
      }
      // the resting archer's hold (the user, 2026-12-04): the hand hangs at the hips' height, the arm nearly straight, a little forward
      const up = points[0], grip = points[2], low = points[4], shoulder = joint(joints, 'upperArmL'), elbow = joint(joints, 'foreArmL'), wrist = joint(joints, 'handL');
      expect(Math.abs(grip[1] - joint(joints, 'hips')[1])).toBeLessThan(0.08);
      expect(dist(shoulder, wrist)).toBeGreaterThan(0.97 * (dist(shoulder, elbow) + dist(elbow, wrist)));
      // parallel to the ground: tip to tip within 10 degrees of level, the tip ahead a little the lower one
      expect(Math.abs(Math.asin((up[1] - low[1]) / dist(up, low))) * DEG).toBeLessThan(10);
      expect(up[1]).toBeLessThan(low[1]);
      // it points ahead and across the front: the upper limb ahead of the body, the lower one out at the left, beside the cape
      expect(up[2]).toBeGreaterThan(grip[2] + 0.2);
      expect(low[0]).toBeGreaterThan(grip[0] + 0.25);
      // the string lies over the stave, on the body's side of the forearm
      const nock = carried(bones, SLOT.stringUp, [0, 0, 0]);
      expect(nock[1]).toBeGreaterThan(grip[1] + 0.08);
      expect(fromStretch(nock, elbow, wrist)).toBeGreaterThan(0.05);
      expect(nock[0]).toBeLessThan(grip[0] - 0.04);
      // in the ready hand (walking, shooting: `rest` 0) the same arm holds it turned up
      const ready = stand({ ...DEF, ranged: key, rest: 0 }).bones, upR = carried(ready, SLOT.bowUp, W.tipUp), lowR = carried(ready, SLOT.bowLow, W.tipLow);
      expect(dist(carried(ready, SLOT.bowGrip, [0, 0, 0]), grip)).toBeLessThan(1e-6);
      expect(Math.asin((upR[1] - lowR[1]) / dist(upR, lowR)) * DEG).toBeGreaterThan(25);
    }
  });

  it('keeps the bow out of the cape: every point of it stays off the cape\'s bone lines, in front of them, under their hem or out beside them', () => {
    // The cape's cloth follows its 12 bones: each column's pivots, carried by their own bones, and its hem (row 3's cloth end) are the
    // lines the cloth hangs about. This proves the bow's middle line keeps 0.15 off those lines and passes in front of them, beside them or under
    // their ends; it does not measure the cloth itself (its folds, its short front flap, or how it sags between two columns).
    const hem = (c: number): V => { const p = bindOf(`cape${c}3`); return [p[0], p[1] - 0.24, p[2]]; };
    for (const key of ['bow', 'longbow'] as const) {
      const { bones, joints } = stand({ ...DEF, ranged: key }), W = BOW[key];
      const lines = [0, 1, 2].map((c) => [...[0, 1, 2, 3].map((r) => carried(bones, B[`cape${c}${r}`], bindOf(`cape${c}${r}`))), carried(bones, B[`cape${c}3`], hem(c))]);
      void joints;
      const ends = [carried(bones, SLOT.bowUp, W.tipUp), carried(bones, SLOT.bowUp, W.hingeUp), carried(bones, SLOT.bowGrip, [0, 0, 0]), carried(bones, SLOT.bowLow, W.hingeLow), carried(bones, SLOT.bowLow, W.tipLow)];
      for (let i = 0; i < ends.length - 1; i++) for (let t = 0; t <= 1; t += 0.125) {
        const a = ends[i], b = ends[i + 1], p: V = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        let near = 1e9, at: V = p;
        for (const line of lines) for (let k = 0; k < line.length - 1; k++) for (let s = 0; s <= 1; s += 0.1) {
          const q: V = [line[k][0] + (line[k + 1][0] - line[k][0]) * s, line[k][1] + (line[k + 1][1] - line[k][1]) * s, line[k][2] + (line[k + 1][2] - line[k][2]) * s], d = dist(p, q);
          if (d < near) { near = d; at = q; }
        }
        expect(near).toBeGreaterThan(0.15);
        // the cape hangs behind the bow arm: the bow is in front of the cloth's nearest line, under it, or out at the left of it
        expect(Math.max(p[2] - at[2], at[1] - p[1], p[0] - at[0])).toBeGreaterThan(0.05);
      }
    }
  });

  it('carries the string\'s nock by the grip: on the bow\'s nock point at rest, back by the bow\'s draw at full draw', () => {
    for (const key of ['bow', 'longbow'] as const) {
      const W = BOW[key], rest = stand({ ...DEF, ranged: key }), full = stand({ ...DEF, ranged: key, draw: 1 }), over = stand({ ...DEF, ranged: key, draw: 3 });
      const n0 = carried(rest.bones, SLOT.stringUp, [0, 0, 0]), n1 = carried(full.bones, SLOT.stringUp, [0, 0, 0]);
      expect(dist(n0, carried(rest.bones, SLOT.bowGrip, W.nock))).toBeLessThan(1e-5);
      expect(dist(n0, carried(rest.bones, SLOT.stringLow, [0, 0, 0]))).toBeLessThan(1e-5);
      expect(dist(n1, carried(full.bones, SLOT.bowGrip, [W.nock[0], W.nock[1], W.nock[2] - W.draw]))).toBeLessThan(1e-5);
      expect(dist(n0, n1)).toBeCloseTo(W.draw, 4);
      // the grip does not move with the draw; the string's ends stay on the limbs' tips; the arrow lies on the nock
      expect(full.bones.subarray(SLOT.bowGrip * 16, SLOT.bowGrip * 16 + 16)).toEqual(rest.bones.subarray(SLOT.bowGrip * 16, SLOT.bowGrip * 16 + 16));
      expect(dist(carried(full.bones, SLOT.stringUp, [0, 0.5, 0]), carried(full.bones, SLOT.bowUp, W.tipUp))).toBeLessThan(1e-4);
      expect(dist(carried(full.bones, SLOT.arrow, [0, 0, 0]), n1)).toBeLessThan(1e-5);
      // a draw is held within 0 to 1
      expect(over.bones).toEqual(full.bones);
    }
  });

  it('hangs the sheath at the left hip, on the hips', () => {
    for (const blade of ['rapier', 'knife'] as const) {
      const at = RANGER_STANCE.sheath[blade].at, a = stand({ ...DEF, blade }), b = stand({ ...DEF, blade }, (pose) => { pose.hips[0] += 0.05; pose.hips[3] += 0.3; pose.hips[5] += 0.1; });
      const pa = carried(a.bones, SLOT.sheath, [0, 0, 0]), pb = carried(b.bones, SLOT.sheath, [0, 0, 0]);
      expect(dist(pa, carried(a.bones, B.hips, at))).toBeLessThan(1e-5);
      expect(dist(pb, carried(b.bones, B.hips, at))).toBeLessThan(1e-5);
      expect(dist(pa, pb)).toBeGreaterThan(0.03);
      // left of the hips' middle, at the belt, beside the left hip joint
      expect(pa[0] - a.joints[B.hips * 3]).toBeGreaterThan(0.1);
      expect(dist(pa, joint(a.joints, 'thighL'))).toBeLessThan(0.2);
      // the sheath's far end hangs down and back as a worn blade does: well over the ground, behind the hip, clear of the left leg
      const tip = carried(a.bones, SLOT.sheath, [0, blade === 'rapier' ? 0.976 : 0.367, 0]), hip = joint(a.joints, 'thighL'), kn = joint(a.joints, 'shinL'), ankle = joint(a.joints, 'footL');
      expect(tip[1]).toBeLessThan(pa[1] - 0.25);
      // (the hips stand about 0.1 lower than upright)
      expect(tip[1]).toBeGreaterThan(0.18);
      expect(tip[2]).toBeLessThan(hip[2] - (blade === 'rapier' ? 0.3 : 0.02));
      expect(Math.min(fromStretch(tip, hip, kn), fromStretch(tip, kn, ankle))).toBeGreaterThan(0.15);
      // the Rapier's ends between the knee and the middle of the calf, 35 to 50 degrees off the vertical
      if (blade === 'rapier') {
        expect(tip[1]).toBeLessThan(kn[1] + 0.05);
        const slant = Math.acos((pa[1] - tip[1]) / dist(pa, tip)) * DEG;
        expect(slant).toBeGreaterThan(35);
        expect(slant).toBeLessThan(50);
      }
    }
  });

  it('keeps the blade in its sheath, or in the right hand when it is drawn', () => {
    const m = (bones: Float32Array, slot: number) => bones.subarray(slot * 16, slot * 16 + 16);
    for (const blade of ['rapier', 'knife'] as const) {
      const away = stand({ ...DEF, blade }), drawn = stand({ ...DEF, blade, inHand: true });
      expect(m(away.bones, SLOT.blade)).toEqual(m(away.bones, SLOT.sheath));
      expect(m(drawn.bones, SLOT.sheath)).toEqual(m(away.bones, SLOT.sheath));
      expect(dist(carried(drawn.bones, SLOT.blade, [0, 0, 0]), carried(drawn.bones, B.handR, palmR))).toBeLessThan(0.02);
      expect(dist(carried(away.bones, SLOT.blade, [0, 0, 0]), carried(away.bones, B.handR, palmR))).toBeGreaterThan(0.2);
    }
  });

  it('sets the quiver behind the right shoulder, on the chest, its mouth up', () => {
    const a = stand(), b = stand(DEF, (pose) => { pose.spine[3] += 0.4; });
    const at = RANGER_STANCE.quiver.at, pa = carried(a.bones, SLOT.quiver, [0, 0, 0]), mouth = carried(a.bones, SLOT.quiver, [0, 0.2, 0]);
    expect(dist(pa, carried(a.bones, B.chest, at))).toBeLessThan(1e-5);
    expect(dist(carried(b.bones, SLOT.quiver, [0, 0, 0]), carried(b.bones, B.chest, at))).toBeLessThan(1e-5);
    const shoulder = joint(a.joints, 'upperArmR'), spine = joint(a.joints, 'chest');
    expect(pa[0]).toBeLessThan(spine[0] - 0.04);
    expect(pa[2]).toBeLessThan(shoulder[2] - 0.08);
    expect(mouth[1]).toBeGreaterThan(shoulder[1]);
    expect(dist(mouth, shoulder)).toBeLessThan(0.25);
    // its outer face looks back
    expect(carried(a.bones, SLOT.quiver, [0, 0, -0.05])[2]).toBeLessThan(pa[2] - 0.04);
  });

  it('shows the held bow with its string and the quiver, the blade and its own sheath, never the other bow or blade', () => {
    const G = GEAR_BIT, names = (show: number) => GEAR_PARTS.filter((k) => show & G[k]);
    expect(names(stand().show)).toEqual(['bow', 'string', 'quiver', 'rapier', 'rapierSheath']);
    expect(names(stand({ ...DEF, ranged: 'longbow', blade: 'knife' }).show)).toEqual(['longbow', 'string', 'quiver', 'knife', 'knifeSheath']);
    expect(names(stand({ ...DEF, draw: 0.5 }).show)).toEqual(['bow', 'string', 'arrow', 'quiver', 'rapier', 'rapierSheath']);
    expect(names(stand({ ...DEF, ranged: null }).show)).toEqual(['rapier', 'rapierSheath']);
    expect(names(stand({ ...DEF, ranged: null, blade: 'knife', draw: 1 }).show)).toEqual(['knife', 'knifeSheath']);
    expect(names(stand({ ...DEF, inHand: true }).show)).toEqual(['bow', 'string', 'quiver', 'rapier', 'rapierSheath']);
  });

  it('leaves the body\'s bones alone', () => {
    const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
    standStance(pose);
    placeHuman(RIG, pose, bones);
    const before = bones.slice(0, GEAR_BASE * 16);
    placeGear(RIG, bones, { ...DEF, draw: 0.4, inHand: true });
    expect(bones.subarray(0, GEAR_BASE * 16)).toEqual(before);
  });
});
