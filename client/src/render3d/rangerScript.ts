// The acts of the Ranger's dev page (#486, `?r3d=ranger`): each is a loop of what a run would send for an Elven Ranger, as a pure function
// of the seconds into the loop. `rangerDev` is what the page itself does to the Ranger meanwhile (its way over the floor, its aim).
// Every act is built: `stand`, the shared motion's (`walk`, `hurt`, `frozen`, `stone`, `entangled`, `sleep`), `shoot`, `melee`, `cast`, and
// the ones off its feet (`wade`, `swim`, `dive`, `drown`, `fall`, `lying`), which the page plays at their own places (`RANGER_PLACES`).

import { ANIM, CONST, EFFECT, FLAG, MOVE_MODE } from '../generated/defs';
import { drownByte } from '../wire';
import type { EntState } from '../game/world';

export type RangerAct = 'stand' | 'walk' | 'shoot' | 'melee' | 'cast' | 'hurt' | 'frozen' | 'stone' | 'entangled' | 'sleep' | 'wade' | 'swim' | 'dive' | 'drown' | 'fall' | 'lying';
export const RANGER_ACTS: readonly RangerAct[] = ['stand', 'walk', 'shoot', 'melee', 'cast', 'hurt', 'frozen', 'stone', 'entangled', 'sleep', 'wade', 'swim', 'dive', 'drown', 'fall', 'lying'];
/** The acts that work: the dev page shows a button for each (all of them since stage 4). */
export const BUILT_ACTS: readonly RangerAct[] = RANGER_ACTS;
/** The act a page really plays: one that is not built is `stand`. */
export const playable = (act: RangerAct): RangerAct => (BUILT_ACTS.includes(act) ? act : 'stand');

/**
 * The script's numbers. `speed`: game px/s the Ranger runs at (the class's); `ring`: tiles, the radius of the ring it runs; `lap`: s
 * once round. `walk` is two laps: the first aiming where it runs, the second aiming as the page says (at the knight, or `&face=`), so
 * it runs sideways and backs off on the way round. `held`: [from, to] s of a lap the frozen and the stone Ranger is held, mid-stride.
 * `hurt`: a blow every `every` s, its flag up for `flag` s; the blows come from the front, behind, the left and the right in turn.
 * `bound`: [from, to] s the roots hold it; `asleep`: the same for sleep.
 * `anim`: s the server shows a shot's, a blow's or a cast's anim. `shoot`, `melee`, `cast`: the loop's length and when its acts begin:
 * three shots 0.7 s apart (the half draw is seen between them), then the bow is lowered; three blows, then the blade is sheathed.
 * Off its feet: `wade` walks a lane `lane` tiles long through the shallows and back at `slow` of its speed; `swim` and `dive` go
 * round a ring of `pond` tiles in the deep pool at `swim` px/s, then stay `still` s where they are (treading water, hanging under
 * it); `drown`: `sink` s in the drowning state as a creature that cannot swim (the head is under after `CONST.HEAD_UNDER`), then
 * `back` s out of it; `fall`: the `Sink` comes at `at`, the entity is sent `CONST.FALL_TIME` longer, the loop is `loop`; `lying`:
 * it is a fallen hero from `down[0]` to `down[1]` (the revive window's end, the body fades over its last second).
 */
export const RANGER_SCRIPT = { anim: 0.25, shoot: { at: [0, 0.7, 1.4] as const, loop: 7 }, melee: { at: [0, 0.6, 1.2] as const, loop: 4.2 }, cast: { at: [0.3] as const, loop: 2 },
  stand: 4, lane: 8, slow: 0.6, pond: 1.1, swim: 40, still: 2.5, sink: 4, back: 1.5, fall: { at: 0.6, loop: 4 }, down: [0.8, 5.5] as const, lying: 7, speed: 72, ring: 2.2, hurt: { every: 0.9, flag: 0.15 }, held: [1.2, 3] as const, bound: [0.5, 3.5] as const, tangled: 4, asleep: [0.5, 5] as const, sleep: 6 };
const R = RANGER_SCRIPT, LAP = (2 * Math.PI * R.ring * 16) / R.speed;
const WADE = (R.lane * 16) / (R.speed * R.slow), POND = (2 * Math.PI * R.pond * 16) / R.swim;
/** Where the acts off its feet are played, tiles off the Ranger's place (east, south): the shallow lane's middle, the deep pool's, a chasm cell. The page's map has them there (rangerStage.ts). */
// (the hall's pools are laid `WALL - 2` tiles further in than their numbers say: the pool's middle is at (24, 15), the chasm cell at (11.5, 16.5), the lane along z 21)
export const RANGER_PLACES = { wade: { x: 0.5, z: 6 }, pool: { x: 6, z: 0 }, chasm: { x: -6.5, z: 1.5 } } as const;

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
    case 'wade': return 2 * WADE;
    case 'swim': case 'dive': return POND + R.still;
    case 'drown': return R.sink + R.back;
    case 'fall': return R.fall.loop;
    case 'lying': return R.lying;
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
  const a = playable(act), s = loop(a, at), o = { anim: ANIM.Idle as number, animMs: s * 1000, flags: 0, mode: MOVE_MODE.Ground as EntState['mode'], effects: 0, drown: 0, blow: null as number | null };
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
  else if (a === 'wade') o.anim = ANIM.Move;
  else if (a === 'swim' || a === 'dive') {
    // a swimmer: the drowning state's clock runs, the mode says it swims or is under
    o.anim = s < POND ? ANIM.Move : ANIM.Idle; o.mode = a === 'swim' ? MOVE_MODE.Swim : MOVE_MODE.Under; o.drown = drownByte(s + 0.1);
  } else if (a === 'drown') {
    // what the server sends for a creature that cannot swim: on the ground by the clock, then under
    if (s < R.sink) { o.drown = drownByte(s + 0.1); o.mode = s >= CONST.HEAD_UNDER ? MOVE_MODE.Under : MOVE_MODE.Ground; }
  }
  return o;
}

/**
 * What else a run would tell of the Ranger `at` seconds into the act's loop: `gone` (the entity is sent no more: it fell), `sink`
 * (the fall's `Sink` event lies in the `dt` s up to `at`), `back` (the loop began anew in them: it is back on safe ground), and
 * `fallen` (ms left of a fallen hero's revive window; null: it is not fallen).
 */
export function rangerFate(act: RangerAct, at: number, dt: number): { gone: boolean; sink: boolean; back: boolean; fallen: number | null } {
  const a = playable(act), s = loop(a, at), o = { gone: false, sink: false, back: false, fallen: null as number | null };
  if (a === 'fall') { o.gone = s >= R.fall.at + CONST.FALL_TIME; o.sink = s >= R.fall.at && s - dt < R.fall.at; o.back = dt > 0 && s - dt < 0; }
  else if (a === 'lying' && s >= R.down[0] && s < R.down[1]) o.fallen = (R.down[1] - s) * 1000;
  return o;
}

/**
 * What the page itself does to the Ranger in an act: `turn` rad added to its aim; `x`, `z` tiles it stands off its place (east, south);
 * `aim` the aim the act gives it (world rad), null: the page's own (at the knight, or `&face=`).
 */
export function rangerDev(act: RangerAct, at: number): { turn: number; x: number; z: number; aim: number | null } {
  const a = playable(act), s = loop(a, at), W = RANGER_PLACES;
  if (a === 'wade') {
    // along the shallow lane and back, aiming the way it goes
    const k = s < WADE ? s / WADE : 2 - s / WADE;
    return { turn: 0, x: W.wade.x + R.lane * (k - 0.5), z: W.wade.z, aim: s < WADE ? 0 : Math.PI };
  }
  if (a === 'swim' || a === 'dive') {
    // round the ring in the pool, then still where the lap ends
    const th = (Math.min(s, POND) / POND) * 2 * Math.PI;
    return { turn: 0, x: W.pool.x + R.pond * Math.sin(th), z: W.pool.z - R.pond * Math.cos(th), aim: th };
  }
  if (a === 'drown') return { turn: 0, x: s < R.sink ? W.pool.x : 0, z: s < R.sink ? W.pool.z : 0, aim: null };
  if (a === 'fall') return { turn: 0, x: W.chasm.x, z: W.chasm.z, aim: null };
  if (a !== 'walk' && a !== 'frozen' && a !== 'stone') return { turn: 0, x: 0, z: 0, aim: null };
  // round the ring, setting off east from its place and turning south
  const th = ((a === 'walk' ? s : ran(s)) / LAP) * 2 * Math.PI;
  return { turn: 0, x: R.ring * Math.sin(th), z: R.ring * (1 - Math.cos(th)), aim: a === 'walk' && s >= LAP ? null : th };
}
