// The Elven Ranger's build (#486): its proportions, its own bones after the shared human 23, and its shapes: body, head, hair, clothes,
// leather and cape, built ahead of time into `SkinPart`s (build-ranger-skin.ts writes them to a file); no browser is needed.
// Units and frame are the human skeleton's (../human/skeleton.ts): left +x, up +y, front +z, feet at y 0, the crown at 1.8; the bind
// pose is its relaxed A-pose. The shapes and the mesher come from ../skin/sdf, the cloth sheets from ../skin/sheet, the tidying of a
// coarse skin from ../skin/tidy.
//
// `info` per point: x the material tag times `RANGER_BUILD.tag` (body: 1 trousers, 2 sleeve, 3 glove; head: 0 skin; cloth: 0 tunic, 1 cowl; leather: 0 jerkin,
// 1 bracer and glove, 2 belt and strap, 3 boot, 4 metal fittings; head, hair and cape 0), y 1 on ornament surfaces (where the paint may draw vines and
// leaves), z along the part (0 root to 1 tip: arms from the shoulder, legs from the hip, the trunk's clothes from the tunic's top to its
// hem, the hair from the hairline, the cape from the cowl), w how open the skin is (1 free, less in a crease); on the cape and the
// tunic's skirt w is 1 on the outer face and 0 on the lining.
//
// The cape is hung for a left arm at rest, `RANGER_BUILD.capeArm` lower than the bind pose's (in the bind pose the arm stands through
// it). Its column 0 lies over that arm and its first bone pivots at the shoulder joint: a pose turns `cape00` by the arm's raise plus
// `capeArm`, and the rows below hang from it.
import { ball, cone, field, kite, norm, outline, plate, skin, slab, type Prim, type SdfMesh, type Tag, type V } from '../skin/sdf';
import { Buf, part, type SkinPart, type Wt } from '../skin/mesh';
import { hang, join, shell } from '../skin/sheet';
import { fieldOf, trued, uncovered, type Dist } from '../skin/tidy';
import { HUMAN, humanRig, type BoneDef, type HumanRig, type Proportions } from '../human/skeleton';
import { GEAR_SLOTS } from '../gear/slots';

export type { SkinPart } from '../skin/mesh';
export { GEAR_SLOTS };

/** Slender: narrow shoulders and hips, long legs (the hip joints at 53 % of the height). */
export const RANGER_PROPS: Proportions = { crown: 1.8, hip: 1, hipWidth: 0.17, spine: 0.17, chest: 0.22, neck: 0.1, head: 0.2,
  shoulderWidth: 0.34, upperArm: 0.29, foreArm: 0.25, hand: 0.185, thigh: 0.46, shin: 0.43, ankle: 0.07, foot: 0.25 };
const P = RANGER_PROPS;
/** The figure's height in game px (the crown), and game px per builder unit: the one source of both (the figure and its materials use them). */
export const RANGER_TOP = 18, RANGER_UNIT = RANGER_TOP / RANGER_PROPS.crown;
const DEG = Math.PI / 180;

/** The build's own measures (builder units): what the shapes, the sheets and the bones below agree on. */
export const RANGER_BUILD = {
  /** info.x is the material tag times this: the skin file keeps 0 to 2, the tags go to 3. */ tag: 0.5,
  /** The game's skin fineness, and each run of the mesher as a share of it: fine where the detail is (face, fingers), coarse on the smooth limbs. */
  cell: 0.012, cells: { body: 4 / 3, head: 0.5, fingers: 0.5, hair: 0.8, cloth: 0.8, torso: 1, arms: 1, boots: 1, metal: 0.5 },
  /** How far a shape's bone pulls on the skin beside it. */ reach: 0.06,
  /** The tunic: its shoulder line, its hem's points (mid-thigh), the belt's middle, where its skirt hangs from. */ tunicTop: 1.5, hem: 0.63, waist: 1.035,
  /** The skirt's side slits: from this share of its length down, opening to this angle (rad) at the hem. */ slitFrom: 0.2, slit: 0.3,
  /** The skirt's panels end in a point in front and behind (the user's reference, 2026-12-03): the share of its length it has at the slits (1: a level hem). */ skirtSide: 0.5,
  /** Cloth sheets: their thickness, how far their middle lies off what is under them. */ cloth: 0.012, clear: 0.009,
  /**
   * The cape, round the body from the front (0) over the left side (a quarter turn): where it starts and ends, how long its short
   * front and its long back hang (from under the cowl's rolls), between which angles it grows, the arm it is hung for (rad under the bind pose's).
   */
  // a full cape (the user, 2026-12-02): round the back to the same angle on the right; its length goes by the angle from the front on either side
  // round 3 (the user's reference, 2026-12-03): it hangs behind the arms, so the layered front shows, and down to the calf (round 2: from 32 to 328 deg, long 1.07, grown between 42 and 88 deg)
  capeFrom: 106 * DEG, capeTo: 254 * DEG, capeShort: 0.17, capeLong: 1.26, capeGrow: [96 * DEG, 114 * DEG], capeArm: 0.52,
  /** The cape's bones: its five columns' angles (over the left arm, back left, the spine, back right, over the right arm) and its four rows' lengths down the cloth (row 0 at the shoulder, row 0 to row 1 the upper arm's stretch). */
  capeCols: [88 * DEG, 140 * DEG, 180 * DEG, 220 * DEG, 272 * DEG], capeRows: [0.1, 0.38, 0.62, 0.86],
  /** The cowl's mantle: its top, how far it stays off the trunk. The jerkin: how far it stands off the trunk, its V opening's top, point and slope (half width per height). */
  cowlTop: 1.56, cowlOff: 0.03, jerkinOff: 0.018, vTop: 1.47, vPoint: 1.19, vSlope: 0.3,
  /**
   * The two hung sheets. `strands` x `steps`: the grid the cloth is hung on; `cells`: the sheet's mesh, across x down (the skirt's per
   * panel); `fold`: the folds' depth; `waves`: the folds as sine waves (how many, phase, share): the skirt's round the body, the
   * cape's across it. The cape's `edge`: its width for the ornament band along its free edges; `hem`: the hem's wobble (depth, waves per rad).
   */
  // `grow`: between where the folds grow to their depth (the skirt: shares of its length; the cape: lengths down it)
  skirt: { strands: 72, steps: 40, cells: [26, 26], fold: 0.012, waves: [[7, 0.5, 0.6], [11, 1.7, 0.4]], grow: [0.15, 0.8] },
  cape: { strands: 92, steps: 72, cells: [54, 44], fold: 0.022, waves: [[6, 0.8, 0.6], [10, 2.1, 0.4]], grow: [0.35, 0.85], edge: 1, hem: [0.1, 0.45] },   // `hem`: how much longer its front corners hang (a point each), and over which angle from the front edge that runs out
  /**
   * A ball round the head, a little wider than the skull's own (half axes 0.069, 0.088, 0.09 about [0, 1.712, -0.016]): centre, radius.
   * No shape is built from it; body.test.ts measures the ears against it (their tips stand at least 0.05 out of it).
   */
  headAt: [0, 1.69, 0] as V, headR: 0.105,
  /** The brooch's leaf: how far its origin lies behind `FACE.brooch` along its way, and its outline (along, across) from that origin. */
  brooch: { back: 0.03, outline: [[-0.006, 0], [0.012, -0.019], [0.036, -0.018], [0.07, 0], [0.036, 0.018], [0.012, 0.019]] },
  /** The tunic's lacing: the heights its two raised edges run through, top to bottom. */
  lace: [1.45, 1.385, 1.32, 1.25, 1.2],
  /** The quiver strap's middle plane across the trunk: its normal (x, y) and a point (x, y) it runs through. */
  strap: { normal: [0.858, 0.513], through: [-0.118, 1.46] },
  /** Round 2's leaf buckle (the paint's kite: half sizes along the belt and across it, thickness); round 3 has a metal frame. */
  buckle: [0.038, 0.032, 0.007],
  /** The belt pouches' angles round the body (deg). The ring clasp: 0, how far down the cowl's mantle it sits (a share), its radius, its wire's. */
  pouches: [-42, 44], clasp: [0, 0.62, 0.021, 0.0055],
  /** The boot cuff's top: its height at z 0 and its rise per z. */
  cuff: [0.455, 0.22],
  /** The bangs' strands beside the forelock: where across the forehead (x), how far down its tip hangs (y). None: only the forelock. */
  // (the user, 2026-12-03, second look: more confused, less sleek, more strands in the face) the third number: how far the tip leans across (x)
  bangs: [[-0.05, 1.728, 0.012], [-0.04, 1.706, -0.006], [-0.03, 1.716, 0.016], [-0.018, 1.698, -0.01], [-0.006, 1.724, -0.014], [0.006, 1.708, 0.012], [0.03, 1.72, -0.016], [0.04, 1.702, 0.008], [0.052, 1.73, -0.012]] as number[][],
  /** The legs' thickness (thighs, knees, shins and the boots' shafts) against round 2's (the user, 2026-12-03: too thin). */
  leg: 1.32 /* 1.15 until the fourth look of round 3: still very thin */, /** The arms' thickness against round 2's. */ arm: 1.12,
  /** The ears under the hood: the cloth lies over their tips (a ball of the hood's guide on each side: centre on the left, radius). */
  hoodEar: [[0.084, 1.742, -0.098], 0.026] as [V, number],
  /** Round 2's folded boot top (true) or round 3's shin guard and straps; the straps' heights; the forearm straps' places along the arm from the elbow. */
  bootCuff: false, bootStraps: [0.21, 0.33], armStraps: [0.115, 0.2],
  /**
   * The hood, worn up (the variant the show mask's `HOOD_BIT` turns on): a sheet laid on a guide, which is a ball round the head and
   * its hair (centre, half axes), a funnel from it down to the cowl (from, to, the two radii; `k` blends them) and the cowl's mantle
   * `lie` off. Its arches run from the rim round the face back to the neckline, each cast from `eye` inside the guide: their ends go
   * round the mantle (`seam` down it) from the angle `from` to `to`, their tops from `peak` (rad above the front) over the crown down
   * to the mantle's back. `cells`: across x back; `chest`: between which heights its points pass from the head's bone to the chest's;
   * `band`: between which distances from the rim the ornament band ends. It is large and pointed (the user's brief, 2026-12-02): over
   * the head (`up`: between which heights) its middle is lifted to a peak (`point`: how high, over which half width) with a raised
   * seam along it (`ridge`: height, half width), and at the rim pushed forward over the forehead (`brim`), so the opening is a V.
   */
  hood: {
    // round 3 (the user, 2026-12-03: the round-2 hood read as a stiff round helmet): no narrowing at the neck, the cloth falls from the
    // head straight onto the shoulders (`drape`: a second ball there, centre and half axes) and lies in folds
    // (round 2: ball [0, 1.725, -0.015] / [0.156, 0.16, 0.16], funnelR [0.135, 0.125], k 0.05, seam 0.42, point [0.04, 0.12], brim 0.035)
    // (the user, 2026-12-03, second look: still too blown up, too big: nearer the head, a smaller drape, shallower folds, less flare;
    // before: ball [0, 1.73, -0.02] / [0.138, 0.15, 0.16], funnelR [0.12, 0.135], drape [0.178, 0.11, 0.128], point [0.055, 0.1], brim 0.05, fold 0.016, flare 0.14)
    // (third look: still too big for the head; second look: ball [0, 1.722, -0.02] / [0.126, 0.136, 0.146], funnelR [0.105, 0.118], drape [0.158, 0.095, 0.113])
    ball: [[0, 1.718, -0.026], [0.104, 0.118, 0.13]] as [V, V], funnel: [[0, 1.7, -0.03], [0, 1.53, -0.02]] as [V, V], funnelR: [0.09, 0.104], k: 0.06,
    drape: [[0, 1.49, -0.012], [0.146, 0.088, 0.106]] as [V, V],
    eye: [0, 1.64, -0.03] as V, seam: 0.8, lie: 0.02, from: 38 * DEG, to: 115 * DEG, peak: 54 * DEG, cells: [56, 44], chest: [1.68, 1.56], band: [0.035, 0.06],
    up: [1.7, 1.8], point: [0.05, 0.115], ridge: [0.006, 0.02], brim: 0.05,
    /** The point of the rim's top middle: how far forward it runs, over which half width, how far it hangs down. [0, 1, 0]: none. */
    tip: [0.045, 0.06, 0.02],
    /** The folds, running down the sides from the crown to the shoulders: their depth, the two waves' counts from the rim back, how far the rim's sides flare out past the face (a share of x). */
    fold: 0.01, folds: [1.6, 3.7], flare: 0.05,
  },
  /** The leather yoke on the shoulders: from and to which share down the cowl's mantle, how much further its four points reach, how far off the mantle it lies (over the cape), its mesh (round x down), its thickness; and how far off the mantle the brooch sits (on the yoke). */
  // `cape`: between which angles from the front the cape comes under it; `over`: how much further off it lies there (at the top, more per share down)
  yoke: { from: 0.3, to: 0.95, point: 0.5, off: 0.036, cape: [90 * DEG, 105 * DEG], over: [0.012, 0.03], cells: [64, 8], thick: 0.008 }, broochOff: 0.014,
  /** Which of the two shoulder layers is built: the leaf plates of round 3 (true) or round 2's four-pointed yoke. */
  plates: true,
  /**
   * The shoulder guards' leaf plates. `rows`, top row first: where down the mantle a row's plates begin (shares; past 1 they hang over
   * its edge), their length (shares), how far off the mantle they lie, then each plate's angle round the body (deg, left side).
   * A plate's half width at its root, how fast it runs to its point, how far its point stands up, its rib's height, its mesh, its thickness.
   */
  pauldron: { rows: [[0.9, 0.55, 0.05, 46, 71, 96], [1.18, 0.52, 0.042, 58, 84], [1.42, 0.5, 0.034, 48, 71, 94]] as number[][], wide: 0.068, taper: 1.8, lift: 0.012, rib: 0.008, cells: [6, 7], thick: 0.009 },
} as const;
const BUILD = RANGER_BUILD;

const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
const SH_Y = P.crown - P.head - P.neck - HUMAN.shoulderDrop * P.neck, ARM = P.upperArm + P.foreArm, HW = P.hipWidth / 2;
const HIP_Y = P.ankle + P.shin + P.thigh, KNEE_Y = P.ankle + P.shin, LEG = BUILD.leg;
const mx = (s: number, v: V): V => [s * v[0], v[1], v[2]];
/** A point of the left arm in the bind pose: `d` along it from the shoulder, `out` off it to the back of the hand's side, `fwd` to the front. */
const armAt = (d: number, out = 0, fwd = 0): V => [P.shoulderWidth / 2 + SIN * d + COS * out, SH_Y - COS * d + SIN * out, fwd];
/** The left arm in the bind pose: its shoulder joint, the way it runs, and the way to the back of the hand's side (the right arm's are these mirrored in x). */
export const SHOULDER: V = armAt(0), ARM_WAY: V = [SIN, -COS, 0], ARM_OUT: V = [COS, SIN, 0];
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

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

export const SKIN_PARTS = ['body', 'head', 'hair', 'cloth', 'leather', 'cape', 'hairUp', 'hood'] as const;
/** The show mask's bit (above the gear's) for the hood worn up: `hairUp` and `hood` are drawn in place of `hair`. */
export const HOOD_BIT = 1 << 30;
/** The Ranger's parts (a type alias: it must be assignable to the shared `Skin`, a record of parts). */
export type RangerSkin = Record<(typeof SKIN_PARTS)[number], SkinPart>;

// ---------------------------------------------------------------- shapes
/** A prim's tag: its material and whether it is an ornament surface (the mesher keeps the first value for itself). */
const T = (mat: number, orn = 0): Tag => [0, mat, orn, 0];
/** Any shape by its own distance; `c` and `br` are a ball that holds it. */
const shape = (fn: Dist, c: V, br: number, bone: number, tag: Tag, k = 0.02): Prim => ({ a: c, ra: 0, rb: 0, k, bone, tag, c, br, fn });
const cut = (p: Prim): Prim => ({ ...p, sub: true });
/** A plate as a pointed guard: a kite. */
const guard = (p: Prim): Prim => { p.box!.rhomb = true; return p; };

/** The trunk under the clothes: only a field the clothes are laid on, no skin of its own. */
const TRUNK: Prim[] = [
  // (the user, 2026-12-03, second look: the body less slender; before: half widths 0.132, 0.112, 0.152, the shoulder line to 0.125)
  ball([0, 1.0, 0], [0.143, 0.1, 0.098], 0, T(0), 0.08), ball([0, 1.15, 0.002], [0.123, 0.13, 0.085], 0, T(0), 0.08),
  ball([0, 1.36, 0], [0.164, 0.16, 0.101], 0, T(0), 0.08), cone([-0.134, 1.435, -0.012], [0.134, 1.435, -0.012], 0.05, 0.05, 0, T(0), 0.06),
  ball([0.062, 1.385, 0.062], [0.062, 0.045, 0.034], 0, T(0), 0.05), ball([-0.062, 1.385, 0.062], [0.062, 0.045, 0.034], 0, T(0), 0.05),
  ball([0.07, 1.37, -0.07], [0.06, 0.07, 0.03], 0, T(0), 0.05), ball([-0.07, 1.37, -0.07], [0.06, 0.07, 0.03], 0, T(0), 0.05),
];
const trunk: Dist = (x, y, z) => field(TRUNK, x, y, z);
/** How far in front of the body's axis the trunk, grown by `off`, ends at (x, y). */
function trunkZ(x: number, y: number, off: number): number {
  let a = 0, b = 0.3;
  for (let i = 0; i < 24; i++) { const m = (a + b) / 2; if (trunk(x, y, m) < off) a = m; else b = m; }
  return (a + b) / 2;
}
/** How far from the body's axis the trunk, grown by `off`, ends at the height y in the way of the angle `a` round the body. */
function trunkR(a: number, y: number, off: number): number {
  const x = Math.sin(a), z = Math.cos(a);
  let lo = 0, hi = 0.3;
  for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if (trunk(x * m, y, z * m) < off) lo = m; else hi = m; }
  return (lo + hi) / 2;
}
/** The trunk's bones by height. */
const TRUNK_BANDS: [lo: number, hi: number, bone: string][] = [[0.8, 1.09, 'hips'], [1.09, 1.27, 'spine'], [1.27, 1.7, 'chest']];
/** A shape that wraps the trunk, cut into one prim per trunk bone (a little overlapped) so it bends with the spine. */
function wrapped(fn: Dist, lo: number, hi: number, tag: Tag, k = 0.02): Prim[] {
  return TRUNK_BANDS.filter(([a, b]) => a < hi && b > lo).map(([a, b, bone]) => {
    const y0 = Math.max(a - 0.012, lo), y1 = Math.min(b + 0.012, hi);
    return shape((x, y, z) => Math.max(fn(x, y, z), y0 - y, y - y1), [0, (y0 + y1) / 2, 0], (y1 - y0) / 2 + 0.26, B[bone], tag, k);
  });
}

const COWL_TOP = BUILD.cowlTop, COWL_OFF = BUILD.cowlOff, JERKIN_OFF = BUILD.jerkinOff;
/** The angle round the body: 0 in front, a quarter turn over the left side. */
const round = (x: number, z: number) => Math.atan2(x, z);
/** The cowl's lower edge by the angle round the body: lowest in front, highest over the shoulders. */
const cowlEdge = (a: number) => 1.415 - 0.02 * Math.cos(a) + 0.025 * Math.sin(a) ** 2;
/** The cowl's mantle is a cone of cloth from the neck to the shoulders: its half axes at the share `t` of the way down. */
const mantleRx = (t: number) => 0.062 + 0.135 * t ** 0.75, mantleRz = (t: number, back: boolean) => (back ? 0.055 + 0.052 * t ** 0.75 : 0.058 + 0.077 * t ** 0.75);
/** A point of the mantle's surface: at the angle `a` round the body, the share `t` down from its top, `off` off it. */
function mantleAt(a: number, t: number, off = 0): V {
  return [(mantleRx(t) + off) * Math.sin(a), COWL_TOP - t * (COWL_TOP - cowlEdge(a)), (mantleRz(t, Math.cos(a) < 0) + off) * Math.cos(a) - 0.008];
}

/** The brooch's leaf on the mantle, its tip down and to the left: its way, the mantle's way across it there (`raw`), and the way across the leaf's own plane. */
const BROOCH = (() => {
  const at = (a: number, t: number) => mantleAt(a, t, BUILD.broochOff), sub = (p: V, q: V): V => [p[0] - q[0], p[1] - q[1], p[2] - q[2]];
  const raw = norm(sub(at(0.45, 0.68), at(0.35, 0.68))), down = norm(sub(at(0.4, 0.76), at(0.4, 0.6)));
  const way = norm([0.8 * down[0] + 0.55 * raw[0], 0.8 * down[1] + 0.55 * raw[1], 0.8 * down[2] + 0.55 * raw[2]]);
  // as `leaf` squares its plane
  const n = norm([way[1] * raw[2] - way[2] * raw[1], way[2] * raw[0] - way[0] * raw[2], way[0] * raw[1] - way[1] * raw[0]]);
  const across: V = [n[1] * way[2] - n[2] * way[1], n[2] * way[0] - n[0] * way[2], n[0] * way[1] - n[1] * way[0]];
  return { way, raw, across };
})();
/** Bind points the paint and the anchors use (the left eye is on +x); the brooch's leaf: its middle, its way to the tip and the way across it (unit vectors). */
export const FACE: { eyeL: V; eyeR: V; mouth: V; brooch: V; broochWay: V; broochAcross: V } = { eyeL: [0.0329, 1.667, 0.0807], eyeR: [-0.0329, 1.667, 0.0807] /* the Blender head's (scripts/blender/ranger/body.py prints them) */, mouth: [0, 1.6051, 0.0917], brooch: mantleAt(0.5, 0.9, BUILD.broochOff), broochWay: BROOCH.way, broochAcross: BROOCH.across };

/** The pelvis and the thighs in their trousers: the body's, and what the skirt lies on. */
function legPrims(): Prim[] {
  const ps: Prim[] = [ball([0, 0.975, -0.005], [0.132, 0.085, 0.092], B.hips, T(1), 0.05)];
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const thigh = cone([s * HW, HIP_Y, 0], [s * HW, KNEE_Y, 0.004], 0.074 * LEG, 0.05 * LEG, B[`thigh${side}`], T(1), 0.04);
    thigh.wr = 0.035;
    ps.push(thigh, cone([s * HW, 0.86, 0.02], [s * HW, 0.63, 0.018], 0.052 * LEG, 0.042 * LEG, B[`thigh${side}`], T(1), 0.04),
      cone([s * (HW + 0.004), 0.9, -0.03], [s * HW, 0.7, -0.018], 0.05 * LEG, 0.04 * LEG, B[`thigh${side}`], T(1), 0.04));
  }
  return ps;
}

/** One arm's shapes, `RANGER_BUILD.arm` as thick as `leanArm`'s. */
const armPrims = (side: 'L' | 'R', s: number): Prim[] => leanArm(side, s).map((p) => ({ ...p, ra: p.ra * BUILD.arm, rb: p.rb * BUILD.arm, r: p.r && [p.r[0] * BUILD.arm, p.r[1] * BUILD.arm, p.r[2] * BUILD.arm] }));
/** One arm's shapes, lean and muscled: shoulder cap, biceps to the front, triceps behind, the elbow, the forearm's belly below it. */
function leanArm(side: 'L' | 'R', s: number): Prim[] {
  const m = (v: V) => mx(s, v), ua = B[`upperArm${side}`], fa = B[`foreArm${side}`], el = P.upperArm, SKIN = T(2);   // in a long sleeve (the user's reference, 2026-12-03)
  return [
    // the deltoid: a cap from the shoulder's top that runs to a point half way down the upper arm's outside
    cone(m(armAt(-0.012, 0.012)), m(armAt(0.06, 0.016)), 0.049, 0.04, ua, SKIN, 0.05), cone(m(armAt(0.06, 0.016)), m(armAt(0.15, 0.008)), 0.036, 0.02, ua, SKIN, 0.04),
    // the upper arm, slim at the elbow, with the biceps' swell in front and the triceps' behind
    cone(m(armAt(0)), m(armAt(el)), 0.038, 0.029, ua, SKIN, 0.04),
    cone(m(armAt(0.085, -0.004, 0.017)), m(armAt(0.165, -0.004, 0.019)), 0.03, 0.031, ua, SKIN, 0.035), cone(m(armAt(0.165, -0.004, 0.019)), m(armAt(0.245, 0, 0.01)), 0.031, 0.018, ua, SKIN, 0.035),
    cone(m(armAt(0.07, 0.008, -0.017)), m(armAt(0.16, 0.006, -0.019)), 0.027, 0.029, ua, SKIN, 0.035), cone(m(armAt(0.16, 0.006, -0.019)), m(armAt(0.25, 0.002, -0.01)), 0.029, 0.019, ua, SKIN, 0.035),
    // the elbow's point, then the forearm: full below the elbow, tapering to the wrist
    ball(m(armAt(el, 0.006, -0.014)), [0.026, 0.026, 0.026], fa, SKIN, 0.03),
    cone(m(armAt(el)), m(armAt(ARM)), 0.03, 0.024, fa, SKIN, 0.04),
    cone(m(armAt(el + 0.02, 0.005, 0.006)), m(armAt(el + 0.06, 0.004, 0.004)), 0.029, 0.031, fa, SKIN, 0.035), cone(m(armAt(el + 0.06, 0.004, 0.004)), m(armAt(el + 0.2, 0, 0)), 0.031, 0.023, fa, SKIN, 0.035)];
}

function bodyPrims(): Prim[] {
  const ps = legPrims();
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    ps.push(...armPrims(side, s));
    // the shoulder on the chest: its top, the chest muscle's strand to the arm in front, the shoulder blade's behind, so the arm flows out of the trunk
    const C = B.chest, sh = armAt(0);
    ps.push(ball([s * (sh[0] - 0.035), sh[1] - 0.005, -0.006], [0.05, 0.045, 0.05], C, T(2), 0.05),
      cone([s * 0.1, 1.4, 0.05], mx(s, armAt(0.05, -0.012, 0.022)), 0.04, 0.03, C, T(2), 0.05), cone([s * 0.1, 1.4, -0.06], mx(s, armAt(0.05, -0.008, -0.024)), 0.04, 0.03, C, T(2), 0.05));
    // the knee and the shin down into the boot
    ps.push(ball([s * HW, KNEE_Y, 0.014], [0.046 * LEG, 0.05, 0.046 * LEG], B[`shin${side}`], T(1), 0.03), cone([s * HW, KNEE_Y, 0], [s * HW, 0.34, 0], 0.047 * LEG, 0.04 * LEG, B[`shin${side}`], T(1), 0.04));
  }
  return ps;
}

/** One hand's fingers and thumb, in the glove's leather: four fingers side by side on the finger-curl bone, relaxed (a little bent to the palm). */
function fingerPrims(side: 'L' | 'R', s: number): Prim[] {
  const m = (v: V) => mx(s, v), hand = B[`hand${side}`], fing = B[`fingers${side}`], kn = ARM + HUMAN.knuckle * P.hand, SKIN = T(3), ps: Prim[] = [];
  [[0.032, 0.098], [0.011, 0.108], [-0.01, 0.1], [-0.03, 0.08]].forEach(([z, len]) => {
    ps.push(cone(m(armAt(kn - 0.035, -0.002, z * 0.9)), m(armAt(kn, -0.003, z)), 0.0135, 0.013, hand, SKIN, 0.006),
      cone(m(armAt(kn, -0.003, z)), m(armAt(kn + len * 0.55, -0.011, z)), 0.013, 0.0115, fing, SKIN, 0.006),
      cone(m(armAt(kn + len * 0.55, -0.011, z)), m(armAt(kn + len, -0.027, z * 0.96)), 0.0115, 0.0095, fing, SKIN, 0.006));
  });
  ps.push(cone(m(armAt(ARM + 0.035, -0.007, 0.04)), m(armAt(ARM + 0.078, -0.014, 0.063)), 0.016, 0.014, hand, SKIN, 0.006),
    cone(m(armAt(ARM + 0.078, -0.014, 0.063)), m(armAt(ARM + 0.118, -0.026, 0.07)), 0.014, 0.011, hand, SKIN, 0.006));
  return ps;
}

/** A flat shape standing in a plane of its own: `o` its origin, `a` and (about) `w0` the plane's two ways; the outline in (along a, across), half as thick as `rim` at the edge and `mid` inside. */
function leaf(o: V, a: V, w0: V, pts: [number, number][], rim: number, mid: number, bone: number, tag: Tag, k = 0.01): Prim {
  const n = norm([a[1] * w0[2] - a[2] * w0[1], a[2] * w0[0] - a[0] * w0[2], a[0] * w0[1] - a[1] * w0[0]]);
  const w: V = [n[1] * a[2] - n[2] * a[1], n[2] * a[0] - n[0] * a[2], n[0] * a[1] - n[1] * a[0]];
  const far = Math.max(...pts.map((q) => Math.hypot(q[0], q[1])));
  return shape((x, y, z) => {
    const px = x - o[0], py = y - o[1], pz = z - o[2];
    const d2 = outline(pts, px * a[0] + py * a[1] + pz * a[2], px * w[0] + py * w[1] + pz * w[2]);
    const dz = Math.abs(px * n[0] + py * n[1] + pz * n[2]) - (rim + (mid - rim) * smooth(0, 0.018, -d2));
    return Math.hypot(Math.max(d2, 0), Math.max(dz, 0)) + Math.min(Math.max(d2, dz), 0) - 0.003;
  }, o, far + mid + 0.01, bone, tag, k);
}

/** An ear's rims: how far along it, how far each rim lies off its middle line, the rim's radius. */
const EAR: [along: number, half: number, r: number][] = [[-0.004, 0.01, 0.012], [0.03, 0.016, 0.0115], [0.075, 0.0115, 0.0095], [0.112, 0.005, 0.0075], [0.147, 0, 0.0045]];
function headPrims(): Prim[] {
  const H = B.head, S = T(0), ps: Prim[] = [
    // an egg of a skull, the face's round mass in front of it, narrowing in a V to a pointed chin
    ball([0, 1.712, -0.016], [0.069, 0.088, 0.09], H, S, 0.04), ball([0, 1.672, 0.024], [0.056, 0.068, 0.064], H, S, 0.04),
    cone([0, 1.645, 0.034], [0, 1.606, 0.045], 0.045, 0.028, H, S, 0.035), ball([0, 1.596, 0.053], [0.019, 0.012, 0.013], H, S, 0.02),
    // the neck, down into the cowl
    cone([0, 1.6, -0.012], [0, 1.52, -0.016], 0.043, 0.046, B.neck, S, 0.04), cone([0, 1.53, -0.016], [0, 1.44, -0.014], 0.046, 0.05, B.chest, S, 0.04),
    cone([0, 1.585, 0.022], [0, 1.535, 0.02], 0.014, 0.012, B.neck, S, 0.02),
    // a straight narrow nose with a bridge, one soft mound for the lips
    cone([0, 1.704, 0.083], [0, 1.656, 0.103], 0.0075, 0.008, H, S, 0.014), ball([0, 1.653, 0.101], [0.0095, 0.008, 0.0095], H, S, 0.01),
    ball([0, 1.617, 0.074], [0.018, 0.011, 0.011], H, S, 0.02),
  ];
  for (const s of [1, -1]) {
    // the jaw's line from its corner, turning under to the chin; a high cheekbone; the brow's ridge, rising outward
    ps.push(cone([s * 0.043, 1.634, 0], [s * 0.015, 1.6, 0.045], 0.014, 0.012, H, S, 0.035),
      ball([s * 0.041, 1.667, 0.058], [0.016, 0.01, 0.014], H, S, 0.025),
      cone([s * 0.003, 1.705, 0.08], [s * 0.045, 1.707, 0.064], 0.009, 0.008, H, S, 0.018));   // nearly level (it rose to 1.711 until the third look of round 3)
    // long ears: smooth blades swept back, up and a little outward; each is two round rims that run together to the point, the hollow between them the ear's cup
    const o: V = [s * 0.064, 1.664, -0.008], a = norm([s * 0.2, 0.6, -0.7]) /* swept back along the head, so a hood that fits holds them ([0.4, 0.78, -0.48] in round 2, [0.26, 0.78, -0.48] at the second look of round 3) */, d =a[0] * s * 0.35 + a[1] * 0.25 + a[2], w = norm([s * 0.35 - a[0] * d, 0.25 - a[1] * d, 1 - a[2] * d]);
    const at = (t: number, across: number): V => [o[0] + a[0] * t + w[0] * across, o[1] + a[1] * t + w[1] * across, o[2] + a[2] * t + w[2] * across];
    EAR.forEach(([t, half, r], i) => {
      if (!i) return;
      const [t0, h0, r0] = EAR[i - 1];
      // a thinner web between the rims closes the blade
      ps.push(cone(at(t0, h0), at(t, half), r0, r, H, S, 0.006), cone(at(t0, -h0), at(t, -half), r0, r, H, S, 0.006), cone(at(t0, 0), at(t, 0), r0 * 0.62, r * 0.62, H, S, 0.006));
    });
    // the eye's socket under the brow: a smooth shallow hollow
    ps.push(cut(ball([s * FACE.eyeL[0], 1.687, 0.094], [0.017, 0.0105, 0.015], H, S, 0.016)));
  }
  // a cleft in the chin (the user's spec, 2026-12-03)
  ps.push(cut(cone([0, 1.603, 0.067], [0, 1.588, 0.063], 0.0035, 0.0035, H, S, 0.004)));
  // the mouth: a small soft line
  ps.push(cut(cone([-0.012, FACE.mouth[1], 0.088], [0.012, FACE.mouth[1], 0.088], 0.0025, 0.0025, H, S, 0.005)));
  return ps;
}

/** The forelock's line from its root at the hairline to its tip, with the strand's radius at each point; the forehead's skin lies near z 0.07 below it. */
const FORELOCK: [V, number][] = [[[0.004, 1.776, 0.058], 0.013], [[0.014, 1.777, 0.086], 0.012], [[0.022, 1.762, 0.104], 0.011], [[0.022, 1.742, 0.108], 0.009], [[0.015, 1.726, 0.103], 0.007]];
/** Blond hair swept back from the forehead: one rounded mass over the skull, fullest behind the crown, then three soft locks down the back past the shoulders, on the three hair bones. Strands are the paint's. `fall`: with the locks down the back (under the hood there are none). */
function hairPrims(fall = true): Prim[] {
  const H = B.head, HAIR = T(0), ps: Prim[] = [
    ball([0, 1.714, -0.024], [0.08, 0.096, 0.097], H, HAIR, 0.04), ball([0, 1.735, -0.04], [0.07, 0.082, 0.085], H, HAIR, 0.04),
    // the sweep from the hairline back over the crown, and the hair gathered at the nape
    cone([0, 1.772, 0.046], [0, 1.806, -0.03], 0.028, 0.034, H, HAIR, 0.04), ball([0, 1.655, -0.082], [0.07, 0.05, 0.036], H, HAIR, 0.04),
  ];
  // the fall: the middle lock the longest, the side ones a little shorter and further forward
  for (const [x, end, r] of fall ? [[-0.052, 1.37, 0.034], [0, 1.3, 0.038], [0.054, 1.345, 0.034]] : []) {
    const side = Math.abs(x) / 0.05;
    const pts: V[] = [[x * 0.9, 1.66, -0.086], [x, 1.62, -0.108], [x * 1.05, 1.53, -0.146 + 0.012 * side], [x * 1.1, 1.44, -0.166 + 0.014 * side], [x * 1.05, end, -0.166 + 0.01 * side]];
    const bones = [H, B.hair0, B.hair1, B.hair2], rad = [r, r * 1.04, r, r * 0.82, 0.008];
    for (let j = 0; j < 4; j++) ps.push(cone(pts[j], pts[j + 1], rad[j], rad[j + 1], bones[j], HAIR, 0.024));
  }
  // a forelock: one strand that rises from the hairline, arcs forward and hangs free in front of the forehead, a little off the middle
  FORELOCK.forEach(([p, r], i) => i && ps.push(cone(FORELOCK[i - 1][0], p, FORELOCK[i - 1][1], r, H, HAIR, 0.008)));
  // round 3 (the user's spec, 2026-12-03): choppy bangs across the forehead, each strand its own length, and a wisp in front of each ear
  for (const [x, tip, lean] of BUILD.bangs) {
    const back = -0.3 * Math.abs(x), pts: V[] = [[x * 0.6, 1.776, 0.058 + back], [x, 1.773, 0.085 + back], [x * 1.1 + lean * 0.4, 1.756, 0.1 + back], [x * 1.15 + lean, tip, 0.097 + back]], rad = [0.011, 0.01, 0.008, 0.004];
    for (let j = 1; j < 4; j++) ps.push(cone(pts[j - 1], pts[j], rad[j - 1], rad[j], H, HAIR, 0.008));
  }
  for (const s of BUILD.bangs.length ? [1, -1] : []) ps.push(cone([s * 0.06, 1.745, 0.04], [s * 0.071, 1.695, 0.047], 0.011, 0.008, H, HAIR, 0.008), cone([s * 0.071, 1.695, 0.047], [s * 0.067, 1.648, 0.042], 0.008, 0.004, H, HAIR, 0.008));
  return ps;
}

/** A ring of cloth round the neck: an ellipse of the half axes `ax`, `az` at `c`, its front hanging by `droop` per unit forward, `r` thick. */
const ring = (c: V, ax: number, az: number, droop: number, r: number): Dist => (x, y, z) => {
  const q = (Math.hypot((x - c[0]) / ax, (z - c[2]) / az) - 1) * Math.min(ax, az);
  return Math.hypot(q, y - c[1] + droop * (z - c[2])) - r;
};
/** The cowl's mantle: the cone of cloth, never nearer to the trunk than `COWL_OFF`, with a thick rounded edge that stands off the chest. */
const mantle: Dist = (x, y, z) => {
  const edge = cowlEdge(round(x, z)), t = clamp01((COWL_TOP - y) / (COWL_TOP - edge)), rx = mantleRx(t), rz = mantleRz(t, z < -0.008);
  const d = Math.min((Math.hypot(x / rx, (z + 0.008) / rz) - 1) * Math.min(rx, rz) * 0.8, trunk(x, y, z) - COWL_OFF);
  return Math.max(d, edge - y, y - COWL_TOP) - 0.006;
};

function clothPrims(): Prim[] {
  const TUNIC = T(0), COWL = T(1), C = B.chest;
  const ps: Prim[] = [
    // the tunic's chest, seen in the jerkin's opening
    ...wrapped((x, y, z) => trunk(x, y, z) - 0.004, 1.16, 1.49, TUNIC, 0.003),
    // the cowl: the mantle over the shoulders, and two rolls of cloth round the neck, low in front and high behind
    ...wrapped(mantle, 1.3, COWL_TOP + 0.01, COWL, 0.012),
    shape(ring([0, 1.538, -0.004], 0.088, 0.078, 0.45, 0.03), [0, 1.54, 0], 0.17, C, COWL, 0.02),
    shape(ring([0.004, 1.562, -0.018], 0.068, 0.062, 0.5, 0.02), [0, 1.56, 0], 0.14, C, COWL, 0.012),
  ];
  // folds in the mantle, running from the neck to its edge, none the mirror of another
  for (const [a, turn, r] of [[0.1, -0.12, 0.02], [-0.6, 0.14, 0.018], [-1.25, -0.12, 0.016], [1.15, 0.12, 0.016], [2.3, 0.16, 0.018], [-2.5, -0.15, 0.017], [3.05, 0.12, 0.017], [-1.9, 0.12, 0.015]]) {
    ps.push(cone(mantleAt(a, 0.25, 0), mantleAt(a + turn * 0.5, 0.62, 0.003), r * 0.7, r, C, COWL, 0.01), cone(mantleAt(a + turn * 0.5, 0.62, 0.003), mantleAt(a + turn, 0.99, 0.002), r, r * 0.9, C, COWL, 0.01));
  }
  // the leaf brooch that pins it, left of the middle, lying on the mantle, its tip down and to the left
  const ba = BROOCH.way, back = BUILD.brooch.back;
  ps.push(leaf([FACE.brooch[0] - back * ba[0], FACE.brooch[1] - back * ba[1], FACE.brooch[2] - back * ba[2]], ba, BROOCH.raw,
    BUILD.brooch.outline.map((q): [number, number] => [q[0], q[1]]), 0.007, 0.012, C, T(1, 1), 0.004));
  // the tunic's laced opening: two raised edges with a shallow groove between them
  const lace = BUILD.lace.map((y): V => [0.009, y, trunkZ(0.009, y, 0.004)]);
  for (const s of [1, -1]) for (let i = 0; i < 4; i++) ps.push(cone(mx(s, lace[i]), mx(s, lace[i + 1]), 0.0075, 0.0075, C, TUNIC, 0.006));
  return ps;
}

/** The jerkin's opening in front: a V from the collar down to its point (negative inside). */
const V_TOP = BUILD.vTop, V_POINT = BUILD.vPoint, V_SLOPE = BUILD.vSlope;
const opening: Dist = (x, y, z) => Math.max((Math.abs(x) - (y - V_POINT) * V_SLOPE) * 0.96, V_POINT - y, 0.02 - z);

/** The jerkin, the belt and the quiver's strap. */
function torsoPrims(): Prim[] {
  const ps: Prim[] = [];
  // the jerkin: stands off the tunic, open in a V over the laced chest, a short flared skirt under the belt
  const flare = (y: number) => JERKIN_OFF + 0.03 * smooth(1.04, 0.93, y);
  ps.push(...wrapped((x, y, z) => {
    const t = trunk(x, y, z);
    return Math.max(t - flare(y), -Math.max(opening(x, y, z), -(t + 0.012)));
  }, 0.935, V_TOP, T(0), 0.003));
  // its raised borders: along the opening and along the lower edge
  ps.push(...wrapped((x, y, z) => Math.max(trunk(x, y, z) - JERKIN_OFF - 0.01, opening(x, y, z) - 0.026, -opening(x, y, z)) - 0.002, 1.15, V_TOP, T(0, 1), 0.006));
  ps.push(...wrapped((x, y, z) => Math.max(trunk(x, y, z) - flare(y) - 0.01, y - 0.965) - 0.002, 0.935, 0.97, T(0, 1), 0.006));
  // the belt: wide and thick, with a leaf buckle
  const beltY = BUILD.waist;
  ps.push(...wrapped((x, y, z) => Math.max(trunk(x, y, z) - 0.03, Math.abs(y - beltY) - 0.031) - 0.006, 0.99, 1.08, T(2, 1), 0.004));
  // round 3 (the user's reference, 2026-12-03): layered straps with metal fittings in place of the leaf buckle and the single strap
  const METAL = T(4), bkz = trunkZ(0, beltY, 0.04), S = BUILD.strap, FRONT: V = [0, 0, 1];
  // the belt's buckle: a metal frame with its pin
  ps.push(slab([0, beltY, bkz], [0.034, 0.03, 0.006], [0, 0, 0], B.hips, METAL, 0.003, 0.004), cut(slab([0.006, beltY, bkz + 0.004], [0.016, 0.016, 0.01], [0, 0, 0], B.hips, METAL, 0.002, 0.002)),
    cone([-0.03, beltY, bkz + 0.006], [0.01, beltY, bkz + 0.006], 0.004, 0.003, B.hips, METAL, 0.002));
  // a second, thinner belt slung low over the left hip
  ps.push(...wrapped((x, y, z) => Math.max(trunk(x, y, z) - 0.036, Math.abs(y - (0.985 + 0.22 * x)) - 0.013) - 0.004, 0.93, 1.06, T(2), 0.004));
  // two pouches on the belt, one on each hip in front: a body with a flap and a stud
  for (const deg of BUILD.pouches) {
    const a = deg * DEG, out: V = [Math.sin(a), 0, Math.cos(a)], along: V = [Math.cos(a), 0, -Math.sin(a)], r = trunkR(a, 0.975, 0.05);
    const at = (d: number, y: number): V => [out[0] * (r + d), y, out[2] * (r + d)];
    ps.push(plate(at(0, 0.965), [0.036, 0.042, 0.02], along, out, B.hips, T(2), 0.004, 0.012), plate(at(0.016, 0.99), [0.039, 0.022, 0.008], along, out, B.hips, T(2), 0.003, 0.006),
      ball(at(0.026, 0.975), [0.006, 0.006, 0.005], B.hips, METAL, 0.002));
  }
  // the straps cross on the chest: from each shoulder to the other hip, and back up over the shoulder blades (the quiver hangs on the right one)
  const across = (s: number, x: number, y: number) => Math.abs(S.normal[0] * (s * x - S.through[0]) + S.normal[1] * (y - S.through[1]));
  ps.push(...wrapped((x, y, z) => Math.max(trunk(x, y, z) - 0.027, Math.min(across(1, x, y), across(-1, x, y)) - 0.016) - 0.005, 1.04, 1.56, T(2), 0.004));
  // where they cross, a metal plate standing on its point; a buckle on each strap above it
  const crossY = S.through[1] + (S.normal[0] / S.normal[1]) * S.through[0], line = (y: number) => S.through[0] - (S.normal[1] / S.normal[0]) * (y - S.through[1]);
  ps.push(kite([0, crossY, trunkZ(0, crossY, 0.036)], [0.03, 0.034, 0.006], [0, 0, 0], B.chest, METAL, 0.003, 0.004));
  for (const s of [1, -1]) {
    const y = crossY + 0.1, x = s * line(y);
    ps.push(plate([x, y, trunkZ(x, y, 0.036)], [0.021, 0.021, 0.006], [s * -S.normal[1], S.normal[0], 0], FRONT, B.chest, METAL, 0.003, 0.004));
  }
  // the ring clasp at the throat, on the cowl
  const C = BUILD.clasp, cz = mantleAt(0, C[1], 0.034);
  ps.push(shape((x, y, z) => Math.hypot(Math.hypot(x, y - cz[1]) - C[2], z - cz[2]) - C[3], cz, C[2] + C[3] + 0.01, B.chest, METAL, 0.002));
  return ps;
}

/** One arm's bracer, flaring to the elbow with a pointed guard on the outside reaching over the elbow, and the fingerless glove. */
function bracerPrims(side: 'L' | 'R', s: number): Prim[] {
  const m = (v: V) => mx(s, v), fa = B[`foreArm${side}`], hand = B[`hand${side}`], el = P.upperArm;
  // round 3: two straps with buckles round the gauntlet, and a second plate over the wrist
  const straps = BUILD.armStraps.flatMap((d) => {
    const r = 0.05 - 0.013 * ((d - 0.072) / 0.164) + 0.005;
    return [cone(m(armAt(el + d - 0.009)), m(armAt(el + d + 0.009)), r, r - 0.001, fa, T(2), 0.003),
      plate(m(armAt(el + d, r + 0.003)), [0.012, 0.013, 0.004], mx(s, ARM_WAY), mx(s, ARM_OUT), fa, T(4), 0.003, 0.003)];
  });
  return [...straps, cone(m(armAt(ARM - 0.085)), m(armAt(ARM - 0.02)), 0.046, 0.041, fa, T(1, 1), 0.004),
    cone(m(armAt(el + 0.072)), m(armAt(ARM - 0.014)), 0.05, 0.037, fa, T(1, 1), 0.006),
    guard(plate(m(armAt(el + 0.085, 0.045)), [0.074, 0.032, 0.008], mx(s, ARM_WAY), mx(s, ARM_OUT), fa, T(1, 1), 0.006, 0.005)),
    cone(m(armAt(ARM - 0.02)), m(armAt(ARM + 0.02)), 0.032, 0.032, hand, T(1), 0.012),
    plate(m(armAt(ARM + 0.047)), [0.047, 0.042, 0.016], mx(s, ARM_WAY), mx(s, ARM_OUT), hand, T(1), 0.012, 0.009),
    cone(m(armAt(ARM + 0.018, -0.005, 0.03)), m(armAt(ARM + 0.054, -0.01, 0.05)), 0.02, 0.019, hand, T(1), 0.008)];
}

/** The boots: foot, pointed toe, shaft with a calf, and the folded top, higher in front, standing off the shaft. */
function bootPrims(): Prim[] {
  const BOOT = T(3), ps: Prim[] = [];
  for (const [side, s] of [['L', 1], ['R', -1]] as const) {
    const x = s * HW, shin = B[`shin${side}`], foot = B[`foot${side}`];
    const toe = B[`toe${side}`];
    // the sole: a flat tread wider than the upper, so its line shows all round; a low heel block under the heel
    ps.push(slab([x, 0.009, 0.022], [0.033, 0.009, 0.086], [0, 0, 0], foot, BOOT, 0.004, 0.004), slab([x, 0.009, 0.14], [0.026, 0.009, 0.036], [0, 0, 0], toe, BOOT, 0.004, 0.004),
      slab([x, 0.012, -0.04], [0.032, 0.012, 0.026], [0, 0, 0], foot, BOOT, 0.004, 0.004));
    // the upper: a heel cup, the instep sloping from the ankle down to the toes, a toe that tapers and lifts a little
    ps.push(cone([x, 0.052, -0.03], [x, 0.046, 0.03], 0.033, 0.032, foot, BOOT, 0.016), cone([x, 0.092, 0], [x, 0.04, 0.1], 0.036, 0.022, foot, BOOT, 0.03),
      cone([x, 0.04, 0.03], [x, 0.036, 0.105], 0.031, 0.027, foot, BOOT, 0.016), cone([x, 0.036, 0.105], [x, 0.034, 0.168], 0.027, 0.014, toe, BOOT, 0.016),
      cone([x, 0.085, -0.008], [x, 0.43, 0], 0.04 * LEG, 0.053 * LEG, shin, BOOT, 0.03), cone([x, 0.36, -0.02], [x, 0.2, -0.012], 0.046 * LEG, 0.035 * LEG, shin, BOOT, 0.03));
    if (BUILD.bootCuff) ps.push(shape((px, py, pz) => {
      const top = BUILD.cuff[0] + BUILD.cuff[1] * pz, r = Math.hypot(px - x, pz);
      return Math.max(r - 0.064 - 0.12 * (top - py), py - top, top - 0.08 - py) - 0.006;
    }, [x, 0.42, 0], 0.14, shin, T(3, 1), 0.004));
    else {
      // round 3 (the user's reference, 2026-12-03): a pointed guard over the shin up to the knee, and two straps with buckles round the shaft
      ps.push(guard(plate([x, 0.4, 0.05], [0.115, 0.044, 0.009], [0, 1, 0], [0, -0.12, 1], shin, T(3, 1), 0.004, 0.005)));
      const shaft = ps.slice(-3, -1);
      for (const y of BUILD.bootStraps) {
        ps.push(shape((px, py, pz) => Math.max(field(shaft, px, py, pz) - 0.007, Math.abs(py - y) - 0.012) - 0.003, [x, y, 0], 0.09, shin, T(2), 0.003),
          plate([x + s * (0.052 + 0.035 * (y - 0.2)) * LEG, y, -0.004], [0.014, 0.015, 0.005], [0, 1, 0], [s, 0, 0], shin, T(4), 0.003, 0.003));
      }
    }
    // the boot is open at the top, the leg stands in it
    ps.push(cut(cone([x, 0.458, 0.002], [x, 0.56, 0.002], 0.051 * LEG, 0.051 * LEG, shin, BOOT, 0.006)));
  }
  // flat soles
  ps.push(cut(slab([0, -0.1, 0.05], [0.3, 0.1, 0.3], [0, 0, 0], 0, BOOT, 0.004, 0)));
  return ps;
}

// ---------------------------------------------------------------- from shapes to parts
/** The mesher's info (open, material, ornament, 0) as the Ranger's: (material x tag, ornament, along, open). */
function tagged(sk: SdfMesh, normal: Float32Array, along: Dist, uv: ((x: number, y: number, z: number) => [number, number]) | null = null): SkinPart {
  const n = sk.position.length / 3, info = new Float32Array(n * 4), uvs = uv ? new Float32Array(n * 2) : null;
  for (let v = 0; v < n; v++) {
    const x = sk.position[v * 3], y = sk.position[v * 3 + 1], z = sk.position[v * 3 + 2];
    info[v * 4] = sk.info[v * 4 + 1] * BUILD.tag; info[v * 4 + 1] = sk.info[v * 4 + 2]; info[v * 4 + 2] = clamp01(along(x, y, z)); info[v * 4 + 3] = sk.info[v * 4];
    if (uvs) uvs.set(uv!(x, y, z), v * 2);
  }
  return part(sk.position, sk.index, info, sk.skinIndex, sk.skinWeight, uvs, normal);
}
/** The box round a set of shapes, `pad` wider. */
function boxOf(ps: Prim[], pad = 0.03): [V, V] {
  const lo: V = [1e9, 1e9, 1e9], hi: V = [-1e9, -1e9, -1e9];
  for (const p of ps) if (!p.sub) for (let a = 0; a < 3; a++) { lo[a] = Math.min(lo[a], p.c[a] - p.br - pad); hi[a] = Math.max(hi[a], p.c[a] + p.br + pad); }
  return [lo, hi];
}
/** Shapes as a part: meshed, tidied, tagged. */
function meshed(ps: Prim[], box: [V, V], cell: number, reach: number, along: Dist, uv: ((x: number, y: number, z: number) => [number, number]) | null = null): SkinPart {
  const sk = skin(ps, box[0], box[1], cell, reach);
  return tagged(sk, trued(sk, ps, cell), along, uv);
}
/** Along a limb or the trunk: the arms from the shoulder to the fingertips, the legs from the hip to the sole, the trunk from the tunic's top to its hem. */
const alongBody: Dist = (x, y) => {
  const ax = Math.abs(x);
  if ((y > 1.06 && ax > 0.15) || ax > 0.3) return ((ax - P.shoulderWidth / 2) * SIN + (SH_Y - y) * COS) / (ARM + P.hand);
  if (y < HIP_Y) return (HIP_Y - y) / HIP_Y;
  return (BUILD.tunicTop - y) / (BUILD.tunicTop - BUILD.hem);
};
const alongCloth: Dist = (_x, y) => (BUILD.tunicTop - y) / (BUILD.tunicTop - BUILD.hem);
/** The cloth's uv: u round the body (0 on the right side, through the front), v down from the tunic's top to its hem. */
const clothUv = (x: number, y: number, z: number): [number, number] => [(round(x, z) / (2 * Math.PI) + 1.25) % 1, alongCloth(x, y, z)];
/** Along the hair: from the hairline over the crown to the nape, then down the fall. */
const alongHair: Dist = (_x, y, z) => (z > 0.078 ? 0.03 + 2 * (z - 0.078) : y > 1.62 ? 0.35 * clamp01((0.08 - z) / 0.19) : 0.35 + (0.65 * (1.62 - y)) / 0.32);

/** Evens a hung grid out across its strands (`grid[strand][step]`), the first row staying where it hangs from. */
function relax(grid: V[][], closed: boolean, passes = 3): void {
  const n = grid.length;
  for (let it = 0; it < passes; it++) {
    const old = grid.map((col) => col.map((p): V => [p[0], p[1], p[2]]));
    for (let i = 0; i < n; i++) {
      if (!closed && (i === 0 || i === n - 1)) continue;
      const l = old[(i + n - 1) % n], r = old[(i + 1) % n];
      for (let j = 1; j < grid[i].length; j++) for (let a = 0; a < 3; a++) grid[i][j][a] = 0.25 * l[j][a] + 0.5 * old[i][j][a] + 0.25 * r[j][a];
    }
  }
}
/** A point of a hung grid between its strands and steps. */
function sample(grid: V[][], i: number, j: number, closed: boolean): V {
  const n = grid.length, m = grid[0].length - 1, i0 = Math.min(closed ? n - 1 : n - 2, Math.floor(i)), j0 = Math.min(m - 1, Math.floor(j)), fi = i - i0, fj = j - j0;
  const a = grid[i0], c = grid[closed ? (i0 + 1) % n : i0 + 1], o: V = [0, 0, 0];
  for (let k = 0; k < 3; k++) o[k] = (a[j0][k] * (1 - fj) + a[j0 + 1][k] * fj) * (1 - fi) + (c[j0][k] * (1 - fj) + c[j0 + 1][k] * fj) * fi;
  return o;
}

/** The tunic's skirt: two panels of cloth hung from the waist over the hips and the thighs, slit at the sides, with a few folds. */
function skirt(b: Buf): void {
  const { strands: NT, steps: NS, cells, fold, waves: [w0, w1] } = BUILD.skirt, ds = 0.5 / NS, legs = legPrims();
  const solid: Dist = (x, y, z) => Math.min(trunk(x, y, z) - 0.004, field(legs, x, y, z));
  const grid: V[][] = [];
  for (let i = 0; i < NT; i++) {
    const a = (i / NT) * 2 * Math.PI, sx = Math.sin(a), cz = Math.cos(a), t = trunkR(a, BUILD.waist, 0.004 + BUILD.clear);
    grid.push(hang([sx * t, BUILD.waist, cz * t], NS, ds, () => [sx * 0.2, -1, cz * 0.2], solid, BUILD.clear));
  }
  relax(grid, true);
  for (let i = 0; i < NT; i++) for (let j = 0; j <= NS; j++) {
    const a = (i / NT) * 2 * Math.PI, p = grid[i][j], f = fold * smooth(BUILD.skirt.grow[0], BUILD.skirt.grow[1], j / NS) * (w0[2] * Math.sin(w0[0] * a + w0[1]) + w1[2] * Math.sin(w1[0] * a + w1[1]));
    p[0] += Math.sin(a) * f; p[2] += Math.cos(a) * f;
  }
  for (const from of [-Math.PI / 2, Math.PI / 2]) {
    shell(b, cells[0], cells[1], (u, v) => {
      const slit = BUILD.slit * clamp01((v - BUILD.slitFrom) / (1 - BUILD.slitFrom)), a = from + slit + u * (Math.PI - 2 * slit);
      // a panel is longest in its middle: straight edges up to the slits, so it ends in a point
      const len = ((BUILD.waist - BUILD.hem) / 0.5) * (BUILD.skirtSide + (1 - BUILD.skirtSide) * (1 - Math.abs(2 * u - 1)));
      const p = sample(grid, ((((a / (2 * Math.PI)) % 1) + 1) % 1) * NT, v * len * NS, true), low = smooth(0.06, 0.5, v), c = Math.cos(a), s = Math.sin(a);
      // the sides and half of the front and back ride on the thighs, the middle of each panel on its skirt bone
      return { p, w: [[B.hips, 1 - low], [c > 0 ? B.skirtF : B.skirtB, low * (1 - Math.abs(s))], [s > 0 ? B.thighL : B.thighR, low * Math.abs(s)]] };
    }, (_u, _v, outer) => [0, 0, 0, outer ? 1 : 0], BUILD.cloth);
  }
  // a sheet's own uv is each panel's; the cloth's is one for the whole part: u round the body, v down to 1 at the panel's own hem (the trim follows the points)
  const waistV = (BUILD.tunicTop - BUILD.waist) / (BUILD.tunicTop - BUILD.hem);
  for (let v = 0; v < b.n; v++) {
    const uv = clothUv(b.pos[v * 3], b.pos[v * 3 + 1], b.pos[v * 3 + 2]), down = waistV + (1 - waistV) * b.uv[v * 2 + 1];
    b.uv[v * 2] = uv[0]; b.uv[v * 2 + 1] = down; b.info[v * 4 + 2] = clamp01(down);
  }
}

/** How long the cape hangs at the angle `a` round the body: short in front, where it only lies on the cowl; to the knee from the arm on, the hem a little uneven. */
const capeLen = (a: number) => { const m = Math.min(a, 2 * Math.PI - a), g = smooth(BUILD.capeGrow[0], BUILD.capeGrow[1], m); return BUILD.capeShort + (BUILD.capeLong - BUILD.capeShort) * g + BUILD.cape.hem[0] * g * Math.max(0, 1 - (m - BUILD.capeFrom) / BUILD.cape.hem[1]); };
/** A cape point's bones: across between its two nearest columns, down between two rows, the top on the chest. */
function capeWeights(a: number, s: number): Wt {
  const cols = BUILD.capeCols, rows = BUILD.capeRows, w: Wt = [];
  let c0 = 0;
  while (c0 < cols.length - 2 && a > cols[c0 + 1]) c0++;
  const f = clamp01((a - cols[c0]) / (cols[c0 + 1] - cols[c0]));
  const ramp = (r: number) => (r >= rows.length ? 0 : clamp01((s - (rows[r] - 0.05)) / 0.1));
  w.push([B.chest, 1 - ramp(0)]);
  for (let r = 0; r < rows.length; r++) {
    const share = ramp(r) - ramp(r + 1);
    if (share > 0) w.push([B[`cape${c0}${r}`], share * (1 - f)], [B[`cape${c0 + 1}${r}`], share * f]);
  }
  return w.filter((e) => e[1] > 0);
}
/**
 * The cape, a full one: hung from under the cowl's rolls, it lies on the mantle from the brooch round the left side and the back to
 * the same place on the right, over both shoulders and arms, and falls to the knee; in front it is only a short flap on each side whose
 * edge runs across the arm. It is hung for both arms at rest (the right arm's shapes are the left's, mirrored).
 */
function cape(b: Buf): void {
  const { strands: NT, steps: NS, cells, fold, waves: [w0, w1], edge: wide } = BUILD.cape, ds = (BUILD.capeLong + BUILD.cape.hem[0] + 0.04) / NS, a0 = BUILD.capeFrom, a1 = BUILD.capeTo, legs = legPrims();
  // the left arm at rest: the bind pose's, turned down about the shoulder joint
  const cs = Math.cos(-BUILD.capeArm), sn = Math.sin(-BUILD.capeArm), sh = armAt(0);
  const down = (v: V): V => [sh[0] + (v[0] - sh[0]) * cs - (v[1] - sh[1]) * sn, sh[1] + (v[0] - sh[0]) * sn + (v[1] - sh[1]) * cs, v[2]];
  const arm = armPrims('L', 1).map((p): Prim => ({ ...p, a: down(p.a), b: p.b && down(p.b), c: down(p.c) }));
  const upper = arm.filter((p) => p.bone === B.upperArmL), lower = arm.filter((p) => p.bone !== B.upperArmL);
  // what it lies on: the mantle, the jerkin with the belt and its skirt, the arm (in its bracer below the elbow), the tunic's skirt over the legs
  const solid: Dist = (x, y, z) => Math.min(mantle(x, y, z), trunk(x, y, z) - JERKIN_OFF - 0.024 * smooth(1.3, 1.12, y) - 0.02 * smooth(1.02, 0.95, y),
    field(upper, Math.abs(x), y, z) - 0.004, field(lower, Math.abs(x), y, z) - 0.02, field(legs, x, y, z) - 0.03);
  const grid: V[][] = [];
  for (let i = 0; i <= NT; i++) {
    const a = a0 + ((a1 - a0) * i) / NT, sx = Math.sin(a), cz = Math.cos(a);
    // it runs outward down the mantle, then falls; behind, a little away from the body
    // wide at the sides, so it stands as a backdrop behind the arms; nearer the body behind
    const out = 0.16 - 0.1 * smooth(1.8, 2.7, Math.min(a, 2 * Math.PI - a));
    grid.push(hang(mantleAt(a, 0.2, BUILD.clear), NS, ds, (p) => { const o = out * smooth(1.4, 0.9, p[1]) + smooth(1.4, 1.47, p[1]); return [sx * o, -1, cz * o]; }, solid, BUILD.clear));
  }
  relax(grid, false, 4);
  for (let i = 0; i <= NT; i++) for (let j = 0; j <= NS; j++) {
    const u = i / NT, a = a0 + (a1 - a0) * u, p = grid[i][j], f = fold * smooth(BUILD.cape.grow[0], BUILD.cape.grow[1], j * ds) * (w0[2] * Math.sin(2 * Math.PI * w0[0] * u + w0[1]) + w1[2] * Math.sin(2 * Math.PI * w1[0] * u + w1[1]));
    p[0] += Math.sin(a) * f; p[2] += Math.cos(a) * f;
  }
  shell(b, cells[0], cells[1], (u, v) => {
    const a = a0 + (a1 - a0) * u, s = v * capeLen(a);
    return { p: sample(grid, u * NT, s / ds, false), w: capeWeights(a, s) };
  }, (u, v, outer) => [0, 1 - smooth(0.035, 0.06, Math.min(u * wide, (1 - u) * wide, (1 - v) * capeLen(a0 + (a1 - a0) * u))), v, outer ? 1 : 0], BUILD.cloth);
}

/**
 * The leather yoke (the user's brief, 2026-12-02: layered and angled): a sheet round the shoulders over the cape and under the hood's
 * hem, lying `off` over the cowl's mantle, with four points: on the chest, on each shoulder and on the back. Jerkin leather, no ornament.
 */
function yoke(b: Buf): void {
  const Y = BUILD.yoke;
  shell(b, Y.cells[0], Y.cells[1], (u, v) => {
    const a = Math.PI * (2 * u - 1), q = (((a / (Math.PI / 2)) % 1) + 1) % 1, point = Math.abs(q - 0.5) * 2;
    // beside the front the cape lies under it, and further out the further down
    const t = Y.from + (Y.to + Y.point * point - Y.from) * v, over = smooth(Y.cape[0], Y.cape[1], Math.abs(a));
    return { p: mantleAt(a, t, Y.off + over * (Y.over[0] + Y.over[1] * t)), w: [[B.chest, 1]] };
  }, (_u, v) => [0, 0, v, 1], Y.thick);
}

/**
 * The shoulder guards (the user's reference, 2026-12-03): rows of overlapping leather plates shaped as leaves, their points down and
 * out over the upper arm, the upper row over the lower. Each plate is a sheet on the cowl's mantle, carried on past its edge; its
 * middle is raised to a rib. `info.w` darkens a plate at its root (under the row above) and along the rib. Jerkin leather.
 */
function pauldrons(b: Buf): void {
  const U = BUILD.pauldron;
  for (const s of [1, -1]) U.rows.forEach(([t0, len, off, ...at]) => {
    for (const deg of at) shell(b, U.cells[0], U.cells[1], (u, v) => {
      const x = 2 * u - 1, wide = U.wide * (1 - v ** U.taper) * x, t = t0 + len * v, a = deg * DEG + wide / (mantleRx(t) + off);
      const p = mantleAt(a, t, off + U.lift * v + U.rib * (1 - Math.abs(x)) * (1 - v));
      return { p: [s * p[0], p[1], p[2]], w: [[B.chest, 1]] };
    }, (u, v) => [0, 0, v, Math.min(0.35 + 0.65 * smooth(0, 0.45, v), 0.5 + 0.5 * smooth(0.02, 0.2, Math.abs(2 * u - 1)))], U.thick);
  });
}

const HOOD_GUIDE: Prim[] = [ball(BUILD.hood.ball[0], BUILD.hood.ball[1], 0, T(0), BUILD.hood.k), cone(BUILD.hood.funnel[0], BUILD.hood.funnel[1], BUILD.hood.funnelR[0], BUILD.hood.funnelR[1], 0, T(0), BUILD.hood.k),
  ball(BUILD.hood.drape[0], BUILD.hood.drape[1], 0, T(0), BUILD.hood.k),
  ...[1, -1].map((s) => ball(mx(s, BUILD.hoodEar[0]), [BUILD.hoodEar[1], BUILD.hoodEar[1], BUILD.hoodEar[1]], 0, T(0), 0.09))];
/**
 * The hood, worn up: from its rim round the face (v 0, the only free edge) over the crown and down the back of the head to its seam on
 * the cowl's mantle. u runs from the left end of an arch to the right. A point's uv is in builder units: (along the rim, from the rim),
 * what the paint lays the cape's trim and vine by.
 */
function hood(b: Buf): void {
  const H = BUILD.hood, [nu, nv] = H.cells, E = H.eye;
  const guide: Dist = (x, y, z) => Math.min(field(HOOD_GUIDE, x, y, z), mantle(x, y, z) - H.lie);
  /** Where the ray from the eye point leaves the guide. */
  const cast = (d: V): V => {
    let lo = 0, hi = 0.004;
    while (hi < 0.5 && guide(E[0] + d[0] * hi, E[1] + d[1] * hi, E[2] + d[2] * hi) < 0) { lo = hi; hi += 0.004; }
    for (let i = 0; i < 16; i++) { const m = (lo + hi) / 2; if (guide(E[0] + d[0] * m, E[1] + d[1] * m, E[2] + d[2] * m) < 0) lo = m; else hi = m; }
    return [E[0] + d[0] * lo, E[1] + d[1] * lo, E[2] + d[2] * lo];
  };
  const toward = (p: V): V => norm([p[0] - E[0], p[1] - E[1], p[2] - E[2]]);
  const back = toward(mantleAt(Math.PI, H.seam, H.lie)), end = Math.atan2(back[1], back[2]) + 2 * Math.PI;
  // `lie`: where a point lies in the folds (0 a valley, 0.5 flat, 1 a ridge), for the paint
  const grid: V[][] = [], lie: number[][] = [];
  for (let j = 0; j <= nv; j++) {
    const v = j / nv, al = H.peak + (end - H.peak) * v, e = toward(mantleAt(H.from + (H.to - H.from) * v, H.seam, H.lie));
    // the arch: the circle on the unit ball through its two ends and its top
    const ty = Math.sin(al), tz = Math.cos(al), ly = ty - e[1], lz = tz - e[2], f = (e[1] * ly + e[2] * lz) / (ly * ly + lz * lz), cy = e[1] - f * ly, cz = e[2] - f * lz;
    const rho = Math.hypot(ty - cy, tz - cz), by = (ty - cy) / rho, bz = (tz - cz) / rho, wide = Math.atan2(e[0], (e[1] - cy) * by + (e[2] - cz) * bz);
    grid.push(Array.from({ length: nu + 1 }, (_, i) => {
      const a = wide * (1 - (2 * i) / nu), c = rho * Math.cos(a), p = cast([rho * Math.sin(a), cy + c * by, cz + c * bz]);
      // the peak with its seam, fading down the back; the brim only at the rim
      const tent = (w: number) => Math.max(0, 1 - Math.abs(p[0]) / w), up = smooth(H.up[0], H.up[1], p[1]), point = tent(H.point[1]);
      p[1] += (H.point[0] * point + H.ridge[0] * tent(H.ridge[1])) * up * (1 - 0.6 * v);
      p[2] += H.brim * point * up * (1 - v) ** 2;
      // the rim's top middle runs out into a point that hangs forward over the forehead (the user, 2026-12-03, fourth look)
      const tip = tent(H.tip[1]) * up * (1 - v) ** 3;
      p[2] += H.tip[0] * tip; p[1] -= H.tip[2] * tip;
      // soft cloth: folds down the sides, deeper toward the shoulders, the two sides not each other's mirror; the rim's sides stand out past the face
      const side = Math.abs(1 - (2 * i) / nu), left = i < nu / 2 ? 0 : 1, low = smooth(1.76, 1.56, p[1]), d = toward(p);
      const wave = 0.6 * Math.sin(2 * Math.PI * (H.folds[0] * v + 0.7 * side) + 1.3 * left) + 0.4 * Math.sin(2 * Math.PI * H.folds[1] * v + 2.1 + 0.8 * left);
      const f = H.fold * side * (0.3 + 0.7 * low) * smooth(0, 0.1, v) * wave;
      (lie[j] ??= [])[i] = 0.5 + (0.5 * f) / H.fold;
      p[0] += d[0] * f; p[1] += d[1] * f; p[2] += d[2] * f;
      p[0] *= 1 + H.flare * (1 - v) ** 2 * smooth(1.78, 1.68, p[1]);
      return p;
    }));
  }
  const gap = (p: V, q: V) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  // along the rim, and from the rim along each line back
  const run = [0], off: number[][] = [grid[0].map(() => 0)];
  for (let i = 1; i <= nu; i++) run.push(run[i - 1] + gap(grid[0][i], grid[0][i - 1]));
  for (let j = 1; j <= nv; j++) off.push(grid[j].map((p, i) => off[j - 1][i] + gap(p, grid[j - 1][i])));
  const v0 = b.n;
  shell(b, nu, nv, (u, v) => {
    const p = grid[Math.round(v * nv)][Math.round(u * nu)], low = smooth(H.chest[0], H.chest[1], p[1]);
    return { p, w: ([[B.head, 1 - low], [B.chest, low]] as Wt).filter((e) => e[1] > 0) };
  }, (u, v, outer) => [0, 1 - smooth(H.band[0], H.band[1], off[Math.round(v * nv)][Math.round(u * nu)]), lie[Math.round(v * nv)][Math.round(u * nu)], outer ? 1 : 0], BUILD.cloth);
  for (let k = v0; k < b.n; k++) {
    const i = Math.round(b.uv[k * 2] * nu), j = Math.round(b.uv[k * 2 + 1] * nv);
    b.uv[k * 2] = run[i]; b.uv[k * 2 + 1] = off[j][i];
  }
}

/**
 * `cell`: the reference fineness (the game's is 0.012; tests 0.05); each run of the mesher takes its share of it from
 * `RANGER_BUILD.cells` (the head and the fingers half of it, the limbs 4/3).
 */
export function buildRangerSkin(cell: number = BUILD.cell): RangerSkin {
  const c = BUILD.cells, reach = BUILD.reach, sides = [['L', 1], ['R', -1]] as const;
  const hairP = hairPrims(), clothP = clothPrims(), torsoP = torsoPrims(), bootP = bootPrims(), bracerP = sides.map(([side, s]) => bracerPrims(side, s));
  const leatherD = fieldOf([...torsoP, ...bracerP[0], ...bracerP[1], ...bootP]), clothD = fieldOf(clothP), hairD = fieldOf(hairP);

  // Each leg and each boot is meshed by itself: meshed together, the two legs' skins melt into one where they touch (the thighs, the
  // boots' shafts), and that web stretches between them as soon as they part in a stride. A leg's top then ends inside the pelvis.
  const legOf = (p: Prim): number => ([B.thighL, B.shinL, B.footL, B.toeL].includes(p.bone) ? 1 : [B.thighR, B.shinR, B.footR, B.toeR].includes(p.bone) ? -1 : 0);
  const bodyP = bodyPrims(), legs = [1, -1].map((s) => bodyP.filter((p) => legOf(p) === s));
  const limbs = join([meshed(bodyP.filter((p) => legOf(p) === 0), [[-0.56, 0.26, -0.16], [0.56, 1.56, 0.16]], cell * c.body, reach, alongBody), ...legs.map((ps) => meshed(ps, boxOf(ps), cell * c.body, reach, alongBody))]);
  const fingers = sides.map(([side, s]) => { const ps = fingerPrims(side, s); return meshed(ps, boxOf(ps), cell * c.fingers, 0.02, alongBody); });
  // what its own leather hides of the body: the forearm in the bracer, the shin in the boot (the same bones). Across bones: the
  // forearm's end in the glove (the hand's bone) and the fingers' roots in it, kept unless 0.006 deep, which a bent wrist does not uncover
  const body = uncovered(join([limbs, ...fingers]), leatherD, 0.006);
  // the skull under the hair (the same bone, 0.008 deep), and across bones the neck's foot in the cowl (the chest's bone): only what
  // lies 0.016 deep in the cloth goes, so a turned or bowed neck shows no hole
  const head = uncovered(meshed(headPrims(), [[-0.17, 1.36, -0.14], [0.17, 1.84, 0.14]], cell * c.head, 0.04, () => 0), (x, y, z) => Math.min(hairD(x, y, z) + 0.002, clothD(x, y, z) + 0.01), 0.006);
  const hair = meshed(hairP, [[-0.14, 1.26, -0.24], [0.14, 1.84, 0.15]], cell * c.hair, 0.05, alongHair);
  const hairUp = meshed(hairPrims(false), [[-0.14, 1.58, -0.16], [0.14, 1.84, 0.15]], cell * c.hair, 0.05, alongHair);
  const sk = new Buf(), cp = new Buf(), hd = new Buf(), yk = new Buf();
  skirt(sk); cape(cp); hood(hd); (BUILD.plates ? pauldrons : yoke)(yk);
  // the tunic's chest shows only in the jerkin's opening
  const cloth = join([uncovered(meshed(clothP, [[-0.26, 1.12, -0.2], [0.26, 1.64, 0.2]], cell * c.cloth, reach, alongCloth, clothUv), leatherD, 0.005), sk.part()]);
  // The metal fittings are meshed by themselves, finer: a point's tag is blended from the shapes near it, and a small buckle meshed
  // with its strap would be mostly that blend (which passes through the other leathers' tags).
  const isMetal = (p: Prim) => p.tag[1] === 4, soft = (ps: Prim[]) => ps.filter((p) => !isMetal(p)), metalP = [...torsoP, ...bracerP[0], ...bracerP[1], ...bootP].filter(isMetal);
  const torso = uncovered(meshed(soft(torsoP), [[-0.26, 0.9, -0.2], [0.26, 1.56, 0.2]], cell * c.torso, reach, alongBody), clothD, 0.006);
  // the yoke is a sheet: the leather's paint reads no uv
  const leather = join([{ ...yk.part(), uv: null }, torso, ...bracerP.map((ps) => meshed(soft(ps), boxOf(ps), cell * c.arms, reach, alongBody)), ...[1, -1].map((s) => { const ps = soft(bootP).filter((p) => legOf(p) === s || (p.sub === true && legOf(p) === 0)); return meshed(ps, boxOf(ps), cell * c.boots, reach, alongBody); }),
    meshed(metalP, boxOf(metalP), cell * c.metal, 0.02, alongBody)]);
  return { body, head, hair, cloth, leather, cape: cp.part(), hairUp, hood: hd.part() };
}
