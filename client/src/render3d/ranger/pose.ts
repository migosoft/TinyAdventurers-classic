// The Elven Ranger's poses (#486): its standing stance (a still one), its motion (the shared human motion, ../human/motion.ts, with
// the Ranger's style, its bow arm and its cloth's chains: `rangerPose`), and where its gear sits: the bow in the left hand, the blade
// in its sheath at the left hip or in the right hand, the quiver on the right shoulder blade. Pure, allocates nothing per call; the
// scratch is this module's, so figures are posed one after the other (as `placeHuman`'s own scratch asks).
//
// Each frame, per Ranger: `rangerPose(s, dt, mem, bow, bones)` (it calls `standStance` and `placeHuman`), then `placeGear(RIG, bones, o)`.
//
// Frames and signs are the human skeleton's (../human/skeleton.ts): builder units, left +x, up +y, front +z; a turn + to the figure's
// right, a lean + forward, a roll + to its right. An own bone's turn (cape, hair, skirt) is three angles (x, y, z; `euler`'s order):
// x + swings what hangs from it back, y + turns it to the left, z + swings what hangs from it to the left.
import { ANIM } from '../../generated/defs';
import { euler, mul3 } from '../skin/bones';
import type { V } from '../skin/sdf';
import type { BuiltIn } from '../built';
import { clothStep } from '../human/chains';
import { HUMAN_MOTION, humanMotion, newHumanMem, type HumanMem, type HumanMoved } from '../human/motion';
import { HUMAN, HUMAN_BONES, newHumanPose, placeHuman, type HumanPose, type HumanRig } from '../human/skeleton';
import type { HumanStyle } from '../human/style';
import { BOW, GEAR_BUILD, bowBones } from '../gear/shapes';
import { GEAR_SLOT } from '../gear/slots';
import { GEAR_BIT, SHEATH_OF, type BladeKey } from '../gear/table';
import { B, FACE, GEAR_BASE, RANGER_BUILD, RANGER_UNIT, RIG } from './body';

/** Where a gear part's own frame sits on its bone in the bind pose: `at` a point (builder units), `turn` about the part's own axes (x, y, z; `euler`'s order) on top of the hold's base frame. */
interface Hold { at: V; turn: V }

/**
 * Every number of the standing stance and of the gear's places. The weight is on the right leg; the left foot is set forward and
 * turned out, the left hand hangs at the hip with the bow level in it, as a resting archer holds it: the upper limb ahead and across
 * the front (the tip ahead a little the lower), the lower limb out at the left beside the cape, the string over the stave on the
 * body's side of the forearm.
 */
export const RANGER_STANCE = {
  /** The hips off their bind place (x: over the standing leg; y: down, so no knee is locked), then yaw (the free leg's hip comes forward), lean, roll (the standing leg's hip is the higher one). */
  // The user, 2026-12-03 (third look of round 3): not the elegant upright stance but an alert, lower one: knees a little bent, the
  // trunk leaning into the step, the arms out to the sides for balance, as if stalking a deer through the woods.
  // (the upright stance: hips [-0.045, -0.014, 0.012, 0.18, 0.02, -0.075], spine [-0.1, -0.05, 0.07, -0.12, -0.015, 0.065, -0.05, 0.07, -0.04],
  // head [-0.14, -0.03, 0.05], footL 0.03 / 0.15 / -0.52 / 0.07 / 0.07 / 0.1, footR 0.022 / -0.035 / 0.17 / 0 / 0 / 0.04,
  // bowArm [-0.4, 0.24, 0, 0.5, 0.05, -0.2, 1.35], freeArm [-0.46, 0.12, 0, 0.2, 0.08, 0.3, 0.5], armR [-0.44, 0.07, 0.42, 0.4, 0.12, 0.35, 0.62])
  // The user, 2026-12-03 (after the knee fix): standing, the legs can be straighter: the hips sink less (before: y -0.105).
  // The user, 2026-12-04: standing, a little more upright: the hips and the back lean no more, the neck and the head are carried
  // straight, the hips stand higher; the staggered step and the weight on the right leg stay
  // (before: hips [-0.01, -0.04, 0.03, 0.2, 0.16, -0.04], spine [-0.1, 0.08, 0.05, -0.12, 0.07, 0.045, -0.05, -0.1, -0.03], head [-0.14, -0.1, 0.04]).
  hips: [-0.02, -0.025, 0.02, 0.18, 0.03, -0.055],
  /** Spine, chest, neck: (turn, lean, roll) each on top of the bone below. The shoulders answer the hips; the neck leans back, so the eyes stay on what is ahead. */
  spine: [-0.1, -0.03, 0.06, -0.12, -0.01, 0.055, -0.05, 0.03, -0.035],
  /** The head: turn (to the bow's side), nod, tilt. */
  head: [-0.14, -0.02, 0.045],
  /** The feet: the ball's place off its bind place (x, z), the foot's yaw, pitch, toe and the knee's turn out. A wide, staggered step: the rear foot on its ball. */
  // The user, 2026-12-03: the legs looked bent outward at the knees. The knee points where the foot heads plus `kneeOut`, so feet
  // turned out 0.36 and 0.3 with knees 0.22 and 0.16 further out made bow legs: the knees now point nearly ahead, the feet turn out
  // less and stand less wide (before: footL x 0.055, yaw -0.36, kneeOut 0.22; footR x -0.045, yaw 0.3, kneeOut 0.16).
  footL: { x: 0.03, z: 0.24, yaw: -0.24, pitch: 0, toe: 0, kneeOut: -0.16 },
  // (straighter legs: the rear heel is down, a raised heel needs a bent knee; before: pitch 0.3, toe 0.3)
  footR: { x: -0.025, z: -0.15, yaw: 0.2, pitch: 0, toe: 0, kneeOut: -0.12 },
  /** The arms by angles: raise, swing, twist, elbow, wristBend, wristTwist, curl. The left arm with the bow, the left arm free (no ranged weapon), the right arm. */
  // The user, 2026-12-04: standing, the bow is held lower and parallel to the ground, as a resting archer does, and only standing:
  // the arm hangs nearly straight, a little forward (so the lower limb passes beside the cape, not through it), and the bow lies in
  // the hand by `gripRest` (before: bowArm [-0.16, 0.3, 0, 0.75, 0.05, -0.2, 1.35], the bow by `grip.turn`, slanted up at the left).
  bowArm: [-0.3, 0.4, 0.35, 0.2, 0, 0, 1.35],
  freeArm: [-0.16, 0.2, 0, 0.6, 0.08, 0.3, 0.5],
  armR: [-0.12, -0.12, 0.42, 0.8, 0.12, 0.35, 0.5],
  /**
   * The cape. `raise` and `swing`: the shares of an arm's raise and of its swing back the edge column's shoulder bone follows (the
   * cloak hangs behind the arms: an arm lifted sideways takes a little of it along, one swung back pushes it, one going forward
   * leaves it); `settle`: how far the cloth under the elbow hangs back to the vertical; `hang`: each bone's own turn (x, z) on top,
   * by column (0 behind the arm, 1 back left, 2 at the spine) and row. `sheath`: what the rows of the column over the Rapier's sheath
   * swing back on top (x), so the cloth lies over it: column 1 in the stance (fading out over `sheathOver` columns to each side), and `sheathBy` columns on per rad the chest turns to
   * the right of it (the sheath is the hips': under a chest side-on to a shot it lies behind the right half of the back).
   */
  // (the code-built cloak lay over the arms and went with them whole: raise 1, swing 0.3 both ways; the sheath's swing was column 1's
  // own hang, [0.02, 0], [0.1, 0.02], [0.3, 0.03], [0.42, 0.04], at every turn of the chest: a shot's turn put the sheath through the cloth)
  cape: { raise: 0.25, swing: 0.3, settle: 0.8, sheath: [0, 0.06, 0.25, 0.36], sheathBy: 3, sheathOver: 1.6,
    hang: [[[0, 0.1], [0.03, -0.06], [0.04, 0.03], [0.05, 0.03]], [[0.02, 0], [0.04, 0.02], [0.05, 0.03], [0.06, 0.04]], [[0.02, 0], [0.03, -0.02], [0.03, -0.03], [0.04, -0.03]],
      // the right side (columns 3 back right, 4 over the right arm): as the left, mirrored by the stance; no sheath to swing back over
      [[0.02, 0], [0.04, 0.02], [0.05, 0.03], [0.06, 0.03]], [[0, 0.1], [0.03, -0.06], [0.04, 0.03], [0.05, 0.03]]] },
  /** The hair's three bones (x, y, z): it stays on the back while the head turns and tilts. */
  hair: [[0.04, 0.05, -0.03], [0.03, 0.04, -0.03], [-0.02, 0.02, -0.02]],
  /** The skirt's front and back bone (x, y, z): the front goes with the free thigh. */
  // (the stalking stance: the front panel swings forward with the front thigh, the back one back with the rear leg, so no leg cuts the cloth; upright: [-0.1, 0, 0.03], [0.02, 0, -0.02])
  skirt: [[-0.5, 0, 0.06], [0.3, 0, -0.04]],
  /** The bow in the left hand: `at` off the palm point (the `bowGrip` bone's bind place). Base frame: the upper limb to the thumb's side, the bow's back along the arm, away from the wrist. */
  grip: { at: [0, 0, 0.015], turn: [-0.52, -0.26, 0.1] } as Hold,
  /** The bow's turn in the hand of a resting archer (standing still, no shot behind it): the hand hangs and the bow lies level in it. `placeGear`'s `rest` goes from `grip.turn` to this one. */
  gripRest: [0.14, 0.09, 0.69] as V,
  /** The bow slung on the back in deep water (on the chest): `at` its grip, over the cape. Base frame: flat on the back, the upper limb up to the left shoulder. */
  slung: { at: [0.02, 1.22, -0.17], turn: [0, 0, 0] } as Hold,
  /** The bow beside a lying Ranger's hand: builder units `ahead` of the hand and `up` off the floor, its upper limb turned `turn` rad from pointing ahead (so it lies nearly along the body). */
  dropped: { ahead: 0.14, up: 0.03, turn: 1.27 },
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
  hang(pose.arm, pose.spine, null);
  for (let i = GEAR_BASE; i < RIG.n; i++) turned(i, 0, 0, 0);
  pose.extra = extra;
}

/**
 * The cloth's bones (cape, hair, skirt) for the arms `arm` (a pose's: left, then right) and the back `spine` (a pose's): the stance's hang, and on top what the
 * chains of `m` have swung to (null: the still cloth).
 */
function hang(arm: Float64Array, spine: Float64Array, m: RangerMotion | null): void {
  // the cape's edge columns go a little with the upper arms (hung for an arm `capeArm` under the bind pose's); under the elbow the cloth hangs
  const C = S.cape, cols = C.hang.length;
  // the column the sheath lies under: 1 in the stance, further right as the chest turns right over the hips
  const under = 1 + (spine[0] + spine[3] - S.spine[0] - S.spine[3]) * C.sheathBy;
  for (let c = 0; c < cols; c++) for (let r = 0; r < 4; r++) {
    // columns 0 and the last lie over the left and the right arm; the right half turns the other way about z
    const o = c === 0 ? 0 : c === cols - 1 ? 7 : -1, side = c > cols / 2 ? -1 : 1;
    const h = C.hang[c][r], own = o >= 0 ? (r === 0 ? 1 : r === 1 ? -C.settle : 0) : 0;
    const raise = o >= 0 ? (arm[o] + RANGER_BUILD.capeArm) * C.raise : 0, swing = o >= 0 ? Math.min(0, arm[o + 1]) * C.swing : 0;
    // each row bends by its share of what its link has swung to: the cloth curves away from the shoulders, it does not stand off them
    const l = m ? m.cape[c] : null, dy = l ? l[r * 2] * M.cloth.bend[r] : 0, dp = l ? l[r * 2 + 1] * M.cloth.bend[r] : 0;
    turned(CAPE + c * 4 + r, h[0] + C.sheath[r] * Math.max(0, 1 - Math.abs(c - under) / C.sheathOver) - own * swing + dp, 0, side * (h[1] + own * raise) + dy);
  }
  for (let i = 0; i < 3; i++) {
    const l = m ? m.hair : null, dy = l ? l[i * 2] * M.cloth.bend[i + 1] : 0, dp = l ? l[i * 2 + 1] * M.cloth.bend[i + 1] : 0;
    turned(HAIR + i, S.hair[i][0] + dp, S.hair[i][1], S.hair[i][2] + dy);
  }
  for (let i = 0; i < 2; i++) turned(SKIRT + i, S.skirt[i][0] + (m ? m.skirt[i][1] : 0), S.skirt[i][1], S.skirt[i][2] + (m ? m.skirt[i][0] : 0));
}

// ---------------------------------------------------------------- motion
/** The Ranger's way of moving: graceful. Light and on the balls of the feet, a narrow track, little bounce, a long quick stride. */
export const RANGER_STYLE: HumanStyle = { stride: 3.3, track: 0.09, bounce: 0.022, sway: 0.045, upright: 0.45, shiftEvery: [5, 11], settle: 2.2, twist: 0.9, toes: 0.85, breath: 0.022, armSwing: 0.55 };

/**
 * The Ranger's own motion numbers. `bowArm`: the left arm going with the bow in the hand (the runner's arm of the shared motion would
 * swing the bow through the legs), `bowSwing`: the share of the arm's swing it keeps. `cloth`: the chains' rates root to tip (1/s) and
 * damping; `bend` (the share of its link's swing each row of the cape, shoulders to hem, bends by); `drag` (rad per unit/s the cloth trails the way it goes), `turn` (rad per rad/s it lags a turn), `wind` [rad, rad/s] its
 * idle sway, `flutter` (rad, with the steps), `jolt` (rad at a blow), `floor` (rad: the cape goes no further forward, the back is
 * there); the skirt's panels follow the thighs (`skirtBy` of the thigh's swing, `skirtOff` rad clear of it).
 */
export const RANGER_MOTION = {
  bowArm: [-0.3, 0.25, 0, 1.05, 0.05, -0.2, 1.35], bowSwing: 0.4,
  cloth: { cape: [13, 10, 8, 6.5], hair: [16, 12, 9], skirt: [18], bend: [0.18, 0.3, 0.4, 0.45], damping: 0.55, drag: 0.085, turn: 0.05, wind: [0.025, 1.1], flutter: 0.06, jolt: 0.25, floor: -0.06, skirtBy: 0.95, skirtOff: 0.06 },
  /**
   * Off its feet (stage 4). In the water the cloth drags `drag` times more, waves `wave` times wider and floats `float` rad off the
   * back (`swell` on top, slowly); in a fall it streams `up` (rad, `flap` on top, the chain may bend as far as `most`); lying, each
   * cape column lies `spread` rad back from the body and `drape` rad down to the floor.
   */
  off: { drag: 1.5, wave: 3, float: 0.14, swell: 0.08, up: 3, flap: 0.18, most: 3.3, spread: [0.9, 1, 0.9, 0.6, 0.4], drape: [-0.35, -0.3, -0.1, 0, 0] },
} as const;
const M = RANGER_MOTION, TAU = 2 * Math.PI;

/** What one Ranger's motion keeps between frames: the shared motion's memory, the pose shown, the chains ([yaw, pitch] per link, and their speeds) of the cape's five columns, the hair and the skirt's two panels, and the thighs' swing of the last frame (rad forward, in the hips' frame). */
export interface RangerMotion { human: HumanMem; pose: HumanPose; act: RangerActs; cape: Float32Array[]; capeV: Float32Array[]; hair: Float32Array; hairV: Float32Array; skirt: Float32Array[]; skirtV: Float32Array[]; thigh: Float64Array }
export function newRangerMotion(): RangerMotion {
  const cols = S.cape.hang.length, arrays = (n: number, len: number): Float32Array[] => Array.from({ length: n }, () => new Float32Array(len));
  return { human: newHumanMem(RANGER_UNIT), pose: newHumanPose(), act: newRangerActs(), cape: arrays(cols, 8), capeV: arrays(cols, 8), hair: new Float32Array(6), hairV: new Float32Array(6), skirt: arrays(2, 2), skirtV: arrays(2, 2), thigh: new Float64Array(2) };
}

const STANCE = newHumanPose(), AIR = { wind: 0, drag: 0, ahead: 0, aside: 0, damping: M.cloth.damping as number, floor: undefined as number | undefined, most: 1.2 };
/**
 * One Ranger's frame: the stance, the shared motion on it (`humanMotion` with `RANGER_STYLE`), the bow arm, the cloth's chains, then
 * the acts (shoot, melee, cast: `RANGER_ACT`), then the bones into `bones` (`placeHuman`; the gear's slots are `placeGear`'s).
 * `ranged`: the bow it holds (null: none), `blade`: its melee weapon. Frozen or Petrified, the pose, every chain and every act's
 * clock hold. Returns the shared motion's result; what the acts ask of the gear is in `m.act` (`draw`, `arrow`, `inHand`, `glow`).
 */
export function rangerPose(s: BuiltIn, dt: number, m: RangerMotion, ranged: 'bow' | 'longbow' | null, blade: 'rapier' | 'knife', bones: Float32Array): HumanMoved {
  const first = !m.human.started, pose = m.pose, bow = ranged !== null;
  let acting = false;
  standStance(STANCE, bow);
  const mv = humanMotion(s, dt, m.human, RANGER_STYLE, RIG, STANCE, pose);
  if (!mv.held) {
    const a = pose.arm, g = mv.gait, C = M.cloth, t = m.human.t;
    // the bow arm goes forward and bent, and swings less: the bow stays clear of the legs
    // (off its feet the arms are the row's: swimming, falling and lying it does not carry the bow so)
    const wet = mv.afloat, fl = mv.fall, lie = mv.lie, feet = (1 - mv.loose) * g;
    if (bow) {
      const sw = Math.cos(TAU * mv.phase + 0.3) * feet * (0.5 + 0.5 * Math.min(1, mv.speed / HUMAN_MOTION.pace)) * (1 - M.bowSwing);
      for (let i = 0; i < 7; i++) a[i] += feet * (M.bowArm[i] - HUMAN_MOTION.arm[i]);
      a[1] += RANGER_STYLE.armSwing * sw; a[3] += HUMAN_MOTION.elbow * sw;
    }
    // the cloth: it trails the way the body goes and a turn, flutters with the steps, sways standing, and is thrown by a blow;
    // in the water it floats up off the back and waves slowly, in a fall it streams upward, lying it is spread on the floor
    const cdt = first ? 1 : dt, jy = C.jolt * mv.hurt * mv.hurtAside - C.turn * mv.turn, jp = C.jolt * mv.hurt * mv.hurtAhead;
    const free = wet > 0.5 || fl > 0.5 || lie > 0.5, X = M.off;
    // (a swimmer goes head first: what trails behind it lies along its back already, so the way ahead lifts no cloth off it)
    AIR.drag = C.drag * (1 + X.drag * wet); AIR.ahead = mv.ahead * (1 - wet); AIR.aside = mv.aside; AIR.floor = free ? undefined : C.floor; AIR.most = 1.2 + (X.most - 1.2) * fl;
    for (let c = 0; c < m.cape.length; c++) {
      AIR.wind = C.wind[0] * (1 + X.wave * wet) * Math.sin(t * C.wind[1] + c * 1.3);
      const up = wet * (X.float + X.swell * Math.sin(t * 1.7 + c * 0.8)) + fl * (X.up + X.flap * Math.sin(t * 14 + c * 1.9)) + lie * X.spread[c];
      clothStep(m.cape[c], m.capeV[c], jy + lie * X.drape[c], jp + up + C.flutter * feet * Math.sin(2 * TAU * mv.phase + c * 0.9), C.cape, cdt, AIR);
    }
    AIR.wind = C.wind[0] * X.wave * wet * Math.sin(t * 1.3); AIR.drag = C.drag * 0.5 * (1 + X.drag * wet); AIR.floor = undefined;
    clothStep(m.hair, m.hairV, jy, jp * 0.6 + wet * X.float * 2 + fl * (X.up + X.flap * Math.sin(t * 12)), C.hair, cdt, AIR);
    AIR.most = 1.2;
    // the skirt's panels go with the thighs: the front one with the thigh that is forward, the back one with the one behind
    const fore = Math.max(0, m.thigh[0], m.thigh[1]), aft = Math.max(0, -m.thigh[0], -m.thigh[1]);
    AIR.drag = 0;
    clothStep(m.skirt[0], m.skirtV[0], 0, g * (-(C.skirtBy * fore + C.skirtOff) - S.skirt[0][0]), C.skirt, cdt, AIR);
    clothStep(m.skirt[1], m.skirtV[1], 0, g * (C.skirtBy * aft + C.skirtOff - S.skirt[1][0]), C.skirt, cdt, AIR);
    acting = actBody(s, dt, first, m.act, mv, wrap(m.human.aim - mv.face), pose, ranged, blade);
    m.act.back = wet; m.act.ground = lie;
    // the resting hold goes as the standing arm does: out of it with the gait, with a shot's arms, and off its feet
    m.act.rest = (1 - g) * (1 - m.act.fight) * (1 - mv.loose);
  }
  pose.extra = extra;
  if (acting) {
    // an act's hands are points: the trunk is placed first (the shoulders, the head and the hips say where they are), then the arms
    // are solved to them, and their upper arms tell the cape how to hang
    placeHuman(RIG, pose, bones);
    actArms(m.act, wrap(m.human.aim - mv.face), pose, ranged, blade);
    placeHuman(RIG, pose, bones);
    armAngles(pose);
  }
  // the cloth's bones are this module's scratch: written for this Ranger every frame, held ones too
  hang(pose.arm, pose.spine, m);
  placeHuman(RIG, pose, bones);
  if (!mv.held) for (let k = 0; k < 2; k++) {
    const wp = RIG.bs.wp, th = (k ? B.thighR : B.thighL) * 3, sh = (k ? B.shinR : B.shinL) * 3;
    m.thigh[k] = Math.atan2(wp[sh + 2] - wp[th + 2], wp[th + 1] - wp[sh + 1]) + pose.hips[4];
  }
  return mv;
}

// ---------------------------------------------------------------- gear
const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
/** The holds' base frames (column-major 3x3, builder frame, bind pose): the part's x, y and z. */
const BASE_GRIP = new Float64Array([COS, SIN, 0, 0, 0, 1, SIN, -COS, 0]), BASE_HAND = new Float64Array([COS, -SIN, 0, 0, 0, 1, -SIN, -COS, 0]);
const BASE_SHEATH = new Float64Array([-1, 0, 0, 0, -1, 0, 0, 0, 1]), BASE_QUIVER = new Float64Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
/** Slung on the back: the bow flat on it, its upper limb to the left shoulder (the quiver is on the right one). */
const BASE_BACK = new Float64Array([0, 0, -1, 0.45, 0.893, 0, 0.893, -0.45, 0]);
const ROT = new Float64Array(9), HELD = new Float64Array(16), WAS = new Float64Array(16), BOW_M = new Float32Array(6 * 16);
const GRIP: Hold = { at: S.grip.at, turn: [0, 0, 0] };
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

/** The melee style a blade is moved in: the Knife's own, the Rapier's for every other (a sword is held and sheathed as the Rapier is). */
export const styleOf = (blade: BladeKey): 'rapier' | 'knife' => (blade === 'knife' ? 'knife' : 'rapier');

/**
 * Places the ten gear slot bones in `bones` (the matrices `placeHuman` just wrote for `rig`) from the hand, hip and chest bones, and
 * returns the `show` mask (`GEAR_BIT`): the held bow with its string and the quiver when `ranged` is not null, the nocked arrow when
 * `arrow` says so (not given: while `draw` is over 0), the blade and its own sheath always. `draw` 0 to 1 bends the bow and pulls the string (`bowBones`). The blade lies
 * in its sheath, or in the right hand when `inHand`. With no ranged weapon the bow's six slots are left as they are (nothing shows them).
 */
export function placeGear(rig: HumanRig, bones: Float32Array, o: { ranged: 'bow' | 'longbow' | null; blade: BladeKey; draw: number; inHand: boolean; arrow?: boolean; /** 0..1: the bow slung on the back; on the floor beside the hand. */ back?: number; ground?: number; /** 0..1: the resting hold (`gripRest`). */ rest?: number }): number {
  const at = rig.bs.at, palm = rig.B.bowGrip * 3;
  let show = GEAR_BIT[o.blade] | GEAR_BIT[SHEATH_OF[o.blade]];
  if (o.ranged) {
    const draw = Math.min(1, Math.max(0, o.draw));
    bowBones(o.ranged, draw, BOW_M);
    const rest = o.rest ?? 0;
    for (let i = 0; i < 3; i++) GRIP.turn[i] = S.grip.turn[i] + (S.gripRest[i] - S.grip.turn[i]) * rest;
    hold(bones, rig.B.handL, BASE_GRIP, GRIP, at[palm], at[palm + 1], at[palm + 2]);
    const back = o.back ?? 0, ground = o.ground ?? 0;
    // shortcut: the bow's frame is blended entry by entry on its way from the hand (a slight shear for a moment), upgrade if the change is ever seen slowly
    if (back > 0 || ground > 0) {
      WAS.set(HELD);
      if (back > 0) { hold(bones, rig.B.chest, BASE_BACK, S.slung, 0, 0, 0); for (let i = 0; i < 16; i++) WAS[i] += (HELD[i] - WAS[i]) * back; }
      if (ground > 0) {
        // flat on the floor ahead of where the hand lies (the model's frame: front +x, up +y), along the body
        const G = S.dropped, c = Math.cos(G.turn), sn = Math.sin(G.turn), x = WAS[12] + G.ahead, z = WAS[14];
        HELD.fill(0); HELD[1] = 1; HELD[4] = c; HELD[6] = sn; HELD[8] = sn; HELD[10] = -c; HELD[12] = x; HELD[13] = G.up; HELD[14] = z; HELD[15] = 1;
        for (let i = 0; i < 16; i++) WAS[i] += (HELD[i] - WAS[i]) * ground;
      }
      HELD.set(WAS);
    }
    for (let s = 0; s <= SLOT.arrow; s++) put(bones, s, BOW_M, s * 16);
    show |= GEAR_BIT[o.ranged] | GEAR_BIT.string | GEAR_BIT.quiver | ((o.arrow ?? draw > 0) ? GEAR_BIT.arrow : 0);
  }
  hold(bones, rig.B.hips, BASE_SHEATH, S.sheath[styleOf(o.blade)], 0, 0, 0);
  put(bones, SLOT.sheath, null, 0);
  // the right palm point: the left one's mirror
  if (o.inHand) hold(bones, rig.B.handR, BASE_HAND, S.hand, -at[palm], at[palm + 1], at[palm + 2]);
  put(bones, SLOT.blade, null, 0);
  hold(bones, rig.B.chest, BASE_QUIVER, S.quiver, 0, 0, 0);
  put(bones, SLOT.quiver, null, 0);
  // a Ranger holds no shield (the part is never shown): its slot bone rides the left hand
  bones.copyWithin((GEAR_BASE + SLOT.shield) * 16, rig.B.handL * 16, rig.B.handL * 16 + 16);
  return show;
}

// ---------------------------------------------------------------- acts
/**
 * The acts' numbers (#486 stage 3). Times are seconds after the act's start (the server's anim began; none has a wind-up, so each row
 * starts on the blow), angles rad, lengths builder units. A place given as three numbers is [ahead, to the right, up] of the right
 * shoulder, ahead being the aim.
 *
 * Shoot. The row starts at full draw: the string snaps forward in `release`, the bow hand kicks (`kick`) and the drawing hand flies
 * back (`fly`); after `hold` more the hand goes to the quiver (there at `reach`) and the bow comes in and down (`ready`: there `by`, the
 * anchor's `drop`, the bow's `pitch` and `cant` on top); at `nock` the hand is on the string with a new arrow, at `half` the bow is up again
 * at `halfDraw` (a share of the bow's draw), where it waits. `lower` s after the last shot the string is let forward in `relax` and
 * both arms go back to the stance in `settle`. `side`: how far the chest turns to the right of the aim, `most`: the most it turns
 * from the legs; `anchor`: where the drawing hand comes to at full draw, off the middle of the eyes (left, up, front); `cant`: the
 * bow's lean to the right; `hook`: where the string lies in the drawing hand, off the knuckles (along the hand, into the palm);
 * `grab`: how far over the quiver's mouth the hand takes an arrow; `reachBy`: the share of the arm's length a hand's point may lie
 * from its shoulder (the bow comes nearer rather than an arm overstretching); `pole*`: the elbows' turn (`HumanPose.elbowOut`).
 *
 * Melee. The blade is in the hand at once; `start` of the thrust is done at the blow, the rest in `lunge`; after `stay` more it
 * comes back to the guard, there `recover` after the lunge. `sheathe` s after the last blow the hand takes the blade to its sheath
 * in `stow`, and goes home in `settle`. Per blade: the grip's place `from`, `to` and on `guard`, the blade's `pitch` (+ the point up)
 * and `yaw` (+ to the right) at the three, the trunk's `turn` (the right shoulder comes forward) and `lean`, how far the hips go
 * `in` and `sink`, the front foot's `step` and its `lift` on the way.
 *
 * Cast. One gesture: the right hand rises palm up (`from` to `up`, in `cast`: the server's anim), then sweeps low and turns over
 * (`low`, in `castOut`, by the client's clock). `castIn`: how fast the arm takes the pose; `castHold`: the share of `castOut` it
 * keeps it before it lets go. The paint's cast level rises through `cast` and is gone `castOut` later.
 */
export const RANGER_ACT = {
  // (the Elven Bow shoots every 0.7 s: the half draw is reached a little before the next shot may come)
  release: 0.08, hold: 0.07, reach: 0.25, nock: 0.42, half: 0.62, lower: 4, relax: 0.3, settle: 0.45, halfDraw: 0.5,
  side: 0.95, most: 1.35, anchor: [-0.05, -0.085, -0.03], cant: 0.14, kick: 0.2, fly: 0.07, ready: { by: 0.36, drop: 0.2, pitch: 0.4, cant: 0.4 },
  hook: [0.02, 0.012], grab: 0.12, reachBy: 0.985, poleL: 0.5, poleR: -2, poleQuiver: -2.2, curl: { string: 1.3, open: 0.15, quiver: 0.9 },
  sheathe: 1.5, stow: 0.3, lunge: 0.12, stay: 0.05, recover: 0.25, start: 0.45, poleSheath: 2.6,
  blade: {
    rapier: { from: [0.2, 0.03, -0.1], to: [0.47, -0.05, -0.03], guard: [0.3, 0.02, -0.3], pitch: [0.1, -0.03, 0.4], yaw: [0, -0.05, -0.1], pole: 0.3, turn: 0.75, lean: 0.3, in: 0.12, sink: 0.06, step: 0.22, lift: 0.05 },
    knife: { from: [0.26, 0.2, 0.08], to: [0.36, -0.2, -0.16], guard: [0.26, 0.04, -0.3], pitch: [0.5, 0.1, 0.55], yaw: [0.5, -0.9, -0.2], pole: 0.6, turn: 0.55, lean: 0.18, in: 0.07, sink: 0.04, step: 0.1, lift: 0.03 },
  },
  cast: 0.25, castOut: 0.5, castIn: 0.09, castHold: 0.45,
  spell: { from: [0.24, 0.04, -0.26], up: [0.36, 0, 0.02], low: [0.33, 0.22, -0.34], turn: 2.5, pole: 0.5, curl: 0.2, lean: 0.14, nod: 0.14, sink: 0.035 },
} as const;
const A = RANGER_ACT, NEVER = 99;

/**
 * What one Ranger's acts keep between frames: the seconds since its last shot, blow and cast began (`NEVER`: none), the anim last
 * seen; and what this frame's pose asks of the gear and the paint: `draw` (0 to 1), `arrow` (one is on the string), `inHand` (the
 * blade), `glow` (the cast's level, 0 to 1). `fight`, `armed`, `casting`, `thrust`: this frame's weights of the three acts' poses
 * and of the blow's body.
 */
export interface RangerActs { shot: number; blow: number; cast: number; lastAnim: number; lastAnimT: number; draw: number; arrow: boolean; inHand: boolean; glow: number; fight: number; armed: number; casting: number; thrust: number;
  /** Where the bow is when not in the hand, 0..1 each: slung on the `back` (in deep water), on the `ground` beside the hand (lying). */
  back: number; ground: number;
  /** 0..1: the bow lies in the resting hand (`RANGER_STANCE.gripRest`): standing still, no shot's arms. */
  rest: number }
export function newRangerActs(): RangerActs {
  return { shot: NEVER, blow: NEVER, cast: NEVER, lastAnim: ANIM.Idle, lastAnimT: 0, draw: 0, arrow: false, inHand: false, glow: 0, fight: 0, armed: 0, casting: 0, thrust: 0, back: 0, ground: 0, rest: 0 };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, w: number): number => a + (b - a) * w;
/** How far the thrust is out `t` s after the blow, and how far it is back on guard. */
const thrustOut = (t: number): number => { const u = 1 - clamp01(t / A.lunge); return A.start + (1 - A.start) * (1 - u * u); };
const thrustBack = (t: number): number => smooth(A.lunge + A.stay, A.lunge + A.recover, t);

/**
 * The acts' clocks and what they do to the trunk and the feet of `pose` (the shared motion's, just written). `tw`: the aim off the
 * legs' heading (rad, + to the right). True while an act's pose has weight: the arms are then `actArms`'.
 */
function actBody(s: BuiltIn, dt: number, first: boolean, a: RangerActs, mv: HumanMoved, tw: number, pose: HumanPose, ranged: 'bow' | 'longbow' | null, blade: 'rapier' | 'knife'): boolean {
  const step = dt > 0 ? dt : 0, begun = first || s.anim !== a.lastAnim || s.animT < a.lastAnimT - 1e-4;
  const shot = begun && s.anim === ANIM.Shoot && ranged !== null, blow = begun && s.anim === ANIM.Melee, cast = begun && s.anim === ANIM.Cast;
  a.shot = shot ? s.animT : Math.min(NEVER, a.shot + step);
  a.blow = blow ? s.animT : Math.min(NEVER, a.blow + step);
  a.cast = cast ? s.animT : Math.min(NEVER, a.cast + step);
  a.lastAnim = s.anim; a.lastAnimT = s.animT;
  // the right hand does one thing: a shot puts the blade away at once, a blow or a cast lets the string go
  if (shot) a.blow = NEVER;
  if (blow || cast) a.shot = Math.max(a.shot, A.lower + A.relax);
  const down = A.lower + A.relax, put = A.sheathe + A.stow;
  a.fight = 1 - smooth(down, down + A.settle, a.shot);
  a.armed = 1 - smooth(put, put + A.settle, a.blow);
  a.casting = smooth(0, A.castIn, a.cast) * (1 - smooth(A.cast + A.castOut * A.castHold, A.cast + A.castOut, a.cast));
  a.glow = smooth(0, A.cast, a.cast) * (1 - smooth(A.cast, A.cast + A.castOut, a.cast));
  a.thrust = thrustOut(a.blow) * (1 - thrustBack(a.blow));
  // off its feet (swimming, falling, lying) no act has the arms: the blade is in its sheath, no arrow on the string
  const feet = 1 - mv.loose;
  a.fight *= feet; a.armed *= feet; a.casting *= feet; a.thrust *= feet;
  a.inHand = a.blow < put && feet > 0.5;
  if (a.fight <= 0 || feet <= 0.5) { a.draw = 0; a.arrow = false; }

  const sp = pose.spine, hd = pose.head, h = pose.hips, dx = -Math.sin(tw), dz = Math.cos(tw);
  // shooting, the chest stands side-on to the aim (the bow arm's shoulder leads) and the head turns back to it
  const side = a.fight * Math.min(A.side, Math.max(0, A.most - tw));
  sp[0] += 0.4 * side; sp[3] += 0.6 * side; sp[6] -= 0.4 * side; hd[0] -= 0.6 * side;
  // the blow: the right shoulder comes forward, the trunk leans in over a step of the front foot
  if (a.thrust > 0) {
    const K = A.blade[blade], e = a.thrust, st = e * (1 - mv.gait);
    sp[0] -= 0.4 * K.turn * e; sp[3] -= 0.6 * K.turn * e; sp[6] += 0.5 * K.turn * e; hd[0] += 0.4 * K.turn * e;
    sp[1] += 0.45 * K.lean * e; sp[4] += 0.55 * K.lean * e; sp[7] -= 0.6 * K.lean * e;
    h[0] += dx * K.in * e; h[2] += dz * K.in * e; h[1] -= K.sink * e;
    pose.foot[0] += dx * K.step * st; pose.foot[2] += dz * K.step * st; pose.foot[1] += K.lift * 4 * st * (1 - st);
  }
  if (a.casting > 0) { const C = A.spell, c = a.casting; sp[1] += 0.45 * C.lean * c; sp[4] += 0.55 * C.lean * c; hd[1] += C.nod * c; h[1] -= C.sink * c; }
  return a.fight > 0 || a.armed > 0 || a.casting > 0;
}

// The arms' scratch. A hand's layers are laid one over the other: `CW` its wrist's point, `CR` its turn (blended as a matrix, made a
// turn again at the end), `POLE` its elbow's turn, `CURL` its fingers; `ON`: a layer has claimed it.
const CW = new Float64Array(6), CR = new Float64Array(18), POLE = new Float64Array(2), CURL = new Float64Array(2), ON = new Uint8Array(2);
const FR = new Float64Array(9), HR = new Float64Array(9), HL = new Float64Array(9), TR = new Float64Array(9), SHEATH = new Float64Array(9), OFF = new Float64Array(3);
/** The right hand's bind frame (columns: along the hand, the palm's way, the thumb's side). */
const HAND_R = new Float64Array([-SIN, -COS, 0, COS, -SIN, 0, 0, 0, 1]);
const frame = (o: Float64Array, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, zx: number, zy: number, zz: number): void => {
  o[0] = xx; o[1] = xy; o[2] = xz; o[3] = yx; o[4] = yy; o[5] = yz; o[6] = zx; o[7] = zy; o[8] = zz;
};
/** `o = a * transpose(b)`: the turn that carries the frame `b` onto the frame `a`. */
function onto(a: Float64Array, b: Float64Array, o: Float64Array): void {
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c] + a[3 + r] * b[3 + c] + a[6 + r] * b[6 + c];
}
/** `OFF` = the turn `m` (at `mo`) times the rest way from `from` to (x, y, z). */
function carried(m: Float64Array, mo: number, x: number, y: number, z: number): void {
  OFF[0] = m[mo] * x + m[mo + 3] * y + m[mo + 6] * z; OFF[1] = m[mo + 1] * x + m[mo + 4] * y + m[mo + 7] * z; OFF[2] = m[mo + 2] * x + m[mo + 5] * y + m[mo + 8] * z;
}
/** The least way a point at `q` off a shoulder must come back along the unit way (zx, zy, zz) to lie within `r` of it. */
function pullIn(qx: number, qy: number, qz: number, zx: number, zy: number, zz: number, r: number): number {
  const b = qx * zx + qy * zy + qz * zz, c = qx * qx + qy * qy + qz * qz - r * r;
  if (c <= 0 || b <= 0) return 0;
  const disc = b * b - c;
  return disc <= 0 ? b : b - Math.sqrt(disc);
}
/** Lays a layer over hand `k` (0 left, 1 right) with the weight `w`: its wrist at (x, y, z), its turn `R`, its elbow's turn and its fingers' curl. */
function lay(k: number, w: number, x: number, y: number, z: number, R: Float64Array, pole: number, curl: number): void {
  if (w <= 0) return;
  const q = k * 3, o = k * 9;
  CW[q] += (x - CW[q]) * w; CW[q + 1] += (y - CW[q + 1]) * w; CW[q + 2] += (z - CW[q + 2]) * w;
  for (let i = 0; i < 9; i++) CR[o + i] += (R[i] - CR[o + i]) * w;
  POLE[k] += (pole - POLE[k]) * w; CURL[k] += (curl - CURL[k]) * w; ON[k] = 1;
}

/**
 * The acts' arms, after the trunk is placed (`RIG.bs` holds the joints of the pose's first placing): the bow arm and the drawing
 * hand of a shot, the blade's hand, the casting hand, each laid over what the shared motion gave the arm by its act's weight. Writes
 * the claimed hands' points and turns into `pose`, and `a.draw` and `a.arrow`.
 */
function actArms(a: RangerActs, tw: number, pose: HumanPose, ranged: 'bow' | 'longbow' | null, blade: 'rapier' | 'knife'): void {
  const { wp, wr, at } = RIG.bs, hips = B.hips, chest = B.chest * 9, head = B.head;
  const dx = -Math.sin(tw), dz = Math.cos(tw), rx = -dz, rz = dx;
  const reach = A.reachBy * (RIG.p.upperArm + RIG.p.foreArm);
  const sl = B.upperArmL * 3, sr = B.upperArmR * 3, hl = B.handL * 3, hr = B.handR * 3;
  for (let k = 0; k < 2; k++) {
    const hb = k ? B.handR : B.handL;
    for (let i = 0; i < 3; i++) CW[k * 3 + i] = wp[hb * 3 + i];
    for (let i = 0; i < 9; i++) CR[k * 9 + i] = wr[hb * 9 + i];
    POLE[k] = 0; CURL[k] = pose.arm[k * 7 + 6]; ON[k] = 0;
  }
  const palmX = at[B.bowGrip * 3], palmY = at[B.bowGrip * 3 + 1], palmZ = at[B.bowGrip * 3 + 2];
  if (!ranged) { a.draw = 0; a.arrow = false; }

  // ---- the blade: thrust or cut, guard, and back to its sheath
  if (a.armed > 0) {
    const K = A.blade[blade], t = a.blow, s1 = thrustOut(t), s2 = thrustBack(t), v = smooth(A.sheathe, A.sheathe + A.stow, t);
    const f = mix(mix(K.from[0], K.to[0], s1), K.guard[0], s2), r = mix(mix(K.from[1], K.to[1], s1), K.guard[1], s2), u = mix(mix(K.from[2], K.to[2], s1), K.guard[2], s2);
    const pitch = mix(mix(K.pitch[0], K.pitch[1], s1), K.pitch[2], s2), yaw = mix(mix(K.yaw[0], K.yaw[1], s1), K.yaw[2], s2), cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sn = Math.sin(pitch);
    // the blade's frame: y along the blade, z (the knuckle bow, the edge) down across it, x their cross
    const bx = (dx * cy + rx * sy) * cp, by = sn, bz = (dz * cy + rz * sy) * cp;
    let zx = by * bx, zy = by * by - 1, zz = by * bz;
    const zl = Math.hypot(zx, zy, zz) || 1;
    zx /= zl; zy /= zl; zz /= zl;
    frame(FR, by * zz - bz * zy, bz * zx - bx * zz, bx * zy - by * zx, bx, by, bz, zx, zy, zz);
    euler(S.hand.turn[0], S.hand.turn[1], S.hand.turn[2], TURN); mul3(BASE_HAND, 0, TURN, 0, ROT);
    onto(FR, ROT, HR);
    carried(HR, 0, -palmX + S.hand.at[0] - at[hr], palmY + S.hand.at[1] - at[hr + 1], palmZ + S.hand.at[2] - at[hr + 2]);
    let px = wp[sr] + dx * f + rx * r - OFF[0], py = wp[sr + 1] + u - OFF[1], pz = wp[sr + 2] + dz * f + rz * r - OFF[2];
    if (v > 0) {
      // to the sheath: the blade's frame becomes the sheath's (on the hips), its grip the sheathed grip's place
      const H = S.sheath[blade];
      euler(H.turn[0], H.turn[1], H.turn[2], TURN); mul3(BASE_SHEATH, 0, TURN, 0, FR); mul3(wr, hips * 9, FR, 0, SHEATH);
      onto(SHEATH, ROT, TR);
      carried(wr, hips * 9, H.at[0] - at[hips * 3], H.at[1] - at[hips * 3 + 1], H.at[2] - at[hips * 3 + 2]);
      const gx = wp[hips * 3] + OFF[0], gy = wp[hips * 3 + 1] + OFF[1], gz = wp[hips * 3 + 2] + OFF[2];
      carried(TR, 0, -palmX + S.hand.at[0] - at[hr], palmY + S.hand.at[1] - at[hr + 1], palmZ + S.hand.at[2] - at[hr + 2]);
      px = mix(px, gx - OFF[0], v); py = mix(py, gy - OFF[1], v); pz = mix(pz, gz - OFF[2], v);
      for (let i = 0; i < 9; i++) HR[i] = mix(HR[i], TR[i], v);
    }
    lay(1, a.armed, px, py, pz, HR, mix(K.pole, A.poleSheath, v), S.armR[6] + 0.8);
  }

  // ---- the bow: the bow arm on the aim, the drawing hand on the string, at the quiver or flying back
  if (a.fight > 0 && ranged) {
    const W = BOW[ranged], t = a.shot;
    const near = smooth(A.release + A.hold, A.ready.by, t), up = t < A.nock ? 1 - near : smooth(A.nock, A.half, t);
    const kick = smooth(0, A.release, t) * (1 - smooth(A.release, A.reach, t));
    let draw = t < A.release ? 1 - smooth(0, A.release, t) : t < A.nock ? 0 : A.halfDraw * smooth(A.nock, A.half, t) * (1 - smooth(A.lower, A.lower + A.relax, t));
    // the bow's frame: z its back's way (the aim, pitched down while it is lowered), x to the archer's left, y up, canted to the right
    const ph = A.ready.pitch * (1 - up) + A.kick * kick, ct = A.cant + A.ready.cant * (1 - up), cp = Math.cos(ph), sn = Math.sin(ph), cc = Math.cos(ct), sc = Math.sin(ct);
    const zx = dx * cp, zy = -sn, zz = dz * cp, lx = dz, lz = -dx;
    const ux = zy * lz, uy = zz * lx - zx * lz, uz = -zy * lx;
    const xx = lx * cc + ux * sc, xy = uy * sc, xz = lz * cc + uz * sc, yx = ux * cc - lx * sc, yy = uy * cc, yz = uz * cc - lz * sc;
    frame(FR, xx, xy, xz, yx, yy, yz, zx, zy, zz);
    euler(S.grip.turn[0], S.grip.turn[1], S.grip.turn[2], TURN); mul3(BASE_GRIP, 0, TURN, 0, ROT);
    onto(FR, ROT, HL);
    // the anchor (a point of the face, carried by the head) and the bow's grip: at full draw the string's nock comes to the anchor
    carried(wr, head * 9, A.anchor[0] - at[head * 3], FACE.eyeL[1] + A.anchor[1] - at[head * 3 + 1], FACE.eyeL[2] + A.anchor[2] - at[head * 3 + 2]);
    const full = W.draw - W.nock[2];
    let gx = wp[head * 3] + OFF[0] + zx * full - yx * W.nock[1], gy = wp[head * 3 + 1] + OFF[1] - A.ready.drop * (1 - up) + zy * full - yy * W.nock[1], gz = wp[head * 3 + 2] + OFF[2] + zz * full - yz * W.nock[1];
    carried(HL, 0, palmX + S.grip.at[0] - at[hl], palmY + S.grip.at[1] - at[hl + 1], palmZ + S.grip.at[2] - at[hl + 2]);
    const ox = OFF[0], oy = OFF[1], oz = OFF[2];
    // the bow arm reaches no further than it is long: the bow comes nearer, and the draw is that much shorter
    const k1 = pullIn(gx - ox - wp[sl], gy - oy - wp[sl + 1], gz - oz - wp[sl + 2], zx, zy, zz, reach);
    gx -= zx * k1; gy -= zy * k1; gz -= zz * k1;
    const most = clamp01(1 - k1 / W.draw);
    draw = Math.min(draw, most);
    // the drawing hand: along the arrow, the palm to the archer's left, the string in its hooked fingers
    frame(FR, zx, zy, zz, xx, xy, xz, yx, yy, yz);
    onto(FR, HAND_R, HR);
    const fr = B.fingersR * 3;
    carried(HR, 0, at[fr] - at[hr] + HAND_R[0] * A.hook[0] + HAND_R[3] * A.hook[1], at[fr + 1] - at[hr + 1] + HAND_R[1] * A.hook[0] + HAND_R[4] * A.hook[1], at[fr + 2] - at[hr + 2]);
    const sx = OFF[0], sy = OFF[1], sz = OFF[2];
    // (the wrist with the string in the hand, at the draw `d`)
    let back = W.nock[2] - W.draw * draw;
    let nx = gx + yx * W.nock[1] + zx * back - sx, ny = gy + yy * W.nock[1] + zy * back - sy, nz = gz + yz * W.nock[1] + zz * back - sz;
    // and the drawing hand must reach the string: the bow comes in for the nocking
    const k2 = near * pullIn(nx - wp[sr], ny - wp[sr + 1], nz - wp[sr + 2], zx, zy, zz, reach);
    gx -= zx * k2; gy -= zy * k2; gz -= zz * k2; nx -= zx * k2; ny -= zy * k2; nz -= zz * k2;
    lay(0, a.fight, gx - ox, gy - oy, gz - oz, HL, A.poleL, S.bowArm[6]);
    // the right hand belongs to the bow unless a blow came after the last shot
    if (!(a.armed > 0 && a.blow < a.shot)) {
      let px = nx, py = ny, pz = nz, pole: number = A.poleR, curl: number = A.curl.string;
      if (t < A.nock) {
        // not on the string: where it let go at full draw, flying back; then at the quiver; then to the string
        back = W.nock[2] - W.draw * most - A.fly * smooth(0, A.release, t);
        const fx = gx + zx * k2 + yx * W.nock[1] + zx * back - sx, fy = gy + zy * k2 + yy * W.nock[1] + zy * back - sy, fz = gz + zz * k2 + yz * W.nock[1] + zz * back - sz;
        // the quiver's arrows (on the chest), and a hand that comes down on them from above
        euler(S.quiver.turn[0], S.quiver.turn[1], S.quiver.turn[2], TURN);
        const top = GEAR_BUILD.quiver.mouth + A.grab;
        carried(wr, chest, S.quiver.at[0] + TURN[3] * top - at[B.chest * 3], S.quiver.at[1] + TURN[4] * top - at[B.chest * 3 + 1], S.quiver.at[2] + TURN[5] * top - at[B.chest * 3 + 2]);
        const qx0 = wp[B.chest * 3] + OFF[0], qy0 = wp[B.chest * 3 + 1] + OFF[1], qz0 = wp[B.chest * 3 + 2] + OFF[2];
        frame(FR, 0, -0.78, -0.62, 0, -0.62, 0.78, -1, 0, 0);
        mul3(wr, chest, FR, 0, SHEATH); onto(SHEATH, HAND_R, TR);
        carried(TR, 0, at[fr] - at[hr], at[fr + 1] - at[hr + 1], at[fr + 2] - at[hr + 2]);
        const qx = qx0 - OFF[0], qy = qy0 - OFF[1], qz = qz0 - OFF[2];
        const go = smooth(A.release + A.hold, A.reach, t), come = smooth(A.reach, A.nock, t), q = go * (1 - come);
        px = mix(mix(fx, qx, go), nx, come); py = mix(mix(fy, qy, go), ny, come); pz = mix(mix(fz, qz, go), nz, come);
        for (let i = 0; i < 9; i++) HR[i] = mix(HR[i], TR[i], q);
        pole = mix(A.poleR, A.poleQuiver, q); curl = mix(mix(A.curl.open, A.curl.quiver, go), A.curl.string, come);
      }
      lay(1, a.fight, px, py, pz, HR, pole, curl);
    }
    const strung = t >= A.nock && t < A.lower + A.relax && !(a.armed > 0 && a.blow < a.shot);
    a.draw = strung || t < A.release ? draw : 0; a.arrow = strung;
  }

  // ---- the cast: the hand rises palm up, then sweeps low and turns over
  if (a.casting > 0) {
    const C = A.spell, t = a.cast, u1 = smooth(0, A.cast, t), u2 = smooth(A.cast, A.cast + A.castOut, t), be = C.turn * u2, cb = Math.cos(be), sb = Math.sin(be);
    const f = mix(mix(C.from[0], C.up[0], u1), C.low[0], u2), r = mix(mix(C.from[1], C.up[1], u1), C.low[1], u2), u = mix(mix(C.from[2], C.up[2], u1), C.low[2], u2);
    // along the hand the aim, the palm up, turning over to the left
    const px = -rx * sb, py = cb, pz = -rz * sb;
    frame(FR, dx, 0, dz, px, py, pz, -dz * py, dz * px - dx * pz, dx * py);
    onto(FR, HAND_R, HR);
    lay(1, a.casting, wp[sr] + dx * f + rx * r, wp[sr + 1] + u, wp[sr + 2] + dz * f + rz * r, HR, C.pole, C.curl);
  }

  // the claimed hands: the blended turn made a turn again, then the hand's angles
  for (let k = 0; k < 2; k++) {
    if (!ON[k]) continue;
    const o = k * 9, q = k * 6;
    let l = Math.hypot(CR[o], CR[o + 1], CR[o + 2]) || 1;
    const ax = CR[o] / l, ay = CR[o + 1] / l, az = CR[o + 2] / l, dot = CR[o + 3] * ax + CR[o + 4] * ay + CR[o + 5] * az;
    let bx = CR[o + 3] - ax * dot, by = CR[o + 4] - ay * dot, bz = CR[o + 5] - az * dot;
    l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
    const cz = ax * by - ay * bx, cy = az * bx - ax * bz;
    pose.handOn[k] = 1;
    pose.hand[q] = CW[k * 3]; pose.hand[q + 1] = CW[k * 3 + 1]; pose.hand[q + 2] = CW[k * 3 + 2];
    // (`euler`'s angles of the turn with the columns a, b, a x b: its pitch, yaw and roll)
    pose.hand[q + 3] = -Math.atan2(ay * bz - az * by, cz);
    pose.hand[q + 4] = Math.asin(Math.max(-1, Math.min(1, -cy)));
    pose.hand[q + 5] = Math.atan2(ay, by);
    pose.elbowOut[k] = POLE[k]; pose.arm[k * 7 + 6] = CURL[k];
  }
}

/** A solved arm's raise and swing (what `HumanPose.arm` would say of its upper arm), read from the placed joints: the cape hangs by them. */
function armAngles(pose: HumanPose): void {
  const { wp, wr } = RIG.bs, c = B.chest * 9;
  for (let k = 0; k < 2; k++) {
    if (!pose.handOn[k]) continue;
    const a = (k ? B.upperArmR : B.upperArmL) * 3, e = (k ? B.foreArmR : B.foreArmL) * 3, x = wp[e] - wp[a], y = wp[e + 1] - wp[a + 1], z = wp[e + 2] - wp[a + 2], l = Math.hypot(x, y, z) || 1;
    const ux = (wr[c] * x + wr[c + 1] * y + wr[c + 2] * z) / l, uy = (wr[c + 3] * x + wr[c + 4] * y + wr[c + 5] * z) / l, uz = (wr[c + 6] * x + wr[c + 7] * y + wr[c + 8] * z) / l;
    pose.arm[k * 7] = Math.asin(Math.max(-1, Math.min(1, (k ? -1 : 1) * ux))) - HUMAN.armOut;
    pose.arm[k * 7 + 1] = Math.atan2(uz, -uy);
  }
}
