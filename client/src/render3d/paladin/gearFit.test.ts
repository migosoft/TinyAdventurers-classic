import { describe, expect, it } from 'vitest';
import type { V3 } from '../built';
import { SHIELD, SWORD, type GearSkin } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { SHEATH_OF, type BladeKey, type GearPart } from '../gear/table';
import { newHumanPose, placeHuman } from '../human/skeleton';
import { onBone } from '../skin/bones';
import type { SkinPart } from '../skin/mesh';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALM_R, placeGear, standStance } from './pose';
import { testGearSkin, testPaladinSkin } from './skins.testutil';

// What this proves: the real gear meshes (the swords, the scabbard, the kite shield from Blender), skinned on the CPU by the real slot bones
// that `standStance`, `placeHuman` and `placeGear` write (a part's skin indices are slot numbers; the holder's slot base is added here as the
// layer does), land where the design says: the sword's grip in the right hand, its blade clear of the plates, the scabbard at the left hip,
// the shield's strap on the left forearm and its point down by the knee. All points are in the model frame (front +x, up +y, right +z).
const gear: GearSkin = testGearSkin(), body = testPaladinSkin();
type Gear = Parameters<typeof placeGear>[2];
const DEF: Gear = { blade: 'knightSword', shield: 'kiteShield', onBack: false };

/** The part's points skinned by `slot` bones (`base`: where the part's skin indices start) of the stance placed with `o`. */
function skinned(part: SkinPart, bones: Float32Array, base: number): V3[] {
  const pts: V3[] = [], p: V3 = [0, 0, 0], q: V3 = [0, 0, 0];
  for (let k = 0; k < part.position.length / 3; k++) {
    let x = 0, y = 0, z = 0;
    const sum = part.skinWeight[k * 4] + part.skinWeight[k * 4 + 1] + part.skinWeight[k * 4 + 2] + part.skinWeight[k * 4 + 3] || 1;
    for (let j = 0; j < 4; j++) {
      const w = part.skinWeight[k * 4 + j] / sum;
      if (w === 0) continue;
      p[0] = part.position[k * 3]; p[1] = part.position[k * 3 + 1]; p[2] = part.position[k * 3 + 2];
      onBone(bones, base + part.skinIndex[k * 4 + j], p, q);
      x += q[0] * w; y += q[1] * w; z += q[2] * w;
    }
    pts.push([x, y, z]);
  }
  return pts;
}
function placed(o: Gear = DEF): Float32Array {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, o.shield !== null);
  placeHuman(RIG, pose, bones);
  placeGear(RIG, bones, o);
  return bones;
}
const gearPts = (part: GearPart, bones: Float32Array): V3[] => skinned(gear[part], bones, GEAR_BASE);
const dist = (a: V3, b: V3): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
/** A bind point of a bone carried by it in the placed pose (model frame). */
const joint = (bones: Float32Array, bone: number, p?: V3): V3 => { const at = RIG.bs.at; return onBone(bones, bone, p ?? [at[bone * 3], at[bone * 3 + 1], at[bone * 3 + 2]], [0, 0, 0]); };
/** The distance from `p` to the segment a-b. */
function toSegment(p: V3, a: V3, b: V3): number {
  const d: V3 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const t = Math.max(0, Math.min(1, l2 ? ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2 : 0));
  return dist(p, [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t]);
}
const SWORDS: BladeKey[] = ['knightSword', 'goldenSword', 'rustySword'];

describe('the Paladin\'s gear skinned by the real slot bones', () => {
  it('has no NaN anywhere, for every part in the hold it is shown in, with and without the shield', () => {
    for (const o of [DEF, { ...DEF, shield: null }, { ...DEF, onBack: true }])
      for (const part of ['knightSword', 'goldenSword', 'rustySword', 'scabbard', 'kiteShield'] as GearPart[])
        expect(gearPts(part, placed(o)).every((p) => p.every(Number.isFinite)), part).toBe(true);
  });

  it('every sword\'s grip is in the right hand and its point hangs down, below the hand', () => {
    for (const blade of SWORDS) {
      const bones = placed({ ...DEF, blade }), pts = gearPts(blade, bones), palm = joint(bones, B.handR, PALM_R);
      // the grip's middle (the hilt, y within the grip's length of the origin) lies within a fist of the palm point
      const grip = skinned(gear[blade], bones, GEAR_BASE).filter((_, k) => Math.abs(gear[blade].position[k * 3 + 1]) < SWORD.grip / 2);
      expect(grip.length, blade).toBeGreaterThan(0);
      expect(Math.min(...grip.map((p) => dist(p, palm))), blade).toBeLessThan(0.05);
      const tip = onBone(bones, GEAR_BASE + GEAR_SLOT.blade, SWORD.tip, [0, 0, 0]);
      expect(tip[1], blade).toBeLessThan(palm[1] - 0.5);
      expect(pts.every((p) => p.every(Number.isFinite))).toBe(true);
    }
  });

  it('the blade stands clear of every plate point by 0.01 in the stance', () => {
    const bones = placed(), plate = skinned(body.plate, bones, 0), blade = gearPts('knightSword', bones).filter((_, k) => gear.knightSword.position[k * 3 + 1] > SWORD.base[1] + 0.05);
    expect(blade.length).toBeGreaterThan(0);
    let near = Infinity;
    for (const b of blade) for (const p of plate) near = Math.min(near, dist(b, p));
    expect(near).toBeGreaterThan(0.01);
  });

  it('the scabbard hangs at the left hip: its mouth by the hip joint, running down', () => {
    const bones = placed(), pts = gearPts('scabbard', bones), hip = joint(bones, B.hips), left = joint(bones, B.thighL);
    const top = pts.reduce((a, p) => (p[1] > a[1] ? p : a)), low = pts.reduce((a, p) => (p[1] < a[1] ? p : a));
    expect(dist([top[0], hip[1], top[2]], [hip[0], hip[1], left[2]])).toBeLessThan(0.4);
    // (model frame: left is -z)
    expect(top[2]).toBeLessThan(hip[2]);
    expect(low[1]).toBeLessThan(top[1] - 0.5);
    expect(SHEATH_OF.knightSword).toBe('scabbard');
  });

  it('the shield\'s strap is on the left forearm', () => {
    const bones = placed(), strap = onBone(bones, GEAR_BASE + GEAR_SLOT.shield, SHIELD.strap, [0, 0, 0]);
    expect(toSegment(strap, joint(bones, B.foreArmL), joint(bones, B.handL))).toBeLessThan(0.1);
  });

  // The stance task (Fable) tunes the shield's hold so it hangs upright with its point by the knee.
  it.fails('the shield\'s point is within 0.15 units of the left knee\'s height (stance task (Fable) makes this pass)', () => {
    const bones = placed(), point = onBone(bones, GEAR_BASE + GEAR_SLOT.shield, [0, SHIELD.point, 0], [0, 0, 0]);
    expect(Math.abs(point[1] - joint(bones, B.shinL)[1])).toBeLessThan(0.15);
  });

  it('with no shield the left arm hangs free and the shield slot rides the forearm', () => {
    const bones = placed({ ...DEF, shield: null });
    expect(joint(bones, B.handL)[2]).toBeLessThan(joint(bones, B.hips)[2]);
    expect(Array.from(bones.subarray((GEAR_BASE + GEAR_SLOT.shield) * 16, (GEAR_BASE + GEAR_SLOT.shield) * 16 + 16)).every(Number.isFinite)).toBe(true);
  });
});
