// The shared human motion (#486): what a snapshot says about a human figure (its place, aim, look, anim, flags, effects) turned into a
// `HumanPose`, on top of the figure's own standing stance and by its `HumanStyle`. The demon's method (demon/pose.ts): everything is
// read from the snapshot alone, every clock is the memory's own, the first sight and a long frame show the pose at once, Frozen and
// Petrified hold everything. Pure; a frame allocates nothing.
//
// How a frame is made (`humanMotion`):
// - The legs' heading (`face`, the figure's yaw) is not the aim. Going, the legs head where the figure moves (or the other way, when it
//   backs off from what it aims at); standing, they stay as they are. The trunk turns from the legs to the aim, up to `style.twist`;
//   only past that are the legs dragged along. So the chest is on the aim whenever the limit allows, and a mouse that wanders moves
//   the trunk, not the feet.
// - The feet are points in the world. A foot that is down stays where it was set until its step lifts it; in the air it travels to
//   where it lands next. Going, the steps follow a cycle that advances with the way really travelled (so the feet never slide and the
//   cadence is the speed's); at a run both feet are in the air between two steps. Standing, a foot that has come too far from its
//   place under the body (the figure was turned, or stopped mid-stride) takes one step back to it.
// - The trunk and the arms are the stance, going over to a runner's carriage with the gait's weight, with the cycle's bob, sway and
//   counter-turns on top; standing it breathes, shifts its weight now and then and its head wanders.
// - On top: the head follows `look`; the jolt of a blow (`FLAG.HURT`, the way the blow travelled); Entangled (the feet are held, the
//   body strains) and Sleep (slumped on its feet); then the hips sink as far as a planted foot needs to stay in the leg's reach.
// - Last, off its feet: wading (the arms are carried over the water), and the rows whose legs go by angles, not by foot points:
//   drowning (the drowning state without a swimmer's mode), swimming (`MOVE_MODE.Swim`), diving (`Under`), falling and lying (a
//   fallen hero). Each has its own eased weight and is laid whole over the pose (`lay`); the body is set by the water's height over
//   the foot (`BuiltIn.depth`), which the view eases.
// The arms are written as the rest of the pose; a figure's own act overwrites them afterwards.
//
// Frames: the world is tiles (x east, z south), a heading is world rad (the model's front goes to (cos, sin)); the pose is the
// skeleton's (skeleton.ts: builder units, left +x, up +y, front +z; a turn + to the figure's right).
import { ANIM, CONST, EFFECT, FLAG, MOVE_MODE } from '../../generated/defs';
import { has } from '../../game/effectBits';
import type { BuiltIn } from '../built';
import { HUMAN, type HumanPose, type HumanRig } from './skeleton';
import type { HumanStyle } from './style';

/** The rows a human figure can be in: what `HumanMoved.row` names. The rows off its feet (`wade` to `lying`) are laid over the others by their own weights. */
export type HumanRow = 'stand' | 'walk' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';

/**
 * Every number of the shared motion that is not a figure's style. Angles rad, lengths builder units, times s, rates 1/s.
 * - `maxDt`: a longer frame shows the pose at once. `seen`: how long a row's clock runs on past the last `animT`.
 * - `aimRate`, `faceRate`, `headRate`: the springs of the trunk's aim, the legs' heading and the head. `neck`: the most the head
 *   turns from the chest; `headShare`: the neck's share of that turn (the head takes the rest).
 * - `standTwist`: the share of `style.twist` the trunk may turn while it stands before the legs follow.
 * - `back`: [below, above] rad between the way it goes and its aim: above, the legs head the other way (it backs off); below, they head on again.
 * - `velRate`: how fast the measured speed follows; `go`: [stops under, goes over] units/s; `gaitRate`: the gait's weight.
 * - `pace`: the reference speed (units/s) at which the stride is `style.stride`; `strideBy`: the power the stride grows by with the
 *   speed; `strideMin`: its least share. `duty`: the share of a cycle a foot is down at a walk; `contact`: the longest way the body
 *   travels over a planted foot, in the leg's forward reach (which makes a run: the rest of the cycle the foot is in the air);
 *   `land`: the share of that way the foot is set ahead of its place.
 * - `runDrop`: the hips' height going, off the bind height; `give`: the most the hips sink so a planted foot stays in reach;
 *   `reach`: the longest a leg is stretched, a share of its length; `lean`: the forward lean at `pace` of a style that is not upright at all;
 *   `lost`: a foot further than this from where it should be is set anew at once (the figure leapt).
 * - `stepUp`, `kick`: [slow, at pace] the height of a step and how far the heel kicks up behind. `toeOut`: the feet's turn going.
 * - `shuffle`: a standing foot's step: `far` (units off its place, a turn counted `turn` units per rad) starts one, `for` s long,
 *   `up` high, `rest` s after the last landing before the next.
 * - `hipYaw`, `chestYaw`: the hips' turn with the stride and the shoulders' against it; `side`: units the hips go over the standing foot.
 * - `arm`: a runner's arm (raise, swing, twist, elbow, wristBend, wristTwist, curl); `elbow`: how far the elbow closes as the arm comes forward.
 * - `breath`: a breath's rate (rad/s). `shift`: the weight's shift (`x` the hips' way, `roll`, `yaw`, `dip` on the way). `wander`: the head's own slow turn and nod [rad, rad/s].
 * - `hurt`: the jolt: `for` s long, risen in `in`; the chest's, spine's and head's lean, the hips' `dip` and `push`, the arms' fling.
 * - `ease`: how fast Entangled and Sleep come and go. `tangle`, `sleep`: those rows' numbers.
 * - Off its feet. `off`: how fast each such row comes and goes (it is there or gone in 2 / rate s). `afloat`, `under`: the water over the foot of a swimmer and of a
 *   diver, in crowns, where the snapshot's `depth` is not told. An arm is `HumanPose.arm`'s seven, a leg (raise, swing, knee).
 * - `wade`: `deep` [from, to] units of water over the foot the arms rise through; their `raise`, `elbow`, and the `swing` they hold (by `hold`).
 * - `swim`: the head's pivot `chin` over the water; the trunk's `lean` (less by `lift` as the hands come in); the hips' place `ahead`
 *   and their `surge` back; `neck`: the neck's share of the head's turn back up; `rate` [still, fast] cycles/s, `fast` units/s; `at`:
 *   the cycle's points (the glide ends, the hands are out, the hands are in); the arms `reach`, `out`, `in`; the legs' `glide` and
 *   `tuck` (raise, swing, knee, the foot's pitch) and how wide they `whip`; `tread`: still in the water (the arms' `scull`, the legs' `kick` [swing, knee], `rate` rad/s, `bob`).
 * - `dive`: the trunk's `lean` going and `still`; the hips `under` the surface but no lower than `low` over the foot; the arms' `reach`; the legs' `kick`, `knee` [bend, more with the kick], `rate` rad/s, `toes`.
 * - `drown`: `deep` [from, to] crowns of water it starts to struggle through; `limp` [from, to] s into the state; the trunk `back`,
 *   the head thrown back (`gasp`), then the `slump` and the `nod`; the arms fighting (`arm`) and hanging (`hang`).
 * - `fall`: the trunk `back`, the head, the arms' middle. `lie`: the hips' place (`y` over the floor) and turns, the `spine`, `head`, arms, `leg` (left, right) and `foot` (yaw, pitch, toe each).
 */
export const HUMAN_MOTION = {
  maxDt: 0.1, seen: 0.25,
  aimRate: 18, faceRate: 9, headRate: 10, neck: 1.1, headShare: 0.4,
  standTwist: 0.7, back: [1.3, 1.9],
  velRate: 12, go: [0.4, 0.9], gaitRate: 7,
  pace: 7, strideBy: 0.6, strideMin: 0.3, duty: 0.62, contact: 2.2, land: 0.55,
  runDrop: 0.1, give: 0.12, reach: 0.992, lean: 0.36, lost: 1.5,
  stepUp: [0.06, 0.2], kick: [0.25, 1.15], toeOut: 0.06,
  shuffle: { far: 0.13, turn: 0.3, for: 0.2, up: 0.05, rest: 0.12 },
  hipYaw: 0.16, chestYaw: 0.28, side: 0.018,
  arm: [-0.36, 0, 0.25, 1.35, 0.05, 0.3, 0.7], elbow: 0.3,
  breath: 1.5, shift: { x: 0.045, roll: 0.05, yaw: 0.05, dip: 0.012 }, wander: [0.05, 0.37, 0.015, 0.23],
  hurt: { for: 0.42, in: 0.06, chest: 0.3, spine: 0.14, head: 0.22, dip: 0.045, push: 0.03, arms: 0.3 },
  ease: 7,
  tangle: { x: 0.03, z: 0.02, drop: 0.035, tug: 0.02, yaw: 0.1, lean: 0.1, strain: 0.08, roll: 0.07, turn: 0.08, arms: 0.22, elbow: 0.25, heel: 0.3, knee: 0.08 },
  sleep: { drop: 0.03, hips: -0.04, spine: 0.16, chest: 0.2, neck: 0.3, nod: 0.5, tilt: 0.12, arm: [-0.42, 0.04, 0.1, 0.22, 0, 0.2, 0.35], arms: 0.85, sway: 0.012, breath: 1.8, slow: 0.55 },
  off: { wade: 4, drown: 5, swim: 3.2, dive: 3.2, fall: 6, lie: 5 }, afloat: 0.46, under: 0.75,
  wade: { deep: [0.2, 0.5], raise: 0.4, swing: 0.2, hold: 0.5, elbow: 0.55 },
  swim: {
    chin: 0.02, lean: 1.2, lift: 0.12, ahead: 0.12, surge: 0.05, neck: 0.65, rate: [0.7, 1.05], fast: 3.5, at: [0.3, 0.52, 0.72],
    reach: [-0.55, 2.5, 0, 0.08, 0, 0, 0.1], out: [0.5, 2.45, -0.3, 0.45, 0, 0, 0.15], in: [0, 1.75, 1, 1.7, 0.2, 0, 0.3],
    glide: [0.05, -0.08, 0.06, 0.9], tuck: [0.5, 0.6, 1.7, -0.15], whip: 0.35,
    tread: { lean: 0.3, arm: [0.7, 0.9, 0.3, 0.75, 0, 0, 0.2], scull: 0.15, leg: [0.3, 0.75, 1.1], kick: [0.3, 0.4], rate: 5, bob: 0.02 },
  },
  dive: { lean: 1.72, still: 1.15, under: 0.75, low: 0.3, reach: [-0.5, 2.85, 0, 0.12, 0, 0, 0.1], kick: 0.32, knee: [0.2, 0.3], rate: 9, toes: 0.95, neck: -0.25, sway: 0.05 },
  drown: { deep: [0.3, 0.42], limp: [1.3, 2], back: -0.12, gasp: -0.5, slump: 0.22, nod: 0.55, arm: [0.9, 2.2, 0, 0.6, 0, 0, 0.1], hang: [0.75, 0.5, 0.2, 0.5, 0.2, 0, 0.3] },
  fall: { back: -0.3, neck: -0.3, arm: [1.2, 1.2, 0, 0.5, 0, 0, 0.05] },
  lie: {
    x: 0.08, y: 0.19, yaw: 0, lean: 0.05, roll: 1.45, spine: [0, 0.12, 0.03, 0.1, 0.15, 0.05, 0, 0.2, 0.25], head: [0.1, 0.1, 0.2],
    armL: [-0.75, 0.9, 0.2, 0.9, 0.2, 0, 0.4], armR: [-0.78, 1.5, 0, 0.3, 0, 0, 0.4],
    leg: [-0.15, 0.75, 1, -0.08, 0.25, 0.45], foot: [0, 0.5, 0, 0, 0.6, 0],
  },
} as const;
const P = HUMAN_MOTION;

/** What `humanMotion` hands back (the memory's own object). `face`: the legs' heading, the figure's yaw (world rad). `clock`: the anim's seconds, run on between snapshots. `speed`: units/s. `twist`: rad the trunk is turned from the legs toward the aim (+ to its right). For a figure's cloth: `turn` (rad/s the legs' heading turns), `ahead`, `aside` (units/s it travels forward and to its right), `gait` (0 standing, 1 going), `phase` (the cycle, 0..1: 0 the left foot lands), `hurt` (the jolt's level, 0..1) and its way `hurtAhead`, `hurtAside` (unit, the figure's frame). */
export interface HumanMoved { row: HumanRow; held: boolean; face: number; clock: number; speed: number; twist: number; turn: number; ahead: number; aside: number; gait: number; phase: number; hurt: number; hurtAhead: number; hurtAside: number;
  /** 0..1: how far it is off its feet (the most of the next three and of drowning); `afloat`: drowning, swimming or diving; `fall`; `lie`. */
  loose: number; afloat: number; fall: number; lie: number }

/**
 * What one figure keeps between frames. `px`: game px per builder unit. The feet, [left, right]: `down`; `plant`, where it stands or
 * where it left the floor (world: x, z in builder units, heading rad, and the pitch it left with); `swing`, how far its step has come (0..1); `high`, that step's height.
 */
export interface HumanMem {
  px: number; started: boolean; t: number;
  aim: number; aimV: number; face: number; faceV: number; head: number; headV: number;
  lastX: number; lastZ: number; vx: number; vz: number; moving: boolean; back: boolean; gait: number; phase: number;
  down: Uint8Array; plant: Float64Array; swing: Float64Array; high: Float64Array; rested: number; /** The feet's pitch of the last frame, as they stood on their points. */ pitch: Float64Array;
  shift: number; shiftTo: number; shiftAt: number; shifts: number; seed: number;
  hurtT: number; hurtDir: number; lastHurt: boolean; tangled: number; asleep: number;
  /** The weights of the rows off its feet (wade, drown, swim, dive, fall, lie) and the swim stroke's cycle (0..1). */
  rows: Float64Array; stroke: number; /** It came into the deep on the ground's mode (it cannot swim, or is held): under water it drowns, it does not dive. */ sunk: boolean;
  lastAnim: number; lastAnimT: number; seen: number;
  out: HumanMoved;
}

export function newHumanMem(px: number): HumanMem {
  return {
    px, started: false, t: 0, aim: 0, aimV: 0, face: 0, faceV: 0, head: 0, headV: 0,
    lastX: 0, lastZ: 0, vx: 0, vz: 0, moving: false, back: false, gait: 0, phase: 0,
    down: new Uint8Array(2), plant: new Float64Array(8), swing: new Float64Array(2), high: new Float64Array(2), rested: 0, pitch: new Float64Array(2),
    shift: 0, shiftTo: 0, shiftAt: 0, shifts: 0, seed: 0,
    hurtT: -1, hurtDir: 0, lastHurt: false, tangled: 0, asleep: 0, rows: new Float64Array(6), stroke: 0, sunk: false,
    lastAnim: ANIM.Idle, lastAnimT: 0, seen: 0,
    out: { row: 'stand', held: false, face: 0, clock: 0, speed: 0, twist: 0, turn: 0, ahead: 0, aside: 0, gait: 0, phase: 0, hurt: 0, hurtAhead: 0, hurtAside: 0, loose: 0, afloat: 0, fall: 0, lie: 0 },
  };
}

const TAU = 2 * Math.PI;
const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const S = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, w: number): number => a + (b - a) * w;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (x: number): number => x - Math.floor(x);
const hash = (n: number): number => frac(Math.sin(n * 12.9898 + 4.1) * 43758.5453);

/** A critically damped spring's step, exact for any `dt`: `x` (and its speed `v`) towards 0. The result is in `SX`, `SV`. */
let SX = 0, SV = 0;
function spring(x: number, v: number, rate: number, dt: number): void {
  const k = (v + rate * x) * dt, e = Math.exp(-rate * dt);
  SX = (x + k) * e; SV = (v - rate * k) * e;
}

/** A foot's place under the body this frame (scratch): world x, z, heading. */
const HOME = new Float64Array(6);

// ---------------------------------------------------------------- off its feet
/** The rows' places in `HumanMem.rows` (exported: a figure's own layer reads a row's weight by them). */
export const HUMAN_ROW = { wade: 0, drown: 1, swim: 2, dive: 3, fall: 4, lie: 5 } as const;
const WADE = HUMAN_ROW.wade, DROWN = HUMAN_ROW.drown, SWIM = HUMAN_ROW.swim, DIVE = HUMAN_ROW.dive, FALL = HUMAN_ROW.fall, LIE = HUMAN_ROW.lie;
/** A row's weight goes to `to` at an even pace (`rate` / 2 a second: no first step larger than the others); what is laid is its smoothstep (`LAID`). */
function ease(r: Float64Array, i: number, to: number, rate: number, step: number, jump: boolean): void {
  const most = 0.5 * rate * step, d = to - r[i];
  r[i] = jump || Math.abs(d) <= most ? to : r[i] + Math.sign(d) * most;
  LAID[i] = r[i] * r[i] * (3 - 2 * r[i]);
}
const LAID = new Float64Array(6);

/** A row's pose (scratch): the hips, spine, head and arms as `HumanPose`'s, the legs by angles (`HumanPose.leg`), the feet's (yaw, pitch, toe). */
const ROW = { hips: new Float64Array(6), spine: new Float64Array(9), head: new Float64Array(3), arm: new Float64Array(14), leg: new Float64Array(6), foot: new Float64Array(6) };
function clearRow(): void { ROW.hips.fill(0); ROW.spine.fill(0); ROW.head.fill(0); ROW.arm.fill(0); ROW.leg.fill(0); ROW.foot.fill(0); }
/** `ROW` laid over `pose` (whose legs go by angles) with the weight `w`. */
function lay(pose: HumanPose, w: number): void {
  for (let i = 0; i < 6; i++) pose.hips[i] += (ROW.hips[i] - pose.hips[i]) * w;
  for (let i = 0; i < 9; i++) pose.spine[i] += (ROW.spine[i] - pose.spine[i]) * w;
  for (let i = 0; i < 3; i++) pose.head[i] += (ROW.head[i] - pose.head[i]) * w;
  for (let i = 0; i < 14; i++) pose.arm[i] += (ROW.arm[i] - pose.arm[i]) * w;
  for (let i = 0; i < 6; i++) pose.leg[i] += (ROW.leg[i] - pose.leg[i]) * w;
  for (let k = 0; k < 2; k++) for (let i = 0; i < 3; i++) pose.foot[k * 6 + 3 + i] += (ROW.foot[k * 3 + i] - pose.foot[k * 6 + 3 + i]) * w;
  pose.kneeOut[0] *= 1 - w; pose.kneeOut[1] *= 1 - w;
}
/** One arm of `ROW` from a table of seven (`HumanPose.arm`'s order). */
function armOf(k: number, t: readonly number[]): void { for (let i = 0; i < 7; i++) ROW.arm[k * 7 + i] = t[i]; }
/** `a` going over to `b`, to `c` and back to `a` by the three steps `u1`, `u2`, `u3` (each 0..1, one after the other). */
const round3 = (a: number, b: number, c: number, u1: number, u2: number, u3: number): number => a + (b - a) * u1 + (c - b) * u2 + (a - c) * u3;

/**
 * Makes the legs of `pose` go by angles (`legFree`) in the attitude their foot points gave them: the thigh's raise and swing and the
 * knee's bend from the way hip to ankle, in the hips' frame, and the foot's yaw and pitch on top of the shin. Close, not exact (the
 * knee's turn out and the hips' roll are left out): the rows blend on from here.
 */
export function freeLegs(rig: HumanRig, pose: HumanPose): void {
  const h = pose.hips, hw = rig.p.hipWidth / 2, l1 = rig.p.thigh, l2 = rig.p.shin, ank = rig.p.ankle, ball = (HUMAN.ball - HUMAN.heel) * rig.p.foot;
  const legTop = ank + l2 + l1, cy = Math.cos(h[3]), sy = Math.sin(h[3]), cl = Math.cos(h[4]), sl = Math.sin(h[4]);
  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1, f = k * 6, p = pose.foot[f + 4], yw = pose.foot[f + 3];
    const backBy = ball * Math.cos(p) - ank * Math.sin(p), up = ank * Math.cos(p) + ball * Math.sin(p);
    const vx = pose.foot[f] + backBy * Math.sin(yw) - (h[0] + side * hw * cy), vy = pose.foot[f + 1] + up - (legTop + h[1] + side * hw * h[5]), vz = pose.foot[f + 2] - backBy * Math.cos(yw) - (h[2] + side * hw * sy);
    // the way hip to ankle in the hips' frame: to its left, up, ahead
    const vl = vx * cy + vz * sy, vf = -vx * sy + vz * cy, vu = vy * cl + vf * sl, va = -vy * sl + vf * cl;
    const d = clamp(Math.hypot(vl, vu, va), Math.abs(l1 - l2) + 1e-6, l1 + l2);
    const knee = Math.PI - Math.acos(clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1));
    const swing = Math.atan2(va, -vu) + Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    pose.legFree[k] = 1;
    pose.leg[k * 3] = Math.asin(clamp((side * vl) / d, -1, 1)); pose.leg[k * 3 + 1] = swing; pose.leg[k * 3 + 2] = knee;
    pose.foot[f + 3] = wrap(yw - h[3]); pose.foot[f + 4] = p - h[4] + swing - knee;
  }
}

/** The head pivot over the hips' in the bind pose: the trunk's length. */
const trunk = (rig: HumanRig): number => rig.p.crown - rig.p.head - rig.p.hip;

/** Swimming (`MOVE_MODE.Swim`): going, a breaststroke with the body near level and the head up; still, it treads water upright. `surf`: the water over its foot (units). */
function swimRow(t: number, c: number, g: number, surf: number, rig: HumanRig): void {
  const W = P.swim, T = W.tread;
  clearRow();
  // the stroke: the hands sweep out, come in under the chest and shoot ahead; the legs draw up as the hands come in and kick as they shoot
  const u1 = S(W.at[0], W.at[1], c), u2 = S(W.at[1], W.at[2], c), u3 = S(W.at[2], 1, c), tuck = u2 - u3, whip = Math.sin(Math.PI * u3);
  const lean = mix(T.lean, W.lean - W.lift * tuck, g), back = lean - 0.05;
  ROW.hips[1] = surf + W.chin - rig.p.hip - trunk(rig) * Math.cos(lean) + mix(T.bob * Math.sin(t * T.rate), W.lift * 0.3 * tuck, g);
  ROW.hips[2] = W.ahead * g - W.surge * g * tuck; ROW.hips[4] = lean; ROW.hips[5] = (1 - g) * 0.04 * Math.sin(t * T.rate * 0.5);
  ROW.spine[1] = 0.05; ROW.spine[4] = -0.1 * g; ROW.spine[7] = -W.neck * back; ROW.head[1] = -(1 - W.neck) * back + 0.1 * g;
  for (let k = 0; k < 2; k++) {
    const q = t * T.rate + k * Math.PI, j = k * 7, l = k * 3;
    for (let i = 0; i < 7; i++) ROW.arm[j + i] = mix(T.arm[i], round3(W.reach[i], W.out[i], W.in[i], u1, u2, u3), g);
    ROW.arm[j] += (1 - g) * T.scull * Math.sin(q * 0.5 + 1); ROW.arm[j + 1] += (1 - g) * T.scull * Math.cos(q * 0.5 + 1); ROW.arm[j + 3] += (1 - g) * T.scull * Math.sin(q * 0.5);
    ROW.leg[l] = mix(T.leg[0], mix(W.glide[0], W.tuck[0], tuck) + W.whip * whip, g);
    ROW.leg[l + 1] = mix(T.leg[1] + T.kick[0] * Math.sin(q), mix(W.glide[1], W.tuck[1], tuck), g);
    ROW.leg[l + 2] = mix(T.leg[2] + T.kick[1] * Math.cos(q), mix(W.glide[2], W.tuck[2], tuck), g);
    ROW.foot[l] = -0.35 * tuck * g; ROW.foot[l + 1] = mix(0.5, mix(W.glide[3], W.tuck[3], tuck), g);
  }
}

/** Diving (`MOVE_MODE.Under`): head down, the arms ahead, the legs kick; still, it hangs level in the water. */
function diveRow(t: number, g: number, surf: number, rig: HumanRig): void {
  const D = P.dive, T = P.swim.tread, lean = mix(D.still, D.lean, g);
  clearRow();
  ROW.hips[1] = Math.max(D.low, surf - D.under) - rig.p.hip + 0.02 * Math.sin(t * 1.7); ROW.hips[2] = 0.1 * g; ROW.hips[4] = lean;
  ROW.hips[5] = D.sway * g * Math.sin(t * D.rate * 0.5);
  ROW.spine[1] = 0.05; ROW.spine[4] = -0.08; ROW.spine[7] = D.neck; ROW.head[1] = D.neck * 0.5;
  for (let k = 0; k < 2; k++) {
    const q = t * mix(T.rate, D.rate, g) + k * Math.PI, j = k * 7, l = k * 3, kick = mix(0.45, 1, g);
    for (let i = 0; i < 7; i++) ROW.arm[j + i] = mix(T.arm[i], D.reach[i], g);
    ROW.arm[j] += (1 - g) * T.scull * Math.sin(q * 0.5 + 1) + 0.06 * g * Math.sin(q); ROW.arm[j + 1] += (1 - g) * T.scull * Math.cos(q * 0.5 + 1);
    ROW.leg[l] = 0.06; ROW.leg[l + 1] = D.kick * kick * Math.sin(q); ROW.leg[l + 2] = D.knee[0] + D.knee[1] * kick * (0.5 + 0.5 * Math.sin(q - 1.2));
    ROW.foot[l + 1] = D.toes; ROW.foot[l + 2] = 0;
  }
}

/** Drowning (the drowning state without a swimmer's mode): upright, it fights for the surface, and goes limp `P.drown.limp` s into the state (`at`). */
function drownRow(t: number, at: number): void {
  const D = P.drown, limp = S(D.limp[0], D.limp[1], at), wild = 1 - limp, slow = Math.sin(t * 0.9);
  clearRow();
  ROW.hips[0] = 0.03 * wild * Math.sin(t * 5.1) + 0.015 * limp * slow; ROW.hips[3] = 0.15 * wild * Math.sin(t * 3.3); ROW.hips[4] = mix(D.back, D.slump * 0.4, limp); ROW.hips[5] = 0.08 * wild * Math.sin(t * 4.3) + 0.05 * limp * slow;
  ROW.spine[1] = mix(-0.05, D.slump, limp); ROW.spine[4] = mix(-0.1, D.slump, limp); ROW.spine[3] = 0.2 * wild * Math.sin(t * 6.1);
  ROW.spine[7] = mix(D.gasp * 0.5, D.slump, limp); ROW.head[1] = mix(D.gasp * 0.5, D.nod, limp); ROW.head[2] = 0.15 * limp;
  for (let k = 0; k < 2; k++) {
    const j = k * 7, l = k * 3, q = k * Math.PI;
    for (let i = 0; i < 7; i++) ROW.arm[j + i] = mix(D.arm[i], D.hang[i], limp);
    ROW.arm[j] += wild * 0.45 * Math.sin(t * 9 + q) + limp * 0.06 * Math.sin(t * 0.7 + q); ROW.arm[j + 1] += wild * 0.5 * Math.sin(t * 7 + q * 0.6 + 1); ROW.arm[j + 3] += wild * 0.4 * Math.sin(t * 11 + q + 2);
    ROW.leg[l] = mix(0.15, 0.1, limp); ROW.leg[l + 1] = mix(0.2 + 0.4 * Math.sin(t * 8 + q), k ? 0.12 : 0.3, limp); ROW.leg[l + 2] = mix(0.7 + 0.4 * Math.sin(t * 8 + q + 1), k ? 0.35 : 0.6, limp);
    ROW.foot[l + 1] = mix(0.3, 0.7, limp);
  }
}

/** Falling: it goes down on its back, the arms and legs flail. */
function fallRow(t: number): void {
  const F = P.fall;
  clearRow();
  ROW.hips[3] = 0.2 * Math.sin(t * 2.3); ROW.hips[4] = F.back + 0.1 * Math.sin(t * 3.1); ROW.hips[5] = 0.14 * Math.sin(t * 3.7);
  ROW.spine[1] = -0.08; ROW.spine[4] = -0.12; ROW.spine[3] = 0.18 * Math.sin(t * 5.3); ROW.spine[7] = F.neck; ROW.head[1] = F.neck * 0.5; ROW.head[0] = 0.2 * Math.sin(t * 4.1);
  for (let k = 0; k < 2; k++) {
    const j = k * 7, l = k * 3, q = k * Math.PI;
    armOf(k, F.arm);
    ROW.arm[j] += 0.5 * Math.sin(t * 10 + q); ROW.arm[j + 1] += 0.65 * Math.sin(t * 8 + q * 0.7 + 1.3); ROW.arm[j + 3] += 0.4 * Math.sin(t * 12 + q + 2);
    ROW.leg[l] = 0.2 + 0.1 * Math.sin(t * 6 + q); ROW.leg[l + 1] = 0.35 + 0.6 * Math.sin(t * 9 + q); ROW.leg[l + 2] = 0.85 + 0.5 * Math.sin(t * 9 + q + 1.2);
    ROW.foot[l + 1] = 0.4;
  }
}

/** Lying (a fallen hero): on its right side, the right arm out ahead of it on the floor, the left one fallen across the chest, the upper knee drawn up. Still. */
function lieRow(rig: HumanRig): void {
  const Y = P.lie;
  clearRow();
  ROW.hips[0] = Y.x; ROW.hips[1] = Y.y - rig.p.hip; ROW.hips[3] = Y.yaw; ROW.hips[4] = Y.lean; ROW.hips[5] = Y.roll;
  ROW.spine.set(Y.spine); ROW.head.set(Y.head);
  armOf(0, Y.armL); armOf(1, Y.armR);
  ROW.leg.set(Y.leg); ROW.foot.set(Y.foot);
}

/**
 * One frame. Reads `stance` (the figure's own standing pose, whole: its feet's points are their places under the body) and writes
 * `pose` (everything but `extra`). While the figure is Frozen or Petrified nothing is written and `held` is true: `pose` keeps what
 * it showed. The result is the memory's own object, valid until the next call.
 */
export function humanMotion(s: BuiltIn, dt: number, m: HumanMem, style: HumanStyle, rig: HumanRig, stance: HumanPose, pose: HumanPose): HumanMoved {
  const out = m.out, first = !m.started;
  // frozen or stone: every clock of the figure stands still
  if (!first && (has(s.effects, EFFECT.Frozen) || has(s.effects, EFFECT.Petrified))) {
    // (its place and the blow's flag are still followed: a push or a blow while it is held is no run and no late jolt afterwards)
    m.aimV = m.faceV = m.headV = 0; m.lastX = (s.x * CONST.TILE) / m.px; m.lastZ = (s.z * CONST.TILE) / m.px; m.lastHurt = (s.flags & FLAG.HURT) !== 0;
    out.held = true; out.turn = 0;
    return out;
  }
  out.held = false;
  // the first sight and a long frame (the tab was away) show the pose at once: no spring, no step under way
  const jump = first || !(dt <= P.maxDt), step = jump || !(dt > 0) ? 0 : dt;
  const tangled = has(s.effects, EFFECT.Entangled), asleep = has(s.effects, EFFECT.Sleep), bound = tangled || asleep;
  const U = CONST.TILE / m.px, X = s.x * U, Z = s.z * U;
  if (first) { m.seed = hash(s.x * 7.3 + s.z * 13.1); m.shiftAt = style.shiftEvery[0] + m.seed * (style.shiftEvery[1] - style.shiftEvery[0]); }
  m.t += step;

  // how fast it really travels
  let went = 0;
  if (jump) {
    // first seen on its way: taken to run where it aims until its place has moved
    const v = first && s.anim === ANIM.Move && !bound ? P.pace : 0;
    m.vx = Math.cos(s.aim) * v; m.vz = Math.sin(s.aim) * v;
  } else if (step > 0) {
    const dx = X - m.lastX, dz = Z - m.lastZ, e = 1 - Math.exp(-step * P.velRate);
    went = Math.hypot(dx, dz);
    // a leap or a blink is no run: its way is not counted as speed
    if (went > P.lost) went = 0; else { m.vx += (dx / step - m.vx) * e; m.vz += (dz / step - m.vz) * e; }
  }
  m.lastX = X; m.lastZ = Z;
  const speed = Math.hypot(m.vx, m.vz), was = m.moving;
  m.moving = !bound && speed > P.go[was && !jump ? 0 : 1];
  const moving = m.moving, start = moving && (!was || jump);

  // the aim the trunk turns to, and the legs' heading
  if (jump) { m.aim = wrap(s.aim); m.aimV = 0; if (first) m.face = m.aim; }
  else { spring(wrap(m.aim - s.aim), m.aimV, P.aimRate, step); m.aim = wrap(s.aim + SX); m.aimV = SV; }
  let to = m.face;
  if (moving) {
    const way = Math.atan2(m.vz, m.vx), off = Math.abs(wrap(way - m.aim));
    if (off > P.back[1]) m.back = true; else if (off < P.back[0]) m.back = false;
    to = m.aim + clamp(wrap((m.back ? way + Math.PI : way) - m.aim), -style.twist, style.twist);
  } else if (!bound) { const lim = style.twist * P.standTwist; to = m.aim + clamp(wrap(m.face - m.aim), -lim, lim); }
  const faced = m.face;
  if (jump) { m.face = wrap(to); m.faceV = 0; }
  else { spring(wrap(m.face - to), m.faceV, P.faceRate, step); m.face = wrap(to + SX); m.faceV = SV; }
  const L = m.face, cL = Math.cos(L), sL = Math.sin(L), twist = clamp(wrap(m.aim - L), -style.twist, style.twist);

  // the gait: its weight, the stride at this speed, the share of a cycle a foot is down
  const g = (m.gait = jump ? (moving ? 1 : 0) : m.gait + ((moving ? 1 : 0) - m.gait) * (1 - Math.exp(-step * P.gaitRate)));
  const q = clamp(speed / P.pace, 0, 1.25), q1 = 0.5 + 0.5 * Math.min(1, q);
  const stride = style.stride * Math.max(P.strideMin, Math.pow(speed / P.pace, P.strideBy));
  const legLen = (rig.p.thigh + rig.p.shin) * P.reach, legTop = rig.p.ankle + rig.p.shin + rig.p.thigh;
  const hipH = legTop + mix(stance.hips[1], -P.runDrop, g) - rig.p.ankle;
  const over = Math.min(P.duty * stride, P.contact * Math.sqrt(Math.max(0.01, legLen * legLen - hipH * hipH))), duty = over / stride;
  const ux = speed > 1e-6 ? m.vx / speed : cL, uz = speed > 1e-6 ? m.vz / speed : sL;
  const ahead = m.vx * cL + m.vz * sL, aside = -m.vx * sL + m.vz * cL;
  // setting off, the foot that is further ahead is mid-step on the floor and the other one swings through
  if (start) {
    const lead = jump ? 0 : (m.plant[0] - m.plant[4]) * ux + (m.plant[2] - m.plant[6]) * uz >= 0 ? 0 : 1;
    m.phase = frac(duty / 2 - 0.5 * lead + 1);
  }
  const dphi = moving ? went / stride : 0;
  m.phase = frac(m.phase + dphi);
  m.rested += step;

  // the feet
  const SH = P.shuffle, toes = style.toes * q1;
  let worst = -1, far: number = SH.far;
  for (let k = 0; k < 2; k++) {
    const side = k ? -1 : 1, f = k * 6, w = k * 4, pl = m.plant;
    // its place under the body: the stance's, going over to the track's line
    const hx = mix(stance.foot[f], (side * style.track) / 2, g), hz = mix(stance.foot[f + 2], 0, g), hyaw = L + mix(stance.foot[f + 3], -side * P.toeOut, g);
    let tx = X + hz * cL + hx * sL, tz = Z + hz * sL - hx * cL;
    const c = frac(m.phase + 0.5 * k), restPitch = mix(stance.foot[f + 4], toes * 0.3, g);
    // going, it lands ahead of its place, so the body passes over it while it is down
    if (moving) { tx += ux * over * P.land; tz += uz * over * P.land; }
    // (a foot left far behind, by a leap or a blink of the figure, is set anew like one seen for the first time)
    if (jump || Math.hypot(pl[w] - tx, pl[w + 2] - tz) > P.lost + (m.down[k] ? 0 : stride)) {
      // shown at once: down where this point of its cycle has it, or in the air on its way
      if (!moving || c < duty) { m.down[k] = 1; pl[w] = tx - ux * c * stride * (moving ? 1 : 0); pl[w + 1] = hyaw; pl[w + 2] = tz - uz * c * stride * (moving ? 1 : 0); pl[w + 3] = restPitch; m.swing[k] = 0; }
      else { const gone = over + (c - duty) * stride; m.down[k] = 0; pl[w] = tx - ux * gone; pl[w + 1] = hyaw; pl[w + 2] = tz - uz * gone; pl[w + 3] = toes; m.swing[k] = (c - duty) / (1 - duty); m.high[k] = mix(P.stepUp[0], P.stepUp[1], Math.min(1, q)); }
    } else if (m.down[k]) {
      const off = Math.hypot(pl[w] - tx, pl[w + 2] - tz);
      // going: its share of the cycle is over, or the body has left it behind
      if (moving && (c >= duty || off > 1.6 * over)) { m.down[k] = 0; m.swing[k] = 0; m.high[k] = mix(P.stepUp[0], P.stepUp[1], Math.min(1, q)); pl[w + 3] = m.pitch[k]; }
      else if (!moving && !bound) { const e = off + SH.turn * Math.abs(wrap(pl[w + 1] - hyaw)); if (e > far) { far = e; worst = k; } }
    } else if (moving) {
      if (c < duty) { m.down[k] = 1; pl[w] = tx - ux * c * stride; pl[w + 1] = hyaw; pl[w + 2] = tz - uz * c * stride; m.rested = 0; }
      else m.swing[k] += (1 - m.swing[k]) * Math.min(1, dphi / (1 - c + dphi + 1e-9));
    } else {
      m.swing[k] += step / SH.for;
      if (m.swing[k] >= 1) { m.down[k] = 1; pl[w] = tx; pl[w + 1] = hyaw; pl[w + 2] = tz; m.rested = 0; }
    }
    HOME[k * 3] = tx; HOME[k * 3 + 1] = hyaw; HOME[k * 3 + 2] = tz;
  }
  // standing: the foot that is furthest from its place steps back to it, one foot at a time
  if (worst >= 0 && m.down[0] && m.down[1] && m.rested >= SH.rest) { m.down[worst] = 0; m.swing[worst] = 0; m.high[worst] = SH.up + 0.08 * Math.min(1, far); m.plant[worst * 4 + 3] = m.pitch[worst]; }
  // (the heel kicks up only as far as it runs the way its legs head: going sideways the feet stay low)
  const fwd = Math.pow(Math.max(0, ux * cL + uz * sL), 2) * g;
  for (let k = 0; k < 2; k++) {
    const f = k * 6, w = k * 4, pl = m.plant, c = frac(m.phase + 0.5 * k);
    let wx = pl[w], wz = pl[w + 2], yaw = pl[w + 1], y = 0, pitch: number, toe: number;
    const restPitch = mix(stance.foot[f + 4], toes * 0.3, g), restToe = mix(stance.foot[f + 5], toes * 0.3, g);
    if (m.down[k]) {
      // the heel rises through the step: it pushes off the ball of the foot
      const cc = c < duty ? c / duty : 0;
      pitch = mix(restPitch, toes, cc * cc * g); toe = mix(restToe, toes, cc * cc * g);
    } else {
      const u = clamp(m.swing[k], 0, 1), e = u * u * (3 - 2 * u), lift = Math.sin(Math.PI * Math.pow(u, 0.75));
      wx += (HOME[k * 3] - wx) * e; wz += (HOME[k * 3 + 2] - wz) * e; yaw += wrap(HOME[k * 3 + 1] - yaw) * e;
      y = m.high[k] * lift;
      // the heel kicks up behind and the foot comes through under the knee
      pitch = mix(pl[w + 3], restPitch, u) + mix(P.kick[0], P.kick[1], Math.min(1, q)) * fwd * Math.pow(Math.sin(Math.PI * Math.pow(u, 0.8)), 2) + 0.25 * lift * (1 - g);
      toe = mix(pl[w + 3], restToe, u) * (1 - lift * 0.7);
    }
    const dx = wx - X, dz = wz - Z;
    pose.foot[f] = dx * sL - dz * cL; pose.foot[f + 1] = y; pose.foot[f + 2] = dx * cL + dz * sL;
    pose.foot[f + 3] = wrap(yaw - L); pose.foot[f + 4] = pitch; pose.foot[f + 5] = toe;
    pose.kneeOut[k] = mix(stance.kneeOut[k], 0.05, g);
  }

  // the trunk and the arms: the stance, going over to a runner's carriage
  const h = pose.hips, sp = pose.spine, hd = pose.head, a = pose.arm, keep = 1 - 0.85 * g;
  const lean = P.lean * (1 - style.upright) * Math.min(1, q);
  h[0] = stance.hips[0] * (1 - g); h[1] = mix(stance.hips[1], -P.runDrop, g); h[2] = mix(stance.hips[2], 0.02, g);
  h[3] = stance.hips[3] * (1 - g); h[4] = mix(stance.hips[4], lean * 0.4, g); h[5] = stance.hips[5] * (1 - g);
  for (let i = 0; i < 9; i++) sp[i] = stance.spine[i] * keep;
  sp[1] += lean * 0.3 * g; sp[4] += lean * 0.3 * g; sp[7] -= lean * 0.55 * g;
  for (let i = 0; i < 3; i++) hd[i] = stance.head[i] * (1 - 0.7 * g);
  for (let i = 0; i < 14; i++) a[i] = mix(stance.arm[i], P.arm[i % 7], g);
  pose.handOn.set(stance.handOn); pose.hand.set(stance.hand); pose.elbowOut.set(stance.elbowOut); pose.legFree.fill(0); pose.leg.fill(0);
  // the cycle: the hips are lowest over the planted foot and turn with the leg that comes forward; shoulders and arms go against them
  const wv = TAU * m.phase, mid = wv - Math.PI * duty, lead = Math.cos(wv), stand = Math.cos(mid), G = g * q1;
  h[1] -= style.bounce * G * Math.cos(2 * mid); h[4] += 0.03 * G * Math.cos(2 * mid);
  h[3] += P.hipYaw * G * lead; h[5] += style.sway * G * stand; h[0] += P.side * G * stand;
  sp[0] -= P.chestYaw * 0.5 * G * lead; sp[3] -= P.chestYaw * 0.5 * G * lead; sp[2] -= style.sway * 0.6 * G * stand;
  const swung = Math.cos(wv + 0.3) * G;
  a[1] -= style.armSwing * swung; a[3] -= P.elbow * swung; a[7 + 1] += style.armSwing * swung; a[7 + 3] += P.elbow * swung;
  // the trunk turns from the legs to the aim
  sp[0] += 0.4 * twist; sp[3] += 0.6 * twist;

  // standing: it breathes, shifts its weight now and then, and its head wanders
  const sleepW = (m.asleep = jump ? (asleep ? 1 : 0) : m.asleep + ((asleep ? 1 : 0) - m.asleep) * (1 - Math.exp(-step * P.ease)));
  const tangleW = (m.tangled = jump ? (tangled ? 1 : 0) : m.tangled + ((tangled ? 1 : 0) - m.tangled) * (1 - Math.exp(-step * P.ease)));
  const still = 1 - g, awake = 1 - sleepW, Z0 = P.sleep;
  const br = Math.sin(m.t * P.breath * mix(1, Z0.slow, sleepW)) * style.breath * mix(1, Z0.breath, sleepW) * (0.4 + 0.6 * still);
  sp[4] -= br; sp[1] += 0.5 * br; a[0] += 0.25 * br; a[7] += 0.25 * br;
  if (!jump && !bound && !moving && m.t >= m.shiftAt) { m.shiftTo = 1 - m.shiftTo; m.shifts++; m.shiftAt = m.t + style.shiftEvery[0] + hash(m.seed + m.shifts) * (style.shiftEvery[1] - style.shiftEvery[0]); }
  m.shift += (m.shiftTo - m.shift) * (jump ? 1 : 1 - Math.exp(-step * style.settle));
  const sh = m.shift * still * (1 - tangleW), W = P.shift;
  h[0] += W.x * sh; h[5] += W.roll * sh; h[3] -= W.yaw * sh; h[1] -= W.dip * Math.sin(Math.PI * m.shift) * still; sp[2] -= 0.6 * W.roll * sh;
  hd[0] += P.wander[0] * Math.sin(m.t * P.wander[1] + 1 + m.seed * 6) * still * awake; hd[1] += P.wander[2] * Math.sin(m.t * P.wander[3] + m.seed * 4) * still * awake;

  // the head alone follows the look, eased into and out of every turn
  const want = s.look === null ? 0 : clamp(wrap(s.look - L) - twist, -P.neck, P.neck) * awake;
  if (jump) { m.head = want; m.headV = 0; } else { spring(m.head - want, m.headV, P.headRate, step); m.head = want + SX; m.headV = SV; }
  sp[6] += P.headShare * m.head; hd[0] += (1 - P.headShare) * m.head;

  // Entangled: the feet are held, the body strains against the roots
  if (tangleW > 1e-4) {
    const A = P.tangle, w = tangleW, p1 = Math.sin(m.t * 5.3), p2 = Math.sin(m.t * 3.1 + 1.3), tug = Math.pow(Math.max(0, Math.sin(m.t * 2.1)), 3);
    h[0] += w * A.x * p2; h[2] += w * A.z * p1; h[1] -= w * (A.drop + A.tug * tug); h[3] += w * A.yaw * p2; h[4] += w * 0.5 * A.lean;
    sp[1] += w * (A.lean + A.strain * tug); sp[2] += w * A.roll * p1; sp[3] += w * A.turn * Math.sin(m.t * 2.6);
    for (let k = 0; k < 2; k++) {
      const heel = w * A.heel * Math.max(0, k ? -p1 : p1);
      a[k * 7] += w * (A.arms + 0.1 * tug); a[k * 7 + 3] += w * A.elbow;
      pose.foot[k * 6 + 4] += heel; pose.foot[k * 6 + 5] += heel; pose.kneeOut[k] += w * A.knee;
    }
  }
  // Sleep: slumped on its feet, the head down, the arms hanging
  if (sleepW > 1e-4) {
    const w = sleepW;
    h[1] -= w * Z0.drop; h[4] += w * Z0.hips; sp[1] += w * Z0.spine; sp[4] += w * Z0.chest; sp[7] += w * Z0.neck;
    hd[0] *= 1 - w; hd[1] = mix(hd[1], Z0.nod, w); hd[2] += w * Z0.tilt;
    for (let i = 0; i < 14; i++) a[i] = mix(a[i], Z0.arm[i % 7], w * Z0.arms);
    h[0] += w * Z0.sway * Math.sin(m.t * 0.8); sp[2] += w * 0.02 * Math.sin(m.t * 0.8 + 1);
  }

  // the jolt of a blow: the body gives the way the blow travelled, the head whips after it
  const hurtNow = (s.flags & FLAG.HURT) !== 0, H = P.hurt;
  if (hurtNow && !m.lastHurt && !first) { m.hurtT = s.hurtDir === null ? -1 : 0; m.hurtDir = s.hurtDir ?? L + Math.PI; } else if (m.hurtT >= 0) m.hurtT += step;
  if (m.hurtT >= H.for || jump) m.hurtT = -1;
  m.lastHurt = hurtNow;
  out.hurt = 0;
  if (m.hurtT >= 0) {
    const k = S(0, H.in, m.hurtT) * (1 - S(H.in, H.for, m.hurtT)), early = S(0, H.in, m.hurtT) * (1 - S(H.in, 0.2, m.hurtT));
    const rel = m.hurtDir - L, fx = Math.cos(rel), fr = Math.sin(rel);
    sp[4] += H.chest * fx * k; sp[5] += H.chest * fr * k; sp[1] += H.spine * fx * k; sp[2] += H.spine * fr * k;
    sp[7] -= H.head * fx * (2 * early - k); sp[8] -= H.head * fr * (2 * early - k);
    h[1] -= H.dip * k; h[2] += H.push * fx * k; h[0] -= H.push * fr * k;
    a[0] += H.arms * k; a[7] += H.arms * k; a[3] += 0.2 * k; a[7 + 3] += 0.2 * k;
    out.hurt = k; out.hurtAhead = fx; out.hurtAside = fr;
  }

  // the hips sink as far as a planted foot needs to stay in the leg's reach; a foot in the air is drawn in
  const hw = rig.p.hipWidth / 2, ank = rig.p.ankle, ball = (HUMAN.ball - HUMAN.heel) * rig.p.foot;
  let drop = 0;
  for (let pass = 0; pass < 2; pass++) for (let k = 0; k < 2; k++) {
    if ((pass === 0) !== (m.down[k] === 1)) { if (pass === 0 && k === 1) { drop = clamp(drop, 0, P.give); h[1] -= drop; } continue; }
    const side = k ? -1 : 1, f = k * 6, p = pose.foot[f + 4], yw = pose.foot[f + 3];
    const backBy = ball * Math.cos(p) - ank * Math.sin(p), up = ank * Math.cos(p) + ball * Math.sin(p);
    const ax = pose.foot[f] + backBy * Math.sin(yw), ay = pose.foot[f + 1] + up, az = pose.foot[f + 2] - backBy * Math.cos(yw);
    const jx = h[0] + side * hw * Math.cos(h[3]), jy = legTop + h[1] + side * hw * h[5], jz = h[2] + side * hw * Math.sin(h[3]);
    const flat = Math.hypot(ax - jx, az - jz);
    if (pass === 0) drop = Math.max(drop, jy - ay - Math.sqrt(Math.max(0, legLen * legLen - flat * flat)));
    else {
      const d = Math.hypot(flat, jy - ay);
      if (d > legLen) { const r = legLen / d; pose.foot[f] += (jx - ax) * (1 - r); pose.foot[f + 1] += (jy - ay) * (1 - r); pose.foot[f + 2] += (jz - az) * (1 - r); }
    }
    if (pass === 0 && k === 1) { drop = clamp(drop, 0, P.give); h[1] -= drop; }
  }

  // (the pitch a foot shows on the floor is kept: off its feet the pose's own is told on top of the shin)
  m.pitch[0] = pose.foot[4]; m.pitch[1] = pose.foot[10];
  // off its feet (wading, drowning, swimming, diving, falling, lying): each row is laid over the pose by its own eased weight
  const RW = m.rows, R = LAID, crown = rig.p.crown, deep = s.depth === undefined ? -1 : s.depth * U;
  const lying = s.fallen === true, falling = !lying && s.falling === true, wet = !lying && !falling;
  const swims = wet && s.mode === MOVE_MODE.Swim, under = wet && s.mode === MOVE_MODE.Under;
  // a head that went under from the ground's mode is a drowner's (the server sends `Under` for it too), one from swimming a diver's
  if (swims || !wet || (!under && s.swim == null)) m.sunk = false; else if (!under) m.sunk = true;
  const dives = under && !m.sunk;
  // (a figure in the drowning state stands on the bed while the water is shallow: it struggles once it floats)
  const drowns = under && m.sunk ? 1 : wet && !swims && !dives && s.swim != null ? (deep < 0 ? 1 : S(P.drown.deep[0] * crown, P.drown.deep[1] * crown, deep)) : 0;
  const wades = wet && !swims && !dives && deep > 0 ? S(P.wade.deep[0], P.wade.deep[1], deep) * (1 - drowns) : 0;
  ease(RW, WADE, wades, P.off.wade, step, jump); ease(RW, DROWN, drowns, P.off.drown, step, jump); ease(RW, SWIM, swims ? 1 : 0, P.off.swim, step, jump);
  ease(RW, DIVE, dives ? 1 : 0, P.off.dive, step, jump); ease(RW, FALL, falling ? 1 : 0, P.off.fall, step, jump); ease(RW, LIE, lying ? 1 : 0, P.off.lie, step, jump);
  const loose = Math.max(R[DROWN], R[SWIM], R[DIVE], R[FALL], R[LIE]);
  // the stroke's cycle runs with the way it swims
  m.stroke = frac(m.stroke + step * mix(P.swim.rate[0], P.swim.rate[1], Math.min(1, speed / P.swim.fast)));
  if (R[WADE] > 1e-4) {
    // the arms are carried over the water and swing less
    const w = R[WADE], A = P.wade;
    for (let k = 0; k < 2; k++) { const j = k * 7; a[j] += w * A.raise; a[j + 1] = mix(a[j + 1], A.swing, w * A.hold); a[j + 3] += w * A.elbow; }
  }
  if (loose > 1e-4) {
    // the legs go by angles from here on: first what they showed on their feet, then each row over it
    freeLegs(rig, pose);
    const surf = deep >= 0 ? deep : -1;
    if (R[DROWN] > 1e-4) { drownRow(m.t, s.swim ?? 0); lay(pose, R[DROWN]); }
    if (R[SWIM] > 1e-4) { swimRow(m.t, m.stroke, g, surf >= 0 ? surf : P.afloat * crown, rig); lay(pose, R[SWIM]); }
    if (R[DIVE] > 1e-4) { diveRow(m.t, g, surf >= 0 ? surf : P.under * crown, rig); lay(pose, R[DIVE]); }
    if (R[FALL] > 1e-4) { fallRow(m.t + m.seed * 9); lay(pose, R[FALL]); }
    if (R[LIE] > 1e-4) { lieRow(rig); lay(pose, R[LIE]); }
  }

  // a row's clock runs on by the client's own time between two snapshots
  m.seen = jump || s.anim !== m.lastAnim || s.animT !== m.lastAnimT ? 0 : Math.min(P.seen, m.seen + step);
  m.lastAnim = s.anim; m.lastAnimT = s.animT; m.started = true;
  out.row = lying ? 'lying' : falling ? 'fall' : dives ? 'dive' : swims ? 'swim' : drowns > 0.5 ? 'drown' : wades > 0.5 ? 'wade' : asleep ? 'sleep' : tangled ? 'entangled' : moving ? 'walk' : 'stand';
  out.loose = loose; out.afloat = Math.max(R[DROWN], R[SWIM], R[DIVE]); out.fall = R[FALL]; out.lie = R[LIE];
  out.face = L; out.clock = s.animT + m.seen; out.speed = speed; out.twist = twist; out.turn = step > 0 ? wrap(L - faced) / step : 0;
  out.ahead = ahead; out.aside = aside; out.gait = g; out.phase = m.phase;
  return out;
}
