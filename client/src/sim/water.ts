// Port of server/src/dungeon/water.rs: the water rules every creature shares (#346). Keep it operation-for-operation identical.
import { CONST, TILE_ID } from '../generated/defs';
import type { Traits } from '../generated/Traits';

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

/** The time the drown byte sends: a swimmer's is `HEAD_UNDER` or more while diving, else below it, so `headUnderT` reads the right state. */
export function viewWaterT(waterT: number, diving: boolean, tr: Traits): number {
  if (!tr.swim || waterT <= 0) return waterT;
  return diving ? Math.max(waterT, CONST.HEAD_UNDER) : Math.min(waterT, CONST.HEAD_UNDER - 0.1);
}

/** Can the hero use a thing `flatGap` away (edge to edge) and `dh` higher? Same formula as the server's `in_use_reach`. */
export function inUseReach(flatGap: number, dh: number): boolean {
  return Math.hypot(Math.max(flatGap, 0), dh) <= CONST.USE_REACH;
}

/** Is the point over deep water (where objects lie sunken)? */
export function onDeepWater(map: { tileAt(x: number, y: number): number }, x: number, y: number): boolean {
  return map.tileAt(x, y) === TILE_ID.DeepWater;
}

/** Head under by a drown-byte time (what `viewWaterT` produces and the 3D view reads on other figures). */
export function headUnderT(t: number): boolean {
  return t >= CONST.HEAD_UNDER;
}
