// The pond's free shape (#360): the client's exact port of `server/src/dungeon/water_shapes.rs` (`inside`, with its lattice hash and
// value noise). The server makes a pond from overlapping ellipses with a wobbled edge and turns it into tiles (a tile is water when
// its centre is inside); the view draws the shore from the shape itself, so it has no steps. Parity: pondShape.test.ts against
// generated/pond-shape-fixture.json. Tile coordinates.

import { lattice, wobble } from '../../sim/wobble';

/** An ellipse of the pond: `[cx, cy, rx, ry]` in tiles (`PondInfo.blobs`). */
export type Blob = readonly [number, number, number, number] | number[];

export { lattice, wobble };

/** > 0 inside the union of the blobs, about "tiles inside", with the wobbled edge (`seed`: `PondInfo.seed`). -Infinity without blobs. */
export function inside(blobs: readonly Blob[], seed: number, x: number, y: number): number {
  let best = -Infinity;
  for (const [cx, cy, rx, ry] of blobs) {
    const dx = (x - cx) / rx, dy = (y - cy) / ry;
    best = Math.max(best, (1 - Math.sqrt(dx * dx + dy * dy)) * Math.min(rx, ry));
  }
  return best + wobble(seed, x, y);
}
