import { describe, expect, it } from 'vitest';
import type { SkinPart } from './mesh';
import { ball, skin, type V } from './sdf';
import { fieldOf, trued, uncovered } from './tidy';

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
