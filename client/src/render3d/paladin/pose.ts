// The Paladin's poses (#493): so far its standing stance and where its gear sits: the sword in the right hand, the scabbard at the left
// hip, the kite shield hanging low on the left arm. Every number of the look is in `PALADIN_STANCE`.
// Pure, allocates nothing per call; the scratch is this module's (as `ranger/pose.ts`'s).
//
// Frames and signs are the human skeleton's (../human/skeleton.ts): builder units, left +x, up +y, front +z; a turn + to the figure's
// right, a lean + forward, a roll + to its right. Of the plate and cloth bones the stance turns only the elbow guards, the tassets and the
// tabard (`pose.extra`); the rest follow their parents until the style task.
import { about, euler, mul3 } from '../skin/bones';
import type { V } from '../skin/sdf';
import { HUMAN, HUMAN_BONES, type HumanPose, type HumanRig } from '../human/skeleton';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT, SHEATH_OF, type BladeKey } from '../gear/table';
import { B, GEAR_BASE, RIG } from './body';

/** Where a gear part's own frame sits on its bone in the bind pose: `at` a point (builder units), `turn` about the part's own axes (x, y, z; `euler`'s order) on top of the hold's base frame. */
interface Hold { at: V; turn: V }

/**
 * Every number of the standing stance and of the gear's places: a heavy stand, the knees soft, the weight on the right leg, the left foot
 * forward and turned out, the trunk a little into the step with the head held level and turned to the shield's side. The shield hangs low
 * on the nearly straight left arm, its point by the knee, its face out and a third toward the front; the sword low in the right hand,
 * point down, out and ahead, its flat between front and side so it shows from both.
 */
export const PALADIN_STANCE = {
  /** The hips off their bind place (x: over the standing leg; y: down; z), then yaw, lean, roll. */
  hips: [-0.04, -0.035, 0, 0.12, 0.03, -0.04],
  /** Spine, chest, neck: (turn, lean, roll) each on top of the bone below. */
  spine: [-0.04, 0.05, 0.04, -0.05, 0.03, 0.03, 0, -0.06, 0],
  /** The head: turn, nod, tilt. */
  head: [-0.18, -0.04, -0.02],
  /** The feet: the ball's place off its bind place (x, z), the foot's yaw, pitch, toe and the knee's turn out. */
  footL: { x: 0.09, z: 0.16, yaw: -0.42, pitch: 0, toe: 0, kneeOut: -0.1 },
  footR: { x: -0.06, z: -0.05, yaw: 0.22, pitch: 0, toe: 0, kneeOut: -0.08 },
  /** The arms by angles: raise, swing, twist, elbow, wristBend, wristTwist, curl. The left arm with the shield, the left arm free (no shield), the right arm. */
  armShield: [-0.18, -0.1, 0.35, 0.35, 0, 0, 0.9],
  armFree: [-0.32, 0, 0.15, 0.22, 0.08, 0.2, 0.45],
  armR: [-0.3, -0.14, -0.1, 0.6, 0.1, -0.3, 0.9],
  /** The plates that ride a joint: the share of the elbow's bend its guard takes, and each tasset's swing forward with its thigh (rad; left, right). */
  plates: { elbow: 0.5, tasset: [0.2, 0.05] },
  /** The tabard's two columns (left, right) lie over the thighs: each row's swing forward on top of the row above (rad). */
  tabard: [[0.25, 0, -0.15], [0.06, 0, 0]],
  /** The sword in the right hand: `at` off the right palm point. Base frame: the blade straight down, its flat to the sides. (The two holds' turns were solved for the stance's arms: change an arm and the gear turns with it.) */
  hand: { at: [0, 0, 0], turn: [-0.69, -1.162, -0.323] } as Hold,
  /** The scabbard at the left hip (on the hips): `at` its mouth. Base frame: straight down, the opening up. */
  sheath: { at: [0.24, 1.04, 0], turn: [-0.45, 0, 0.1] } as Hold,
  /** The shield on the left forearm: `at` its strap off the shield bone's bind place (down the forearm to the wrist, so the shield hangs to the knee). Base frame: the forearm level across the body, the face outward; the turn stands it upright on the hanging arm. */
  shield: { at: [0.063, -0.09, 0], turn: [-0.125, 0.306, -1.504] } as Hold,
  /** The shield slung on the back (in deep water; on the chest). */
  slung: { at: [0, 1.2, -0.17], turn: [0, 0, 0] } as Hold,
};
const S = PALADIN_STANCE;

/**
 * The standing stance, whole (every value of `pose` is written, `pose.extra` too): the weight on the right leg, the left foot forward and
 * turned out, the head a little turned. `shield`: the left arm carries the shield; without it the left arm hangs free.
 */
export function standStance(pose: HumanPose, shield = true): void {
  const at = RIG.bs.at;
  pose.hips.set(S.hips); pose.spine.set(S.spine); pose.head.set(S.head);
  pose.arm.set(shield ? S.armShield : S.armFree); pose.arm.set(S.armR, 7);
  pose.handOn.fill(0); pose.hand.fill(0); pose.elbowOut.fill(0); pose.legFree.fill(0); pose.leg.fill(0);
  for (let k = 0; k < 2; k++) {
    const f = k ? S.footR : S.footL, toe = (k ? B.toeR : B.toeL) * 3, q = k * 6;
    pose.foot[q] = at[toe] + f.x; pose.foot[q + 1] = 0; pose.foot[q + 2] = at[toe + 2] + f.z;
    pose.foot[q + 3] = f.yaw; pose.foot[q + 4] = f.pitch; pose.foot[q + 5] = f.toe;
    pose.kneeOut[k] = f.kneeOut;
    // the elbow guard takes a share of the forearm's own turn (`arm` in ../human/skeleton.ts), the tasset swings on its hinge
    about(-COS, k ? SIN : -SIN, 0, pose.arm[k * 7 + 3] * S.plates.elbow, TURN);
    EXTRA.set(TURN, ((k ? B.elbowR : B.elbowL) - BODY) * 9);
    euler(-S.plates.tasset[k], 0, 0, TURN);
    EXTRA.set(TURN, ((k ? B.tassetR : B.tassetL) - BODY) * 9);
    for (let r = 0; r < 3; r++) { euler(-S.tabard[k][r], 0, 0, TURN); EXTRA.set(TURN, (TABARD_BONE[k][r] - BODY) * 9); }
  }
  pose.extra = extra;
}
/** The tabard's bone numbers by column and row, looked up once (no string built per frame). */
const TABARD_BONE = [0, 1].map((k) => [0, 1, 2].map((r) => B[`tabard${k}${r}`]));
const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut), BODY = HUMAN_BONES.length;
/** The own bones' local turns `standStance` wrote, 9 each from bone `BODY` on (the identity but for the plates): what `pose.extra` hands out. */
const EXTRA = new Float64Array((RIG.n - BODY) * 9);
for (let i = 0; i < EXTRA.length; i += 9) EXTRA[i] = EXTRA[i + 4] = EXTRA[i + 8] = 1;
const extra = (bone: number, o: Float64Array): void => { const k = (bone - BODY) * 9; for (let i = 0; i < 9; i++) o[i] = EXTRA[k + i]; };

// ---------------------------------------------------------------- gear
/** The holds' base frames (column-major 3x3, builder frame, bind pose): the part's x, y and z. */
const BASE_DOWN = new Float64Array([-1, 0, 0, 0, -1, 0, 0, 0, 1]);
/** The shield: its x runs from the hand to the elbow (back), its y up, its face (z) out to the left. */
const BASE_SHIELD = new Float64Array([0, 1, 0, 0, 0, 1, 1, 0, 0]);
const BASE_BACK = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
const TURN = new Float64Array(9), ROT = new Float64Array(9), HELD = new Float64Array(16);
const SLOT = GEAR_SLOT;
/** The right palm point in the bind pose (the sword's grip): the `blade` slot's bind place. */
export const PALM_R: V = [RIG.bs.at[B.blade * 3], RIG.bs.at[B.blade * 3 + 1], RIG.bs.at[B.blade * 3 + 2]];

/** `HELD` = bone `bone`'s matrix x the hold's frame (`base` turned by `h.turn`, at `h.at` + (ax, ay, az)): the part's own frame in the model. */
function hold(bones: Float32Array, bone: number, base: Float64Array, h: Hold, ax: number, ay: number, az: number): void {
  euler(h.turn[0], h.turn[1], h.turn[2], TURN);
  mul3(base, 0, TURN, 0, ROT);
  const m = bone * 16, px = h.at[0] + ax, py = h.at[1] + ay, pz = h.at[2] + az;
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) HELD[c * 4 + r] = bones[m + r] * ROT[c * 3] + bones[m + 4 + r] * ROT[c * 3 + 1] + bones[m + 8 + r] * ROT[c * 3 + 2];
  for (let r = 0; r < 3; r++) HELD[12 + r] = bones[m + r] * px + bones[m + 4 + r] * py + bones[m + 8 + r] * pz + bones[m + 12 + r];
  HELD[3] = HELD[7] = HELD[11] = 0; HELD[15] = 1;
}
const put = (bones: Float32Array, slot: number): void => { bones.set(HELD, (GEAR_BASE + slot) * 16); };
const follow = (bones: Float32Array, slot: number, bone: number): void => { bones.copyWithin((GEAR_BASE + slot) * 16, bone * 16, bone * 16 + 16); };

/**
 * Places the ten gear slot bones in `bones` (the matrices `placeHuman` just wrote for `rig`) and returns the `show` mask (`GEAR_BIT`):
 * the blade in the right hand, the scabbard at the left hip (it hangs empty), the shield on the left forearm when `shield` is not
 * null. `onBack`: the shield is slung on the back. A Paladin shows no bow, string, arrow or quiver: their slots ride the hips.
 */
export function placeGear(rig: HumanRig, bones: Float32Array, o: { blade: BladeKey; shield: 'kiteShield' | null; onBack: boolean }): number {
  hold(bones, rig.B.hips, BASE_DOWN, S.sheath, 0, 0, 0);
  put(bones, SLOT.sheath);
  hold(bones, rig.B.handR, BASE_DOWN, S.hand, PALM_R[0], PALM_R[1], PALM_R[2]);
  put(bones, SLOT.blade);
  if (o.shield && o.onBack) hold(bones, rig.B.chest, BASE_BACK, S.slung, 0, 0, 0);
  else hold(bones, rig.B.foreArmL, BASE_SHIELD, S.shield, rig.bs.at[rig.B.shield * 3], rig.bs.at[rig.B.shield * 3 + 1], rig.bs.at[rig.B.shield * 3 + 2]);
  put(bones, SLOT.shield);
  for (let s = 0; s <= SLOT.arrow; s++) follow(bones, s, rig.B.hips);
  follow(bones, SLOT.quiver, rig.B.chest);
  return GEAR_BIT[o.blade] | GEAR_BIT[SHEATH_OF[o.blade]] | (o.shield ? GEAR_BIT.kiteShield : 0);
}
