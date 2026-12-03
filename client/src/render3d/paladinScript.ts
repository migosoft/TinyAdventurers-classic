// The acts of the Paladin's dev page (#493, `?r3d=paladin`): each is a loop of what a run would send for a Paladin, as a pure function of the
// seconds into the loop. `paladinDev` is what the page itself does to the Paladin meanwhile (its way over the floor, its aim).
// Only `stand` is built so far (stage 1); the motion comes with stage 2, and every other act plays as `stand` until then.

import { ANIM, MOVE_MODE } from '../generated/defs';
import type { EntState } from '../game/world';

export type PaladinAct = 'stand' | 'walk' | 'strike' | 'smite' | 'judgement' | 'cast' | 'ritual' | 'hurt' | 'frozen' | 'stone' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';
export const PALADIN_ACTS: readonly PaladinAct[] = ['stand', 'walk', 'strike', 'smite', 'judgement', 'cast', 'ritual', 'hurt', 'frozen', 'stone', 'entangled', 'sleep', 'wade', 'swim', 'dive', 'drown', 'fall', 'lying'];
/** The acts that work: the dev page shows a button for each. */
export const BUILT_ACTS: readonly PaladinAct[] = ['stand'];
/** The act a page really plays: one that is not built is `stand`. */
export const playable = (act: PaladinAct): PaladinAct => (BUILT_ACTS.includes(act) ? act : 'stand');

/** The script's numbers: `stand`: the loop's length (s). */
export const PALADIN_SCRIPT = { stand: 4 };

/** The loop's length in seconds. */
export const actPeriod = (_act: PaladinAct): number => PALADIN_SCRIPT.stand;

/** What a run would send for the Paladin `at` seconds into the act's loop: anim, animMs, flags, mode, effects, drown. */
export function paladinAct(act: PaladinAct, at: number): Pick<EntState, 'anim' | 'animMs' | 'flags' | 'mode' | 'effects' | 'drown'> {
  const s = at - Math.floor(at / actPeriod(act)) * actPeriod(act);
  return { anim: ANIM.Idle, animMs: s * 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0 };
}

/** What the page itself does to the Paladin in an act: `turn` rad added to its aim; `x`, `z` tiles it stands off its place; `aim` the aim the act gives it (null: the page's own). */
export const paladinDev = (_act: PaladinAct, _at: number): { turn: number; x: number; z: number; aim: number | null } => ({ turn: 0, x: 0, z: 0, aim: null });
