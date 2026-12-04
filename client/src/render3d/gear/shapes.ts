// The shared gear's build (#486): the bow and the longbow, their string, the arrow, the quiver, the Rapier and the Knife with their
// sheaths, built ahead of time into `SkinPart`s (build-gear-skin.ts writes them to a file); no browser is needed. Every hero and
// creature that holds one of them draws these parts, so nothing here knows a holder.
//
// A part is swept: sections (rounded, or with hard edges) set along a path and closed at both ends. Each material is a sweep of its
// own, so a triangle never mixes two.
//
// Frames. A part is built in its own frame, in builder units (10 game px; a holder 1.8 tall), and its skin indices are slot numbers
// (`GEAR_SLOTS`): a holder's slot bone is the matrix that carries the part's own frame into the model.
// - bow, longbow: the hand grips at the origin, the upper limb along +y, the bow in the y-z plane, its back (the target's side) to +z,
//   the string on -z. Riser on `bowGrip`, each limb blending from `bowGrip` at its root to `bowUp` / `bowLow` at its tip.
// - string: the nock joint at the origin, its upper half along +y on `stringUp`, its lower along -y on `stringLow`, each
//   `GEAR_BUILD.stringHalf` long. One string serves both bows: `bowBones` stretches each half from the nock to its limb's tip.
// - arrow: the nock (where the string and the fingers hold it) at the origin, the shaft along +z, on `arrow`.
// - quiver: the mouth up (+y), the side that lies on the wearer's back in the plane z = 0 with the wearer on +z; the origin on that
//   side, `GEAR_BUILD.quiver.mouth` under the mouth. On `quiver`.
// - rapier, knife: the hand grips at the origin, the blade along +y, its width along z (the Rapier's knuckle bow and the Knife's edge
//   to +z), its thickness along x. On `blade`.
// - rapierSheath, knifeSheath: built round the blade in the blade's own frame, so a sheathed blade's `blade` bone is the `sheath`
//   bone. The mouth is at y `GEAR_BUILD.<blade>.mouth`, the sheath runs along +y from there. On `sheath`.
//
// `info` per point: x the material (`GEAR_MAT`) times `GEAR_BUILD.tag`; y by the material: wood 1 where it is carved, string 1 on the
// serving (the wrapped middle), steel 0 on the blade's ridge or spine to 1 at its edge, leather 1 on a tooled panel (the paint sews a
// seam where it passes 0.5), feather 0 at the quill to 1 at the vane's rim; z along the sweep (0 to 1); w 1, less on a dark inside
// (the quiver's mouth). uv: (across the section, along the sweep), both in builder units.
//
// The swords, the scabbard and the kite shield (#493) are modelled in Blender (client/scripts/blender/paladin/gear.py builds
// client/assets-src/gear/gear.blend, export-skin.py writes gear.json); `buildGearSkin` reads them from that file when it is handed in.
// - knightSword, goldenSword, rustySword: the Rapier's frame (`SWORD`). On `blade`.
// - scabbard: round the blade in the blade's frame, as the other sheaths; its mouth at y `GEAR_BUILD.sword.mouth`. On `sheath`.
// - kiteShield: the forearm strap at the origin, the forearm along x (the hand toward -x), the face to +z, the round top +y (`SHIELD`).
//   On `shield`.
// Their `info`: x the material as above; y on `blade` and `rust` 0 on the ridge to 1 at the edge, on `shieldRim` 1 on the rune band;
// z 1 on the Golden Sword's warmer blade; w as above (the scabbard's mouth is dark). uv: a sword and the scabbard (across, along) in
// builder units; the shield its place in the outline's box (0 to 1 both ways; the sun's gold relief on the face has it too), but on the rim's rune band
// (across: 0 inside to 1 at the rim; along: 0 to 1 round the outline, clockwise seen from the front).
import { Vector3 } from 'three/webgpu';
import { partFromBlend, type BlendFile } from '../skin/blendPart';
import { Buf, type SkinPart, type Wt } from '../skin/mesh';
import { cross, dot, norm, type V } from '../skin/sdf';
import { GEAR_SLOT } from './slots';
import type { GearPart } from './table';

export type { SkinPart } from '../skin/mesh';
export type GearSkin = Record<GearPart, SkinPart>;

/** The paint's materials: `info.x` is one of these times `GEAR_BUILD.tag`. `wood` the bow's, `yew` the longbow's, `wrap` a dark grip leather, `band` a light one. */
export const GEAR_MAT = {
  wood: 0, yew: 1, wrap: 2, band: 3, horn: 4, string: 5, steel: 6, leather: 7, feather: 8, brass: 9, shaft: 10,
  // The sword's and the shield's materials (#493) lie 0.2 or 0.4 beside a whole number: a holder whose material does not know them
  // (the Ranger's, whose shader stays as it was) rounds them to that one (steel, leather, brass, the string's pale cord), and the
  // file's bytes (steps of 0.044) still tell them apart.
  shieldFace: 5.2, shieldRim: 5.6, guard: 5.8, blade: 6.2, rust: 6.4, scabbard: 7.2, shieldBack: 7.4, gilt: 9.2,
  // the matte gold of the shield's sun, a relief on its face (lib.py `sun`): brass to a holder that does not know it
  gold: 9.4,
} as const;
const M = GEAR_MAT;

/** The build's own measures (builder units): what the shapes, the bow's bones, the paint and the tests agree on. */
export const GEAR_BUILD = {
  /** info.x is the material times this: the skin file keeps 0 to 2, the materials go to 10. */ tag: 0.18,
  /** The game's fineness; a coarser `cell` gives fewer rings along a sweep. */ cell: 0.006,
  /** The string: each half's length in its own frame, its radius (bolder than real, so it survives at game size), the serving's radius and half length. */
  stringHalf: 0.5, stringR: 0.007, servingR: 0.0088, serving: 0.06,
  /** The length over which the serving runs out into the bare string. */ servingEnd: 0.012,
  /** How many points go round a section: a bow, the quiver, a turned part (hilt, handle, sheath), a thin rod (string, shaft, guard). */
  round: { bow: 14, quiver: 20, turned: 12, rod: 8 },
  /** How far a material stands out of the wood beside it: the bow's horn, the longbow's, a grip's wrap. */
  proud: { horn: 0.0008, longHorn: 0.0006, wrap: 0.0015 },
  /**
   * The arrow: from the nock to the head's point, the shaft's radius, the fletching's place along it and its height, a vane's half
   * thickness, how deep its quill sits in the shaft (a share of the radius), the head's length with its socket.
   */
  arrow: { length: 0.78, r: 0.0072, fletch: [0.035, 0.165], vane: 0.03, vaneHalf: 0.0013, quill: 0.6, head: 0.085 },
  /** A limb's working stretch (shares of its length from the riser to the nock): where its skin goes over from `bowGrip` to its own bone. */
  limb: [0, 1],
  /** The carving on the bow's limbs: between these heights (it fades in and out over `fade`). */
  carve: [0.15, 0.49], carveFade: 0.03,
  /** The quiver: how far its mouth is over the origin, its length, the arrows' nocks over the mouth, the tooled panel's heights. */
  quiver: { mouth: 0.2, length: 0.5, nocks: [0.11, 0.16], panel: [-0.21, 0.14] },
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
/** The parts read from the Blender file, and the slot each hangs on. */
export const BLEND_PARTS = { knightSword: 'blade', goldenSword: 'blade', rustySword: 'blade', scabbard: 'sheath', kiteShield: 'shield' } as const;
const BUILD = GEAR_BUILD, N = BUILD.round;

/**
 * A bow's working points in its own frame: where the string ends on the two limbs, the arrow rest (where a nocked arrow crosses the
 * bow: a holder's muzzle), the string's nock point at rest, how far the nock comes back at full draw, how far a limb's outer part
 * turns then (rad, about x through its hinge), the two hinges (points of the limbs' middle line), and the height the limbs start at.
 *
 * A limb's skin blends between two bones only, so its tip moves as if the limb were hinged at one point; the hinge lies a good way
 * out and the blend is spread along the limb (`GEAR_BUILD.limb`), which bends it with the least S. A bow this short, drawn this far,
 * would have to bend more than looks right: the string's halves grow a little longer instead (`bowBones`).
 */
export const BOW: Record<'bow' | 'longbow', { tipUp: V; tipLow: V; rest: V; nock: V; draw: number; bend: number; hingeUp: V; hingeLow: V; root: number }> = {
  bow: { tipUp: [0, 0.535, -0.125], tipLow: [0, -0.535, -0.125], rest: [0.0112, 0.056, 0], nock: [0, 0.056, -0.125], draw: 0.6, bend: 0.5, hingeUp: [0, 0.241, -0.015], hingeLow: [0, -0.241, -0.015], root: 0.115 },
  longbow: { tipUp: [0, 0.75, -0.15], tipLow: [0, -0.75, -0.15], rest: [0.0265, 0.056, 0], nock: [0, 0.056, -0.15], draw: 0.575, bend: 0.4, hingeUp: [0, 0.295, -0.028], hingeLow: [0, -0.295, -0.028], root: 0.1 },
};

const SLOT = GEAR_SLOT;
const TAU = 2 * Math.PI;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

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

// ---------------------------------------------------------------- sweeps
/** A section: its points (a, b) in the plane across the path, a along the sweep's `side`, b along path x side. */
type Sec = [number, number][];
interface Ring { c: V; sec: Sec }
interface Look {
  mat: number;
  /** The bones: one slot, or by ring. */ bone: number | ((i: number) => Wt);
  /** info.y: one value, or by the point (its section place, its ring, its place round the section). */ aux?: number | ((a: number, b: number, i: number, j: number) => number);
  /** uv.x, if not `a`. */ u?: (a: number, b: number) => number;
  /** info.w on the two end faces, if not 1. */ cap?: [number, number];
}

/** A rounded section of `m` points: half sizes `wa`, `wb` about (`ca`, `cb`); `e` 2 an ellipse, more a rounded box. */
function oval(m: number, wa: number, wb: number, e = 2, ca = 0, cb = 0): Sec {
  return Array.from({ length: m }, (_, j): [number, number] => {
    const c = Math.cos((j / m) * TAU), s = Math.sin((j / m) * TAU);
    return [ca + Math.max(wa, 2e-4) * Math.sign(c) * Math.abs(c) ** (2 / e), cb + Math.max(wb, 2e-4) * Math.sign(s) * Math.abs(s) ** (2 / e)];
  });
}
/** A section with hard edges: every corner twice, so each flat keeps its own normal. */
const hard = (pts: Sec): Sec => pts.flatMap((p) => [p, p]);

/** Rows of numbers made finer: `k` steps per span, on a smooth curve through the rows (Catmull-Rom, every column alike). */
function fineRows(rows: number[][], k: number): number[][] {
  if (k <= 1) return rows;
  const out: number[][] = [], n = rows.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = rows[Math.max(0, i - 1)], p1 = rows[i], p2 = rows[i + 1], p3 = rows[Math.min(n - 1, i + 2)];
    for (let s = 0; s < k; s++) {
      const t = s / k;
      out.push(p1.map((_, c) => 0.5 * (2 * p1[c] + (p2[c] - p0[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t * t + (3 * p1[c] - p0[c] - 3 * p2[c] + p3[c]) * t * t * t)));
    }
  }
  out.push(rows[n - 1]);
  return out;
}

const P = new Vector3();
/**
 * A closed skin through `rings` (all sections of the same count), their sections set across the path with a along `side`. Both ends
 * are flat faces with points of their own. uv is (a, the path's length so far).
 */
function sweep(b: Buf, rings: Ring[], side: V, look: Look): void {
  const n = rings.length, m = rings[0].sec.length, t0 = b.idx.length, first = b.n, len = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(rings[i].c[0] - rings[i - 1].c[0], rings[i].c[1] - rings[i - 1].c[1], rings[i].c[2] - rings[i - 1].c[2]));
  const put = (i: number, j: number, a: number, bb: number, open: number): void => {
    const c = rings[i].c, hi = rings[Math.min(n - 1, i + 1)].c, lo = rings[Math.max(0, i - 1)].c;
    const t = norm([hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]]), d = dot(side, t), n1 = norm([side[0] - t[0] * d, side[1] - t[1] * d, side[2] - t[2] * d]), n2 = cross(t, n1);
    P.set(c[0] + n1[0] * a + n2[0] * bb, c[1] + n1[1] * a + n2[1] * bb, c[2] + n1[2] * a + n2[2] * bb);
    const aux = typeof look.aux === 'function' ? look.aux(a, bb, i, j) : look.aux ?? 0;
    b.push(P, look.u ? look.u(a, bb) : a, len[i], [look.mat * BUILD.tag, aux, len[i] / (len[n - 1] || 1), open], typeof look.bone === 'function' ? look.bone(i) : [[look.bone, 1]]);
  };
  for (let i = 0; i < n; i++) rings[i].sec.forEach(([a, bb], j) => put(i, j, a, bb, 1));
  for (let i = 0; i < n - 1; i++) for (let j = 0; j < m; j++) {
    const p = first + i * m + j, q = first + i * m + ((j + 1) % m);
    b.idx.push(p, q, p + m, q, q + m, p + m);
  }
  for (const end of [0, 1]) {
    const i = end ? n - 1 : 0, k = b.n, sec = rings[i].sec, open = look.cap?.[end] ?? 1;
    put(i, 0, sec.reduce((s, q) => s + q[0], 0) / m, sec.reduce((s, q) => s + q[1], 0) / m, open);
    sec.forEach(([a, bb], j) => put(i, j, a, bb, open));
    for (let j = 0; j < m; j++) { const p = k + 1 + j, q = k + 1 + ((j + 1) % m); if (end) b.idx.push(k, p, q); else b.idx.push(k, q, p); }
  }
  // a section may run either way round: turn the triangles so they face outward (the closed skin's volume is positive)
  let vol = 0;
  const at = (v: number, c: number) => b.pos[v * 3 + c];
  for (let t = t0; t < b.idx.length; t += 3) {
    const [p, q, r] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]];
    vol += at(p, 0) * (at(q, 1) * at(r, 2) - at(q, 2) * at(r, 1)) + at(p, 1) * (at(q, 2) * at(r, 0) - at(q, 0) * at(r, 2)) + at(p, 2) * (at(q, 0) * at(r, 1) - at(q, 1) * at(r, 0));
  }
  if (vol < 0) for (let t = t0; t < b.idx.length; t += 3) { const q = b.idx[t + 1]; b.idx[t + 1] = b.idx[t + 2]; b.idx[t + 2] = q; }
}

const X: V = [1, 0, 0], Y: V = [0, 1, 0];
/** Rings up the part's y axis from rows [y, wa (half size along x), wb (along z), z of the middle = 0, e = 2]. */
const upY = (rows: number[][], m: number, e = 2): Ring[] => rows.map(([y, wa, wb, z = 0, re = e]) => ({ c: [0, y, z], sec: oval(m, wa, wb, re) }));
/** A round rod through rows [x, y, z, r]. */
const rod = (rows: number[][], m: number): Ring[] => rows.map(([x, y, z, r]) => ({ c: [x, y, z], sec: oval(m, r, r) }));

// ---------------------------------------------------------------- the bows
/** A bow's stations from its lower end to its upper: [y, z, half width (x), half thickness, the section's roundness, its middle's x]. */
type BowRow = [number, number, number, number, number, number];
/** The upper limb's rows mirrored below the riser's. */
const mirrored = (riser: BowRow[], limb: BowRow[]): BowRow[] => [...limb.map((r): BowRow => [-r[0], r[1], r[2], r[3], r[4], r[5]]).reverse(), ...riser, ...limb];

/** The recurve: a shaped riser with a cut-in arrow shelf, limbs that sweep back to the nocks, horn ears curling forward past them. */
const RECURVE = mirrored(
  [[-0.115, 0.004, 0.021, 0.015, 3, 0], [-0.085, 0.002, 0.019, 0.0195, 2.4, 0], [-0.045, 0, 0.018, 0.021, 2.2, 0], [0, -0.002, 0.017, 0.0205, 2.2, 0],
    [0.04, 0, 0.018, 0.021, 2.2, 0], [0.05, 0, 0.011, 0.02, 2.4, -0.007], [0.09, 0.001, 0.012, 0.017, 2.6, -0.006], [0.115, 0.004, 0.021, 0.015, 3, 0]],
  [[0.2, -0.004, 0.0205, 0.0125, 3, 0], [0.3, -0.03, 0.019, 0.0115, 3, 0], [0.4, -0.07, 0.017, 0.0105, 3, 0], [0.48, -0.105, 0.0155, 0.0095, 3, 0], [0.515, -0.1195, 0.0142, 0.0092, 2.8, 0],
    [0.535, -0.125, 0.013, 0.009, 2.6, 0], [0.565, -0.118, 0.0105, 0.008, 2.4, 0], [0.59, -0.098, 0.006, 0.0055, 2, 0], [0.598, -0.09, 0.0025, 0.0025, 2, 0]]);
/** The longbow: one plain stave, thickest at the grip, a simple arc, small horn nocks. */
const LONGBOW = mirrored(
  [[-0.1, -0.004, 0.0185, 0.018, 2.3, 0], [-0.07, -0.002, 0.019, 0.0185, 2.2, 0], [0, 0, 0.019, 0.019, 2.2, 0], [0.045, -0.001, 0.019, 0.0185, 2.2, 0], [0.1, -0.004, 0.0185, 0.018, 2.3, 0]],
  [[0.25, -0.02, 0.0175, 0.016, 2.4, 0], [0.4, -0.048, 0.016, 0.014, 2.4, 0], [0.55, -0.087, 0.014, 0.012, 2.4, 0], [0.68, -0.127, 0.0115, 0.01, 2.4, 0], [0.72, -0.1405, 0.0105, 0.0092, 2.3, 0],
    [0.75, -0.15, 0.0095, 0.0085, 2.2, 0], [0.775, -0.157, 0.0055, 0.005, 2, 0], [0.782, -0.158, 0.0025, 0.0025, 2, 0]]);

/** A bow from its rows: `runs` are its materials by row numbers [from, to, material, how far it stands out of its neighbours]. */
function bow(b: Buf, key: 'bow' | 'longbow', rows: BowRow[], runs: [number, number, number, number][], k: number, carved: boolean): void {
  const W = BOW[key], fine = fineRows(rows, k);
  // a limb goes over from the grip's bone to its own along its working stretch; the ear past the nock rides on the tip
  const bone = (y: number): Wt => {
    const w = smooth(BUILD.limb[0], BUILD.limb[1], (Math.abs(y) - W.root) / (W.tipUp[1] - W.root));
    return [[SLOT.bowGrip, 1 - w], [y > 0 ? SLOT.bowUp : SLOT.bowLow, w]];
  };
  const [c0, c1] = BUILD.carve, cf = BUILD.carveFade;
  for (const [from, to, mat, out] of runs) {
    const part = fine.slice(from * k, to * k + 1);
    sweep(b, part.map(([y, z, wa, wb, e, ca]) => ({ c: [0, y, z], sec: oval(N.bow, wa + out, wb + out, e, ca) })), X, {
      mat, bone: (i) => bone(part[i][0]), u: (_a, bb) => bb,
      // the carving runs along the limbs' two edge faces
      aux: carved && mat === M.wood ? (_a, _b, i) => smooth(c0, c0 + cf, Math.abs(part[i][0])) * (1 - smooth(c1 - cf, c1, Math.abs(part[i][0]))) : 0,
    });
  }
}

/** The string: two straight halves from the nock joint, the serving (a thread wrapped round it) about the joint. */
function string(b: Buf): void {
  const H = BUILD.stringHalf, r = BUILD.stringR, rs = BUILD.servingR, s = BUILD.serving;
  const e = BUILD.servingEnd, rows = [[-H, r], [-s - e, r], [-s, rs], [0, rs], [s, rs], [s + e, r], [H, r]];
  sweep(b, rows.map(([y, w]) => ({ c: [0, y, 0], sec: oval(N.rod, w, w) })), X, {
    mat: M.string, bone: (i) => (rows[i][0] < 0 ? [[SLOT.stringLow, 1]] : rows[i][0] > 0 ? [[SLOT.stringUp, 1]] : [[SLOT.stringUp, 0.5], [SLOT.stringLow, 0.5]]),
    aux: (_a, _b, i) => (Math.abs(rows[i][0]) <= s ? 1 : 0),
  });
}

// ---------------------------------------------------------------- the arrow
/** Where a shape built along +z from the origin is set: its origin at `o`, its z along `f`, its x level with `ref` x `f`. */
interface Place { p(v: V): V; d(v: V): V }
function placeAt(o: V, f0: V, ref: V = Y): Place {
  const f = norm(f0), x = norm(cross(ref, f)), y = cross(f, x);
  const d = (v: V): V => [x[0] * v[0] + y[0] * v[1] + f[0] * v[2], x[1] * v[0] + y[1] * v[1] + f[1] * v[2], x[2] * v[0] + y[2] * v[1] + f[2] * v[2]];
  return { d, p: (v) => { const q = d(v); return [o[0] + q[0], o[1] + q[1], o[2] + q[2]]; } };
}
const HERE = placeAt([0, 0, 0], [0, 0, 1]);

/** An arrow from its nock at the origin along +z, as far as `to` (the whole arrow has its head; a shorter one is cut off there); `k`: how fine its vanes' outline is. */
function arrow(b: Buf, bone: number, k: number, to: number = BUILD.arrow.length, at: Place = HERE): void {
  const A = BUILD.arrow, whole = to >= A.length, end = whole ? A.length - A.head : to;
  const along = (rows: number[][]): Ring[] => rows.map(([z, wa, wb = wa]) => ({ c: at.p([0, 0, z]), sec: oval(N.rod, wa, wb) }));
  sweep(b, along([[-0.003, 0.005], [0, 0.0078], [0.009, 0.008], [0.016, 0.0073]]), at.d(Y), { mat: M.horn, bone });
  sweep(b, along([[0.014, A.r], [end, A.r]]), at.d(Y), { mat: M.shaft, bone });
  // three vanes: tall behind, running out to the front
  const [f0, f1] = A.fletch, vane = fineRows([[0, 0.12], [0.06, 0.7], [0.18, 1], [0.45, 0.93], [0.75, 0.62], [0.93, 0.26], [1, 0.05]], k), r0 = A.r * A.quill, th = A.vaneHalf;
  for (let k = 0; k < 3; k++) {
    const turn = TAU * (0.25 + k / 3), out: V = [Math.cos(turn), Math.sin(turn), 0];
    sweep(b, vane.map(([f, h]) => ({ c: at.p([0, 0, f0 + (f1 - f0) * f]), sec: hard([[r0, -th], [r0 + A.vane * h, -th], [r0 + A.vane * h, th], [r0, th]]) })), at.d(out), {
      mat: M.feather, bone, aux: (a, _b, i) => clamp01((a - r0) / (A.vane * vane[i][1])),
    });
  }
  if (!whole) return;
  // the head: a socket and a leaf blade standing upright
  sweep(b, along([[end - 0.004, 0.0085], [end + 0.03, 0.0062]]), at.d(Y), { mat: M.steel, bone, aux: 0.5 });
  const head = [[end + 0.022, 0.0048, 0.006], [end + 0.045, 0.0044, 0.021], [end + 0.062, 0.0032, 0.014], [A.length, 0.0003, 0.0003]];
  sweep(b, head.map(([z, t, w]) => ({ c: at.p([0, 0, z]), sec: hard([[w, 0], [0, t], [-w, 0], [0, -t]]) })), at.d(Y), {
    mat: M.steel, bone, aux: (a, _b, i) => clamp01(Math.abs(a) / head[i][2]),
  });
}

/** The quiver: a leather tube, flat on the wearer's side, with a rolled rim, a tooled panel down its outer face and five fletched arrow ends. */
function quiver(b: Buf, k: number): void {
  const Q = BUILD.quiver, top = Q.mouth, bone = SLOT.quiver, m = N.quiver;
  const body = fineRows([[top - Q.length, 0.006, 0.005], [top - Q.length + 0.006, 0.024, 0.017], [top - Q.length + 0.03, 0.036, 0.026], [top - Q.length + 0.07, 0.041, 0.03],
    [top - 0.3, 0.045, 0.034], [top - 0.1, 0.052, 0.039], [top - 0.008, 0.055, 0.041]], k);
  // its middle lies as far behind z = 0 as it is thick there (b runs to -z)
  const rings = (rows: number[][]): Ring[] => rows.map(([y, wa, wb]) => ({ c: [0, y, 0], sec: oval(m, wa, wb, 2.3, 0, wb) }));
  sweep(b, rings(body), X, {
    mat: M.leather, bone,
    // the panel: the three columns of the outer face
    aux: (_a, _b, i, j) => (Math.abs(j - m / 4) <= 1 && body[i][0] > Q.panel[0] && body[i][0] < Q.panel[1] ? 1 : 0),
  });
  const wb = 0.041;
  sweep(b, [[top - 0.026, 0.0575, 0.0435], [top - 0.02, 0.0592, 0.0452], [top - 0.002, 0.0592, 0.0452], [top + 0.004, 0.057, 0.043]].map(([y, wa, w]) => ({ c: [0, y, 0], sec: oval(m, wa, w, 2.3, 0, wb) })), X, {
    mat: M.band, bone, cap: [1, 0],
  });
  // the arrows stand in it, their nocks apart, their shafts running together toward its foot
  const foot: V = [0, top - Q.length + 0.08, -0.03];
  for (const [x, up, z] of [[-0.027, 0.135, -0.05], [0.002, 0.16, -0.03], [0.028, 0.12, -0.046], [-0.008, 0.11, -0.068], [0.014, 0.148, -0.064]]) {
    const nock: V = [x, top + up, z];
    arrow(b, bone, 1, up + 0.05, placeAt(nock, [foot[0] - nock[0], foot[1] - nock[1], foot[2] - nock[2]], [x + 0.3, 0, z + 1]));
  }
}

// ---------------------------------------------------------------- the blades
/** The Rapier: a slim blade of diamond section, a swept guard (quillons, a knuckle bow, a ring each side), a wrapped grip, a pommel. */
function rapier(b: Buf, k: number): void {
  const R = BUILD.rapier, bone = SLOT.blade;
  sweep(b, upY(fineRows([[-0.104, 0.003, 0.003], [-0.099, 0.012, 0.012], [-0.085, 0.0205, 0.0205], [-0.07, 0.021, 0.021], [-0.058, 0.0155, 0.0155], [-0.052, 0.0125, 0.0125]], Math.min(k, 2)), N.turned), X, { mat: M.brass, bone });
  sweep(b, upY(fineRows([[-0.055, 0.0135, 0.0135], [-0.02, 0.0155, 0.0155], [0.02, 0.0155, 0.0155], [0.052, 0.0135, 0.0135]], Math.min(k, 3)), N.turned), X, { mat: M.wrap, bone });
  sweep(b, upY([[0.05, 0.0125, 0.0135], [0.056, 0.014, 0.02], [0.068, 0.014, 0.02], [0.074, 0.011, 0.016]], N.turned, 3), X, { mat: M.brass, bone });
  // the rear quillon with its finial, through the cross, forward and down into the knuckle bow, back to the pommel
  sweep(b, rod(fineRows([[0, 0.1, -0.1, 0.002], [0, 0.097, -0.1, 0.0075], [0, 0.09, -0.099, 0.0085], [0, 0.083, -0.095, 0.007], [0, 0.07, -0.082, 0.0058], [0, 0.062, -0.045, 0.0062], [0, 0.062, 0, 0.007],
    [0, 0.062, 0.045, 0.0062], [0, 0.048, 0.078, 0.0058], [0, 0, 0.09, 0.0056], [0, -0.045, 0.076, 0.0056], [0, -0.075, 0.042, 0.0058], [0, -0.084, 0.018, 0.006], [0, -0.084, 0.006, 0.005]], k), N.rod), X, { mat: M.brass, bone });
  // a guard ring each side of the blade's root, from the quillons out and round to the quillons
  for (const s of [1, -1]) {
    sweep(b, rod(fineRows([[0, 0.062, -0.034, 0.005], [s * 0.024, 0.076, -0.032, 0.0048], [s * 0.038, 0.1, 0, 0.0048], [s * 0.024, 0.076, 0.032, 0.0048], [0, 0.062, 0.034, 0.005]], k), N.rod), Y, { mat: M.brass, bone });
  }
  // the blade: a ridge down each flat, tapering to the point
  const blade = [[R.from - 0.004, 0.0062, 0.016], [0.2, 0.0057, 0.0148], [0.5, 0.0047, 0.012], [0.8, 0.0037, 0.009], [0.88, 0.003, 0.0066], [0.912, 0.002, 0.0032], [R.tip, 0.0003, 0.0003]];
  sweep(b, blade.map(([y, t, w]) => ({ c: [0, y, 0], sec: hard([[t, 0], [0, w], [-t, 0], [0, -w]]) })), X, {
    mat: M.steel, bone, u: (_a, bb) => bb, aux: (_a, bb, i) => clamp01(Math.abs(bb) / blade[i][2]),
  });
}

/** A leather sheath round a blade from rows [y, wa, wb, z]: the body, sewn along one edge (`rear`: the -z one), a row of stitches on each face beside it. */
function sheathBody(b: Buf, rows: number[][], e: number, rear: boolean): void {
  const m = N.turned, edge = rear ? m / 4 : (3 * m) / 4;
  sweep(b, rows.map(([y, wa, wb, z = 0]) => ({ c: [0, y, z], sec: oval(m, wa, wb, e) })), X, { mat: M.leather, bone: SLOT.sheath, u: (_a, bb) => bb, aux: (_a, _b, _i, j) => (Math.abs(j - edge) === 1 ? 0.5 : 0) });
}

function rapierSheath(b: Buf): void {
  const y0 = BUILD.rapier.mouth, bone = SLOT.sheath, e = 2.6;
  sweep(b, upY([[y0, 0.0135, 0.0225], [y0 + 0.004, 0.0145, 0.0235], [y0 + 0.034, 0.0145, 0.0235], [y0 + 0.038, 0.0125, 0.0215]], N.turned, e), X, { mat: M.brass, bone });
  sheathBody(b, [[y0 + 0.036, 0.012, 0.021], [0.3, 0.0115, 0.0195], [0.6, 0.0105, 0.016], [0.86, 0.0095, 0.012], [0.9, 0.009, 0.011]], e, true);
  // the band it hangs by
  sweep(b, upY([[0.15, 0.0135, 0.0225], [0.154, 0.0142, 0.0232], [0.196, 0.014, 0.0228], [0.2, 0.0132, 0.022]], N.turned, e), X, { mat: M.band, bone });
  // the chape with its small finial
  sweep(b, upY([[0.888, 0.0105, 0.0125], [0.9, 0.0108, 0.0128], [0.94, 0.008, 0.008], [0.952, 0.0055, 0.0055], [0.958, 0.0075, 0.0075], [0.968, 0.0075, 0.0075], [0.976, 0.003, 0.003]], N.turned, 2.2), X, { mat: M.brass, bone });
}

/** The Knife: a short hunting knife, a straight back clipped to the point, a bellied edge, a wooden handle between a brass bolster and a butt cap. */
function knife(b: Buf, k: number): void {
  const K = BUILD.knife, bone = SLOT.blade;
  // the bolster reaches a little past the edge: a small finger guard
  const turned = (rows: number[][], e: number): Ring[] => rows.map(([y, wa, wb, z = 0]) => ({ c: [0, y, 0], sec: oval(N.turned, wa, wb, e, 0, -z) }));
  sweep(b, turned([[-0.074, 0.004, 0.006], [-0.07, 0.0115, 0.0155], [-0.06, 0.013, 0.0175], [-0.057, 0.0125, 0.017]], 2.2), X, { mat: M.brass, bone });
  sweep(b, turned(fineRows([[-0.058, 0.012, 0.0165], [-0.03, 0.013, 0.018], [0, 0.0122, 0.0162], [0.03, 0.0125, 0.017], [0.05, 0.012, 0.0165]], Math.min(k, 3)), 2.2), X, { mat: M.wood, bone, u: (_a, bb) => bb });
  sweep(b, turned([[0.048, 0.0135, 0.019, 0], [0.052, 0.0145, 0.024, 0.004], [0.062, 0.0145, 0.024, 0.004], [0.066, 0.012, 0.018, 0.001]], 2.6), X, { mat: M.brass, bone });
  // [y, the spine's half thickness, the spine's z, the edge's z]
  const blade = fineRows([[K.from - 0.003, 0.0058, -0.013, 0.021], [0.12, 0.0055, -0.013, 0.0235], [0.2, 0.005, -0.013, 0.0235], [0.26, 0.0042, -0.013, 0.021], [0.3, 0.0032, -0.0115, 0.0155],
    [0.33, 0.002, -0.0085, 0.0075], [K.tip - 0.004, 0.0008, -0.0055, -0.001], [K.tip, 0.0003, -0.0045, -0.0035]], Math.min(k, 3));
  sweep(b, blade.map(([y, t, zs, ze]) => ({ c: [0, y, 0], sec: hard([[-t, -zs], [t, -zs], [0, -ze]]) })), X, {
    mat: M.steel, bone, u: (_a, bb) => bb, aux: (_a, bb, i) => clamp01((-bb - blade[i][2]) / (blade[i][3] - blade[i][2])),
  });
}

function knifeSheath(b: Buf): void {
  const y0 = BUILD.knife.mouth, bone = SLOT.sheath;
  sweep(b, upY([[y0, 0.013, 0.025, 0.005], [y0 + 0.004, 0.0136, 0.0258, 0.005], [y0 + 0.032, 0.0136, 0.0258, 0.005], [y0 + 0.036, 0.0125, 0.0245, 0.005]], N.turned, 2.6), X, { mat: M.band, bone });
  sheathBody(b, [[y0 + 0.034, 0.012, 0.024, 0.005], [0.2, 0.0112, 0.0232, 0.005], [0.27, 0.0102, 0.02, 0.0045], [0.31, 0.0092, 0.015, 0.002], [0.345, 0.008, 0.009, -0.002], [0.362, 0.005, 0.005, -0.003], [0.367, 0.0015, 0.0015, -0.003]], 2.6, false);
}

/**
 * Every gear part. `cell`: the fineness (the game's is `GEAR_BUILD.cell`; tests 0.05): the rings along a curved sweep are as many
 * more or fewer as `cell` is finer or coarser. Skin indices are slot numbers (`GEAR_SLOTS`).
 * `file`: the parsed client/assets-src/gear/gear.json, which holds the swords, the scabbard and the shield (`BLEND_PARTS`; no `cell`:
 * they are meshes already). It is handed in, never imported, so the game's bundle does not hold it; without it those five are empty.
 */
export function buildGearSkin(cell: number = BUILD.cell, file?: BlendFile): GearSkin {
  const blend = (k: keyof typeof BLEND_PARTS): SkinPart => (file ? partFromBlend(file, k, SLOT) : new Buf().part());
  const k = (n: number) => Math.max(1, Math.round((n * BUILD.cell) / cell));
  const PR = BUILD.proud;
  const made = (f: (b: Buf) => void): SkinPart => { const b = new Buf(); f(b); return b.part(); };
  // row numbers: the ear from the end to where the horn starts, the limb to the grip's wrap, the wrap, the upper limb, the upper ear
  return {
    bow: made((b) => bow(b, 'bow', RECURVE, [[0, 4, M.horn, PR.horn], [4, 10, M.wood, 0], [10, 13, M.wrap, PR.wrap], [13, 21, M.wood, 0], [21, 25, M.horn, PR.horn]], k(4), true)),
    longbow: made((b) => bow(b, 'longbow', LONGBOW, [[0, 3, M.horn, PR.longHorn], [3, 9, M.yew, 0], [9, 11, M.wrap, PR.wrap], [11, 17, M.yew, 0], [17, 20, M.horn, PR.longHorn]], k(4), false)),
    string: made(string),
    arrow: made((b) => arrow(b, SLOT.arrow, k(3))),
    quiver: made((b) => quiver(b, k(3))),
    rapier: made((b) => rapier(b, k(4))),
    rapierSheath: made(rapierSheath),
    knife: made((b) => knife(b, k(3))),
    knifeSheath: made(knifeSheath),
    knightSword: blend('knightSword'), goldenSword: blend('goldenSword'), rustySword: blend('rustySword'), scabbard: blend('scabbard'), kiteShield: blend('kiteShield'),
  };
}
