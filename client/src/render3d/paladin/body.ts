// The Paladin's build (#493): its proportions, its own bones after the shared human 23, and its skin's parts. The shapes are modelled
// in Blender (client/scripts/blender/paladin/body.py builds client/assets-src/paladin/body.blend, export-skin.py writes body.json);
// `buildPaladinSkin` turns that file into `SkinPart`s, and build-paladin-skin.ts writes them to the game's skin file. No browser is needed.
// Units and frame are the human skeleton's (../human/skeleton.ts): left +x, up +y, front +z, feet at y 0, the crown at 1.8; the bind
// pose is its relaxed A-pose. body.py reads the bones' places from client/assets-src/paladin/rig.json (scripts/blender/rig-json.ts
// writes it from `RIG`; body.test.ts fails when it is stale).
//
// `info` per point: x the material tag times `PALADIN_BUILD.tag` (`MAIL_MAT`, `PLATE_MAT`, `CLOTH_MAT`, `HELM_MAT`; plume, head and hair 0),
// y 1 on a rune band (plates.ts), z along the band or the part (mail: 0; cloth and plume: 0 at the root to 1 at the hem, as uv's v;
// head: 0; hair: 0 on the cap, above 0 to 1 from a lock's root to its tip), w across the band (cloth and plume: 1 on the outer face,
// 0 on the lining; hair: 0 to 1 across a lock, 0.5 its ridge and the cap).
// Every `plate` and `helm` point hangs on one bone with weight 1; `mail`, `cloth` and `plume` blend up to four.
import type { SkinPart } from '../skin/mesh';
import type { V } from '../skin/sdf';
import { partFromBlend, type BlendFile } from '../skin/blendPart';
import { HUMAN, humanRig, type BoneDef, type HumanRig, type Proportions } from '../human/skeleton';
import { GEAR_SLOTS } from '../gear/slots';

export type { SkinPart } from '../skin/mesh';
export type { BlendFile } from '../skin/blendPart';
export { GEAR_SLOTS };

/** A broad, muscular adult man, about 8 heads tall: very wide shoulders over a narrower waist, a long deep chest, a short neck inside the gorget, a small head. */
export const PALADIN_PROPS: Proportions = { crown: 1.8, hip: 1, hipWidth: 0.2, spine: 0.17, chest: 0.24, neck: 0.07, head: 0.19,
  shoulderWidth: 0.46, upperArm: 0.3, foreArm: 0.26, hand: 0.19, thigh: 0.455, shin: 0.42, ankle: 0.075, foot: 0.27 };
const P = PALADIN_PROPS;
/** The figure's height in game px (the crown; the plume rises above it), and game px per builder unit. */
export const PALADIN_TOP = 18, PALADIN_UNIT = PALADIN_TOP / PALADIN_PROPS.crown;

export const MAIL_MAT = { mail: 0, leather: 1, belt: 2, strap: 3 } as const;
export const CLOTH_MAT = { tabard: 0, rear: 1 } as const;

/** The build's measures on the code's side (builder units). The shapes' own numbers are in body.py. */
export const PALADIN_BUILD = {
  /** info.x is the material tag times this: the skin file keeps 0 to 2, the tags go to 4. */ tag: 0.5,
  /** The plate bones' pivots on the left (the right ones mirrored): the pauldron's over the shoulder joint, the tasset's hinge at the fauld's lower edge. */
  pauldron: [0.235, 1.525, 0] as V, tasset: [0.115, 0.925, 0.075] as V,
  /** The tabard's two chains (the left one; x mirrored for the right): its bones' places down the cloth, from under the belt. */
  tabard: [[0.09, 1.03, 0.125], [0.105, 0.86, 0.15], [0.115, 0.68, 0.158]] as V[],
  /** The rear panels' chains, two a panel, down the cloth near its edges: the left panel's outer (at the hip's side) and inner one, the middle panel's left one (the others are these mirrored). */
  rear: [[[0.19, 1.03, 0], [0.238, 0.82, 0.015], [0.246, 0.6, 0.015], [0.252, 0.4, 0.01]], [[0.087, 1.03, -0.113], [0.115, 0.82, -0.134], [0.111, 0.6, -0.142], [0.108, 0.4, -0.15]],
    [[0.04, 1.03, -0.108], [0.058, 0.82, -0.158], [0.057, 0.6, -0.161], [0.058, 0.4, -0.162]]] as V[][],
  /** The plume's strips: the left one's and the middle one's two bones (at the holder's mouth, and where the strip turns down). */
  plume: [[[0.012, 1.8, -0.11], [0.034, 1.76, -0.235]], [[0, 1.8, -0.11], [0, 1.775, -0.245]]] as V[][],
  /** The sheath's place at the left hip, the quiver's on the back (no Paladin shows one), the shield's along the left forearm from the elbow. */
  sheath: [0.2, 1, 0.02] as V, quiver: [-0.09, 1.36, -0.14] as V, shieldAt: 0.13,
  /** The gauntlets are closed fists (body.py's `FIST_TURN`, `FIST_GRIP`; the fingers' curl is the arms' own, 0.9 in the poses): the right fist is turned at the wrist toward the little finger by `turn` (rad), the grip runs across it to the thumb's side through `grip` (along the turned hand from the wrist, off its middle the palm's way). */
  fist: { turn: 0.7, grip: [0.062, 0.034] as readonly number[] },
  /** The left pauldron's bounding box is at least this many times the right one's, in width and in height (body.test.ts). */
  pauldronRatio: 1.3,
} as const;
const BUILD = PALADIN_BUILD;

const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
const SH_Y = P.crown - P.head - P.neck - HUMAN.shoulderDrop * P.neck, ARM = P.upperArm + P.foreArm, HW = P.hipWidth / 2;
const mx = (v: V): V => [-v[0], v[1], v[2]];
/** A point on the left arm's bind line `d` from the shoulder, `out` off it away from the body, `fwd` forward. */
const armAt = (d: number, out = 0, fwd = 0): V => [P.shoulderWidth / 2 + SIN * d + COS * out, SH_Y - COS * d + SIN * out, fwd];
const GRIP = armAt(ARM + 0.045, -0.03);
/** The left fist's grip point in the bind pose (the left fist is square to its forearm; the right fist's is the `blade` bone's place). */
export const GRIP_L: V = armAt(ARM + BUILD.fist.grip[0], -BUILD.fist.grip[1]);
const chain = (name: string, parent: string, at: readonly V[]): BoneDef[] => at.map((p, r): BoneDef => [`${name}${r}`, r ? `${name}${r - 1}` : parent, p]);

/**
 * The Paladin's own bones after the 23. Plate bones 8 (each plate rides one bone): `pauldronL/R` (parent chest), `elbowL/R` (the elbow
 * guards; parent upperArm, at the elbow), `kneeL/R` (the knee guards; parent thigh, at the knee), `tassetL/R` (parent hips, at their hinge).
 * Cloth 36: the tabard `tabard<column><row>` (2 x 3, parent hips), the rear panels `rear<chain><row>` (6 x 4: two chains a panel, the left panel's outer and inner, the middle's left and right,
 * the right panel's inner and outer; parent hips), the plume's strips `plume<strip><row>` (3 x 2, parent head). Then `GEAR_SLOTS` where the gear rests on a standing Paladin:
 * the blade in the right fist's grip (`PALADIN_BUILD.fist`), the sheath at the left hip, the shield on the left forearm.
 */
export const PALADIN_EXTRA: readonly BoneDef[] = [
  ['pauldronL', 'chest', BUILD.pauldron], ['pauldronR', 'chest', mx(BUILD.pauldron)],
  ['elbowL', 'upperArmL', armAt(P.upperArm)], ['elbowR', 'upperArmR', mx(armAt(P.upperArm))],
  ['kneeL', 'thighL', [HW, P.ankle + P.shin, 0]], ['kneeR', 'thighR', [-HW, P.ankle + P.shin, 0]],
  ['tassetL', 'hips', BUILD.tasset], ['tassetR', 'hips', mx(BUILD.tasset)],
  ...chain('tabard0', 'hips', BUILD.tabard), ...chain('tabard1', 'hips', BUILD.tabard.map(mx)),
  ...chain('rear0', 'hips', BUILD.rear[0]), ...chain('rear1', 'hips', BUILD.rear[1]), ...chain('rear2', 'hips', BUILD.rear[2]),
  ...chain('rear3', 'hips', BUILD.rear[2].map(mx)), ...chain('rear4', 'hips', BUILD.rear[1].map(mx)), ...chain('rear5', 'hips', BUILD.rear[0].map(mx)),
  ...chain('plume0', 'head', BUILD.plume[0]), ...chain('plume1', 'head', BUILD.plume[1]), ...chain('plume2', 'head', BUILD.plume[0].map(mx)),
  ['bowGrip', 'handL', GRIP], ['bowUp', 'bowGrip', [GRIP[0], GRIP[1] + 0.2, GRIP[2]]], ['bowLow', 'bowGrip', [GRIP[0], GRIP[1] - 0.2, GRIP[2]]],
  ['stringUp', 'bowGrip', [GRIP[0], GRIP[1] + 0.45, GRIP[2] - 0.1]], ['stringLow', 'bowGrip', [GRIP[0], GRIP[1] - 0.45, GRIP[2] - 0.1]],
  ['arrow', 'bowGrip', [GRIP[0], GRIP[1] + 0.02, GRIP[2]]],
  ['blade', 'handR', mx(armAt(ARM + BUILD.fist.grip[0] * Math.cos(BUILD.fist.turn), -BUILD.fist.grip[1], -BUILD.fist.grip[0] * Math.sin(BUILD.fist.turn)))], ['sheath', 'hips', BUILD.sheath], ['quiver', 'chest', BUILD.quiver],
  ['shield', 'foreArmL', armAt(P.upperArm + BUILD.shieldAt, 0.04)],
];
export const RIG: HumanRig = humanRig(PALADIN_PROPS, PALADIN_EXTRA);
export const BONES = RIG.n;
export const B: Record<string, number> = RIG.B;
/** The first gear slot's bone. */
export const GEAR_BASE = BONES - GEAR_SLOTS.length;

export const SKIN_PARTS = ['mail', 'plate', 'cloth', 'helm', 'plume', 'head', 'hair'] as const;
/** The show mask's bit (above the gear's) for the helmet: `helm` and `plume` are drawn, without it `head` and `hair`. */
export const HELM_BIT = 1 << 30;
/** The Paladin's parts (a type alias: it must be assignable to the shared `Skin`, a record of parts). */
export type PaladinSkin = Record<(typeof SKIN_PARTS)[number], SkinPart>;

/** Bind points for the paint and the anchors: the bare head's eyes and mouth, the middle of the helmet's sight slit. body.test.ts holds them to the shapes. */
export const FACE: { eyeL: V; eyeR: V; mouth: V; slit: V } = { eyeL: [0.0334, 1.6855, 0.0787], eyeR: [-0.0334, 1.6855, 0.0787], mouth: [0, 1.6286, 0.0945], slit: [0, 1.7083, 0.1262] };   // body.py prints them

/**
 * The skin from the exported Blender file (the parsed client/assets-src/paladin/body.json). It takes the file instead of importing
 * it, so the game's bundle never holds the JSON; there is no mesher to run, so no `cell`.
 */
export function buildPaladinSkin(file: BlendFile): PaladinSkin {
  return Object.fromEntries(SKIN_PARTS.map((k) => [k, partFromBlend(file, k, B)])) as PaladinSkin;
}
