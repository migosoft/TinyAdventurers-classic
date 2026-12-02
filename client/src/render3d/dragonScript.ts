// The acts of the dragon's dev page (#377, `?r3d=dragon`): each is a loop of what a run would send for a dragon, as a pure function of the
// seconds into the loop: the anim and flags the server's script sends (`server/src/run/bosses/dragon.rs`, `flight.rs`), for the kit's times
// (`CONST.DRAGON_*`). No pose is in this file: the figure makes it from what is sent, as in a run.
import { ANIM, CONST, FLAG } from '../generated/defs';
import type { DragonKind } from './dragon/look';
import { dragonTimes } from './dragon/pose';

export const DRAGON_ACTS = ['stand', 'walk', 'bite', 'claw', 'tail', 'breath', 'ball', 'takeoff', 'hover', 'hoverbreath', 'land', 'hurt', 'dead', 'died'] as const;
export type DragonAct = (typeof DRAGON_ACTS)[number];

/** What `BuiltIn` reads of an entity (the page adds `x`, `z`). */
export interface DragonSent { anim: number; animT: number; flags: number; effects: number; aim: number; look: number | null; hurtDir: number | null }

/** The strike frames after the blow (s), the server's own constants (`dragon.rs`: RECOVER_CLAW, RECOVER_TAIL, RECOVER_FIREBALL). */
const RECOVER = { claw: 0.3, tail: 0.5, ball: 0.35 } as const;
/** An attack's anim and loop; its anim runs through its wind-up (the kind's own, `dragonTimes`), its blow and its recovery (the breath: its wind-up and its channel), then it stands until `period`. */
const ATTACKS = {
  bite: { anim: ANIM.Bite, period: 2.4 }, claw: { anim: ANIM.Melee, period: 2.2 }, tail: { anim: ANIM.Tail, period: 2.4 },
  breath: { anim: ANIM.Breath, period: 4 }, ball: { anim: ANIM.Windup, period: 2.4 },
} as const;
/** The seconds an attack's anim is sent for a kind. */
function secsOf(act: keyof typeof ATTACKS, kind: DragonKind): number {
  const T = dragonTimes(kind);
  return act === 'bite' ? T.bite + RECOVER.claw : act === 'claw' ? T.claw + RECOVER.claw : act === 'tail' ? T.tail + RECOVER.tail : act === 'breath' ? T.breath + T.channel : T.ball + RECOVER.ball;
}
const STAND = 4;
/**
 * The act `dead`: it stands `lead` s, then is dead for the rest of the loop (the entity is sent on with `FLAG.DEAD`, which no run does).
 * The act `died` is the death as a run sends it: it stands `lead` s, then the stage sends `Died` once and the entity no more (`goneAt`).
 */
const DEAD = { lead: 0.5, period: 8 } as const;
/**
 * The flight acts: `takeoff` stands `lead` s, takes off and hangs `climb` s (the climb goes on after the server's take-off); `land`
 * hangs `hang` s, lands and stands `rest` s (the settling and the wings' folding). `hover`, `hoverbreath` are the air between. A loop
 * that starts again skips what a run would send between (the page's own cut): `lead` and `hang` are long enough for it to be over.
 */
export const FLIGHT = { lead: 2, climb: 2.4, hang: 2.4, rest: 2.8 } as const;
/** The act `hurt`: the flag is up for `secs` every `every` s. */
const HURT = { every: 1, secs: 0.1 } as const;

/** The act `walk` goes there and back on a line: `far` tiles at the server's speed (34 px/s, `defs/bosses.rs`), then it stands `rest` s and turns round. */
export const WALK = { far: 6, speed: 34 / CONST.TILE, rest: 2.8 } as const;
/** Where the walking dragon is `at` seconds into the loop: tiles along its line, whether it faces back, whether it walks. `rest`: the standing time at an end (the page's `&rest=`; 0: it turns back on the move). */
export function walkPath(at: number, rest: number = WALK.rest): { along: number; back: boolean; moving: boolean } {
  const leg = WALK.far / WALK.speed, half = leg + rest, s = at - Math.floor(at / (2 * half)) * 2 * half, second = s >= half, u = second ? s - half : s;
  const went = Math.min(u, leg) * WALK.speed, moving = u < leg;
  // at an end it already faces the way it goes next: it turns round while it stands
  return { along: second ? WALK.far - went : went, back: second === moving, moving };
}

/** The loop's length in seconds. */
export function actPeriod(act: DragonAct): number {
  if (act === 'walk') return 2 * (WALK.far / WALK.speed + WALK.rest);
  if (act === 'takeoff') return FLIGHT.lead + CONST.DRAGON_TAKEOFF + FLIGHT.climb;
  if (act === 'land') return FLIGHT.hang + CONST.DRAGON_LAND + FLIGHT.rest;
  if (act === 'hoverbreath') return ATTACKS.breath.period;
  if (act in ATTACKS) return ATTACKS[act as keyof typeof ATTACKS].period;
  return act === 'dead' || act === 'died' ? DEAD.period : STAND;
}
/** The act `died`: which turn of the loop the dragon has died in `at` seconds in (its entity is sent no more until the loop starts again); null while it lives, and for every other act. */
export function goneAt(act: DragonAct, at: number): number | null {
  // (a pinned page's replay starts before the loop's start: it lives until then)
  if (act !== 'died' || at < 0) return null;
  const turn = Math.floor(at / DEAD.period);
  return at - turn * DEAD.period >= DEAD.lead ? turn : null;
}

const loop = (act: DragonAct, at: number): number => { const p = actPeriod(act); return at - Math.floor(at / p) * p; };

/** The ball's flight (px/s, px): the Fireball's speed and range (`defs/abilities.rs`; the Frost Ball is its twin). The page's own copy: they are not exported. */
const BALL = { speed: 140, range: 260 } as const;
/** The act `ball`: how far (px) the ball has flown from its start `at` seconds into the loop; null before it leaves (the pose's end) and after its range. */
export function ballFlown(at: number, kind: DragonKind = 'red'): number | null {
  const flown = (loop('ball', at) - dragonTimes(kind).ball) * BALL.speed;
  return flown >= 0 && flown <= BALL.range ? flown : null;
}
const send = (anim: number, animT: number, flags = 0): DragonSent => ({ anim, animT, flags, effects: 0, aim: 0, look: null, hurtDir: null });

/** What a run would send for a dragon of `kind` `at` seconds into the act's loop (any `at`: the loop repeats). */
export function dragonScript(act: DragonAct, at: number, kind: DragonKind = 'red'): DragonSent {
  const s = loop(act, at), A = FLIGHT.hang, UP = FLAG.AIRBORNE;
  switch (act) {
    case 'stand': case 'died': return send(ANIM.Idle, s);
    case 'walk': return send(walkPath(s).moving ? ANIM.Move : ANIM.Idle, s);
    // each blow comes from another side: from the front, the right, behind, the left (the way it travels, world rad, the page's dragon facing east)
    case 'hurt': return { ...send(ANIM.Idle, s, s % HURT.every < HURT.secs ? FLAG.HURT : 0), hurtDir: Math.PI + (Math.floor(at / HURT.every) & 3) * (Math.PI / 2) };
    case 'dead': return send(ANIM.Idle, s, s < DEAD.lead ? 0 : FLAG.DEAD);
    case 'hover': return send(ANIM.Idle, s, UP);
    case 'hoverbreath': { const secs = secsOf('breath', kind); return s < secs ? send(ANIM.Breath, s, UP) : send(ANIM.Idle, s - secs, UP); }
    case 'takeoff': {
      const up = FLIGHT.lead + CONST.DRAGON_TAKEOFF;
      return s < FLIGHT.lead ? send(ANIM.Idle, s) : s < up ? send(ANIM.TakeOff, s - FLIGHT.lead) : send(ANIM.Idle, s - up, UP);
    }
    case 'land': {
      const down = A + CONST.DRAGON_LAND;
      return s < A ? send(ANIM.Idle, s, UP) : s < down ? send(ANIM.Land, s - A, UP) : send(ANIM.Idle, s - down);
    }
    default: { const secs = secsOf(act, kind); return s < secs ? send(ATTACKS[act].anim, s) : send(ANIM.Idle, s - secs); }
  }
}
