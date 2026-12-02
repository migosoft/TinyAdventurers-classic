// Tidying a meshed skin (#486): its points put exactly onto the shapes' surface with the surface's own normals (`trued`), and the
// triangles another part hides for good taken out (`uncovered`). Neutral tools as the rest of skin/; a figure that does not call them
// keeps its skin as the mesher made it.
import { field, type Prim, type SdfMesh } from './sdf';
import type { SkinPart } from './mesh';

/** A distance: negative inside. */
export type Dist = (x: number, y: number, z: number) => number;

/** How near a point must lie to a shape's ball for the shape to count there; a shape's melting width (`k`) must stay under it. */
const NEAR = 0.06;

/** The shapes' field, asked only of the shapes near the point (far from all of them: 1000). */
export function fieldOf(prims: Prim[], slack = NEAR): Dist {
  return (x, y, z) => {
    const near = prims.filter((p) => Math.hypot(x - p.c[0], y - p.c[1], z - p.c[2]) - p.br < slack);
    return near.length ? field(near, x, y, z) : 1e3;
  };
}

/**
 * The mesher sets each point at the mean of its cell's crossings: a little off the surface and in steps along every edge, which a
 * coarse skin shows as noise. This evens the points of `sk` out among their neighbours (`passes` times), puts each onto the surface of
 * `prims` (at most half a `cell` per step) and returns the surface's own normals there, taken a `cell` wide so an edge shades as a bevel.
 */
export function trued(sk: SdfMesh, prims: Prim[], cell: number, passes = 2): Float32Array {
  const pos = sk.position, idx = sk.index, n = pos.length / 3, nor = new Float32Array(n * 3), E = cell / 2, g = [0, 0, 0];
  const near: Prim[][] = [], ring: Set<number>[] = [];
  for (let v = 0; v < n; v++) {
    const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    near.push(prims.filter((p) => Math.hypot(x - p.c[0], y - p.c[1], z - p.c[2]) - p.br < NEAR + 2 * cell));
    ring.push(new Set());
  }
  for (let t = 0; t < idx.length; t += 3) for (let a = 0; a < 3; a++) { ring[idx[t + a]].add(idx[t + ((a + 1) % 3)]); ring[idx[t + a]].add(idx[t + ((a + 2) % 3)]); }
  const grad = (v: number, e: number): void => {
    const f = near[v], x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
    g[0] = field(f, x + e, y, z) - field(f, x - e, y, z); g[1] = field(f, x, y + e, z) - field(f, x, y - e, z); g[2] = field(f, x, y, z + e) - field(f, x, y, z - e);
    const l = Math.hypot(g[0], g[1], g[2]) || 1;
    g[0] /= l; g[1] /= l; g[2] /= l;
  };
  const settle = (): void => {
    for (let it = 0; it < 2; it++) for (let v = 0; v < n; v++) {
      grad(v, E);
      const d = Math.min(E, Math.max(-E, field(near[v], pos[v * 3], pos[v * 3 + 1], pos[v * 3 + 2])));
      for (let a = 0; a < 3; a++) pos[v * 3 + a] -= g[a] * d;
    }
  };
  settle();
  for (let pass = 0; pass < passes; pass++) {
    const old = pos.slice();
    for (let v = 0; v < n; v++) {
      if (!ring[v].size) continue;
      for (let a = 0; a < 3; a++) { let s = 0; for (const o of ring[v]) s += old[o * 3 + a]; pos[v * 3 + a] = 0.5 * old[v * 3 + a] + (0.5 * s) / ring[v].size; }
    }
    settle();
  }
  for (let v = 0; v < n; v++) { grad(v, cell); nor.set(g, v * 3); }
  return nor;
}

/**
 * `p` without the triangles that lie wholly more than `depth` inside `cover` (in the bind pose). The caller promises that these stay
 * covered through every pose: either both hang on the same bones, or `depth` is more than the cover can shift over them within the
 * joint's bending range. The points no triangle uses any more are dropped.
 */
export function uncovered(p: SkinPart, cover: Dist, depth: number): SkinPart {
  const n = p.position.length / 3, hid = new Uint8Array(n), map = new Int32Array(n).fill(-1), idx: number[] = [];
  for (let v = 0; v < n; v++) hid[v] = cover(p.position[v * 3], p.position[v * 3 + 1], p.position[v * 3 + 2]) < -depth ? 1 : 0;
  let m = 0;
  for (let t = 0; t < p.index.length; t += 3) {
    const a = p.index[t], b = p.index[t + 1], c = p.index[t + 2];
    if (hid[a] && hid[b] && hid[c]) continue;
    for (const v of [a, b, c]) { if (map[v] < 0) map[v] = m++; idx.push(map[v]); }
  }
  const pick = <A extends Float32Array | Uint8Array>(src: A, w: number): A => {
    const out = new (src.constructor as new (n: number) => A)(m * w);
    for (let v = 0; v < n; v++) if (map[v] >= 0) for (let c = 0; c < w; c++) out[map[v] * w + c] = src[v * w + c];
    return out;
  };
  return { position: pick(p.position, 3), normal: pick(p.normal, 3), info: pick(p.info, 4), uv: p.uv ? pick(p.uv, 2) : null, skinIndex: pick(p.skinIndex, 4), skinWeight: pick(p.skinWeight, 4), index: Uint32Array.from(idx) };
}
