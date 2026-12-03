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
//   body strains) and Sleep (slumped on its feet); last the hips sink as far as a planted foot needs to stay in the leg's reach.
// The arms are written as the rest of the pose; a figure's own act overwrites them afterwards.
//
// Frames: the world is tiles (x east, z south), a heading is world rad (the model's front goes to (cos, sin)); the pose is the
// skeleton's (skeleton.ts: builder units, left +x, up +y, front +z; a turn + to the figure's right).
import { ANIM, CONST, EFFECT, FLAG } from '../../generated/defs';
import { has } from '../../game/effectBits';
import type { BuiltIn } from '../built';
import { HUMAN, type HumanPose, type HumanRig } from './skeleton';
import type { HumanStyle } from './style';

/** The rows a human figure can be in. Only `stand`, `walk`, `entangled` and `sleep` are built so far; the water, fall and lying rows come with their task (#486 stage 4). */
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
} as const;
const P = HUMAN_MOTION;

/** What `humanMotion` hands back (the memory's own object). `face`: the legs' heading, the figure's yaw (world rad). `clock`: the anim's seconds, run on between snapshots. `speed`: units/s. `twist`: rad the trunk is turned from the legs toward the aim (+ to its right). For a figure's cloth: `turn` (rad/s the legs' heading turns), `ahead`, `aside` (units/s it travels forward and to its right), `gait` (0 standing, 1 going), `phase` (the cycle, 0..1: 0 the left foot lands), `hurt` (the jolt's level, 0..1) and its way `hurtAhead`, `hurtAside` (unit, the figure's frame). */
export interface HumanMoved { row: HumanRow; held: boolean; face: number; clock: number; speed: number; twist: number; turn: number; ahead: number; aside: number; gait: number; phase: number; hurt: number; hurtAhead: number; hurtAside: number }

/**
 * What one figure keeps between frames. `px`: game px per builder unit. The feet, [left, right]: `down`; `plant`, where it stands or
 * where it left the floor (world: x, z in builder units, heading rad, and the pitch it left with); `swing`, how far its step has come (0..1); `high`, that step's height.
 */
export interface HumanMem {
  px: number; started: boolean; t: number;
  aim: number; aimV: number; face: number; faceV: number; head: number; headV: number;
  lastX: number; lastZ: number; vx: number; vz: number; moving: boolean; back: boolean; gait: number; phase: number;
  down: Uint8Array; plant: Float64Array; swing: Float64Array; high: Float64Array; rested: number;
  shift: number; shiftTo: number; shiftAt: number; shifts: number; seed: number;
  hurtT: number; hurtDir: number; lastHurt: boolean; tangled: number; asleep: number;
  lastAnim: number; lastAnimT: number; seen: number;
  out: HumanMoved;
}

export function newHumanMem(px: number): HumanMem {
  return {
    px, started: false, t: 0, aim: 0, aimV: 0, face: 0, faceV: 0, head: 0, headV: 0,
    lastX: 0, lastZ: 0, vx: 0, vz: 0, moving: false, back: false, gait: 0, phase: 0,
    down: new Uint8Array(2), plant: new Float64Array(8), swing: new Float64Array(2), high: new Float64Array(2), rested: 0,
    shift: 0, shiftTo: 0, shiftAt: 0, shifts: 0, seed: 0,
    hurtT: -1, hurtDir: 0, lastHurt: false, tangled: 0, asleep: 0,
    lastAnim: ANIM.Idle, lastAnimT: 0, seen: 0,
    out: { row: 'stand', held: false, face: 0, clock: 0, speed: 0, twist: 0, turn: 0, ahead: 0, aside: 0, gait: 0, phase: 0, hurt: 0, hurtAhead: 0, hurtAside: 0 },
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
      if (moving && (c >= duty || off > 1.6 * over)) { m.down[k] = 0; m.swing[k] = 0; m.high[k] = mix(P.stepUp[0], P.stepUp[1], Math.min(1, q)); pl[w + 3] = pose.foot[f + 4]; }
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
  if (worst >= 0 && m.down[0] && m.down[1] && m.rested >= SH.rest) { m.down[worst] = 0; m.swing[worst] = 0; m.high[worst] = SH.up + 0.08 * Math.min(1, far); m.plant[worst * 4 + 3] = pose.foot[worst * 6 + 4]; }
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

  // a row's clock runs on by the client's own time between two snapshots
  m.seen = jump || s.anim !== m.lastAnim || s.animT !== m.lastAnimT ? 0 : Math.min(P.seen, m.seen + step);
  m.lastAnim = s.anim; m.lastAnimT = s.animT; m.started = true;
  out.row = asleep ? 'sleep' : tangled ? 'entangled' : moving ? 'walk' : 'stand';
  out.face = L; out.clock = s.animT + m.seen; out.speed = speed; out.twist = twist; out.turn = step > 0 ? wrap(L - faced) / step : 0;
  out.ahead = ahead; out.aside = aside; out.gait = g; out.phase = m.phase;
  return out;
}
