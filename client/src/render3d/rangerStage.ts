// The stage of the ?r3d=ranger page (#486): the built Elven Ranger on the game's own code, no server. The boss hall of the demon's page
// (`createHallStage`: the torches on the pillars, the knight on WASD, the frame loop and the pinned replay) with a deep pool and a chasm, and the
// Ranger an entity of `KIND.ElvenRanger` whose state is what a run would send (`rangerAct`, rangerScript.ts). It looks at the knight, or at `&face=`.
// Query: `&act=` (rangerScript.ts: every act of `RANGER_ACTS`; the ones off its feet are played in the shallows, the pool and the chasm), `&at=<s>` (pins the act's clock), `&face=<deg>` (a
// fixed aim), `&t=<s>` (pins the page's clock), `&zoom=`, `&light=work|game`, `&slow=<n>`, `&px=&pz=` (the Ranger's place, tiles),
// `&ranged=bow|longbow|none` and `&melee=rapier|knife` (the weapons the dev page forces, `RANGER_DEV`), `&four=1` (four Rangers side by side,
// each a quarter turn on), `&outline=1` (the hull on every Ranger drawn), `&hood=0` (without the hood, which is worn up otherwise), `&none=1` (no Ranger: the hall alone),
// `&look=<deg>` (the head's angle off the body's, as the server sends it: + turns the head the way the aim's angle grows, to the figure's right on the floor; the shared motion's neck clamp holds). Readouts: `window.__r3d.built` and `window.__r3d.rangerMs`.
// `&at=` without `&t=` pins the page at 3 s.
import { EFFECT, KIND, SIDE } from '../generated/defs';
import { TERRAIN } from '../game/terrain-layers';
import { builtOf } from './built';
import { RANGER_DEV, weaponsDrawn } from './ranger/figure';
import { BUILT_ACTS, RANGER_ACTS, actPeriod, playable, rangerAct, rangerDev, rangerFate, type RangerAct } from './rangerScript';
import type { PictureEv } from '../run/view';
import type { FallenView } from '../game/revive';
import { CONST } from '../generated/defs';
import type { EntState } from '../game/world';
import { fxEnt } from './fxStage';
import type { Host, Stage } from './host';
import { BOSS_ID, createHallStage, HALL_CENTRE, HALL_H, HALL_W, hallMap, queryNum, WALL, type HallPool } from './lichStage';
import { hallhParam, wallhParam, withHall, withHeight } from './heights';
import { RANGER_PIECES } from './ranger/cloth';
import { PALADIN_PIECES } from './paladin/cloth';
import type { ClothPiece } from './skin/cloth';
import { CLOTH_DEV, clothOverlay, clothPrint, clothQuery } from './skin/clothDev';
import type { R3dParams } from './params';
import type { Assets } from './view';

/** The deep pool east of the Ranger, the chasm west of it and the shallows south of it (map tiles, both ends included): where the acts off its feet are played (`RANGER_PLACES`). */
const POOLS: HallPool[] = [
  { x0: 19, x1: 22, z0: 10, z1: 13, tile: TERRAIN.Deep },
  { x0: 7, x1: 10, z0: 12, z1: 15, tile: TERRAIN.Chasm },
  { x0: 11, x1: 19, z0: 17, z1: 18, tile: TERRAIN.Shallow },
];
/** The facing of a Ranger when nothing fixes it, rad; `&four=1`: the gap between Rangers (tiles) and the ids of the ones after the first. */
const FACE = (30 * Math.PI) / 180, GAP = 1.2, FOUR_ID = 4;
/** Tiles the camera looks south of the Ranger in the acts that play below the floor's height. */
const LOW: Partial<Record<RangerAct, number>> = { wade: 0.4, swim: 0.9, dive: 1.4, drown: 1.2, fall: 0.8 };
const RANGED = ['bow', 'longbow', 'none'] as const, MELEE = ['rapier', 'knife'] as const;

export const rangerMap = (): ReturnType<typeof hallMap> => hallMap(POOLS);

export interface RangerOpts {
  act: RangerAct; at: number | null; pinned: number | null; face: number | null; px: number | null; pz: number | null; slow: number;
  /** undefined: not forced; null: no ranged weapon. */
  ranged: 'bow' | 'longbow' | null | undefined; melee: 'rapier' | 'knife' | undefined; four: boolean; outline: boolean; hood: boolean;
  /** `&look=<deg>` in rad: the head's angle off the body's; null: the head follows the knight as a run's would. */
  look: number | null;
  /** No Ranger at all: the hall alone (the cost script's baseline). */
  none: boolean;
  /** `&fx=<effect>,<effect>` (the `EFFECT` names, any case): effect bits the Ranger wears beside the act's own (status marks, the Accelerated images). */
  fx: number;
}

export function parseRanger(search: string): RangerOpts {
  const q = new URLSearchParams(search);
  const num = (k: string): number | null => queryNum(q, k);
  const act = q.get('act') as RangerAct, face = num('face'), look = num('look'), slow = num('slow'), ranged = q.get('ranged') as (typeof RANGED)[number], melee = q.get('melee') as (typeof MELEE)[number];
  return {
    act: RANGER_ACTS.includes(act) ? act : 'stand', at: num('at'), pinned: num('t'), face: face === null ? null : (face * Math.PI) / 180,
    px: num('px'), pz: num('pz'), slow: slow !== null && slow > 0 ? slow : 1,
    ranged: !RANGED.includes(ranged) ? undefined : ranged === 'none' ? null : ranged, melee: MELEE.includes(melee) ? melee : undefined,
    four: q.get('four') === '1', outline: q.get('outline') === '1', hood: q.get('hood') !== '0', none: q.get('none') === '1', look: look === null ? null : (look * Math.PI) / 180,
    fx: fxParam(q),
  };
}

/** `&fx=<effect>,<effect>` (the `EFFECT` names, any case) as effect bits; unknown names are left out. */
export const fxParam = (q: URLSearchParams): number =>
  (q.get('fx') ?? '').toLowerCase().split(',').reduce((bits, n) => { const k = Object.keys(EFFECT).find((e) => e.toLowerCase() === n); return k ? bits | (1 << EFFECT[k as keyof typeof EFFECT]) : bits; }, 0);

export function createRangerStage(assets: Assets, p: R3dParams, search: string, host?: Pick<Host, 'setPageButtons' | 'syncPageButtons' | 'params' | 'setParams'>): Stage {
  const opts = parseRanger(search);
  // &cloth=dbg, &wind=, &cloth.<piece>.<key>=: the knight of the hall is a built Paladin too
  const cloth: readonly ClothPiece[] = [...RANGER_PIECES, ...PALADIN_PIECES];
  clothQuery(search, cloth);
  RANGER_DEV.ranged = opts.ranged; RANGER_DEV.melee = opts.melee; RANGER_DEV.outline = opts.outline; RANGER_DEV.hood = opts.hood;
  /** Where it is (the act may move it off its place `home`; the camera follows it) and its aim. */
  const home = { x: opts.px ?? HALL_CENTRE.x, z: opts.pz ?? HALL_CENTRE.z }, ranger = { ...home, aim: opts.face ?? FACE };
  const state = { act: playable(opts.act), origin: 0 };
  const look = { x: ranger.x, z: ranger.z };
  // `&at=` without `&t=` pins the page too (at 3 s).
  const pin = opts.pinned ?? (opts.at !== null ? 3 : null);
  /** Seconds of the act's loop at page time `t`: `&at=` pins it to the pinned time's end, else it runs from the act's start. */
  const fallen = new Map<number, FallenView>();
  let last = 0;
  const actClock = (t: number): number => (opts.at !== null ? opts.at - (pin! - t) : t - state.origin);
  // a weapon button shows what is drawn, which is the default loadout until one is forced
  const weapon = (name: string, key: 'ranged' | 'melee', value: 'bow' | 'longbow' | null | 'rapier' | 'knife') =>
    ({ name, pressed: () => weaponsDrawn()[key === 'ranged' ? 'ranged' : 'blade'] === value, press: () => { (RANGER_DEV as Record<string, unknown>)[key] = value; } });

  return createHallStage(assets, p, withHall(withHeight(rangerMap(), wallhParam(new URLSearchParams(search))), hallhParam(new URLSearchParams(search)), { x: WALL, z: WALL, w: HALL_W, h: HALL_H }), search, {
    name: 'ranger', ready: builtOf(KIND.ElvenRanger)!.ready, at: look, pin, slow: opts.slow,
    buttons: (now) => [
      ...BUILT_ACTS.map((a) => ({ name: a, pressed: () => state.act === a, press: () => { state.act = a; state.origin = now(); } })),
      weapon('Bow', 'ranged', 'bow'), weapon('Longbow', 'ranged', 'longbow'), weapon('No bow', 'ranged', null),
      weapon('Rapier', 'melee', 'rapier'), weapon('Knife', 'melee', 'knife'),
      { name: 'Hood', pressed: () => RANGER_DEV.hood, press: () => { RANGER_DEV.hood = !RANGER_DEV.hood; } },
      { name: 'Cloth dbg', pressed: () => CLOTH_DEV.dbg, press: () => { CLOTH_DEV.dbg = !CLOTH_DEV.dbg; } },
      { name: 'Print cloth', pressed: () => false, press: () => { console.log(clothPrint(cloth)); } },
      { name: 'Work light', pressed: () => host!.params.light === 'work', press: () => { host!.setParams({ ...host!.params, light: host!.params.light === 'work' ? 'game' : 'work' }); } },
    ],
    sim(_dt, t, knight): void {
      // it looks at the knight unless the page or the act fixes its aim; the act may move it over the floor
      const dev = rangerDev(state.act, actClock(t));
      ranger.x = home.x + dev.x; ranger.z = home.z + dev.z;
      // the camera looks at the floor's height: a figure down in the water or the chasm is drawn lower in the picture, so it looks that much further south
      look.x = ranger.x; look.z = ranger.z + (LOW[state.act] ?? 0);
      ranger.aim = (dev.aim ?? opts.face ?? Math.atan2(knight.z - ranger.z, knight.x - ranger.x)) + dev.turn;
    },
    // the figures push what they step into `seen` while the frame is drawn: cleared before each one
    floor: (T, _t, cam) => clothOverlay(T, 0, 1 / Math.cos(cam.pitch)),
    ents(t) {
      CLOTH_DEV.seen.length = 0;
      const { blow, ...act } = rangerAct(state.act, actClock(t));
      // what a run would tell beside the snapshot: the fall's `Sink`, the entity gone after it, and a fallen hero's revive window
      const fate = rangerFate(state.act, actClock(t), t - last);
      last = t;
      const events: PictureEv[] = [];
      if (fate.back || fate.sink) events.push({ t: 'Sink', id: BOSS_ID, x: ranger.x * CONST.TILE, y: ranger.z * CONST.TILE, how: fate.sink ? 0 : 2 });
      fallen.clear();
      if (fate.fallen !== null) fallen.set(BOSS_ID, { ms: fate.fallen, ritual: 0, lit: false });
      if (fate.gone || opts.none) return { ents: [], drain: null, events, fallen };
      const one = (id: number, dx: number, aim: number): EntState => fxEnt(id, KIND.ElvenRanger, ranger.x + dx, ranger.z, { side: SIDE.Hostile, aim, hurtDir: blow === null ? null : aim + blow, ...(opts.look === null ? {} : { head: opts.look }), ...act, effects: (act.effects ?? 0) | opts.fx });
      // a figure's record, paint and lights are kept per entity id: the Rangers after the first get ids of their own (the knight is 2)
      const ents = opts.four ? [0, 1, 2, 3].map((i) => one(i === 0 ? BOSS_ID : FOUR_ID + i, (i - 1.5) * GAP, ranger.aim + (i * Math.PI) / 2)) : [one(BOSS_ID, 0, ranger.aim)];
      return { ents, drain: null, events, fallen };
    },
    label: (clock) => `ranger (#486): ${state.act}; act ${actClock(clock).toFixed(2)} of ${actPeriod(state.act).toFixed(2)} s; t ${clock.toFixed(2)} s; WASD moves the knight`,
  }, host);
}
