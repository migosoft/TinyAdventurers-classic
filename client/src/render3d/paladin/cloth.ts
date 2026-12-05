// The Paladin's cloth (#524): the tabard (2 columns x 3 bone rows and a bone-less hem row) and the three rear panels (2 columns x 4 bone rows
// and a bone-less hem row each) on the solver of skin/cloth.ts, and the capsules they are kept out of. The cloth's own bones (`tabard<c><r>`,
// `rear<chain><r>`: the chains 2k and 2k + 1 are panel k's) are written by `stepCloth` after the pose and the gear are placed (figure.ts); the plume stays a chain (pose.ts).
// The look numbers were tuned by the look passes of #524 (look numbers, not balancing). Particles' rest places are their bones' bind points (the bone pivots).
import { clothPiece, type ClothCollider, type ClothPiece } from '../skin/cloth';
import { GEAR_BUILD } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import type { V } from '../skin/sdf';
import { B, GEAR_BASE, RIG } from './body';

const bind = (name: string): V => { const a = RIG.bs.at, i = B[name] * 3; return [a[i], a[i + 1], a[i + 2]]; };

/** The hems' heights (body.py's `tab` and `panel` hems): the tabard's, the rear panels'. */
const TABARD_HEM = 0.5, REAR_HEM = 0.23;

/** Colliders by name: the bit each has in `ClothFrame.on` and `ClothPiece.colliders`, in `PALADIN_COLLIDERS`' order. */
const NAMES = ['hips', 'thighL', 'thighR', 'shinL', 'shinR', 'scabbard', 'tassetL', 'tassetSideL', 'tassetR', 'tassetSideR', 'kneeL', 'kneeR'] as const;
export const PALADIN_COLLIDER = Object.fromEntries(NAMES.map((n, i) => [n, 1 << i])) as Record<(typeof NAMES)[number], number>;
/** The colliders on every frame: the scabbard is always worn. */
export const PALADIN_ON = (1 << NAMES.length) - 1;

const SHEATH = GEAR_BASE + GEAR_SLOT.sheath;
/** A capsule from bone `a`'s bind point to bone `b`'s, both carried by bone `a`. */
const limb = (a: string, b: string, r: number): ClothCollider => ({ a: B[a], pa: bind(a), b: B[a], pb: bind(b), r });

export const PALADIN_COLLIDERS: ClothCollider[] = [
  { a: B.hips, pa: bind('thighL'), b: B.hips, pb: bind('thighR'), r: 0.14 },
  limb('thighL', 'shinL', 0.105), limb('thighR', 'shinR', 0.105), limb('shinL', 'footL', 0.08), limb('shinR', 'footR', 0.08),
  // the scabbard: not its own rod (0.035), which passes between the left panel's two columns: a fat capsule that holds the rod at its inner side (0.06 outside it, the slot's -x), from a little under the mouth, so the panel hangs between the leg and the scabbard and cannot cross it
  { a: SHEATH, pa: [-0.06, GEAR_BUILD.sword.mouth + 0.12, 0], b: SHEATH, pb: [-0.06, GEAR_BUILD.sword.tip, 0], r: 0.09 },
  // the tassets: plates hung from the fauld that swing forward with their thighs, under the tabard's edges and the outer rear panels' front edges: each one's front, then its side
  ...[1, -1].flatMap((s): ClothCollider[] => { const t = s > 0 ? B.tassetL : B.tassetR; return [{ a: t, pa: [0.07 * s, 0.9, 0.04], b: t, pb: [0.07 * s, 0.7, 0.04], r: 0.09 }, { a: t, pa: [0.125 * s, 0.9, 0], b: t, pb: [0.125 * s, 0.72, 0], r: 0.085 }]; }),
  // the knee guards: wider than the thigh's capsule ends, and the tabard's hem turns the corner there
  ...['kneeL', 'kneeR'].map((k): ClothCollider => ({ a: B[k], pa: bind(k), b: B[k], pb: bind(k), r: 0.12 })),
];

/** One column-major grid of `cols` columns: bone rows `bones[c][r]` (the particle sits on its bone's bind point) and a bone-less hem row at height `hem` under the last one; row 0 is sewn to the hips. `root` carries the free particles at a settle. */
function piece(name: string, cols: number, bones: string[][], hem: number, look: ClothPiece['look'], root = B.hips): ClothPiece {
  const rows = bones[0].length + 1, rest: V[] = [], bone: number[] = [], pin: number[] = [];
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (r < rows - 1) { rest.push(bind(bones[c][r])); bone.push(B[bones[c][r]]); } else { const p = bind(bones[c][r - 1]); rest.push([p[0], hem, p[2]]); bone.push(-1); }
    pin.push(r === 0 ? B.hips : -1);
  }
  return clothPiece({ name, cols, rows, bone, pin, rest, root, colliders: PALADIN_ON, look });
}
const col = (name: string, n: number): string[] => Array.from({ length: n }, (_, r) => `${name}${r}`);

export const PALADIN_CLOTH: { tabard: ClothPiece; rear0: ClothPiece; rear1: ClothPiece; rear2: ClothPiece } = {
  // a settle lays the tabard out with the left tasset, which swings forward with the forward thigh: carried by the hips it began under a thigh raised more than 30 degrees (a lunge, the kneel) and stayed caught behind it
  tabard: piece('tabard', 2, [col('tabard0', 3), col('tabard1', 3)], TABARD_HEM, { stretch: 1e-6, bend: 1e-4, damping: 1.2, drag: 0.8, thick: 0.04, sway: 0.1 }, B.tassetL),
  // the panels are split in the mesh: three pieces, not one linked grid (the cape's look); each is two chains wide, near its edges, so a leg meets a column wherever it swings
  rear0: piece('rear0', 2, [col('rear0', 4), col('rear1', 4)], REAR_HEM, { stretch: 1e-6, bend: 1e-4, damping: 1.2, drag: 0.8, thick: 0.04, sway: 0.15 }),
  rear1: piece('rear1', 2, [col('rear2', 4), col('rear3', 4)], REAR_HEM, { stretch: 1e-6, bend: 1e-4, damping: 1.2, drag: 0.8, thick: 0.04, sway: 0.15 }),
  rear2: piece('rear2', 2, [col('rear4', 4), col('rear5', 4)], REAR_HEM, { stretch: 1e-6, bend: 1e-4, damping: 1.2, drag: 0.8, thick: 0.04, sway: 0.15 }),
};
/** The pieces in the order of `PaladinMotion.cloth`. */
export const PALADIN_PIECES: readonly ClothPiece[] = [PALADIN_CLOTH.tabard, PALADIN_CLOTH.rear0, PALADIN_CLOTH.rear1, PALADIN_CLOTH.rear2];
