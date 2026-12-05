// Dev hooks of the cloth (#524): URL overrides of a piece's look, a wind, and the list a dev page's overlay draws. Neutral code.
import type { FxTris } from '../fx/tris';
import { onBone } from './bones';
import type { ClothCollider, ClothFrame, ClothPiece, ClothState } from './cloth';

/** `seen` is cleared by the dev page each frame and filled by a figure's cloth step only while `dbg` is set. */
export const CLOTH_DEV: { dbg: boolean; wind: [number, number] | null; seen: { piece: ClothPiece; state: ClothState; cs: readonly ClothCollider[]; f: ClothFrame }[] } = { dbg: false, wind: null, seen: [] };

/** `&cloth=dbg`, `&wind=<tiles/s>,<deg>` (world x east, z south) and `&cloth.<piece>.<key>=<n>` (an existing look key, a finite number). */
export function clothQuery(search: string, pieces: readonly ClothPiece[]): void {
  const q = new URLSearchParams(search);
  if (q.get('cloth') === 'dbg') CLOTH_DEV.dbg = true;
  const w = q.get('wind')?.split(',').map(Number);
  if (w && w.length === 2 && w.every(Number.isFinite)) { const a = w[1] * Math.PI / 180; CLOTH_DEV.wind = [w[0] * Math.cos(a), w[0] * Math.sin(a)]; }
  for (const [k, v] of q) {
    const m = /^cloth\.([^.]+)\.(.+)$/.exec(k), p = m && pieces.find((x) => x.name === m[1]), n = v.trim() === '' ? NaN : Number(v);
    if (p && Object.hasOwn(p.look, m![2]) && Number.isFinite(n)) (p.look as unknown as Record<string, number>)[m![2]] = n;
  }
}

/** The pieces' looks as TS object-literal lines, for pasting back. */
export function clothPrint(pieces: readonly ClothPiece[]): string {
  return pieces.map((p) => `${p.name}: { ${Object.entries(p.look).map(([k, v]) => `${k}: ${v}`).join(', ')} },`).join('\n');
}

const HALF = 0.006, YELLOW = [1, 0.9, 0.1], WHITE = [1, 1, 1], GREEN = [0.2, 1, 0.3], RED = [1, 0.15, 0.15], BLUE = [0.3, 0.55, 1];
const A = [0, 0, 0], B = [0, 0, 0], M: [number, number, number] = [0, 0, 0];
/** A thin bar a to b (tiles) as two crossed flat strips, so it shows from any side. Scalars only. */
function bar(T: FxTris, ax: number, ay: number, az: number, bx: number, by: number, bz: number, c: number[]): void {
  const dx = bx - ax, dy = by - ay, dz = bz - az, h = Math.hypot(dx, dz);
  // a width across the segment, level with the floor (any way for a vertical one), and the one across both
  const px = h > 1e-6 ? -dz / h : 1, pz = h > 1e-6 ? dx / h : 0, l = Math.hypot(dx, dy, dz) || 1;
  let qx = (dy * pz) / l, qy = (dz * px - dx * pz) / l, qz = (-dy * px) / l;
  const ql = Math.hypot(qx, qy, qz) || 1; qx /= ql; qy /= ql; qz /= ql;
  for (let k = 0; k < 2; k++) {
    const wx = (k ? qx : px) * HALF, wy = k ? qy * HALF : 0, wz = (k ? qz : pz) * HALF;
    T.tri(ax - wx, ay - wy, az - wz, ax + wx, ay + wy, az + wz, bx + wx, by + wy, bz + wz, c[0], c[1], c[2], 1);
    T.tri(ax - wx, ay - wy, az - wz, bx + wx, by + wy, bz + wz, bx - wx, by - wy, bz - wz, c[0], c[1], c[2], 1);
  }
}

/** The debug picture of every `seen` piece (builder units / k = tiles; `k` omitted: each piece's own frame's `k`; heights times `stretch` = 1 / cos(pitch), as the view stretches a built figure's height, `builtPoint`): particles as crosses (yellow pinned, white free), links as strips (green, red over 10 % stretched), colliders as three rings along each capsule (blue). Only while `dbg`. */
export function clothOverlay(T: FxTris, k = 0, stretch = 1): void {
  if (!CLOTH_DEV.dbg) return;
  const e = 0.012;
  const seen = CLOTH_DEV.seen;
  for (let q = 0; q < seen.length; q++) {
    const { piece: p, state: st, cs, f } = seen[q];
    const s = 1 / (k > 0 ? k : f.k), sy_ = s * stretch;
    const n = p.cols * p.rows, x = st.pos;
    for (let i = 0; i < n; i++) {
      const px = x[i * 3] * s, py = x[i * 3 + 1] * sy_, pz = x[i * 3 + 2] * s, c = p.pin[i] >= 0 ? YELLOW : WHITE;
      bar(T, px - e, py, pz, px + e, py, pz, c); bar(T, px, py, pz - e, px, py, pz + e, c);
    }
    for (let l = 0; l < p.linkRest.length; l++) {
      if (p.linkBend[l]) continue;   // structural links only
      const a = p.links[l * 2] * 3, b = p.links[l * 2 + 1] * 3;
      bar(T, x[a] * s, x[a + 1] * sy_, x[a + 2] * s, x[b] * s, x[b + 1] * sy_, x[b + 2] * s, Math.hypot(x[a] - x[b], x[a + 1] - x[b + 1], x[a + 2] - x[b + 2]) > p.linkRest[l] * 1.1 ? RED : GREEN);
    }
    const cy = Math.cos(f.yaw), sy = Math.sin(f.yaw), fx = f.x * f.k, fz = f.z * f.k;
    // a figure's pieces share one frame: its colliders are drawn with the first of them
    if (q > 0 && seen[q - 1].f === f) continue;
    for (let i = 0; i < cs.length; i++) if ((f.on & (1 << i)) !== 0) {
      const c = cs[i];
      for (let end = 0; end < 2; end++) {
        onBone(f.bones, end ? c.b : c.a, end ? c.pb : c.pa, M);
        const o = end ? B : A;
        o[0] = (fx + cy * M[0] - sy * M[2]) * s; o[1] = M[1] * sy_; o[2] = (fz + sy * M[0] + cy * M[2]) * s;
      }
      const dx = B[0] - A[0], dy = B[1] - A[1], dz = B[2] - A[2], l = Math.hypot(dx, dy, dz) || 1, r = c.r * s;
      // u: a unit across the axis (the axis crossed with the world's up, or east for a vertical one); v: across both
      let ux = dz, uz = -dx; const ul = Math.hypot(ux, uz);
      if (ul < 1e-6 * l) { ux = 1; uz = 0; } else { ux /= ul; uz /= ul; }
      const vx = (dy * uz) / l, vy = (dz * ux - dx * uz) / l, vz = (-dy * ux) / l;
      for (let ring = 0; ring < 3; ring++) {
        const t = ring / 2, cx = A[0] + dx * t, cyy = A[1] + dy * t, cz = A[2] + dz * t;
        for (let g = 0; g < 8; g++) {
          const a0 = (g / 8) * Math.PI * 2, a1 = ((g + 1) / 8) * Math.PI * 2, c0 = Math.cos(a0) * r, s0 = Math.sin(a0) * r, c1 = Math.cos(a1) * r, s1 = Math.sin(a1) * r;
          bar(T, cx + ux * c0 + vx * s0, cyy + vy * s0, cz + uz * c0 + vz * s0, cx + ux * c1 + vx * s1, cyy + vy * s1, cz + uz * c1 + vz * s1, BLUE);
        }
      }
    }
  }
}
