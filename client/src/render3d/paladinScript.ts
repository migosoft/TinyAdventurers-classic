// The acts of the Paladin's dev page (#493, `?r3d=paladin`): each is a loop of what a run would send for a Paladin, as a pure function of the
// seconds into the loop. `paladinDev` is what the page itself does to the Paladin meanwhile (its way over the floor, its aim).
// Built so far: `stand`, the shared motion's acts (`walk`, `hurt`, `frozen`, `stone`, `entangled`, `sleep`, as the Ranger's) and the acts of stage 3
// (`strike`, `smite`, `judgement`, `cast`, `ritual`); every other act plays as `stand` until its stage.

import { ANIM, EFFECT, FLAG, MOVE_MODE } from '../generated/defs';
import type { EntState } from '../game/world';

export type PaladinAct = 'stand' | 'walk' | 'strike' | 'smite' | 'judgement' | 'cast' | 'ritual' | 'hurt' | 'frozen' | 'stone' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';
export const PALADIN_ACTS: readonly PaladinAct[] = ['stand', 'walk', 'strike', 'smite', 'judgement', 'cast', 'ritual', 'hurt', 'frozen', 'stone', 'entangled', 'sleep', 'wade', 'swim', 'dive', 'drown', 'fall', 'lying'];
/** The acts that work: the dev page shows a button for each. */
export const BUILT_ACTS: readonly PaladinAct[] = ['stand', 'walk', 'strike', 'smite', 'judgement', 'cast', 'ritual', 'hurt', 'frozen', 'stone', 'entangled', 'sleep'];
/** The act a page really plays: one that is not built is `stand`. */
export const playable = (act: PaladinAct): PaladinAct => (BUILT_ACTS.includes(act) ? act : 'stand');

/**
 * The script's numbers (the Ranger's, rangerScript.ts). `speed`: game px/s the Paladin walks at; `ring`: tiles, the radius of the ring it
 * walks; `lap`: s once round. `walk` is two laps: the first aiming where it walks, the second aiming as the page says. `held`: [from, to] s
 * of a lap the frozen and the stone Paladin is held, mid-stride. `hurt`: a blow every `every` s, its flag up for `flag` s; the blows come from
 * the front, behind, the left and the right in turn. `bound`: [from, to] s the roots hold it; `asleep`: the same for sleep.
 * `anim`: s the server shows a blow's, a thrust's or a cast's anim. `strike` (and `smite`, the same strokes), `judgement`, `cast`: the loop's length and when
 * its acts begin: three blows 0.6 s apart, then the sword goes back to the stance. `ritual`: the Channel lasts `len` s (the announced cast length
 * the dev page gives the figure: `PALADIN_DEV.castLen`), the loop is `loop`; `cut` (the page's `&cut=<s>`) ends it earlier.
 */
export const PALADIN_SCRIPT = { stand: 4, speed: 60, ring: 2.2, hurt: { every: 0.9, flag: 0.15 }, held: [1.2, 3] as const, bound: [0.5, 3.5] as const, tangled: 4, asleep: [0.5, 5] as const, sleep: 6,
  anim: 0.25, strike: { at: [0, 0.6, 1.2] as const, loop: 4.8 }, judgement: { at: [0, 1.2] as const, loop: 4 }, cast: { at: [0.3] as const, loop: 3 }, ritual: { len: 4, loop: 6 } };
const R = PALADIN_SCRIPT, LAP = (2 * Math.PI * R.ring * 16) / R.speed;

/** The loop's length in seconds. */
export function actPeriod(act: PaladinAct): number {
  switch (playable(act)) {
    case 'walk': return 2 * LAP;
    case 'hurt': return 4 * R.hurt.every;
    case 'frozen': case 'stone': return LAP + R.held[1] - R.held[0];
    case 'entangled': return R.tangled;
    case 'sleep': return R.sleep;
    case 'strike': case 'smite': return R.strike.loop;
    case 'judgement': return R.judgement.loop;
    case 'cast': return R.cast.loop;
    case 'ritual': return R.ritual.loop;
    default: return R.stand;
  }
}
const loop = (act: PaladinAct, at: number): number => at - Math.floor(at / actPeriod(act)) * actPeriod(act);
/** The seconds the frozen or stone Paladin has walked `s` s into its loop: its walk stands still while it is held. */
const ran = (s: number): number => (s < R.held[0] ? s : s < R.held[1] ? R.held[0] : s - (R.held[1] - R.held[0]));

/** What a run would send for the Paladin `at` seconds into the act's loop (`cut`: the ritual's Channel ends then): anim, animMs, flags, mode, effects, drown; and `blow`, the way a blow travels as rad on top of its aim (null: none is told this frame). */
export function paladinAct(act: PaladinAct, at: number, cut?: number): Pick<EntState, 'anim' | 'animMs' | 'flags' | 'mode' | 'effects' | 'drown'> & { blow: number | null } {
  const a = playable(act), s = loop(a, at), o = { anim: ANIM.Idle as number, animMs: s * 1000, flags: 0, mode: MOVE_MODE.Ground as EntState['mode'], effects: 0, drown: 0, blow: null as number | null };
  if (a === 'strike' || a === 'smite' || a === 'judgement' || a === 'cast') {
    // the act's anim for `anim` s after each start, its clock from that start; idle between
    const rows = a === 'judgement' ? R.judgement : a === 'cast' ? R.cast : R.strike;
    for (const from of rows.at) if (s >= from && s < from + R.anim) { o.anim = a === 'judgement' ? ANIM.Shoot : a === 'cast' ? ANIM.Cast : ANIM.Melee; o.animMs = (s - from) * 1000; }
  } else if (a === 'ritual') { if (s < Math.min(R.ritual.len, cut ?? Infinity)) o.anim = ANIM.Channel; }
  else if (a === 'walk') o.anim = ANIM.Move;
  else if (a === 'hurt') {
    const n = Math.floor(s / R.hurt.every);
    if (s - n * R.hurt.every < R.hurt.flag) o.flags = FLAG.HURT;
    // from the front (it travels back), from behind, from its left (it travels right), from its right
    o.blow = [Math.PI, 0, Math.PI / 2, -Math.PI / 2][n % 4];
  } else if (a === 'frozen' || a === 'stone') {
    const held = s >= R.held[0] && s < R.held[1];
    o.anim = held ? ANIM.Idle : ANIM.Move;
    if (held) o.effects = 1 << (a === 'frozen' ? EFFECT.Frozen : EFFECT.Petrified);
  } else if (a === 'entangled') { if (s >= R.bound[0] && s < R.bound[1]) o.effects = 1 << EFFECT.Entangled; }
  else if (a === 'sleep') { if (s >= R.asleep[0] && s < R.asleep[1]) o.effects = 1 << EFFECT.Sleep; }
  return o;
}

/** What the page itself does to the Paladin in an act: `turn` rad added to its aim; `x`, `z` tiles it stands off its place; `aim` the aim the act gives it (null: the page's own). */
export function paladinDev(act: PaladinAct, at: number): { turn: number; x: number; z: number; aim: number | null } {
  const a = playable(act), s = loop(a, at);
  if (a !== 'walk' && a !== 'frozen' && a !== 'stone') return { turn: 0, x: 0, z: 0, aim: null };
  // round the ring, setting off east from its place and turning south
  const th = ((a === 'walk' ? s : ran(s)) / LAP) * 2 * Math.PI;
  return { turn: 0, x: R.ring * Math.sin(th), z: R.ring * (1 - Math.cos(th)), aim: a === 'walk' && s >= LAP ? null : th };
}
