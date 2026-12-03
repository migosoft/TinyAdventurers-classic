import { describe, expect, it } from 'vitest';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { newHumanPose, placeHuman } from '../human/skeleton';
import { onBone } from '../skin/bones';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALADIN_STANCE, placeGear, standStance } from './pose';

const placed = (shield: 'kiteShield' | null, o: Partial<Parameters<typeof placeGear>[2]> = {}) => {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, shield !== null);
  placeHuman(RIG, pose, bones);
  const show = placeGear(RIG, bones, { blade: 'knightSword', shield, onBack: false, ...o });
  return { pose, bones, show };
};
/** Where the bone's pivot is in the placed pose (its bind place carried by its matrix; a matrix's own translation is not a place). */
const joint = (bones: Float32Array, n: string): number[] => { const at = RIG.bs.at, i = B[n] * 3; return onBone(bones, B[n], [at[i], at[i + 1], at[i + 2]], [0, 0, 0]); };

describe('the Paladin\'s stance and gear places', () => {
  it('the stance is whole: every bone matrix is finite, with the shield and without', () => {
    for (const shield of ['kiteShield', null] as const) expect(placed(shield).bones.every(Number.isFinite)).toBe(true);
  });

  it('the weight is on the right leg, the left foot forward of it', () => {
    const { bones } = placed('kiteShield');
    // model frame: x front, z right
    expect(joint(bones, 'toeL')[0]).toBeGreaterThan(joint(bones, 'toeR')[0] + 0.05);
  });

  it('a free left arm hangs lower than one that carries the shield (which hangs low itself)', () => {
    expect(joint(placed(null).bones, 'handL')[1]).toBeLessThan(joint(placed('kiteShield').bones, 'handL')[1]);
  });

  it('the show mask is the blade, its scabbard and the shield when held', () => {
    expect(placed('kiteShield').show).toBe(GEAR_BIT.knightSword | GEAR_BIT.scabbard | GEAR_BIT.kiteShield);
    expect(placed(null, { blade: 'rustySword' }).show).toBe(GEAR_BIT.rustySword | GEAR_BIT.scabbard);
  });

  it('an unused slot rides the hips or the chest, every gear slot is finite and a proper transform', () => {
    const { bones } = placed('kiteShield', { onBack: true });
    for (let s = 0; s < 10; s++) {
      const m = bones.subarray((GEAR_BASE + s) * 16, (GEAR_BASE + s) * 16 + 16);
      expect(Array.from(m).every(Number.isFinite), `slot ${s}`).toBe(true);
      expect(m[15], `slot ${s}`).toBe(1);
    }
    expect(Array.from(bones.subarray((GEAR_BASE + GEAR_SLOT.arrow) * 16, (GEAR_BASE + GEAR_SLOT.arrow) * 16 + 16))).toEqual(Array.from(bones.subarray(B.hips * 16, B.hips * 16 + 16)));
  });

  it('the stance table is the one place of the numbers the stance task tunes', () => {
    expect(Object.keys(PALADIN_STANCE)).toEqual(['hips', 'spine', 'head', 'footL', 'footR', 'armShield', 'armFree', 'armR', 'plates', 'tabard', 'hand', 'sheath', 'shield', 'slung']);
  });
});
