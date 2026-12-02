// The dragon's skeleton in the view (#377): each kind's bone set (names and parents are shared, places are the kind's own: `boneDefs(look)`)
// and `placeDragon`, which turns a pose (pose.ts) into one skinning matrix per bone. Pure, allocates nothing per frame.
//
// How a bone gets its turn: the spine (hips, trunk, shoulders, neck, skull, tail) takes the pose's angles joint by joint; the four legs
// are solved to the pose's foot points (the ball of the foot stands where the pose says, the foot's heading is the pose's, the knee or
// elbow points where the bind pose points it, carried by the hips or shoulders); the shoulder blade swings a little with its leg; the
// wings lie folded as `FOLD` tucks them and rise with the pose's wing parts; the ribs widen with the breath (a scale on the trunk's bones).
// Angles are the builder's: yaw + to the dragon's left, pitch + nose down, roll + the left side up.
import { about, arc, boneSet, euler, mul3, placeBone, writeMatrices, type BoneSet } from '../skin/bones';
import type { V } from '../skin/sdf';
import { B, BONES, BONE_DEFS, boneDefs, restPoints, TAIL_N, TRUNK_N } from './body';
import { LOOKS, type DragonKind } from './look';
import type { DragonPose } from './pose';

const defsOf = new Map<DragonKind, ReturnType<typeof boneDefs>>();
/** The kind's bones with their bind places (made once, shared: never changed). */
export function defsFor(kind: DragonKind): ReturnType<typeof boneDefs> {
  let d = defsOf.get(kind);
  if (!d) defsOf.set(kind, (d = boneDefs(LOOKS[kind])));
  return d;
}
/** The bind place of a named bone of the kind. */
export const placeOf = (kind: DragonKind, bone: string): V => defsFor(kind)[B[bone]][2];
export { restPoints };

/** A bone set of the kind of its own (its scratch tables are written by every placing). */
export const dragonBones = (kind: DragonKind): BoneSet => boneSet(defsFor(kind));

/** Builder units to the withers (the shoulders) of the red dragon at rest. */
export const DRAGON = { withers: placeOf('red', 'shoulders')[1] };

/** The feet in the pose's order, and the bone at the top of each leg's two-bone solve (the upper foreleg, the thigh). */
export const FEET = ['FL', 'FR', 'HL', 'HR'] as const;
/** The ball of each foot at rest (builder units), per kind: where a pose's foot point stands when the dragon stands as it was built. */
export const footHome = (kind: DragonKind, foot: number): V => placeOf(kind, (foot < 2 ? 'toesF' : 'toesH') + FEET[foot][1]);

/**
 * The rules' numbers (rad unless said).
 * - `elbow`, `knee`: the way the joint points, in the shoulders' and the hips' frame (left side: out, up, ahead). Nearly level: a
 *   leg points down, so its line never comes near this one and the joint never flips. (More back and ahead than out since
 *   2026-12-02, so a leg seen from the front goes down in one line: they were [0.75, 0.05, -0.66] and [0.66, 0.05, 0.75].)
 * - `tailFloor`: units a tail joint may sink to at most (or its own height in the bind pose, where that is lower).
 * - `eye`: rad an eye turns at `pose.gaze` 1.
 * - `jaw`: the jaw's drop at `pose.jaw` 1. `ribs`: how much wider and deeper the trunk's bones are at a full breath, hips end to shoulders end.
 * - `blade`: how far the shoulder blade swings with its leg (rad per unit the foot stands ahead of its place).
 * - `toes`: a lifted foot's toes hang this much more than the foot is tipped.
 * - `fold.leg`: a leg never folds shorter than this share of its length, fore and hind (a lifted foot under a low body would else throw the elbow about).
 * - `fold`: the folded wing, on top of the bind pose (left wing): the fingers `in` towards the back at the wrist, each finger's outer
 *   half `curl` in over the tail's root and `droop` down along it, so they lie as a bundle along the body and not as spears beside it.
 *   `arm`: the folded arm is tipped up by this, so the elbow stands above the back and the wrist above the shoulder; `lift`: each
 *   folded finger is tipped up by this: the bundle lies over the hip and the tail's root, not down the flank through the thigh
 *   (the user, 2026-12-02: folded, the wings clipped into the body).
 */
export const RULES = {
  elbow: [0.45, 0.05, -0.89], knee: [0.45, 0.05, 0.89],
  tailFloor: 0.42, eye: 0.2,
  jaw: 0.56, ribs: [[0.02, 0.012], [0.05, 0.03], [0.045, 0.028]], blade: 0.22, toes: 0.3,
  fold: { leg: [0.42, 0.3], in: [0.05, 0.07, 0.09, 0.1], curl: [0.3, 0.26, 0.22, 0.16], droop: [-0.2, -0.14, -0.08, 0], arm: 0.2, lift: [0.05, 0.1, 0.16, 0.24] },
  open: { arm: 1.0, elbow: 2.0, fan: [1.3, 0.9, 0.5, 0.05], flat: [0.09, 0.15, 0.21, 0.28], armBy: 0.7, fanFrom: 0.25 },
  floor: { neck: 0.3, snout: 0.24, wing: 0.14 },
} as const;
// `open`: what a wing part's `fold` 0 adds (left wing, yaw): the arm out and back, the forearm out and ahead (`elbow`, on top of the
// arm's), the fingers fanned from the leading edge to the body (`fan`: each finger's heading out from straight back) and laid `flat`.
// The parts do not open evenly: arm and elbow are fully out at `armBy` of the way open, the fingers
// start to fan only at `fanFrom` (a wing a quarter open is an arm lifted off the flank with its fingers still a bundle, not a fan of spikes).
// `floor`: the height the neck's joints, the snout and the wing's joints and tips are kept above (a neck or a wing laid down lies on the floor).

/** The snout's end from the skull's joint (the mouth's rest point, a little lower: the jaw's underside): the head is every kind's. */
const SNOUT: V = (() => { const m = restPoints(LOOKS.red).mouth, s = placeOf('red', 'skull'); return [m[0] - s[0], m[1] - s[1] - 0.12, m[2] - s[2]]; })();

// ---------------------------------------------------------------- per bone tables (names and parents are every kind's)
const R_HIPS = 1, R_TRUNK = 2, R_NECK = 3, R_SKULL = 4, R_JAW = 5, R_TAIL = 6, R_LEG = 7, R_DONE = 8, R_W1 = 9, R_W2 = 10, R_WFA = 11, R_WFB = 12, R_EYE = 13;
const ROLE = new Uint8Array(BONES), SIDE = new Int8Array(BONES), IDX = new Uint8Array(BONES);
BONE_DEFS.forEach(([n], i) => {
  const side = /[a-zA-Z0-9]L$/.test(n) ? 'L' : /[a-zA-Z0-9]R$/.test(n) ? 'R' : '', stem = side ? n.slice(0, -1) : n;
  SIDE[i] = side === 'L' ? 1 : side === 'R' ? -1 : 0;
  let m: RegExpExecArray | null;
  if (n === 'hips') ROLE[i] = R_HIPS;
  else if ((m = /^trunk(\d+)$/.exec(n))) { ROLE[i] = R_TRUNK; IDX[i] = +m[1]; }
  else if (n === 'shoulders') { ROLE[i] = R_TRUNK; IDX[i] = TRUNK_N; }
  else if ((m = /^neck(\d+)$/.exec(n))) { ROLE[i] = R_NECK; IDX[i] = +m[1]; }
  else if (n === 'skull') ROLE[i] = R_SKULL;
  else if (n === 'jaw') ROLE[i] = R_JAW;
  else if ((m = /^tail(\d+)$/.exec(n))) { ROLE[i] = R_TAIL; IDX[i] = +m[1]; }
  else if (stem === 'blade' || stem === 'thigh') { ROLE[i] = R_LEG; IDX[i] = (stem === 'blade' ? 0 : 2) + (side === 'L' ? 0 : 1); }
  else if (['upperF', 'lowerF', 'wrist', 'footF', 'toesF', 'shin', 'ankle', 'footH', 'toesH'].includes(stem)) ROLE[i] = R_DONE;
  else if (stem === 'wing1') ROLE[i] = R_W1;
  else if (stem === 'wing2') ROLE[i] = R_W2;
  else if ((m = /^wf(\d)([ab])$/.exec(stem))) { ROLE[i] = m[2] === 'a' ? R_WFA : R_WFB; IDX[i] = +m[1]; }
  else if (stem === 'eye') ROLE[i] = R_EYE;
});

const LOCAL = new Float64Array(9), TMP = new Float64Array(9), RF = new Float64Array(9);
/** The trunk's bones, hips end first (the ribs). */
const TRUNK = Array.from({ length: TRUNK_N }, (_, t) => B[`trunk${t}`]);

/**
 * Solves a leg: the two long bones from the joint `a` (already placed) to the end `a + 2` (the wrist, the hock), then the foot
 * `a + 3` and the toes `a + 4`. The ball of the foot (the toes' joint) stands on the pose's foot point, the foot is turned by its
 * heading and tipped up on the ball by its `toes` angle, and wrist or hock are carried by the foot. `carrier`: the bone whose turn
 * carries the way the knee or elbow points. A point out of the leg's reach is not met: the bones keep their lengths.
 */
function leg(bs: BoneSet, a: number, carrier: number, pose: DragonPose, k: number): void {
  const { wp, wr, off, at } = bs, b = a + 1, c = a + 2, foot = a + 3, toes = a + 4;
  const fy = pose.feet[k * 4 + 1], tip = pose.feet[k * 4 + 3], yaw = pose.feetYaw[k];
  euler(tip, yaw, 0, RF);
  // the foot's joint and the leg's end, back from the ball
  const tq = toes * 3, fq = foot * 3;
  const bx = pose.feet[k * 4], by = at[tq + 1] + fy, bz = pose.feet[k * 4 + 2];
  const fx = bx - (RF[0] * off[tq] + RF[3] * off[tq + 1] + RF[6] * off[tq + 2]), fyy = by - (RF[1] * off[tq] + RF[4] * off[tq + 1] + RF[7] * off[tq + 2]), fz = bz - (RF[2] * off[tq] + RF[5] * off[tq + 1] + RF[8] * off[tq + 2]);
  const ex = fx - (RF[0] * off[fq] + RF[3] * off[fq + 1] + RF[6] * off[fq + 2]), ey = fyy - (RF[1] * off[fq] + RF[4] * off[fq + 1] + RF[7] * off[fq + 2]), ez = fz - (RF[2] * off[fq] + RF[5] * off[fq + 1] + RF[8] * off[fq + 2]);
  // the two bones' lengths and bind directions, and the bind pose's bend: the part of the upper bone across the line from joint to end
  const bq = b * 3, cq = c * 3, ux = off[bq], uy = off[bq + 1], uz = off[bq + 2], lx = off[cq], ly = off[cq + 1], lz = off[cq + 2];
  const L1 = Math.hypot(ux, uy, uz), L2 = Math.hypot(lx, ly, lz);
  // the way the elbow or the knee points: out, up, and back (an elbow) or ahead (a knee), wherever the foot is
  const K = k < 2 ? RULES.elbow : RULES.knee, qx = (k % 2 === 0 ? 1 : -1) * K[0], qy = K[1], qz = K[2], cr = carrier * 9;
  let px = wr[cr] * qx + wr[cr + 3] * qy + wr[cr + 6] * qz, py = wr[cr + 1] * qx + wr[cr + 4] * qy + wr[cr + 7] * qz, pz = wr[cr + 2] * qx + wr[cr + 5] * qy + wr[cr + 8] * qz;
  const aq = a * 3, hx = wp[aq], hy = wp[aq + 1], hz = wp[aq + 2];
  let dx = ex - hx, dy = ey - hy, dz = ez - hz;
  const far = Math.hypot(dx, dy, dz) || 1e-6, d = Math.min(L1 + L2 - 1e-4, Math.max(RULES.fold.leg[k >> 1] * (L1 + L2), far));
  dx /= far; dy /= far; dz /= far;
  const dot = px * dx + py * dy + pz * dz;
  px -= dx * dot; py -= dy * dot; pz -= dz * dot;
  const pl = Math.hypot(px, py, pz) || 1; px /= pl; py /= pl; pz /= pl;
  const reach = (L1 * L1 - L2 * L2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, L1 * L1 - reach * reach));
  const mx = hx + dx * reach + px * out, my = hy + dy * reach + py * out, mz = hz + dz * reach + pz * out;
  const zx = hx + dx * d, zy = hy + dy * d, zz = hz + dz * d;
  arc(ux / L1, uy / L1, uz / L1, (mx - hx) / L1, (my - hy) / L1, (mz - hz) / L1, wr, a * 9);
  wp[bq] = mx; wp[bq + 1] = my; wp[bq + 2] = mz;
  arc(lx / L2, ly / L2, lz / L2, (zx - mx) / L2, (zy - my) / L2, (zz - mz) / L2, wr, b * 9);
  wp[cq] = zx; wp[cq + 1] = zy; wp[cq + 2] = zz;
  // wrist or hock and the foot turn as one; the toes stay flat on the floor and hang on a lifted foot
  for (let i = 0; i < 9; i++) wr[c * 9 + i] = wr[foot * 9 + i] = RF[i];
  placeBone(bs, foot, c);
  placeBone(bs, toes, foot);
  // (a flier's floor is `pose.lift` below its own)
  euler(fy + pose.lift > 0 ? tip * (1 + RULES.toes * Math.min(1, (fy + pose.lift) / 0.15)) : 0, yaw, 0, RF);
  for (let i = 0; i < 9; i++) wr[toes * 9 + i] = RF[i];
}

/**
 * Keeps a bone's far end (`ex`, `ey`, `ez` from its joint, in its own frame) above `floor`: the bone is turned up about the level
 * line across it by what is missing. What it carries goes with it, so a neck or a wing asked far below the floor lies along it.
 */
function keepUp(bs: BoneSet, i: number, ex: number, ey: number, ez: number, floor: number): void {
  const { wp, wr } = bs, o = i * 9;
  const vx = wr[o] * ex + wr[o + 3] * ey + wr[o + 6] * ez, vy = wr[o + 1] * ex + wr[o + 4] * ey + wr[o + 7] * ez, vz = wr[o + 2] * ex + wr[o + 5] * ey + wr[o + 8] * ez;
  const need = floor - wp[i * 3 + 1];
  if (vy >= need) return;
  const len = Math.hypot(vx, vy, vz), flat = Math.hypot(vx, vz);
  if (flat < 1e-6 || len < 1e-6) return;
  about(-vz / flat, 0, vx / flat, Math.asin(Math.min(1, need / len)) - Math.asin(Math.max(-1, vy / len)), RF);
  mul3(RF, 0, wr, o, TMP);
  for (let a = 0; a < 9; a++) wr[o + a] = TMP[a];
}

/**
 * The same for a bone of the neck or the head: it is turned about its own level left axis and always forward and up, so a head that
 * hangs straight down (or past it) is lifted the same way from one frame to the next.
 */
function keepUpAhead(bs: BoneSet, i: number, ex: number, ey: number, ez: number, floor: number): void {
  const { wp, wr } = bs, o = i * 9;
  const vx = wr[o] * ex + wr[o + 3] * ey + wr[o + 6] * ez, vy = wr[o + 1] * ex + wr[o + 4] * ey + wr[o + 7] * ez, vz = wr[o + 2] * ex + wr[o + 5] * ey + wr[o + 8] * ez;
  const need = floor - wp[i * 3 + 1];
  if (vy >= need) return;
  // the level left axis (ax, 0, az) and the level way ahead across it (-az, 0, ax)
  const al = Math.hypot(wr[o], wr[o + 2]);
  if (al < 1e-6) return;
  const ax = wr[o] / al, az = wr[o + 2] / al, ahead = -vx * az + vz * ax, r = Math.hypot(ahead, vy);
  if (r < 1e-6) return;
  about(ax, 0, az, Math.atan2(vy, ahead) - Math.asin(Math.min(1, need / r)), RF);
  mul3(RF, 0, wr, o, TMP);
  for (let a = 0; a < 9; a++) wr[o + a] = TMP[a];
}

const sat = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const ease = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const WA = new Float64Array(9), WB = new Float64Array(9), WC = new Float64Array(9);
/**
 * Places a wing bone. Its turn is laid out from the shoulders' own frame, not from the bone before it: the plan of the wing is a turn
 * about the upright (how far each part is open, and its sweep), then the part's twist about the line across the body, then its raise
 * about the body's line ahead. So a raised wing rises about the shoulder as a wing does, wherever its arm points, and a part that
 * trails the one before it (wing.ts) bends the wing at the elbow, the wrist and the fingers' middle.
 */
function wingBone(bs: BoneSet, pose: DragonPose, i: number, role: number, n: number, side: number, p: number): void {
  const { wr, off } = bs, F = RULES.fold, O = RULES.open, w = pose.wings[side > 0 ? 0 : 1], q = i * 3, a = w.arm, h = w.hand, t = w.tips;
  // the arm and the elbow open first, the fingers fan out last: a wing lifted a little off the flank is still a closed bundle
  let yaw = a.sweep - O.arm * ease(0, O.armBy, 1 - a.fold), raise = a.raise, pitch = a.pitch, droop = role === R_W1 ? F.arm * sat(a.fold) : 0;
  if (role !== R_W1) {
    yaw += h.sweep - a.sweep + O.elbow * ease(0, O.armBy, 1 - h.fold); raise = h.raise; pitch = h.pitch;
    if (role !== R_W2) {
      // a finger's heading is its own: it trails back along the body however far arm and elbow are out, and fans from there
      const tips = sat(t.fold), half = role === R_WFA ? 0.5 : 1;
      yaw = h.sweep + half * (t.sweep - h.sweep) + F.in[n] * tips - O.fan[n] * ease(O.fanFrom, 1, 1 - t.fold);
      raise += half * (t.raise - h.raise); pitch += half * (t.pitch - h.pitch);
      // (folded, the fingers lie one under the other down the flank: fanned out they are laid nearly level, a flat wing)
      droop = O.flat[n] * ease(O.fanFrom, 1, 1 - t.fold) + F.lift[n] * tips;
      if (role === R_WFB) { yaw += F.curl[n] * tips; droop += F.droop[n] * tips; }
    }
  }
  euler(0, 0, side * raise, WA); euler(-pitch, 0, 0, WB); mul3(WA, 0, WB, 0, WC);
  euler(droop, side * yaw, 0, WA); mul3(WC, 0, WA, 0, WB);
  mul3(wr, B.shoulders * 9, WB, 0, WA);
  for (let k = 0; k < 9; k++) wr[i * 9 + k] = WA[k];
  placeBone(bs, i, p);
  // the wings lie on the floor, never in it (a flier's floor is `pose.lift` below its own)
  const floor = RULES.floor.wing - pose.lift;
  if (role === R_W1 || role === R_W2) keepUp(bs, i, off[q + 3], off[q + 4], off[q + 5], floor);
  else if (role === R_WFA) keepUp(bs, i, off[q + 12], off[q + 13], off[q + 14], floor);
  else keepUp(bs, i, off[q] * 1.22, off[q + 1] * 1.22, off[q + 2] * 1.22, floor);
}

/** Places every bone for the pose: `out` (BONES x 16) holds the matrices. */
export function placeDragon(bs: BoneSet, pose: DragonPose, out: Float32Array): void {
  const { wp, wr, at, off, parent } = bs;
  /** What the tail's last link was bent up to stay out of the floor. */
  let carry = 0;
  for (let i = 0; i < BONES; i++) {
    const role = ROLE[i], p = parent[i], o = i * 9, q = i * 3, n = IDX[i], side = SIDE[i];
    if (role === R_DONE) continue;
    let x = 0, y = 0, z = 0, turn = 0;
    if (role === R_HIPS) { y = pose.root[3]; x = pose.root[4]; z = pose.root[5]; }
    else if (role === R_TRUNK) { y = pose.spine[n * 3]; x = pose.spine[n * 3 + 1]; z = pose.spine[n * 3 + 2]; }
    else if (role === R_NECK) { turn = pose.neck[n * 2]; x = pose.neck[n * 2 + 1]; }
    else if (role === R_SKULL) { turn = pose.head[0]; x = pose.head[1]; z = pose.head[2]; }
    else if (role === R_JAW) x = pose.jaw * RULES.jaw;
    else if (role === R_TAIL) { y = pose.tail[n * 2]; x = pose.tail[n * 2 + 1] - (n > 0 ? carry : 0); }
    else if (role === R_EYE) { y = pose.gaze[0] * RULES.eye; x = pose.gaze[1] * RULES.eye; }
    else if (role === R_LEG && n < 2) x = -RULES.blade * (pose.feet[n * 4 + 2] - at[(i + 5) * 3 + 2] - pose.root[2]);
    else if (role >= R_W1 && role <= R_WFB) { wingBone(bs, pose, i, role, n, side, p); continue; }
    euler(x, y, z, LOCAL);
    if (p < 0) {
      for (let a = 0; a < 3; a++) wp[q + a] = at[q + a] + pose.root[a];
      for (let a = 0; a < 9; a++) wr[o + a] = LOCAL[a];
      continue;
    }
    placeBone(bs, i, p);
    mul3(wr, p * 9, LOCAL, 0, TMP);
    if (turn !== 0) {
      // the neck's and the skull's yaw is about the upright, whatever the neck's own curve: the joints' turns add up to the look's angle
      about(0, 1, 0, turn, LOCAL);
      mul3(LOCAL, 0, TMP, 0, RF);
      for (let a = 0; a < 9; a++) wr[o + a] = RF[a];
    } else for (let a = 0; a < 9; a++) wr[o + a] = TMP[a];
    if (role === R_TAIL && n < TAIL_N - 1) {
      // the tail lies on the floor, never in it: a link whose end would sink under its resting height is bent up by what is missing
      const c = (i + 1) * 3, len = Math.hypot(off[c], off[c + 1], off[c + 2]);
      const low = Math.min(at[c + 1], RULES.tailFloor) - pose.lift - (wp[q + 1] + wr[o + 1] * off[c] + wr[o + 4] * off[c + 1] + wr[o + 7] * off[c + 2]);
      carry = 0;
      if (low > 0) {
        // (the next link gives the bend back, so the rest of the tail lies on as it did and does not climb)
        carry = Math.min(0.6, low / len);
        euler(x + carry, y, z, LOCAL);
        mul3(wr, p * 9, LOCAL, 0, TMP);
        for (let a = 0; a < 9; a++) wr[o + a] = TMP[a];
      }
    }
    // the neck and the head lie on the floor, never in it (a flier's floor is `pose.lift` below its own)
    if (role === R_NECK) keepUpAhead(bs, i, off[q + 3], off[q + 4], off[q + 5], RULES.floor.neck - pose.lift);
    else if (role === R_SKULL) keepUpAhead(bs, i, SNOUT[0], SNOUT[1], SNOUT[2], RULES.floor.snout - pose.lift);
    if (role === R_LEG) {
      // a foreleg: the blade carries the upper leg's joint, and the shoulders the elbow's side; a hind leg starts at the thigh itself
      if (n < 2) { placeBone(bs, i + 1, i); leg(bs, i + 1, p, pose, n); } else leg(bs, i, p, pose, n);
    }
  }
  // the breath: the trunk's bones a little wider and deeper (after the walk, so nothing they carry moves)
  const br = pose.breathe;
  if (br !== 0) for (let t = 0; t < TRUNK_N; t++) {
    const o = TRUNK[t] * 9, sx = 1 + RULES.ribs[t][0] * br, sy = 1 + RULES.ribs[t][1] * br;
    for (let a = 0; a < 3; a++) { wr[o + a] *= sx; wr[o + 3 + a] *= sy; }
  }
  writeMatrices(bs, out);
}
