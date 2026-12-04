// The Elven Ranger's build (#486): its proportions, its own bones after the shared human 23, and its skin's parts. The shapes are modelled
// in Blender (client/scripts/blender/ranger/body.py builds client/assets-src/ranger/body.blend, clothes.py builds clothes.blend,
// export-skin.py writes body.json and clothes.json); `buildRangerSkin` turns the two files (merged into one `BlendFile`) into `SkinPart`s,
// and build-ranger-skin.ts writes them to the game's skin file. No browser is needed.
// Units and frame are the human skeleton's (../human/skeleton.ts): left +x, up +y, front +z, feet at y 0, the crown at 1.8; the bind
// pose is its relaxed A-pose. The Blender scripts read the bones' places from client/assets-src/ranger/rig.json (scripts/blender/rig-json.ts
// writes it from `RIG`; body.test.ts fails when it is stale). A part's vertex groups are the rig's bone names (`B`).
//
// `info` per point (the Ranger's parts): R the material id times 0.18 (0 skin, 1 lip, 2 eye white, 3 iris, 4 hair, 5 tunic cloth, 6 dark
// sleeve and trouser cloth, 7 cloak cloth, 8 cloak lining, 9 leather, 10 dark leather (boots), 11 old gold, 12 dark metal, 13 gem,
// 14 feather dark, 15 feather green, 16 earring); G the ornament mask (where the paint may draw vines and leaves); B along the piece
// (0 at its root to 1 at its tip or hem); A how open the skin is (1 free, less in a crease). Parts with ornament carry uv; the eyes have
// uv across each eye (the iris at 0.5, 0.5). Brows and lashes are hair material with B 0.
import type { SkinPart } from '../skin/mesh';
import type { V } from '../skin/sdf';
import { partFromBlend, type BlendFile } from '../skin/blendPart';
import { HUMAN, humanRig, type BoneDef, type HumanRig, type Proportions } from '../human/skeleton';
import { GEAR_SLOTS } from '../gear/slots';

export type { SkinPart } from '../skin/mesh';
export type { BlendFile } from '../skin/blendPart';
export { GEAR_SLOTS };

/** Slender: narrow shoulders and hips, long legs (the hip joints at 53 % of the height). */
export const RANGER_PROPS: Proportions = { crown: 1.8, hip: 1, hipWidth: 0.17, spine: 0.17, chest: 0.22, neck: 0.1, head: 0.2,
  shoulderWidth: 0.34, upperArm: 0.29, foreArm: 0.25, hand: 0.185, thigh: 0.46, shin: 0.43, ankle: 0.07, foot: 0.25 };
const P = RANGER_PROPS;
/** The figure's height in game px (the crown), and game px per builder unit: the one source of both (the figure and its materials use them). */
export const RANGER_TOP = 18, RANGER_UNIT = RANGER_TOP / RANGER_PROPS.crown;
const DEG = Math.PI / 180;

/**
 * The build's measures that code outside the shapes reads (builder units): the pose's cape, the (old) paint's zones. The shapes' own
 * numbers are in the Blender scripts. The paint's are stale until it is redone on the new info (#486 Task 5).
 */
export const RANGER_BUILD = {
  /** The old paint's material tag: info.x over this. */ tag: 0.5,
  /** The tunic: its shoulder line, its hem's points (mid-thigh), the belt's middle. */ tunicTop: 1.5, hem: 0.63, waist: 1.035,
  /** The cloak's arm: how far under the bind pose's arm it is hung for (rad); the pose turns `cape00` by the arm's raise plus this. */ capeArm: 0.52,
  /** The old paint's cape: angles round from the front, its short front and long back, between which angles it grows. */
  capeFrom: 106 * DEG, capeTo: 254 * DEG, capeShort: 0.17, capeLong: 1.26, capeGrow: [96 * DEG, 114 * DEG],
  /** The old paint's jerkin: its V opening's point and slope; the boot cuff's height at z 0 and its rise per z. */ vPoint: 1.19, vSlope: 0.3, cuff: [0.455, 0.22],
  skirt: { waves: [[7, 0.5, 0.6], [11, 1.7, 0.4]], grow: [0.15, 0.8] },
  cape: { waves: [[6, 0.8, 0.6], [10, 2.1, 0.4]], grow: [0.35, 0.85], edge: 1, hem: [0.1, 0.45] },
  /** The old paint's brooch leaf, the tunic's lacing heights, the quiver strap's plane and the belt's buckle. */
  brooch: { back: 0.03, outline: [[-0.006, 0], [0.012, -0.019], [0.036, -0.018], [0.07, 0], [0.036, 0.018], [0.012, 0.019]] },
  lace: [1.45, 1.385, 1.32, 1.25, 1.2],
  strap: { normal: [0.858, 0.513], through: [-0.118, 1.46] },
  buckle: [0.038, 0.032, 0.007],
} as const;

const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
const SH_Y = P.crown - P.head - P.neck - HUMAN.shoulderDrop * P.neck, ARM = P.upperArm + P.foreArm;
/** A point of the left arm in the bind pose: `d` along it from the shoulder, `out` off it to the back of the hand's side, `fwd` to the front. */
const armAt = (d: number, out = 0, fwd = 0): V => [P.shoulderWidth / 2 + SIN * d + COS * out, SH_Y - COS * d + SIN * out, fwd];
/** The left arm in the bind pose: its shoulder joint, the way it runs, and the way to the back of the hand's side (the right arm's are these mirrored in x). */
export const SHOULDER: V = armAt(0), ARM_WAY: V = [SIN, -COS, 0], ARM_OUT: V = [COS, SIN, 0];

// ---------------------------------------------------------------- bones
const CAPE_LEFT: V[][] = [
  // (the Blender figure, #486 Task 3: the cloak is long, to the ankles, and hangs behind the arms: the rows are spread from the collar
  // to the shin, the outer column under the shoulder joint behind the arm; before: armAt(0), [0.3, 1.287, -0.06], [0.316, 1.037, -0.07],
  // [0.329, 0.8, -0.08] and [0.123, 1.483, -0.129], [0.16, 1.209, -0.171], [0.178, 0.97, -0.19], [0.203, 0.731, -0.217]; spine [0, 1.475, -0.16], [0, 1.198, -0.207], [0, 0.961, -0.228], [0, 0.724, -0.26])
  [armAt(0), [0.235, 1.1, -0.095], [0.275, 0.75, -0.115], [0.31, 0.42, -0.125]],
  [[0.1, 1.47, -0.1], [0.125, 1.1, -0.135], [0.14, 0.75, -0.155], [0.155, 0.42, -0.165]],
];
/** The cape's bones in the bind pose, by column and row: the two left columns, the spine's, and the left ones mirrored. */
const CAPE_AT: V[][] = [
  ...CAPE_LEFT, [[0, 1.47, -0.105], [0, 1.1, -0.14], [0, 0.75, -0.16], [0, 0.42, -0.17]],
  ...[CAPE_LEFT[1], CAPE_LEFT[0]].map((col) => col.map((p): V => [-p[0], p[1], p[2]])),
];
const GRIP = armAt(ARM + 0.045, -0.03);
/**
 * The Ranger's own bones after the 23: cape 20 (5 columns x 4 rows, `cape<column><row>`, each column a chain from the chest; column 0
 * lies over the left arm and its first bone pivots at the shoulder joint), hair 3 (a chain from the head), skirt 2 (front, back;
 * parent hips), then `GEAR_SLOTS` where the gear rests on a standing Ranger.
 */
export const RANGER_EXTRA: readonly BoneDef[] = [
  ...CAPE_AT.flatMap((col, c) => col.map((at, r): BoneDef => [`cape${c}${r}`, r ? `cape${c}${r - 1}` : 'chest', at])),
  ['hair0', 'head', [0, 1.62, -0.105]], ['hair1', 'hair0', [0, 1.53, -0.135]], ['hair2', 'hair1', [0, 1.44, -0.15]],
  ['skirtF', 'hips', [0, 0.98, 0.09]], ['skirtB', 'hips', [0, 0.98, -0.09]],
  ['bowGrip', 'handL', GRIP], ['bowUp', 'bowGrip', [GRIP[0], GRIP[1] + 0.2, GRIP[2]]], ['bowLow', 'bowGrip', [GRIP[0], GRIP[1] - 0.2, GRIP[2]]],
  ['stringUp', 'bowGrip', [GRIP[0], GRIP[1] + 0.45, GRIP[2] - 0.1]], ['stringLow', 'bowGrip', [GRIP[0], GRIP[1] - 0.45, GRIP[2] - 0.1]],
  ['arrow', 'bowGrip', [GRIP[0], GRIP[1] + 0.02, GRIP[2]]],
  ['blade', 'hips', [0.14, 1.02, 0.03]], ['sheath', 'hips', [0.14, 1.02, 0.03]], ['quiver', 'chest', [-0.09, 1.36, -0.14]],
  ['shield', 'handL', GRIP],
];
export const RIG: HumanRig = humanRig(RANGER_PROPS, RANGER_EXTRA);
export const BONES = RIG.n;
export const B: Record<string, number> = RIG.B;
/** The first gear slot's bone. */
export const GEAR_BASE = BONES - GEAR_SLOTS.length;

export const SKIN_PARTS = ['body', 'head', 'hair', 'hairUp', 'hood', 'hoodDown', 'cloth', 'leather', 'mantle', 'cloak'] as const;
/** The show mask's bit (above the gear's) for the hood worn up: `hairUp` and `hood` are drawn in place of `hair` and `hoodDown`. */
export const HOOD_BIT = 1 << 30;
/** The Ranger's parts (a type alias: it must be assignable to the shared `Skin`, a record of parts). */
export type RangerSkin = Record<(typeof SKIN_PARTS)[number], SkinPart>;

/** Bind points the paint and the anchors use (the left eye is on +x); the (old) brooch's leaf: its middle, its way to the tip and the way across it (unit vectors). body.test.ts holds the eyes and the mouth to the head's mesh. */
export const FACE: { eyeL: V; eyeR: V; mouth: V; brooch: V; broochWay: V; broochAcross: V } = {
  eyeL: [0.0329, 1.667, 0.0807], eyeR: [-0.0329, 1.667, 0.0807], mouth: [0, 1.6051, 0.0917],   // body.py prints them
  brooch: [0.0962, 1.4189, 0.1176], broochWay: [0.7275, -0.6779, 0.1064], broochAcross: [0.6451, 0.6228, -0.4426],
};

/**
 * The skin from the exported Blender files (the parsed client/assets-src/ranger/body.json and clothes.json, their `parts` merged into
 * one file). It takes the file instead of importing it, so the game's bundle never holds the JSON. A part missing from the file, or a
 * vertex group that is no bone, throws.
 */
export function buildRangerSkin(file: BlendFile): RangerSkin {
  return Object.fromEntries(SKIN_PARTS.map((k) => [k, partFromBlend(file, k, B)])) as RangerSkin;
}
