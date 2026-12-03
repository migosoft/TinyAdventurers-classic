// The shared gear's names (#486): the parts of the gear's skin, the bit each has in a holder's `show` mask, and which built weapon a
// weapon item (a `FigureDef` frame name) is shown as. No shapes and no three.js here, so a figure's table can read it cheaply.

/** The gear skin's parts, in file order. `string` serves both bows; a blade and its sheath are two parts. */
export const GEAR_PARTS = ['bow', 'longbow', 'string', 'arrow', 'quiver', 'rapier', 'rapierSheath', 'knife', 'knifeSheath'] as const;
export type GearPart = (typeof GEAR_PARTS)[number];
/** The weapons built so far. */
export type GearKey = 'bow' | 'longbow' | 'rapier' | 'knife';

/** A part's bit in `BuiltDrawn.show`: 1 << its place in `GEAR_PARTS`. */
export const GEAR_BIT = Object.fromEntries(GEAR_PARTS.map((k, i) => [k, 1 << i])) as Record<GearPart, number>;

/** The weapon items that have a built weapon of their own. */
export const GEAR_OF: Record<string, GearKey> = { weapon_bow: 'bow', weapon_bow_2: 'longbow', weapon_duel_sword: 'rapier', weapon_knife: 'knife' };

/** The bow a holder shows for its ranged weapon: none for a melee-only loadout, the bow for a ranged weapon not built yet. */
export function rangedGear(weapon: string | undefined, melee: string | undefined): 'bow' | 'longbow' | null {
  if (weapon === undefined || weapon === melee) return null;
  const g = GEAR_OF[weapon];
  return g === 'bow' || g === 'longbow' ? g : 'bow';
}

/** The blade a holder shows for its melee weapon: the Rapier for one not built yet. */
export function bladeGear(melee: string | undefined): 'rapier' | 'knife' {
  const g = melee === undefined ? undefined : GEAR_OF[melee];
  return g === 'rapier' || g === 'knife' ? g : 'rapier';
}
