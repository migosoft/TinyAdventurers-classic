import { beforeAll, describe, expect, it } from 'vitest';
import { HUMAN_BONES } from '../human/skeleton';
import { encodeSkin } from '../skin/file';
import { B, BONES, FACE, GEAR_BASE, GEAR_SLOTS, RANGER_BUILD, RANGER_EXTRA, RIG, SKIN_PARTS, buildRangerSkin, type RangerSkin } from './body';

let s: RangerSkin;
beforeAll(() => { s = buildRangerSkin(0.05); });
const points = (k: keyof RangerSkin) => s[k].position.length / 3;

describe('the Ranger skin', () => {
  it('has the human 23, its own 25 and the 10 gear slots, parents first', () => {
    expect(BONES).toBe(23 + 25 + 10);
    expect(RIG.n).toBe(BONES);
    expect(GEAR_BASE).toBe(48);
    expect(RANGER_EXTRA.map((d) => d[0]).slice(25)).toEqual([...GEAR_SLOTS]);
    GEAR_SLOTS.forEach((n, i) => expect(B[n]).toBe(GEAR_BASE + i));
    expect(B.cape00).toBe(HUMAN_BONES.length);
    expect(B.cape43).toBe(B.cape00 + 19);
    expect([B.hair0, B.hair2, B.skirtF, B.skirtB]).toEqual([43, 45, 46, 47]);
    // the right half's bones are the left half's, mirrored
    for (let r = 0; r < 4; r++) for (const [l, m] of [[0, 4], [1, 3]]) {
      const a = RIG.bs.at.slice(B[`cape${l}${r}`] * 3, B[`cape${l}${r}`] * 3 + 3), b = RIG.bs.at.slice(B[`cape${m}${r}`] * 3, B[`cape${m}${r}`] * 3 + 3);
      expect([-b[0], b[1], b[2]]).toEqual(Array.from(a));
    }
    // the cape's shoulder column starts at the left shoulder joint, so a pose can turn it with the arm
    expect(Array.from(RIG.bs.at.slice(B.cape00 * 3, B.cape00 * 3 + 3))).toEqual(Array.from(RIG.bs.at.slice(B.upperArmL * 3, B.upperArmL * 3 + 3)));
  });

  it('has the six parts in order, then the two of the hood worn up', () => {
    expect(Object.keys(s)).toEqual([...SKIN_PARTS]);
    expect(SKIN_PARTS).toEqual(['body', 'head', 'hair', 'cloth', 'leather', 'cape', 'hairUp', 'hood']);
  });

  it('the hood covers the hair without its locks, and carries the ornament band only along its rim', () => {
    const top = (k: 'hairUp' | 'hood' | 'hair'): number => { let hi = -1e9; for (let v = 0; v < points(k); v++) hi = Math.max(hi, s[k].position[v * 3 + 1]); return hi; };
    const low = (k: 'hairUp' | 'hair'): number => { let lo = 1e9; for (let v = 0; v < points(k); v++) lo = Math.min(lo, s[k].position[v * 3 + 1]); return lo; };
    expect(top('hood')).toBeGreaterThan(top('hairUp'));
    expect(low('hairUp')).toBeGreaterThan(low('hair') + 0.2);
    const h = s.hood, band = RANGER_BUILD.hood.band;
    for (let v = 0; v < points('hood'); v++) {
      const off = h.uv![v * 2 + 1], orn = h.info[v * 4 + 1];
      expect(off).toBeGreaterThanOrEqual(0);
      if (off <= band[0]) expect(orn).toBe(1); else if (off >= band[1]) expect(orn).toBe(0);
    }
  });

  it('every point hangs on body or own bones, never a gear slot, with weights that add to 1', () => {
    for (const k of SKIN_PARTS) {
      const p = s[k], nv = points(k);
      expect(nv, k).toBeGreaterThan(0);
      for (let v = 0; v < nv; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) { sum += p.skinWeight[v * 4 + c]; if (p.skinWeight[v * 4 + c] > 0) expect(p.skinIndex[v * 4 + c], `${k} ${v}`).toBeLessThan(GEAR_BASE); }
        expect(sum, `${k} ${v}`).toBeCloseTo(1, 5);
      }
      expect(Math.max(...p.index), k).toBeLessThan(nv);
      expect(p.index.length % 3).toBe(0);
      expect(p.normal.length).toBe(nv * 3);
      expect(p.info.length).toBe(nv * 4);
      for (let v = 0; v < nv; v++) expect(Math.hypot(p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2]), `${k} ${v}`).toBeCloseTo(1, 3);
    }
  });

  it('stands on the floor and ends a little over the crown', () => {
    let lo = 1e9, hi = -1e9;
    for (const k of SKIN_PARTS) for (let v = 0; v < points(k); v++) { lo = Math.min(lo, s[k].position[v * 3 + 1]); hi = Math.max(hi, s[k].position[v * 3 + 1]); }
    expect(lo).toBeGreaterThan(-0.01);
    expect(lo).toBeLessThan(0.02);
    expect(hi).toBeLessThan(1.95);
    expect(hi).toBeGreaterThan(1.75);
  });

  it('has long ears: their tips lie outside the head\'s ball by at least 0.05, one on each side', () => {
    // a finer head than the other tests' (the ears are thin), and only the points above the jaw and out at the sides: the neck, which
    // the head part holds too, reaches further from the ball's centre than any ear
    const { headAt, headR } = RANGER_BUILD, far = [0, 0], head = buildRangerSkin(0.024).head;
    for (let v = 0; v < head.position.length / 3; v++) {
      const x = head.position[v * 3], y = head.position[v * 3 + 1];
      if (y < headAt[1] - 0.03 || Math.abs(x) < headR * 0.7) continue;
      far[x > 0 ? 0 : 1] = Math.max(far[x > 0 ? 0 : 1], Math.hypot(x - headAt[0], y - headAt[1], head.position[v * 3 + 2] - headAt[2]));
    }
    for (const d of far) expect(d).toBeGreaterThan(headR + 0.05);
  }, 30000);

  it('tags the materials in info.x, the ornaments in info.y and runs info.z along the parts', () => {
    const tags = (k: keyof RangerSkin) => new Set(Array.from({ length: points(k) }, (_, v) => Math.round(s[k].info[v * 4] / RANGER_BUILD.tag)));
    // trousers, sleeves, gloves: no bare skin but the head's
    expect(tags('body')).toEqual(new Set([1, 2, 3]));
    expect(tags('cloth')).toEqual(new Set([0, 1]));
    expect(tags('leather')).toEqual(new Set([0, 1, 2, 3, 4]));
    for (const k of ['head', 'hair', 'cape'] as const) expect(tags(k)).toEqual(new Set([0]));
    for (const k of SKIN_PARTS) for (let i = 0; i < s[k].info.length; i++) { expect(s[k].info[i]).toBeGreaterThanOrEqual(0); expect(s[k].info[i]).toBeLessThanOrEqual(2); }
    // boots are leather low down, ornaments are on the leather and the cape's edge, none on the skin
    const { leather, cape, body } = s;
    for (let v = 0; v < points('leather'); v++) if (leather.position[v * 3 + 1] < 0.15) expect(leather.info[v * 4]).toBeCloseTo(3 * RANGER_BUILD.tag, 5);
    expect(leather.info.some((x, i) => i % 4 === 1 && x > 0.9)).toBe(true);
    expect(cape.info.some((x, i) => i % 4 === 1 && x > 0.9)).toBe(true);
    expect(body.info.every((x, i) => i % 4 !== 1 || x === 0)).toBe(true);
    // the cape runs from the cowl (0) down to its hem (1): the lower a point, the further along
    let top = 0, low = 0, nt = 0, nl = 0;
    for (let v = 0; v < points('cape'); v++) { if (cape.position[v * 3 + 1] > 1.3) { top += cape.info[v * 4 + 2]; nt++; } else if (cape.position[v * 3 + 1] < 0.8) { low += cape.info[v * 4 + 2]; nl++; } }
    expect(top / nt).toBeLessThan(0.35);
    expect(low / nl).toBeGreaterThan(0.6);
  });

  it('gives the cloth, the cape and the hood a uv and no other part', () => {
    for (const k of SKIN_PARTS) expect(s[k].uv === null, k).toBe(k !== 'cloth' && k !== 'cape' && k !== 'hood');
    for (const k of ['cloth', 'cape', 'hood'] as const) {
      expect(s[k].uv!.length).toBe(points(k) * 2);
      for (const x of s[k].uv!) { expect(x).toBeGreaterThanOrEqual(-0.2); expect(x).toBeLessThanOrEqual(1.2); }
    }
  });

  it('hangs the cape on its twenty bones and the chest, the skirt on its two bones, the thighs and the hips, the hair on its three', () => {
    const used = (k: keyof RangerSkin) => { const u = new Set<number>(); for (let i = 0; i < s[k].skinIndex.length; i++) if (s[k].skinWeight[i] > 0) u.add(s[k].skinIndex[i]); return u; };
    const cape = used('cape');
    for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) expect(cape.has(B[`cape${c}${r}`]), `cape${c}${r}`).toBe(true);
    expect([...cape].every((b) => b === B.chest || (b >= B.cape00 && b <= B.cape43))).toBe(true);
    const cloth = used('cloth');
    for (const n of ['skirtF', 'skirtB', 'thighL', 'thighR', 'hips', 'chest']) expect(cloth.has(B[n]), n).toBe(true);
    const hair = used('hair');
    for (const n of ['head', 'hair0', 'hair1', 'hair2']) expect(hair.has(B[n]), n).toBe(true);
    const body = used('body');
    for (const n of ['fingersL', 'fingersR', 'upperArmL', 'foreArmR', 'thighL', 'shinR']) expect(body.has(B[n]), n).toBe(true);
    const leather = used('leather');
    for (const n of ['footL', 'toeR', 'handL', 'foreArmR', 'hips', 'spine', 'chest']) expect(leather.has(B[n]), n).toBe(true);
  });

  it('the cape is a full one, as much on the right as on the left and open in front; the brooch left of the middle, the cape bones in the cloth', () => {
    const { cape } = s;
    let left = 0, front = 0;
    for (let v = 0; v < points('cape'); v++) { if (cape.position[v * 3] > 0) left++; if (Math.abs(cape.position[v * 3]) < 0.03 && cape.position[v * 3 + 2] > 0) front++; }
    expect(left / points('cape')).toBeGreaterThan(0.45);
    expect(left / points('cape')).toBeLessThan(0.55);
    expect(front).toBe(0);
    expect(FACE.brooch[0]).toBeGreaterThan(0.02);
    expect(FACE.eyeL[0]).toBe(-FACE.eyeR[0]);
    for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) {
      if ((c === 0 || c === 4) && r === 0) continue;
      const at = RIG.bs.at.slice(B[`cape${c}${r}`] * 3, B[`cape${c}${r}`] * 3 + 3);
      let near = 1e9;
      for (let v = 0; v < points('cape'); v++) near = Math.min(near, Math.hypot(cape.position[v * 3] - at[0], cape.position[v * 3 + 1] - at[1], cape.position[v * 3 + 2] - at[2]));
      expect(near, `cape${c}${r}`).toBeLessThan(0.08);
    }
  });

  it.skipIf(!process.env.SLOW)('the fine build is under 2 MB', () => {
    expect(encodeSkin(buildRangerSkin()).byteLength).toBeLessThan(2e6);
  }, 120000);
});
