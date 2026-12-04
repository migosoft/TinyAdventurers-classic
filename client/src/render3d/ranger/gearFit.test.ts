import { describe, expect, it } from 'vitest';
import { newHumanPose, placeHuman } from '../human/skeleton';
import type { GearSkin } from '../gear/shapes';
import { onBone } from '../skin/bones';
import type { V } from '../skin/sdf';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALM_L, placeGear, standStance } from './pose';
import type { GearPart } from '../gear/table';
import { testGearSkin } from '../paladin/skins.testutil';

// What this proves: the real gear meshes (`buildGearSkin`), skinned on the CPU by the real slot bones that `standStance`, `placeHuman` and
// `placeGear` write (a part's skin indices are slot numbers; the holder's slot base is added here as the layer does), land where the
// design says: the bow in the left hand, the sheath at the left hip behind it, the quiver behind the right shoulder, the blade in the sheath or the hand.
const skin: GearSkin = testGearSkin();
type Gear = Parameters<typeof placeGear>[2];

/** The part's points in the builder frame (left, up, front), skinned by the bones of the stance placed with `o`. */
function placed(part: GearPart, o: Gear): { pts: V[]; bones: Float32Array; joints: Float64Array } {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, o.ranged !== null);
  placeHuman(RIG, pose, bones);
  const joints = Float64Array.from(RIG.bs.wp);
  placeGear(RIG, bones, o);
  const s = skin[part], pts: V[] = [], p: V = [0, 0, 0], q: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < s.position.length / 3; k++) {
    let x = 0, y = 0, z = 0;
    const sum = s.skinWeight[k * 4] + s.skinWeight[k * 4 + 1] + s.skinWeight[k * 4 + 2] + s.skinWeight[k * 4 + 3] || 1;
    for (let j = 0; j < 4; j++) {
      const w = s.skinWeight[k * 4 + j] / sum;
      if (w === 0) continue;
      p[0] = s.position[k * 3]; p[1] = s.position[k * 3 + 1]; p[2] = s.position[k * 3 + 2];
      onBone(bones, GEAR_BASE + s.skinIndex[k * 4 + j], p, q);
      x += q[0] * w; y += q[1] * w; z += q[2] * w;
    }
    // model frame to builder frame: left is -z, front is x
    pts.push([-z, y, x]);
  }
  return { pts, bones, joints };
}
const dist = (a: V, b: V): number => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const mean = (pts: V[]): V => [0, 1, 2].map((i) => pts.reduce((s, p) => s + p[i], 0) / pts.length) as unknown as V;
/** A bind point of a bone carried by it in the placed pose (builder frame). */
function joint(bones: Float32Array, bone: number): V {
  const at = RIG.bs.at, m = onBone(bones, bone, [at[bone * 3], at[bone * 3 + 1], at[bone * 3 + 2]], [0, 0, 0]);
  return [-m[2], m[1], m[0]];
}
const DEF: Gear = { ranged: 'bow', blade: 'rapier', draw: 0, inHand: false };

describe('the gear skinned by the real slot bones', () => {
  it('has no NaN anywhere, for every part in the hold it is shown in', () => {
    for (const part of ['bow', 'longbow', 'string', 'quiver', 'rapier', 'rapierSheath', 'knife', 'knifeSheath'] as GearPart[]) {
      const o: Gear = { ...DEF, ranged: part === 'longbow' ? 'longbow' : 'bow', blade: part.startsWith('knife') ? 'knife' : 'rapier', inHand: true };
      expect(placed(part, o).pts.every((p) => p.every(Number.isFinite)), part).toBe(true);
    }
  });

  it('the bow\'s grip lies within 0.05 of the left hand\'s palm and the whole bow within its length of it', () => {
    for (const key of ['bow', 'longbow'] as const) {
      const { pts, bones } = placed(key, { ...DEF, ranged: key });
      const m = onBone(bones, B.handL, PALM_L, [0, 0, 0]), palm: V = [-m[2], m[1], m[0]], hand = joint(bones, B.handL);
      const near = Math.min(...pts.map((p) => dist(p, palm)));
      expect(near, key).toBeLessThan(0.05);
      const reach = key === 'bow' ? 0.55 : 0.77;
      expect(Math.max(...pts.map((p) => dist(p, hand))), key).toBeLessThan(reach + 0.2);
    }
  });

  it('the Rapier\'s sheath lies by the left hip and behind it; the blade is in it unless drawn, then it is by the right hand', () => {
    const sheathed = placed('rapierSheath', DEF), hip = joint(sheathed.bones, B.hips), c = mean(sheathed.pts);
    expect(c[0]).toBeGreaterThan(0.05);
    expect(dist([c[0], hip[1], hip[2]], hip)).toBeLessThan(0.35);
    expect(c[1]).toBeLessThan(hip[1] + 0.2);
    // behind the hip's front: the sheath's tip trails back
    const tip = sheathed.pts.reduce((a, p) => (p[1] < a[1] ? p : a));
    expect(tip[2]).toBeLessThan(hip[2]);
    // the blade's point lies in the sheath, a little short of its end
    const blade = placed('rapier', DEF), bt = blade.pts.reduce((a, p) => (p[1] < a[1] ? p : a));
    expect(dist(bt, tip)).toBeLessThan(0.1);
    const drawn = placed('rapier', { ...DEF, inHand: true }), handR = joint(drawn.bones, B.handR);
    expect(Math.min(...drawn.pts.map((p) => dist(p, handR)))).toBeLessThan(0.1);
    expect(dist(mean(drawn.pts), handR)).toBeLessThan(0.6);
  });

  it('the quiver lies behind the right shoulder, on the back', () => {
    const { pts, bones } = placed('quiver', DEF), c = mean(pts), chest = joint(bones, B.chest);
    expect(c[0]).toBeLessThan(0);
    expect(c[2]).toBeLessThan(chest[2]);
    expect(c[1]).toBeGreaterThan(1.0);
    expect(c[1]).toBeLessThan(1.7);
  });
});
