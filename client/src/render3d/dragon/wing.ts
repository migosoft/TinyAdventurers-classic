// The dragon's wings (#377): what a pose asks of a wing and the three lagging parts that follow it. No pose keys a wing joint: a pose
// names a target, the arm follows the target, the hand the arm and the finger tips the hand, so every change of a heavy wing gets its
// follow-through; `placeDragon` (skeleton.ts) lays the parts onto the wing's bones. Pure; nothing here allocates per frame.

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
