import { beforeAll, describe, expect, it } from 'vitest';
import { encodeSkin } from '../skin/file';
import { GEAR_SLOTS } from './slots';
import { BOW, GEAR_BUILD, GEAR_MAT, bowBones, buildGearSkin, type GearSkin } from './shapes';
import { GEAR_PARTS, type GearPart } from './table';

let s: GearSkin;
beforeAll(() => { s = buildGearSkin(); });
const points = (k: GearPart) => s[k].position.length / 3;
/** The parts of #493 that have no shape yet (Task 5 of that issue builds them): empty until then. */
const EMPTY: GearPart[] = ['knightSword', 'goldenSword', 'rustySword', 'scabbard', 'kiteShield'];
const SHAPED = GEAR_PARTS.filter((k) => !EMPTY.includes(k));
const SLOT = Object.fromEntries(GEAR_SLOTS.map((k, i) => [k, i])) as Record<(typeof GEAR_SLOTS)[number], number>;
/** The extent of a part along an axis: [least, most]. */
function span(k: GearPart, axis: number, only: (v: number) => boolean = () => true): [number, number] {
  let lo = 1e9, hi = -1e9;
  for (let v = 0; v < points(k); v++) if (only(v)) { lo = Math.min(lo, s[k].position[v * 3 + axis]); hi = Math.max(hi, s[k].position[v * 3 + axis]); }
  return [lo, hi];
}
const mat = (k: GearPart, v: number) => Math.round(s[k].info[v * 4] / GEAR_BUILD.tag);
/** A point through a slot's matrix (16 floats, by columns). */
const through = (m: Float32Array, slot: number, p: readonly number[]): number[] => {
  const o = slot * 16;
  return [0, 1, 2].map((r) => m[o + r] * p[0] + m[o + 4 + r] * p[1] + m[o + 8 + r] * p[2] + m[o + 12 + r]);
};
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the gear skin', () => {
  it('has every part in order, the five of #493 still empty', () => {
    expect(Object.keys(s)).toEqual([...GEAR_PARTS]);
    for (const k of EMPTY) expect([points(k), s[k].index.length], k).toEqual([0, 0]);
  });

  it('every point hangs on its part\'s own slots, with weights that add to 1', () => {
    const slots: Partial<Record<GearPart, number[]>> = {
      bow: [SLOT.bowGrip, SLOT.bowUp, SLOT.bowLow], longbow: [SLOT.bowGrip, SLOT.bowUp, SLOT.bowLow], string: [SLOT.stringUp, SLOT.stringLow], arrow: [SLOT.arrow],
      quiver: [SLOT.quiver], rapier: [SLOT.blade], knife: [SLOT.blade], rapierSheath: [SLOT.sheath], knifeSheath: [SLOT.sheath],
    };
    for (const k of SHAPED) {
      const p = s[k], nv = points(k), used = new Set<number>();
      expect(nv, k).toBeGreaterThan(0);
      for (let v = 0; v < nv; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) {
          expect(p.skinIndex[v * 4 + c], `${k} ${v}`).toBeLessThan(GEAR_SLOTS.length);
          sum += p.skinWeight[v * 4 + c];
          if (p.skinWeight[v * 4 + c] > 0) used.add(p.skinIndex[v * 4 + c]);
        }
        expect(sum, `${k} ${v}`).toBeCloseTo(1, 5);
        expect(Math.hypot(p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2]), `${k} ${v}`).toBeCloseTo(1, 3);
      }
      expect([...used].sort(), k).toEqual([...slots[k]!].sort());
      expect(Math.max(...p.index), k).toBeLessThan(nv);
      expect(p.index.length % 3, k).toBe(0);
      expect(p.uv!.length, k).toBe(nv * 2);
      expect([...p.position, ...p.uv!, ...p.info].every(Number.isFinite), k).toBe(true);
    }
  });

  it('every part is wound one way and faces outward', () => {
    for (const k of SHAPED) {
      const p = s[k], edges = new Map<number, number>(), nv = points(k);
      let vol = 0;
      for (let t = 0; t < p.index.length; t += 3) {
        const [a, b, c] = [p.index[t], p.index[t + 1], p.index[t + 2]].map((v) => [p.position[v * 3], p.position[v * 3 + 1], p.position[v * 3 + 2]]);
        vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
        // no two triangles walk an edge the same way
        for (let e = 0; e < 3; e++) { const i = p.index[t + e], j = p.index[t + ((e + 1) % 3)]; edges.set(i * nv + j, (edges.get(i * nv + j) ?? 0) + 1); }
      }
      expect(vol, k).toBeGreaterThan(0);
      expect([...edges.values()].every((n) => n === 1), k).toBe(true);
    }
  });

  it('the sizes: the bow about 1.15 tip to tip, the longbow about 1.5, the arrow about 0.75, the blades 0.85 and 0.28', () => {
    const len = (k: GearPart, axis: number) => { const [lo, hi] = span(k, axis); return hi - lo; };
    expect(len('bow', 1)).toBeGreaterThan(1.1); expect(len('bow', 1)).toBeLessThan(1.25);
    expect(len('longbow', 1)).toBeGreaterThan(1.45); expect(len('longbow', 1)).toBeLessThan(1.6);
    expect(len('arrow', 2)).toBeGreaterThan(0.72); expect(len('arrow', 2)).toBeLessThan(0.8);
    expect(span('arrow', 2)[1]).toBeCloseTo(GEAR_BUILD.arrow.length, 3);
    const steel = (k: GearPart) => span(k, 1, (v) => mat(k, v) === GEAR_MAT.steel);
    expect(steel('rapier')[1] - GEAR_BUILD.rapier.from).toBeCloseTo(0.855, 2);
    expect(steel('knife')[1] - GEAR_BUILD.knife.from).toBeCloseTo(0.28, 2);
    // a sheath holds its blade: it starts at its mouth, just over the guard, and ends past the point
    for (const [blade, sheath] of [['rapier', 'rapierSheath'], ['knife', 'knifeSheath']] as const) {
      expect(span(sheath, 1)[0]).toBeCloseTo(GEAR_BUILD[blade].mouth, 3);
      expect(span(sheath, 1)[1]).toBeGreaterThan(steel(blade)[1]);
      expect(GEAR_BUILD[blade].mouth).toBeGreaterThanOrEqual(GEAR_BUILD[blade].from);
    }
    // a hand (0.2 long) closes round each grip: no thicker than 0.05 at the origin
    for (const k of ['bow', 'longbow', 'rapier', 'knife'] as const) {
      const near = (v: number) => Math.abs(s[k].position[v * 3 + 1]) < 0.03 && Math.hypot(s[k].position[v * 3], s[k].position[v * 3 + 2]) < 0.04;
      for (const axis of [0, 2]) { const [lo, hi] = span(k, axis, near); expect(hi - lo, k).toBeLessThan(0.05); expect(hi - lo, k).toBeGreaterThan(0.02); }
    }
  });

  it('thin things are bold enough for game size: the string at least 0.012 thick, limbs, shaft and blade more', () => {
    expect(GEAR_BUILD.stringR * 2).toBeGreaterThanOrEqual(0.012);
    const [lo, hi] = span('string', 0);
    expect(hi - lo).toBeGreaterThanOrEqual(0.012);
    expect(GEAR_BUILD.arrow.r * 2).toBeGreaterThanOrEqual(0.014);
    // the limbs half way out, seen from the side (z) and from the front (x)
    for (const k of ['bow', 'longbow'] as const) {
      const band = (v: number) => Math.abs(s[k].position[v * 3 + 1] - 0.3) < 0.02;
      expect(span(k, 0, band)[1] - span(k, 0, band)[0], k).toBeGreaterThan(0.03);
      expect(span(k, 2, band)[1] - span(k, 2, band)[0], k).toBeGreaterThan(0.02);
    }
    const mid = (v: number) => Math.abs(s.rapier.position[v * 3 + 1] - 0.5) < 0.2 && mat('rapier', v) === GEAR_MAT.steel;
    expect(span('rapier', 2, mid)[1] - span('rapier', 2, mid)[0]).toBeGreaterThan(0.02);
  });

  it('a material is a whole number that survives the file\'s bytes; a triangle never mixes two', () => {
    const top = Math.max(...Object.values(GEAR_MAT));
    expect(top * GEAR_BUILD.tag).toBeLessThanOrEqual(2);
    expect(Math.round(GEAR_BUILD.tag * 127)).toBeGreaterThanOrEqual(8);
    for (const k of SHAPED) {
      const p = s[k];
      for (let v = 0; v < points(k); v++) expect(Math.abs(p.info[v * 4] / GEAR_BUILD.tag - mat(k, v)), `${k} ${v}`).toBeLessThan(1e-4);
      for (let t = 0; t < p.index.length; t += 3) expect(new Set([0, 1, 2].map((e) => mat(k, p.index[t + e]))).size, `${k} ${t}`).toBe(1);
    }
    const mats = (k: GearPart) => [...new Set(Array.from({ length: points(k) }, (_, v) => mat(k, v)))].sort((a, b) => a - b);
    expect(mats('bow')).toEqual([GEAR_MAT.wood, GEAR_MAT.wrap, GEAR_MAT.horn]);
    expect(mats('longbow')).toEqual([GEAR_MAT.yew, GEAR_MAT.wrap, GEAR_MAT.horn]);
    expect(mats('string')).toEqual([GEAR_MAT.string]);
    expect(mats('arrow')).toEqual([GEAR_MAT.horn, GEAR_MAT.steel, GEAR_MAT.feather, GEAR_MAT.shaft]);
    expect(mats('quiver')).toEqual([GEAR_MAT.band, GEAR_MAT.horn, GEAR_MAT.leather, GEAR_MAT.feather, GEAR_MAT.shaft]);
  });

  it('only the bow is carved; the longbow is plain', () => {
    const carved = (k: GearPart) => Array.from({ length: points(k) }, (_, v) => v).filter((v) => mat(k, v) <= GEAR_MAT.yew && s[k].info[v * 4 + 1] > 0.9).length;
    expect(carved('bow')).toBeGreaterThan(100);
    expect(carved('longbow')).toBe(0);
  });

  it('a bow\'s riser rides on the grip and its limbs bend more and more toward their tips', () => {
    for (const k of ['bow', 'longbow'] as const) {
      const p = s[k], W = BOW[k];
      let tip = -1, best = 1e9;
      for (let v = 0; v < points(k); v++) {
        const y = p.position[v * 3 + 1], w: number[] = [0, 0, 0];
        for (let c = 0; c < 4; c++) w[p.skinIndex[v * 4 + c]] += p.skinWeight[v * 4 + c];
        if (Math.abs(y) <= W.root) expect(w[SLOT.bowGrip], `${k} ${v}`).toBeCloseTo(1, 5);
        expect(w[y > 0 ? SLOT.bowLow : SLOT.bowUp], `${k} ${v}`).toBe(0);
        if (Math.abs(y) >= W.tipUp[1]) expect(w[SLOT.bowGrip], `${k} ${v}`).toBeCloseTo(0, 5);
        const d = dist([p.position[v * 3], y, p.position[v * 3 + 2]], W.tipUp);
        if (d < best) { best = d; tip = v; }
      }
      // the string's end lies in the limb's tip
      expect(best, k).toBeLessThan(0.02);
      expect(p.skinWeight[tip * 4], k).toBeCloseTo(1, 5);
      expect(p.skinIndex[tip * 4], k).toBe(SLOT.bowUp);
      // the tips are mirrored, the nock point lies on the line between them, level with the arrow rest
      expect(W.tipLow).toEqual([W.tipUp[0], -W.tipUp[1], W.tipUp[2]]);
      expect(W.nock[2]).toBe(W.tipUp[2]);
      expect(W.nock[1]).toBe(W.rest[1]);
    }
  });

  it('the string\'s two halves hang on their own bones and meet at the nock joint', () => {
    const p = s.string, H = GEAR_BUILD.stringHalf;
    expect(span('string', 1)).toEqual([-H, H]);
    for (let v = 0; v < points('string'); v++) {
      const y = p.position[v * 3 + 1], w: number[] = Array(9).fill(0);
      for (let c = 0; c < 4; c++) w[p.skinIndex[v * 4 + c]] += p.skinWeight[v * 4 + c];
      if (y > 0) expect(w[SLOT.stringUp]).toBeCloseTo(1, 5);
      if (y < 0) expect(w[SLOT.stringLow]).toBeCloseTo(1, 5);
      if (y === 0) expect(w[SLOT.stringUp]).toBeCloseTo(0.5, 5);
    }
  });

  it('a coarser cell gives fewer points; the game\'s skin stays small', () => {
    const coarse = buildGearSkin(0.05);
    const count = (g: GearSkin) => GEAR_PARTS.reduce((n, k) => n + g[k].position.length / 3, 0);
    expect(count(coarse)).toBeLessThan(count(s) * 0.7);
    expect(count(s)).toBeLessThan(11000);
    expect(encodeSkin(s).byteLength).toBeLessThan(500_000);
  });
});

describe('a bow\'s bones', () => {
  const m = new Float32Array(GEAR_SLOTS.length * 16), H = GEAR_BUILD.stringHalf;

  it('at rest the limbs stay where they are and the string runs straight from tip to tip through the nock', () => {
    for (const k of ['bow', 'longbow'] as const) {
      const W = BOW[k];
      bowBones(k, 0, m);
      for (const slot of [SLOT.bowGrip, SLOT.bowUp, SLOT.bowLow]) expect(dist(through(m, slot, [0.3, 0.4, -0.2]), [0.3, 0.4, -0.2]), k).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.stringUp, [0, H, 0]), W.tipUp), k).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.stringLow, [0, -H, 0]), W.tipLow), k).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.stringUp, [0, 0, 0]), W.nock), k).toBeLessThan(1e-6);
      // the arrow: its nock on the string, its shaft through the rest, pointing at the target (+z)
      expect(dist(through(m, SLOT.arrow, [0, 0, 0]), W.nock), k).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.arrow, [0, 0, dist(W.nock, W.rest)]), W.rest), k).toBeLessThan(1e-6);
    }
  });

  it('drawn, the string is a V from the turned tips through the nock point, as thick as before, and the limbs come back', () => {
    for (const k of ['bow', 'longbow'] as const) for (const d of [0.25, 0.5, 1]) {
      const W = BOW[k], id = `${k} ${d}`;
      bowBones(k, d, m);
      const nock = [W.nock[0], W.nock[1], W.nock[2] - W.draw * d];
      // both halves start at the nock point, which is the up half's translation
      expect(dist(through(m, SLOT.stringUp, [0, 0, 0]), nock), id).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.stringLow, [0, 0, 0]), nock), id).toBeLessThan(1e-6);
      expect([m[SLOT.stringUp * 16 + 12], m[SLOT.stringUp * 16 + 13], m[SLOT.stringUp * 16 + 14]].map((x, i) => x - nock[i]).every((x) => Math.abs(x) < 1e-6), id).toBe(true);
      // and end glued to the limbs' tips
      const up = through(m, SLOT.bowUp, W.tipUp), low = through(m, SLOT.bowLow, W.tipLow);
      expect(dist(through(m, SLOT.stringUp, [0, H, 0]), up), id).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.stringLow, [0, -H, 0]), low), id).toBeLessThan(1e-6);
      // the tips come toward the archer and toward each other; a limb's hinge does not move; nothing leaves the bow's plane
      expect(up[2], id).toBeLessThan(W.tipUp[2]); expect(low[2], id).toBeLessThan(W.tipLow[2]);
      expect(up[1], id).toBeLessThan(W.tipUp[1]); expect(low[1], id).toBeGreaterThan(W.tipLow[1]);
      expect(dist(through(m, SLOT.bowUp, W.hingeUp), W.hingeUp), id).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.bowLow, W.hingeLow), W.hingeLow), id).toBeLessThan(1e-6);
      expect(up[0], id).toBe(0);
      // the string keeps its thickness (across it nothing is stretched); its length grows by under a quarter (see `BOW`)
      for (const slot of [SLOT.stringUp, SLOT.stringLow]) {
        const o = through(m, slot, [0, 0, 0]);
        expect(dist(through(m, slot, [0.01, 0, 0]), o), id).toBeCloseTo(0.01, 6);
        expect(dist(through(m, slot, [0, 0, 0.01]), o), id).toBeCloseTo(0.01, 6);
      }
      const rest = dist(W.tipUp, W.nock) + dist(W.tipLow, W.nock), now = dist(up, nock) + dist(low, nock);
      expect(now / rest, id).toBeGreaterThan(0.9); expect(now / rest, id).toBeLessThan(1.25);
      // the arrow stays on the string and on the rest; a turn only, so it keeps its length
      expect(dist(through(m, SLOT.arrow, [0, 0, 0]), nock), id).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.arrow, [0, 0, dist(nock, W.rest)]), W.rest), id).toBeLessThan(1e-6);
      expect(dist(through(m, SLOT.arrow, [0, 0.1, 0]), nock), id).toBeCloseTo(0.1, 6);
      expect(dist(through(m, SLOT.arrow, [0.1, 0, 0]), nock), id).toBeCloseTo(0.1, 6);
    }
    // a full draw leaves the head just in front of the bow
    bowBones('bow', 1, m);
    const head = through(m, SLOT.arrow, [0, 0, GEAR_BUILD.arrow.length]);
    expect(head[2]).toBeGreaterThan(0.02); expect(head[2]).toBeLessThan(0.12);
  });

  it('writes at an offset and nothing else', () => {
    const big = new Float32Array(16 + GEAR_SLOTS.length * 16 + 16).fill(7);
    bowBones('bow', 0.5, big, 16);
    bowBones('bow', 0.5, m);
    expect(Array.from(big.slice(16, 16 + 6 * 16))).toEqual(Array.from(m.slice(0, 6 * 16)));
    expect(Array.from(big.slice(0, 16)).every((x) => x === 7)).toBe(true);
    expect(Array.from(big.slice(16 + 6 * 16)).every((x) => x === 7)).toBe(true);
  });
});
