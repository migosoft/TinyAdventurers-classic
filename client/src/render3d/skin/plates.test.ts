import { describe, expect, it } from 'vitest';
import { Plates, steps } from './plates';
import type { V } from './sdf';

const flat = (u: number, v: number): V => [u, v, 0];
const zs = (p: Plates) => p.nor.filter((_, i) => i % 3 === 2);

describe('plates', () => {
  it('a sheet has an outer face, a back face under it and an edge wall round it', () => {
    const p = new Plates();
    p.sheet({ f: flat, us: [0, 1, 2], vs: [0, 1, 2], thick: 0.1, tag: 3, backTag: 1 });
    // 9 outer points, 9 back points, 8 border sides of 4 points each; 4 cells of 2 triangles on each face, 8 wall quads
    expect(p.n).toBe(9 + 9 + 8 * 4); expect(p.idx.length / 3).toBe(8 + 8 + 16);
    expect([1, -1, 0].map((z) => zs(p).filter((n) => n === z).length)).toEqual([9, 9, 32]);
    const part = p.part(2, 0.5);
    expect(Math.min(...part.position.filter((_, i) => i % 3 === 2))).toBeCloseTo(-0.1);
    expect([...new Set(part.info.filter((_, i) => i % 4 === 0))].sort()).toEqual([0.5, 1.5]);
    expect(part.skinIndex[0]).toBe(2);
    // every wall looks away from the sheet's middle
    for (let v = 0; v < p.n; v++) if (p.nor[v * 3 + 2] === 0) expect(p.nor[v * 3] * (p.pos[v * 3] - 1) + p.nor[v * 3 + 1] * (p.pos[v * 3 + 1] - 1)).toBeGreaterThan(0);
  });
  it('flip turns the outer face over; a hole gets a wall of its own; a closed band has walls at its two rims only', () => {
    const p = new Plates();
    p.sheet({ f: flat, us: [0, 1], vs: [0, 1], thick: 0, tag: 0, flip: true, noBack: true });
    expect(zs(p)).toEqual([-1, -1, -1, -1]);
    const holed = new Plates();
    holed.sheet({ f: flat, us: steps(0, 3, 3), vs: steps(0, 3, 3), thick: 0.1, tag: 0, noBack: true, keep: (u, v) => !(u > 1 && u < 2 && v > 1 && v < 2) });
    expect(holed.n).toBe(16 + (12 + 4) * 4);
    const band = new Plates();
    band.sheet({ f: (a, y): V => [Math.cos(a), y, -Math.sin(a)], us: steps(0, 2 * Math.PI, 8).slice(0, -1), vs: [0, 1], wrap: true, thick: 0.1, tag: 0, noBack: true });
    expect(band.n).toBe(16 + 16 * 4);
    // its outer face looks outward all the way round, the seam included
    for (let v = 0; v < 16; v++) expect(band.nor[v * 3] * band.pos[v * 3] + band.nor[v * 3 + 2] * band.pos[v * 3 + 2]).toBeGreaterThan(0.98);
  });
  it('a stud stands along its normal', () => {
    const p = new Plates();
    p.studOn(flat, 0.5, 0.5, [0.5, 0.5, -1], 0.1, 0.05, 2);
    expect(Math.max(...p.pos.filter((_, i) => i % 3 === 2))).toBeCloseTo(0.05);
    expect(p.n).toBe(21);
  });
});
