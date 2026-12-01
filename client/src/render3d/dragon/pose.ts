// The dragon's pose (#377): what its body does this frame, from what a run sends (the place, the aim, the head's angle, the anim).
// In task 10 the ground: the stance, the breathing, the walk, the stepped turn and the head following its target. The attacks, the
// flight, the flinch and the death are tasks 11 to 13 (until then every anim shows the stance or the walk).
//
// The rule over all of it (the user: "weight in every movement"): nothing starts or stops at once. The body follows its entity through
// a spring, so it eases into a walk and comes to rest after it; the facing turns at most as fast as the feet can step round; the
// feet stand in the world: a planted foot stays where it was put down, whatever the body does above it, and a foot is lifted only in
// its turn of the gait (diagonal pairs), swung to where its place will be in the middle of its next stand. Hips and shoulders drop
// onto each footfall; the neck, the head, the tail (a chain of lagging links) and the wings follow the body and arrive last.
//
// Pure and deterministic: time comes in as `dt`, everything else is in the memory. Angles are the builder's (skeleton.ts): yaw + to the
// dragon's left, pitch + nose down, roll + the left side up. Lengths are builder units.
import type { BuiltIn } from '../built';
import { ANIM, EFFECT } from '../../generated/defs';
import { has } from '../../game/effectBits';
import { NECK_N, TAIL_N, TRUNK_N } from './body';
import type { DragonKind } from './look';
import { footHome } from './skeleton';
import { newWing, WING, wingStep, type WingState, type WingTarget } from './wing';

export interface DragonPose {
  /** The hips: x, y, z off their bind place, then yaw, pitch, roll. */
  root: Float32Array;
  /** yaw, pitch, roll per joint: trunk0.., then the shoulders. */
  spine: Float32Array;
  /** yaw, pitch per joint, from the shoulders up. */
  neck: Float32Array;
  /** yaw, pitch, roll of the skull. */
  head: [number, number, number];
  /** 0 shut .. 1 wide open. */
  jaw: number;
  /** yaw, pitch per joint, from the hips out. */
  tail: Float32Array;
  /** Per foot (FL, FR, HL, HR): the ball's x and z (model origin, builder frame), its height above the floor, and the angle the foot is tipped up on its toes (0: flat). */
  feet: Float32Array;
  /** Each foot's heading (yaw). An addition to the brief's fields: a planted foot must not turn with the body. */
  feetYaw: Float32Array;
  /** Left, right: the wing's lagging parts (wing.ts), each a `WingTarget`. */
  wings: [WingState, WingState];
  /** 0 on the ground .. 1 flying; the beat's phase; how far the webbing bellies. Rest values until the flight (task 12). */
  fly: number; beat: number; billow: number;
  /** 0 breathed out .. 1 the ribs at their widest. */
  breathe: number;
  /** belly, throat, mouth, eyes: 0..1. */
  glow: [number, number, number, number];
  /** Where the eyes look, off the head's own way: [to the left, down], -1..1. */
  gaze: [number, number];
  /** Builder units the body hangs above its foot. */
  lift: number;
}

const DEG = Math.PI / 180, TAU = 2 * Math.PI;
/**
 * Every tuning number of the ground poses (rad, units, seconds; first guesses judged on `?r3d=dragon`).
 * - `maxDt`: a longer frame (and the first one) shows the target at once; `step`: the longest step the chains take.
 * - `face`: the body's turn towards the aim: `rate` 1/s, at most `max` rad/s (what the feet can step round: `gait.most` cycles/s
 *   less the walk's own, never under `min`), its speed eased at `ease` 1/s. `lag`: the most the drawn facing trails the aim (rad; the
 *   server turns the body at about 3.2 rad/s and hits along its aim): from `soft` to `edge` rad left the body hurries, up to `fast`
 *   rad/s more (its speed then eased at `easeFast`), so it stays inside `lag` while the aim swings no faster than `fast`.
 * - `follow`: 1/s the body follows its entity at (it eases into a walk and out of it).
 * - `stance`: `low` the hips' drop below the bind pose (bent legs, the belly near the floor); `wide`, `ahead`: the feet's places
 *   against the bind pose's (a factor on the side, units forward, fore and hind); `toeOut`: the feet's heading out, fore and hind;
 *   `pitch`: the hips' own; `spine`: each trunk joint's pitch (the chest hangs between the shoulders).
 * - `neck`: each joint's pitch on top of the bind pose (the neck leaves the shoulders forward and curls back up: the S), `head` the skull's.
 * - `tail`: `curve` the yaw of the loose curve it lies in ([size, waves along the tail, phase]); `rates` 1/s its links follow at, root
 *   and tip; `damping`; `drive`: how much of the hips' swing the root passes on; `floor`: the joints that bend to keep it lying when
 *   the hips sink ([up at, down at, the lever's length]); `stir`: the tip's stirring with the breath ([rad, the joints from the tip, lag per joint]);
 *   `max`: the most a joint bends.
 * - `breath`: s per breath; what it lifts: the hips (units), the wings (rad).
 * - `gait`: `stride` units per cycle; `turn` rad of turning per cycle (`turnFast` in a hurried turn: longer steps round, the feet lifted only `shuffle` as high); `swing` the share of a cycle a foot is in the air; `lag` how
 *   much later the hind foot of a pair moves; `idle` cycles/s while a foot still has to be set right; `need` units (and rad) a planted
 *   foot may stand off its place before it is; `up` a swung foot's height and `peel` how far it is tipped up on its toes leaving the
 *   floor (fore, hind: the hind leg is folded and has little room); `reach`: the toes lifted before it lands; `far`: the furthest a
 *   foot is set down from its place; `lead` the longest look ahead (s); `rate` 1/s the gait's level follows at; `full`
 *   cycles/s at which the body moves fully.
 * - `walk`: `low` the extra crouch; `hips`, `shoulders`: the drop onto a footfall (units), `late` how long after it (cycle share);
 *   `sway` the hips' yaw swing (the shoulders swing against it), `swayAt` its phase; `roll`; `nod` 1/s the neck catches the trunk's
 *   pitch at; `wings` rad the wings sink on a footfall; `lean` rad per unit/s the neck is left behind when the speed changes, `leanRate`.
 * - `look`: `max` the head's angle; `head`, `neck` 1/s the head and the neck's root follow at; `shares` of the angle for the shoulders,
 *   the neck's joints and the skull (sum 1); `roll` the skull's tilt per rad the head is ahead of the neck; `dip` the neck's bow per
 *   rad looked aside; `eyes` rad the head lags at which the eyes are fully turned; `turn` rad the head leads per rad/s the body turns.
 */
export const DRAGON_POSE = {
  maxDt: 0.1, step: 1 / 120,
  face: { rate: 3, max: 1.43, min: 0.5, ease: 12, lag: 0.3, soft: 0.1, edge: 0.24, fast: 4, easeFast: 40 },
  follow: 9,
  stance: { low: 0.12, wide: 1.1, ahead: [0.05, -0.05], toeOut: [0.22, 0.12], pitch: 0, spine: [0.02, 0.03, -0.03, -0.04] },
  neck: [0.33, 0.2, -0.2, -0.09, -0.08, -0.08, -0.03, -0.04], head: 0.14,
  tail: { curve: [0.1, 0.9, 0.3], rates: [30, 11], damping: 0.62, drive: 1.6, floor: [1, 8, 2.4], stir: [0.05, 6, 0.5], max: 0.6 },
  breath: { every: 3.8, hips: 0.008, wings: 0.05 },
  gait: { stride: 2.6, turn: 1.1, turnFast: 1.7, shuffle: 0.4, swing: 0.42, lag: 0.04, idle: 0.9, need: 0.3, up: [0.22, 0.15], peel: [0.4, 0.25], reach: -0.18, lead: 0.5, far: 0.85, rate: 6, full: 0.6, most: 1.3 },
  walk: { low: 0.04, hips: 0.07, shoulders: 0.09, late: 0.1, sway: 0.075, swayAt: 0.13, roll: 0.03, nod: 7, wings: 0.05, lean: 0.07, leanRate: 3 },
  look: { max: 120 * DEG, head: 9, neck: 5.5, shares: [0.07, 0.09, 0.11, 0.12, 0.12, 0.11, 0.1, 0.09, 0.19], roll: 0.2, dip: 0.035, eyes: 0.5, eyeRate: 14, turn: 0.1, turnMost: 0.2 },
} as const;
const P = DRAGON_POSE;
/** When each foot's cycle starts (its swing first): FL, FR, HL, HR. Diagonal pairs, the hind foot a little later. */
const OFFSET = [0, 0.5, 0.5 + P.gait.lag, P.gait.lag];
/** The gait's phase at rest: all four feet stand. */
const REST_PHASE = 0.48;

/**
 * What one dragon keeps between frames. `face`: the body's facing (world rad), `faceV` its speed, `turn` the same angle not wrapped;
 * `bx`, `bz`, `bvx`, `bvz`: the body's place and speed in the world (units), following the entity; `walk`: the gait's phase (cycles),
 * `rate` its eased speed, `need`: a foot has still to be set right; `plant`: per foot its place and heading in the world (x, z, rad),
 * `swung` how much of its swing's way is done, `air` whether it is in the air; `head`, `neckA`: the look's angle at the head and at the neck's root,
 * with their speeds; `nod`: the trunk's pitch as the neck has caught it; `speed`: the slowly eased forward speed; `tailH`, `tailV`:
 * the tail links' headings and speeds (yaw in the world, pitch against the hips); `anim`, `animAt`: the last anim and the clock at its start.
 */
export interface DragonMem {
  kind: DragonKind; perTile: number; started: boolean; t: number;
  face: number; faceV: number; turn: number; bx: number; bz: number; bvx: number; bvz: number;
  walk: number; rate: number; need: boolean; plant: Float64Array; swung: Float64Array; air: Uint8Array;
  head: number; headV: number; neckA: number; neckV: number; nod: number; speed: number; /** The head's lead into the body's turn. */ lead: number;
  tailH: Float32Array; tailV: Float32Array; wl: WingTarget; wr: WingTarget;
  anim: number; animAt: number;
  pose: DragonPose;
}

/** The pose the skin was built in, but standing on the pose's own values: every angle 0, the feet at their bind places. */
export function restPose(kind: DragonKind): DragonPose {
  const feet = new Float32Array(16);
  for (let i = 0; i < 4; i++) { const h = footHome(kind, i); feet[i * 4] = h[0]; feet[i * 4 + 2] = h[2]; }
  return {
    root: new Float32Array(6), spine: new Float32Array((TRUNK_N + 1) * 3), neck: new Float32Array(NECK_N * 2), head: [0, 0, 0], jaw: 0,
    tail: new Float32Array(TAIL_N * 2), feet, feetYaw: new Float32Array(4), wings: [newWing(), newWing()],
    fly: 0, beat: 0, billow: 0, breathe: 0, glow: [0, 0, 0, 0], gaze: [0, 0], lift: 0,
  };
}
/** `perTile`: builder units per tile of this dragon (the figure's size). */
export function newDragonMem(kind: DragonKind, perTile: number): DragonMem {
  return {
    kind, perTile, started: false, t: 0, face: 0, faceV: 0, turn: 0, bx: 0, bz: 0, bvx: 0, bvz: 0,
    walk: REST_PHASE, rate: 0, need: false, plant: new Float64Array(12), swung: new Float64Array(4), air: new Uint8Array(4),
    head: 0, headV: 0, neckA: 0, neckV: 0, nod: 0, speed: 0, lead: 0,
    tailH: new Float32Array(TAIL_N * 2), tailV: new Float32Array(TAIL_N * 2), wl: { ...WING.rest }, wr: { ...WING.rest },
    anim: ANIM.Idle, animAt: 0, pose: restPose(kind),
  };
}

const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
const S = (a: number, b: number, x: number): number => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const frac = (x: number): number => x - Math.floor(x);
/** A footfall's weight over the half cycle `w`: 1 at the lowest point `at`, sharper than a sine. */
const dip = (w: number, at: number): number => Math.pow(0.5 + 0.5 * Math.cos(TAU * (w - at)), 1.5);

/** A critically damped spring's step, exact for any `dt`: `x` (and its speed `v`) towards 0. The result is in `SX`, `SV`. */
let SX = 0, SV = 0;
function spring(x: number, v: number, rate: number, dt: number): void {
  const k = (v + rate * x) * dt, e = Math.exp(-rate * dt);
  SX = (x + k) * e; SV = (v - rate * k) * e;
}

/**
 * A chain of lagging links (the tail): `links` holds [yaw, pitch] per link, `vel` their speeds. The first link follows the root, each
 * other the one before it, at a rate falling from `P.tail.rates[0]` at the root to `[1]` at the tip, under-damped so a swing runs down
 * the chain as a wave. `dt` 0 changes nothing.
 */
export function chainStep(links: Float32Array, vel: Float32Array, rootYaw: number, rootPitch: number, dt: number): void {
  if (!(dt > 0)) return;
  const count = links.length, n = Math.ceil(dt / P.step - 1e-6), h = dt / n, damp = 2 * P.tail.damping, r0 = P.tail.rates[0], r1 = P.tail.rates[1];
  for (let s = 0; s < n; s++) for (let i = 0; i < count; i++) {
    const r = r0 + ((r1 - r0) * (i >> 1)) / (count / 2 - 1), to = i < 2 ? (i === 0 ? rootYaw : rootPitch) : links[i - 2];
    vel[i] += (r * r * (to - links[i]) - damp * r * vel[i]) * h;
    links[i] += vel[i] * h;
  }
}

/** A foot's place at rest against the body (builder frame: x to the left, z ahead) and its heading (yaw). */
const HOME = new Float64Array(3);
function home(m: DragonMem, i: number): void {
  const h = footHome(m.kind, i), fore = i < 2 ? 0 : 1;
  HOME[0] = h[0] * P.stance.wide; HOME[1] = h[2] + P.stance.ahead[fore]; HOME[2] = (i % 2 === 0 ? 1 : -1) * P.stance.toeOut[fore];
}
/** Where foot `i` belongs in the world when the body stands at (x, z) facing `face`: writes `AT` (x, z, heading as a world angle). */
const AT = new Float64Array(3);
function placeFor(m: DragonMem, i: number, x: number, z: number, face: number): void {
  home(m, i);
  const c = Math.cos(face), s = Math.sin(face);
  // ahead is (c, s), the dragon's left is (s, -c)
  AT[0] = x + c * HOME[1] + s * HOME[0]; AT[1] = z + s * HOME[1] - c * HOME[0]; AT[2] = face - HOME[2];
}

/** Where a swung foot is set down: its place when the body is at (x, z, face), the middle of its next stand, but never further than `far` from its place now (the leg's reach). Writes `AT`. */
function landing(m: DragonMem, i: number, x: number, z: number, face: number): void {
  placeFor(m, i, m.bx, m.bz, m.face);
  const nx = AT[0], nz = AT[1];
  placeFor(m, i, x, z, face);
  const d = Math.hypot(AT[0] - nx, AT[1] - nz), far = P.gait.far;
  if (d > far) { AT[0] = nx + ((AT[0] - nx) * far) / d; AT[1] = nz + ((AT[1] - nz) * far) / d; }
}

/** The pose of this frame, written into the memory's own pose (no allocation). */
export function dragonPose(s: BuiltIn, dt: number, m: DragonMem): DragonPose {
  const pose = m.pose, first = !m.started, G = P.gait, W = P.walk;
  // frozen or stone: every clock of the figure stands still
  if (!first && (has(s.effects, EFFECT.Frozen) || has(s.effects, EFFECT.Petrified))) { m.faceV = m.headV = m.neckV = 0; return pose; }
  // the first sight and a long frame (the tab was away) show the target at once: no spring
  const jump = first || !(dt <= P.maxDt), ex = s.x * m.perTile, ez = s.z * m.perTile;
  m.started = true;
  if (!(dt >= 0)) dt = 0;
  m.t += dt;
  if (first || s.anim !== m.anim) { m.anim = s.anim; m.animAt = m.t; }
  const look = s.look === null ? 0 : clamp(wrap(s.look - (jump ? s.aim : m.face)), -P.look.max, P.look.max);

  // ---------------------------------------------------------------- the body's place and facing, and the gait's phase
  let dPhase = 0, now = 0;
  if (jump) {
    m.turn += wrap(s.aim - m.face);
    m.face = wrap(s.aim); m.faceV = 0; m.bx = ex; m.bz = ez; m.bvx = m.bvz = 0; m.walk = REST_PHASE; m.rate = 0; m.need = false; m.speed = 0;
    m.head = m.neckA = look; m.headV = m.neckV = 0; m.nod = 0;
    for (let i = 0; i < 4; i++) { placeFor(m, i, ex, ez, m.face); m.plant.set(AT, i * 3); m.air[i] = 0; }
  } else if (dt > 0) {
    // the turn: its speed eases towards what the angle left asks for, never above what the feet can step round, never past the aim
    // (a walking dragon turns slower: its feet already step for the walk)
    const F = P.face, most = clamp((G.most - Math.hypot(m.bvx, m.bvz) / G.stride) * G.turn, F.min, F.max);
    // but the body never trails the aim by more than `lag` (the hits go along the aim): as the angle left nears it, the body hurries
    // after the aim, up to `fast`, on longer, quicker steps
    const err = wrap(s.aim - m.face), off = Math.abs(err), hurry = S(F.soft, F.edge, off);
    const want = Math.sign(err) * Math.min(F.fast, Math.min(off * F.rate, most) + F.fast * hurry);
    m.faceV += (want - m.faceV) * (1 - Math.exp(-dt * (F.ease + (F.easeFast - F.ease) * hurry)));
    let turned = m.faceV * dt;
    if (turned * err < 0 || Math.abs(turned) > off) { turned = turned * err < 0 ? 0 : err; m.faceV = 0; }
    m.face = wrap(m.face + turned); m.turn += turned;
    // the unwrapped angle is kept small: a whole turn is taken off it and off the tail's headings, which lie against it
    if (Math.abs(m.turn) > Math.PI) { const whole = Math.sign(m.turn) * TAU; m.turn -= whole; for (let i = 0; i < TAIL_N; i++) m.tailH[i * 2] += whole; }
    const ox = m.bx, oz = m.bz;
    spring(ox - ex, m.bvx, P.follow, dt); m.bx = ex + SX; m.bvx = SV;
    spring(oz - ez, m.bvz, P.follow, dt); m.bz = ez + SX; m.bvz = SV;
    dPhase = Math.hypot(m.bx - ox, m.bz - oz) / G.stride + Math.abs(turned) / (G.turn + (G.turnFast - G.turn) * S(F.max, F.fast, Math.abs(m.faceV)));
    if (m.need) dPhase = Math.max(dPhase, dt * G.idle);
    m.walk += dPhase;
    now = dPhase / dt;
    m.rate += (now - m.rate) * (1 - Math.exp(-dt * G.rate));
    spring(m.head - look, m.headV, P.look.head, dt); m.head = look + SX; m.headV = SV;
    spring(m.neckA - look, m.neckV, P.look.neck, dt); m.neckA = look + SX; m.neckV = SV;
  }
  const cf = Math.cos(m.face), sf = Math.sin(m.face), ph = m.walk, g = clamp(m.rate / G.full, 0, 1);
  // hurrying round, the feet shuffle: they barely leave the floor
  const shuffle = 1 - (1 - G.shuffle) * S(P.face.max, P.face.fast * 0.75, Math.abs(m.faceV));
  // the body's speed ahead, and how far it is above the slowly eased one (the neck is left behind by a start and nods into a stop)
  const ahead = m.bvx * cf + m.bvz * sf;
  if (!jump) m.speed += (ahead - m.speed) * (1 - Math.exp(-dt * W.leanRate));
  const lean = jump ? 0 : (ahead - m.speed) * W.lean;

  // ---------------------------------------------------------------- the feet: planted in the world, swung in their turn
  // where the body will be in the middle of a foot's next stand
  const lead = Math.min(G.lead, (1 - G.swing) / (2 * Math.max(m.rate, now, 0.05))), lx = m.bx + m.bvx * lead, lz = m.bz + m.bvz * lead, lf = m.face + m.faceV * lead;
  let need = false;
  for (let i = 0; i < 4; i++) {
    const u = frac(ph - OFFSET[i]), q = i * 3, f = i * 4;
    let y = 0, tip = 0;
    if (!jump && u < G.swing) {
      if (!m.air[i]) { m.air[i] = 1; m.swung[i] = 0; }
      landing(m, i, lx, lz, lf);
      // it covers this frame's share of the way left: a target that moves (the body turns, the walk changes) is caught up with, not jumped to
      const w = u / G.swing, e = w * w * (3 - 2 * w), part = clamp((e - m.swung[i]) / (1 - m.swung[i] || 1), 0, 1);
      m.swung[i] = e;
      m.plant[q] += (AT[0] - m.plant[q]) * part; m.plant[q + 1] += (AT[1] - m.plant[q + 1]) * part; m.plant[q + 2] += wrap(AT[2] - m.plant[q + 2]) * part;
      // up quickly and down late: the foot is carried, then set down
      y = shuffle * G.up[i >> 1] * Math.sin(Math.PI * Math.pow(w, 0.8));
      tip = shuffle * (G.peel[i >> 1] * S(0, 0.4, w) * (1 - S(0.4, 0.8, w)) + G.reach * S(0.6, 0.85, w) * (1 - S(0.85, 1, w)));
      need = true;
    } else {
      if (m.air[i]) { m.air[i] = 0; landing(m, i, lx, lz, lf); m.plant.set(AT, q); }
      placeFor(m, i, m.bx, m.bz, m.face);
      if (Math.hypot(m.plant[q] - AT[0], m.plant[q + 1] - AT[1]) > G.need || Math.abs(wrap(m.plant[q + 2] - AT[2])) > G.need) need = true;
    }
    // into the model's frame: the entity's place, the body's facing
    const dx = m.plant[q] - ex, dz = m.plant[q + 1] - ez;
    pose.feet[f] = dx * sf - dz * cf; pose.feet[f + 1] = y; pose.feet[f + 2] = dx * cf + dz * sf; pose.feet[f + 3] = tip;
    pose.feetYaw[i] = -wrap(m.plant[q + 2] - m.face);
  }
  m.need = need;

  // ---------------------------------------------------------------- the trunk: the weight on the footfalls, the swing of the spine
  const br = 0.5 - 0.5 * Math.cos((TAU * m.t) / P.breath.every);
  // a fore foot lands at `swing` of its half cycle, its pair's hind foot `lag` later; the body is lowest `late` after
  const w2 = frac(2 * ph), dS = W.shoulders * dip(w2, 2 * (G.swing + W.late)) * g, dH = W.hips * dip(w2, 2 * (G.swing + G.lag + W.late)) * g;
  const sway = Math.sin(TAU * (ph - W.swayAt)) * W.sway * g, trunkLen = 1.83;
  const R = pose.root, dbx = m.bx - ex, dbz = m.bz - ez, low = P.stance.low + W.low * g + dH - P.breath.hips * br;
  R[0] = dbx * sf - dbz * cf; R[1] = -low; R[2] = dbx * cf + dbz * sf;
  R[3] = sway; R[4] = P.stance.pitch + (dS - dH) / trunkLen; R[5] = W.roll * Math.sin(TAU * (ph - W.swayAt - 0.1)) * g;
  // the shoulders swing against the hips; the neck's root gives the swing back, so the head keeps its line
  for (let i = 0; i <= TRUNK_N; i++) {
    pose.spine[i * 3] = (-2 * sway) / (TRUNK_N + 1); pose.spine[i * 3 + 1] = P.stance.spine[i]; pose.spine[i * 3 + 2] = i === TRUNK_N ? -R[5] : 0;
  }
  // the neck catches the trunk's pitch late: the head dips after the shoulders and comes up after them
  const pitch = R[4] - P.stance.pitch;
  if (jump) m.nod = pitch; else m.nod += (pitch - m.nod) * (1 - Math.exp(-dt * W.nod));

  // ---------------------------------------------------------------- the neck and the head: the S, and the look shared over the joints
  const L = P.look, lateSway = Math.sin(TAU * (ph - W.swayAt - 0.08)) * W.sway * g;
  // the head leads into a turn of the body, eased: a hurried turn does not throw it
  if (jump) m.lead = 0; else m.lead += (clamp(-m.faceV * L.turn, -L.turnMost, L.turnMost) - m.lead) * (1 - Math.exp(-dt * L.neck));
  const turnLead = m.lead;
  for (let i = 0; i < NECK_N; i++) {
    const a = m.neckA + (m.head - m.neckA) * (i / (NECK_N - 1));
    pose.neck[i * 2] = -L.shares[i] * a + (i < 3 ? lateSway / 3 : 0) + turnLead / NECK_N;
    pose.neck[i * 2 + 1] = P.neck[i] + (i < 3 ? (-m.nod * 0.8 - lean) / 3 : 0) + (i < 4 ? L.dip * Math.abs(a) : -L.dip * 0.6 * Math.abs(a));
  }
  pose.head[0] = -L.shares[NECK_N] * m.head; pose.head[1] = P.head + lean * 0.5; pose.head[2] = L.roll * (m.head - m.neckA);
  // the eyes are there first: they turn at once (eased over a few frames), the head follows and they come back to its middle
  const eyes = clamp(-(look - m.head) / L.eyes, -1, 1);
  pose.gaze[0] = jump ? eyes : pose.gaze[0] + (eyes - pose.gaze[0]) * (1 - Math.exp(-dt * L.eyeRate)); pose.gaze[1] = 0;

  // ---------------------------------------------------------------- the tail: a chain behind the hips' heading; the loose curve it lies in
  const T = P.tail, hipsYaw = -m.turn + sway * T.drive, tailPitch = -pitch;
  if (jump) { for (let i = 0; i < TAIL_N; i++) { m.tailH[i * 2] = hipsYaw; m.tailH[i * 2 + 1] = tailPitch; } m.tailV.fill(0); }
  else chainStep(m.tailH, m.tailV, hipsYaw, tailPitch, dt);
  const sink = low / T.floor[2];
  for (let i = 0; i < TAIL_N; i++) {
    const before = i === 0 ? -m.turn + sway : m.tailH[i * 2 - 2], beforeP = i === 0 ? 0 : m.tailH[i * 2 - 1], u = i / (TAIL_N - 1), fromTip = TAIL_N - 1 - i;
    const stir = fromTip < T.stir[1] ? T.stir[0] * (1 - fromTip / T.stir[1]) * Math.sin((TAU * m.t) / P.breath.every - 1 - fromTip * T.stir[2]) : 0;
    pose.tail[i * 2] = clamp(m.tailH[i * 2] - before, -T.max, T.max) + T.curve[0] * Math.sin(TAU * T.curve[1] * u + T.curve[2]) + stir;
    pose.tail[i * 2 + 1] = clamp(m.tailH[i * 2 + 1] - beforeP, -T.max, T.max) + (i === T.floor[0] ? -sink : i === T.floor[1] ? sink : 0);
  }

  // ---------------------------------------------------------------- the wings: folded, lifted by the breath, sinking on a footfall
  const raise = P.breath.wings * br - W.wings * dip(w2, 2 * (G.swing + W.late) + 0.12) * g;
  m.wl.raise = m.wr.raise = raise;
  wingStep(pose.wings[0], m.wl, jump ? 1 : dt); wingStep(pose.wings[1], m.wr, jump ? 1 : dt);

  pose.breathe = br; pose.jaw = 0; pose.fly = 0; pose.beat = 0; pose.billow = 0; pose.lift = 0;
  return pose;
}
