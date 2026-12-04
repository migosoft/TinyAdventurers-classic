// The Paladin's acts (#493 stage 3): the strokes of Strike and Smite, Judgement's thrust, the cast and the Revivification Ritual's kneel, laid
// over the shared motion's pose. This module is the machinery (the acts' memory and clocks, the trunk and feet, the hand points solved into
// arms); every number of the look is in `PALADIN_ACT`. Pure, allocates nothing per call; the scratch is this module's (as `ranger/pose.ts`'s acts).
//
// Frames: builder units, left +x, up +y, front +z (../human/skeleton.ts). A hand's place is [ahead, to the right, up] of the right shoulder,
// ahead being the aim. A blade's direction is `pitch` (+ the point up) and `yaw` (+ to the right) off the aim, `roll` its flat's turn
// about its own length.
// This file imports nothing from `./pose` at load time (pose.ts imports this file): the hand's hold turn comes in as an argument.
import { ANIM } from '../../generated/defs';
import type { BuiltIn } from '../built';
import { CAST_RELEASE, CAST_START, castPhase } from '../castPhase';
import { euler, mul3 } from '../skin/bones';
import { HUMAN, type HumanPose } from '../human/skeleton';
import type { HumanMoved } from '../human/motion';
import { B, GRIP_L, RIG } from './body';

/**
 * The acts' numbers (#493 stage 3). Times are seconds after the act's start (the server's anim began), angles rad, lengths builder units.
 * A hand's six numbers `P6` are [ahead, right, up, pitch, yaw, roll] (the place and the blade's direction at that instant of the act).
 * POSE VALUES: FIRST PLACEHOLDERS, FABLE SETS THEM (the Ranger's rapier numbers copied as a start; the timings are the plan's).
 *
 * Strike and Smite (`Anim::Melee`, both alike). Each blow begins `wind` s with the hand going from `guard` to the stroke's `from`, then
 * `cut` s to `to` (gathering speed), `follow` s on to `through` (easing out), `recover` s back to `guard`; the sword stays on guard until `guard` s after the blow began,
 * then the arm goes back to the stance in `settle`. `strokes` are three variants (0 a down cut, 1 a rising back cut, 2 a level cut) that a
 * counter steps through with each new blow. Per stroke: `from`, `to`, `through` (P6), `pole` (the elbow's turn), the trunk's `turn` (the
 * right shoulder comes forward) and `lean`, how far the hips go `in` and `sink`, the front foot's `step` and its `lift` on the way,
 * `nod` the head's nod, and `pull` the shield arm's [raise, swing, twist, elbow] pulled back to balance (when it carries the shield).
 * `blend`: s a new act's hand takes to leave where the last one's hand was.
 *
 * Judgement (`Anim::Shoot`): the thrust goes from `back` (P6: the hilt drawn back beside the chest, the blade already along the aim) to
 * `point`; at the release the sword is at once `start` of that way out (so the bolt leaves a tip that points at the aim), is at `point` after `thrust`, stays
 * `hold` more, kicks back `kick` along the aim and comes back to `guard` in `recoil`. The bolt leaves the blade's tip.
 *
 * Cast (`Anim::Cast`): the sword rises to `raise` (P6) in `raise` s, then is driven down to `plant` in `plant` s, the shield arm opens by
 * `open`; the pose is let go `castOut` s after. The body (lean, nod, sink, the open shield arm) takes `early` of its share with the raise and the
 * rest with the plant; the hilt is heaved `heave` higher midway as the point tips over. `castIn`: how fast the hand takes the pose. `anim`: s the server shows the anim; `glow`
 * (the rune paint's cast level) rises through `anim` and is gone `castOut` later.
 *
 * Ritual (`Anim::Channel`, with `castPhase`): the kneel (`kneel`: the fastest it goes down, s; `rise`: s a ritual that stops rising from
 * where it is) is `sink` the hips drop, `front` and `back` how far the front (left) and rear (right) foot go along the aim, `heel` the rear
 * foot's pitch, `lean` the trunk's lean forward, `nod` the head's nod; the sword is planted at `hilt` (P6, off the right shoulder; its
 * roll lays the right fist's knuckles across to the left) with both fists folded on the hilt as in prayer, the left one `gap` up it over
 * the pommel, the elbows' turns `pole`. The shield leaves the arm and is planted upright at the left side (`shield`: its point `ahead`
 * along the aim and `left` of the figure's middle, `sunk` into the floor; its face out to the left, turned `yaw` to the front, the top
 * leant `lean` toward the body); it goes there and comes back to the forearm with the kneel (`PaladinActs.plant`, `placeGear`). In the
 * hold (period `holdPeriod`) the body sways `sway` and the rune light pulses between `glow[0]` and `glow[0] + glow[1]`.
 */
export const PALADIN_ACT = {
  wind: 0.06, cut: 0.19, follow: 0.3, recover: 0.35, guard: 1.5, settle: 0.5, blend: 0.25,
  guardHand: { at: [0.3, 0.04, -0.42, 0.6, -0.3, 0] as readonly number[], pole: 0.5 },
  strokes: [
    // 0: a down cut from the high right
    { from: [0.0, 0.14, 0.24, 2.1, -0.45, 0], to: [0.5, -0.1, -0.16, -0.25, -0.5, 0], through: [0.3, -0.32, -0.4, -0.95, -1.0, 0], pole: 0.7, turn: 0.5, lean: 0.32, in: 0.16, sink: 0.11, step: 0.26, lift: 0.05, nod: 0.1, pull: [0.15, -0.5, 0, 0.4] },
    // 1: a rising back cut from the low left
    { from: [0.28, -0.32, -0.4, -0.75, -1.6, 0], to: [0.5, 0.02, -0.08, 0.35, 0.2, 0], through: [0.27, 0.24, 0.1, 1.1, 1.1, 0], pole: 0.6, turn: -0.32, lean: 0.14, in: 0.12, sink: 0.07, step: 0.2, lift: 0.04, nod: 0.02, pull: [0.05, 0.2, 0, 0.5] },
    // 2: a level cut from the right across
    { from: [0.08, 0.36, -0.1, 0.2, 2.0, 0], to: [0.5, -0.04, -0.16, 0, -0.3, 0], through: [0.3, -0.34, -0.22, -0.12, -1.5, 0], pole: 0.9, turn: 0.55, lean: 0.16, in: 0.14, sink: 0.1, step: 0.24, lift: 0.04, nod: 0.03, pull: [0.2, -0.5, 0, 0.3] },
  ],
  thrust: 0.1, hold: 0.05, recoil: 0.25,
  judgement: { back: [0.1, 0.02, -0.2, 0.02, 0, 0] as readonly number[], point: [0.56, -0.06, -0.12, 0, 0, 0] as readonly number[], start: 0.35, kick: 0.14, pole: 0.8, turn: 0.42, lean: 0.2, in: 0.16, sink: 0.08, step: 0.26, lift: 0.03, nod: 0.03 },
  raise: 0.3, plant: 0.5, castOut: 0.5, castIn: 0.09, anim: 0.25,
  cast: { raise: [0.3, -0.2, -0.2, 1.5, 0, 0] as readonly number[], plant: [0.42, -0.16, -0.36, -1.38, 0, 0] as readonly number[], pole: 0.9, lean: 0.24, nod: 0.3, sink: 0.14, early: 0.2, heave: 0.14, open: [0.55, -0.2, 0, 0.1] },
  kneel: 0.3, holdPeriod: 1.2, rise: 0.7,
  ritual: { sink: 0.4, front: 0.28, back: -0.55, heel: 1.1, lean: 0.3, nod: 0.55, hilt: [0.42, -0.2, -0.08, -1.47, 0, -1.571] as readonly number[], gap: 0.105, poleR: 0.9, poleL: 0.9, sway: 0.04, glow: [0.6, 0.4],
    shield: { ahead: 0.1, left: 0.4, sunk: 0.02, yaw: 0.3, lean: 0.08 } },
  // how an act's turn and lean, and the kneel's lean, are shared out over the hips, the spine's joints and the head (the Ranger's split)
  trunk: { turn: [0.4, 0.6, 0.5, 0.4], lean: [0.45, 0.55, 0.6], kneel: [0.5, 0.25, 0.25] },
} as const;
const A = PALADIN_ACT, NEVER = 99, TAU = 2 * Math.PI;
/** The right hand's act: none, a stroke, the thrust, the cast. */
const ACTS = { none: 0, strike: 1, judgement: 2, cast: 3 } as const;

/**
 * What one Paladin's acts keep between frames: the seconds since its last blow (`blow`), Judgement (`thrust`) and cast began (`NEVER`: none);
 * the stroke of the last blow (0 down cut, 1 rising back cut, 2 level cut); `ritual` (0 standing to 1 kneeling; eased by `kneel` and `rise`);
 * the anim last seen; `glow` (0..1, what `PAINT_OF.cast` gets). `act`: which of the three the sword hand follows (the latest begun), `hand` its
 * weight (0..1), `carry` how far the new act's hand starts off where the last one's was (P6 + pole + the body's share), `u` the ritual hold's phase (0..1).
 * `plant` (0..1): how far the shield is off the forearm and planted in the floor (the kneel's weight), `tw` the aim off the legs' heading it is planted by.
 * `sheathed` (0..1): how far the sword is out of the fist and in the scabbard (swimming and diving; `paladinPose` writes it).
 * `ground` (0..1): how far the sword and the shield lie on the floor beside it (lying; `paladinPose` writes it).
 */
export interface PaladinActs { blow: number; stroke: number; thrust: number; cast: number; ritual: number; lastAnim: number; lastAnimT: number; glow: number; act: number; hand: number; carry: Float64Array; u: number; plant: number; tw: number; sheathed: number; ground: number }
export function newPaladinActs(): PaladinActs {
  // (the stroke counter starts at 2 so that the first blow seen from standing is stroke 0)
  return { blow: NEVER, stroke: 2, thrust: NEVER, cast: NEVER, ritual: 0, lastAnim: ANIM.Idle, lastAnimT: 0, glow: 0, act: ACTS.none, hand: 0, carry: new Float64Array(15), u: 0, plant: 0, tw: 0, sheathed: 0, ground: 0 };
}

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, w: number): number => a + (b - a) * w;

/** The sword hand's numbers (P) for an act `t` s into it: [ahead, right, up, pitch, yaw, roll, pole, e]; `e` (0..1) how far the body is into the act. `P0` holds the last act's numbers at a switch. */
const P = new Float64Array(8);
interface Body { turn: number; lean: number; in: number; sink: number; step: number; lift: number; nod: number }
const NOBODY: Body = { turn: 0, lean: 0, in: 0, sink: 0, step: 0, lift: 0, nod: 0 }, castBody: Body = { ...NOBODY };
/** The body numbers of the sword hand's act now. */
function bodyNow(a: PaladinActs): Body {
  if (a.act === ACTS.strike) return A.strokes[a.stroke];
  if (a.act === ACTS.judgement) return A.judgement;
  if (a.act !== ACTS.cast) return NOBODY;
  castBody.lean = A.cast.lean; castBody.sink = A.cast.sink; castBody.nod = A.cast.nod;
  return castBody;
}
function clockOf(a: PaladinActs, act: number): number { return act === ACTS.strike ? a.blow : act === ACTS.judgement ? a.thrust : a.cast; }

/** `o` = the hand's numbers of act `act` at `t` (no carry). */
function handAt(a: PaladinActs, act: number, t: number, o: Float64Array): void {
  const G = A.guardHand.at;
  if (act === ACTS.strike) {
    const K = A.strokes[a.stroke], w = A.wind, c = w + A.cut, f = c + A.follow, r = f + A.recover;
    // the cut gathers speed up to the blow and the follow-through eases out of it (a weight swung: the blade never stands still at `to`)
    const u1 = clamp01((t - w) / A.cut), u2 = 1 - clamp01((t - c) / A.follow);
    const e0 = smooth(0, w, t), e1 = u1 * u1, e2 = 1 - u2 * u2 * u2, e3 = smooth(f, r, t);
    for (let i = 0; i < 6; i++) o[i] = mix(mix(mix(mix(G[i], K.from[i], e0), K.to[i], e1), K.through[i], e2), G[i], e3);
    o[6] = mix(A.guardHand.pole, K.pole, e0 * (1 - e3)); o[7] = smooth(0, c, t) * (1 - smooth(c, r, t));
  } else if (act === ACTS.judgement) {
    const J = A.judgement, u = 1 - clamp01(t / A.thrust), ext = J.start + (1 - J.start) * (1 - u * u), back = smooth(A.thrust + A.hold, A.thrust + A.hold + A.recoil, t);
    for (let i = 0; i < 6; i++) o[i] = mix(mix(J.back[i], J.point[i], ext), G[i], back);
    o[0] -= J.kick * 4 * back * (1 - back);
    o[6] = mix(A.guardHand.pole, J.pole, ext * (1 - back)); o[7] = ext * (1 - back);
  } else {
    const C = A.cast, u1 = smooth(0, A.raise, t), u2 = smooth(A.raise, A.raise + A.plant, t);
    for (let i = 0; i < 6; i++) o[i] = mix(mix(G[i], C.raise[i], u1), C.plant[i], u2);
    o[2] += C.heave * 4 * u2 * (1 - u2);
    o[6] = mix(A.guardHand.pole, C.pole, u1); o[7] = C.early * u1 + (1 - C.early) * u2;
  }
}
/** How much the act holds the sword hand `t` s into it (0..1, `act`'s own fade). */
function weightOf(act: number, t: number): number {
  if (act === ACTS.strike) return 1 - smooth(A.guard, A.guard + A.settle, t);
  if (act === ACTS.judgement) { const e = A.thrust + A.hold + A.recoil + A.guard; return 1 - smooth(e, e + A.settle, t); }
  if (act === ACTS.cast) return 1 - smooth(A.raise + A.plant, A.raise + A.plant + A.castOut, t);
  return 0;
}
/** The body numbers of the act now, raw: [turn, lean, in, sink, nod, step, lift], each already times how far the body is into the act (`e`). */
function bodyVec(a: PaladinActs, p: Float64Array, o: Float64Array): void {
  const K = bodyNow(a), e = p[7];
  o[0] = K.turn * e; o[1] = K.lean * e; o[2] = K.in * e; o[3] = K.sink * e; o[4] = K.nod * e; o[5] = K.step * e; o[6] = K.lift * 4 * e * (1 - e);
}
/** What the sword hand and the body are doing now, the carry fading in `blend`: the hand's numbers into `p` (8), the body's into `bv` (7). */
function shown(a: PaladinActs, p: Float64Array, bv: Float64Array): void {
  const f = 1 - smooth(0, A.blend, clockOf(a, a.act));
  handAt(a, a.act, clockOf(a, a.act), p);
  bodyVec(a, p, bv);
  for (let i = 0; i < 8; i++) p[i] += a.carry[i] * f;
  for (let i = 0; i < 7; i++) bv[i] += a.carry[8 + i] * f;
}
const P0 = new Float64Array(8), B0 = new Float64Array(7), BV = new Float64Array(7);
/** After a new act began (`P0` and `B0` hold what the last one showed): the new hand and body start off where they were; the offset fades in `blend`. */
function carried(a: PaladinActs, had: boolean): void {
  a.carry.fill(0);
  if (!had) return;
  handAt(a, a.act, clockOf(a, a.act), P);
  bodyVec(a, P, BV);
  for (let i = 0; i < 8; i++) a.carry[i] = P0[i] - P[i];
  for (let i = 0; i < 7; i++) a.carry[8 + i] = B0[i] - BV[i];
}

const feetOf = (mv: HumanMoved): number => 1 - mv.loose;
const sm = (x: number): number => x * x * (3 - 2 * x);

/**
 * The acts' clocks, their memory and what they do to the trunk, the head and the feet of `pose` (the shared motion's, just written).
 * `tw`: the aim off the legs' heading (rad, + to the right). True while an act's pose has
 * weight: the arms are then `actArms`'. Nothing moves in a frame of no time or less.
 */
export function actBody(s: BuiltIn, dt: number, first: boolean, a: PaladinActs, mv: HumanMoved, tw: number, pose: HumanPose): boolean {
  const step = dt > 0 ? dt : 0, begun = first || s.anim !== a.lastAnim || s.animT < a.lastAnimT - 1e-4;
  const blow = begun && s.anim === ANIM.Melee, shot = begun && s.anim === ANIM.Shoot, cast = begun && s.anim === ANIM.Cast;
  a.blow = Math.min(NEVER, a.blow + step); a.thrust = Math.min(NEVER, a.thrust + step); a.cast = Math.min(NEVER, a.cast + step);
  if (blow || shot || cast) {
    // the hand's last act: where it was is what the new one starts from
    const had = !first && a.act !== ACTS.none;
    if (had) shown(a, P0, B0);
    if (blow) { a.act = ACTS.strike; a.stroke = first ? 0 : (a.stroke + 1) % 3; a.blow = s.animT; }
    else if (shot) { a.act = ACTS.judgement; a.thrust = s.animT; }
    else { a.act = ACTS.cast; a.cast = s.animT; }
    // Judgement takes its pose at once (the bolt leaves a tip along the aim): nothing carried
    carried(a, had && !shot);
  }
  a.lastAnim = s.anim; a.lastAnimT = s.animT;
  const feet = feetOf(mv);
  // the sword hand's weight: up at once when first seen and at Judgement's release (the bolt leaves the tip then), otherwise in `wind`; down as the act lets go
  const target = a.act === ACTS.none ? 0 : weightOf(a.act, clockOf(a, a.act));
  a.hand = first || shot ? target : target > a.hand ? Math.min(target, a.hand + step / A.wind) : target;
  // an act that has let go is over: the next one starts from the stance, not from its last pose
  if (a.hand === 0 && target === 0) a.act = ACTS.none;
  // the ritual: `castPhase` says how far down it is; a Channel of unknown length is in its hold; a Channel that stopped rises in `rise`
  const R = A.ritual;
  if (s.anim === ANIM.Channel) {
    const len = s.castLen;
    let target = 1, u = begun ? 0 : a.u, starting = false;
    if (len === undefined || !(len > 0)) u = (s.animT / A.holdPeriod) % 1;
    else {
      const ph = castPhase(s.animT, len), k = Math.min(1, len / (CAST_START + CAST_RELEASE));
      if (ph.phase === 'start') { target = ph.u; starting = true; }
      else if (ph.phase === 'release') target = 1 - ph.u;
      else u = ((s.animT - CAST_START * k) / A.holdPeriod) % 1;
    }
    a.u = u >= 0 ? u : 0;
    // a new ritual begun while it still rises from the last: the kneel goes on down at the rise's pace until the start's catches it up
    a.ritual = first ? target : target < a.ritual ? (starting ?Math.max(target, a.ritual - step / A.rise) : target) : Math.min(target, a.ritual + step / A.kneel);
  } else a.ritual = Math.max(0, a.ritual - step / A.rise);
  a.ritual = clamp01(Number.isFinite(a.ritual) ? a.ritual : 0);
  // the glow: the cast's (through the anim, gone `castOut` after it) and the ritual's pulse in its hold
  const cg = a.cast < NEVER ? smooth(0, A.anim, a.cast) * (1 - smooth(A.anim, A.anim + A.castOut, a.cast)) : 0;
  const k = sm(a.ritual) * feet, rg = k * (R.glow[0] + R.glow[1] * (0.5 + 0.5 * Math.sin(TAU * a.u)));
  a.glow = Math.max(cg * feet, rg);
  a.plant = k; a.tw = tw;

  const sp = pose.spine, hd = pose.head, h = pose.hips, dx = -Math.sin(tw), dz = Math.cos(tw);
  const w = a.hand * feet;
  if (w > 0) {
    shown(a, P, BV);
    const st = 1 - mv.gait;
    const T = A.trunk.turn, L = A.trunk.lean;
    sp[0] -= T[0] * BV[0] * w; sp[3] -= T[1] * BV[0] * w; sp[6] += T[2] * BV[0] * w; hd[0] += T[3] * BV[0] * w;
    sp[1] += L[0] * BV[1] * w; sp[4] += L[1] * BV[1] * w; sp[7] -= L[2] * BV[1] * w;
    h[0] += dx * BV[2] * w; h[2] += dz * BV[2] * w; h[1] -= BV[3] * w;
    hd[1] += BV[4] * w;
    pose.foot[0] += dx * BV[5] * w * st; pose.foot[2] += dz * BV[5] * w * st; pose.foot[1] += BV[6] * w * st;
  }
  if (k > 0) {
    // down on the right knee toward the fallen, the weight on the front foot; the body sways in the hold
    const sway = Math.sin(TAU * a.u) * R.sway * k;
    h[1] -= R.sink * k; const Q = A.trunk.kneel;
    h[4] += R.lean * Q[0] * k + sway; sp[1] += R.lean * Q[1] * k; sp[4] += R.lean * Q[2] * k + sway; hd[1] += R.nod * k;
    pose.foot[0] += dx * R.front * k; pose.foot[2] += dz * R.front * k;
    pose.foot[6] += dx * R.back * k; pose.foot[8] += dz * R.back * k; pose.foot[10] += R.heel * k;
  }
  return w > 0 || k > 0;
}

/** The body's share of the sword hand's act now (`e`, the carry fading). */
function bodyShare(a: PaladinActs): number {
  if (a.act === ACTS.none) return 0;
  shown(a, P, BV);
  return clamp01(P[7]);
}

// ---------------------------------------------------------------- arms
// The arms' scratch (as the Ranger's): `CW` a wrist's point, `CR` its turn (blended as a matrix, made a turn again at the end), `POLE` its
// elbow's turn, `CURL` its fingers; `ON`: a layer has claimed it.
const CW = new Float64Array(6), CR = new Float64Array(18), POLE = new Float64Array(2), CURL = new Float64Array(2), ON = new Uint8Array(2);
const FR = new Float64Array(9), HR = new Float64Array(9), HL = new Float64Array(9), ROT = new Float64Array(9), TURN = new Float64Array(9), FH = new Float64Array(9), OFF = new Float64Array(3);
const SIN = Math.sin(HUMAN.armOut), COS = Math.cos(HUMAN.armOut);
/** The left hand's bind frame (columns: along the hand, the palm's way, and their cross: away from the thumb's side). */
const HAND_L = new Float64Array([SIN, -COS, 0, -COS, -SIN, 0, 0, 0, -1]);
/** The sword part's base frame in the hold (the blade straight down; pose.ts's `BASE_DOWN`). */
const BASE_DOWN = new Float64Array([-1, 0, 0, 0, -1, 0, 0, 0, 1]);
/** The grip point's place on the right hand's bind pose (the sword part's origin, before the hold's `at`). */
const GRIP = [RIG.bs.at[B.blade * 3], RIG.bs.at[B.blade * 3 + 1], RIG.bs.at[B.blade * 3 + 2]];
const BLADE = new Float64Array(3);

/** `o = a * transpose(b)`: the turn that carries the frame `b` onto the frame `a`. */
function onto(a: Float64Array, b: Float64Array, o: Float64Array): void {
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) o[c * 3 + r] = a[r] * b[c] + a[3 + r] * b[3 + c] + a[6 + r] * b[6 + c];
}
/** `OFF` = the turn `m` times the vector (x, y, z). */
function carriedBy(m: Float64Array, x: number, y: number, z: number): void {
  OFF[0] = m[0] * x + m[3] * y + m[6] * z; OFF[1] = m[1] * x + m[4] * y + m[7] * z; OFF[2] = m[2] * x + m[5] * y + m[8] * z;
}
/** Lays a layer over hand `k` (0 left, 1 right) with the weight `w`: its wrist at (x, y, z), its turn `R`, its elbow's turn and its fingers' curl. */
function lay(k: number, w: number, x: number, y: number, z: number, R: Float64Array, pole: number, curl: number): void {
  if (!(w > 0)) return;
  const q = k * 3, o = k * 9;
  CW[q] += (x - CW[q]) * w; CW[q + 1] += (y - CW[q + 1]) * w; CW[q + 2] += (z - CW[q + 2]) * w;
  for (let i = 0; i < 9; i++) CR[o + i] += (R[i] - CR[o + i]) * w;
  POLE[k] += (pole - POLE[k]) * w; CURL[k] += (curl - CURL[k]) * w; ON[k] = 1;
}

/**
 * The sword's frame for a blade `pitch` and `yaw` off the aim (+ to the right), its flat turned `roll` about the blade, into `FR` (the
 * columns the part's x, y, z in the figure frame), and the blade's direction into `BLADE`. The flat's reference is down and the aim, so a blade
 * straight up or down or along the aim has no jump.
 */
function bladeFrame(dx: number, dz: number, pitch: number, yaw: number, roll: number): void {
  const rx = -dz, rz = dx, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sn = Math.sin(pitch);
  const bx = (dx * cy + rx * sy) * cp, by = sn, bz = (dz * cy + rz * sy) * cp;
  // z: the down and the aim, each taken square to the blade, summed
  const dd = -by, da = dx * bx + dz * bz;
  let zx = (0 - dd * bx) * 1 + (dx - da * bx), zy = (-1 - dd * by) + (0 - da * by), zz = (0 - dd * bz) + (dz - da * bz);
  let zl = Math.hypot(zx, zy, zz);
  if (zl < 1e-6) { zx = rx; zy = 0; zz = rz; zl = 1; }
  zx /= zl; zy /= zl; zz /= zl;
  // x = b x z, then the roll about b
  let xx = by * zz - bz * zy, xy = bz * zx - bx * zz, xz = bx * zy - by * zx;
  const cr = Math.cos(roll), sr = Math.sin(roll), nzx = zx * cr + xx * sr, nzy = zy * cr + xy * sr, nzz = zz * cr + xz * sr;
  xx = by * nzz - bz * nzy; xy = bz * nzx - bx * nzz; xz = bx * nzy - by * nzx;
  FR[0] = xx; FR[1] = xy; FR[2] = xz; FR[3] = bx; FR[4] = by; FR[5] = bz; FR[6] = nzx; FR[7] = nzy; FR[8] = nzz;
  BLADE[0] = bx; BLADE[1] = by; BLADE[2] = bz;
}

/**
 * The acts' arms, after the trunk is placed (`RIG.bs` holds the joints of the pose's first placing): the sword hand of the act (stroke, thrust,
 * cast) and, in the ritual, both hands on the hilt, each laid over what the shared motion gave the arm by its weight. Writes the claimed
 * hands' points and turns into `pose`. `hold`: the sword's hold turn (`PALADIN_STANCE.hand`: `at`, `turn`). `shield`: the left arm carries the shield.
 */
export function actArms(a: PaladinActs, tw: number, pose: HumanPose, hold: { at: readonly number[]; turn: readonly number[] }, feet: number): void {
  const { wp, wr, at } = RIG.bs, sr = B.upperArmR * 3, hr = B.handR * 3, hl = B.handL * 3;
  const dx = -Math.sin(tw), dz = Math.cos(tw), rx = -dz, rz = dx;
  for (let k = 0; k < 2; k++) {
    const hb = k ? B.handR : B.handL;
    for (let i = 0; i < 3; i++) CW[k * 3 + i] = wp[hb * 3 + i];
    for (let i = 0; i < 9; i++) CR[k * 9 + i] = wr[hb * 9 + i];
    POLE[k] = 0; CURL[k] = pose.arm[k * 7 + 6]; ON[k] = 0;
  }
  // the sword's frame in the hand: what turns the blade's frame into the hand's
  euler(hold.turn[0], hold.turn[1], hold.turn[2], TURN); mul3(BASE_DOWN, 0, TURN, 0, ROT);
  // the grip point's vector off the wrist, in the right hand's bind frame
  const vx = GRIP[0] + hold.at[0] - at[hr], vy = GRIP[1] + hold.at[1] - at[hr + 1], vz = GRIP[2] + hold.at[2] - at[hr + 2];

  // ---- the sword hand: the act's hand numbers, the carry fading in `blend`
  const w = a.hand * feet;
  if (w > 0 && a.act !== ACTS.none) {
    shown(a, P, BV);
    bladeFrame(dx, dz, P[3], P[4], P[5]);
    onto(FR, ROT, HR);
    carriedBy(HR, vx, vy, vz);
    lay(1, w, wp[sr] + dx * P[0] + rx * P[1] - OFF[0], wp[sr + 1] + P[2] - OFF[1], wp[sr + 2] + dz * P[0] + rz * P[1] - OFF[2], HR, P[6], pose.arm[7 + 6]);
  }

  // ---- the ritual: the sword planted in front, both hands on the hilt
  const k = sm(a.ritual) * feet;
  if (k > 0) {
    const R = A.ritual, H = R.hilt;
    bladeFrame(dx, dz, H[3], H[4], H[5]);
    onto(FR, ROT, HR);
    carriedBy(HR, vx, vy, vz);
    const gx = wp[sr] + dx * H[0] + rx * H[1], gy = wp[sr + 1] + H[2], gz = wp[sr + 2] + dz * H[0] + rz * H[1];
    lay(1, k, gx - OFF[0], gy - OFF[1], gz - OFF[2], HR, R.poleR, pose.arm[7 + 6]);
    // the left fist over the pommel, a `gap` up the hilt, from its own side: its knuckles point against the right fist's, both palms
    // on the hilt's body side, both thumbs' sides down the blade (the left fist is square to its forearm: the sword's own axes are its frame)
    for (let i = 0; i < 3; i++) { FH[i] = -FR[6 + i]; FH[3 + i] = FR[i]; FH[6 + i] = -FR[3 + i]; }
    onto(FH, HAND_L, HL);
    carriedBy(HL, GRIP_L[0] - at[hl], GRIP_L[1] - at[hl + 1], GRIP_L[2] - at[hl + 2]);
    lay(0, k, gx - BLADE[0] * R.gap - OFF[0], gy - BLADE[1] * R.gap - OFF[1], gz - BLADE[2] * R.gap - OFF[2], HL, R.poleL, pose.arm[6]);
  }

  // the claimed hands: the blended turn made a turn again, then the hand's angles
  for (let k2 = 0; k2 < 2; k2++) {
    if (!ON[k2]) continue;
    const o = k2 * 9, q = k2 * 6;
    let l = Math.hypot(CR[o], CR[o + 1], CR[o + 2]) || 1;
    const ax = CR[o] / l, ay = CR[o + 1] / l, az = CR[o + 2] / l, dot = CR[o + 3] * ax + CR[o + 4] * ay + CR[o + 5] * az;
    let bx = CR[o + 3] - ax * dot, by = CR[o + 4] - ay * dot, bz = CR[o + 5] - az * dot;
    l = Math.hypot(bx, by, bz) || 1; bx /= l; by /= l; bz /= l;
    const cz = ax * by - ay * bx, cy = az * bx - ax * bz;
    pose.handOn[k2] = 1;
    pose.hand[q] = CW[k2 * 3]; pose.hand[q + 1] = CW[k2 * 3 + 1]; pose.hand[q + 2] = CW[k2 * 3 + 2];
    // (`euler`'s angles of the turn with the columns a, b, a x b: its pitch, yaw and roll)
    pose.hand[q + 3] = -Math.atan2(ay * bz - az * by, cz);
    pose.hand[q + 4] = Math.asin(Math.max(-1, Math.min(1, -cy)));
    pose.hand[q + 5] = Math.atan2(ay, by);
    pose.elbowOut[k2] = POLE[k2]; pose.arm[k2 * 7 + 6] = CURL[k2];
  }
}

/**
 * The shield arm's share of an act, by angles (it is not a hand point): pulled back in a stroke, opened in a cast. Added to `pose.arm` for the
 * left arm when it carries the shield and no layer has claimed its hand. Call after `actBody`.
 */
export function actShield(a: PaladinActs, pose: HumanPose, shield: boolean, feet: number): void {
  const w = a.hand * feet;
  if (!shield || !(w > 0) || a.act === ACTS.none) return;
  const e = bodyShare(a) * w, pull = a.act === ACTS.strike ? A.strokes[a.stroke].pull : a.act === ACTS.cast ? A.cast.open : null;
  if (!pull) return;
  const ar = pose.arm;
  ar[0] += pull[0] * e; ar[1] += pull[1] * e; ar[2] += pull[2] * e; ar[3] += pull[3] * e;
}

/**
 * A solved arm's raise, swing and elbow (what `HumanPose.arm` would say of it), read from the placed joints: the plates (the pauldron, the
 * elbow guard) and the cloth ride them.
 */
export function armAngles(pose: HumanPose): void {
  const { wp, wr } = RIG.bs, c = B.chest * 9;
  for (let k = 0; k < 2; k++) {
    if (!pose.handOn[k]) continue;
    const a = (k ? B.upperArmR : B.upperArmL) * 3, e = (k ? B.foreArmR : B.foreArmL) * 3, h = (k ? B.handR : B.handL) * 3;
    const x = wp[e] - wp[a], y = wp[e + 1] - wp[a + 1], z = wp[e + 2] - wp[a + 2], l = Math.hypot(x, y, z) || 1;
    const fx = wp[h] - wp[e], fy = wp[h + 1] - wp[e + 1], fz = wp[h + 2] - wp[e + 2], fl = Math.hypot(fx, fy, fz) || 1;
    const ux = (wr[c] * x + wr[c + 1] * y + wr[c + 2] * z) / l, uy = (wr[c + 3] * x + wr[c + 4] * y + wr[c + 5] * z) / l, uz = (wr[c + 6] * x + wr[c + 7] * y + wr[c + 8] * z) / l;
    pose.arm[k * 7] = Math.asin(Math.max(-1, Math.min(1, (k ? -1 : 1) * ux))) - HUMAN.armOut;
    pose.arm[k * 7 + 1] = Math.atan2(uz, -uy);
    pose.arm[k * 7 + 3] = Math.acos(Math.max(-1, Math.min(1, (x * fx + y * fy + z * fz) / (l * fl))));
  }
}
