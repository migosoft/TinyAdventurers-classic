import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { HUMAN_BONES } from '../human/skeleton';
import { mergeBlend } from '../skin/blendPart';
import { decodeSkin, encodeSkin } from '../skin/file';
import { B, BONES, FACE, GEAR_BASE, GEAR_SLOTS, RANGER_EXTRA, RANGER_PROPS, RANGER_TAG, RIG, SKIN_PARTS, buildRangerSkin, type RangerSkin } from './body';
import { testRangerSkin } from './skins.testutil';

const ASSETS = new URL('../../../assets-src/ranger/', import.meta.url);
let s: RangerSkin;
beforeAll(() => { s = testRangerSkin(); });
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

  it('the rest skeleton Blender builds on (rig.json) is this skeleton', () => {
    const rig = JSON.parse(readFileSync(new URL('rig.json', ASSETS), 'utf8')) as { bones: { name: string; head: number[] }[] };
    expect(rig.bones.map((b) => b.name)).toEqual(Object.keys(B).sort((a, b) => B[a] - B[b]));
    rig.bones.forEach((b, i) => b.head.forEach((x, c) => expect(x, b.name).toBeCloseTo(RIG.bs.at[i * 3 + c], 9)));
  });

  it('has the ten parts in order; a part missing from the file, or a vertex group that is no bone, throws', () => {
    expect(Object.keys(s)).toEqual([...SKIN_PARTS]);
    expect(SKIN_PARTS).toEqual(['body', 'head', 'hair', 'hairUp', 'hood', 'hoodDown', 'cloth', 'leather', 'mantle', 'cloak']);
    expect(() => buildRangerSkin({ version: 1, parts: {} })).toThrow(/not in the file/);
    const file = (n: string) => JSON.parse(readFileSync(new URL(`${n}.json`, ASSETS), 'utf8'));
    const bad = file('body');
    bad.parts.body.bones[0] = 'noSuchBone';
    expect(() => buildRangerSkin(mergeBlend([bad, file('clothes')]))).toThrow(/unknown bone/);
  });

  it('the hood worn up covers the hair without its locks; the lowered one lies on the shoulders', () => {
    const range = (k: keyof RangerSkin): [number, number] => { let lo = 1e9, hi = -1e9; for (let v = 0; v < points(k); v++) { lo = Math.min(lo, s[k].position[v * 3 + 1]); hi = Math.max(hi, s[k].position[v * 3 + 1]); } return [lo, hi]; };
    expect(range('hood')[1]).toBeGreaterThan(range('hairUp')[1]);
    expect(range('hairUp')[0]).toBeGreaterThan(range('hair')[0]);
    expect(range('hoodDown')[1]).toBeLessThan(range('hood')[1] - 0.2);
    expect(range('hoodDown')[0]).toBeLessThan(range('hood')[0]);
  });

  it('every point hangs on body or own bones, never a gear slot, with weights that add to 1', () => {
    for (const k of SKIN_PARTS) {
      const p = s[k], nv = points(k);
      expect(nv, k).toBeGreaterThan(0);
      for (let v = 0; v < nv; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) { sum += p.skinWeight[v * 4 + c]; if (p.skinWeight[v * 4 + c] > 0) expect(p.skinIndex[v * 4 + c], `${k} ${v}`).toBeLessThan(GEAR_BASE); }
        expect(sum, `${k} ${v}`).toBeCloseTo(1, 4);
      }
      expect(Math.max(...p.index), k).toBeLessThan(nv);
      expect(p.index.length % 3).toBe(0);
      expect(p.normal.length).toBe(nv * 3);
      expect(p.info.length).toBe(nv * 4);
      for (let v = 0; v < nv; v++) expect(Math.hypot(p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2]), `${k} ${v}`).toBeCloseTo(1, 3);
    }
  });

  it('stands on the floor and ends at the crown', () => {
    let lo = 1e9, hi = -1e9;
    for (const k of SKIN_PARTS) for (let v = 0; v < points(k); v++) { lo = Math.min(lo, s[k].position[v * 3 + 1]); hi = Math.max(hi, s[k].position[v * 3 + 1]); }
    expect(lo).toBeGreaterThan(-0.01);
    expect(lo).toBeLessThan(0.02);
    expect(hi).toBeGreaterThan(RANGER_PROPS.crown - 0.03);
    expect(hi).toBeLessThan(RANGER_PROPS.crown + 0.03);
  });

  it('has long ears: their tips lie outside a ball round the skull by at least 0.035, one on each side', () => {
    // the ball: a little wider than the skull; only the points above the jaw and out at the sides count (the neck, which the head part
    // holds too, reaches further from the ball's centre than any ear)
    const at = [0, 1.69, 0], R = 0.105, far = [0, 0], head = s.head;
    for (let v = 0; v < points('head'); v++) {
      const x = head.position[v * 3], y = head.position[v * 3 + 1];
      if (y < at[1] - 0.03 || Math.abs(x) < R * 0.7) continue;
      far[x > 0 ? 0 : 1] = Math.max(far[x > 0 ? 0 : 1], Math.hypot(x - at[0], y - at[1], head.position[v * 3 + 2] - at[2]));
    }
    for (const d of far) expect(d).toBeGreaterThan(R + 0.035);
  });

  it('FACE.eyeL, eyeR and mouth lie within 0.01 of the head\'s irises and lips', () => {
    const centre = (id: number, side: number): number[] => {
      const a = [0, 0, 0]; let n = 0;
      for (let v = 0; v < points('head'); v++) if (Math.round(s.head.info[v * 4] / RANGER_TAG) === id && (side === 0 || Math.sign(s.head.position[v * 3]) === side)) { for (let i = 0; i < 3; i++) a[i] += s.head.position[v * 3 + i]; n++; }
      expect(n, `material ${id}`).toBeGreaterThan(0);
      return a.map((x) => x / n);
    };
    const near = (a: number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    expect(near(centre(3, 1), FACE.eyeL)).toBeLessThan(0.01);
    expect(near(centre(3, -1), FACE.eyeR)).toBeLessThan(0.01);
    expect(near(centre(1, 0), FACE.mouth)).toBeLessThan(0.01);
    expect(FACE.eyeL[0]).toBe(-FACE.eyeR[0]);
  });

  it('info.x is a material id times RANGER_TAG, and the parts carry the ids the contract names (body.ts)', () => {
    const ids = (k: keyof RangerSkin) => [...new Set(Array.from({ length: points(k) }, (_, v) => Math.round(s[k].info[v * 4] / RANGER_TAG)))].sort((a, b) => a - b);
    for (const k of SKIN_PARTS) for (let v = 0; v < points(k); v++) expect(Math.abs(s[k].info[v * 4] / RANGER_TAG - Math.round(s[k].info[v * 4] / RANGER_TAG)), `${k} ${v}`).toBeLessThan(0.02);
    expect(ids('body')).toEqual([0, 6, 10]);          // skin, dark cloth, dark leather (the boots' shafts)
    expect(ids('head')).toEqual([0, 1, 2, 3, 4, 11, 16]);   // skin, lip, eye white, iris, brows and lashes, gold, earring
    expect(ids('hair')).toEqual([4]); expect(ids('hairUp')).toEqual([4]);
    expect(ids('cloth')).toEqual([5, 6]);
    expect(ids('leather')).toEqual([9, 10, 11, 13, 14, 15]);
    expect(ids('mantle')).toEqual([11, 12, 14, 15]);
    for (const k of ['cloak', 'hood', 'hoodDown'] as const) expect(ids(k), k).toEqual([7, 8]);
    for (const k of SKIN_PARTS) for (let v = 0; v < points(k); v++) for (const c of [1, 3]) { expect(s[k].info[v * 4 + c], `${k} ${v}`).toBeGreaterThanOrEqual(0); expect(s[k].info[v * 4 + c], `${k} ${v}`).toBeLessThanOrEqual(1.0001); }
    // the file keeps every id (they run to 16 times RANGER_TAG, which a byte of x127 would cut off)
    const back = decodeSkin(encodeSkin(s, 7), SKIN_PARTS) as RangerSkin;
    for (const k of SKIN_PARTS) for (let v = 0; v < points(k); v++) expect(Math.abs(back[k].info[v * 4] - s[k].info[v * 4]), `${k} ${v}`).toBeLessThan(1 / 127);
  });

  it('the ornament mask (info.y) is on the cloth and the leather, none on the skin', () => {
    const mask = (k: keyof RangerSkin) => s[k].info.some((x, i) => i % 4 === 1 && x > 0.9);
    expect(mask('cloth')).toBe(true); expect(mask('leather')).toBe(true);
    expect(s.body.info.every((x, i) => i % 4 !== 1 || x === 0)).toBe(true);
  });

  it('gives every part but the body and the hair a uv', () => {
    for (const k of SKIN_PARTS) expect(s[k].uv === null, k).toBe(k === 'body' || k === 'hair' || k === 'hairUp');
    for (const k of SKIN_PARTS) if (s[k].uv) expect(s[k].uv!.length, k).toBe(points(k) * 2);
  });

  it('hangs each part on the bones the poses move: the hoods on the head, the neck and the chest, the cloak on its twenty bones and the chest, the skirt on its two bones, the thighs and the hips, the hair on the head', () => {
    const used = (k: keyof RangerSkin) => { const u = new Set<number>(); for (let i = 0; i < s[k].skinIndex.length; i++) if (s[k].skinWeight[i] > 0) u.add(s[k].skinIndex[i]); return u; };
    const only = (k: keyof RangerSkin, names: string[]) => expect([...used(k)].every((b) => names.some((n) => B[n] === b)), k).toBe(true);
    const cloak = used('cloak');
    for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) expect(cloak.has(B[`cape${c}${r}`]), `cape${c}${r}`).toBe(true);
    only('cloak', ['chest', ...Array.from({ length: 20 }, (_, i) => `cape${Math.floor(i / 4)}${i % 4}`)]);
    only('hood', ['head', 'neck']); only('hoodDown', ['neck', 'chest']); only('hair', ['head']); only('hairUp', ['head']);
    const cloth = used('cloth');
    for (const n of ['skirtF', 'skirtB', 'thighL', 'thighR', 'hips', 'chest']) expect(cloth.has(B[n]), n).toBe(true);
    const body = used('body');
    for (const n of ['fingersL', 'fingersR', 'upperArmL', 'foreArmR', 'thighL', 'shinR']) expect(body.has(B[n]), n).toBe(true);
    const leather = used('leather');
    for (const n of ['footL', 'foreArmR', 'hips', 'spine', 'chest']) expect(leather.has(B[n]), n).toBe(true);
    const mantle = used('mantle');
    for (const n of ['chest', 'collarL', 'collarR', 'upperArmL', 'upperArmR']) expect(mantle.has(B[n]), n).toBe(true);
  });

  it('the cloak is a full one, as much on the right as on the left and open in front; its bones lie in the cloth', () => {
    const { cloak } = s;
    let left = 0, front = 0;
    for (let v = 0; v < points('cloak'); v++) { if (cloak.position[v * 3] > 0) left++; if (Math.abs(cloak.position[v * 3]) < 0.03 && cloak.position[v * 3 + 2] > 0) front++; }
    expect(left / points('cloak')).toBeGreaterThan(0.45);
    expect(left / points('cloak')).toBeLessThan(0.55);
    expect(front).toBe(0);
    for (let c = 0; c < 5; c++) for (let r = 0; r < 4; r++) {
      if ((c === 0 || c === 4) && r === 0) continue;
      const at = RIG.bs.at.slice(B[`cape${c}${r}`] * 3, B[`cape${c}${r}`] * 3 + 3);
      let near = 1e9;
      for (let v = 0; v < points('cloak'); v++) near = Math.min(near, Math.hypot(cloak.position[v * 3] - at[0], cloak.position[v * 3 + 1] - at[1], cloak.position[v * 3 + 2] - at[2]));
      expect(near, `cape${c}${r}`).toBeLessThan(0.08);
    }
  });

  it('the game\'s skin stays small', () => {
    expect(encodeSkin(s).byteLength).toBeLessThan(2e6);
  });
});
