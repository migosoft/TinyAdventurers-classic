// Cloth for the skin figures (#486): a sheet with thickness from a grid of points (`shell`), and several parts as one (`join`).
// Neutral tools as the rest of skin/: a figure gives the points, the weights and the tags.
import * as THREE from 'three/webgpu';
import type { Tag, V } from './sdf';
import { normalsOf, type Buf, type SkinPart, type Wt } from './mesh';

/**
 * A sheet `thick` thick through the middle points `mid(u, v)` (u across, v down, both 0 to 1; `nu` x `nv` cells). Both faces and the
 * rim between them are meshed, so it is closed and needs no two-sided drawing. The outer face is the one the cross of the sheet's
 * v direction with its u direction points to. Every point's uv is (u, v); `tag(u, v, outer)` is its info.
 */
export function shell(b: Buf, nu: number, nv: number, mid: (u: number, v: number) => { p: V; w: Wt }, tag: (u: number, v: number, outer: boolean) => Tag, thick: number): void {
  const W = nu + 1, n = W * (nv + 1), pos = new Float32Array(n * 3), ws: Wt[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const m = mid(i / nu, j / nv);
    pos.set(m.p, (j * W + i) * 3); ws.push(m.w);
  }
  const idx: number[] = [];
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * W + i; idx.push(a, a + W, a + 1, a + 1, a + W, a + W + 1); }
  const nor = normalsOf(pos, new Uint32Array(idx)), v0 = b.n, q = new THREE.Vector3();
  for (const side of [1, -1]) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
    const k = (j * W + i) * 3, h = (side * thick) / 2;
    b.push(q.set(pos[k] + nor[k] * h, pos[k + 1] + nor[k + 1] * h, pos[k + 2] + nor[k + 2] * h), i / nu, j / nv, tag(i / nu, j / nv, side > 0), ws[j * W + i]);
  }
  for (let t = 0; t < idx.length; t += 3) b.idx.push(v0 + idx[t], v0 + idx[t + 1], v0 + idx[t + 2], v0 + n + idx[t], v0 + n + idx[t + 2], v0 + n + idx[t + 1]);
  // the rim: outer to inner along the four edges, wound so it faces away from the sheet
  const rim = (a: number, c: number) => b.idx.push(v0 + a, v0 + c, v0 + n + a, v0 + c, v0 + n + c, v0 + n + a);
  for (let i = 0; i < nu; i++) { rim(i, i + 1); rim(nv * W + i + 1, nv * W + i); }
  for (let j = 0; j < nv; j++) { rim((j + 1) * W, j * W); rim(j * W + nu, (j + 1) * W + nu); }
}

/**
 * A strand of cloth hanging from `from`: `n` steps of the length `ds`, each along `way(p)` and then pushed out of `solid` (a distance,
 * negative inside) until it lies `clear` off it. Returns the `n` + 1 points, `from` first.
 */
export function hang(from: V, n: number, ds: number, way: (p: V) => V, solid: (x: number, y: number, z: number) => number, clear: number): V[] {
  const out: V[] = [from], E = 0.004;
  for (let j = 0; j < n; j++) {
    const p = out[j], w = way(p), wl = Math.hypot(w[0], w[1], w[2]) || 1;
    const q: V = [p[0] + (w[0] / wl) * ds, p[1] + (w[1] / wl) * ds, p[2] + (w[2] / wl) * ds];
    for (let it = 0; it < 8; it++) {
      const d = solid(q[0], q[1], q[2]);
      if (d < clear) {
        const gx = solid(q[0] + E, q[1], q[2]) - solid(q[0] - E, q[1], q[2]), gy = solid(q[0], q[1] + E, q[2]) - solid(q[0], q[1] - E, q[2]), gz = solid(q[0], q[1], q[2] + E) - solid(q[0], q[1], q[2] - E);
        const gl = Math.hypot(gx, gy, gz) || 1;
        q[0] += (gx / gl) * (clear - d); q[1] += (gy / gl) * (clear - d); q[2] += (gz / gl) * (clear - d);
      }
      // the step keeps its length, so the cloth does not stretch where it is pushed; the last word is the push's, so it ends outside
      if (it === 7) break;
      const l = Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]) || 1;
      for (let a = 0; a < 3; a++) q[a] = p[a] + ((q[a] - p[a]) / l) * ds;
    }
    out.push(q);
  }
  return out;
}

/** Several parts as one, in order. All of them carry a uv or none does. */
export function join(parts: readonly SkinPart[]): SkinPart {
  const nv = parts.reduce((s, p) => s + p.position.length / 3, 0), ni = parts.reduce((s, p) => s + p.index.length, 0), uv = parts[0].uv !== null;
  if (parts.some((p) => (p.uv !== null) !== uv)) throw new Error('join: some parts have a uv and some have none');
  const out: SkinPart = { position: new Float32Array(nv * 3), normal: new Float32Array(nv * 3), info: new Float32Array(nv * 4), uv: uv ? new Float32Array(nv * 2) : null,
    skinIndex: new Uint8Array(nv * 4), skinWeight: new Float32Array(nv * 4), index: new Uint32Array(ni) };
  let v = 0, i = 0;
  for (const p of parts) {
    out.position.set(p.position, v * 3); out.normal.set(p.normal, v * 3); out.info.set(p.info, v * 4); out.uv?.set(p.uv!, v * 2);
    out.skinIndex.set(p.skinIndex, v * 4); out.skinWeight.set(p.skinWeight, v * 4);
    for (let k = 0; k < p.index.length; k++) out.index[i + k] = p.index[k] + v;
    v += p.position.length / 3; i += p.index.length;
  }
  return out;
}
