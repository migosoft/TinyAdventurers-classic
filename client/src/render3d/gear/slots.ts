// The bones gear rides on (#486): every holder's skeleton ends with these nine, in this order. A gear part's skin indices are slot
// numbers; the holder's layer adds its slot base, and the holder's pose places the slot bones.
export const GEAR_SLOTS = ['bowGrip', 'bowUp', 'bowLow', 'stringUp', 'stringLow', 'arrow', 'blade', 'sheath', 'quiver'] as const;
