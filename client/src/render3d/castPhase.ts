/** Where a timed cast is in its animation: a start into the hold, a looping hold, a release. The phases are fixed in seconds, never a clip stretched to the cast. */
export const CAST_START = 0.35;
export const CAST_RELEASE = 0.3;
export const CAST_HOLD_PERIOD = 1.2;

export type CastPhase = { phase: 'start' | 'hold' | 'release'; u: number };

/** `t` seconds into a cast of `len` seconds. A cast shorter than start + release splits its length in their proportion. */
export function castPhase(t: number, len: number): CastPhase {
  if (!(len > 0)) return { phase: 'release', u: 1 };
  const k = Math.min(1, len / (CAST_START + CAST_RELEASE));
  const s = CAST_START * k, r = CAST_RELEASE * k;
  if (t < s) return { phase: 'start', u: Math.max(0, t / s) };
  if (t >= len - r) return { phase: 'release', u: Math.min(1, (t - (len - r)) / r) };
  return { phase: 'hold', u: ((t - s) / CAST_HOLD_PERIOD) % 1 };
}

/** A cast announced at clock `at`: its length `len` (s). Figures draw from the interpolation, so a Channel already running when the cast arrived is another one. */
export type CastNote = { len: number; at: number; local?: boolean };

/** The announced length for a Channel `animT` seconds old at clock `now`, or undefined when that Channel began before the cast arrived. */
export function castLenFor(n: CastNote | undefined, animT: number, now: number | null): number | undefined {
  return n && animT <= (now ?? n.at) - n.at + 0.05 ? n.len : undefined;
}
