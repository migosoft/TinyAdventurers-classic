import { describe, expect, it } from 'vitest';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { newHumanPose, placeHuman } from '../human/skeleton';
import { B, BONES, GEAR_BASE, RIG } from './body';
import { PALADIN_STANCE, placeGear, standStance } from './pose';

const placed = (shield: 'kiteShield' | null, o: Partial<Parameters<typeof placeGear>[2]> = {}) => {
  const pose = newHumanPose(), bones = new Float32Array(BONES * 16);
  standStance(pose, shield !== null);
  placeHuman(RIG, pose, bones);
  const show = placeGear(RIG, bones, { blade: 'knightSword', shield, onBack: false, ...o });
  return { pose, bones, show };
};

describe('the Paladin\'s stance and gear places', () => {
  it('the stance is whole: every bone matrix is finite, with the shield and without', () => {
    for (const shield of ['kiteShield', null] as const) expect(placed(shield).bones.every(Number.isFinite)).toBe(true);
  });

  it('the weight is on the right leg, the left foot forward of it', () => {
    const { bones } = placed('kiteShield');
    // model frame: x front, z right; the toe bones' world places
    const toe = (n: string): number[] => Array.from(bones.subarray(B[n] * 16 + 12, B[n] * 16 + 15));
    expect(toe('toeL')[0]).toBeGreaterThan(toe('toeR')[0] + 0.05);
  });

  it('a free left arm hangs lower than one that carries the shield', () => {
    const free = placed(null).bones, held = placed('kiteShield').bones;
    expect(free[B.handL * 16 + 13]).toBeLessThan(held[B.handL * 16 + 13]);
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
    expect(Object.keys(PALADIN_STANCE)).toEqual(['hips', 'spine', 'head', 'footL', 'footR', 'armShield', 'armFree', 'armR', 'hand', 'sheath', 'shield', 'slung']);
  });
});
