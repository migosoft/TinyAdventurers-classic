// The stage of the ?r3d=dragon page (#377): the built dragons on the game's own code, no server. The lich's boss hall (`createHallStage`:
// the torches on the pillars, the knight on WASD, the frame loop and the pinned replay) and a dragon an entity of its kind whose state
// is what a run would send (`dragonScript`, dragonScript.ts). It looks at the knight (its body turns to him), or with `&face=` stands
// fixed. The gold dragon has no kind: its entity is a red one that `BUILT_AS` (built.ts) draws as the gold figure.
// Query: `&kind=red|white|gold`, `&three=1` (all three side by side, the knight beside for size), `&act=` (dragonScript.ts), `&at=<s>`
// (pins the act's clock, seconds into its loop), `&slow=<n>` (the page's clock n times slower), `&face=<deg>` (a fixed aim),
// `&look=<deg>` (the head's angle off the body's), `&circles=1` (the hit circle and the breath's cone on the floor, the server's),
// `&rest=<s>` (the walk's standing time at an end, default 2.8; 0: it turns back on the move), `&hero=<tiles>` (the knight starts that
// far ahead of the dragon's centre: what a claw or a bite reaches). The aim turns at the server's speed.
// `&wallh=`, `&hallh=`, `&t=<s>` (pins the page's clock), `&zoom=`, `&light=work`. `&at=` without `&t=` pins the page at 3 s.
// `&fx=frozen|chilled|stone`: the dragons are sent with that effect (the stone paint, the chill's tint, the frozen hold).
// `&three=1&row=1`: the three side by side where the torches reach all of them (add `&face=90&light=game`).
// `&seam=spike`: the belly's seams glow only as far round as the look spike's did (ours reach further, paintSkin.ts).
// `&act=ball` also sends the ball as the server does (it is drawn leaving the mouth; `&turn=<deg>`: the dragon turns away once it has left); `&act=died` is the death as a run sends it: `Died`
// once, then no entity until the loop starts again (the body stays: `Figures3d`), where `&act=dead` keeps sending the dead entity.
// Readouts: `window.__r3d.built` and `window.__r3d.dragonMs`.
import { ANIM, CONST, EFFECT, HITBOX, KIND, SIDE } from '../generated/defs';
import { BUILT_AS } from './built';
import { DRAGON_FIGURES, GOLD_SIZE } from './dragon/figure';
import type { DragonKind } from './dragon/look';
import { SEAM_REACH, seamReach } from './dragon/paintSkin';
import { actPeriod, ballFlown, DRAGON_ACTS, dragonScript, goneAt, WALK, walkPath, type DragonAct } from './dragonScript';
import type { EntState } from '../game/world';
import type { PictureEv } from '../run/view';
import { fxEnt } from './fxStage';
import type { FxTris } from './fx/tris';
import type { Host, Stage } from './host';
import { createHallStage, HALL_CENTRE, HALL_H, HALL_W, hallMap, queryNum, WALL } from './lichStage';
import { hallhParam, wallhParam, withHall, withHeight } from './heights';
import type { R3dParams } from './params';
import type { Assets } from './view';

const KINDS: readonly DragonKind[] = ['red', 'white', 'gold'];
const TILE = CONST.TILE;
/** The server's half angle of the breath's cone (`BREATH_HALF_ARC`, abilities.rs). */
const BREATH_HALF = CONST.BREATH_HALF_ARC;
/** The ids of the three dragons (the knight is 2, the torches 10 and up). */
const ID: Record<DragonKind, number> = { red: 1, white: 3, gold: 5 };
/** A dragon's ball has its id plus this. */
const BALL_ID = 100;
/**
 * The dragons stand west of the knight, offset from the hall's middle (tiles). With `&three=1` they stand in a column `gap` tiles apart
 * on the column `three.dx`, south of the pillars' row (the pillars at x 11 and 19, z 7, would cut a body's sight or blow out its head);
 * the column reaches beyond the torches, so `three` also starts in the work light. `&row=1` stands the three in a row west to east
 * instead, `row.gap` tiles apart beside and between the pillars, where the torches light all of them (with `&face=90&light=game`:
 * the three in the hall's own light).
 */
const SPOT = { dx: -4, gap: 4.5, three: { dx: -3, dz: 3.5, step: 3 }, row: { gap: 6.5, dz: -2 } } as const;
/** Where a kind stands in `&three=1` (tiles): a diagonal, `gap` apart in z and `three.step` in x, so none covers another from the camera. */
export function placeOf3(k: DragonKind): { x: number; z: number } {
  const i = KINDS.indexOf(k) - 1;
  return { x: HALL_CENTRE.x + SPOT.three.dx + i * SPOT.three.step, z: HALL_CENTRE.z + SPOT.three.dz + i * SPOT.gap };
}

export const dragonMap = (): ReturnType<typeof hallMap> => hallMap([]);

export interface DragonOpts { kind: DragonKind; three: boolean; act: DragonAct; at: number | null; pinned: number | null; face: number | null; look: number; lookSet: boolean; slow: number; circles: boolean; /** The walk's standing time at an end (s). */ rest: number; /** Tiles the knight starts ahead of the dragon's centre (east, or along `&face=`); null: the hall's own place. */ hero: number | null; /** The effect bits the dragons are sent with (`&fx=`). */ effects: number; /** How far round the belly's seams glow (`&seam=spike`: the look spike's band). */ seam: keyof typeof SEAM_REACH; /** With `three`: side by side between the torches (`&row=1`). */ row: boolean; /** `&act=ball&turn=<deg>`: the dragon turns that far away once its ball has left (rad; 0: it does not). */ turn: number }
const FX: Record<string, number> = { frozen: 1 << EFFECT.Frozen, chilled: 1 << EFFECT.Chilled, stone: 1 << EFFECT.Petrified };
/** The furthest the head turns after the knight (rad): the dragon's neck, as the server has it. */
const HEAD = (120 * Math.PI) / 180;
/** About the server's body turn of a dragon, rad/s (`BODY_TURN` times the race's 0.5, `server/src/run/facing.rs`). */
const SERVER_TURN = 3.2;

export function parseDragon(search: string): DragonOpts {
  const q = new URLSearchParams(search);
  const num = (k: string): number | null => queryNum(q, k);
  const kind = q.get('kind') as DragonKind, act = q.get('act') as DragonAct, face = num('face'), look = num('look'), slow = num('slow');
  return {
    kind: KINDS.includes(kind) ? kind : 'red', three: q.get('three') === '1', act: DRAGON_ACTS.includes(act) ? act : 'stand', at: num('at'), pinned: num('t'),
    face: face === null ? null : (face * Math.PI) / 180, look: look === null ? 0 : (look * Math.PI) / 180, lookSet: look !== null, slow: slow !== null && slow > 0 ? slow : 1, circles: q.get('circles') === '1', rest: Math.max(0, num('rest') ?? WALK.rest), hero: num('hero'),
    effects: FX[q.get('fx') ?? ''] ?? 0, seam: q.get('seam') === 'spike' ? 'spike' : 'ours', row: q.get('row') === '1', turn: ((num('turn') ?? 0) * Math.PI) / 180,
  };
}

/** The hit circle (game px) and the breath's range (game px) of a kind: the server's exported numbers (gold's are the red ones' times its size). */
export function reachOf(kind: DragonKind): { r: number; breath: number } {
  if (kind === 'red') return { r: HITBOX[KIND.RedDragon].r, breath: CONST.DRAGON_BREATH_RANGE };
  if (kind === 'white') return { r: HITBOX[KIND.WhiteDragon].r, breath: CONST.WHITE_DRAGON_BREATH_RANGE };
  return { r: HITBOX[KIND.RedDragon].r * GOLD_SIZE, breath: CONST.DRAGON_BREATH_RANGE * GOLD_SIZE };
}

const RING: readonly [number, number, number] = [1, 0.9, 0.2], CONE: readonly [number, number, number] = [1, 0.5, 0.15];
/** A thin flat strip on the floor from (ax, az) to (bx, bz), tiles. */
function strip(T: FxTris, ax: number, az: number, bx: number, bz: number, c: readonly [number, number, number]): void {
  const w = 0.5 / TILE, l = Math.hypot(bx - ax, bz - az) || 1, nx = (-(bz - az) / l) * w, nz = ((bx - ax) / l) * w, y = 0.03;
  T.tri(ax - nx, y, az - nz, ax + nx, y, az + nz, bx + nx, y, bz + nz, c[0], c[1], c[2], 1);
  T.tri(ax - nx, y, az - nz, bx + nx, y, bz + nz, bx - nx, y, bz - nz, c[0], c[1], c[2], 1);
}
/** The hit circle as a ring and the breath's cone (two edges and the arc), both from the body's centre. */
export function circlesOf(T: FxTris, kind: DragonKind, x: number, z: number, aim: number): void {
  const { r, breath } = reachOf(kind), steps = 48;
  for (let i = 0; i < steps; i++) {
    const a = (i / steps) * Math.PI * 2, b = ((i + 1) / steps) * Math.PI * 2;
    strip(T, x + Math.cos(a) * (r / TILE), z + Math.sin(a) * (r / TILE), x + Math.cos(b) * (r / TILE), z + Math.sin(b) * (r / TILE), RING);
  }
  const R = breath / TILE, n = 16;
  strip(T, x, z, x + Math.cos(aim - BREATH_HALF) * R, z + Math.sin(aim - BREATH_HALF) * R, CONE);
  strip(T, x, z, x + Math.cos(aim + BREATH_HALF) * R, z + Math.sin(aim + BREATH_HALF) * R, CONE);
  for (let i = 0; i < n; i++) {
    const a = aim - BREATH_HALF + (i / n) * 2 * BREATH_HALF, b = aim - BREATH_HALF + ((i + 1) / n) * 2 * BREATH_HALF;
    strip(T, x + Math.cos(a) * R, z + Math.sin(a) * R, x + Math.cos(b) * R, z + Math.sin(b) * R, CONE);
  }
}

export function createDragonStage(assets: Assets, p: R3dParams, search: string, host?: Pick<Host, 'setPageButtons' | 'syncPageButtons' | 'params' | 'setParams'>): Stage {
  const opts = parseDragon(search), q = new URLSearchParams(search);
  const at = { x: HALL_CENTRE.x + SPOT.dx, z: HALL_CENTRE.z };
  /** `ox`, `oz`: how far the walking dragon is from its spot (tiles); `head`: the head's angle off the body's. */
  const state = { act: opts.act, origin: 0, kind: opts.kind, three: opts.three, aim: opts.face ?? 0, ox: 0, oz: 0, head: opts.look, moving: true, turned: false, /** The death (`died`) whose `Died` was sent: the act's start and the loop's turn; null while the dragons live. */ died: null as string | null, /** Where and along which aim each kind's ball in flight was fired. */ fired: new Map<DragonKind, { x: number; z: number; aim: number }>() };
  BUILT_AS.set(ID.gold, DRAGON_FIGURES.gold);
  seamReach.value.fromArray(SEAM_REACH[opts.seam]);
  const shown = (): readonly DragonKind[] => (state.three ? KINDS : [state.kind]);
  const placeOf = (k: DragonKind): { x: number; z: number } => (state.three && opts.row
    ? { x: HALL_CENTRE.x + (KINDS.indexOf(k) - 1) * SPOT.row.gap, z: HALL_CENTRE.z + SPOT.row.dz }
    : state.three
    ? placeOf3(k)
    : { x: HALL_CENTRE.x + SPOT.dx, z: HALL_CENTRE.z });
  Object.assign(at, placeOf(opts.three ? 'white' : opts.kind));
  if (opts.three && !q.has('light')) host?.setParams({ ...host.params, light: 'work' });
  const pin = opts.pinned ?? (opts.at !== null ? 3 : null);
  const actClock = (t: number): number => (opts.at !== null ? opts.at - (pin! - t) : t - state.origin);

  const stage = createHallStage(assets, p, withHall(withHeight(dragonMap(), wallhParam(q)), hallhParam(q), { x: WALL, z: WALL, w: HALL_W, h: HALL_H }), search, {
    name: 'dragon', ready: (kit) => shown().every((k) => DRAGON_FIGURES[k].ready(kit)), at, pin, slow: opts.slow,
    buttons: (now) => [
      ...DRAGON_ACTS.map((a) => ({ name: a, pressed: () => state.act === a, press: () => { state.act = a; state.origin = now(); } })),
      ...KINDS.map((k) => ({ name: k, pressed: () => !state.three && state.kind === k, press: () => { state.kind = k; state.three = false; } })),
      { name: 'three', pressed: () => state.three, press: () => { state.three = !state.three; } },
      { name: 'Work light', pressed: () => host!.params.light === 'work', press: () => { host!.setParams({ ...host!.params, light: host!.params.light === 'work' ? 'game' : 'work' }); } },
    ],
    sim(dt, t, knight): void {
      const was = state.aim;
      // `&hero=`: the knight starts that far ahead of the dragon (to see what a claw, a bite or a breath reaches); WASD moves him from there
      if (opts.hero !== null && !state.turned) { const way = opts.face ?? 0; knight.x = at.x + Math.cos(way) * opts.hero; knight.z = at.z + Math.sin(way) * opts.hero; }
      // the camera and the facing follow the middle of what is shown
      const mid = placeOf(state.three ? 'white' : state.kind);
      at.x = mid.x; at.z = mid.z;
      const toKnight = Math.atan2(knight.z - at.z - state.oz, knight.x - at.x - state.ox);
      if (state.act === 'walk') {
        // there and back on a line through its spot, along the fixed aim (or east); it turns round where it stands
        const way = opts.face ?? 0, path = walkPath(actClock(t), opts.rest), along = path.along - WALK.far / 2;
        state.ox = Math.cos(way) * along; state.oz = Math.sin(way) * along; state.aim = way + (path.back ? Math.PI : 0);
        state.moving = path.moving;
      } else {
        state.ox = state.oz = 0;
        // (`&turn=`: once its ball has left it turns away, as a dragon in a run turns to another hero)
        state.aim = (opts.face ?? toKnight) + (state.act === 'ball' && ballFlown(actClock(t), state.kind) !== null ? opts.turn : 0);
      }
      // as in a run, the body's aim turns at the server's speed (the first frame shows it at once)
      if (state.turned) { const left = Math.atan2(Math.sin(state.aim - was), Math.cos(state.aim - was)), most = SERVER_TURN * dt; state.aim = was + Math.max(-most, Math.min(most, left)); }
      state.turned = true;
      // with a fixed aim (and on the walk) the head alone follows the knight, as in a run; `&look=` fixes it
      const free = opts.face !== null || state.act === 'walk';
      state.head = opts.lookSet || !free ? opts.look : Math.max(-HEAD, Math.min(HEAD, Math.atan2(Math.sin(toKnight - state.aim), Math.cos(toKnight - state.aim))));
    },
    ents(t) {
      const ents: EntState[] = [], events: PictureEv[] = [];
      // the act `died`, as a run sends a death: `Died` once, and the entity no more until the loop starts again
      const gone = goneAt(state.act, actClock(t)), mark = gone === null ? null : `${state.origin}:${gone}`;
      for (const k of shown()) {
        // each kind is sent its own kit's times
        const pl = placeOf(k), sent = dragonScript(state.act, actClock(t), k), x = pl.x + state.ox, z = pl.z + state.oz;
        if (mark !== null) {
          if (mark !== state.died) events.push({ t: 'Died', id: ID[k], x: x * TILE, y: z * TILE, kind: k === 'white' ? KIND.WhiteDragon : KIND.RedDragon });
          continue;
        }
        // `&rest=` moves the walk's standing time: the anim follows the path the stage walks
        if (state.act === 'walk') sent.anim = state.moving ? ANIM.Move : ANIM.Idle;
        ents.push(fxEnt(ID[k], k === 'white' ? KIND.WhiteDragon : KIND.RedDragon, x, z, { side: SIDE.Hostile, anim: sent.anim, animMs: sent.animT * 1000, flags: sent.flags, aim: state.aim, head: state.head, effects: sent.effects | opts.effects, hurtDir: sent.hurtDir }));
        // the ball, as the server sends it: from 6 px ahead of the body's middle along the aim it was fired with, on the ground line, its owner in `extra`
        const flown = state.act === 'ball' ? ballFlown(actClock(t), k) : null;
        if (flown === null) state.fired.delete(k);
        else {
          let b = state.fired.get(k);
          if (!b) state.fired.set(k, (b = { x, z, aim: state.aim }));
          ents.push(fxEnt(BALL_ID + ID[k], k === 'white' ? KIND.FrostBall : KIND.DragonFireball, b.x + (Math.cos(b.aim) * (6 + flown)) / TILE, b.z + (Math.sin(b.aim) * (6 + flown)) / TILE, { side: SIDE.Hostile, aim: b.aim, extra: ID[k] << 16 }));
        }
      }
      state.died = mark;
      return { drain: null, ents, events };
    },
    floor: opts.circles ? (T): void => { for (const k of shown()) { const pl = placeOf(k); circlesOf(T, k, pl.x + state.ox, pl.z + state.oz, state.aim); } } : undefined,
    label: (clock) => `dragon (#377): ${state.three ? 'three' : state.kind}; ${state.act}; act ${actClock(clock).toFixed(2)} of ${actPeriod(state.act).toFixed(2)} s; t ${clock.toFixed(2)} s; WASD moves the knight`,
  }, host);
  return { ...stage, dispose(): void { BUILT_AS.delete(ID.gold); seamReach.value.fromArray(SEAM_REACH.ours); stage.dispose(); } };
}
