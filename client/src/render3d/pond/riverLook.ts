// What the water's material needs of a river to draw its running water (#361): the tables its pattern follows, and the places where
// the current is stirred: behind the stone bridge's piers and where a brook comes in. Pure, tile coordinates.
import { BRIDGE_KIND } from '../../generated/defs';
import { halfAt, lineAt } from '../../sim/water';
import { CUTWATER, stonePiers } from '../bridge/stoneBridge';
import type { PondField } from './pondField';
import { riverDirection } from './riverShape';

/**
 * A stirred patch of the current: it starts at (x, z) and runs `len` tiles along the unit direction (dx, dz), `width` tiles to
 * either side at its start and `widen` more per tile. `edge`: 1 draws its two sides as eddy lines (a pier's wake), 0 not (a brook's
 * plume). `bow`: the place of the pier's upstream nose, where the water piles up (a wake only).
 */
export interface Wake { x: number; z: number; dx: number; dz: number; len: number; width: number; widen: number; edge: 0 | 1; bow?: { x: number; z: number } }
/** `line` and `half`: the river's tables, one entry per map row (tiles). `flow`: 1 south, -1 north. `ford`: its first row and row count. */
export interface RiverLook { line: readonly number[]; half: readonly number[]; flow: number; ford: [number, number] | null; wakes: Wake[] }

/** A pier's wake: its length (tiles), how much wider than the pier's half it starts, and its widening per tile. // balancing */
export const PIER_WAKE = { len: 4.5, wider: 0.05, widen: 0.07 } as const;
/** A brook's plume in the river: it starts `out` tiles past the mouth along the brook and is carried `len` tiles downstream; half width and widening. A mouth counts as the river's within `near` tiles of its bank. */
export const PLUME = { out: 1.6, len: 5, width: 0.5, widen: 0.16, near: 2 } as const;

/** The look of the field's river; null: it has none. */
export function riverLook(field: PondField | undefined): RiverLook | null {
  const river = field?.river;
  if (!field || !river) return null;
  const dir = riverDirection(river), wakes: Wake[] = [];
  for (const d of field.decks) {
    if (d.kind !== BRIDGE_KIND.Stone || !d.alongX) continue; // the river's bridge runs along x
    for (const [a, b] of stonePiers(d)) {
      const x = (a + b) / 2, down = river.flow > 0 ? d.z1 + CUTWATER : d.z0 - CUTWATER, up = river.flow > 0 ? d.z0 - CUTWATER : d.z1 + CUTWATER;
      const t = dir(x, down);
      wakes.push({ x, z: down, dx: t.x, dz: t.z, len: PIER_WAKE.len, width: (b - a) / 2 + PIER_WAKE.wider, widen: PIER_WAKE.widen, edge: 1, bow: { x, z: up } });
    }
  }
  for (const m of field.mouths) {
    if (Math.abs(m.x - lineAt(river, m.z)) > halfAt(river, m.z) + PLUME.near) continue;
    const x = m.x + m.dx * PLUME.out, z = m.z + m.dz * PLUME.out, t = dir(x, z);
    wakes.push({ x, z, dx: t.x, dz: t.z, len: PLUME.len, width: PLUME.width, widen: PLUME.widen, edge: 0 });
  }
  return { line: river.line, half: river.half, flow: river.flow, ford: river.ford, wakes };
}
