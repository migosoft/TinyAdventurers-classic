// The Elven Ranger's cloth (#524): the cloak (5 columns x 4 bone rows and a bone-less hem row) and the two skirt panels (the skirt bone and
// a bone-less hem under it) on the solver of skin/cloth.ts, and the capsules they are kept out of. The cloth's own bones (`cape<c><r>`,
// `skirtF`, `skirtB`) are written by `stepCloth` after the pose and the gear are placed (figure.ts); the hair stays a chain (pose.ts).
// The look numbers were tuned by the look passes of #524 (look numbers, not balancing). Particles' rest places are their bones' bind points (the bone pivots).
import { clothPiece, type ClothCollider, type ClothPiece } from '../skin/cloth';
import { BOW, GEAR_BUILD } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import type { BladeKey } from '../gear/table';
import type { V } from '../skin/sdf';
import { B, GEAR_BASE, RIG } from './body';

const bind = (name: string): V => { const a = RIG.bs.at, i = B[name] * 3; return [a[i], a[i + 1], a[i + 2]]; };

/** The cloak's hem height (the cloak's `cloak_hem` in clothes.py), the skirt panels' hems (the lowest y of the vertices with a weight over 0.5 on `skirtF` and on `skirtB` in assets-src/ranger/clothes.json). */
const CLOAK_HEM = 0.12, SKIRT_HEM = { skirtF: 0.60493, skirtB: 0.71009 };

/** Colliders by name: the bit each has in `ClothFrame.on` and `ClothPiece.colliders`, in `RANGER_COLLIDERS`' order. */
const NAMES = ['hips', 'thighL', 'thighR', 'shinL', 'shinR', 'chest', 'upperArmL', 'upperArmR', 'rapierSheath', 'knifeSheath', 'scabbard', 'bow', 'longbow', 'spine'] as const;
export const RANGER_COLLIDER = Object.fromEntries(NAMES.map((n, i) => [n, 1 << i])) as Record<(typeof NAMES)[number], number>;

const SHEATH = GEAR_BASE + GEAR_SLOT.sheath;
// The cloth's sheath is not the scabbard's own rod (0.03 thick), which the cloak's five columns let through between them: it is a fat
// capsule that holds the scabbard inside it: its axis lies off the scabbard's (the slot's x and z), to the front of it (+z) where the
// cloak hangs, and a little outside it (-x), and it is thicker than that. The cloak cannot reach the scabbard, long or short: the
// capsule turns it aside. The values: no crossing in sixteen acts with the Rapier and with the Knife, and the least stretch.
const SHEATH_X = -0.08, SHEATH_Z = 0.12, SHEATH_R = 0.21;
const sheath = (k: 'rapier' | 'knife' | 'sword'): ClothCollider => ({ a: SHEATH, pa: [SHEATH_X, GEAR_BUILD[k].mouth, SHEATH_Z], b: SHEATH, pb: [SHEATH_X, GEAR_BUILD[k].tip, SHEATH_Z], r: SHEATH_R });
/** A capsule from bone `a`'s bind point to bone `b`'s, both carried by bone `a`. */
const limb = (a: string, b: string, r: number): ClothCollider => ({ a: B[a], pa: bind(a), b: B[a], pb: bind(b), r });

const slung = (k: 'bow' | 'longbow'): ClothCollider => ({ a: GEAR_BASE + GEAR_SLOT.bowGrip, pa: BOW[k].tipUp, b: GEAR_BASE + GEAR_SLOT.bowGrip, pb: BOW[k].tipLow, r: 0.03 });

export const RANGER_COLLIDERS: ClothCollider[] = [
  { a: B.hips, pa: bind('thighL'), b: B.hips, pb: bind('thighR'), r: 0.12 },
  limb('thighL', 'shinL', 0.075), limb('thighR', 'shinR', 0.075), limb('shinL', 'footL', 0.055), limb('shinR', 'footR', 0.055),
  limb('chest', 'neck', 0.12), limb('upperArmL', 'foreArmL', 0.05), limb('upperArmR', 'foreArmR', 0.05),
  sheath('rapier'), sheath('knife'), sheath('sword'),
  // the bow slung on the back (the shortbow's or the longbow's): its limb ends, in the grip's frame
  slung('bow'), slung('longbow'),
  // the waist with the belt and its pouches, between the hips' capsule and the chest's: the cloak's rows are wide apart there
  limb('spine', 'chest', 0.13),
];

const ALL = (1 << NAMES.length) - 1;
const SKIRT_MET = RANGER_COLLIDER.hips | RANGER_COLLIDER.thighL | RANGER_COLLIDER.thighR | RANGER_COLLIDER.rapierSheath | RANGER_COLLIDER.knifeSheath | RANGER_COLLIDER.scabbard;

/** The colliders on a frame: the blade's sheath is always worn, the bow only while it is slung on the back (`slungBow`: the ranged weapon then, else null). */
export function rangerOn(blade: BladeKey, slungBow: 'bow' | 'longbow' | null): number {
  return RANGER_COLLIDER.hips | RANGER_COLLIDER.thighL | RANGER_COLLIDER.thighR | RANGER_COLLIDER.shinL | RANGER_COLLIDER.shinR | RANGER_COLLIDER.chest | RANGER_COLLIDER.spine
    | RANGER_COLLIDER.upperArmL | RANGER_COLLIDER.upperArmR | (blade === 'rapier' ? RANGER_COLLIDER.rapierSheath : blade === 'knife' ? RANGER_COLLIDER.knifeSheath : RANGER_COLLIDER.scabbard)
    | (slungBow ? RANGER_COLLIDER[slungBow] : 0);
}

// the cloak: columns 0..4 (the left arm's, to the right arm's), rows 0..3 the bones, row 4 the hem
const COLS = 5, ROWS = 5;
const capeRest: V[] = [], capeBone: number[] = [], capePin: number[] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) {
  if (r < 4) { capeRest.push(bind(`cape${c}${r}`)); capeBone.push(B[`cape${c}${r}`]); } else { const p = bind(`cape${c}3`); capeRest.push([p[0], CLOAK_HEM, p[2]]); capeBone.push(-1); }
  capePin.push(r > 0 ? -1 : c === 0 ? B.upperArmL : c === COLS - 1 ? B.upperArmR : B.chest);
}

const skirt = (name: 'skirtF' | 'skirtB'): ClothPiece => {
  const p = bind(name);
  return clothPiece({ name, cols: 1, rows: 2, bone: [B[name], -1], pin: [B.hips, -1], rest: [p, [p[0], SKIRT_HEM[name], p[2]]], root: B.hips, colliders: SKIRT_MET, look: { stretch: 1e-6, bend: 1e-4, damping: 2.3, drag: 0.7, thick: 0.02, sway: 0.05 } });
};

export const RANGER_CLOTH: { cape: ClothPiece; skirtF: ClothPiece; skirtB: ClothPiece } = {
  cape: clothPiece({ name: 'cape', cols: COLS, rows: ROWS, bone: capeBone, pin: capePin, rest: capeRest, root: B.chest, colliders: ALL, look: { stretch: 1e-6, bend: 1e-3, damping: 0.2, drag: 0.7, thick: 0.03, sway: 0.15 } }),
  skirtF: skirt('skirtF'), skirtB: skirt('skirtB'),
};
/** The pieces in the order of `RangerMotion.cloth`. */
export const RANGER_PIECES: readonly ClothPiece[] = [RANGER_CLOTH.cape, RANGER_CLOTH.skirtF, RANGER_CLOTH.skirtB];
