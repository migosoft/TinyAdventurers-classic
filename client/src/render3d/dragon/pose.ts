// The dragon's pose (#377): what its body does this frame, from what a run sends (the place, the aim, the head's angle, the anim).
// The ground (task 10): the stance, the breathing, the walk, the stepped turn and the head following its target. On top of it (task
// 11): the attacks (bite, claw, tail whip, breath, ball), the flinch when hit and the death. The flight (task 12): take-off, hover,
// the breath in the air and the landing (see "the flight" below; the wings' beat is wing.ts).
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
import { ANIM, CONST, EFFECT, FLAG, HITBOX, KIND } from '../../generated/defs';
import { has } from '../../game/effectBits';
import { NECK_N, TAIL_N, TRUNK_N } from './body';
import type { DragonKind } from './look';
import { footHome, placeOf } from './skeleton';
import { BEAT, newWing, strokeWay, WING, wingBeat, wingMix, wingStep, type WingState, type WingTarget } from './wing';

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
  /** Left, right: the wing's three parts (wing.ts), each a `WingTarget`: the springs' on the ground, the beat's in the air, mixed between. */
  wings: [WingState, WingState];
  /** 0 on the ground .. 1 flying; the beat's phase (0..1, 0 the top of the stroke); how far the webbing bellies (-1..1, + on the way down). */
  fly: number; beat: number; billow: number;
  /** 0 breathed out .. 1 the ribs at their widest. */
  breathe: number;
  /** belly, throat, mouth, eyes: 0..1. */
  glow: [number, number, number, number];
  /** 1 alive .. 0 dead for `dead.glow` s: what every glow is multiplied by, and what else goes out with them (the kind's own cold light). */
  alive: number;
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
 * - `stance`: `low` the hips' drop below the bind pose (below 0: they stand higher, on legs that are nearly stretched. The user,
 *   2026-12-02: all four legs were too much bent, the hind legs as if it sat; before, `low` was 0.12, `wide` 1.1, the hind feet
 *   0.05 behind their place, `gait.stride` 2.6, `walk.low` 0.04, and elbows and knees pointed further out: `RULES` in skeleton.ts); `wide`, `ahead`: the feet's places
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
  // (`relax`: how far open the wings are held at rest, 0 folded tight .. 1 spread. The user, 2026-12-02: folded, they were pulled in too much; 0 before.)
  relax: 0.12,
  stance: { low: -0.22, wide: 1.0, ahead: [0.05, 0.05], toeOut: [0.22, 0.12], pitch: 0, spine: [0.02, 0.03, -0.03, -0.04] },
  neck: [0.33, 0.2, -0.2, -0.09, -0.08, -0.08, -0.03, -0.04], head: 0.14,
  tail: { curve: [0.1, 0.9, 0.3], rates: [30, 11], damping: 0.62, drive: 1.6, floor: [1, 8, 2.4], stir: [0.05, 6, 0.5], max: 0.6 },
  breath: { every: 3.8, hips: 0.008, wings: 0.05 },
  gait: { stride: 2.3, turn: 1.1, turnFast: 1.7, shuffle: 0.4, swing: 0.42, lag: 0.04, idle: 0.9, need: 0.3, up: [0.22, 0.15], peel: [0.4, 0.25], reach: -0.18, lead: 0.5, far: 0.85, rate: 6, full: 0.6, most: 1.3 },
  walk: { low: 0.08, hips: 0.07, shoulders: 0.09, late: 0.1, sway: 0.075, swayAt: 0.13, roll: 0.03, nod: 7, wings: 0.05, lean: 0.07, leanRate: 3 },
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
  /**
   * The attacks: `act` the one that runs (an `ACT`, 0 none), `actT` its clock (the server's `animT` while its anim is sent, the
   * figure's own afterwards), `actW` its weight, `on` whether its anim is still sent, `cut` whether it was broken off before its blow;
   * `old`, `oldT`, `oldW`, `oldSide`: the one before, fading out under a new one. `side`: the foreleg that rakes (1 left, -1 right).
   */
  act: number; actT: number; actW: number; on: boolean; cut: boolean; old: number; oldT: number; oldW: number; oldSide: number; side: number;
  /** The flinch: its clock (-1: none) and the blow's way against the facing (ahead, to the left). */
  hurtT: number; hurtA: number; hurtL: number; lastHurt: boolean;
  /** Seconds it has been dead (-1: alive). */
  dead: number;
  /**
   * The flight: `mode` (a `MODE`), `climb` s since the take-off began (large: at the hover's height), `beat` the wings' phase in
   * cycles and `beat0` its value when the take-off began, `landT` s since it touched the floor (large: long ago), `landX`, `landV`
   * the body's height above its stance and its speed at the touch; `sl`, `sr`: the wings' springs (what the wings do on the ground).
   */
  mode: number; climb: number; beat: number; beat0: number; landT: number; landX: number; landV: number; /** How far the landing had come at the touch, 0..1. */ landR: number; /** How far the wings are the beat's, and how far held for the landing (eased). */ ww: number; hold: number;
  /** `took`: the climb began with a take-off (its crouch belongs to it). A landing called off: `backT` s since (large: none), `backR` how far the landing had come, `backH` the hips' height above where the climb puts them (NaN: to be taken). */
  took: boolean; backT: number; backR: number; backH: number; sl: WingState; sr: WingState;
  pose: DragonPose;
}

/** The pose the skin was built in, but standing on the pose's own values: every angle 0, the feet at their bind places. */
export function restPose(kind: DragonKind): DragonPose {
  const feet = new Float32Array(16);
  for (let i = 0; i < 4; i++) { const h = footHome(kind, i); feet[i * 4] = h[0]; feet[i * 4 + 2] = h[2]; }
  return {
    root: new Float32Array(6), spine: new Float32Array((TRUNK_N + 1) * 3), neck: new Float32Array(NECK_N * 2), head: [0, 0, 0], jaw: 0,
    tail: new Float32Array(TAIL_N * 2), feet, feetYaw: new Float32Array(4), wings: [newWing(), newWing()],
    fly: 0, beat: 0, billow: 0, breathe: 0, glow: [0, 0, 0, 0], alive: 1, gaze: [0, 0], lift: 0,
  };
}
/** `perTile`: builder units per tile of this dragon (the figure's size). */
export function newDragonMem(kind: DragonKind, perTile: number): DragonMem {
  return {
    kind, perTile, started: false, t: 0, face: 0, faceV: 0, turn: 0, bx: 0, bz: 0, bvx: 0, bvz: 0,
    walk: REST_PHASE, rate: 0, need: false, plant: new Float64Array(12), swung: new Float64Array(4), air: new Uint8Array(4),
    head: 0, headV: 0, neckA: 0, neckV: 0, nod: 0, speed: 0, lead: 0,
    tailH: new Float32Array(TAIL_N * 2), tailV: new Float32Array(TAIL_N * 2), wl: { ...WING.rest }, wr: { ...WING.rest },
    anim: ANIM.Idle, animAt: 0,
    act: 0, actT: 0, actW: 0, on: false, cut: false, old: 0, oldT: 0, oldW: 0, oldSide: 1, side: 1,
    hurtT: -1, hurtA: 0, hurtL: 0, lastHurt: false, dead: -1,
    mode: 0, climb: 99, beat: 0, beat0: 0, landT: 99, landX: 0, landV: 0, landR: 0, ww: 0, hold: 0, took: true, backT: 99, backR: 0, backH: 0, sl: newWing(), sr: newWing(), pose: restPose(kind),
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

// ---------------------------------------------------------------- the attacks, the flinch and the death (task 11)
// Each attack is a pure function of the seconds into its anim (the server's `animT`: the anim starts with the wind-up and the blow
// falls at the wind-up's end), laid on top of the ground pose. So a dragon first seen in the middle of a bite shows that moment, and
// a lost snapshot loses nothing. When the anim is no longer sent the figure runs the clock on itself, so the weight that was thrown
// comes back to rest in its own time; an attack broken off before its blow fades where it stands and never strikes.

/** The kit's times of a kind (s): the wind-ups, the breath's channel and the time the ball's pose is held before it leaves (`FIREBALL_POSE`, dragon.rs). */
export interface DragonTimes { bite: number; claw: number; tail: number; breath: number; channel: number; ball: number }
const BALL_POSE = 0.6;
const RED_TIMES: DragonTimes = { bite: CONST.DRAGON_BITE_WINDUP, claw: CONST.DRAGON_CLAW_WINDUP, tail: CONST.DRAGON_TAIL_WINDUP, breath: CONST.DRAGON_BREATH_WINDUP, channel: CONST.DRAGON_BREATH_TIME, ball: BALL_POSE };
const TIMES: Record<DragonKind, DragonTimes> = {
  red: RED_TIMES, gold: RED_TIMES,
  white: { bite: CONST.WHITE_DRAGON_BITE_WINDUP, claw: CONST.WHITE_DRAGON_CLAW_WINDUP, tail: CONST.WHITE_DRAGON_TAIL_WINDUP, breath: CONST.WHITE_DRAGON_BREATH_WINDUP, channel: CONST.DRAGON_BREATH_TIME, ball: BALL_POSE },
};
/** The kind's own times, from the server's exports (gold has no kit: the red one's). */
export const dragonTimes = (kind: DragonKind): DragonTimes => TIMES[kind];

/** Builder units per game px of a kind (one unit is one tile of the red dragon; a kind's size is its unit; gold's ranges are the red one's in its own units). */
const PER_PX: Record<DragonKind, number> = { red: 1 / CONST.TILE, gold: 1 / CONST.TILE, white: CONST.RED_DRAGON_SIZE / (CONST.TILE * CONST.WHITE_DRAGON_SIZE) };
/** The exported bite range of a kind, builder units from the body's centre. */
const BITE_RANGE: Record<DragonKind, number> = { red: CONST.DRAGON_BITE_RANGE * PER_PX.red, gold: CONST.DRAGON_BITE_RANGE * PER_PX.gold, white: CONST.WHITE_DRAGON_BITE_RANGE * PER_PX.white };

export const ACT = { none: 0, bite: 1, claw: 2, tail: 3, breath: 4, ball: 5 } as const;
const actOf = (anim: number): number => (anim === ANIM.Bite ? ACT.bite : anim === ANIM.Melee ? ACT.claw : anim === ANIM.Tail ? ACT.tail : anim === ANIM.Breath ? ACT.breath : anim === ANIM.Windup ? ACT.ball : ACT.none);

/**
 * Every tuning number of the attacks (rad, units, seconds; first guesses judged on strips of `?r3d=dragon`).
 * - `coil`, `reach`, `rear`: what the neck's joints take (pitch, + nose down) of a draw back into a tight S, of a stretch forward and
 *   down, and of a rearing up.
 * - `close`: 1/s the drawn facing closes on the aim while an attack's anim is sent (the hits go along the aim); `fade`: 1/s a broken-off
 *   attack fades at, `over`: 1/s an attack fades under the next one.
 * - `bite`: `lunge` s before the blow the head leaves; `coilBy` share of the wind-up the neck is drawn back by; how much `coil` and
 *   `reach`; `recoil` share of the reach the head gives back at once, `back` s until it is home; `trunk`, `sit`: units the body follows
 *   the head and sits back before; `dip`; `jaw`; `tail` the tail's lift as counterweight; `wings`.
 * - `claw`: `rear` the trunk's pitch up, `up`, `shift` to the standing side, `roll`, `lunge`; the paw: `pawUp`, `pawOut`, `pawBack`,
 *   `pawFar` (how far ahead it rakes), `swipe` s the rake takes, `hitY` its height at the blow as a share of `pawUp`, `drag` s it is
 *   drawn back over the floor; the neck's `neckRear`, `neckCoil`, `neckReach`; `jaw`; the wings' `open`, `wingUp`; `tail` its swing to the standing side.
 * - `tail`: `hips` their turn, `over` how much further they whip back; the tail's sweep: `sweep` rad over all joints each way,
 *   `past` how much further it whips than it coiled, `lag` s the tip is behind the root, `early`, `late` s around the blow the whip
 *   takes at the root, `lift`, `home` s until it lies again.
 * - `breath`: `ribs` on top of a full breath; `coil`, `rear` while it fills; `drop` s before the blow the neck goes down, `reach`,
 *   `head` (the skull levelled), `jawT` s the jaws take; `low`, `pitch` the chest's; `shake` rad at `hum` rad/s; `press` units it leans
 *   in while it channels; the wings' `open`, `wingUp`; `out` s to come back.
 * - `ball`: `rear` the trunk's pitch up onto the hind legs, `sit`, `back`; the forefeet `feetUp`, `feetTuck`, `feetTip`; `neckRear`,
 *   `coil`; `snap` s the head takes forward, `reach`, `head`; `land` the dip when the forefeet come down, `open`, `wingUp`.
 * - `hurt`: `in`, `len` s; the neck's `yaw`, `fwd`, `back`; `body` units.
 * - `dead`: `sink` units, `roll`, `splay` the feet's slide out (fore, hind), `neck` (a `reach` far past the floor: it is laid on it),
 *   `turn` the neck's yaw, `cheek` the skull's roll, `jaw`, `wingDown`, `glow` s until every glow is out.
 * - `glow`: what glows in a living dragon at rest: belly (and how much of it the breath moves), throat, eyes.
 */
export const DRAGON_ATTACK = {
  coil: [-0.3, -0.26, -0.12, 0.06, 0.2, 0.24, 0.12, 0.06],
  reach: [0.42, 0.36, 0.26, 0.1, -0.12, -0.24, -0.22, -0.14],
  rear: [-0.2, -0.2, -0.16, -0.1, -0.02, 0.06, 0.1, 0.1],
  stoop: [0, 0.05, 0.15, 0.3, 0.35, 0.3, 0.15, 0.05],
  lay: [0.55, 0.5, 0.4, 0.1, -0.25, -0.35, -0.3, -0.2],
  close: 60, closeMost: 6, fade: 6, over: 5,
  bite: { lunge: 0.11, coilBy: 0.62, coil: 1, stoop: 0.9, reach: 0.32, nose: -0.6, recoil: 0.4, back: 0.95, short: 0.07, most: 1.45, land: { red: 3.85, white: 3.55, gold: 4.04 }, sit: 0.2, dip: 0.08, jaw: 0.9, tail: 0.12, wings: 0.2, head: 0.25 },
  claw: { rear: 0.2, up: 0.08, shift: 0.22, roll: 0.09, lunge: 1.1, sit: 0.15, pawUp: 1.3, pawOut: 0.35, pawBack: 0.25, pawFar: 2.45, swipe: 0.24, hitY: 0.9, drag: 0.9, neckRear: 0.7, neckCoil: 0.6, neckReach: 0.45, jaw: 0.55, open: 0.15, wingUp: 0.4, tail: 0.3, land: 0.06 },
  tail: { hips: 0.28, over: 1.3, surge: 0.6, wave: 1.5, waves: 1.3, run: 1.4, phase: 0, sweep: 1.6, past: 1.15, lag: 0.07, early: 0.127, late: 0.113, lift: 0.1, home: 1.0 },
  breath: { ribs: 0.8, coil: 0.55, rear: 0.5, drop: 0.2, reach: 0.8, head: -0.25, jawT: 0.12, low: 0.1, pitch: 0.05, shake: 0.02, hum: 53, press: 0.1, open: 0.22, wingUp: 0.3, out: 0.8, tail: 0.1 },
  ball: { rear: 0.5, sit: 0.1, back: 0.15, feetUp: 0.75, feetTuck: 0.3, feetTip: 0.5, neckRear: 0.9, coil: 0.5, snap: 0.1, reach: 0.4, head: 0.1, land: 0.11, open: 0.2, wingUp: 0.4, jaw: 0.4 },
  hurt: { in: 0.05, len: 0.4, yaw: 0.5, fwd: 0.3, back: 0.35, body: 0.05 },
  dead: { sink: 0.5, roll: 0.14, splay: [0.45, 0.3], neck: 1.3, turn: 0.5, cheek: 0.5, jaw: 0.3, wingDown: 0.9, glow: 1.5 },
  glow: { belly: 0.3, breath: 0.1, throat: 0.1, eyes: 1 },
} as const;
const A = DRAGON_ATTACK;

/**
 * What the attacks, the flinch and the death add to the ground pose this frame (a scratch, zeroed every frame): the hips' shift and
 * turn, `bend`, `arch` (the spine's yaw and pitch, over its joints), the neck's `coil`, `reach`, `rear` and `nyaw`, the skull's
 * `head` (pitch) and `cheek` (roll), `jaw`, `ahead` (how much the head gives up its look for the aim), the tail's `lift` and `tyaw`
 * (its root's target), the wings' `open` and `raise` (left, right), `ribs`, the glows, `still` (the breath stops).
 */
const K = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, bend: 0, arch: 0, coil: 0, reach: 0, rear: 0, stoop: 0, lay: 0, nyaw: 0, head: 0, cheek: 0, jaw: 0, ahead: 0, lift: 0, tyaw: 0, openL: 0, openR: 0, raiseL: 0, raiseR: 0, ribs: 0, belly: 0, throat: 0, mouth: 0, still: 0 };
type Scratch = typeof K;
const K_KEYS = Object.keys(K) as (keyof Scratch)[];
/** Per foot: x, y, z, the tip's angle, added to its place; `KC`: how far it is drawn onto the body's middle line (0..1). `KT`: the tail joints' keyed yaw. */
const KF = new Float64Array(16), KC = new Float64Array(4), KT = new Float64Array(TAIL_N);
function clearK(): void { for (let i = 0; i < K_KEYS.length; i++) K[K_KEYS[i]] = 0; KF.fill(0); KC.fill(0); KT.fill(0); }

/** A soft bump of height 1 at `at`, `wide` s to either side. */
const bump = (x: number, at: number, wide: number): number => { const u = (x - at) / wide; return Math.exp(-u * u); };
/** 0 before `a`, 1 from `b`, arriving at full speed (a blow), by the power `p`. */
const strike = (a: number, b: number, x: number, p: number): number => Math.pow(clamp((x - a) / (b - a), 0, 1), p);
/** What a blow gives back at once: 0 at the blow, soon `1`. */
const give = (after: number): number => (after <= 0 ? 0 : 1 - Math.exp(-after * 22));

/** The seconds into an attack at which its blow falls, and how long its motion runs in all. */
function blowAt(kind: DragonKind, act: number): number {
  const T = TIMES[kind];
  return act === ACT.bite ? T.bite : act === ACT.claw ? T.claw : act === ACT.tail ? T.tail : act === ACT.breath ? T.breath : T.ball;
}
function endOf(kind: DragonKind, act: number): number {
  const W = blowAt(kind, act);
  return act === ACT.bite ? W + 1.05 : act === ACT.claw ? W + 1 : act === ACT.tail ? W + A.tail.home + 0.2 : act === ACT.breath ? W + TIMES[kind].channel + A.breath.out : W + 1.2;
}

/** Adds attack `act` at `t` seconds, weighted `w`, to the scratch. `side`: the raking foreleg. */
function attack(kind: DragonKind, act: number, t: number, w: number, side: number): void {
  const W = blowAt(kind, act);
  if (act === ACT.bite) {
    const B = A.bite, from = W - B.lunge, drawn = S(0, B.coilBy * W, t) * (1 - S(from, W - B.lunge * 0.3, t));
    // (after the blow the head stays down a moment and gives back some of its reach at once: the body's weight arrives behind it)
    const home = 1 - S(0.15, B.back, t - W), hit = t <= W ? strike(from, W, t, 2.4) : home, out = t <= W ? hit : (1 - B.recoil * give(t - W)) * home;
    // the body lunges behind the head: most of the way at the blow, furthest just after it. How far is the kind's own: so far that
    // the jaws shut `short` units inside the exported bite range (`land`: where they shut without a lunge), as far as the legs allow
    const share = S(W - 0.22, W + 0.1, W), trunk = clamp((BITE_RANGE[kind] - B.short - B.land[kind]) / share, 0, B.most);
    const follow = S(W - 0.22, W + 0.1, t) * (1 - S(W + 0.3, W + 1, t));
    // it strikes down at what stands before it: the neck arches over (`stoop`) and leans out (`reach`), the nose kept ahead of the skull
    K.coil += w * B.coil * drawn; K.stoop += w * B.stoop * hit; K.reach += w * B.reach * out;
    K.head += w * (-B.head * drawn + B.nose * hit);
    // the jaws gape through the wind-up and are shut at the blow
    K.jaw += w * B.jaw * S(0.3 * W, W - B.lunge, t) * (1 - S(W - 0.045, W, t));
    K.z += w * (trunk * follow - B.sit * drawn); K.y -= w * B.dip * (bump(t, W + 0.13, 0.11) + 0.6 * drawn);
    K.pitch += w * (0.05 * follow - 0.04 * drawn); K.lift += w * B.tail * follow;
    K.raiseL += w * B.wings * (0.5 * drawn + bump(t, W + 0.05, 0.12)); K.raiseR += w * B.wings * (0.5 * drawn + bump(t, W + 0.05, 0.12));
    K.ahead += w * S(0, 0.18, t) * (1 - S(W + 0.35, W + 0.9, t));
  } else if (act === ACT.claw) {
    // (it rears, then throws itself forward and down behind the paw: at the blow the chest is low and far ahead, the hind legs stretched)
    const C = A.claw, up = S(0, 0.55 * W, t), down = S(W - 0.2, W, t), rr = up * (1 - down), after = t - W;
    K.pitch -= w * C.rear * rr; K.y += w * (C.up * rr - C.land * bump(t, W + 0.2, 0.1));
    K.x -= w * side * C.shift * up * (1 - S(W + 0.1, W + 0.6, t)); K.roll += w * side * C.roll * rr;
    K.z += w * (C.lunge * S(W - 0.2, W + 0.02, t) * (1 - S(W + 0.3, W + 0.95, t)) - C.sit * rr);
    K.rear += w * C.neckRear * rr; K.coil += w * C.neckCoil * rr;
    K.reach += w * C.neckReach * S(W - 0.08, W + 0.06, t) * (1 - S(W + 0.2, W + 0.7, t));
    K.jaw += w * C.jaw * S(0.5 * W, W, t) * (1 - S(W + 0.15, W + 0.5, t));
    // the paw: lifted out and back, raked forward onto the middle line at the blow, down, and drawn back over the floor to where it stood
    const f = side > 0 ? 0 : 4, lift = S(0.02, 0.5 * W, t), hit = t <= W ? strike(W - C.swipe, W, t, 1.25) : 1;
    // (after the blow the paw stays out, comes down, and is drawn back with the body: brought in sooner it would fold up under the chest)
    const home = after <= 0 ? 1 : (1 - 0.06 * give(after)) * (1 - S(0.25, C.drag, after));
    KF[f] += w * side * C.pawOut * lift * (1 - hit);
    KF[f + 1] += w * C.pawUp * lift * (1 - (1 - C.hitY) * hit) * (1 - S(0, 0.18, after));
    KF[f + 2] += w * (-C.pawBack * lift * (1 - hit) + C.pawFar * hit * home);
    KF[f + 3] += w * 0.5 * lift * (1 - hit);
    KC[f >> 2] += w * hit * (after <= 0 ? 1 : 1 - S(0.05, C.drag, after));
    const flare = rr, beat = bump(t, W + 0.05, 0.1);
    K.openL += w * C.open * flare * (side > 0 ? 1 : 0.7); K.openR += w * C.open * flare * (side > 0 ? 0.7 : 1);
    K.raiseL += w * (C.wingUp * flare - 0.15 * beat); K.raiseR += w * (C.wingUp * flare - 0.15 * beat);
    K.tyaw += w * side * C.tail * up * (1 - S(W, W + 0.6, t));
  } else if (act === ACT.tail) {
    const T = A.tail, turn = S(0, 0.45 * W, t) - (1 + T.over) * S(0.45 * W, 0.95 * W, t) + T.over * S(W + 0.05, W + 0.7, t);
    K.yaw += w * T.hips * turn; K.bend -= w * T.hips * turn;
    K.y -= w * 0.05 * S(0, 0.5 * W, t) * (1 - S(W, W + 0.5, t));
    // (the body is thrown forward against the lash, which also draws the tail in: its tip sweeps near the whip's range)
    K.z += w * T.surge * S(0.3 * W, W, t) * (1 - S(W + 0.25, W + 0.9, t));
    K.lift += w * T.lift * S(0.3 * W, W - 0.05, t) * (1 - S(W + 0.12, W + 0.5, t));
    // the sweep runs out along the tail: each joint does what the root did, later
    // and a wave runs out along it while it lashes (the tail's heading swings to both sides of its line, more toward the tip): the
    // tail is drawn in by it, so its tip sweeps near the server's range and not a tail's whole length out
    const lash = w * T.wave * S(0.35 * W, W - 0.08, t) * (1 - S(W + 0.2, W + 0.6, t));
    let before = 0;
    for (let i = 0; i < TAIL_N; i++) {
      const u = i / (TAIL_N - 1), at = t - T.lag * u, head = lash * Math.sqrt(u) * Math.sin(TAU * (T.waves * u - T.run * (t - W)) + T.phase);
      KT[i] += (w * T.sweep * (S(0, 0.5 * W, at) - (1 + T.past) * S(W - T.early, W + T.late, at) + T.past * S(W + 0.25, W + T.home, at))) / TAIL_N + head - before;
      before = head;
    }
  } else if (act === ACT.breath) {
    const R = A.breath, D = TIMES[kind].channel, fill = S(0, 0.7 * W, t), spent = S(W, W + D, t), end = S(W + D, W + D + R.out, t);
    const up = fill * (1 - S(W - R.drop, W - 0.04, t)), low = S(W - R.drop, W, t) * (1 - end), on = t > W && t < W + D ? 1 : 0;
    // (the ribs are widest before the head goes down: a little air goes with the drop)
    K.ribs += w * R.ribs * fill * (1 - 0.15 * S(W - R.drop, W, t)) * (1 - spent);
    K.coil += w * R.coil * up; K.rear += w * R.rear * up; K.reach += w * R.reach * low; K.head += w * R.head * low;
    K.jaw += w * (t <= W ? strike(W - R.jawT, W, t, 1.6) : 1 - S(W + D, W + D + 0.35, t));
    K.y += w * (0.06 * up - R.low * low); K.pitch += w * (R.pitch * low - 0.04 * up); K.z += w * (R.press * spent * (1 - end) - 0.08 * up);
    K.cheek += w * R.shake * Math.sin(t * R.hum) * on; K.lift += w * R.tail * low;
    const mantle = S(0.3 * W, W, t) * (1 - end);
    K.openL += w * R.open * mantle; K.openR += w * R.open * mantle; K.raiseL += w * R.wingUp * mantle; K.raiseR += w * R.wingUp * mantle;
    K.belly += w * S(0.05, 0.45 * W, t) * (1 - 0.5 * spent) * (1 - end); K.throat += w * S(0.35 * W, 0.9 * W, t) * (1 - end);
    K.mouth += w * S(W - 0.06, W, t) * (1 - S(W + D, W + D + 0.25, t));
    K.ahead += w * S(0, 0.2, t) * (1 - end);
  } else if (act === ACT.ball) {
    const L = A.ball, up = S(0.02, 0.7 * W, t), rr = up * (1 - S(W - 0.06, W + 0.14, t)), feet = up * (1 - S(W - 0.04, W + 0.12, t)), after = t - W;
    K.pitch -= w * L.rear * rr; K.y -= w * (L.sit * rr + L.land * bump(t, W + 0.17, 0.09) - 0.03 * bump(t, W + 0.42, 0.12)); K.z -= w * L.back * rr;
    for (let f = 0; f < 8; f += 4) { KF[f + 1] += w * L.feetUp * feet; KF[f + 2] -= w * L.feetTuck * feet; KF[f + 3] += w * L.feetTip * feet; }
    const held = up * (1 - S(W - L.snap, W - 0.01, t)), spit = after <= 0 ? strike(W - L.snap, W, t, 2) : (1 - 0.25 * give(after)) * (1 - S(0.2, 0.8, after));
    K.rear += w * L.neckRear * held; K.coil += w * L.coil * held; K.reach += w * L.reach * spit; K.head += w * L.head * (spit - held);
    K.jaw += w * (after <= 0 ? L.jaw * S(0.3 * W, W - L.snap, t) + (1 - L.jaw) * strike(W - L.snap, W, t, 1.5) : 1 - S(0.08, 0.4, after));
    K.openL += w * L.open * rr; K.openR += w * L.open * rr; K.raiseL += w * L.wingUp * rr; K.raiseR += w * L.wingUp * rr;
    K.belly += w * S(0, 0.4 * W, t) * (1 - S(0, 0.5, after)); K.throat += w * S(0.25 * W, 0.8 * W, t) * (1 - S(0.05, 0.4, after));
    K.mouth += w * S(W - 0.08, W, t) * (1 - S(0.02, 0.3, after));
  }
}

// ---------------------------------------------------------------- the flight (task 12)
// Take-off, hover, landing. The body's height is told in the world's terms and then split: `pose.lift` carries the smooth climb (the
// view lifts the figure by it, the oval stays on the floor), the hips carry the crouch, the beat's rise and fall and the landing's give.
// A foot is on the floor while the body is no higher than its leg reaches, and hangs from the body above that. The beat runs on one
// phase from the take-off's push to the touch: the wings' places are a pure function of it (wing.ts), so are the body's rise and fall,
// which trail the stroke, and the neck's, the tail's and the legs', which trail the body. The take-off and the landing are pure
// functions of the server's `animT`: a dragon first seen in the middle of one shows that moment; first seen in the air, the hover.

export const MODE = { ground: 0, takeoff: 1, air: 2, land: 3 } as const;
/** The server's flight lift of a kind in builder units (`EntityKind::flight_lift`, exported with the hit boxes; gold's is the red one's in its own units). */
const LIFT: Record<DragonKind, number> = { red: HITBOX[KIND.RedDragon].lift * PER_PX.red, gold: HITBOX[KIND.RedDragon].lift * PER_PX.gold, white: HITBOX[KIND.WhiteDragon].lift * PER_PX.white };

/**
 * Every tuning number of the flight (rad, units, seconds; first guesses judged on strips of `?r3d=dragon`).
 * - `takeoff`: `gather` the share of the server's time it crouches in (the wings open and rise meanwhile); `crouch` units down, `nose`
 *   its pitch down in it; `push` units the legs stretch before the feet leave; `climb` s from the push to the hover's height (the
 *   server's time ends long before: the climb goes on).
 * - `labour`: the first beats: their `pace` (share of the hover's rate), how much `deep`er the stroke (the take-off's one stroke
 *   too) and how much larger the `bob`, easing out between `until` s after the take-off began.
 * - `bob`: the rise and fall with the beat: `size` units crest to trough, lowest at the beat's phase `low` (the stroke has begun:
 *   the body trails it) and highest `late` after the stroke's bottom; `pitch` rad the chest is lifted by a stroke; `legs`, `tail`,
 *   `neck`: how much later (beat share) they move; `swing` how much further the legs go than the body, `nod`, `wag` how far the
 *   neck and the tail bend for being behind.
 * - `hang`: the hover's stance: `pitch` (the chest up; small: the wings ride on it, and a wing far off level is seen edge-on from
 *   the game's camera), the forefeet and hind feet [back, down, toes hanging] (units, units, rad), `tail` its root's droop, the
 *   neck's `reach`, `stoop` and the head's `nose` down (it looks down at the floor), `aim` the neck's reach and the head's pitch
 *   while it breathes (down at the floor ahead), `trail` units the feet are left behind per unit/s flown.
 * - `lean`: rad of pitch per unit/s flown ahead, of roll per unit/s to the side and per rad/s turned, at most `most`.
 * - `splay`: units the feet slide out (fore, hind) under a body half a unit below its stance (the crouch, the landing's give).
 * - `back`: s over which a landing that was called off (the server found a hole under it and flies on) eases back into the hover's stance.
 * - `land`: `reach` units the legs stretch down for the floor; `fall` the descent's power (it starts slowly and arrives at speed);
 *   the wings held: `hold` how much of the held place against the beat's, `raise`, `sweep`, `twist`, `fold` of arm, hand and tips;
 *   `level` the share of the server's time from which the body levels out; `stiff` 1/s the legs take the fall up at, `deep` units
 *   the body gives below its stance (lowest about `deepAt` s after the touch, back by `up`), `again` the second settling's share of
 *   it at `againAt` s, `wide` s; `whip` rad the wings swing down when the body stops, `foldIn` s until they are folded,
 *   `tail` the tail's lift on the way down.
 */
export const DRAGON_FLIGHT = {
  takeoff: { gather: 1 / 3, crouch: 0.3, nose: 0.06, push: 0.35, climb: 1.6 },
  labour: { pace: 0.8, deep: 1.35, bob: 1.3, until: [0.9, 2.6] },
  bob: { size: 0.34, low: 0.13, late: 0.1, pitch: 0.05, legs: 0.14, tail: 0.1, neck: 0.12, swing: 1.3, nod: 0.1, wag: 0.06 },
  hang: { pitch: -0.14, fore: [0.35, -0.3, 0.6], hind: [0.55, 0.25, 0.9], tail: 0.18, reach: 0.15, stoop: 0.15, nose: 0.25, aim: [0.55, 0.45], trail: 0.12 },
  lean: { pitch: 0.07, roll: 0.05, turn: 0.05, most: 0.25 },
  splay: [0.4, 0.28], back: 0.7,
  land: {
    reach: 0.35, fall: 1.5, hold: 0.8, raise: [0.5, 0.62, 0.7], sweep: [0.2, 0.34, 0.44], twist: [0.2, 0.3, 0.36], fold: [0.05, 0.12, 0.16], level: 0.35,
    stiff: 10, deep: 0.36, deepAt: 0.24, up: 1.0, again: 0.35, againAt: 1.3, wide: 0.2, whip: 0.5, foldIn: 1.4, tail: 0.12,
  },
} as const;
const FL = DRAGON_FLIGHT;

/**
 * What the flight asks this frame (a scratch): `h` the hips' height above their stance (world), `lift` the part of it the view
 * carries, `bob` the beat's share of `h` and `late` the same a little later (what hangs follows that), `air` 0 standing .. 1
 * hanging in the air, `reach` 0..1 the legs stretched for the floor, `drop` units a foot hangs below its stance under the body,
 * `pitch` the flight's own pitch, `wing` how far the wings are the beat's (0..1),
 * `hold` how far they are held for the landing, `tau` s since the touch (-1: none), `deep` the stroke's reach.
 */
const FS = { mode: 0, h: 0, lift: 0, bob: 0, late: 0, air: 0, reach: 0, drop: 0, pitch: 0, wing: 0, hold: 0, tau: -1, deep: 1 };
/** The `t` at which `S(0, 1, t)` is `r` (0..1). */
const unS = (r: number): number => 0.5 - Math.sin(Math.asin(1 - 2 * clamp(r, 0, 1)) / 3);
/** The beat's rise and fall at `phase`: -1 at its lowest, 1 at its highest. */
function bobAt(phase: number): number {
  const r = BEAT.down + FL.bob.late - FL.bob.low, u = frac(phase - FL.bob.low);
  return -Math.cos(Math.PI * (u < r ? u / r : 1 + (u - r) / (1 - r)));
}
/** The wings' keyed places this frame, left and right. */
const KW: [WingState, WingState] = [newWing(), newWing()];

/** Advances the flight's clocks and fills `FS` and the flight's share of `K`. `at`: the anim's seconds. */
function flight(s: BuiltIn, at: number, dt: number, m: DragonMem, jump: boolean, dead: boolean): void {
  const T = CONST.DRAGON_TAKEOFF, TL = CONST.DRAGON_LAND, G = FL.takeoff.gather * T, H = LIFT[m.kind], LB = FL.labour, LD = FL.land;
  const up = !dead && (s.flags & FLAG.AIRBORNE) !== 0, was = m.mode;
  const mode = dead ? MODE.ground : up ? (s.anim === ANIM.Land ? MODE.land : MODE.air) : s.anim === ANIM.TakeOff ? MODE.takeoff : MODE.ground;
  m.mode = mode;
  let labour = 0;
  if (mode === MODE.ground) {
    // (first seen standing: it never flew; else the touch was the last frame's height)
    m.landT = jump ? 99 : was !== MODE.ground ? 0 : Math.min(99, m.landT + dt);
    // the beat runs on while the wings are folded away, then out to the top of a stroke (quickly: nothing shows it): the next take-off starts there
    if (!jump && (m.landT < LD.foldIn || m.ww > 0)) m.beat += BEAT.rate * dt; else if (jump) m.beat = 0; else m.beat = Math.min(Math.ceil(m.beat - 1e-9), m.beat + 3 * BEAT.rate * dt);
    m.climb = 99; m.backT = 99;
  } else {
    if (mode === MODE.takeoff) {
      if (was !== MODE.takeoff || jump) m.beat0 = jump ? 0 : frac(m.beat);
      // the one hard stroke: from the top when the legs push to the bottom at the server's time
      m.climb = Math.min(at, T); m.beat = m.beat0 + (BEAT.down * Math.max(0, m.climb - G)) / (T - G);
      labour = 1; m.took = true; m.backT = 99;
    } else if (mode === MODE.air && was === MODE.land && !jump) {
      // a landing called off (the server found a hole under it and flies on): it climbs back from the height it had come down to
      m.climb = G + FL.takeoff.climb * unS(m.pose.lift / H); m.took = false; m.backT = 0; m.backR = m.landR; m.backH = NaN;
      labour = 1; m.beat += BEAT.rate * LB.pace * dt;
    } else {
      // (first seen in the air: the hover; in the air with no take-off seen: it rises from where it is, with no crouch)
      if (jump) { m.took = true; m.backT = 99; } else if (was === MODE.ground) { m.took = false; m.backT = 99; } else m.backT = Math.min(99, m.backT + dt);
      m.climb = jump ? 99 : was === MODE.ground ? G : Math.min(99, m.climb + dt);
      labour = 1 - S(LB.until[0], LB.until[1], m.climb);
      if (jump) m.beat = 0; else m.beat += BEAT.rate * (1 - (1 - LB.pace) * labour) * dt;
    }
    m.landT = 99;
  }
  if (m.beat > 64) m.beat -= 64;
  const c = m.climb, risen = c >= 99 ? 1 : S(G, G + FL.takeoff.climb, c), size = 0.5 * FL.bob.size * (1 + (LB.bob - 1) * labour);
  FS.mode = mode; FS.tau = -1; FS.hold = 0; FS.reach = 0; FS.deep = 1 + (LB.deep - 1) * labour;
  let bobW = 0, level = 0, tailUp = 0;
  if (mode === MODE.ground) {
    const t = m.landT, X = m.landX, V = m.landV, r0 = m.landR;
    FS.lift = 0; FS.air = 0; FS.wing = 0; FS.h = 0;
    if (t < 90) {
      // the legs take the fall up; the weight goes on down, comes back slowly and settles once more, smaller
      // (`on`: a landing was under way, or it is caught up with now: a dragon that is on the floor with no landing seen comes down from where it was)
      const k = clamp(X / LD.reach, 0, 1), on = r0 + (1 - r0) * S(0, 0.35, t), give = S(0.02, LD.deepAt, t) * (1 - S(LD.deepAt + 0.1, LD.up, t)) + LD.again * bump(t, LD.againAt, LD.wide);
      FS.h = (X + (V + LD.stiff * X) * t) * Math.exp(-LD.stiff * t) - LD.deep * k * give;
      FS.tau = t; FS.hold = LD.hold * on; FS.wing = clamp(1 - t / LD.foldIn, 0, 1); FS.reach = on;
      FS.air = (1 - S(0, 0.45, t)) * k;
      level = on; tailUp = LD.tail * (1 - S(0.05, 0.5, t)) * k * r0; bobW = (1 - r0) * (1 - S(0, 0.3, t));
    }
    FS.drop = FL.takeoff.push + (LD.reach - FL.takeoff.push) * FS.reach;
  } else if (mode === MODE.land) {
    const u = clamp(at / TL, 0, 1), e = Math.pow(u, LD.fall), from = H * risen;
    bobW = 1 - S(0, 0.6, u);
    FS.lift = from * (1 - e); FS.h = FS.lift + LD.reach * e;
    FS.air = 1; FS.wing = 1; FS.hold = LD.hold * S(0.05, 0.45, u); FS.reach = S(0.1, 0.7, u); level = S(LD.level, 1, u); tailUp = LD.tail * FS.reach;
    FS.drop = FL.takeoff.push + (LD.reach - FL.takeoff.push) * FS.reach;
    m.landV = ((LD.reach - from) * LD.fall) / TL;
  } else {
    // (`back`: what is left of a landing that was called off: the legs' reach, the levelled body and the lifted tail ease away)
    const crouch = c >= 99 || !m.took ? 0 : S(0, 0.85 * G, c) * (1 - S(G, G + 0.22, c)), back = m.backT < FL.back ? m.backR * (1 - S(0, FL.back, m.backT)) : 0;
    bobW = c >= 99 ? 1 : S(G, T, c);
    FS.lift = H * risen; FS.h = FS.lift - FL.takeoff.crouch * crouch;
    FS.air = c >= 99 || m.backT < 99 ? 1 : S(G + 0.05, T + 0.4, c); FS.wing = clamp(c / G, 0, 1);
    FS.reach = back; level = back; tailUp = LD.tail * back;
    FS.drop = FL.takeoff.push * (c >= 99 ? 1 : S(G - 0.05, G + 0.25, c)) * (1 - back) + LD.reach * back;
    K.pitch += FL.takeoff.nose * crouch; K.coil += 0.3 * crouch; K.lift -= 0.1 * crouch;
    // (no landing seen: it comes down from where it is, at no speed)
    m.landV = 0;
  }
  FS.bob = bobW * size * bobAt(m.beat); FS.late = bobW * size * bobAt(m.beat - FL.bob.legs);
  FS.h += FS.bob;
  // (a landing called off: the hips go on from the height they had, and what is between eases away)
  if (m.backT < FL.back) { if (Number.isNaN(m.backH)) m.backH = m.landX - FS.h; FS.h += m.backH * (1 - S(0, FL.back, m.backT)); }
  // what the touch starts from: the height and how far the landing had come
  if (mode !== MODE.ground) { m.landX = FS.h; m.landR = FS.reach; }
  // the wings' share of the beat and their hold never jump: they go where the moment asks no faster than wings open and fold
  if (jump) { m.ww = FS.wing; m.hold = FS.hold; } else { m.ww += clamp(FS.wing - m.ww, -dt / LD.foldIn, dt / G); m.hold += (FS.hold - m.hold) * (1 - Math.exp(-dt * 14)); }
  FS.wing = m.ww; FS.hold = m.hold;
  // a body far below its stance spreads its feet (the legs fold only so far)
  const sunk = clamp((FS.lift - FS.h) / 0.5, 0, 1);
  for (let i = 0; i < 4; i++) KF[i * 4] += (i % 2 === 0 ? 1 : -1) * FL.splay[i >> 1] * sunk;
  // it leans into the way it flies and banks into a turn; a stroke lifts the chest; the landing levels it out
  const a = FS.air, cf = Math.cos(m.face), sf = Math.sin(m.face), most = FL.lean.most;
  const ahead = m.bvx * cf + m.bvz * sf, side = m.bvx * sf - m.bvz * cf;
  FS.pitch = a * (1 - level) * (FL.hang.pitch + clamp(ahead * FL.lean.pitch, -most, most)) - FL.bob.pitch * bobW * bobAt(m.beat - 0.05);
  K.y += FS.h - FS.lift; K.pitch += FS.pitch;
  K.roll += a * (1 - level) * clamp(-side * FL.lean.roll - m.faceV * FL.lean.turn, -most, most);
  // the neck hangs forward and looks down, and nods after the body; the tail hangs and swings after it
  // (how far each is behind the body in the beat's rise and fall: about -1.5..1.5)
  // (breathing in the air the neck is the breath's own, aimed down at the floor ahead and held there: it does not nod)
  const breath = clamp(K.ahead, 0, 1), calm = 1 - breath;
  const neck = calm * bobW * (bobAt(m.beat - FL.bob.neck) - bobAt(m.beat)) * FL.bob.nod, tail = bobW * (bobAt(m.beat - FL.bob.tail) - bobAt(m.beat)) * FL.bob.wag;
  K.reach += a * (FL.hang.reach * calm + FL.hang.aim[0] * breath) + neck; K.stoop += a * FL.hang.stoop * calm; K.head += a * (FL.hang.nose * calm + FL.hang.aim[1] * breath) - 0.8 * neck;
  // (`K.lift` + bends the tail's root down and its outer part up: a hanging tail)
  K.lift += a * (1 - FS.reach) * FL.hang.tail - tailUp + tail;

  // the wings: the beat, laid over by the place they are held in for the landing; when the body stops they swing on down
  for (let w = 0; w < 2; w++) {
    const kw = KW[w];
    wingBeat(kw, m.beat, FS.deep);
    for (let k = 0; k < 3; k++) {
      const part = k === 0 ? kw.arm : k === 1 ? kw.hand : kw.tips, hold = FS.hold;
      const whip = FS.tau < 0 ? 0 : LD.whip * m.landR * BEAT.out[k] * bump(FS.tau - 0.05 * k, 0.22, 0.16);
      part.raise += (LD.raise[k] - part.raise) * hold - whip; part.sweep += (LD.sweep[k] - part.sweep) * hold;
      part.pitch += (LD.twist[k] - part.pitch) * hold; part.fold += (LD.fold[k] - part.fold) * hold;
    }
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
  // (an anim's clock that is no number counts as its start)
  const animT = Number.isFinite(s.animT) ? Math.max(0, s.animT) : 0;

  // ---------------------------------------------------------------- the attacks, the flinch, the death: what they add this frame
  clearK();
  const deadNow = (s.flags & FLAG.DEAD) !== 0, id = deadNow ? ACT.none : actOf(s.anim);
  // (a dragon first seen dead lies there at once)
  m.dead = !deadNow ? -1 : jump ? 60 : m.dead < 0 ? 0 : m.dead + dt;
  // (an attack is new when its anim was not sent before, is another one, or its clock fell back: the same anim again)
  const fresh = id !== ACT.none && (first || !m.on || id !== m.act || animT < m.actT - 0.05);
  if (jump) {
    // (a claw that starts on a long frame takes its turn of the sides too)
    if (fresh && id === ACT.claw) m.side = -m.side;
    m.old = ACT.none; m.act = id; m.actT = animT; m.actW = id ? 1 : 0; m.on = id !== ACT.none; m.cut = false;
  } else if (fresh) {
    // a new attack: the one before fades under it and runs on
    if (m.act !== ACT.none && m.actW > 0) { m.old = m.act; m.oldT = m.actT; m.oldW = m.actW; m.oldSide = m.side; }
    m.act = id; m.actT = animT; m.actW = 1; m.on = true; m.cut = false;
    if (id === ACT.claw) m.side = -m.side;
  } else if (id !== ACT.none) m.actT = Math.max(m.actT, animT);
  else if (m.act !== ACT.none) {
    if (m.on) {
      // its anim is no longer sent: before the blow it was broken off; a breath that ends early goes straight to its end
      m.on = false; m.cut = m.actT < blowAt(m.kind, m.act) || deadNow;
      if (m.act === ACT.breath && !m.cut) m.actT = Math.max(m.actT, blowAt(m.kind, m.act) + TIMES[m.kind].channel);
    }
    if (deadNow) m.cut = true;
    if (m.cut) m.actW -= dt * A.fade; else m.actT += dt;
    if (m.actW <= 0 || m.actT >= endOf(m.kind, m.act)) { m.act = ACT.none; m.actW = 0; }
  }
  if (m.old !== ACT.none) { m.oldT += dt; m.oldW -= dt * A.over; if (m.oldW <= 0) m.old = ACT.none; }
  if (m.act !== ACT.none) attack(m.kind, m.act, m.actT, S(0, 1, m.actW), m.side);
  if (m.old !== ACT.none) attack(m.kind, m.old, m.oldT, S(0, 1, m.oldW), m.oldSide);

  // the flinch: head and neck go the way the blow travelled, the body a tenth of it; a blow without a direction is not told
  const hurtNow = (s.flags & FLAG.HURT) !== 0;
  if (hurtNow && !m.lastHurt && !first && !deadNow) {
    m.hurtT = s.hurtDir === null ? -1 : 0;
    // (not told which way: from the front)
    const rel = (s.hurtDir ?? m.face + Math.PI) - m.face;
    m.hurtA = Math.cos(rel); m.hurtL = -Math.sin(rel);
  } else if (m.hurtT >= 0) m.hurtT += dt;
  if (m.hurtT >= A.hurt.len || jump) m.hurtT = -1;
  m.lastHurt = hurtNow;
  if (m.hurtT >= 0) {
    const H = A.hurt, k = S(0, H.in, m.hurtT) * (1 - S(H.in, H.len, m.hurtT));
    K.nyaw += H.yaw * k * m.hurtL; K.x += H.body * k * m.hurtL; K.z += H.body * k * m.hurtA;
    if (m.hurtA > 0) K.reach += H.fwd * k * m.hurtA; else { K.coil -= H.back * k * m.hurtA; K.head += 0.2 * k * m.hurtA; }
    K.raiseL += 0.08 * k; K.raiseR += 0.08 * k;
  }

  // the death: the legs give, hips first, the wings slide open onto the floor, the neck falls last
  let alive = 1;
  if (m.dead >= 0) {
    const D = A.dead, d = m.dead, hind = S(0, 0.7, d), fore = S(0.25, 1, d), fall = Math.pow(S(0.75, 1.55, d), 1.6), wide = S(0.2, 1.3, d);
    alive = 1 - S(0, D.glow, d);
    K.y -= D.sink * 0.5 * (hind + fore); K.pitch += (D.sink * 0.5 * (fore - hind)) / 1.83; K.roll += D.roll * S(0.3, 1.2, d);
    for (let i = 0; i < 4; i++) KF[i * 4] += (i % 2 === 0 ? 1 : -1) * D.splay[i >> 1] * S(0.1, 0.9, d);
    K.rear += 0.25 * S(0, 0.4, d) * (1 - fall); K.lay += D.neck * fall; K.nyaw += D.turn * fall;
    K.cheek += D.cheek * S(1.3, 1.8, d); K.jaw += D.jaw * S(1.4, 1.9, d);
    K.openL += wide; K.openR += wide; K.raiseL -= D.wingDown * S(0.4, 1.4, d); K.raiseR -= D.wingDown * S(0.4, 1.4, d);
    K.ahead += S(0, 0.5, d); K.still += S(0, 0.6, d);
  }

  // the flight: its clocks, the body's height, what hangs and the wings' beat
  flight(s, animT, dt, m, jump, deadNow);

  const look = s.look === null ? 0 : (1 - clamp(K.ahead, 0, 1)) * clamp(wrap(s.look - (jump ? s.aim : m.face)), -P.look.max, P.look.max);

  // ---------------------------------------------------------------- the body's place and facing, and the gait's phase
  let dPhase = 0, now = 0;
  if (jump) {
    // (kept within a half turn here too: the tail's headings are set anew below)
    m.turn = wrap(m.turn + wrap(s.aim - m.face));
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
    // while an attack's anim is sent the body closes what is left to the aim: the blow goes along the aim
    // (at most `closeMost` rad/s; the feet step round for it as for any turn. The server's aim stands still through a wind-up
    // but for a glance begun just before it, which can go on turning the body: `close` keeps the facing within a few degrees then too)
    if (m.on) {
      const cap = A.closeMost * dt, rest = clamp(wrap(s.aim - m.face) * (1 - Math.exp(-dt * A.close)), -cap, cap);
      m.face = wrap(m.face + rest); m.turn += rest; turned += rest;
    }
    // the unwrapped angle is kept small: a whole turn is taken off it and off the tail's headings, which lie against it
    if (Math.abs(m.turn) > Math.PI) { const whole = Math.sign(m.turn) * TAU; m.turn -= whole; for (let i = 0; i < TAIL_N; i++) m.tailH[i * 2] += whole; }
    const ox = m.bx, oz = m.bz;
    spring(ox - ex, m.bvx, P.follow, dt); m.bx = ex + SX; m.bvx = SV;
    spring(oz - ez, m.bvz, P.follow, dt); m.bz = ez + SX; m.bvz = SV;
    dPhase = Math.hypot(m.bx - ox, m.bz - oz) / G.stride + Math.abs(turned) / (G.turn + (G.turnFast - G.turn) * S(F.max, F.fast, Math.abs(m.faceV)));
    if (m.need) dPhase = Math.max(dPhase, dt * G.idle);
    // (in a take-off, in the air and coming down nothing steps)
    if (FS.mode !== MODE.ground || FS.h > FS.drop) dPhase = 0;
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
  // what hangs from a flying body: the legs trail the beat (`FS.late`) and swing a little further than the body
  const hangW = FS.air * (1 - FS.reach), legs = FS.h - FS.bob + FS.late * FL.bob.swing, hipsZ = placeOf(m.kind, 'hips')[2];
  for (let i = 0; i < 4; i++) {
    const u = frac(ph - OFFSET[i]), q = i * 3, f = i * 4, HG = i < 2 ? FL.hang.fore : FL.hang.hind;
    let y = 0, tip = 0, back = 0;
    home(m, i);
    // a foot is off the floor when the body is higher than its leg reaches (a pitched body carries its forefeet with the chest)
    const fh = legs - FS.drop - HG[1] * hangW - Math.sin(FS.pitch) * (HOME[1] - hipsZ);
    if (fh > 0) {
      // it hangs under the body: its place on the floor goes with the body, so it is set down where it belongs
      placeFor(m, i, m.bx, m.bz, m.face);
      const part = jump ? 1 : 1 - Math.exp(-dt * 14), off = S(0, 0.4, fh) * hangW;
      m.plant[q] += (AT[0] - m.plant[q]) * part; m.plant[q + 1] += (AT[1] - m.plant[q + 1]) * part; m.plant[q + 2] += wrap(AT[2] - m.plant[q + 2]) * part;
      m.air[i] = 0;
      y = fh; tip = HG[2] * off; back = (HG[0] + FL.hang.trail * m.speed) * off;
    } else if (!jump && u < G.swing) {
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
    // (an attack lifts a foot off its place and brings it back; a raking paw is drawn onto the middle line)
    // (the view lifts a flier by `FS.lift`: heights here are against the lifted figure)
    pose.feet[f] = (dx * sf - dz * cf + KF[f]) * (1 - Math.min(1, KC[i])); pose.feet[f + 1] = y - FS.lift + KF[f + 1]; pose.feet[f + 2] = dx * cf + dz * sf + KF[f + 2] - back; pose.feet[f + 3] = tip + KF[f + 3];
    pose.feetYaw[i] = -wrap(m.plant[q + 2] - m.face);
  }
  m.need = need;

  // ---------------------------------------------------------------- the trunk: the weight on the footfalls, the swing of the spine
  // (a dead dragon does not breathe; the breath attack fills the ribs past a resting breath)
  const quiet = 1 - Math.min(1, K.still), br0 = (0.5 - 0.5 * Math.cos((TAU * m.t) / P.breath.every)) * quiet, br = br0 + K.ribs;
  // a fore foot lands at `swing` of its half cycle, its pair's hind foot `lag` later; the body is lowest `late` after
  const w2 = frac(2 * ph), dS = W.shoulders * dip(w2, 2 * (G.swing + W.late)) * g, dH = W.hips * dip(w2, 2 * (G.swing + G.lag + W.late)) * g;
  const sway = Math.sin(TAU * (ph - W.swayAt)) * W.sway * g, trunkLen = 1.83;
  const R = pose.root, dbx = m.bx - ex, dbz = m.bz - ez, low = P.stance.low + W.low * g + dH - P.breath.hips * br;
  const walkRoll = W.roll * Math.sin(TAU * (ph - W.swayAt - 0.1)) * g;
  R[0] = dbx * sf - dbz * cf + K.x; R[1] = -low + K.y; R[2] = dbx * cf + dbz * sf + K.z;
  R[3] = sway + K.yaw; R[4] = P.stance.pitch + (dS - dH) / trunkLen + K.pitch; R[5] = walkRoll + K.roll;
  // the shoulders swing against the hips; the neck's root gives the swing back, so the head keeps its line
  for (let i = 0; i <= TRUNK_N; i++) {
    pose.spine[i * 3] = (-2 * sway + K.bend) / (TRUNK_N + 1); pose.spine[i * 3 + 1] = P.stance.spine[i] + K.arch / (TRUNK_N + 1); pose.spine[i * 3 + 2] = i === TRUNK_N ? -walkRoll : 0;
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
    pose.neck[i * 2] = -L.shares[i] * a + (i < 3 ? lateSway / 3 : 0) + turnLead / NECK_N + K.nyaw / NECK_N;
    pose.neck[i * 2 + 1] = P.neck[i] + (i < 3 ? (-m.nod * 0.8 - lean) / 3 : 0) + (i < 4 ? L.dip * Math.abs(a) : -L.dip * 0.6 * Math.abs(a))
      + K.coil * A.coil[i] + K.reach * A.reach[i] + K.rear * A.rear[i] + K.stoop * A.stoop[i] + K.lay * A.lay[i];
  }
  pose.head[0] = -L.shares[NECK_N] * m.head; pose.head[1] = P.head + lean * 0.5 + K.head; pose.head[2] = L.roll * (m.head - m.neckA) + K.cheek;
  // the eyes are there first: they turn at once (eased over a few frames), the head follows and they come back to its middle
  const eyes = clamp(-(look - m.head) / L.eyes, -1, 1);
  pose.gaze[0] = jump ? eyes : pose.gaze[0] + (eyes - pose.gaze[0]) * (1 - Math.exp(-dt * L.eyeRate)); pose.gaze[1] = 0;

  // ---------------------------------------------------------------- the tail: a chain behind the hips' heading; the loose curve it lies in
  // (on the ground the tail keeps level whatever the hips' pitch; in the air it goes with the body's line)
  const T = P.tail, hipsYaw = -m.turn + sway * T.drive + K.tyaw, tailPitch = -pitch * (1 - 0.8 * FS.air);
  if (jump) { for (let i = 0; i < TAIL_N; i++) { m.tailH[i * 2] = hipsYaw; m.tailH[i * 2 + 1] = tailPitch; } m.tailV.fill(0); }
  else chainStep(m.tailH, m.tailV, hipsYaw, tailPitch, dt);
  const sink = low / T.floor[2];
  for (let i = 0; i < TAIL_N; i++) {
    const before = i === 0 ? -m.turn + sway : m.tailH[i * 2 - 2], beforeP = i === 0 ? 0 : m.tailH[i * 2 - 1], u = i / (TAIL_N - 1), fromTip = TAIL_N - 1 - i;
    const stir = fromTip < T.stir[1] ? T.stir[0] * (1 - fromTip / T.stir[1]) * Math.sin((TAU * m.t) / P.breath.every - 1 - fromTip * T.stir[2]) : 0;
    // (a whip's keyed sweep lies on top; a lifted tail rises at its root and levels out further back)
    pose.tail[i * 2] = clamp(m.tailH[i * 2] - before, -T.max, T.max) + T.curve[0] * Math.sin(TAU * T.curve[1] * u + T.curve[2]) + stir * quiet + KT[i];
    pose.tail[i * 2 + 1] = clamp(m.tailH[i * 2 + 1] - beforeP, -T.max, T.max) + (i === T.floor[0] ? -sink : i === T.floor[1] ? sink : 0) + (i < 3 ? -K.lift : i >= 7 && i < 10 ? K.lift * 0.6 : 0);
  }

  // ---------------------------------------------------------------- the wings: folded, lifted by the breath, sinking on a footfall
  const raise = P.breath.wings * br0 - W.wings * dip(w2, 2 * (G.swing + W.late) + 0.12) * g;
  m.wl.raise = raise + K.raiseL; m.wr.raise = raise + K.raiseR;
  // (at rest they are not folded tight: `relax` of the way open, the arm lifted off the flank and the elbow let out)
  m.wl.fold = 1 - clamp(P.relax + K.openL, 0, 1); m.wr.fold = 1 - clamp(P.relax + K.openR, 0, 1);
  wingStep(m.sl, m.wl, jump ? 1 : dt); wingStep(m.sr, m.wr, jump ? 1 : dt);
  // in the air the beat's places lie over the springs': opening, the arm leads and the tips come last; folding away, the tips close first
  const ww = FS.wing, wa = S(0, 0.76, ww), wh = S(0.12, 0.88, ww), wt = S(0.24, 1, ww);
  wingMix(pose.wings[0], m.sl, KW[0], wa, wh, wt); wingMix(pose.wings[1], m.sr, KW[1], wa, wh, wt);

  // ---------------------------------------------------------------- the glows: the embers at rest, the breath's fire rising, all out in death
  const GL = A.glow;
  pose.glow[0] = alive * clamp(GL.belly + GL.breath * br0 + (1 - GL.belly) * K.belly, 0, 1);
  pose.glow[1] = alive * clamp(GL.throat + (1 - GL.throat) * K.throat, 0, 1);
  pose.glow[2] = alive * clamp(K.mouth, 0, 1); pose.glow[3] = alive * GL.eyes;
  pose.alive = alive;

  pose.breathe = br; pose.jaw = clamp(K.jaw, 0, 1);
  pose.fly = FS.air; pose.beat = frac(m.beat); pose.billow = FS.wing * strokeWay(m.beat - 0.04); pose.lift = FS.lift;
  return pose;
}
