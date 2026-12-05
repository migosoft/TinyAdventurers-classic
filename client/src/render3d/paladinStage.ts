// The stage of the ?r3d=paladin page (#493): the built Paladin on the game's own code, no server. The boss hall of the demon's page
// (`createHallStage`: the torches on the pillars, the knight on WASD, the frame loop and the pinned replay) and the Paladin an entity of
// `KIND.Paladin` whose state is what a run would send (`paladinAct`, paladinScript.ts). It looks at the knight, or at `&face=`.
// Query: `&act=` (paladinScript.ts), `&at=<s>` (pins the act's clock), `&face=<deg>` (a fixed aim), `&t=<s>` (pins the page's clock), `&zoom=`,
// `&light=work|game`, `&slow=<n>`, `&px=&pz=` (the Paladin's place, tiles), `&helmet=0` (the bare head), `&shield=kite|none`,
// `&melee=knight|golden|rusty` (the sword), `&runes=0` (no rune lines), `&two=1` (a helmeted and a bare-headed Paladin side by side),
// `&four=1` (four Paladins side by side, each a quarter turn on), `&outline=1` (the hull on every Paladin drawn), `&none=1` (no Paladin: the hall alone), `&cut=<s>` (the ritual's Channel ends then),
// `&fx=<effect>,<effect>` (status marks, the Accelerated images on the Paladin, as the Ranger's page).
// Readouts: `window.__r3d.built` (every built figure drawn: the page's Paladins and the hall's knight) and `window.__r3d.paladinMs`.
// `&at=` without `&t=` pins the page at 3 s. The acts off its feet are played in the shallows, the deep pool and the chasm (`PALADIN_PLACES`).
import { ANIM, CONST, KIND, RUNE_LOOK, SIDE } from '../generated/defs';
import { TERRAIN } from '../game/terrain-layers';
import type { FallenView } from '../game/revive';
import type { PictureEv } from '../run/view';
import { builtOf } from './built';
import { PALADIN_DEV } from './paladin/figure';
import { BUILT_ACTS, PALADIN_ACTS, PALADIN_SCRIPT, actPeriod, paladinAct, paladinDev, paladinFate, playable, type PaladinAct } from './paladinScript';
import type { BladeKey } from './gear/table';
import type { EntState } from '../game/world';
import { fxEnt } from './fxStage';
import type { Host, Stage } from './host';
import { BOSS_ID, createHallStage, HALL_CENTRE, HALL_H, HALL_W, hallMap, queryNum, WALL, type HallPool } from './lichStage';
import { hallhParam, wallhParam, withHall, withHeight } from './heights';
import { fxParam } from './rangerStage';
import { PALADIN_PIECES } from './paladin/cloth';
import type { ClothPiece } from './skin/cloth';
import { CLOTH_DEV, clothOverlay, clothPrint, clothQuery } from './skin/clothDev';
import type { R3dParams } from './params';
import type { Assets } from './view';

/** The facing of a Paladin when nothing fixes it, rad; `&two=1`, `&four=1`: the gap between Paladins (tiles) and the ids of the ones after the first. */
const FACE = (30 * Math.PI) / 180, GAP = 1.2, MORE_ID = 4;
/** The deep pool east of the Paladin, the chasm west of it and the shallows south of it (map tiles, both ends included): where the acts off its feet are played. */
const POOLS: HallPool[] = [
  { x0: 19, x1: 22, z0: 10, z1: 13, tile: TERRAIN.Deep },
  { x0: 7, x1: 10, z0: 12, z1: 15, tile: TERRAIN.Chasm },
  { x0: 11, x1: 19, z0: 17, z1: 18, tile: TERRAIN.Shallow },
];
/** Tiles the camera looks south of the Paladin in the acts that play below the floor's height. */
const LOW: Partial<Record<PaladinAct, number>> = { wade: 0.4, swim: 0.9, dive: 1.4, drown: 1.2, fall: 0.8 };
const SWORDS = { knight: 'knightSword', golden: 'goldenSword', rusty: 'rustySword' } as const satisfies Record<string, BladeKey>;
const SHIELDS = { kite: 'kiteShield', none: null } as const;

export const paladinMap = (): ReturnType<typeof hallMap> => hallMap(POOLS);

export interface PaladinOpts {
  act: PaladinAct; at: number | null; pinned: number | null; face: number | null; px: number | null; pz: number | null; slow: number;
  /** undefined: not forced. */
  shield: 'kiteShield' | null | undefined; melee: BladeKey | undefined; helmet: boolean; runes: boolean; two: boolean; four: boolean; outline: boolean;
  /** No Paladin at all: the hall alone. */
  none: boolean;
  /** The ritual's Channel ends this many seconds into its loop (null: it runs its length). */
  cut: number | null;
  /** `&fx=<effect>,<effect>`: effect bits the Paladin wears beside the act's own (status marks, the Accelerated images). */
  fx: number;
}

export function parsePaladin(search: string): PaladinOpts {
  const q = new URLSearchParams(search);
  const num = (k: string): number | null => queryNum(q, k);
  const act = q.get('act') as PaladinAct, face = num('face'), slow = num('slow'), shield = q.get('shield') as keyof typeof SHIELDS, melee = q.get('melee') as keyof typeof SWORDS;
  return {
    act: PALADIN_ACTS.includes(act) ? act : 'stand', at: num('at'), pinned: num('t'), face: face === null ? null : (face * Math.PI) / 180,
    px: num('px'), pz: num('pz'), slow: slow !== null && slow > 0 ? slow : 1,
    shield: Object.hasOwn(SHIELDS, shield) ? SHIELDS[shield] : undefined, melee: Object.hasOwn(SWORDS, melee) ? SWORDS[melee] : undefined,
    helmet: q.get('helmet') !== '0', runes: q.get('runes') !== '0', two: q.get('two') === '1', four: q.get('four') === '1', outline: q.get('outline') === '1', none: q.get('none') === '1', cut: num('cut'), fx: fxParam(q),
  };
}

export function createPaladinStage(assets: Assets, p: R3dParams, search: string, host?: Pick<Host, 'setPageButtons' | 'syncPageButtons' | 'params' | 'setParams'>): Stage {
  const opts = parsePaladin(search);
  // &cloth=dbg, &wind=, &cloth.<piece>.<key>=: the knight of the hall is a built Paladin too
  const cloth: readonly ClothPiece[] = PALADIN_PIECES;
  clothQuery(search, cloth);
  Object.assign(PALADIN_DEV, { outline: opts.outline, helmet: opts.helmet ? undefined : false, runes: opts.runes, shield: opts.shield, melee: opts.melee, helmetBelow: undefined });
  /** Where it is (the act may move it off its place `home`; the camera follows it) and its aim. */
  const home = { x: opts.px ?? HALL_CENTRE.x, z: opts.pz ?? HALL_CENTRE.z }, paladin = { ...home, aim: opts.face ?? FACE };
  const state = { act: playable(opts.act), origin: 0 };
  let channeling = false, last = 0;
  const fallen = new Map<number, FallenView>();
  const look = { x: paladin.x, z: paladin.z };
  // `&at=` without `&t=` pins the page too (at 3 s).
  const pin = opts.pinned ?? (opts.at !== null ? 3 : null);
  /** Seconds of the act's loop at page time `t`: `&at=` pins it to the pinned time's end, else it runs from the act's start. */
  const actClock = (t: number): number => (opts.at !== null ? opts.at - (pin! - t) : t - state.origin);
  // `&two=1`: the Paladin at the left of the pair wears its helmet, the one at the right is bare-headed
  if (opts.two) PALADIN_DEV.helmetBelow = home.x;
  const sword = (name: string, key: BladeKey) => ({ name, pressed: () => (PALADIN_DEV.melee ?? 'knightSword') === key, press: () => { PALADIN_DEV.melee = key; } });

  const stage = createHallStage(assets, p, withHall(withHeight(paladinMap(), wallhParam(new URLSearchParams(search))), hallhParam(new URLSearchParams(search)), { x: WALL, z: WALL, w: HALL_W, h: HALL_H }), search, {
    name: 'paladin', ready: builtOf(KIND.Paladin)!.ready, at: look, pin, slow: opts.slow,
    buttons: (now) => [
      ...BUILT_ACTS.map((a) => ({ name: a, pressed: () => state.act === a, press: () => { state.act = a; state.origin = now(); } })),
      { name: 'Helmet', pressed: () => PALADIN_DEV.helmet ?? true, press: () => { PALADIN_DEV.helmet = !(PALADIN_DEV.helmet ?? true); PALADIN_DEV.helmetBelow = undefined; } },
      { name: 'Shield', pressed: () => PALADIN_DEV.shield !== null, press: () => { PALADIN_DEV.shield = PALADIN_DEV.shield === null ? 'kiteShield' : null; } },
      sword('Knight sword', 'knightSword'), sword('Golden sword', 'goldenSword'), sword('Rusty sword', 'rustySword'),
      { name: 'Runes', pressed: () => PALADIN_DEV.runes, press: () => { PALADIN_DEV.runes = !PALADIN_DEV.runes; } },
      { name: 'Cloth dbg', pressed: () => CLOTH_DEV.dbg, press: () => { CLOTH_DEV.dbg = !CLOTH_DEV.dbg; } },
      { name: 'Print cloth', pressed: () => false, press: () => { console.log(clothPrint(cloth)); } },
      { name: 'Work light', pressed: () => host!.params.light === 'work', press: () => { host!.setParams({ ...host!.params, light: host!.params.light === 'work' ? 'game' : 'work' }); } },
    ],
    sim(_dt, t, knight): void {
      // it looks at the knight unless the page or the act fixes its aim; the act may move it over the floor
      const dev = paladinDev(state.act, actClock(t));
      paladin.x = home.x + dev.x; paladin.z = home.z + dev.z;
      // the camera looks at the floor's height: a figure down in the water or the chasm is drawn lower in the picture, so it looks that much further south
      look.x = paladin.x; look.z = paladin.z + (LOW[state.act] ?? 0);
      paladin.aim = (dev.aim ?? opts.face ?? Math.atan2(knight.z - paladin.z, knight.x - paladin.x)) + dev.turn;
    },
    // the figures push what they step into `seen` while the frame is drawn: cleared before each one
    floor: (T, _t, cam) => clothOverlay(T, 0, 1 / Math.cos(cam.pitch)),
    ents(t) {
      CLOTH_DEV.seen.length = 0;
      const { blow, ...act } = paladinAct(state.act, actClock(t), opts.cut ?? undefined);
      // the ritual's announced length: the run's figures.ts gives it with the entity; the page gives it through the dev switches
      PALADIN_DEV.castLen = state.act === 'ritual' ? PALADIN_SCRIPT.ritual.len : undefined;
      // what a run would tell beside the snapshot: the fall's `Sink`, the entity gone after it, and a fallen hero's revive window
      const fate = paladinFate(state.act, actClock(t), t - last);
      last = t;
      const sink: PictureEv[] = [];
      if (fate.back || fate.sink) sink.push({ t: 'Sink', id: BOSS_ID, x: paladin.x * CONST.TILE, y: paladin.z * CONST.TILE, how: fate.sink ? 0 : 2 });
      fallen.clear();
      if (fate.fallen !== null) fallen.set(BOSS_ID, { ms: fate.fallen, ritual: 0, lit: false });
      if (opts.none || fate.gone) return { ents: [], drain: null, events: sink, fallen };
      const one = (id: number, dx: number, aim: number): EntState => fxEnt(id, KIND.Paladin, paladin.x + dx, paladin.z, { side: SIDE.Hostile, aim, hurtDir: blow === null ? null : aim + blow, ...act, effects: (act.effects ?? 0) | opts.fx });
      // a figure's record, paint and lights are kept per entity id: the Paladins after the first get ids of their own (the knight is 2)
      const ents = opts.four ? [0, 1, 2, 3].map((i) => one(i === 0 ? BOSS_ID : MORE_ID + i, (i - 1.5) * GAP, paladin.aim + (i * Math.PI) / 2))
        : opts.two ? [one(BOSS_ID, -GAP / 2, paladin.aim), one(MORE_ID, GAP / 2, paladin.aim)] : [one(BOSS_ID, 0, paladin.aim)];
      // a ritual that begins is announced as a run's server does (a cast whose wind-up is the ritual's length): its runes are the cast's sphere
      const begins = act.anim === ANIM.Channel && !channeling;
      channeling = act.anim === ANIM.Channel;
      const events: PictureEv[] = [...sink, ...(begins ? ents.map((e): PictureEv => ({ t: 'Cast', id: e.id, x: e.x, y: e.y, look: RUNE_LOOK.Holy, windup_ms: PALADIN_SCRIPT.ritual.len * 1000, primary: false, aim: e.aim })) : [])];
      return { ents, drain: null, events, fallen };
    },
    label: (clock) => `paladin (#493): ${state.act}; act ${actClock(clock).toFixed(2)} of ${actPeriod(state.act).toFixed(2)} s; t ${clock.toFixed(2)} s; WASD moves the knight`,
  }, host);
  return stage;
}
