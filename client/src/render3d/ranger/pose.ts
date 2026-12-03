// The Elven Ranger's poses (#486). For now the standing stance alone (a still one: breathing, the weight's shifts and the cloth's
// springs are the motion's), and where its gear sits: the bow in the left hand, the blade in its sheath at the left hip or in the
// right hand, the quiver on the right shoulder blade. Pure, allocates nothing per call; the scratch is this module's, so figures are
// posed one after the other (as `placeHuman`'s own scratch asks).
//
// Each frame, per Ranger: `standStance(pose, bow)`, `placeHuman(RIG, pose, bones)`, `placeGear(RIG, bones, o)`.
//
// Frames and signs are the human skeleton's (../human/skeleton.ts): builder units, left +x, up +y, front +z; a turn + to the figure's
// right, a lean + forward, a roll + to its right. An own bone's turn (cape, hair, skirt) is three angles (x, y, z; `euler`'s order):
// x + swings what hangs from it back, y + turns it to the left, z + swings what hangs from it to the left.
import { euler, mul3 } from '../skin/bones';
import type { V } from '../skin/sdf';
import { HUMAN, HUMAN_BONES, type HumanPose, type HumanRig } from '../human/skeleton';
import { bowBones } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT } from '../gear/table';
import { B, GEAR_BASE, RANGER_BUILD, RIG } from './body';

/** Where a gear part's own frame sits on its bone in the bind pose: `at` a point (builder units), `turn` about the part's own axes (x, y, z; `euler`'s order) on top of the hold's base frame. */
interface Hold { at: V; turn: V }

/**
 * Every number of the standing stance and of the gear's places. The weight is on the right leg; the left foot is set forward and
 * turned out, the left hand holds the bow low at the left side: near upright, canted forward, the string to the back, in front of the cape.
 */
export const RANGER_STANCE = {
  /** The hips off their bind place (x: over the standing leg; y: down, so no knee is locked), then yaw (the free leg's hip comes forward), lean, roll (the standing leg's hip is the higher one). */
  // The user, 2026-12-03 (third look of round 3): not the elegant upright stance but an alert, lower one: knees a little bent, the
  // trunk leaning into the step, the arms out to the sides for balance, as if stalking a deer through the woods.
  // (the upright stance: hips [-0.045, -0.014, 0.012, 0.18, 0.02, -0.075], spine [-0.1, -0.05, 0.07, -0.12, -0.015, 0.065, -0.05, 0.07, -0.04],
  // head [-0.14, -0.03, 0.05], footL 0.03 / 0.15 / -0.52 / 0.07 / 0.07 / 0.1, footR 0.022 / -0.035 / 0.17 / 0 / 0 / 0.04,
  // bowArm [-0.4, 0.24, 0, 0.5, 0.05, -0.2, 1.35], freeArm [-0.46, 0.12, 0, 0.2, 0.08, 0.3, 0.5], armR [-0.44, 0.07, 0.42, 0.4, 0.12, 0.35, 0.62])
  hips: [-0.01, -0.105, 0.03, 0.2, 0.16, -0.04],
  /** Spine, chest, neck: (turn, lean, roll) each on top of the bone below. The shoulders answer the hips; the neck leans back, so the eyes stay on what is ahead. */
  spine: [-0.1, 0.08, 0.05, -0.12, 0.07, 0.045, -0.05, -0.1, -0.03],
  /** The head: turn (to the bow's side), nod, tilt. */
  head: [-0.14, -0.1, 0.04],
  /** The feet: the ball's place off its bind place (x, z), the foot's yaw, pitch, toe and the knee's turn out. A wide, staggered step: the rear foot on its ball. */
  footL: { x: 0.055, z: 0.24, yaw: -0.36, pitch: 0, toe: 0, kneeOut: 0.22 },
  footR: { x: -0.045, z: -0.15, yaw: 0.3, pitch: 0.3, toe: 0.3, kneeOut: 0.16 },
  /** The arms by angles: raise, swing, twist, elbow, wristBend, wristTwist, curl. The left arm with the bow, the left arm free (no ranged weapon), the right arm. */
  bowArm: [-0.16, 0.3, 0, 0.75, 0.05, -0.2, 1.35],
  freeArm: [-0.16, 0.2, 0, 0.6, 0.08, 0.3, 0.5],
  armR: [-0.12, -0.12, 0.42, 0.8, 0.12, 0.35, 0.5],
  /**
   * The cape. `swing`: the share of the left arm's swing its shoulder bone follows (it follows the whole raise); `settle`: how far the
   * cloth under the elbow hangs back to the vertical; `hang`: each bone's own turn (x, z) on top, by column (0 over the arm, 1 back
   * left, 2 at the spine) and row. Column 1's lower rows swing back: the cloth lies over the Rapier's sheath.
   */
  cape: { swing: 0.3, settle: 0.8,
    hang: [[[0, 0.1], [0.03, -0.06], [0.04, 0.03], [0.05, 0.03]], [[0.02, 0], [0.1, 0.02], [0.3, 0.03], [0.42, 0.04]] /* further back in the stalking stance: the sheath slants more ([0.04, 0.02], [0.18, 0.03], [0.34, 0.04] upright) */, [[0.02, 0], [0.03, -0.02], [0.03, -0.03], [0.04, -0.03]],
      // the right side (columns 3 back right, 4 over the right arm): as the left, mirrored by the stance; no sheath to swing back over
      [[0.02, 0], [0.04, 0.02], [0.05, 0.03], [0.06, 0.03]], [[0, 0.1], [0.03, -0.06], [0.04, 0.03], [0.05, 0.03]]] },
  /** The hair's three bones (x, y, z): it stays on the back while the head turns and tilts. */
  hair: [[0.04, 0.05, -0.03], [0.03, 0.04, -0.03], [-0.02, 0.02, -0.02]],
  /** The skirt's front and back bone (x, y, z): the front goes with the free thigh. */
  // (the stalking stance: the front panel swings forward with the front thigh, the back one back with the rear leg, so no leg cuts the cloth; upright: [-0.1, 0, 0.03], [0.02, 0, -0.02])
  skirt: [[-0.5, 0, 0.06], [0.3, 0, -0.04]],
  /** The bow in the left hand: `at` off the palm point (the `bowGrip` bone's bind place). Base frame: the upper limb to the thumb's side, the bow's back along the arm, away from the wrist. */
  grip: { at: [0, 0, 0.015], turn: [-0.52, -0.26, 0.1] } as Hold,
  /** The blade in the right hand: `at` off the right palm point. Base frame: the blade out of the thumb's side, the knuckle bow along the arm, away from the wrist. */
  hand: { at: [0, 0, 0], turn: [0.3, 0, 0] } as Hold,
  /** The sheath at the left hip (on the hips): `at` the sheathed blade's grip. Base frame: the blade straight down, the knuckle bow or the edge to the front. */
  sheath: { rapier: { at: [0.165, 1.0, 0.035], turn: [-0.66, 0.1, 0.1] /* -0.8 in the upright stance: the hips lean now */ } as Hold, knife: { at: [0.16, 1.02, 0.06], turn: [-0.45, 0.3, 0.12] } as Hold },
  /** The quiver on the right shoulder blade (on the chest): `at` its origin. Base frame: upright, flat on the back. */
  quiver: { at: [-0.115, 1.34, -0.135], turn: [0.1, 0, 0.22] } as Hold,
};
const S = RANGER_STANCE;

const BODY = HUMAN_BONES.length, CAPE = B.cape00, HAIR = B.hair0, SKIRT = B.skirtF;
/** The own bones' turns `standStance` wrote, 9 each from bone `BODY` on: what `pose.extra` hands out. */
const EXTRA = new Float64Array((RIG.n - BODY) * 9);
const TURN = new Float64Array(9);
const extra = (bone: number, o: Float64Array): void => { const k = (bone - BODY) * 9; for (let i = 0; i < 9; i++) o[i] = EXTRA[k + i]; };
function turned(bone: number, x: number, y: number, z: number): void { euler(x, y, z, TURN); EXTRA.set(TURN, (bone - BODY) * 9); }

/**
 * The standing stance, whole (every value of `pose` is written, `pose.extra` too): the weight on the right leg, the left foot forward
 * and turned out, hips and shoulders tilted against each other, the head a little turned, the cloth hung to it. `bow`: the left hand
 * holds the bow low; without it (no ranged weapon) the left arm hangs free.
 */
export function standStance(pose: HumanPose, bow = true): void {
  const at = RIG.bs.at, armL = bow ? S.bowArm : S.freeArm;
  pose.hips.set(S.hips); pose.spine.set(S.spine); pose.head.set(S.head);
  pose.arm.set(armL); pose.arm.set(S.armR, 7);
  pose.handOn.fill(0); pose.hand.fill(0); pose.elbowOut.fill(0); pose.legFree.fill(0); pose.leg.fill(0);
  for (let k = 0; k < 2; k++) {
    const f = k ? S.footR : S.footL, toe = (k ? B.toeR : B.toeL) * 3, q = k * 6;
    pose.foot[q] = at[toe] + f.x; pose.foot[q + 1] = 0; pose.foot[q + 2] = at[toe + 2] + f.z;
    pose.foot[q + 3] = f.yaw; pose.foot[q + 4] = f.pitch; pose.foot[q + 5] = f.toe;
    pose.kneeOut[k] = f.kneeOut;
  }
  // the cape's shoulder bone goes with the upper arm (it is hung for an arm `capeArm` under the bind pose's); under the elbow the cloth hangs
  const C = S.cape, cols = C.hang.length;
  for (let c = 0; c < cols; c++) for (let r = 0; r < 4; r++) {
    // columns 0 and the last lie over the left and the right arm; the right half turns the other way about z
    const arm = c === 0 ? armL : c === cols - 1 ? S.armR : null, side = c > cols / 2 ? -1 : 1;
    const h = C.hang[c][r], own = arm ? (r === 0 ? 1 : r === 1 ? -C.settle : 0) : 0;
    const raise = arm ? arm[0] + RANGER_BUILD.capeArm : 0, swing = arm ? arm[1] * C.swing : 0;
    turned(CAPE + c * 4 + r, h[0] - own * swing, 0, side * (h[1] + own * raise));
  }
  for (let i = 0; i < 3; i++) turned(HAIR + i, S.hair[i][0], S.hair[i][1], S.hair[i][2]);
  for (let i = 0; i < 2; i++) turned(SKIRT + i, S.skirt[i][0], S.skirt[i][1], S.skirt[i][2]);
  for (let i = GEAR_BASE; i < RIG.n; i++) turned(i, 0, 0, 0);
  pose.extra = extra;
}

// ---------------------------------------------------------------- gear
const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
/** The holds' base frames (column-major 3x3, builder frame, bind pose): the part's x, y and z. */
const BASE_GRIP = new Float64Array([COS, SIN, 0, 0, 0, 1, SIN, -COS, 0]), BASE_HAND = new Float64Array([COS, -SIN, 0, 0, 0, 1, -SIN, -COS, 0]);
const BASE_SHEATH = new Float64Array([-1, 0, 0, 0, -1, 0, 0, 0, 1]), BASE_QUIVER = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const ROT = new Float64Array(9), HELD = new Float64Array(16), BOW_M = new Float32Array(6 * 16);
const SLOT = GEAR_SLOT;
/** The left hand's palm point in the bind pose (builder units, on the `handL` bone): where the hold puts the bow's grip. */
export const PALM_L: V = [RIG.bs.at[B.bowGrip * 3], RIG.bs.at[B.bowGrip * 3 + 1], RIG.bs.at[B.bowGrip * 3 + 2]];

/** `HELD` = bone `bone`'s matrix x the hold's frame (`base` turned by `h.turn`, at `h.at` + (ax, ay, az)): the part's own frame in the model. */
function hold(bones: Float32Array, bone: number, base: Float64Array, h: Hold, ax: number, ay: number, az: number): void {
  euler(h.turn[0], h.turn[1], h.turn[2], TURN);
  mul3(base, 0, TURN, 0, ROT);
  const m = bone * 16, px = h.at[0] + ax, py = h.at[1] + ay, pz = h.at[2] + az;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) HELD[c * 4 + r] = bones[m + r] * ROT[c * 3] + bones[m + 4 + r] * ROT[c * 3 + 1] + bones[m + 8 + r] * ROT[c * 3 + 2];
  for (let r = 0; r < 3; r++) HELD[12 + r] = bones[m + r] * px + bones[m + 4 + r] * py + bones[m + 8 + r] * pz + bones[m + 12 + r];
  HELD[3] = HELD[7] = HELD[11] = 0; HELD[15] = 1;
}
/** Slot `slot`'s matrix = `HELD` x the matrix at `m[o..]` (or `HELD` alone when `m` is null). */
function put(bones: Float32Array, slot: number, m: Float32Array | null, o: number): void {
  const k = (GEAR_BASE + slot) * 16;
  if (!m) { bones.set(HELD, k); return; }
  for (let c = 0; c < 4; c++) for (let r = 0; r < 3; r++) bones[k + c * 4 + r] = HELD[r] * m[o + c * 4] + HELD[4 + r] * m[o + c * 4 + 1] + HELD[8 + r] * m[o + c * 4 + 2] + (c === 3 ? HELD[12 + r] : 0);
  bones[k + 3] = bones[k + 7] = bones[k + 11] = 0; bones[k + 15] = 1;
}

/**
 * Places the nine gear slot bones in `bones` (the matrices `placeHuman` just wrote for `rig`) from the hand, hip and chest bones, and
 * returns the `show` mask (`GEAR_BIT`): the held bow with its string and the quiver when `ranged` is not null, the nocked arrow while
 * `draw` is over 0, the blade and its own sheath always. `draw` 0 to 1 bends the bow and pulls the string (`bowBones`). The blade lies
 * in its sheath, or in the right hand when `inHand`. With no ranged weapon the bow's six slots are left as they are (nothing shows them).
 */
export function placeGear(rig: HumanRig, bones: Float32Array, o: { ranged: 'bow' | 'longbow' | null; blade: 'rapier' | 'knife'; draw: number; inHand: boolean }): number {
  const at = rig.bs.at, palm = rig.B.bowGrip * 3;
  let show = GEAR_BIT[o.blade] | (o.blade === 'rapier' ? GEAR_BIT.rapierSheath : GEAR_BIT.knifeSheath);
  if (o.ranged) {
    const draw = Math.min(1, Math.max(0, o.draw));
    bowBones(o.ranged, draw, BOW_M);
    hold(bones, rig.B.handL, BASE_GRIP, S.grip, at[palm], at[palm + 1], at[palm + 2]);
    for (let s = 0; s <= SLOT.arrow; s++) put(bones, s, BOW_M, s * 16);
    show |= GEAR_BIT[o.ranged] | GEAR_BIT.string | GEAR_BIT.quiver | (draw > 0 ? GEAR_BIT.arrow : 0);
  }
  hold(bones, rig.B.hips, BASE_SHEATH, S.sheath[o.blade], 0, 0, 0);
  put(bones, SLOT.sheath, null, 0);
  // the right palm point: the left one's mirror
  if (o.inHand) hold(bones, rig.B.handR, BASE_HAND, S.hand, -at[palm], at[palm + 1], at[palm + 2]);
  put(bones, SLOT.blade, null, 0);
  hold(bones, rig.B.chest, BASE_QUIVER, S.quiver, 0, 0, 0);
  put(bones, SLOT.quiver, null, 0);
  return show;
}
