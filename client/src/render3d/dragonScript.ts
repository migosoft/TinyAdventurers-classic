// The acts of the dragon's dev page (#377, `?r3d=dragon`): each is a loop of what a run would send for a dragon, as a pure function of the
// seconds into the loop: the anim and flags the server's script sends (`server/src/run/bosses/dragon.rs`, `flight.rs`), for the kit's times
// (`CONST.DRAGON_*`). No pose is in this file: the figure makes it from what is sent, as in a run.
import { ANIM, CONST, FLAG } from '../generated/defs';

export const DRAGON_ACTS = ['stand', 'walk', 'bite', 'claw', 'tail', 'breath', 'ball', 'takeoff', 'hover', 'hoverbreath', 'land', 'hurt', 'dead'] as const;
export type DragonAct = (typeof DRAGON_ACTS)[number];

/** What `BuiltIn` reads of an entity (the page adds `x`, `z`). */
export interface DragonSent { anim: number; animT: number; flags: number; effects: number; aim: number; look: number | null; hurtDir: number | null }

/** The strike frames after the blow (s), the server's own constants (`dragon.rs`: RECOVER_CLAW, RECOVER_TAIL, FIREBALL_POSE, RECOVER_FIREBALL). */
const RECOVER = { claw: 0.3, tail: 0.5, ballPose: 0.6, ball: 0.35 } as const;
/** An attack's anim runs through its wind-up, its blow and its recovery (the breath: its wind-up and its channel); the loop then stands until `period`. */
const ATTACKS = {
  bite: { anim: ANIM.Bite, secs: CONST.DRAGON_BITE_WINDUP + RECOVER.claw, period: 2.4 },
  claw: { anim: ANIM.Melee, secs: CONST.DRAGON_CLAW_WINDUP + RECOVER.claw, period: 2.2 },
  tail: { anim: ANIM.Tail, secs: CONST.DRAGON_TAIL_WINDUP + RECOVER.tail, period: 2.4 },
  breath: { anim: ANIM.Breath, secs: CONST.DRAGON_BREATH_WINDUP + CONST.DRAGON_BREATH_TIME, period: 4 },
  ball: { anim: ANIM.Windup, secs: RECOVER.ballPose + RECOVER.ball, period: 2.4 },
} as const;
const STAND = 4;
/** The flight acts: `takeoff` stands, takes off and hangs; `land` hangs, lands and stands. `hover`, `hoverbreath` are the air between. */
const FLIGHT = { lead: 0.4, hang: 1.2 } as const;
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
  if (act === 'takeoff') return FLIGHT.lead + CONST.DRAGON_TAKEOFF + FLIGHT.hang;
  if (act === 'land') return FLIGHT.hang + CONST.DRAGON_LAND + FLIGHT.lead;
  if (act === 'hoverbreath') return ATTACKS.breath.period;
  if (act in ATTACKS) return ATTACKS[act as keyof typeof ATTACKS].period;
  return STAND;
}

const loop = (act: DragonAct, at: number): number => { const p = actPeriod(act); return at - Math.floor(at / p) * p; };
const send = (anim: number, animT: number, flags = 0): DragonSent => ({ anim, animT, flags, effects: 0, aim: 0, look: null, hurtDir: null });

/** What a run would send for the dragon `at` seconds into the act's loop (any `at`: the loop repeats). */
export function dragonScript(act: DragonAct, at: number): DragonSent {
  const s = loop(act, at), A = FLIGHT.hang, UP = FLAG.AIRBORNE;
  switch (act) {
    case 'stand': return send(ANIM.Idle, s);
    case 'walk': return send(walkPath(s).moving ? ANIM.Move : ANIM.Idle, s);
    case 'hurt': return send(ANIM.Idle, s, s % HURT.every < HURT.secs ? FLAG.HURT : 0);
    case 'dead': return send(ANIM.Idle, s, FLAG.DEAD);
    case 'hover': return send(ANIM.Idle, s, UP);
    case 'hoverbreath': return s < ATTACKS.breath.secs ? send(ANIM.Breath, s, UP) : send(ANIM.Idle, s - ATTACKS.breath.secs, UP);
    case 'takeoff': {
      const up = FLIGHT.lead + CONST.DRAGON_TAKEOFF;
      return s < FLIGHT.lead ? send(ANIM.Idle, s) : s < up ? send(ANIM.TakeOff, s - FLIGHT.lead) : send(ANIM.Idle, s - up, UP);
    }
    case 'land': {
      const down = A + CONST.DRAGON_LAND;
      return s < A ? send(ANIM.Idle, s, UP) : s < down ? send(ANIM.Land, s - A, UP) : send(ANIM.Idle, s - down);
    }
    default: { const k = ATTACKS[act]; return s < k.secs ? send(k.anim, s) : send(ANIM.Idle, s - k.secs); }
  }
}
