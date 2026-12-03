// The shared gear's names (#486): the parts of the gear's skin, the bit each has in a holder's `show` mask, and which built weapon a
// weapon item (a `FigureDef` frame name) is shown as. No shapes and no three.js here, so a figure's table can read it cheaply.

/** The gear skin's parts, in file order. `string` serves both bows; a blade and its sheath are two parts. */
export const GEAR_PARTS = ['bow', 'longbow', 'string', 'arrow', 'quiver', 'rapier', 'rapierSheath', 'knife', 'knifeSheath', 'knightSword', 'goldenSword', 'rustySword', 'scabbard', 'kiteShield'] as const;
export type GearPart = (typeof GEAR_PARTS)[number];
/** The melee blades built so far; each has a sheath part (`SHEATH_OF`). */
export type BladeKey = 'rapier' | 'knife' | 'knightSword' | 'goldenSword' | 'rustySword';
/** The weapons built so far. */
export type GearKey = 'bow' | 'longbow' | BladeKey;
/** The sheath part a blade lies in: the three swords share the scabbard. */
export const SHEATH_OF: Record<BladeKey, GearPart> = { rapier: 'rapierSheath', knife: 'knifeSheath', knightSword: 'scabbard', goldenSword: 'scabbard', rustySword: 'scabbard' };

/** A part's bit in `BuiltDrawn.show`: 1 << its place in `GEAR_PARTS`. */
export const GEAR_BIT = Object.fromEntries(GEAR_PARTS.map((k, i) => [k, 1 << i])) as Record<GearPart, number>;

/** The weapon items that have a built weapon of their own. */
export const GEAR_OF: Record<string, GearKey> = {
  weapon_bow: 'bow', weapon_bow_2: 'longbow', weapon_duel_sword: 'rapier', weapon_knife: 'knife',
  weapon_knight_sword: 'knightSword', weapon_golden_sword: 'goldenSword', weapon_rusty_sword: 'rustySword',
  // a gem is a part of its own, not a paint variant: until it is built, the sword it sits on
  weapon_red_gem_sword: 'knightSword',
};

/** The bow a holder shows for its ranged weapon: none for a melee-only loadout, the bow for a ranged weapon not built yet. */
export function rangedGear(weapon: string | undefined, melee: string | undefined): 'bow' | 'longbow' | null {
  if (weapon === undefined || weapon === melee) return null;
  const g = GEAR_OF[weapon];
  return g === 'bow' || g === 'longbow' ? g : 'bow';
}

/** The blade a holder shows for its melee weapon: `fallback` (the Rapier unless the holder says otherwise) for one not built yet. */
export function bladeGear(melee: string | undefined, fallback: BladeKey = 'rapier'): BladeKey {
  const g = melee === undefined || !Object.hasOwn(GEAR_OF, melee) ? undefined : GEAR_OF[melee];
  return g !== undefined && g !== 'bow' && g !== 'longbow' ? g : fallback;
}

/** The shield a holder shows for its off-hand item: none for an empty hand (null), the kite shield for any item (not built yet, or told nothing). */
export function shieldGear(offHand: string | null | undefined): 'kiteShield' | null {
  return offHand === null ? null : 'kiteShield';
}
