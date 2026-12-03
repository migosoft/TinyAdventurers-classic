// The acts of the Ranger's dev page (#486, `?r3d=ranger`): each is a loop of what a run would send for an Elven Ranger, as a pure function
// of the seconds into the loop. `rangerDev` is what the page itself does to the Ranger meanwhile (its way over the floor, its aim).
// Built so far: `stand`, the shared motion's acts (`walk`, `hurt`, `frozen`, `stone`, `entangled`, `sleep`) and `shoot`, `melee`, `cast`; the other acts are
// listed (the plan's) and fall back to `stand` until their tasks build them.

import { ANIM, EFFECT, FLAG, MOVE_MODE } from '../generated/defs';
import type { EntState } from '../game/world';

export type RangerAct = 'stand' | 'walk' | 'shoot' | 'melee' | 'cast' | 'hurt' | 'frozen' | 'stone' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';
export const RANGER_ACTS: readonly RangerAct[] = ['stand', 'walk', 'shoot', 'melee', 'cast', 'hurt', 'frozen', 'stone', 'entangled', 'sleep', 'wade', 'swim', 'dive', 'drown', 'fall', 'lying'];
/** The acts that work so far: the dev page shows a button for each. */
export const BUILT_ACTS: readonly RangerAct[] = ['stand', 'walk', 'shoot', 'melee', 'cast', 'hurt', 'frozen', 'stone', 'entangled', 'sleep'];
/** The act a page really plays: one that is not built yet is `stand`. */
export const playable = (act: RangerAct): RangerAct => (BUILT_ACTS.includes(act) ? act : 'stand');

/**
 * The script's numbers. `speed`: game px/s the Ranger runs at (the class's); `ring`: tiles, the radius of the ring it runs; `lap`: s
 * once round. `walk` is two laps: the first aiming where it runs, the second aiming as the page says (at the knight, or `&face=`), so
 * it runs sideways and backs off on the way round. `held`: [from, to] s of a lap the frozen and the stone Ranger is held, mid-stride.
 * `hurt`: a blow every `every` s, its flag up for `flag` s; the blows come from the front, behind, the left and the right in turn.
 * `bound`: [from, to] s the roots hold it; `asleep`: the same for sleep.
 * `anim`: s the server shows a shot's, a blow's or a cast's anim. `shoot`, `melee`, `cast`: the loop's length and when its acts begin:
 * three shots 0.7 s apart (the half draw is seen between them), then the bow is lowered; three blows, then the blade is sheathed.
 */
export const RANGER_SCRIPT = { anim: 0.25, shoot: { at: [0, 0.7, 1.4] as const, loop: 7 }, melee: { at: [0, 0.6, 1.2] as const, loop: 4.2 }, cast: { at: [0.3] as const, loop: 2 },
  stand: 4, speed: 72, ring: 2.2, hurt: { every: 0.9, flag: 0.15 }, held: [1.2, 3] as const, bound: [0.5, 3.5] as const, tangled: 4, asleep: [0.5, 5] as const, sleep: 6 };
const R = RANGER_SCRIPT, LAP = (2 * Math.PI * R.ring * 16) / R.speed;

/** The loop's length in seconds. */
export function actPeriod(act: RangerAct): number {
  switch (playable(act)) {
    case 'walk': return 2 * LAP;
    case 'hurt': return 4 * R.hurt.every;
    case 'frozen': case 'stone': return LAP + R.held[1] - R.held[0];
    case 'entangled': return R.tangled;
    case 'sleep': return R.sleep;
    case 'shoot': return R.shoot.loop;
    case 'melee': return R.melee.loop;
    case 'cast': return R.cast.loop;
    default: return R.stand;
  }
}
const loop = (act: RangerAct, at: number): number => at - Math.floor(at / actPeriod(act)) * actPeriod(act);
/** The seconds the frozen or stone Ranger has run `s` s into its loop: its run stands still while it is held. */
const ran = (s: number): number => (s < R.held[0] ? s : s < R.held[1] ? R.held[0] : s - (R.held[1] - R.held[0]));

/**
 * What a run would send for the Ranger `at` seconds into the act's loop (any `at`: the loop repeats): anim, animMs, flags, mode, effects,
 * drown; and `blow`, the way a blow travels as rad on top of the Ranger's aim (null: none is told this frame).
 */
export function rangerAct(act: RangerAct, at: number): Pick<EntState, 'anim' | 'animMs' | 'flags' | 'mode' | 'effects' | 'drown'> & { blow: number | null } {
  const a = playable(act), s = loop(a, at), o = { anim: ANIM.Idle as number, animMs: s * 1000, flags: 0, mode: MOVE_MODE.Ground, effects: 0, drown: 0, blow: null as number | null };
  if (a === 'shoot' || a === 'melee' || a === 'cast') {
    // the act's anim for `anim` s after each start, its clock from that start; idle between
    for (const from of R[a].at) if (s >= from && s < from + R.anim) { o.anim = a === 'shoot' ? ANIM.Shoot : a === 'melee' ? ANIM.Melee : ANIM.Cast; o.animMs = (s - from) * 1000; }
  } else if (a === 'walk') o.anim = ANIM.Move;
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

/**
 * What the page itself does to the Ranger in an act: `turn` rad added to its aim; `x`, `z` tiles it stands off its place (east, south);
 * `aim` the aim the act gives it (world rad), null: the page's own (at the knight, or `&face=`).
 */
export function rangerDev(act: RangerAct, at: number): { turn: number; x: number; z: number; aim: number | null } {
  const a = playable(act), s = loop(a, at);
  if (a !== 'walk' && a !== 'frozen' && a !== 'stone') return { turn: 0, x: 0, z: 0, aim: null };
  // round the ring, setting off east from its place and turning south
  const th = ((a === 'walk' ? s : ran(s)) / LAP) * 2 * Math.PI;
  return { turn: 0, x: R.ring * Math.sin(th), z: R.ring * (1 - Math.cos(th)), aim: a === 'walk' && s >= LAP ? null : th };
}
