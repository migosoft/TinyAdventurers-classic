// The Paladin's plate (#493): what the code needs to know of it. The plates' shapes are modelled in Blender
// (client/scripts/blender/paladin/body.py); each is rigid, hung on exactly one bone.
//
// `info` per point of the parts `plate` and `helm`: x the material tag times `PALADIN_BUILD.tag`, y 1 on a rune band (falling to 0 over
// one mesh cell beside it), z along the band (0 to 1; off a band 0), w across the band (0 at its inner edge to 1 at the plate's rim).

/**
 * The plate's material tags. `boss`: the round bosses' raised centres; `dark`: recesses, inner faces and sole plates; `gold`: the sun on
 * the breastplate, a relief of its own points (lib.py `sun`). It lies a half beside the rivets': the file keeps `info.x` to 2, which is
 * the slit's 4, and the paint tells the three apart by windows a quarter wide (`PALADIN_PAINT.steel.tagHalf`).
 */
export const PLATE_MAT = { steel: 0, dark: 1, boss: 2, rivet: 3, gold: 3.5 } as const;
/** The helm's tags: the plate's, and the black behind the sight slit (the helmet's inside). */
export const HELM_MAT = { ...PLATE_MAT, slit: 4 } as const;

/** The plates that carry a rune band, and the bone each rides: the breastplate's lower rim, the gorget's collar, the left pauldron's four layers, both greaves' top rims. */
export const RUNE_BANDS = [['breast', 'chest'], ['gorget', 'chest'], ['pauldron', 'pauldronL'], ['greaveL', 'shinL'], ['greaveR', 'shinR']] as const;
