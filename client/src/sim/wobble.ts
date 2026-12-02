// The value noise the water shapes share (port of `server/src/dungeon/water_shapes.rs`: the lattice hash and `wobble`): the pond's and the
// river's banks wobble with it. In the simulation's folder because `sim/water.ts` (the river's shape) needs it. Parity: pondShape.test.ts.

export const WOBBLE_AMP = 0.6;
const WOBBLE_WAVE = 4; // as the server's // balancing

/** The lattice value in -1..1: the server's wrapping u32 hash. */
export function lattice(seed: number, ix: number, iy: number): number {
  let h = (seed ^ Math.imul(ix, 0x9e3779b1) ^ Math.imul(iy, 0x85ebca77)) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39) >>> 0;
  h ^= h >>> 15;
  return ((h >>> 0) / 4294967295) * 2 - 1;
}

export function wobble(seed: number, x: number, y: number): number {
  const u = x / WOBBLE_WAVE, v = y / WOBBLE_WAVE;
  const ix = Math.floor(u), iy = Math.floor(v), fx = u - ix, fy = v - iy;
  const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
  const top = lattice(seed, ix, iy) * (1 - sx) + lattice(seed, ix + 1, iy) * sx;
  const bottom = lattice(seed, ix, iy + 1) * (1 - sx) + lattice(seed, ix + 1, iy + 1) * sx;
  return (top * (1 - sy) + bottom * sy) * WOBBLE_AMP;
}
