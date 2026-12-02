// The dragon's wings (#377): what a pose asks of a wing and the three lagging parts that follow it. On the ground no pose keys a wing
// joint: a pose names a target, the arm follows the target, the hand the arm and the finger tips the hand, so every change of a heavy
// wing gets its follow-through. In the air the beat (below) places the three parts from its phase, each further out later than the one
// before. `placeDragon` (skeleton.ts) lays the parts onto the wing's bones. Pure; nothing here allocates per frame.

/**
 * What a pose asks of a wing. `fold`: 0 fully open, 1 folded along the flank (the rest). The others are rad on top of the folded
 * wing: `raise` up about the body's forward axis, `sweep` back, `pitch` the leading edge up.
 */
export interface WingTarget { fold: number; raise: number; sweep: number; pitch: number }
export interface WingState {
  arm: WingTarget; hand: WingTarget; tips: WingTarget; /** The parts' speeds. */ armV: WingTarget; handV: WingTarget; tipsV: WingTarget;
  /** The last step's target: a frame's steps ramp from it to the new one, so the frame rate does not shift the wing in time. */
  aim: WingTarget;
}

/**
 * The wings' motion. `rates`: 1/s the arm, the hand and the tips follow at (arm and hand critically damped, the tips with
 * `tipDamping`, so they swing past and settle); `maxDt`: a longer frame snaps; `step`: the longest step the springs take.
 */
export const WING = { rates: [14, 10, 7], tipDamping: 0.65, maxDt: 0.1, step: 1 / 120, rest: { fold: 1, raise: 0, sweep: 0, pitch: 0 } } as const;

const KEYS = ['fold', 'raise', 'sweep', 'pitch'] as const;
/** A wing lying still on `rest`. */
export function newWing(rest: WingTarget = WING.rest): WingState {
  const at = (): WingTarget => ({ ...rest }), still = (): WingTarget => ({ fold: 0, raise: 0, sweep: 0, pitch: 0 });
  return { arm: at(), hand: at(), tips: at(), armV: still(), handV: still(), tipsV: still(), aim: at() };
}

/** Advances the three parts; `dt` 0 changes nothing; `dt` over `WING.maxDt` snaps every part to the target. */
export function wingStep(w: WingState, target: WingTarget, dt: number): void {
  if (!(dt > 0)) return;
  if (dt > WING.maxDt) {
    for (let j = 0; j < 4; j++) { const k = KEYS[j]; w.arm[k] = w.hand[k] = w.tips[k] = w.aim[k] = target[k]; w.armV[k] = w.handV[k] = w.tipsV[k] = 0; }
    return;
  }
  const n = Math.ceil(dt / WING.step - 1e-6), h = dt / n, ra = WING.rates[0], rh = WING.rates[1], rt = WING.rates[2];
  for (let i = 1; i <= n; i++) for (let j = 0; j < 4; j++) {
    const k = KEYS[j], to = w.aim[k] + (target[k] - w.aim[k]) * (i / n);
    w.armV[k] += (ra * ra * (to - w.arm[k]) - 2 * ra * w.armV[k]) * h; w.arm[k] += w.armV[k] * h;
    w.handV[k] += (rh * rh * (w.arm[k] - w.hand[k]) - 2 * rh * w.handV[k]) * h; w.hand[k] += w.handV[k] * h;
    w.tipsV[k] += (rt * rt * (w.hand[k] - w.tips[k]) - 2 * WING.tipDamping * rt * w.tipsV[k]) * h; w.tips[k] += w.tipsV[k] * h;
  }
  for (let j = 0; j < 4; j++) w.aim[KEYS[j]] = target[KEYS[j]];
}

// ---------------------------------------------------------------- the beat (the flight)
/**
 * The beat of a flying dragon's wings. No spring carries it: a spring would damp a stroke this fast and could not show a dragon first
 * seen in the air, so each part's place is a pure function of the beat's phase (0 the top of the stroke, `down` its bottom), and the
 * follow-through is in the phases: the hand is `lag[1]` of a beat behind the arm, the finger tips `lag[2]`, and each reaches further.
 * - `rate`: beats a second in the hover. `down`: the share of a beat the down stroke takes (the up stroke is the longer, lighter one).
 * - `mid`, `amp`: the stroke's middle and half reach (rad up from level) of arm, hand and tips.
 * - `fold`: how far each part closes on the up stroke (the wing is drawn in to slip up through the air, and spread to press it down).
 * - `sweep`: rad the wing goes forward on the way down and back on the way up; `twist`: rad the leading edge dips on the way down and
 *   lifts on the way up (the trailing edge is left behind by the air); `out`: how much more of sweep and twist the parts further out take.
 * (The user, 2026-12-02: the flap was stiff and the wing drew in too far before the up stroke. Since then the outer parts trail the arm
 * by half as much again and swing further (`lag` was [0, 0.07, 0.15], `amp` [0.3, 0.44, 0.6]), the wing closes less than half as far on
 * the way up (`fold` was [0.2, 0.45, 0.55]) and twists a little more (`twist` was [0.05, 0.12]).)
 */
export const BEAT = {
  rate: 0.85, down: 0.45, lag: [0, 0.1, 0.21],
  mid: [0.06, 0.04, 0.0], amp: [0.3, 0.48, 0.72], fold: [0.06, 0.16, 0.24],
  sweep: 0.2, twist: [0.07, 0.17], out: [0.6, 1, 1.5],
} as const;

const PARTS = ['arm', 'hand', 'tips'] as const;
/** The stroke at `phase` (cycles, any): `STROKE_C` 1 at the top .. -1 at the bottom, `STROKE_S` + on the way down, - on the way up. */
let STROKE_C = 0, STROKE_S = 0;
export function stroke(phase: number): void {
  const p = phase - Math.floor(phase), d = BEAT.down, a = Math.PI * (p < d ? p / d : 1 + (p - d) / (1 - d));
  STROKE_C = Math.cos(a); STROKE_S = Math.sin(a);
}
/** How far through its way down (+) or up (-) the wing's arm is at `phase`, -1..1. */
export function strokeWay(phase: number): number { stroke(phase); return STROKE_S; }

/** Writes the three parts of a beating wing at `phase` (cycles) into `w`; `deep` scales the stroke's reach (1: the hover's). */
export function wingBeat(w: WingState, phase: number, deep: number): void {
  for (let k = 0; k < 3; k++) {
    stroke(phase - BEAT.lag[k]);
    const part = w[PARTS[k]], up = STROKE_S < 0 ? -STROKE_S : 0, dn = STROKE_S > 0 ? STROKE_S : 0, o = BEAT.out[k];
    part.raise = BEAT.mid[k] + BEAT.amp[k] * deep * STROKE_C;
    part.fold = BEAT.fold[k] * up * up;
    part.sweep = -BEAT.sweep * o * STROKE_S;
    part.pitch = o * (BEAT.twist[1] * up - BEAT.twist[0] * dn);
  }
}

/** `out` = `a` with `b` laid over it, each part by its own weight (0: `a`, 1: `b`). */
export function wingMix(out: WingState, a: WingState, b: WingState, arm: number, hand: number, tips: number): void {
  for (let k = 0; k < 3; k++) {
    const o = out[PARTS[k]], x = a[PARTS[k]], y = b[PARTS[k]], w = k === 0 ? arm : k === 1 ? hand : tips;
    for (let j = 0; j < 4; j++) { const key = KEYS[j]; o[key] = x[key] + (y[key] - x[key]) * w; }
  }
}
