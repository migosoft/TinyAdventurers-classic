// The river's shape for the water field (#361): `sim/water.ts` already holds the server's formulas (`riverInside`, `lineAt`, `halfAt`,
// `currentAt`, pinned by a fixture); this file only fits them to what `bodyField` asks of a body. Tile coordinates.
import { TILE_ID } from '../../generated/defs';
import type { RiverInfo } from '../../generated/RiverInfo';
import { currentAt, lineAt, riverInside } from '../../sim/water';

const WOBBLE = 0.6; // tiles: the bank's wobble amplitude (`sim/wobble.ts`)

/** The river's `inside`: > 0 in the water, about "tiles inside" (the banks wobble). */
export const riverInsideAt = (r: RiverInfo) => (x: number, z: number): number => riverInside(r, r.seed, x, z);

/** The tiles (inclusive) the river's water lies in: every row, the columns its banks reach. */
export function riverBox(r: RiverInfo): { x0: number; z0: number; x1: number; z1: number } {
  let lo = Infinity, hi = -Infinity;
  r.line.forEach((l, i) => { lo = Math.min(lo, l - r.half[i]); hi = Math.max(hi, l + r.half[i]); });
  return { x0: Math.floor(lo - WOBBLE) - 1, z0: 0, x1: Math.ceil(hi + WOBBLE) + 1, z1: r.line.length - 1 };
}

/** The current's direction at row `z`: the rules' push on the centre line (`currentAt`), as a unit vector. */
export const riverDirection = (r: RiverInfo) => (_x: number, z: number): { x: number; z: number } => {
  const [cx, cz] = currentAt(r, TILE_ID.DeepWater, lineAt(r, z), z);
  const l = Math.hypot(cx, cz) || 1;
  return { x: cx / l, z: cz / l };
};
