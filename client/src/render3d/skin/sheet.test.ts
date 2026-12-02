import { describe, expect, it } from 'vitest';
import { Buf, type SkinPart } from './mesh';
import { ball, skin, type V } from './sdf';
import { hang, join, shell } from './sheet';
import { fieldOf, trued, uncovered } from './tidy';

/** A flat sheet in the x-y plane: u to +x, v down. */
function flat(nu = 4, nv = 3): SkinPart {
  const b = new Buf();
  shell(b, nu, nv, (u, v) => ({ p: [u, -v, 0], w: [[2, 1 - v], [5, v]] }), (u, v, outer) => [u, v, 0, outer ? 1 : 0], 0.1);
  return b.part();
}

describe('cloth sheets', () => {
  it('a shell is closed, faces outward and carries uv, tags and weights', () => {
    const p = flat(), n = p.position.length / 3;
    expect(n).toBe(2 * 5 * 4);
    // closed: every edge is used once in each direction
    const edges = new Map<string, number>();
    for (let t = 0; t < p.index.length; t += 3) for (let a = 0; a < 3; a++) { const k = `${p.index[t + a]}>${p.index[t + ((a + 1) % 3)]}`; edges.set(k, (edges.get(k) ?? 0) + 1); }
    for (const [k, c] of edges) { expect(c, k).toBe(1); expect(edges.get(k.split('>').reverse().join('>')), k).toBe(1); }
    // outward: the volume its triangles enclose is the sheet's, positive
    let vol = 0;
    for (let t = 0; t < p.index.length; t += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => Array.from(p.position.slice(p.index[t + k] * 3, p.index[t + k] * 3 + 3)));
      vol += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6;
    }
    expect(vol).toBeCloseTo(0.1, 5);
    // the outer face (info.w 1) is the one v x u points to: (0, -1, 0) x (1, 0, 0) = +z
    for (let v = 0; v < n; v++) expect(p.position[v * 3 + 2]).toBeCloseTo(p.info[v * 4 + 3] ? 0.05 : -0.05, 6);
    expect(Array.from(p.uv!.slice(0, 4))).toEqual([0, 0, 0.25, 0]);
    expect(p.info[4 * (n - 1)]).toBe(1);
    expect(Array.from(p.skinIndex.slice(0, 4))).toEqual([2, 5, 0, 0]);
    expect(p.skinWeight[(n - 1) * 4]).toBe(1);
    expect(p.skinIndex[(n - 1) * 4]).toBe(5);
  });

  it('a strand hangs in steps of its length and stays off what is under it', () => {
    const solid = (x: number, y: number, z: number) => Math.hypot(x, y, z) - 1;
    const pts = hang([0.05, 1.02, 0], 60, 0.05, () => [0.2, -1, 0], solid, 0.02);
    expect(pts.length).toBe(61);
    for (let i = 1; i < pts.length; i++) {
      expect(solid(...pts[i]), `${i}`).toBeGreaterThan(0.015);
      const d = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]);
      expect(d, `${i}`).toBeGreaterThan(0.03); expect(d, `${i}`).toBeLessThan(0.07);
    }
    // round the ball and down past it
    expect(pts[60][1]).toBeLessThan(-1);
    expect(pts[60][0]).toBeGreaterThan(0.9);
  });

  it('joins parts in order and refuses a mix of uv and none', () => {
    const a = flat(2, 2), b = flat(3, 1), j = join([a, b]), na = a.position.length / 3;
    expect(j.position.length).toBe(a.position.length + b.position.length);
    expect(Array.from(j.index.slice(a.index.length))).toEqual(Array.from(b.index, (i) => i + na));
    expect(j.uv!.slice(na * 2)).toEqual(b.uv);
    expect(j.skinIndex.slice(na * 4)).toEqual(b.skinIndex);
    expect(() => join([a, { ...b, uv: null }])).toThrow();
  });
});

describe('tidying a meshed skin', () => {
  const prims = [ball([0, 0, 0], [0.3, 0.3, 0.3], 1, [0, 0, 0, 0])], lo: V = [-0.4, -0.4, -0.4], hi: V = [0.4, 0.4, 0.4];

  it('puts the points onto the surface and gives them its normals', () => {
    const sk = skin(prims, lo, hi, 0.05), n = sk.position.length / 3;
    const off = () => { let m = 0; for (let v = 0; v < n; v++) m = Math.max(m, Math.abs(Math.hypot(sk.position[v * 3], sk.position[v * 3 + 1], sk.position[v * 3 + 2]) - 0.3)); return m; };
    const before = off(), nor = trued(sk, prims, 0.05);
    expect(before).toBeGreaterThan(0.002);
    expect(off()).toBeLessThan(0.0005);
    for (let v = 0; v < n; v++) for (let a = 0; a < 3; a++) expect(nor[v * 3 + a]).toBeCloseTo(sk.position[v * 3 + a] / 0.3, 2);
  });

  it('takes out what another part hides and keeps the rest whole', () => {
    const sk = skin(prims, lo, hi, 0.05);
    const p: SkinPart = { position: sk.position, normal: trued(sk, prims, 0.05), info: sk.info, uv: null, skinIndex: Uint8Array.from(sk.skinIndex), skinWeight: sk.skinWeight, index: sk.index };
    // a cover over the upper half
    const q = uncovered(p, (_x, y) => -y, 0.02), n = q.position.length / 3;
    expect(n).toBeLessThan(p.position.length / 3 * 0.7);
    expect(n).toBeGreaterThan(p.position.length / 3 * 0.3);
    expect(Math.max(...q.index)).toBe(n - 1);
    for (let v = 0; v < n; v++) expect(q.position[v * 3 + 1]).toBeLessThan(0.1);
    expect(q.skinIndex.length).toBe(n * 4);
    expect(q.normal.length).toBe(n * 3);
    // nothing under a cover far away: every triangle and point stays
    const all = uncovered(p, fieldOf([ball([2, 0, 0], [0.1, 0.1, 0.1], 0, [0, 0, 0, 0])]), 0.01);
    expect(all.index.length).toBe(p.index.length);
    expect(all.position.length).toBe(p.position.length);
  });
});
