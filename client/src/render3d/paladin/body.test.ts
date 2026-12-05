import { readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { HUMAN_BONES } from '../human/skeleton';
import { encodeSkin } from '../skin/file';
import { B, BONES, CLOTH_MAT, FACE, GEAR_BASE, GEAR_SLOTS, MAIL_MAT, PALADIN_BUILD, PALADIN_EXTRA, PALADIN_PROPS, PALADIN_TOP, PALADIN_UNIT, RIG, SKIN_PARTS, buildPaladinSkin, type BlendFile, type PaladinSkin } from './body';
import { HELM_MAT, PLATE_MAT, RUNE_BANDS } from './plates';

const ASSETS = new URL('../../../assets-src/paladin/', import.meta.url);
let file: BlendFile, s: PaladinSkin;
beforeAll(() => { file = JSON.parse(readFileSync(new URL('body.json', ASSETS), 'utf8')); s = buildPaladinSkin(file); });
const points = (k: keyof PaladinSkin) => s[k].position.length / 3;
const at = (k: keyof PaladinSkin, v: number, c: number) => s[k].position[v * 3 + c];
const range = (k: keyof PaladinSkin, c: number, only: (v: number) => boolean = () => true): [number, number] => {
  let lo = 1e9, hi = -1e9;
  for (let v = 0; v < points(k); v++) if (only(v)) { lo = Math.min(lo, at(k, v, c)); hi = Math.max(hi, at(k, v, c)); }
  return [lo, hi];
};
const tag = (k: keyof PaladinSkin, v: number) => s[k].info[v * 4] / PALADIN_BUILD.tag;

describe('the Paladin skin', () => {
  it('has the human 23, 8 plate bones, 36 cloth bones and the 10 gear slots, parents first', () => {
    expect(BONES).toBe(77);
    expect(RIG.n).toBe(BONES);
    expect(GEAR_BASE).toBe(67);
    expect(PALADIN_EXTRA.map((d) => d[0]).slice(44)).toEqual([...GEAR_SLOTS]);
    GEAR_SLOTS.forEach((n, i) => expect(B[n]).toBe(GEAR_BASE + i));
    expect(B.pauldronL).toBe(HUMAN_BONES.length);
    expect([B.tassetR, B.tabard00, B.tabard12, B.rear00, B.rear53, B.plume00, B.plume21]).toEqual([30, 31, 36, 37, 60, 61, 66]);
    expect(PALADIN_TOP).toBe(18);
    expect(PALADIN_UNIT * PALADIN_PROPS.crown).toBeCloseTo(18);
    // the right side's bones are the left side's, mirrored
    for (const [l, r] of [['pauldronL', 'pauldronR'], ['elbowL', 'elbowR'], ['kneeL', 'kneeR'], ['tassetL', 'tassetR'], ['tabard01', 'tabard11'], ['rear03', 'rear53'], ['rear13', 'rear43'], ['rear23', 'rear33'], ['plume01', 'plume21']]) {
      const a = RIG.bs.at.slice(B[l] * 3, B[l] * 3 + 3), b = RIG.bs.at.slice(B[r] * 3, B[r] * 3 + 3);
      expect([-b[0], b[1], b[2]]).toEqual(Array.from(a));
    }
    // the elbow and knee guards pivot on their joints
    expect(Array.from(RIG.bs.at.slice(B.elbowL * 3, B.elbowL * 3 + 3))).toEqual(Array.from(RIG.bs.at.slice(B.foreArmL * 3, B.foreArmL * 3 + 3)));
    expect(Array.from(RIG.bs.at.slice(B.kneeR * 3, B.kneeR * 3 + 3))).toEqual(Array.from(RIG.bs.at.slice(B.shinR * 3, B.shinR * 3 + 3)));
  });

  it('the rest skeleton Blender builds on (rig.json) is this skeleton', () => {
    const rig = JSON.parse(readFileSync(new URL('rig.json', ASSETS), 'utf8')) as { bones: { name: string; head: number[] }[] };
    expect(rig.bones.map((b) => b.name)).toEqual(Object.keys(B).sort((a, b) => B[a] - B[b]));
    rig.bones.forEach((b, i) => b.head.forEach((x, c) => expect(x, b.name).toBeCloseTo(RIG.bs.at[i * 3 + c], 9)));
  });

  it('has the seven parts in order', () => {
    expect(Object.keys(s)).toEqual([...SKIN_PARTS]);
    expect(SKIN_PARTS).toEqual(['mail', 'plate', 'cloth', 'helm', 'plume', 'head', 'hair']);
  });

  it('every point hangs on body or own bones, never a gear slot, with weights that add to 1', () => {
    for (const k of SKIN_PARTS) {
      const p = s[k], nv = points(k);
      expect(nv, k).toBeGreaterThan(0);
      for (let v = 0; v < nv; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) { sum += p.skinWeight[v * 4 + c]; if (p.skinWeight[v * 4 + c] > 0) expect(p.skinIndex[v * 4 + c], `${k} ${v}`).toBeLessThan(GEAR_BASE); }
        expect(sum, `${k} ${v}`).toBeCloseTo(1, 4);
        expect(Math.hypot(p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2]), `${k} ${v}`).toBeCloseTo(1, 3);
      }
      expect(p.index.reduce((m, i) => Math.max(m, i), 0), k).toBeLessThan(nv);
      expect(p.index.length % 3).toBe(0);
      expect(p.info.length).toBe(nv * 4);
      expect(p.uv !== null, k).toBe(k === 'cloth' || k === 'plume');
    }
  });

  it('every plate and helm point is rigid: one bone with weight 1; every plate bone carries a plate', () => {
    const used = new Set<number>();
    for (const k of ['plate', 'helm'] as const) for (let v = 0; v < points(k); v++) {
      expect(s[k].skinWeight[v * 4], `${k} ${v}`).toBe(1);
      for (let c = 1; c < 4; c++) expect(s[k].skinWeight[v * 4 + c]).toBe(0);
      if (k === 'plate') used.add(s[k].skinIndex[v * 4]); else expect(s[k].skinIndex[v * 4]).toBe(B.head);
    }
    const want = ['chest', 'spine', 'hips', 'pauldronL', 'pauldronR', 'elbowL', 'elbowR', 'kneeL', 'kneeR', 'tassetL', 'tassetR',
      'foreArmL', 'foreArmR', 'handL', 'handR', 'fingersL', 'fingersR', 'thighL', 'thighR', 'shinL', 'shinR', 'footL', 'footR', 'toeL', 'toeR'];
    expect([...used].sort((a, b) => a - b)).toEqual(want.map((n) => B[n]).sort((a, b) => a - b));
  });

  it('the cloth and the plume hang on all their chain bones', () => {
    const used = new Set<number>();
    for (const k of ['cloth', 'plume'] as const) for (let i = 0; i < s[k].skinWeight.length; i++) if (s[k].skinWeight[i] > 0) used.add(s[k].skinIndex[i]);
    for (let b = B.tabard00; b <= B.plume21; b++) expect(used.has(b), `bone ${b}`).toBe(true);
    for (let v = 0; v < points('plume'); v++) for (let c = 0; c < 4; c++) if (s.plume.skinWeight[v * 4 + c] > 0) expect(s.plume.skinIndex[v * 4 + c]).toBeGreaterThanOrEqual(B.plume00);
  });

  it('stands on the floor and under the crown; only the plume rises above it', () => {
    for (const k of SKIN_PARTS) expect(range(k, 1)[0], k).toBeGreaterThanOrEqual(-0.01);
    for (const k of ['mail', 'plate', 'head', 'helm'] as const) expect(range(k, 1)[1], k).toBeLessThanOrEqual(1.82);
    expect(range('plume', 1)[1]).toBeGreaterThan(1.85);
    expect(range('hair', 1)[1]).toBeLessThanOrEqual(1.82);
    // the figure's left and right halves are the same height and nearly the same width: only shoulders and knees differ
    expect(range('plate', 0)[0]).toBeCloseTo(-range('plate', 0)[1], 2);
  });

  it('the shoulders are asymmetric: the left pauldron large, the right small; the left knee guard the larger', () => {
    const on = (bone: string) => (v: number) => s.plate.skinIndex[v * 4] === B[bone];
    const size = (bone: string, c: number) => { const [lo, hi] = range('plate', c, on(bone)); return hi - lo; };
    expect(size('pauldronL', 0)).toBeGreaterThanOrEqual(PALADIN_BUILD.pauldronRatio * size('pauldronR', 0));
    expect(size('pauldronL', 1)).toBeGreaterThanOrEqual(PALADIN_BUILD.pauldronRatio * size('pauldronR', 1));
    expect(size('kneeL', 1)).toBeGreaterThan(1.1 * size('kneeR', 1));
  });

  it('no skin shows under the helmet: helm and plate enclose every head point', () => {
    // the hull's reach by height (0.01) and by angle round the head's axis (16 sectors); a head point must lie inside the reach of its own or a neighbouring height
    const A = 16, cell = (y: number, x: number, z: number) => [Math.floor(y / 0.01), Math.floor(((Math.atan2(x, z + 0.012) / (2 * Math.PI) + 1) % 1) * A) % A];
    const reach = new Map<number, number>();
    for (const k of ['helm', 'plate'] as const) for (let v = 0; v < points(k); v++) {
      const x = at(k, v, 0), y = at(k, v, 1), z = at(k, v, 2);
      if (y < 1.45 || Math.abs(x) > 0.2) continue;
      const [h, a] = cell(y, x, z), key = h * A + a;
      reach.set(key, Math.max(reach.get(key) ?? 0, Math.hypot(x, z + 0.012)));
    }
    let checked = 0;
    for (let v = 0; v < points('head'); v++) {
      const x = at('head', v, 0), y = at('head', v, 1), z = at('head', v, 2), [h, a] = cell(y, x, z);
      if (y < 1.5) continue;   // deep in the gorget
      const most = Math.max(...[-1, 0, 1].map((d) => reach.get((h + d) * A + a) ?? 0));
      expect(Math.hypot(x, z + 0.012), `head point ${v} at ${[x, y, z].map((n) => n.toFixed(3))}`).toBeLessThan(most);
      checked++;
    }
    expect(checked).toBeGreaterThan(points('head') * 0.8);
    // and the helmet is the head's: wider, deeper and taller than it
    for (const c of [0, 2]) { expect(range('helm', c)[0]).toBeLessThan(range('head', c)[0]); expect(range('helm', c)[1]).toBeGreaterThan(range('head', c)[1]); }
    expect(range('helm', 1)[1]).toBeGreaterThan(range('head', 1)[1]);
  });

  it('carries the material tags, and rune bands on the named plates only', () => {
    // whole numbers, but the plate's gold a half beside the rivets'
    const tags = (k: keyof PaladinSkin) => { const t = new Set<number>(); for (let v = 0; v < points(k); v++) { expect(Number.isInteger(Math.round(tag(k, v) * 2e4) / 1e4), `${k} ${v}`).toBe(true); t.add(Math.round(tag(k, v) * 2) / 2); } return [...t].sort(); };
    expect(tags('mail')).toEqual(Object.values(MAIL_MAT));
    expect(tags('plate')).toEqual(Object.values(PLATE_MAT));
    expect(tags('helm')).toEqual([HELM_MAT.steel, HELM_MAT.dark, HELM_MAT.rivet, HELM_MAT.slit]);
    expect(tags('cloth')).toEqual(Object.values(CLOTH_MAT));
    for (const k of ['plume', 'head', 'hair'] as const) expect(tags(k)).toEqual([0]);
    const banded = new Set<number>(), p = s.plate;
    for (let v = 0; v < points('plate'); v++) {
      const [y, z, w] = [p.info[v * 4 + 1], p.info[v * 4 + 2], p.info[v * 4 + 3]];
      expect(y === 0 || y === 1).toBe(true);
      expect(z).toBeGreaterThanOrEqual(0); expect(z).toBeLessThanOrEqual(1); expect(w).toBeGreaterThanOrEqual(-1e-6); expect(w).toBeLessThanOrEqual(1 + 1e-6);
      if (y === 1) { banded.add(p.skinIndex[v * 4]); expect(tag('plate', v)).toBeCloseTo(PLATE_MAT.steel); }
    }
    expect([...banded].sort((a, b) => a - b)).toEqual([...new Set(RUNE_BANDS.map(([, bone]) => B[bone]))].sort((a, b) => a - b));
    // the sun: gold points on the chest's front, in its middle, between the rune band and the gorget's point, rigid on the chest, off every band
    const sun = Array.from({ length: points('plate') }, (_, v) => v).filter((v) => Math.abs(tag('plate', v) - PLATE_MAT.gold) < 0.01);
    expect(sun.length).toBeGreaterThan(300);
    for (const v of sun) {
      const [x, y, z] = [p.position[v * 3], p.position[v * 3 + 1], p.position[v * 3 + 2]];
      expect(Math.abs(x), `${v}`).toBeLessThan(0.09); expect(y, `${v}`).toBeGreaterThan(1.253); expect(y, `${v}`).toBeLessThan(1.43); expect(z, `${v}`).toBeGreaterThan(0.1);
      expect(p.skinIndex[v * 4]).toBe(B.chest); expect(p.skinWeight[v * 4]).toBe(1); expect(p.info[v * 4 + 1]).toBe(0);
    }
    for (const k of ['mail', 'helm', 'head', 'hair'] as const) for (let v = 0; v < points(k); v++) expect(s[k].info[v * 4 + 1]).toBe(0);
    // hair: z 0 on the cap (w 0.5) and above 0 to 1 along a lock, w 0 to 1 across it; some locks hang over the forehead, none into the brows
    let cap = 0, tips = 0, fringe = 0;
    for (let v = 0; v < points('hair'); v++) {
      const z = s.hair.info[v * 4 + 2], w = s.hair.info[v * 4 + 3];
      expect(z).toBeGreaterThanOrEqual(0); expect(z).toBeLessThanOrEqual(1); expect(w).toBeGreaterThanOrEqual(0); expect(w).toBeLessThanOrEqual(1);
      if (z === 0) { cap++; expect(w).toBe(0.5); }
      if (z === 1) { tips++; if (at('hair', v, 2) > 0.05 && Math.abs(at('hair', v, 0)) < 0.05 && at('hair', v, 1) < 1.73) { fringe++; expect(at('hair', v, 1)).toBeGreaterThan(FACE.eyeL[1] + 0.015); } }
    }
    expect(cap).toBeGreaterThan(500); expect(tips).toBeGreaterThan(80); expect(fringe).toBeGreaterThanOrEqual(3);
    // cloth and plume: z runs down the cloth as uv's v, w tells the outer face from the lining
    for (const k of ['cloth', 'plume'] as const) for (let v = 0; v < points(k); v++) {
      expect(s[k].info[v * 4 + 2]).toBeCloseTo(s[k].uv![v * 2 + 1], 4);
      expect([0, 1]).toContain(s[k].info[v * 4 + 3]);
    }
  });

  it('the cloth hangs where the look puts it: the tabard to the knee in front, the rear panels to the lower calf behind', () => {
    const is = (t: number) => (v: number) => Math.round(tag('cloth', v)) === t;
    const tab = is(CLOTH_MAT.tabard), rear = is(CLOTH_MAT.rear), knee = PALADIN_PROPS.ankle + PALADIN_PROPS.shin;
    expect(range('cloth', 1, tab)[0]).toBeGreaterThan(knee - 0.03); expect(range('cloth', 1, tab)[0]).toBeLessThan(knee + 0.08);
    expect(range('cloth', 2, tab)[0]).toBeGreaterThan(0.08);
    expect(range('cloth', 1, rear)[0]).toBeGreaterThan(0.12); expect(range('cloth', 1, rear)[0]).toBeLessThan(0.3);
    expect(range('cloth', 1, rear)[1]).toBeGreaterThan(1.03);
  });

  it('the face points lie on the shapes', () => {
    const near = (k: keyof PaladinSkin, p: readonly number[]) => { let d = 1e9; for (let v = 0; v < points(k); v++) d = Math.min(d, Math.hypot(at(k, v, 0) - p[0], at(k, v, 1) - p[1], at(k, v, 2) - p[2])); return d; };
    expect(near('head', FACE.eyeL)).toBeLessThan(0.004);
    expect(near('head', FACE.eyeR)).toBeLessThan(0.004);
    expect(near('head', FACE.mouth)).toBeLessThan(0.004);
    expect(near('helm', FACE.slit)).toBeLessThan(0.012);
    expect(FACE.slit[2]).toBeGreaterThan(range('head', 2)[1]);
  });

  it('fits the file: under 3 MB', () => {
    expect(encodeSkin(s, 1).byteLength).toBeLessThan(3e6);
  });
});
