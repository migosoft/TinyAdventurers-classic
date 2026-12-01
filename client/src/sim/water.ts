// Port of server/src/dungeon/water.rs: the water rules every creature shares (#346). Keep it operation-for-operation identical.
import { CONST, MOVE_MODE, TILE_ID, type MoveMode } from '../generated/defs';
import type { Traits } from '../generated/Traits';
import { wobble } from '../render3d/pond/pondShape'; // the river's bank wobbles like the pond's: one noise, one port

export type WaterState = 'dry' | 'wading' | 'swimming' | 'under';

/** The traits the water rules read (#460): a creature its effects hold still (speed factor 0) cannot swim or dive. */
export function held(tr: Traits, speedMul: number): Traits {
  return speedMul <= 0 ? { ...tr, swim: false, dive: false } : tr;
}

export function waterState(tile: number, dashing: boolean, waterT: number, diving: boolean, tr: Traits): WaterState {
  if (tile === TILE_ID.ShallowWater) return 'wading';
  if (tile === TILE_ID.DeepWater && !dashing) return (tr.swim ? diving : waterT >= CONST.HEAD_UNDER) ? 'under' : 'swimming';
  return 'dry';
}

export function waterSpeed(s: WaterState, tr: Traits): number {
  if (tr.unhindered || s === 'dry') return 1;
  if (s === 'wading') return CONST.WADE_SPEED;
  if (s === 'swimming' && tr.swim) return CONST.SWIM_SPEED;
  return CONST.UNDER_SPEED;
}

/** Does the breath run down in this state? */
export function drains(s: WaterState, tr: Traits): boolean {
  return (s === 'swimming' || s === 'under') && !(tr.water_breathing || tr.breathless) && !(tr.swim && s === 'swimming');
}

/** Seconds of breath used up: grows while it drains, a surface swimmer or water-breather recovers at the same rate, dry land and shallows reset it. */
export function breathStep(breathT: number, s: WaterState, tr: Traits, dt: number): number {
  if (s === 'dry' || s === 'wading') return 0;
  return drains(s, tr) ? breathT + dt : Math.max(breathT - dt, 0);
}

export function canDive(tile: number, dashing: boolean, tr: Traits): boolean {
  return tr.swim && tr.dive && tile === TILE_ID.DeepWater && !dashing;
}

/** Is the head under, given the seconds in deep water (0 = not in deep water)? */
export function headUnder(waterT: number, diving: boolean, tr: Traits): boolean {
  return waterT > 0 && (tr.swim ? diving : waterT >= CONST.HEAD_UNDER);
}

/** How a figure moves, from the water state: the float flag (dash or phasing) wins, then under, then swimming with `swim`. Port of `movement_mode`. */
export function movementMode(float: boolean, s: WaterState, tr: Traits): MoveMode {
  if (float) return MOVE_MODE.Float;
  if (s === 'under') return MOVE_MODE.Under;
  return s === 'swimming' && tr.swim ? MOVE_MODE.Swim : MOVE_MODE.Ground;
}

/** Can the hero use a thing `flatGap` away (edge to edge) and `dh` higher? Same formula as the server's `in_use_reach`. */
export function inUseReach(flatGap: number, dh: number): boolean {
  return Math.hypot(Math.max(flatGap, 0), dh) <= CONST.USE_REACH;
}

/** The river's tables, one entry per map row (`RiverInfo`): centre line and half width in tiles, `flow` 1 south, -1 north. */
export interface RiverLine {
  line: readonly number[];
  half: readonly number[];
  flow: number;
}

/** px/s, as the server's `CURRENT_SPEED`. */
export const CURRENT_SPEED = 32;

/** Port of `table_at`: linear between row middles, clamped at both ends. */
function tableAt(table: readonly number[], y: number): number {
  const p = Math.min(Math.max(y - 0.5, 0), table.length - 1);
  const i = Math.floor(p);
  const next = Math.min(i + 1, table.length - 1);
  return table[i] + (table[next] - table[i]) * (p - i);
}

export function lineAt(r: RiverLine, y: number): number {
  return tableAt(r.line, y);
}

export function halfAt(r: RiverLine, y: number): number {
  return tableAt(r.half, y);
}

export function riverPlain(r: RiverLine, x: number, y: number): number {
  return halfAt(r, y) - Math.abs(x - lineAt(r, y));
}

export function riverInside(r: RiverLine, seed: number, x: number, y: number): number {
  return riverPlain(r, x, y) + wobble(seed, x, y);
}

/** Port of `current_at`: the river's push at (x, y) in tiles, px/s; zero unless the tile is deep water inside the river's span. */
export function currentAt(r: RiverLine, tile: number, x: number, y: number): [number, number] {
  if (tile !== TILE_ID.DeepWater || Math.abs(x - lineAt(r, y)) > halfAt(r, y)) return [0, 0];
  const last = r.line.length - 1;
  const row = Math.min(Math.max(Math.floor(y), 0), last);
  const lo = Math.max(row - 1, 0);
  const hi = Math.min(row + 1, last);
  const d = hi > lo ? (r.line[hi] - r.line[lo]) / (hi - lo) : 0;
  const k = (r.flow * CURRENT_SPEED) / Math.sqrt(d * d + 1);
  return [d * k, k];
}

/** Is the point over deep water (where objects lie sunken)? */
export function onDeepWater(map: { tileAt(x: number, y: number): number }, x: number, y: number): boolean {
  return map.tileAt(x, y) === TILE_ID.DeepWater;
}
