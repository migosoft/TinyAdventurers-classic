// The Paladin's poses (#493): so far its standing stance and where its gear sits: the sword in the right hand, the scabbard at the left
// hip, the kite shield hanging low on the left arm. Every number of the look is in `PALADIN_STANCE`.
// Pure, allocates nothing per call; the scratch is this module's (as `ranger/pose.ts`'s).
//
// Frames and signs are the human skeleton's (../human/skeleton.ts): builder units, left +x, up +y, front +z; a turn + to the figure's
// right, a lean + forward, a roll + to its right. Of the plate and cloth bones the stance turns only the elbow guards, the tassets and the
// tabard (`pose.extra`); the rest follow their parents until the style task.
import type { BuiltIn } from '../built';
import { about, euler, mul3 } from '../skin/bones';
import { CHAIN } from '../skin/chain';
import type { V } from '../skin/sdf';
import { clothStep } from '../human/chains';
import { HUMAN_MOTION, HUMAN_ROW, humanMotion, newHumanMem, type HumanMem, type HumanMoved } from '../human/motion';
import { HUMAN, HUMAN_BONES, newHumanPose, placeHuman, type HumanPose, type HumanRig } from '../human/skeleton';
import type { HumanStyle } from '../human/style';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT, SHEATH_OF, type BladeKey } from '../gear/table';
import { SHIELD } from '../gear/shapes';
import { PALADIN_ACT, actArms, actBody, actShield, armAngles, newPaladinActs, type PaladinActs } from './acts';
import { B, GEAR_BASE, PALADIN_BUILD, PALADIN_UNIT, RIG } from './body';

/** Where a gear part's own frame sits on its bone in the bind pose: `at` a point (builder units), `turn` about the part's own axes (x, y, z; `euler`'s order) on top of the hold's base frame. */
interface Hold { at: V; turn: V }

/**
 * A sword's turn in a closed fist (on the base frame "blade straight down", as `euler`'s angles): the blade leaves the fist on the thumb's
 * side along the fist's grip line, `turn` rad off square to the hand (`PALADIN_BUILD.fist.turn` for the right fist, 0 for the left), a
 * flat on the palm, the cross-guard along the hand. For the right hand's bind frame; the left one's is its mirror.
 */
export function fistTurn(turn: number): V {
  const s = Math.sin(HUMAN.armOut), c = Math.cos(HUMAN.armOut), cd = Math.cos(turn), sd = Math.sin(turn);
  // the part's x (the palm's way), y (the blade) and z in the builder frame; then the base frame (diag -1, -1, 1) taken off and `euler`'s matrix read back
  const x1 = -s, y1 = -c * sd, z0 = -s * cd, z1 = -c * cd, z2 = -sd;
  return [Math.asin(z1), Math.atan2(-z0, z2), Math.atan2(-x1, -y1)];
}

/**
 * Every number of the standing stance and of the gear's places: a heavy stand, the knees soft, the weight on the right leg, the left foot
 * forward and turned out, the trunk a little into the step with the head held level and turned to the shield's side. The shield hangs low
 * on the nearly straight left arm, its point by the knee, its face out and a third toward the front; the sword low in the right fist
 * beside the hip, the arm nearly straight and a little back, the point down, ahead and out.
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
  armR: [-0.25, -0.3, -0.1, 0.12, 0, -0.35, 0.9],
  /** The plates that ride a joint: the share of the elbow's bend its guard takes, and each tasset's swing forward with its thigh (rad; left, right). */
  plates: { elbow: 0.5, tasset: [0.2, 0.05] },
  /** The tabard's two columns (left, right) lie over the thighs: each row's swing forward on top of the row above (rad). */
  tabard: [[0.25, 0, -0.15], [0.06, 0, 0]],
  /** The sword in the right fist: `at` off the fist's grip point (`PALM_R`), `turn` the fist's grip line (`fistTurn`), so the grip runs through the closed fingers. Base frame: the blade straight down, its flat to the sides. (The shield's hold was solved for the stance's arm: change that arm and the shield turns with it.) */
  hand: { at: [0, 0, 0], turn: fistTurn(PALADIN_BUILD.fist.turn) } as Hold,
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
  // the table is shared with `paladinPose`'s last frame: start from the identity, so the knee, pauldron, rear and plume entries are the stance's too
  for (let i = 0; i < EXTRA.length; i += 9) { EXTRA.fill(0, i, i + 9); EXTRA[i] = EXTRA[i + 4] = EXTRA[i + 8] = 1; }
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
/** The Paladin's way of moving: heavy and grounded. A wide track, a long slow stride that drops its weight on a flat foot, the hips rolling over the standing leg and the shoulders against them, an upright trunk that turns little from the legs (plate), a weight shifted rarely and slowly. (The look task's numbers, #493.) */
export const PALADIN_STYLE: HumanStyle = { stride: 3.5, track: 0.2, bounce: 0.04, sway: 0.06, upright: 0.7, shiftEvery: [9, 17], settle: 1.1, twist: 0.3, toes: 0.3, breath: 0.016, armSwing: 0.3 };

/**
 * The Paladin's own motion numbers (the look task's, #493). `plates`: the share of the upper arm's raise its pauldron
 * takes, of an elbow's and a knee's bend its guard takes (`joint`), and of its thigh's forward swing a tasset takes. `cloth`: the chains'
 * rates root to tip (1/s) for the tabard (3 rows), the rear panels (4) and the plume (2); `bend` the share of its link's swing each row
 * turns by (the tabard's and the rear panels': sideways only; forward and back a row lies where its link is); `damping`, `drag` (rad per
 * unit/s the rear panels and the plume trail the way it goes; a rear panel's row by its `trail` share of it, the hem most, so the panel
 * streams in a curve), `press` (the same for the tabard, which the air presses on the legs), `turn`
 * (rad per rad/s it lags a turn), `wind` [rad, rad/s] the idle sway, `flutter` (rad with the steps), `jolt` (rad at a blow), `floor` (rad:
 * the tabard hangs no further back than this, a rear panel no further forward; the legs are there); a thigh pushes its tabard column `by`
 * of its forward swing forward and its rear panel `by` of its swing back beyond `gap` (rad: the panel hangs that far behind the thigh),
 * a rear row by its `fall` share of that (below the thigh the panel hangs off it), and the other side's cloth goes `with` of a push along.
 * The cloth's phases and the like (1/s, rad, or a factor): `windStep` the idle sway's phase between neighbouring chains, `windRear` and
 * `windPlume` its offset for the rear panels and the plume, `plumeWind` the plume's share more of the sway, `plumeJolt` its share of a
 * blow's jolt, `flutterStep` the flutter's phase between neighbours, `flutterRear` and `flutterPlume` its offset for them, `most` the
 * chains' largest swing of a link (rad).
 * `walkArms`: the arms going (the shield arm: a little forward and up; the sword arm trailing low), `keep` the share of the runner's
 * swing each keeps, `phase` (rad) the arms' lag behind the legs' cycle, `base` the swing's share at a standstill (the rest comes with the speed). `hurt`: the trunk and the hips give `give` of the shared jolt's way, into it at `jerk` 1/s and back at `recover` 1/s (plate: less far,
 * more slowly); the shield arm's `shieldUp` (elbow) and `shieldSwing` (forward) rad at a blow from the front or the left, lowered as slowly.
 * `breath`: `shoulders` rad the upper arms (and by their share the pauldrons) rise with a breath while it stands.
 */
export const PALADIN_MOTION = {
  plates: { pauldron: 0.5, joint: 0.5, tasset: 0.6 },
  cloth: { tabard: [13, 10, 8], rear: [13, 10, 8, 6.5], plume: [16, 12], bendTabard: [0.5, 0.4, 0.3], bendRear: [0.2, 0.3, 0.4, 0.45], bendPlume: [0.4, 0.5],
    damping: 0.55, drag: 0.05, press: 0.02, trail: [0.2, 0.7, 1.2, 1.7], turn: 0.05, wind: [0.025, 1.1], flutter: 0.06, jolt: 0.25, floor: -0.05, by: 0.9, with: 0.35, gap: 0.15, fall: [1, 0.9, 0.65, 0.4],
    windStep: 1.3, windRear: 2.6, windPlume: 4, plumeWind: 1.5, plumeJolt: 0.6, flutterStep: 0.9, flutterRear: 1.8, flutterPlume: 3, most: 1.2 },
  walkArms: { shield: [-0.25, 0.25, 0.35, 0.9, 0, 0, 0.9], sword: [-0.18, -0.4, -0.1, 0.2, 0, -0.35, 0.9], keep: [0.4, 0.6], phase: 0.3, base: 0.5 },
  hurt: { give: 0.6, jerk: 25, recover: 3, shieldUp: 0.7, shieldSwing: 0.3 },
  breath: { shoulders: 0.03 },
  /**
   * Off its feet (stage 4), the cloth. In the water (`wet`): the tabard drifts `tabard` rad off the legs, the rear panels `rear` rad
   * off the back of them and the plume lifts `plume` rad, each `swell` rad more and less at `swellRate` rad/s (neighbours `swellStep`
   * rad apart); the idle sway is `wave` times wider and the free cloth drags `drag` times more.
   * In a fall (`fall`): the air from below streams the tabard `tabard` rad up before the chest, the rear panels `rear` rad up behind
   * the back and the plume `plume` rad up off the helmet, each flapping `flap` rad at `flapRate` rad/s (neighbours `flapStep` rad
   * apart); a chain may then bend as far as `most` rad.
   */
  off: {
    /**
     * The stroke in plate is laboured: the body lies `sink` units lower (treading, going) and `lean` rad less level (the legs hang),
     * each arm (shield, sword) reaches `reach` of its swing less far and stays `elbow` rad more bent, the cycle runs `slow` of its rate
     * slower. `grip`: the curl of a fist that holds on to its gear off its feet.
     */
    swim: { sink: [0.07, 0.2], lean: 0.3, reach: [0.3, 0.16], elbow: [0.55, 0.3], slow: 0.25, grip: 0.9 },
    wet: { tabard: 0.3, rear: 0.25, plume: 0.5, swell: 0.14, swellRate: 1.7, swellStep: 0.8, wave: 3, drag: 1.5 },
    fall: { tabard: 1.9, rear: 2.4, plume: 2.2, flap: 0.3, flapRate: 14, flapStep: 1.9, most: 3 },
    /**
     * Lying (a fallen hero), in place of the shared row's pose: flat on its back in its plate, a little askew, the head rolled to the
     * side, the sword arm flung out with the hand open, the shield arm out and bent, the right knee a little up. `hips` (x, the hip
     * joint's height over the floor, z, yaw, lean, roll), then `spine`, `head`, the arms, `leg` (left, right) and `foot` (yaw, pitch,
     * toe each) as `HUMAN_MOTION.lie`'s. The cloth: the tabard's columns (left, right) spread `tabard` rad apart and `sag` rad onto the legs, the
     * rear panels (left, middle, right) fan `rear` rad out from under the body and lie `rearBack` rad back onto the floor, the plume
     * falls `plume` rad to the floor. The gear, the Ranger's bow's way: the `sword` lies beside the open hand (`ahead` and `right` of
     * the palm, builder units; `up` off the floor; the blade `turn` rad from pointing ahead), the `shield` face up on the floor half
     * under the forearm (the same off its strap's place on the arm; its top `turn` rad from pointing ahead).
     */
    lie: {
      hips: [0, 0.2, 0.1, 0.15, -1.54, 0.08], spine: [0.08, 0.03, 0.05, 0.1, 0.03, 0.06, 0, 0.02, 0], head: [0.6, 0.05, 0.1],
      armL: [0.35, -0.55, 1.2, 0.9, 0, 0, 0.4], armR: [0.45, -0.6, 0, 0.5, 0, 0, 0.25],
      leg: [0.24, -0.1, 0.1, 0.2, 0.35, 0.8], foot: [-0.5, 0.45, 0, 0.5, 0.2, 0],
      tabard: [0.5, -0.5], sag: 0.35, rear: [0.9, 0.1, -0.9], rearBack: -0.05, plume: 0.6,
      sword: { ahead: 0.1, right: 0.12, up: 0.03, turn: 0.5 }, shield: { ahead: -0.06, right: -0.05, up: 0.04, turn: -2.7 },
    },
  },
} as const;
const M = PALADIN_MOTION, TAU = 2 * Math.PI;


/** What one Paladin's motion keeps between frames: the shared motion's memory, the pose shown, the chains ([yaw, pitch] per link, and their speeds), the thighs' forward swing and knees' bend of the last frame (rad), how much it went then (`gait`, 0..1), the level of a blow's jolt it still braces against (`brace`, 0..1) and the way it came (`braceAhead`, `braceAside`: the blow's direction, eased so a second blow from another side turns it smoothly), and how far the air lays the rear panels back (`stream`, rad). */
export interface PaladinMotion { human: HumanMem; pose: HumanPose; act: PaladinActs; tabard: Float32Array[]; tabardV: Float32Array[]; panels: Float32Array[]; panelsV: Float32Array[]; plume: Float32Array[]; plumeV: Float32Array[]; thigh: Float64Array; knee: Float64Array; gait: number; brace: number; braceAhead: number; braceAside: number; stream: number }
export { newPaladinActs, type PaladinActs };
export function newPaladinMotion(): PaladinMotion {
  const arrays = (n: number, len: number): Float32Array[] => Array.from({ length: n }, () => new Float32Array(len));
  return { human: newHumanMem(PALADIN_UNIT), pose: newHumanPose(), act: newPaladinActs(), tabard: arrays(2, 6), tabardV: arrays(2, 6), panels: arrays(3, 8), panelsV: arrays(3, 8), plume: arrays(3, 4), plumeV: arrays(3, 4), thigh: new Float64Array(2), knee: new Float64Array(2), gait: 0, brace: 0, braceAhead: 0, braceAside: 0, stream: 0 };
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
/** A row's laid weight from its eased one, and the swimmer's and the diver's places in `HumanMem.rows`. */
const sm = (x: number): number => x * x * (3 - 2 * x), SWIM = HUMAN_ROW.swim, DIVE = HUMAN_ROW.dive;
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x), wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/**
 * One Paladin's frame: the stance, the shared motion on it (`humanMotion` with `PALADIN_STYLE`), the arms going or guarding, the plates
 * riding the limbs and the cloth's chains, then the bones into `bones` (`placeHuman`; the gear's slots are `placeGear`'s). Frozen or
 * Petrified, the pose, the plates and every chain hold. `shield`: the left arm carries the shield. Returns the shared motion's result.
 */
export function paladinPose(s: BuiltIn, dt: number, m: PaladinMotion, shield: boolean, bones: Float32Array): HumanMoved {
  // a frame of no time or less changes nothing (NaN included); the shared motion gets the same
  const step = dt > 0 ? dt : 0, first = !m.human.started, pose = m.pose;
  standStance(STANCE, shield);
  const mv = humanMotion(s, step, m.human, PALADIN_STYLE, RIG, STANCE, pose);
  if (!mv.held) {
    const a = pose.arm, W = M.walkArms, lo = 1 - mv.loose, feet = lo * mv.gait;
    // swimming in plate: lower in the water, the legs hanging, a short bent-armed stroke at a slower beat; the shield stays on its arm
    const K = M.off.swim, hr = m.human.rows, swim = sm(hr[SWIM]), stow = Math.max(swim, sm(hr[DIVE]));
    if (swim > 0) {
      const HS = HUMAN_MOTION.swim, g = mv.gait, dl = swim * K.lean * g;
      pose.hips[1] -= swim * (K.sink[0] + (K.sink[1] - K.sink[0]) * g); pose.hips[4] -= dl;
      // (the head stays level: the neck and the head give back what the trunk lost)
      pose.spine[7] += HS.neck * dl; pose.head[1] += (1 - HS.neck) * dl;
      for (let k = 0; k < 2; k++) { a[k * 7 + 1] *= 1 - swim * K.reach[k]; a[k * 7 + 3] += swim * K.elbow[k] * g; }
      // (on a frame the shared motion jumps, first sight or a long one, it did not advance the stroke: nothing to pull back)
      const jumped = first || step > HUMAN_MOTION.maxDt;
      const back = m.human.stroke - (jumped ? 0 : step) * swim * K.slow * (HS.rate[0] + (HS.rate[1] - HS.rate[0]) * Math.min(1, mv.speed / HS.fast));
      m.human.stroke = back < 0 ? back + 1 : back;
    }
    // off its feet the fists hold on: the left on the shield's grip, the right on the sword, but swimming and diving, when the sword is
    // in its scabbard, and lying, when the hand has let go
    const grip = mv.loose * (1 - mv.lie);
    if (shield) a[6] += (K.grip - a[6]) * grip;
    a[13] += (K.grip - a[13]) * grip * (1 - stow);
    m.act.sheathed = stow; m.act.ground = mv.lie;
    if (mv.lie > 0) lieDown(pose, mv.lie);
    // the arms go with the gait: the shield forward and up, the sword trailing low, both swinging less than a runner's
    const sw = Math.cos(TAU * mv.phase + W.phase) * feet * (W.base + (1 - W.base) * Math.min(1, mv.speed / HUMAN_MOTION.pace));
    // a blow: in plate the body gives less far than the shared jolt and comes back more slowly (`brace` holds the jolt's level and lets it go slowly)
    const X = M.hurt, J = HUMAN_MOTION.hurt, sp = pose.spine, h = pose.hips, was = m.brace;
    m.brace = first || step > HUMAN_MOTION.maxDt ? 0 : mv.hurt > was ? was + (mv.hurt - was) * (1 - Math.exp(-step * X.jerk)) : was * Math.exp(-step * X.recover);
    // the blow's way is the blow's own when no brace is up; while one is, it is eased in (from `recover`'s rate, the brace's slowest, up to `jerk`'s as the brace is down),
    // so a second blow from another side turns the body and the shield over without a jump
    if (m.brace === 0 || was < 1e-3) { m.braceAhead = mv.hurtAhead; m.braceAside = mv.hurtAside; }
    else if (mv.hurt > 0) { const e = 1 - Math.exp(-step * (X.recover + (X.jerk - X.recover) * (1 - was) ** 2)); m.braceAhead += (mv.hurtAhead - m.braceAhead) * e; m.braceAside += (mv.hurtAside - m.braceAside) * e; }
    // what the shared jolt wrote is taken off (the way it was written) and the braced jolt put on; off its feet the rows lay the body themselves
    const gx = (X.give * m.brace * m.braceAhead - mv.hurt * mv.hurtAhead) * lo, gr = (X.give * m.brace * m.braceAside - mv.hurt * mv.hurtAside) * lo, gd = (X.give * m.brace - mv.hurt) * lo;
    sp[4] += J.chest * gx; sp[5] += J.chest * gr; sp[1] += J.spine * gx; sp[2] += J.spine * gr;
    h[1] -= J.dip * gd; h[2] += J.push * gx; h[0] -= J.push * gr;
    // it breathes in the shoulders (the breastplate does not heave): the shared breath's clock, still while it sleeps
    const br = M.breath.shoulders * Math.sin(m.human.t * HUMAN_MOTION.breath) * (1 - mv.gait) * (1 - m.human.asleep) * lo;
    a[0] += br; a[7] += br;
    if (shield) {
      for (let i = 0; i < 7; i++) a[i] += feet * (W.shield[i] - HUMAN_MOTION.arm[i]);
      a[1] += PALADIN_STYLE.armSwing * sw * (1 - W.keep[0]); a[3] += HUMAN_MOTION.elbow * sw * (1 - W.keep[0]);
      // a blow from the front or the left: the shield comes up (a blow's `hurtAhead` is the way it travelled, so from the front it is negative)
      const up = m.brace * clamp01(Math.max(-m.braceAhead, m.braceAside)) * lo;
      a[3] += X.shieldUp * up; a[1] += X.shieldSwing * up;
    }
    for (let i = 0; i < 7; i++) a[7 + i] += feet * (W.sword[i] - HUMAN_MOTION.arm[i]);
    a[8] -= PALADIN_STYLE.armSwing * sw * (1 - W.keep[1]); a[10] -= HUMAN_MOTION.elbow * sw * (1 - W.keep[1]);
    // the acts (strike, judgement, cast, the ritual's kneel): the trunk and the feet first, then the arms to the hands' points, as the Ranger's
    const tw = wrap(m.human.aim - mv.face), acting = actBody(s, step, first, m.act, mv, tw, pose);
    actShield(m.act, pose, shield, lo);
    // the legs of this frame (the cloth and the plates ride them): the thighs' forward swing and the knees' bend
    pose.extra = extra;
    placeHuman(RIG, pose, bones);
    if (acting) { actArms(m.act, tw, pose, S.hand, lo); placeHuman(RIG, pose, bones); armAngles(pose); }
    const wp = RIG.bs.wp;
    for (let k = 0; k < 2; k++) {
      const th = (k ? B.thighR : B.thighL) * 3, sh = (k ? B.shinR : B.shinL) * 3, ft = (k ? B.footR : B.footL) * 3;
      const up = Math.atan2(wp[sh + 2] - wp[th + 2], wp[th + 1] - wp[sh + 1]), down = Math.atan2(wp[ft + 2] - wp[sh + 2], wp[sh + 1] - wp[ft + 1]);
      m.thigh[k] = up + pose.hips[4]; m.knee[k] = Math.max(0, up - down);
    }
    chains(mv, m, first ? 1 : step);
  }
  ridePlates(pose, STANCE, m.thigh, m.knee);
  rideCloth(m);
  pose.extra = extra;
  placeHuman(RIG, pose, bones);
  return mv;
}

/**
 * The Paladin's own lying pose (`PALADIN_MOTION.off.lie`) in place of the shared row's: `humanMotion` laid that one last, by the same
 * weight `w`, so the difference of the two laid by `w` leaves the Paladin's.
 */
function lieDown(pose: HumanPose, w: number): void {
  const Y = M.off.lie, H = HUMAN_MOTION.lie, h = pose.hips;
  h[0] += (Y.hips[0] - H.x) * w; h[1] += (Y.hips[1] - H.y) * w; h[2] += Y.hips[2] * w;
  h[3] += (Y.hips[3] - H.yaw) * w; h[4] += (Y.hips[4] - H.lean) * w; h[5] += (Y.hips[5] - H.roll) * w;
  for (let i = 0; i < 9; i++) pose.spine[i] += (Y.spine[i] - H.spine[i]) * w;
  for (let i = 0; i < 3; i++) pose.head[i] += (Y.head[i] - H.head[i]) * w;
  for (let i = 0; i < 7; i++) { pose.arm[i] += (Y.armL[i] - H.armL[i]) * w; pose.arm[7 + i] += (Y.armR[i] - H.armR[i]) * w; }
  for (let i = 0; i < 6; i++) { pose.leg[i] += (Y.leg[i] - H.leg[i]) * w; pose.foot[(i < 3 ? 3 : 6) + i] += (Y.foot[i] - H.foot[i]) * w; }
}

/** How far forward (rad) the tabard's column over thigh `k` is pushed by it (0: the thigh is not forward). */
const pushOf = (fwd: number): number => (fwd > 0 ? M.cloth.by * fwd : 0);
/** How far back (rad) rear panel `c` (0 left, 1 middle, 2 right) is pushed by the thigh going back (the middle one: the further of the two). */
function pushedBack(m: PaladinMotion, c: number): number {
  const L = Math.max(0, -m.thigh[0] - M.cloth.gap), R = Math.max(0, -m.thigh[1] - M.cloth.gap);
  return M.cloth.by * (c === 0 ? L : c === 2 ? R : Math.max(L, R));
}

/**
 * The chains' steps: the cloth trails the way the body goes and a turn, flutters with the steps, sways standing and is thrown by a blow.
 * A tabard link's pitch is how far back of its rest hang that row lies, a rear panel's how far back of straight down (both from the belt,
 * not from the row above). A thigh pushes its cloth here, in the chain, so the cloth it lets go falls back by its own lag, the hem last:
 * no tabard row lies behind its thigh's front and no rear row in front of the thigh's back.
 */
function chains(mv: HumanMoved, m: PaladinMotion, cdt: number): void {
  const C = M.cloth, t = m.human.t, g = mv.gait;
  const jy = C.jolt * mv.hurt * mv.hurtAside - C.turn * mv.turn, jp = C.jolt * mv.hurt * mv.hurtAhead;
  // off its feet: in the water the cloth floats off the body and waves slowly
  // (a swimmer goes head first: what trails behind it lies along the body already, so the way ahead lifts no cloth off it)
  const W = M.off.wet, wet = mv.afloat, wave = 1 + W.wave * wet;
  // in a fall the air from below streams it upward and it flaps
  const F = M.off.fall, fl = mv.fall, flap = t * F.flapRate;
  // lying, it is spread on the floor
  const Y = M.off.lie, lie = mv.lie;
  AIR.ahead = mv.ahead * (1 - wet); AIR.aside = mv.aside; AIR.most = C.most + (F.most - C.most) * fl; AIR.floor = undefined;
  m.gait = g;
  // the tabard: its own thigh pushes a column forward, the other thigh lifts it a little (it is one cloth); the air presses it on the legs
  AIR.drag = C.press;
  for (let k = 0; k < 2; k++) {
    AIR.wind = C.wind[0] * wave * Math.sin(t * C.wind[1] + k * C.windStep);
    const l = m.tabard[k], v = m.tabardV[k], keep = Math.max(pushOf(m.thigh[k]), C.floor);
    const off = wet * (W.tabard + W.swell * Math.sin(t * W.swellRate + k * W.swellStep)) + fl * (F.tabard + F.flap * Math.sin(flap + k * F.flapStep));
    clothStep(l, v, jy + lie * Y.tabard[k], jp - off + lie * Y.sag - C.with * g * pushOf(m.thigh[1 - k]) + C.flutter * g * Math.sin(2 * TAU * mv.phase + k * C.flutterStep), C.tabard, cdt, AIR);
    let rest = 0;
    for (let r = 0; r < 3; r++) {
      rest += (1 - g) * S.tabard[k][r];
      // (lying on its back the tabard sags onto the legs: `sag` behind where a standing thigh's front would stop it)
      const most = rest - keep + lie * Y.sag;
      if (l[r * 2 + 1] > most) { l[r * 2 + 1] = most; if (v[r * 2 + 1] > 0) v[r * 2 + 1] = 0; }
    }
  }
  // the rear panels (left, middle, right): a thigh going back pushes its panel back, and lifts the other side's a little
  // (what the air does to them is `stream`: it sets in at the hem's rate, and `rideCloth` lays it on the rows, the hem most)
  AIR.drag = 0;
  m.stream = cdt > CHAIN.maxDt ? C.drag * Math.max(0, mv.ahead) : m.stream + (C.drag * Math.max(0, mv.ahead) - m.stream) * (1 - Math.exp(-cdt * C.rear[3]));
  for (let c = 0; c < 3; c++) {
    AIR.wind = C.wind[0] * wave * Math.sin(t * C.wind[1] + C.windRear + c * C.windStep);
    const l = m.panels[c], v = m.panelsV[c], keep = pushedBack(m, c);
    const off = wet * (W.rear + W.swell * Math.sin(t * W.swellRate + C.windRear + c * W.swellStep)) + fl * (F.rear + F.flap * Math.sin(flap + C.flutterRear + c * F.flapStep));
    clothStep(l, v, jy + lie * Y.rear[c], jp + off + lie * Y.rearBack + (c === 1 ? 0 : C.with * g * pushedBack(m, 2 - c)) + C.flutter * g * Math.sin(2 * TAU * mv.phase + C.flutterRear + c * C.flutterStep), C.rear, cdt, AIR);
    for (let r = 0; r < 4; r++) { const least = Math.max(C.fall[r] * keep, C.floor), i = r * 2 + 1; if (l[i] < least) { l[i] = least; if (v[i] < 0) v[i] = 0; } }
  }
  // the plume is free
  AIR.drag = C.drag * (1 + W.drag * wet);
  for (let c = 0; c < 3; c++) {
    AIR.wind = C.wind[0] * C.plumeWind * wave * Math.sin(t * C.wind[1] + C.windPlume + c * C.windStep);
    const off = wet * (W.plume + W.swell * Math.sin(t * W.swellRate + C.windPlume + c * W.swellStep)) + fl * (F.plume + F.flap * Math.sin(flap + C.flutterPlume + c * F.flapStep));
    clothStep(m.plume[c], m.plumeV[c], jy, jp * C.plumeJolt + off + lie * Y.plume + C.flutter * g * Math.sin(2 * TAU * mv.phase + C.flutterPlume + c * C.flutterStep), C.plume, cdt, AIR);
  }
}

/** The cloth's bones from the chains: a tabard or rear row turns by what its link lies further out than the row above (the tabard on top of its rest, which fades as it walks), and sideways by its share of the link's swing. */
function rideCloth(m: PaladinMotion): void {
  const C = M.cloth;
  for (let k = 0; k < 2; k++) {
    const l = m.tabard[k];
    let rest = 0, above = 0;
    for (let r = 0; r < 3; r++) {
      rest += (1 - m.gait) * S.tabard[k][r];
      const front = rest - l[r * 2 + 1];
      turned(TABARD_BONE[k][r], above - front, 0, C.bendTabard[r] * l[r * 2]);
      above = front;
    }
  }
  for (let c = 0; c < 3; c++) {
    const l = m.panels[c];
    let above = 0;
    for (let r = 0; r < 4; r++) { const back = l[r * 2 + 1] + C.trail[r] * m.stream; turned(REAR_BONE[c][r], back - above, 0, C.bendRear[r] * l[r * 2]); above = back; }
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
const TURN = new Float64Array(9), ROT = new Float64Array(9), HELD = new Float64Array(16), WAS = new Float64Array(16);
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

const PLANTED = new Float64Array(16);
/**
 * `HELD` goes `k` (0..1) of the way from where it is to the shield planted in the floor at the figure's left (`PALADIN_ACT.ritual.shield`;
 * `tw`: the aim off the legs' heading): upright on its point, the face out to the left. The place goes straight over; the turn is
 * blended and made a turn again, so a kneel cut short at any instant brings the shield back without a jump.
 */
function plantShield(k: number, tw: number): void {
  const Q = PALADIN_ACT.ritual.shield, dx = -Math.sin(tw), dz = Math.cos(tw), lx = dz, lz = -dx;
  const cy = Math.cos(Q.yaw), sy = Math.sin(Q.yaw), cl = Math.cos(Q.lean), sl = Math.sin(Q.lean);
  // builder frame: the face's way level (to the left, turned to the front), then the top leant toward the body: the part's up `u`, its face `n`, its x = u x n
  const fx = lx * cy + dx * sy, fz = lz * cy + dz * sy, ux = -fx * sl, uy = cl, uz = -fz * sl, nx = fx * cl, ny = sl, nz = fz * cl;
  const xx = uy * nz - uz * ny, xy = uz * nx - ux * nz, xz = ux * ny - uy * nx;
  // the part's origin (the forearm strap) stands over the point
  const px = dx * Q.ahead + lx * Q.left - ux * SHIELD.point, py = -Q.sunk - uy * SHIELD.point, pz = dz * Q.ahead + lz * Q.left - uz * SHIELD.point;
  // into the model frame: (x, y, z) -> (z, y, -x)
  const P = PLANTED, H = HELD;
  P[0] = xz; P[1] = xy; P[2] = -xx; P[4] = uz; P[5] = uy; P[6] = -ux; P[8] = nz; P[9] = ny; P[10] = -nx; P[12] = pz; P[13] = py; P[14] = -px;
  for (let i = 0; i < 15; i++) if ((i & 3) !== 3) H[i] += (P[i] - H[i]) * k;
  orthonormal(H);
}

/** A frame blended entry by entry made a rotation again (Gram-Schmidt on its x and y axes, z their cross), so it does not shrink or shear on the way. */
function orthonormal(H: Float64Array): void {
  let l = Math.hypot(H[0], H[1], H[2]) || 1;
  H[0] /= l; H[1] /= l; H[2] /= l;
  const d = H[4] * H[0] + H[5] * H[1] + H[6] * H[2];
  H[4] -= H[0] * d; H[5] -= H[1] * d; H[6] -= H[2] * d;
  l = Math.hypot(H[4], H[5], H[6]) || 1;
  H[4] /= l; H[5] /= l; H[6] /= l;
  H[8] = H[1] * H[6] - H[2] * H[5]; H[9] = H[2] * H[4] - H[0] * H[6]; H[10] = H[0] * H[5] - H[1] * H[4];
}

/**
 * `HELD` goes `k` (0..1) of the way to lying flat on the floor by where it is: `g.ahead` and `g.right` of its place (the model's
 * frame: front +x, right +z; builder units), `g.up` off the floor, its y axis level and `g.turn` rad from pointing ahead, the axis at
 * `up` (the matrix's entry: 1 the part's x, 9 its z) straight up and the third (`side`: 2 or 0) level; blended entry by entry, then made a rotation again.
 */
function floored(g: { ahead: number; right: number; up: number; turn: number }, up: number, side: number, k: number): void {
  const c = Math.cos(g.turn), s = Math.sin(g.turn), x = HELD[12] + g.ahead, z = HELD[14] + g.right, sg = up === 1 ? 1 : -1;
  FLAT.fill(0); FLAT[up] = 1; FLAT[4] = c; FLAT[6] = s; FLAT[side * 4] = sg * s; FLAT[side * 4 + 2] = -sg * c; FLAT[12] = x; FLAT[13] = g.up; FLAT[14] = z; FLAT[15] = 1;
  for (let i = 0; i < 16; i++) HELD[i] += (FLAT[i] - HELD[i]) * k;
  orthonormal(HELD);
}
const FLAT = new Float64Array(16);

/**
 * Places the ten gear slot bones in `bones` (the matrices `placeHuman` just wrote for `rig`) and returns the `show` mask (`GEAR_BIT`):
 * the blade in the right hand, the scabbard at the left hip (it hangs empty), the shield on the left forearm when `shield` is not
 * null. `onBack`: the shield is slung on the back. `act`: the acts' memory; in the ritual's kneel the shield is planted in the floor
 * (`act.plant`); swimming and diving the sword is in the scabbard (`act.sheathed`); lying, the sword and the shield lie on the floor
 * (`act.ground`). A Paladin shows no bow, string, arrow or quiver: their slots ride the hips.
 */
export function placeGear(rig: HumanRig, bones: Float32Array, o: { blade: BladeKey; shield: 'kiteShield' | null; onBack: boolean }, act?: { plant: number; tw: number; sheathed?: number; ground?: number }): number {
  hold(bones, rig.B.hips, BASE_DOWN, S.sheath, 0, 0, 0);
  put(bones, SLOT.sheath);
  // the sword in the scabbard: the scabbard's own frame (it is modelled round the blade in the blade's frame)
  const sheathed = act?.sheathed ?? 0;
  WAS.set(HELD);
  hold(bones, rig.B.handR, BASE_DOWN, S.hand, PALM_R[0], PALM_R[1], PALM_R[2]);
  // the sword's frame on its way from the fist: blended entry by entry, then made a rotation again
  if (sheathed > 0) { for (let i = 0; i < 16; i++) HELD[i] += (WAS[i] - HELD[i]) * sheathed; orthonormal(HELD); }
  // lying: the sword flat on the floor beside the open hand (part x up, the blade level)
  const ground = act?.ground ?? 0, G = M.off.lie;
  if (ground > 0) floored(G.sword, 1, 2, ground);
  put(bones, SLOT.blade);
  if (o.shield && o.onBack) hold(bones, rig.B.chest, BASE_BACK, S.slung, 0, 0, 0);
  else {
    hold(bones, rig.B.foreArmL, BASE_SHIELD, S.shield, rig.bs.at[rig.B.shield * 3], rig.bs.at[rig.B.shield * 3 + 1], rig.bs.at[rig.B.shield * 3 + 2]);
    if (o.shield && act && act.plant > 0) plantShield(act.plant, act.tw);
    // lying: the shield face up on the floor, half under the forearm (part z up, its top level)
    if (ground > 0) floored(G.shield, 9, 0, ground);
  }
  put(bones, SLOT.shield);
  for (let s = 0; s <= SLOT.arrow; s++) follow(bones, s, rig.B.hips);
  follow(bones, SLOT.quiver, rig.B.chest);
  return GEAR_BIT[o.blade] | GEAR_BIT[SHEATH_OF[o.blade]] | (o.shield ? GEAR_BIT.kiteShield : 0);
}
