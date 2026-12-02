// The acts of the Ranger's dev page (#486, `?r3d=ranger`): each is a loop of what a run would send for an Elven Ranger, as a pure function
// of the seconds into the loop. `rangerDev` is what the page itself does to the Ranger meanwhile (its way over the floor).
// Only `stand` works so far; the other acts are listed (the plan's) and fall back to `stand` until their tasks build them.

import { ANIM, MOVE_MODE } from '../generated/defs';
import type { EntState } from '../game/world';

export type RangerAct = 'stand' | 'walk' | 'shoot' | 'melee' | 'cast' | 'hurt' | 'frozen' | 'stone' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';
export const RANGER_ACTS: readonly RangerAct[] = ['stand', 'walk', 'shoot', 'melee', 'cast', 'hurt', 'frozen', 'stone', 'entangled', 'sleep', 'wade', 'swim', 'dive', 'drown', 'fall', 'lying'];
/** The acts that work so far: the dev page shows a button for each. */
export const BUILT_ACTS: readonly RangerAct[] = ['stand'];
/** The act a page really plays: one that is not built yet is `stand`. */
export const playable = (act: RangerAct): RangerAct => (BUILT_ACTS.includes(act) ? act : 'stand');

/** The standing loop's length (s). */
const STAND = 4;
/** The loop's length in seconds. */
export const actPeriod = (_act: RangerAct): number => STAND;

/** What a run would send for the Ranger `at` seconds into the act's loop (any `at`: the loop repeats): anim, animMs, flags, mode, effects, drown. */
export function rangerAct(act: RangerAct, at: number): Pick<EntState, 'anim' | 'animMs' | 'flags' | 'mode' | 'effects' | 'drown'> {
  const s = at - Math.floor(at / actPeriod(act)) * actPeriod(act);
  return { anim: ANIM.Idle, animMs: s * 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0 };
}

/** What the page itself does to the Ranger in an act: `turn` rad added to its aim, `along` game px it stands ahead of its place along the aim. */
export function rangerDev(_act: RangerAct, _at: number): { turn: number; along: number } {
  return { turn: 0, along: 0 };
}
