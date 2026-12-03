import { describe, expect, it } from 'vitest';
import { GEAR_BIT, GEAR_OF, GEAR_PARTS, bladeGear, rangedGear } from './table';

describe('the gear table', () => {
  it('names the nine parts, each with a bit of its own', () => {
    expect(GEAR_PARTS).toEqual(['bow', 'longbow', 'string', 'arrow', 'quiver', 'rapier', 'rapierSheath', 'knife', 'knifeSheath']);
    GEAR_PARTS.forEach((k, i) => expect(GEAR_BIT[k], k).toBe(1 << i));
  });

  it('knows the Ranger\'s four weapon items', () => {
    expect(GEAR_OF).toEqual({ weapon_bow: 'bow', weapon_bow_2: 'longbow', weapon_duel_sword: 'rapier', weapon_knife: 'knife' });
  });

  it('the ranged weapon: its own bow, none for a melee-only loadout, the bow for one not built yet', () => {
    expect(rangedGear('weapon_bow', 'weapon_duel_sword')).toBe('bow');
    expect(rangedGear('weapon_bow_2', 'weapon_duel_sword')).toBe('longbow');
    expect(rangedGear('weapon_bow_2', undefined)).toBe('longbow');
    expect(rangedGear('weapon_knife', 'weapon_knife')).toBeNull();
    expect(rangedGear(undefined, undefined)).toBeNull();
    expect(rangedGear(undefined, 'weapon_knife')).toBeNull();
    expect(rangedGear('weapon_double_axe', 'weapon_knife')).toBe('bow');
    // a name every object has is no weapon
    expect(rangedGear('toString', 'weapon_knife')).toBe('bow');
  });

  it('the blade: its own, the Rapier for one not built yet', () => {
    expect(bladeGear('weapon_knife')).toBe('knife');
    expect(bladeGear('weapon_duel_sword')).toBe('rapier');
    expect(bladeGear('weapon_big_hammer')).toBe('rapier');
    expect(bladeGear('weapon_bow')).toBe('rapier');
    expect(bladeGear(undefined)).toBe('rapier');
  });
});
