// The shared gear's build (#486): the bow and the longbow, their string, the arrow, the quiver, the Rapier and the Knife with their
// sheaths, the three swords, the scabbard and the kite shield. All of them are modelled in Blender (client/scripts/blender/gear/ and
// client/scripts/blender/paladin/gear.py build the .blend files in client/assets-src/gear/, export-skin.py writes the .json beside
// each); `buildGearSkin` reads the parts from those files (merged into one `BlendFile`), and build-gear-skin.ts writes them to the
// game's skin file. No browser is needed. Every hero and creature that holds one of them draws these parts, so nothing here knows a holder.
//
// Frames. A part is built in its own frame, in builder units (10 game px; a holder 1.8 tall), and its skin indices are slot numbers
// (`GEAR_SLOTS`): a holder's slot bone is the matrix that carries the part's own frame into the model. The vertex groups of the Blender
// parts are the slot names.
// - bow, longbow: the hand grips at the origin, the upper limb along +y, the bow in the y-z plane, its back (the target's side) to +z,
//   the string on -z. Riser on `bowGrip`, each limb blending from `bowGrip` at its root to `bowUp` / `bowLow` at its tip.
// - string: the nock joint at the origin, its upper half along +y on `stringUp`, its lower along -y on `stringLow`, each
//   `GEAR_BUILD.stringHalf` long. One string serves both bows: `bowBones` stretches each half from the nock to its limb's tip.
// - arrow: the nock (where the string and the fingers hold it) at the origin, the shaft along +z, on `arrow`.
// - quiver: the mouth up (+y), the side that lies on the wearer's back in the plane z = 0 with the wearer on +z; the origin on that
//   side, `GEAR_BUILD.quiver.mouth` under the mouth. On `quiver`.
// - rapier, knife, knightSword, goldenSword, rustySword: the hand grips at the origin, the blade along +y, its width along z, its
//   thickness along x (`SWORD`). On `blade`.
// - rapierSheath, knifeSheath, scabbard: built round the blade in the blade's own frame, so a sheathed blade's `blade` bone is the
//   `sheath` bone. The mouth is at y `GEAR_BUILD.<blade>.mouth`, the sheath runs along +y from there. On `sheath`.
// - kiteShield: the forearm strap at the origin, the forearm along x (the hand toward -x), the face to +z, the round top +y (`SHIELD`).
//   On `shield`.
//
// `info` per point: R the material (`GEAR_MAT`) times `GEAR_BUILD.tag`; the other three by the part (the paint reads them: a blade's
// ridge to edge, a carved or tooled panel, the position along the piece, how open the skin is). uv where a part has ornament.
import { partFromBlend, type BlendFile } from '../skin/blendPart';
import type { SkinPart } from '../skin/mesh';
import type { V } from '../skin/sdf';
import { GEAR_SLOT } from './slots';
import type { GearPart } from './table';

export type { SkinPart } from '../skin/mesh';
export type GearSkin = Record<GearPart, SkinPart>;

/** The paint's materials: `info.x` is one of these times `GEAR_BUILD.tag`. `wood` the bow's, `yew` the longbow's, `wrap` a dark grip leather, `band` a light one. */
export const GEAR_MAT = {
  wood: 0, yew: 1, wrap: 2, band: 3, horn: 4, string: 5, steel: 6, leather: 7, feather: 8, brass: 9, shaft: 10,
  // The sword's and the shield's materials (#493) lie 0.2 or 0.4 beside a whole number: a holder whose material does not know them
  // (the Ranger's paint tests each id within 0.5) rounds them to that one (steel, leather, brass, the string's pale cord), and the
  // file's bytes (steps of about 0.087 tag units, 1/63.75 of info.x) still tell them apart.
  shieldFace: 5.2, shieldRim: 5.6, guard: 5.8, blade: 6.2, rust: 6.4, scabbard: 7.2, shieldBack: 7.4, gilt: 9.2,
  // the matte gold of the shield's sun, a relief on its face (lib.py `sun`): brass to a holder that does not know it
  gold: 9.4,
} as const;

/** The build's measures that the bones, the pose, the paint and the tests read (builder units); the shapes' own are in the Blender scripts. */
export const GEAR_BUILD = {
  /** info.x is the material times this: the skin file keeps info.x from 0 to 4 (1/63.75 a step), the materials go to 10. */ tag: 0.18,
  /** The string: each half's length in its own frame. */ stringHalf: 0.5,
  /** The arrow: from the nock to the head's point. */ arrow: { length: 0.86 },
  /** The quiver: how far its mouth is over the origin. */ quiver: { mouth: 0.2 },
  /** The blades: where the sheath's mouth is, where the blade ends (so its length is `tip` less `from`). */
  rapier: { mouth: 0.078, from: 0.07, tip: 0.925 }, knife: { mouth: 0.066, from: 0.064, tip: 0.346 },
  /** The three swords (gear.py's measures): the scabbard's mouth, the blade's ends. */
  sword: { mouth: 0.084, from: 0.078, tip: 0.93 },
} as const;

/**
 * A sword's working measures in the blade's frame (the hilt at the origin, the blade along +y; gear.py's numbers): the blade's length,
 * the grip's, the cross guard's width; `tip` and `base` the blade's ends (anchors, the swoosh). The Rusty Sword's broken point ends 0.02 short.
 */
export const SWORD: { length: number; grip: number; guard: number; tip: V; base: V } = { length: 0.852, grip: 0.119, guard: 0.22, tip: [0, 0.93, 0], base: [0, 0.078, 0] };
/**
 * The kite shield's working measures in its frame (the forearm strap at the origin, the face to +z; shield.py's numbers): the top's and
 * the point's y, the width, the middle of the forearm's strap and of the hand's (the forearm lies along x, the hand toward -x).
 */
export const SHIELD: { top: number; point: number; width: number; strap: V; grip: V } = { top: 0.4235, point: -0.405, width: 0.457, strap: [0, 0, 0], grip: [-0.135, 0.022, -0.01] };
/** The parts read from the Blender files, and the slot each hangs on (a bow's limbs also weigh on `bowUp` and `bowLow`). */
export const BLEND_PARTS = {
  bow: 'bowGrip', longbow: 'bowGrip', string: 'stringUp', arrow: 'arrow', quiver: 'quiver', rapier: 'blade', rapierSheath: 'sheath', knife: 'blade', knifeSheath: 'sheath',
  knightSword: 'blade', goldenSword: 'blade', rustySword: 'blade', scabbard: 'sheath', kiteShield: 'shield',
} as const;

/**
 * A bow's working points in its own frame: where the string ends on the two limbs, the arrow rest (where a nocked arrow crosses the
 * bow: a holder's muzzle), the string's nock point at rest, how far the nock comes back at full draw, how far a limb's outer part
 * turns then (rad, about x through its hinge), the two hinges (points of the limbs' middle line), and the height the limbs start at.
 *
 * A limb's skin blends between two bones only, so its tip moves as if the limb were hinged at one point; the hinge lies a good way
 * out and the blend is spread along the limb, which bends it with the least S. A bow this short, drawn this far,
 * would have to bend more than looks right: the string's halves grow a little longer instead (`bowBones`).
 */
export const BOW: Record<'bow' | 'longbow', { tipUp: V; tipLow: V; rest: V; nock: V; draw: number; bend: number; hingeUp: V; hingeLow: V; root: number }> = {
  bow: { tipUp: [0, 0.555, -0.16], tipLow: [0, -0.555, -0.16], rest: [0.0237, 0.056, 0], nock: [0, 0.056, -0.16], draw: 0.6, bend: 0.5, hingeUp: [0, 0.3, 0.0143], hingeLow: [0, -0.3, 0.0143], root: 0.168 },
  longbow: { tipUp: [0, 0.84, -0.13], tipLow: [0, -0.84, -0.13], rest: [0.0258, 0.056, 0], nock: [0, 0.056, -0.13], draw: 0.575, bend: 0.4, hingeUp: [0, 0.36, -0.0317], hingeLow: [0, -0.36, -0.0317], root: 0.13 },
};
const SLOT = GEAR_SLOT, BUILD = GEAR_BUILD;

// ---------------------------------------------------------------- the bow's bones
function ident(out: Float32Array, o: number): void { out.fill(0, o, o + 16); out[o] = out[o + 5] = out[o + 10] = out[o + 15] = 1; }
/**
 * A bow's six slot bones at the draw `draw` (0 at rest to 1 full), in the bow's own frame: 16 floats each (a column-major matrix),
 * slot s at `o` + 16 s. A holder multiplies each from the left with its grip's matrix (the bow's frame in the model).
 * - `bowGrip`: the identity.
 * - `bowUp`, `bowLow`: a turn about x through the limb's hinge by `bend` x `draw`, the tips toward the archer.
 * - `stringUp`, `stringLow`: carry the string's origin to the nock point (`nock`, `draw` x the bow's `draw` further back) and each
 *   half's end onto its limb's turned tip; the half is stretched along itself only, so it stays as thick as it is.
 * - `arrow`: the arrow's origin on the nock point, its shaft through `rest`.
 * The nock point (where the drawing hand holds the string) is `stringUp`'s translation: out[o + 60], [o + 61], [o + 62].
 */
export function bowBones(key: 'bow' | 'longbow', draw: number, out: Float32Array, o = 0): void {
  const W = BOW[key], H = BUILD.stringHalf, a = W.bend * draw, ny = W.nock[1], nz = W.nock[2] - W.draw * draw;
  ident(out, o);
  for (let k = 0; k < 2; k++) {
    const root = k ? W.hingeLow : W.hingeUp, tip = k ? W.tipLow : W.tipUp, c = Math.cos(k ? a : -a), s = Math.sin(k ? a : -a), m = o + 16 * (SLOT.bowUp + k);
    ident(out, m);
    out[m + 5] = c; out[m + 6] = s; out[m + 9] = -s; out[m + 10] = c;
    out[m + 13] = root[1] - (c * root[1] - s * root[2]); out[m + 14] = root[2] - (s * root[1] + c * root[2]);
    // the turned tip, and the string's half from the nock to it
    const ty = out[m + 13] + c * tip[1] - s * tip[2], tz = out[m + 14] + s * tip[1] + c * tip[2];
    const h = k ? -H : H, ey = (ty - ny) / h, ez = (tz - nz) / h, l = Math.hypot(ey, ez), g = o + 16 * (SLOT.stringUp + k);
    ident(out, g);
    out[g + 5] = ey; out[g + 6] = ez; out[g + 9] = -ez / l; out[g + 10] = ey / l; out[g + 13] = ny; out[g + 14] = nz;
  }
  // the arrow: z along the shaft, x level, y their cross
  const fx = W.rest[0], fy = W.rest[1] - ny, fz = W.rest[2] - nz, fl = Math.hypot(fx, fy, fz), zx = fx / fl, zy = fy / fl, zz = fz / fl, xl = Math.hypot(zz, zx);
  const xx = zz / xl, xz = -zx / xl, q = o + 16 * SLOT.arrow;
  ident(out, q);
  out[q] = xx; out[q + 2] = xz;
  out[q + 4] = zy * xz; out[q + 5] = zz * xx - zx * xz; out[q + 6] = -zy * xx;
  out[q + 8] = zx; out[q + 9] = zy; out[q + 10] = zz;
  out[q + 13] = ny; out[q + 14] = nz;
}

/**
 * Every gear part, from the exported Blender files merged into one (client/assets-src/gear/*.json; see `mergeBlend`). It is handed in,
 * never imported, so the game's bundle does not hold the JSON. A part missing from the file, or a vertex group that is no slot, throws.
 */
export function buildGearSkin(file: BlendFile): GearSkin {
  return Object.fromEntries(Object.keys(BLEND_PARTS).map((k) => [k, partFromBlend(file, k, SLOT)])) as GearSkin;
}
