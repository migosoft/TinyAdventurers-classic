import { beforeAll, describe, expect, it } from 'vitest';
import { decodeSkin, encodeSkin } from '../skin/file';
import type { Skin, SkinPart } from '../skin/mesh';
import { B, BONES, BONE_DEFS, HARD_TAG, HORN_BLADE, NECK_N, PARTS, TAIL_N, TRUNK_N, boneDefs, buildDragonSkin, hardOf, restPoints } from './body';
import { LOOKS, type DragonKind } from './look';

const KINDS: DragonKind[] = ['red', 'white', 'gold'];
// coarse: a toe is two cells thick
const CELL = 0.06;
const skins = {} as Record<DragonKind, Skin>;
// three builds of about a second each; the limit is for a loaded machine
beforeAll(() => { for (const k of KINDS) skins[k] = buildDragonSkin(LOOKS[k], CELL); }, 60_000);

/** The bone a point hangs on most. */
const lead = (p: SkinPart, v: number): number => {
  let best = 0;
  for (let c = 1; c < 4; c++) if (p.skinWeight[v * 4 + c] > p.skinWeight[v * 4 + best]) best = c;
  return p.skinIndex[v * 4 + best];
};
const dist = (a: readonly number[], b: readonly number[]) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);

describe('the dragon skin', () => {
  it('one skeleton for the three kinds, within 128 bones, every parent before its child', () => {
    expect(BONES).toBeLessThanOrEqual(128);
    expect(BONES).toBe(BONE_DEFS.length);
    const by = new Map(BONE_DEFS.map((d, i) => [d[0], i]));
    expect(by.size).toBe(BONES);
    BONE_DEFS.forEach((d, i) => { if (d[1] === null) expect(i).toBe(0); else expect(by.get(d[1])!, d[0]).toBeLessThan(i); });
    expect(BONE_DEFS[0][0]).toBe('hips');
    for (const n of ['trunk2', 'shoulders', 'neck7', 'skull', 'jaw', 'tail15', 'bladeL', 'toesFR', 'ankleL', 'toesHR', 'wing2L', 'wf3bR', 'eyeL', 'eyeR']) expect(B[n], n).toBeGreaterThan(0);
    expect(TRUNK_N).toBe(3);
    // the kinds share names, order and parents; only the places differ (each kind's proportions)
    for (const k of KINDS) expect(boneDefs(LOOKS[k]).map((d) => [d[0], d[1]]), k).toEqual(BONE_DEFS.map((d) => [d[0], d[1]]));
    // the shared table holds no places: a kind's places come only from boneDefs(look)
    for (const d of BONE_DEFS) expect(d.length).toBe(2);
    // and each call hands out its own copies: changing one changes nothing later
    const first = boneDefs(LOOKS.white), kept = first.map((d) => [...d[2]]);
    for (const d of first) { d[2][0] += 5; d[2][1] = -1; d[2][2] *= 2; }
    expect(boneDefs(LOOKS.white).map((d) => d[2])).toEqual(kept);
  });

  it('rest points come per kind: the chest on the trunk, eye, nostril and mouth with the kind\'s own skull', () => {
    const at = (k: DragonKind) => new Map(boneDefs(LOOKS[k]).map((d) => [d[0], d[2]]));
    for (const k of KINDS) {
      const p = restPoints(LOOKS[k]), b = at(k), skull = b.get('skull')!;
      // the chest's point lies in the middle plane, under the spine between trunk2 and the shoulders, above the floor
      expect(p.chest[0]).toBe(0);
      expect(p.chest[2]).toBeGreaterThan(b.get('trunk2')![2]);
      expect(p.chest[2]).toBeLessThanOrEqual(b.get('shoulders')![2] + 1e-9);
      expect(p.chest[1]).toBeLessThan(b.get('trunk2')![1]);
      expect(p.chest[1]).toBeGreaterThan(0.5);
      expect(p.chest).toEqual(restPoints(LOOKS.red).chest);
      // the head's points sit on the head: in front of the skull's joint, within the head's length of it; the eye is the eye bone's place
      for (const q of [p.eye, p.nostril, p.mouth]) { expect(q[2]).toBeGreaterThan(skull[2]); expect(dist(q, skull)).toBeLessThan(1.3); }
      expect(p.eye).toEqual(b.get('eyeL'));
      expect(p.mouth[0]).toBe(0);
      expect(p.mouth[1]).toBeLessThan(p.nostril[1]);
      expect(p.mouth[2]).toBeGreaterThan(b.get('jaw')![2]);
    }
    // white's neck is shorter: its skull, and with it eye and mouth, are elsewhere than red's, by the same step
    const red = restPoints(LOOKS.red), white = restPoints(LOOKS.white), rs = at('red').get('skull')!, ws = at('white').get('skull')!;
    expect(dist(rs, ws)).toBeGreaterThan(0.1);
    for (const n of ['eye', 'mouth', 'nostril'] as const) for (let c = 0; c < 3; c++) expect(white[n][c] - red[n][c]).toBeCloseTo(ws[c] - rs[c], 9);
  });

  // (a loop over every point of three skins: slow on a loaded machine, so it has the heavy tests' time)
  it('every point hangs on at most four bones whose weights sum to 1', { timeout: 60_000 }, () => {
    for (const k of KINDS) for (const [name, p] of Object.entries(skins[k])) {
      const nv = p.position.length / 3;
      expect(nv, `${k} ${name}`).toBeGreaterThan(0);
      for (let v = 0; v < nv; v++) {
        let sum = 0;
        for (let c = 0; c < 4; c++) { sum += p.skinWeight[v * 4 + c]; expect(p.skinIndex[v * 4 + c]).toBeLessThan(BONES); }
        if (Math.abs(sum - 1) > 1e-5) throw new Error(`${k} ${name} ${v}: weights sum to ${sum}`);
      }
      expect(p.index.reduce((m, i) => Math.max(m, i), 0), name).toBeLessThan(nv);
      expect(p.normal.length).toBe(p.position.length);
      expect(p.info.length).toBe(nv * 4);
      for (let i = 0; i < p.info.length; i++) if (!(p.info[i] >= 0 && p.info[i] <= 1)) throw new Error(`${k} ${name}: info ${p.info[i]}`);
    }
  });

  it('is the same bytes every time, for each kind', () => {
    // a copy of the look is a look the builder has not seen, so joints and spine are worked out anew too, not only the mesh
    const bytes = (k: DragonKind) => Buffer.from(encodeSkin(buildDragonSkin({ ...LOOKS[k] }, 0.1)));
    for (const k of KINDS) expect(bytes(k).equals(bytes(k)), k).toBe(true);
  }, 60_000);

  it("the tail has 16 joints and the neck 8, each stretch between 0.5 and 2 times its neighbour's length", () => {
    expect(TAIL_N).toBe(16);
    expect(NECK_N).toBe(8);
    for (const k of KINDS) {
      const at = new Map(boneDefs(LOOKS[k]).map((d) => [d[0], d[2]]));
      const chains = [
        ['hips', ...Array.from({ length: TAIL_N }, (_, i) => `tail${i}`)],
        ['shoulders', ...Array.from({ length: NECK_N }, (_, i) => `neck${i}`), 'skull'],
      ];
      for (const names of chains) {
        for (const n of names) expect(at.has(n), n).toBe(true);
        const len = names.slice(1).map((n, i) => dist(at.get(n)!, at.get(names[i])!));
        for (let i = 1; i < len.length; i++) {
          expect(len[i] / len[i - 1], `${k} ${names[i + 1]}`).toBeGreaterThan(0.5);
          expect(len[i] / len[i - 1], `${k} ${names[i + 1]}`).toBeLessThan(2);
        }
      }
    }
  });

  it('the feet stand on the floor: the lowest point of each foot is within 0.02 of y = 0, nothing but claws and toes below 0.05', () => {
    for (const k of KINDS) {
      const { body, hard, wing } = skins[k];
      for (const foot of ['FL', 'FR', 'HL', 'HR']) {
        const own = new Set([B[`foot${foot}`], B[`toes${foot}`]]);
        let low = 1e9;
        for (const p of [body, hard]) for (let v = 0; v < p.position.length / 3; v++) if (own.has(lead(p, v))) low = Math.min(low, p.position[v * 3 + 1]);
        expect(Math.abs(low), `${k} ${foot}`).toBeLessThan(0.02);
      }
      const toes = new Set(['FL', 'FR', 'HL', 'HR'].map((f) => B[`toes${f}`]));
      for (const p of [body, hard, wing]) for (let v = 0; v < p.position.length / 3; v++) {
        if (p.position[v * 3 + 1] < 0.05 && !toes.has(lead(p, v))) throw new Error(`${k}: a point of ${BONE_DEFS[lead(p, v)][0]} at y ${p.position[v * 3 + 1]}`);
      }
    }
  });

  it("the red dragon's main horns are blades with a notched point; the others' are round (#484)", () => {
    const main = (k: DragonKind) => hardOf(LOOKS[k]).filter((h) => h.name === 'main');
    for (const h of main('red')) {
      const n = h.rad.length, cut = n - 1 - HORN_BLADE.point + 1;
      // broad in the waves' plane, thin across it, along the whole blade
      for (let i = 0; i < n - 1; i++) expect(h.rad[i][0], `ring ${i}`).toBeGreaterThan(h.rad[i][1]);
      // the notch: narrower than the rings before and after it
      expect(h.rad[cut][0]).toBeLessThan(h.rad[cut - 1][0] * 0.7);
      expect(h.rad[cut][0]).toBeLessThan(h.rad[cut + 1][0]);
    }
    for (const k of ['white', 'gold'] as const) for (const h of main(k)) for (const r of h.rad) expect(r[0]).toBe(r[1]);
  });

  it("kinds differ as the table says: white has one spine row and gold three horn pairs; the white body is not scaled (its size is the figure's unit)", () => {
    const thorns = (k: DragonKind) => hardOf(LOOKS[k]).filter((h) => h.kind === 'thorn');
    const pairs = (k: DragonKind) => new Set(hardOf(LOOKS[k]).filter((h) => h.kind === 'horn' && ['main', 'cheek', 'third'].includes(h.name)).map((h) => h.name));
    expect(thorns('red').some((t) => Math.abs(t.root[0]) > 0.05)).toBe(true);
    for (const k of ['white', 'gold'] as const) expect(thorns(k).every((t) => Math.abs(t.root[0]) < 1e-9), k).toBe(true);
    expect(thorns('white').length).toBeGreaterThan(10);
    expect([...pairs('gold')].sort()).toEqual(['cheek', 'main', 'third']);
    expect([...pairs('red')].sort()).toEqual(['cheek', 'main']);
    expect([...pairs('white')].sort()).toEqual(['cheek', 'main']);
    // only gold's spines and white's cheek horns are joined by skin
    const webs = (k: DragonKind) => { const uv = skins[k].wing.uv!; let n = 0; for (let v = 0; v < uv.length / 2; v++) if (uv[v * 2] > 5.001) n++; return n; };
    expect(webs('red')).toBe(0);
    expect(webs('white')).toBeGreaterThan(0);
    expect(webs('gold')).toBeGreaterThan(webs('white'));
    // the trunk and the legs are the red one's: the same places, whatever the size
    const red = new Map(boneDefs(LOOKS.red).map((d) => [d[0], d[2]])), white = new Map(boneDefs(LOOKS.white).map((d) => [d[0], d[2]]));
    for (const n of ['hips', 'trunk0', 'trunk1', 'trunk2', 'shoulders', 'upperFL', 'toesFR', 'thighL', 'toesHR']) expect(white.get(n), n).toEqual(red.get(n));
    // and its neck is shorter, its tail a little shorter
    const run = (m: Map<string, readonly number[]>, names: string[]) => names.slice(1).reduce((s, n, i) => s + dist(m.get(n)!, m.get(names[i])!), 0);
    const neck = ['shoulders', ...Array.from({ length: NECK_N }, (_, i) => `neck${i}`), 'skull'];
    expect(run(white, neck)).toBeLessThan(run(red, neck) * 0.95);
    expect(run(white, neck)).toBeGreaterThan(run(red, neck) * 0.8);
  });

  it('teeth only in the front half of the mouth; thorns lean backward (their tips lie behind their roots)', () => {
    for (const k of KINDS) {
      const hard = hardOf(LOOKS[k]), at = new Map(boneDefs(LOOKS[k]).map((d) => [d[0], d[2]]));
      const body = skins[k].body;
      let nose = -1e9;
      for (let v = 0; v < body.position.length / 3; v++) if (lead(body, v) === B.skull || lead(body, v) === B.jaw) nose = Math.max(nose, body.position[v * 3 + 2]);
      const hinge = at.get('jaw')![2], middle = (hinge + nose) / 2;
      const teeth = hard.filter((h) => h.kind === 'tooth');
      expect(teeth.length).toBeGreaterThan(8);
      for (const t of teeth) { expect(t.root[2], k).toBeGreaterThan(middle); expect(t.root[2], k).toBeLessThan(nose); expect(['skull', 'jaw']).toContain(t.bone); }
      // over the trunk and the tail's first half the spine runs back to front, so behind is toward -z (the tail's tip curls up)
      const back = hard.filter((h) => h.kind === 'thorn' && /^(hips|trunk\d|tail\d)$/.test(h.bone));
      expect(back.length).toBeGreaterThan(8);
      for (const t of back) {
        expect(t.tip[2], `${k} ${t.bone}`).toBeLessThan(t.root[2]);
        // and by its hook, not only by the little every thorn is set back: measured against the spine there (the stretch its bone
        // carries, toward the head), the tip lies back by more than a fifth of the thorn's length (a thorn without hook: a tenth)
        const tail = /^tail(\d+)$/.exec(t.bone), a = at.get(tail ? `tail${Number(tail[1]) + 1}` : t.bone)!, b = at.get(tail ? t.bone : t.bone === 'hips' ? 'trunk0' : t.bone === 'trunk2' ? 'shoulders' : `trunk${Number(t.bone.slice(5)) + 1}`)!;
        const T = [0, 1, 2].map((c) => (b[c] - a[c]) / dist(a, b));
        const lean = -[0, 1, 2].reduce((s, c) => s + (t.tip[c] - t.root[c]) * T[c], 0) / dist(t.tip, t.root);
        expect(lean, `${k} ${t.bone}`).toBeGreaterThan(0.2);
      }
    }
  });

  it('refuses a look it cannot build: a frill without cheek horns, webbed spines in two rows', () => {
    const w = LOOKS.white, g = LOOKS.gold;
    expect(() => buildDragonSkin({ ...w, horns: { ...w.horns, cheek: 0 } }, 0.1)).toThrow(/frill.*cheek/);
    expect(() => buildDragonSkin({ ...g, spines: { ...g.spines, rows: 2 } }, 0.1)).toThrow(/webbed.*one row/);
  });

  it('a hard part carries its kind for the paint: info.x is the kind\'s tag, the same down the whole part, and survives the file', () => {
    expect(Object.values(HARD_TAG).sort()).toEqual([0, 1 / 3, 2 / 3, 1]);
    for (const k of KINDS) {
      const hard = hardOf(LOOKS[k]), p = decodeSkin(encodeSkin(skins[k])).hard;
      // the parts follow each other in the buffer, seven points a ring; the file keeps a tag to 1/127 and the four are 1/3 apart
      let v = 0;
      for (const h of hard) for (let i = 0; i < h.pts.length * 7; i++, v++) expect(Math.abs(p.info[v * 4] - HARD_TAG[h.kind]), `${k} ${h.name}`).toBeLessThan(0.01);
      expect(v, k).toBe(p.position.length / 3);
      expect(new Set(hard.map((h) => h.kind)).size, k).toBe(4);
    }
  });

  it('survives the file and names its parts', () => {
    const s = buildDragonSkin(LOOKS.red, 0.1);
    expect(Object.keys(decodeSkin(encodeSkin(s)))).toEqual(['body', 'wing', 'hard']);
    expect([...PARTS]).toEqual(['body', 'wing', 'hard']);
    expect(s.body.uv).not.toBeNull();
  });
});
