// Hard-surface pieces built as sheets of plate (#514): a sheet is a grid over a surface function, given a thickness, so each sheet is a
// piece of its own with an edge that stands off what lies under it (plates overlap instead of melting together, as a smooth union of
// distance shapes would). Holes are cells left out. Studs are low domes (rivets). Neutral code: no figure's look in it.
import { part, type SkinPart } from './mesh';
import { cross, norm, type V } from './sdf';

export interface Sheet {
  /** The surface: the outer face's point at (u, v). */
  f: (u: number, v: number) => V;
  /** The grid lines. Two lines close together give a crease; a line on each border of a hole gives the hole a clean edge. */
  us: number[]; vs: number[];
  /** The last u line joins the first (a closed band); `us` then holds no end line. */
  wrap?: boolean;
  /** The plate's thickness (per point if a function): the edge wall's height, and how far the back face lies under the outer face. */
  thick: number | ((u: number, v: number) => number);
  /** The last v line is folded onto itself (a spine): no edge wall there. */
  seam?: boolean;
  /** The tag of the outer face (per point if a function), of the back face and of the edge wall (both the outer face's at (0, 0) if absent). */
  tag: number | ((u: number, v: number) => number); backTag?: number;
  /** The edge wall's tag: one, or by the middle (u, v) of the cell the wall belongs to. */
  edgeTag?: number | ((u: number, v: number) => number);
  /** No back face (a plate whose underside is never seen). */
  noBack?: boolean;
  /** Which cells exist, by the cell's middle (u, v): the others are holes. */
  keep?: (u: number, v: number) => boolean;
  /** The outer face looks along dv x du instead of du x dv. */
  flip?: boolean;
}

const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

/** Collects sheets and studs into one `SkinPart` on one bone; `info.x` is a point's tag times `step`. */
export class Plates {
  pos: number[] = []; nor: number[] = []; tag: number[] = []; idx: number[] = [];
  get n(): number { return this.pos.length / 3; }
  private put(p: V, n: V, tag: number): number { this.pos.push(...p); this.nor.push(...n); this.tag.push(tag); return this.n - 1; }

  sheet(s: Sheet): void {
    const nu = s.us.length, nv = s.vs.length, cu = s.wrap ? nu : nu - 1, P: V[] = [], at = (i: number, j: number) => (i % nu) * nv + j;
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) P.push(s.f(s.us[i], s.vs[j]));
    const tagAt = (i: number, j: number) => typeof s.tag === 'number' ? s.tag : s.tag(s.us[i % nu], s.vs[j]);
    const t0 = typeof s.tag === 'number' ? s.tag : s.tag(0, 0);
    const mid = (i: number, j: number): [number, number] => [(s.us[i] + (i + 1 < nu ? s.us[i + 1] : s.us[0] + ((s.us[nu - 1] - s.us[0]) * nu) / (nu - 1))) / 2, (s.vs[j] + s.vs[j + 1]) / 2];
    const has = (i: number, j: number): boolean => {
      if (j >= nv - 1) return !!s.seam;
      if (j < 0) return false;
      if (s.wrap) i = (i + cu) % cu; else if (i < 0 || i >= cu) return false;
      return !s.keep || s.keep(...mid(i, j));
    };
    // a cell's corners, counter-clockwise seen from outside
    const corners = (i: number, j: number) => s.flip ? [at(i, j), at(i, j + 1), at(i + 1, j + 1), at(i + 1, j)] : [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
    // smooth normals over points that share a place (a closed band's seam, a pole)
    const key = (p: V) => p.map((x) => Math.round(x * 1e5)).join(','), first = new Map<string, number>(), same = P.map((p, n) => { const k = key(p); if (!first.has(k)) first.set(k, n); return first.get(k)!; });
    const N: V[] = P.map(() => [0, 0, 0]);
    const tris: number[] = [];
    for (let i = 0; i < cu; i++) for (let j = 0; j < nv - 1; j++) {
      if (!has(i, j)) continue;
      const [a, b, c, d] = corners(i, j);
      for (const [x, y, z] of [[a, b, c], [a, c, d]]) {
        const n = cross(sub(P[y], P[x]), sub(P[z], P[x]));
        if (Math.hypot(...n) < 1e-12) continue;
        tris.push(x, y, z);
        for (const q of [x, y, z]) { const m = N[same[q]]; m[0] += n[0]; m[1] += n[1]; m[2] += n[2]; }
      }
    }
    const thickAt = (q: number) => typeof s.thick === 'number' ? s.thick : s.thick(s.us[Math.floor(q / nv)], s.vs[q % nv]);
    const nOf = (q: number) => norm(N[same[q]]), under = (q: number): V => { const n = nOf(q), t = thickAt(q); return [P[q][0] - n[0] * t, P[q][1] - n[1] * t, P[q][2] - n[2] * t]; };
    const out = new Map<number, number>(), back = new Map<number, number>();
    const o = (q: number) => out.get(q) ?? (out.set(q, this.put(P[q], nOf(q), tagAt(Math.floor(q / nv), q % nv))), out.get(q)!);
    const b = (q: number) => back.get(q) ?? (back.set(q, this.put(under(q), nOf(q).map((x) => -x) as V, s.backTag ?? t0)), back.get(q)!);
    for (let t = 0; t < tris.length; t += 3) {
      this.idx.push(o(tris[t]), o(tris[t + 1]), o(tris[t + 2]));
      if (!s.noBack) this.idx.push(b(tris[t]), b(tris[t + 2]), b(tris[t + 1]));
    }
    if (s.thick === 0) return;
    // the edge wall: along every cell side with no cell beyond it
    for (let i = 0; i < cu; i++) for (let j = 0; j < nv - 1; j++) {
      if (!has(i, j)) continue;
      const c = corners(i, j), beyond = s.flip ? [has(i - 1, j), has(i, j + 1), has(i + 1, j), has(i, j - 1)] : [has(i, j - 1), has(i + 1, j), has(i, j + 1), has(i - 1, j)];
      for (let e = 0; e < 4; e++) {
        if (beyond[e]) continue;
        const p = c[e], q = c[(e + 1) % 4], pu = under(p), qu = under(q), n = cross(sub(P[p], P[q]), sub(pu, P[q]));
        if (Math.hypot(...n) < 1e-12) continue;
        const nn = norm(n), tg = typeof s.edgeTag === 'function' ? s.edgeTag(...mid(i, j)) : s.edgeTag ?? t0, v0 = this.put(P[q], nn, tg);
        this.put(P[p], nn, tg); this.put(pu, nn, tg); this.put(qu, nn, tg);
        this.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
      }
    }
  }

  /** A low dome (a rivet's head) at `c`, standing along `n`: radius `r`, height `h`. */
  stud(c: V, n: V, r: number, h: number, tag: number, around = 10): void {
    const z = norm(n), x = norm(cross(Math.abs(z[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0], z)), y = cross(z, x), v0 = this.n;
    for (const [cr, sh] of [[1, 0], [0.75, 0.66]]) for (let a = 0; a < around; a++) {
      const ca = Math.cos((a / around) * 2 * Math.PI), sa = Math.sin((a / around) * 2 * Math.PI);
      const d: V = [x[0] * ca + y[0] * sa, x[1] * ca + y[1] * sa, x[2] * ca + y[2] * sa];
      this.put([c[0] + d[0] * r * cr + z[0] * h * sh, c[1] + d[1] * r * cr + z[1] * h * sh, c[2] + d[2] * r * cr + z[2] * h * sh], norm([d[0] * cr + z[0] * sh, d[1] * cr + z[1] * sh, d[2] * cr + z[2] * sh]), tag);
    }
    const top = this.put([c[0] + z[0] * h, c[1] + z[1] * h, c[2] + z[2] * h], z, tag);
    for (let a = 0; a < around; a++) {
      const a1 = (a + 1) % around;
      this.idx.push(v0 + a, v0 + a1, v0 + around + a1, v0 + a, v0 + around + a1, v0 + around + a, v0 + around + a, v0 + around + a1, top);
    }
  }

  /** A stud on a surface: at f(u, v), standing along the surface's normal on the side that looks away from `from`. */
  studOn(f: (u: number, v: number) => V, u: number, v: number, from: V, r: number, h: number, tag: number, e = 1e-3): void {
    const c = f(u, v);
    let n = norm(cross(sub(f(u + e, v), f(u - e, v)), sub(f(u, v + e), f(u, v - e))));
    if (n[0] * (c[0] - from[0]) + n[1] * (c[1] - from[1]) + n[2] * (c[2] - from[2]) < 0) n = [-n[0], -n[1], -n[2]];
    this.stud(c, n, r, h, tag);
  }

  part(bone: number, step: number): SkinPart {
    const n = this.n, info = new Float32Array(n * 4), si = new Uint8Array(n * 4), sw = new Float32Array(n * 4);
    for (let v = 0; v < n; v++) { info[v * 4] = this.tag[v] * step; si[v * 4] = bone; sw[v * 4] = 1; }
    return part(new Float32Array(this.pos), Uint32Array.from(this.idx), info, si, sw, null, new Float32Array(this.nor));
  }
}

/** `n` + 1 even steps from `a` to `b`. */
export const steps = (a: number, b: number, n: number): number[] => Array.from({ length: n + 1 }, (_, i) => a + ((b - a) * i) / n);
