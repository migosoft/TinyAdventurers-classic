import { describe, expect, it } from 'vitest';
import { GEAR_SLOT, GEAR_SLOTS } from './slots';
import { GEAR_BIT, GEAR_OF, GEAR_PARTS, SHEATH_OF, bladeGear, rangedGear, shieldGear } from './table';

describe('the gear table', () => {
  it('names the fourteen parts, each with a bit of its own', () => {
    expect(GEAR_PARTS).toEqual(['bow', 'longbow', 'string', 'arrow', 'quiver', 'rapier', 'rapierSheath', 'knife', 'knifeSheath', 'knightSword', 'goldenSword', 'rustySword', 'scabbard', 'kiteShield']);
    GEAR_PARTS.forEach((k, i) => expect(GEAR_BIT[k], k).toBe(1 << i));
    expect(new Set(Object.values(GEAR_BIT)).size).toBe(GEAR_PARTS.length);
  });

  it('has ten slots, the shield the last', () => {
    expect(GEAR_SLOTS.length).toBe(10);
    expect(GEAR_SLOT.shield).toBe(9);
  });

  it('knows the weapon items that have a built weapon', () => {
    expect(GEAR_OF).toEqual({
      weapon_bow: 'bow', weapon_bow_2: 'longbow', weapon_duel_sword: 'rapier', weapon_knife: 'knife',
      weapon_knight_sword: 'knightSword', weapon_golden_sword: 'goldenSword', weapon_rusty_sword: 'rustySword', weapon_red_gem_sword: 'knightSword',
    });
    expect(SHEATH_OF).toEqual({ rapier: 'rapierSheath', knife: 'knifeSheath', knightSword: 'scabbard', goldenSword: 'scabbard', rustySword: 'scabbard' });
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
    expect(bladeGear('weapon_knight_sword')).toBe('knightSword');
    expect(bladeGear('weapon_red_gem_sword')).toBe('knightSword');
    expect(bladeGear('weapon_golden_sword')).toBe('goldenSword');
    expect(bladeGear('weapon_rusty_sword')).toBe('rustySword');
    expect(bladeGear('weapon_hammer', 'knightSword')).toBe('knightSword');
    expect(bladeGear('toString')).toBe('rapier');
  });

  it('the shield: the kite shield for an item or one not built yet, none for an empty hand', () => {
    expect(shieldGear(undefined)).toBe('kiteShield');
    expect(shieldGear('x')).toBe('kiteShield');
    expect(shieldGear(null)).toBeNull();
  });
});
