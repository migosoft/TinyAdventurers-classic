// The Paladin's poses (#493): so far its standing stance and where its gear sits: the sword in the right hand, the scabbard at the left
// hip, the kite shield hanging low on the left arm. Every number of the look is in `PALADIN_STANCE`.
// Pure, allocates nothing per call; the scratch is this module's (as `ranger/pose.ts`'s).
//
// Frames and signs are the human skeleton's (../human/skeleton.ts): builder units, left +x, up +y, front +z; a turn + to the figure's
// right, a lean + forward, a roll + to its right. Of the plate and cloth bones the stance turns only the elbow guards, the tassets and the
// tabard (`pose.extra`); the rest follow their parents until the style task.
import { ANIM } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { about, euler, mul3 } from '../skin/bones';
import type { V } from '../skin/sdf';
import { clothStep } from '../human/chains';
import { HUMAN_MOTION, humanMotion, newHumanMem, type HumanMem, type HumanMoved } from '../human/motion';
import { HUMAN, HUMAN_BONES, newHumanPose, placeHuman, type HumanPose, type HumanRig } from '../human/skeleton';
import type { HumanStyle } from '../human/style';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT, SHEATH_OF, type BladeKey } from '../gear/table';
import { B, GEAR_BASE, PALADIN_UNIT, RIG } from './body';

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

// ---------------------------------------------------------------- motion
/** The Paladin's way of moving: heavy. A wide track, a short heavy stride, little on the toes, the trunk turning little from the legs, a weight shifted rarely. (Placeholders until the look task, #493.) */
export const PALADIN_STYLE: HumanStyle = { stride: 3.3, track: 0.13, bounce: 0.03, sway: 0.045, upright: 0.45, shiftEvery: [7, 14], settle: 1.6, twist: 0.35, toes: 0.4, breath: 0.022, armSwing: 0.35 };

/**
 * The Paladin's own motion numbers (placeholders; the look task tunes them). `plates`: the share of the upper arm's raise its pauldron
 * takes, of an elbow's and a knee's bend its guard takes (`joint`), and of its thigh's forward swing a tasset takes. `cloth`: the chains'
 * rates root to tip (1/s) for the tabard (3 rows), the rear panels (4) and the plume (2); `bend` the share of its link's swing each row
 * turns by; `damping`, `drag` (rad per unit/s it trails the way it goes), `turn` (rad per rad/s it lags a turn), `wind` [rad, rad/s] the idle
 * sway, `flutter` (rad with the steps), `jolt` (rad at a blow), `floor` (rad, tabard and rear panels: no link swings further forward); the
 * tabard is kept `by` of its thigh's forward swing in front of it, a rear panel `by` of the swing back behind it.
 * `walkArms`: the arms going (the shield arm: a little forward and up; the sword arm trailing low), `keep` the share of the runner's
 * swing each keeps. `hurt`: the shield arm's `shieldUp` (elbow) and `shieldSwing` (forward) rad at a blow from the front or the left.
 */
export const PALADIN_MOTION = {
  plates: { pauldron: 0.5, joint: 0.5, tasset: 0.6 },
  cloth: { tabard: [13, 10, 8], rear: [13, 10, 8, 6.5], plume: [16, 12], bendTabard: [0.5, 0.4, 0.3], bendRear: [0.2, 0.3, 0.4, 0.45], bendPlume: [0.4, 0.5],
    damping: 0.55, drag: 0.06, turn: 0.05, wind: [0.025, 1.1], flutter: 0.06, jolt: 0.25, floor: [-0.3, -0.05], by: 0.9 },
  walkArms: { shield: [-0.25, 0.25, 0.35, 0.9, 0, 0, 0.9], sword: [-0.3, -0.2, -0.1, 0.45, 0.1, -0.3, 0.9], keep: [0.4, 0.6] },
  hurt: { shieldUp: 0.4, shieldSwing: 0.15 },
} as const;
const M = PALADIN_MOTION, TAU = 2 * Math.PI;

/** What the Paladin's acts keep (stage 2, #493: the strike, smite, judgement, cast and ritual fill it in). */
export interface PaladinActs { lastAnim: number }
export const newPaladinActs = (): PaladinActs => ({ lastAnim: ANIM.Idle });

/** What one Paladin's motion keeps between frames: the shared motion's memory, the pose shown, the chains ([yaw, pitch] per link, and their speeds), and the thighs' forward swing and knees' bend of the last frame (rad). */
export interface PaladinMotion { human: HumanMem; pose: HumanPose; act: PaladinActs; tabard: Float32Array[]; tabardV: Float32Array[]; panels: Float32Array[]; panelsV: Float32Array[]; plume: Float32Array[]; plumeV: Float32Array[]; thigh: Float64Array; knee: Float64Array }
export function newPaladinMotion(): PaladinMotion {
  const arrays = (n: number, len: number): Float32Array[] => Array.from({ length: n }, () => new Float32Array(len));
  return { human: newHumanMem(PALADIN_UNIT), pose: newHumanPose(), act: newPaladinActs(), tabard: arrays(2, 6), tabardV: arrays(2, 6), panels: arrays(3, 8), panelsV: arrays(3, 8), plume: arrays(3, 4), plumeV: arrays(3, 4), thigh: new Float64Array(2), knee: new Float64Array(2) };
}

const TURN_Z = new Float64Array(9);
function turned(bone: number, x: number, y: number, z: number): void { euler(x, y, z, TURN_Z); EXTRA.set(TURN_Z, (bone - BODY) * 9); }
const RIDE = { elbow: [B.elbowL, B.elbowR], knee: [B.kneeL, B.kneeR], tasset: [B.tassetL, B.tassetR], pauldron: [B.pauldronL, B.pauldronR] };

/**
 * The plates that ride the limbs of `pose` (its stance is `stance`): the pauldron turns by `plates.pauldron` of the upper arm's raise
 * from the stance's, the elbow guard by `plates.joint` of the elbow's bend, the knee guard by `plates.joint` of the knee's `bend[k]`, the
 * tasset swings forward by its stance's and `plates.tasset` of the thigh's forward swing `thigh[k]` (rad). Written into `pose.extra`'s table.
 */
export function ridePlates(pose: HumanPose, stance: HumanPose, thigh: ArrayLike<number>, bend: ArrayLike<number>): void {
  const P = M.plates;
  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1;
    turned(RIDE.pauldron[k], 0, 0, side * P.pauldron * (pose.arm[k * 7] - stance.arm[k * 7]));
    about(-COS, k ? SIN : -SIN, 0, pose.arm[k * 7 + 3] * P.joint, TURN);
    EXTRA.set(TURN, (RIDE.elbow[k] - BODY) * 9);
    turned(RIDE.knee[k], P.joint * bend[k], 0, 0);
    turned(RIDE.tasset[k], -(S.plates.tasset[k] + P.tasset * Math.max(0, thigh[k])), 0, 0);
  }
}

const STANCE = newHumanPose(), AIR = { wind: 0, drag: 0, ahead: 0, aside: 0, damping: M.cloth.damping as number, floor: undefined as number | undefined, most: 1.2 };
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
/**
 * One Paladin's frame: the stance, the shared motion on it (`humanMotion` with `PALADIN_STYLE`), the arms going or guarding, the plates
 * riding the limbs and the cloth's chains, then the bones into `bones` (`placeHuman`; the gear's slots are `placeGear`'s). Frozen or
 * Petrified, the pose, the plates and every chain hold. `shield`: the left arm carries the shield. Returns the shared motion's result.
 */
export function paladinPose(s: BuiltIn, dt: number, m: PaladinMotion, shield: boolean, bones: Float32Array): HumanMoved {
  const first = !m.human.started, pose = m.pose;
  standStance(STANCE, shield);
  const mv = humanMotion(s, dt, m.human, PALADIN_STYLE, RIG, STANCE, pose);
  if (!mv.held) {
    const a = pose.arm, W = M.walkArms, feet = (1 - mv.loose) * mv.gait;
    // the arms go with the gait: the shield forward and up, the sword trailing low, both swinging less than a runner's
    const sw = Math.cos(TAU * mv.phase + 0.3) * feet * (0.5 + 0.5 * Math.min(1, mv.speed / HUMAN_MOTION.pace));
    if (shield) {
      for (let i = 0; i < 7; i++) a[i] += feet * (W.shield[i] - HUMAN_MOTION.arm[i]);
      a[1] += PALADIN_STYLE.armSwing * sw * (1 - W.keep[0]); a[3] += HUMAN_MOTION.elbow * sw * (1 - W.keep[0]);
      // a blow from the front or the left: the shield comes up (a blow's `hurtAhead` is the way it travelled, so from the front it is negative)
      const up = mv.hurt * clamp01(Math.max(-mv.hurtAhead, mv.hurtAside));
      a[3] += M.hurt.shieldUp * up; a[1] += M.hurt.shieldSwing * up;
    }
    for (let i = 0; i < 7; i++) a[7 + i] += feet * (W.sword[i] - HUMAN_MOTION.arm[i]);
    a[8] -= PALADIN_STYLE.armSwing * sw * (1 - W.keep[1]); a[10] -= HUMAN_MOTION.elbow * sw * (1 - W.keep[1]);
    // the legs of this frame (the cloth and the plates ride them): the thighs' forward swing and the knees' bend
    pose.extra = extra;
    placeHuman(RIG, pose, bones);
    const wp = RIG.bs.wp;
    for (let k = 0; k < 2; k++) {
      const th = (k ? B.thighR : B.thighL) * 3, sh = (k ? B.shinR : B.shinL) * 3, ft = (k ? B.footR : B.footL) * 3;
      const up = Math.atan2(wp[sh + 2] - wp[th + 2], wp[th + 1] - wp[sh + 1]), down = Math.atan2(wp[ft + 2] - wp[sh + 2], wp[sh + 1] - wp[ft + 1]);
      m.thigh[k] = up + pose.hips[4]; m.knee[k] = Math.max(0, up - down);
    }
    chains(mv, m, first ? 1 : dt);
  }
  ridePlates(pose, STANCE, m.thigh, m.knee);
  rideCloth(m);
  pose.extra = extra;
  placeHuman(RIG, pose, bones);
  return mv;
}

/** How far in front of its thigh the cloth is kept (rad) for a thigh swung `fwd` forward (0: none). */
const pushOf = (fwd: number): number => (fwd > 0 ? M.cloth.by * fwd : 0);

/** The chains' steps: the cloth trails the way the body goes and a turn, flutters with the steps, sways standing and is thrown by a blow. */
function chains(mv: HumanMoved, m: PaladinMotion, cdt: number): void {
  const C = M.cloth, t = m.human.t, g = mv.gait;
  const jy = C.jolt * mv.hurt * mv.hurtAside - C.turn * mv.turn, jp = C.jolt * mv.hurt * mv.hurtAhead;
  AIR.drag = C.drag; AIR.ahead = mv.ahead; AIR.aside = mv.aside; AIR.most = 1.2;
  // the tabard: a thigh coming forward pushes its column forward
  AIR.floor = C.floor[0];
  for (let k = 0; k < 2; k++) {
    AIR.wind = C.wind[0] * Math.sin(t * C.wind[1] + k * 1.3);
    const pushed = Math.max(0, pushOf(m.thigh[k]) - S.tabard[k][0]);
    clothStep(m.tabard[k], m.tabardV[k], jy, jp - pushed + C.flutter * g * Math.sin(2 * TAU * mv.phase + k * 0.9), C.tabard, cdt, AIR);
  }
  // the rear panels (left, middle, right): a thigh going back pushes its panel back
  AIR.floor = C.floor[1];
  for (let c = 0; c < 3; c++) {
    AIR.wind = C.wind[0] * Math.sin(t * C.wind[1] + 2.6 + c * 1.3);
    clothStep(m.panels[c], m.panelsV[c], jy, jp + pushedBack(m, c) + C.flutter * g * Math.sin(2 * TAU * mv.phase + 1.8 + c * 0.9), C.rear, cdt, AIR);
  }
  // the plume is free
  AIR.floor = undefined;
  for (let c = 0; c < 3; c++) {
    AIR.wind = C.wind[0] * 1.5 * Math.sin(t * C.wind[1] + 4 + c * 1.3);
    clothStep(m.plume[c], m.plumeV[c], jy, jp * 0.6 + C.flutter * g * Math.sin(2 * TAU * mv.phase + 3 + c * 0.9), C.plume, cdt, AIR);
  }
}
/** How far back (rad) rear panel `c` (0 left, 1 middle, 2 right) is kept behind the thigh going back (the middle one: the further of the two). */
function pushedBack(m: PaladinMotion, c: number): number {
  const L = Math.max(0, -m.thigh[0]), R = Math.max(0, -m.thigh[1]);
  return M.cloth.by * (c === 0 ? L : c === 2 ? R : Math.max(L, R));
}

/** The cloth's bones from the chains: each row turns by its share of its link's swing on top of the tabard's rest; no tabard row lies behind its thigh's front, no rear row in front of the thigh's back. */
function rideCloth(m: PaladinMotion): void {
  const C = M.cloth;
  for (let k = 0; k < 2; k++) {
    const l = m.tabard[k], keep = pushOf(m.thigh[k]);
    let front = 0;
    for (let r = 0; r < 3; r++) {
      let x = -S.tabard[k][r] + C.bendTabard[r] * l[r * 2 + 1];
      front -= x;
      if (front < keep) { x -= keep - front; front = keep; }
      turned(TABARD_BONE[k][r], x, 0, C.bendTabard[r] * l[r * 2]);
    }
  }
  for (let c = 0; c < 3; c++) {
    const l = m.panels[c], keep = pushedBack(m, c);
    let back = 0;
    for (let r = 0; r < 4; r++) {
      let x = C.bendRear[r] * l[r * 2 + 1];
      back += x;
      if (back < keep) { x += keep - back; back = keep; }
      turned(REAR_BONE[c][r], x, 0, C.bendRear[r] * l[r * 2]);
    }
  }
  for (let c = 0; c < 3; c++) for (let r = 0; r < 2; r++) turned(PLUME_BONE[c][r], C.bendPlume[r] * m.plume[c][r * 2 + 1], 0, C.bendPlume[r] * m.plume[c][r * 2]);
}
const REAR_BONE = [0, 1, 2].map((c) => [0, 1, 2, 3].map((r) => B[`rear${c}${r}`]));
const PLUME_BONE = [0, 1, 2].map((c) => [0, 1].map((r) => B[`plume${c}${r}`]));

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
