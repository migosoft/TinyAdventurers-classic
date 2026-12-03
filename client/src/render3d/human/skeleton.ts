// The shared human skeleton (#486): 23 body bones every human-shaped figure uses, built from the figure's own proportions, the pose
// record a motion machine writes, and `placeHuman`, which turns a pose into one skinning matrix per bone. No figure's numbers live here:
// a figure gives its `Proportions` and appends its own bones (cape, hair, gear). Pure, allocates nothing per call.
//
// Units and frames are the skin's (../skin/bones.ts): builder units, left +x, up +y, front +z, feet at y 0; the matrices carry a rest
// point into the model frame (front +x, up +y, right +z).
//
// The bind pose is a relaxed A-pose: legs straight down, feet pointing forward, arms straight and `HUMAN.armOut` off the body, palms
// towards the thighs. A pose's angles are what it adds to that; a bone's turn is a rotation only, so no length ever stretches.
//
// Signs, the same everywhere: a `turn` or `yaw` is + to the figure's right, a `lean`, `nod` or `pitch` + forward and down, a `roll` or
// `tilt` + to its right. The two sides are mirrored: the same arm or leg values give mirrored limbs.
import type { V } from '../skin/sdf';
import { about, boneSet, euler, mul3, placeBone, writeMatrices, type BoneSet } from '../skin/bones';

export const HUMAN_BONES = ['hips', 'spine', 'chest', 'neck', 'head',
  'collarL', 'upperArmL', 'foreArmL', 'handL', 'fingersL', 'collarR', 'upperArmR', 'foreArmR', 'handR', 'fingersR',
  'thighL', 'shinL', 'footL', 'toeL', 'thighR', 'shinR', 'footR', 'toeR'] as const;
export type HumanBone = (typeof HUMAN_BONES)[number];
/** Where the rows of `HUMAN_BONES` start: the trunk, an arm's five bones (the right arm 5 further), a leg's four (the right leg 4 further). */
const HIPS = 0, HEAD = 4, ARM = 5, LEG = 15, BODY = HUMAN_BONES.length;

/** How the bind pose is laid out from a figure's proportions: the same for every human figure. */
export const HUMAN = {
  /** rad the arms hang off the body. */ armOut: (35 * Math.PI) / 180,
  /** The collar bone's pivot from the midline, a share of half the shoulder width. */ collar: 0.2,
  /** How far the shoulder joints lie under the neck's pivot, in neck lengths. */ shoulderDrop: 0.5,
  /** The knuckles (the finger bone's pivot) along the hand, a share of its length. */ knuckle: 0.45,
  /** The heel behind the ankle, and the ball of the foot (the toe bone's pivot, on the sole) in front of the heel: shares of the foot's length. */ heel: 0.25, ball: 0.72,
} as const;
const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);

/**
 * Builder units; `crown` is 1.8 for every human figure, the rest is the figure's build. `crown`: the head's top. `hip`: the hips bone's
 * pivot. `hipWidth`, `shoulderWidth`: between the two joints. `spine`, `chest`, `neck`: each bone's length up to the next pivot;
 * `head`: from its pivot to the crown (so the spine's pivot lies at crown - head - neck - chest - spine). `upperArm`, `foreArm`,
 * `thigh`, `shin`: the bones' lengths; `hand`: wrist to fingertips; `ankle`: its height over the sole; `foot`: heel to toe tips.
 * The hip joints lie at ankle + shin + thigh, the legs straight.
 */
export interface Proportions { crown: number; hip: number; hipWidth: number; spine: number; chest: number; neck: number; head: number;
  shoulderWidth: number; upperArm: number; foreArm: number; hand: number; thigh: number; shin: number; ankle: number; foot: number }
export type BoneDef = readonly [name: string, parent: string | null, at: V];

/** The 23 body bones' bind places (a relaxed A-pose, arms 35 degrees off the body), then `extra` (a figure's own bones, parents named before). */
export function humanDefs(p: Proportions, extra: readonly BoneDef[]): BoneDef[] {
  const head = p.crown - p.head, neck = head - p.neck, chest = neck - p.chest, spine = chest - p.spine;
  const sh = neck - HUMAN.shoulderDrop * p.neck, leg = p.ankle + p.shin + p.thigh;
  const defs: BoneDef[] = [['hips', null, [0, p.hip, 0]], ['spine', 'hips', [0, spine, 0]], ['chest', 'spine', [0, chest, 0]], ['neck', 'chest', [0, neck, 0]], ['head', 'neck', [0, head, 0]]];
  for (const [S, m] of [['L', 1], ['R', -1]] as const) {
    const x = (m * p.shoulderWidth) / 2, along = (d: number): V => [x + m * SIN * d, sh - COS * d, 0];
    defs.push([`collar${S}`, 'chest', [x * HUMAN.collar, sh, 0]], [`upperArm${S}`, `collar${S}`, along(0)], [`foreArm${S}`, `upperArm${S}`, along(p.upperArm)],
      [`hand${S}`, `foreArm${S}`, along(p.upperArm + p.foreArm)], [`fingers${S}`, `hand${S}`, along(p.upperArm + p.foreArm + HUMAN.knuckle * p.hand)]);
  }
  for (const [S, m] of [['L', 1], ['R', -1]] as const) {
    const x = (m * p.hipWidth) / 2;
    defs.push([`thigh${S}`, 'hips', [x, leg, 0]], [`shin${S}`, `thigh${S}`, [x, p.ankle + p.shin, 0]], [`foot${S}`, `shin${S}`, [x, p.ankle, 0]],
      [`toe${S}`, `foot${S}`, [x, 0, (HUMAN.ball - HUMAN.heel) * p.foot]]);
  }
  return [...defs, ...extra];
}

/** A figure's skeleton: the bone tables with their scratch, each bone's index by name, the proportions, the number of bones (`n` x 16 floats of matrices). */
export interface HumanRig { bs: BoneSet; B: Record<string, number>; p: Proportions; n: number }
export function humanRig(p: Proportions, extra: readonly BoneDef[]): HumanRig {
  const defs = humanDefs(p, extra), B: Record<string, number> = {};
  defs.forEach((d, i) => { B[d[0]] = i; });
  return { bs: boneSet(defs), B, p, n: defs.length };
}

/**
 * What a pose asks. Angles in rad on top of the bind pose. Feet and (when `handOn`) hands are points in the builder frame the limbs are solved to.
 * - `hips`: its place off the bind place (builder frame), then yaw, lean, roll.
 * - `spine`: turn, lean, roll of the spine, the chest and the neck, each on top of the bone below; `head`: turn, nod, tilt.
 * - `arm` (by angles, when `handOn` is 0): `raise` (+ away from the body), `swing` (+ forward), `twist` (about the upper arm, + the
 *   arm's front turns in), `elbow` (+ the forearm bends forward), `wristBend` (+ towards the palm), `wristTwist` (about the hand, +
 *   inward), `curl` (+ the fingers close; read with `handOn` too).
 * - `hand` (when `handOn`): the wrist's point, and the hand's turn in the builder frame from its bind attitude (yaw, pitch, roll).
 *   The elbow lies behind a hanging or sideways arm (as the chest stands) and under one reaching forward, so a hand point on the
 *   bind wrist gives the bind arm; `elbowOut` turns it about the line from shoulder to wrist (+ away from the body for an arm
 *   reaching forward). A `handOn` arm flips its elbow when the hand goes about 45 degrees back and down in line with the body: keep
 *   solved arms off that direction, or use angles there. An arm across the chest needs `elbowOut` near pi.
 * - `foot`: the ball of the foot on its sole (the toe bone's pivot), the foot's heading `yaw`, `pitch` (+ the heel lifts about the
 *   ball) and `toe` (+ the toes bend up from the sole: a lifted heel with `toe` = `pitch` keeps them flat on the floor).
 *   `kneeOut`: the knee points where the foot is heading, turned about the line from hip to ankle by this (+ outward).
 * - `legFree` 1: no foot point; `leg` gives the thigh's `raise` (+ sideways out) and `swing` (+ forward) and the `knee`'s bend, and
 *   the foot's `yaw` and `pitch` are on top of the shin.
 */
export interface HumanPose {
  hips: Float64Array /* x, y, z, yaw, lean, roll */; spine: Float64Array /* 3 x (turn, lean, roll): spine, chest, neck */; head: Float64Array /* turn, nod, tilt */;
  arm: Float64Array /* 2 x (raise, swing, twist, elbow, wristBend, wristTwist, curl), L then R */; handOn: Uint8Array /* 2 */; hand: Float64Array /* 2 x (x, y, z, palm yaw, pitch, roll) */; elbowOut: Float64Array /* 2: pole, rad */;
  foot: Float64Array /* 2 x (x, y, z, yaw, pitch, toe) */; kneeOut: Float64Array /* 2 */; legFree: Uint8Array /* 2: 1 = thigh and shin by angles (swim, fall) */; leg: Float64Array /* 2 x (thigh raise, swing, knee) */;
  extra: (bone: number, o: Float64Array) => void /* a figure's own bones' local turns; default identity */;
}
const identity = (_bone: number, o: Float64Array): void => { o.fill(0); o[0] = o[4] = o[8] = 1; };
/** A pose of zeros: every angle the bind pose's, the feet's and hands' points at the origin (`restHuman` puts them where the figure stands). */
export function newHumanPose(): HumanPose {
  return { hips: new Float64Array(6), spine: new Float64Array(9), head: new Float64Array(3),
    arm: new Float64Array(14), handOn: new Uint8Array(2), hand: new Float64Array(12), elbowOut: new Float64Array(2),
    foot: new Float64Array(12), kneeOut: new Float64Array(2), legFree: new Uint8Array(2), leg: new Float64Array(6), extra: identity };
}
/** Makes `pose` the rig's bind pose: every angle 0, the foot points under the bind feet, the hand points at the bind wrists (`extra` is kept). For setup, not per frame: it allocates. */
export function restHuman(rig: HumanRig, pose: HumanPose): HumanPose {
  const at = rig.bs.at;
  for (const a of [pose.hips, pose.spine, pose.head, pose.arm, pose.handOn, pose.hand, pose.elbowOut, pose.foot, pose.kneeOut, pose.legFree, pose.leg]) a.fill(0);
  for (let k = 0; k < 2; k++) for (let a = 0; a < 3; a++) { pose.foot[k * 6 + a] = at[(LEG + k * 4 + 3) * 3 + a]; pose.hand[k * 6 + a] = at[(ARM + k * 5 + 3) * 3 + a]; }
  return pose;
}

// ---------------------------------------------------------------- the two-bone solve
/**
 * A limb's bind frame for `limb`, turned back (9 per limb, column-major, its rows: the way the limb runs, the side its middle joint
 * bends to, their cross). The legs run down and bend forward; the arms run along the A-pose and bend backward, [left, right].
 */
export const LEG_BIND = new Float64Array([0, 0, -1, -1, 0, 0, 0, 1, 0]);
export const ARM_BIND = new Float64Array([SIN, 0, COS, -COS, 0, SIN, 0, -1, 0, -SIN, 0, COS, -COS, 0, -SIN, 0, -1, 0]);

const FRAME = new Float64Array(9), TMP = new Float64Array(9);
/**
 * Two-bone solve (the demon's leg rule, made neutral): the limb of the bones `a` (upper), `b` (lower) and `c` (its end), straight in
 * the bind pose, from `a`'s place (set before) to the target (tx, ty, tz) with the lengths `l1` and `l2`. The middle joint bends
 * towards the pole: the way (px, py, pz), turned about the line from root to target by `pole` rad; where that way runs along the limb,
 * the bind frame's own bend side is taken (and any side, should the limb run along that frame's normal too). `bind` at `bo` is the limb's bind frame turned back (`LEG_BIND`, `ARM_BIND`). Writes the
 * world turns of `a` and `b` (whole frames: the bend side turns with the pole, no twist is left open) and the places of `b` and `c`.
 * A target out of reach is reached as far as the straight limb goes, one too near as far as the folded limb allows; a bone without
 * length lies along the line. Never NaN.
 */
export function limb(bs: BoneSet, a: number, b: number, c: number, tx: number, ty: number, tz: number, l1: number, l2: number,
  px: number, py: number, pz: number, pole: number, bind: Float64Array, bo: number): void {
  const { wp, wr } = bs, rx = wp[a * 3], ry = wp[a * 3 + 1], rz = wp[a * 3 + 2];
  let dx = tx - rx, dy = ty - ry, dz = tz - rz;
  const far = Math.hypot(dx, dy, dz);
  // a target on the root: along the bind direction
  if (far < 1e-9) { dx = bind[bo]; dy = bind[bo + 3]; dz = bind[bo + 6]; } else { dx /= far; dy /= far; dz /= far; }
  const d = Math.max(1e-9, Math.min(l1 + l2, Math.max(Math.abs(l1 - l2), far)));
  // the bend side: the pole's part across the limb
  const dot = px * dx + py * dy + pz * dz;
  let kx = px - dx * dot, ky = py - dy * dot, kz = pz - dz * dot, kl = Math.hypot(kx, ky, kz);
  if (kl <= 0.05 * Math.hypot(px, py, pz)) {
    // the pole runs along the limb: the bind frame's bend side, carried to this direction (its normal x the direction)
    const nx = bind[bo + 2], ny = bind[bo + 5], nz = bind[bo + 8];
    kx = ny * dz - nz * dy; ky = nz * dx - nx * dz; kz = nx * dy - ny * dx; kl = Math.hypot(kx, ky, kz);
    // the limb runs along that normal too: any side across it (the left axis x the direction, or the up axis)
    if (kl < 1e-6) { if (Math.abs(dx) < 0.9) { kx = 0; ky = -dz; kz = dy; } else { kx = dz; ky = 0; kz = -dx; } kl = Math.hypot(kx, ky, kz); }
  }
  kx /= kl; ky /= kl; kz /= kl;
  let nx = dy * kz - dz * ky, ny = dz * kx - dx * kz, nz = dx * ky - dy * kx;
  if (pole !== 0) {
    const cs = Math.cos(pole), sn = Math.sin(pole), ax = kx, ay = ky, az = kz;
    kx = ax * cs + nx * sn; ky = ay * cs + ny * sn; kz = az * cs + nz * sn;
    nx = nx * cs - ax * sn; ny = ny * cs - ay * sn; nz = nz * cs - az * sn;
  }
  // the middle joint: `reach` along the line, `off` to the bend side
  const reach = (l1 * l1 - l2 * l2 + d * d) / (2 * d), off = Math.sqrt(Math.max(0, l1 * l1 - reach * reach)), rest = d - reach;
  // each bone's angle to the line (a bone without length lies along it)
  const some1 = l1 > 1e-9, some2 = l2 > 1e-9;
  let ca = some1 ? reach / l1 : 1, sa = some1 ? off / l1 : 0;
  FRAME[6] = nx; FRAME[7] = ny; FRAME[8] = nz;
  FRAME[0] = dx * ca + kx * sa; FRAME[1] = dy * ca + ky * sa; FRAME[2] = dz * ca + kz * sa;
  FRAME[3] = kx * ca - dx * sa; FRAME[4] = ky * ca - dy * sa; FRAME[5] = kz * ca - dz * sa;
  mul3(FRAME, 0, bind, bo, TMP);
  wr.set(TMP, a * 9);
  for (let i = 0; i < 3; i++) wp[b * 3 + i] = wp[a * 3 + i] + FRAME[i] * l1;
  ca = some2 ? rest / l2 : 1; sa = some2 ? off / l2 : 0;
  FRAME[0] = dx * ca - kx * sa; FRAME[1] = dy * ca - ky * sa; FRAME[2] = dz * ca - kz * sa;
  FRAME[3] = kx * ca + dx * sa; FRAME[4] = ky * ca + dy * sa; FRAME[5] = kz * ca + dz * sa;
  mul3(FRAME, 0, bind, bo, TMP);
  wr.set(TMP, b * 9);
  for (let i = 0; i < 3; i++) wp[c * 3 + i] = wp[b * 3 + i] + FRAME[i] * l2;
}

// ---------------------------------------------------------------- one frame
/** Where the chest's world turn lies in `wr`. */
const CHEST = 2 * 9;
const LOCAL = new Float64Array(9), AXIS = new Float64Array(9), EUL = new Float64Array(9);
/** Bone `i` carried by its parent and turned by the parent's turn, then `LOCAL`. */
function hang(bs: BoneSet, i: number): void {
  const p = bs.parent[i];
  if (p < 0) { for (let a = 0; a < 3; a++) bs.wp[i * 3 + a] = bs.at[i * 3 + a]; bs.wr.set(LOCAL, i * 9); return; }
  placeBone(bs, i, p);
  mul3(bs.wr, p * 9, LOCAL, 0, TMP);
  bs.wr.set(TMP, i * 9);
}

function leg(rig: HumanRig, pose: HumanPose, k: number): void {
  const bs = rig.bs, side = k ? -1 : 1, t = LEG + k * 4, f = pose.foot, q = k * 6;
  if (pose.legFree[k]) {
    const g = pose.leg, j = k * 3;
    euler(-g[j + 1], 0, side * g[j], LOCAL); hang(bs, t);
    euler(g[j + 2], 0, 0, LOCAL); hang(bs, t + 1);
    euler(f[q + 4], -f[q + 3], 0, LOCAL); hang(bs, t + 2);
  } else {
    placeBone(bs, t, HIPS);
    // the foot's turn in the builder frame; the ankle is carried about the ball of the foot by it
    euler(f[q + 4], -f[q + 3], 0, EUL);
    const o = (t + 3) * 3, ox = bs.off[o], oy = bs.off[o + 1], oz = bs.off[o + 2];
    limb(bs, t, t + 1, t + 2,
      f[q] - (EUL[0] * ox + EUL[3] * oy + EUL[6] * oz), f[q + 1] - (EUL[1] * ox + EUL[4] * oy + EUL[7] * oz), f[q + 2] - (EUL[2] * ox + EUL[5] * oy + EUL[8] * oz),
      rig.p.thigh, rig.p.shin, -Math.sin(f[q + 3]), 0, Math.cos(f[q + 3]), -side * pose.kneeOut[k], LEG_BIND, 0);
    bs.wr.set(EUL, (t + 2) * 9);
  }
  euler(-f[q + 5], 0, 0, LOCAL); hang(bs, t + 3);
}

function arm(rig: HumanRig, pose: HumanPose, k: number): void {
  const bs = rig.bs, side = k ? -1 : 1, c = ARM + k * 5, a = pose.arm, j = k * 7, s = side * SIN;
  euler(0, 0, 0, LOCAL); hang(bs, c);
  if (pose.handOn[k]) {
    const h = pose.hand, q = k * 6;
    placeBone(bs, c + 1, c);
    // the elbow's pole, carried by the chest: its back for an arm hanging or held sideways (the bind pose's bend side, so the solved
    // arm at its bind point is the bind arm), going over to its down the more the arm reaches forward or back
    const wp = bs.wp, wr = bs.wr, r = (c + 1) * 3, x = h[q] - wp[r], y = h[q + 1] - wp[r + 1], z = h[q + 2] - wp[r + 2];
    const fwd = (x * wr[CHEST + 6] + y * wr[CHEST + 7] + z * wr[CHEST + 8]) / (Math.hypot(x, y, z) || 1), w = fwd * fwd, v = 1 - w;
    limb(bs, c + 1, c + 2, c + 3, h[q], h[q + 1], h[q + 2], rig.p.upperArm, rig.p.foreArm,
      -(wr[CHEST + 3] * w + wr[CHEST + 6] * v), -(wr[CHEST + 4] * w + wr[CHEST + 7] * v), -(wr[CHEST + 5] * w + wr[CHEST + 8] * v), side * pose.elbowOut[k], ARM_BIND, k * 9);
    euler(h[q + 4], -h[q + 3], h[q + 5], LOCAL);
    bs.wr.set(LOCAL, (c + 3) * 9);
  } else {
    // the twists turn about the arm's own bind direction, before the swing
    about(s, -COS, 0, side * a[j + 2], AXIS); euler(-a[j + 1], 0, side * a[j], EUL); mul3(EUL, 0, AXIS, 0, LOCAL); hang(bs, c + 1);
    about(-COS, -s, 0, a[j + 3], LOCAL); hang(bs, c + 2);
    about(s, -COS, 0, side * a[j + 5], AXIS); euler(0, 0, -side * a[j + 4], EUL); mul3(EUL, 0, AXIS, 0, LOCAL); hang(bs, c + 3);
  }
  euler(0, 0, -side * a[j + 6], LOCAL); hang(bs, c + 4);
}

/**
 * Parent-first: trunk by angles, legs by `limb` to the foot points (or angles when `legFree`), arms by angles or `limb` when `handOn`,
 * then `pose.extra`, then `writeMatrices` into `out` (`rig.n` x 16 floats). A foot the leg cannot reach is reached as far as the
 * straight leg goes (no NaN). The collar bones are carried by the chest.
 */
export function placeHuman(rig: HumanRig, pose: HumanPose, out: Float32Array): void {
  const bs = rig.bs, h = pose.hips, s = pose.spine;
  for (let a = 0; a < 3; a++) bs.wp[a] = bs.at[a] + h[a];
  euler(h[4], -h[3], h[5], LOCAL);
  bs.wr.set(LOCAL, 0);
  for (let i = 1; i < HEAD; i++) { const q = (i - 1) * 3; euler(s[q + 1], -s[q], s[q + 2], LOCAL); hang(bs, i); }
  euler(pose.head[1], -pose.head[0], pose.head[2], LOCAL); hang(bs, HEAD);
  for (let k = 0; k < 2; k++) { arm(rig, pose, k); leg(rig, pose, k); }
  for (let i = BODY; i < bs.n; i++) { pose.extra(i, LOCAL); hang(bs, i); }
  writeMatrices(bs, out);
}
