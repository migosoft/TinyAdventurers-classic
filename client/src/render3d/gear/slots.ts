// The bones gear rides on (#486): every holder's skeleton ends with these ten, in this order. A gear part's skin indices are slot
// numbers; the holder's layer adds its slot base, and the holder's pose places the slot bones.
export const GEAR_SLOTS = ['bowGrip', 'bowUp', 'bowLow', 'stringUp', 'stringLow', 'arrow', 'blade', 'sheath', 'quiver', 'shield'] as const;
/** Each slot's number (0..9): the index a gear part's skin and a holder's slot bone share. */
export const GEAR_SLOT = Object.fromEntries(GEAR_SLOTS.map((k, i) => [k, i])) as Record<(typeof GEAR_SLOTS)[number], number>;
