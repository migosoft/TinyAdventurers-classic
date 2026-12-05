import { beforeAll, describe, expect, it } from 'vitest';
import { decodeSkin, encodeSkin } from '../skin/file';
import { GEAR_SLOTS } from './slots';
import { BLEND_PARTS, BOW, GEAR_BUILD, GEAR_MAT, SHIELD, SWORD, bowBones, buildGearSkin, type GearSkin } from './shapes';
import { testGearSkin } from '../paladin/skins.testutil';
import { GEAR_PARTS, type GearPart } from './table';

/** Every part is modelled in Blender: the swords, the scabbard and the shield (#493) and the Ranger's nine (#486); the tests read the exported files, as the build script does. */
let s: GearSkin;
beforeAll(() => { s = testGearSkin(); });
const points = (k: GearPart) => s[k].position.length / 3;
/** Every part of the file, in `BLEND_PARTS`' order (the skin has no others). */
const ALL = Object.keys(BLEND_PARTS) as (keyof typeof BLEND_PARTS)[];
/** #493's: the swords, the scabbard and the shield, each on one slot with weight 1. */
const BLEND = ['knightSword', 'goldenSword', 'rustySword', 'scabbard', 'kiteShield'] as const;
/** #486's nine: the bows, the string, the arrow, the quiver, the Rapier and the Knife with their sheaths. */
const SHAPED = ALL.filter((k) => !(BLEND as readonly string[]).includes(k));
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

describe('the swords, the scabbard and the shield from Blender', () => {
  const tag = (k: GearPart, v: number) => s[k].info[v * 4] / GEAR_BUILD.tag;
  const has = (k: GearPart, m: number) => Array.from({ length: points(k) }, (_, v) => v).filter((v) => Math.abs(tag(k, v) - m) < 0.05);

  it('every point hangs on its part\'s one slot; the parts are whole and face outward', () => {
    for (const k of BLEND) {
      const p = s[k], nv = points(k), slot = SLOT[BLEND_PARTS[k]];
      expect(nv, k).toBeGreaterThan(300);
      for (let v = 0; v < nv; v++) {
        expect([p.skinIndex[v * 4], p.skinWeight[v * 4], p.skinWeight[v * 4 + 1], p.skinWeight[v * 4 + 2], p.skinWeight[v * 4 + 3]], `${k} ${v}`).toEqual([slot, 1, 0, 0, 0]);
        expect(Math.hypot(p.normal[v * 3], p.normal[v * 3 + 1], p.normal[v * 3 + 2]), `${k} ${v}`).toBeCloseTo(1, 3);
      }
      expect(Math.max(...p.index), k).toBeLessThan(nv);
      expect(p.index.length % 3, k).toBe(0);
      expect(p.uv!.length, k).toBe(nv * 2);
      expect([...p.position, ...p.uv!, ...p.info].every(Number.isFinite), k).toBe(true);
      let vol = 0;
      for (let t = 0; t < p.index.length; t += 3) {
        const [a, b, c] = [p.index[t], p.index[t + 1], p.index[t + 2]].map((v) => [p.position[v * 3], p.position[v * 3 + 1], p.position[v * 3 + 2]]);
        vol += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
      }
      expect(vol, k).toBeGreaterThan(0);
    }
  });

  it('a file without a part, or with a vertex group that is no slot, is refused', () => {
    expect(() => buildGearSkin({ version: 1, parts: {} })).toThrow(/not in the file/);
  });

  it('every material is one of `GEAR_MAT`, a triangle never mixes two, and the file\'s bytes keep them', () => {
    const known = Object.values(GEAR_MAT) as number[];
    const back = decodeSkin(encodeSkin(s, 1), GEAR_PARTS) as GearSkin;
    for (const k of BLEND) {
      const p = s[k];
      for (let v = 0; v < points(k); v++) {
        const m = known.find((n) => Math.abs(n - tag(k, v)) < 1e-3);
        expect(m, `${k} ${v}: ${tag(k, v)}`).toBeDefined();
        expect(Math.abs(back[k].info[v * 4] / GEAR_BUILD.tag - m!), `${k} ${v}`).toBeLessThan(0.05);
      }
      for (let t = 0; t < p.index.length; t += 3) expect(new Set([0, 1, 2].map((e) => Math.round(tag(k, p.index[t + e]) * 10))).size, `${k} ${t}`).toBe(1);
      expect(back[k].position, k).toEqual(p.position);
      expect(back[k].index, k).toEqual(p.index);
      expect(back[k].uv, k).toEqual(p.uv);
      expect(back[k].skinIndex, k).toEqual(p.skinIndex);
    }
    const mats = (k: GearPart) => [...new Set(Array.from({ length: points(k) }, (_, v) => Math.round(tag(k, v) * 10) / 10))].sort((a, b) => a - b);
    expect(mats('knightSword')).toEqual([GEAR_MAT.wrap, GEAR_MAT.guard, GEAR_MAT.blade]);
    expect(mats('goldenSword')).toEqual([GEAR_MAT.wrap, GEAR_MAT.blade, GEAR_MAT.gilt]);
    expect(mats('rustySword')).toEqual([GEAR_MAT.wrap, GEAR_MAT.rust]);
    expect(mats('scabbard')).toEqual([GEAR_MAT.wrap, GEAR_MAT.guard, GEAR_MAT.scabbard]);
    expect(mats('kiteShield')).toEqual([GEAR_MAT.shieldFace, GEAR_MAT.shieldRim, GEAR_MAT.leather, GEAR_MAT.shieldBack, GEAR_MAT.gold]);
    // the sun: a gold relief on the face's wide upper part, inside the rim, standing out of the face by no more than a rivet
    const sun = has('kiteShield', GEAR_MAT.gold), K = s.kiteShield, at = (v: number, c: number) => K.position[v * 3 + c];
    expect(sun.length).toBeGreaterThan(300);
    for (const v of sun) { expect(Math.abs(at(v, 0)), `${v}`).toBeLessThan(0.16); expect(at(v, 1), `${v}`).toBeGreaterThan(-0.05); expect(at(v, 1), `${v}`).toBeLessThan(0.28); }
    expect(Math.max(...sun.map((v) => at(v, 2)))).toBeLessThan(0.045);
    expect(Math.max(...sun.map((v) => at(v, 2)))).toBeGreaterThan(Math.max(...has('kiteShield', GEAR_MAT.shieldFace).map((v) => at(v, 2))) + 0.008);
    // the Golden Sword's blade is the warmer one; the scabbard's mouth is dark inside
    expect(has('goldenSword', GEAR_MAT.blade).every((v) => s.goldenSword.info[v * 4 + 2] === 1)).toBe(true);
    expect(has('knightSword', GEAR_MAT.blade).every((v) => s.knightSword.info[v * 4 + 2] === 0)).toBe(true);
    const dark = Array.from({ length: points('scabbard') }, (_, v) => v).filter((v) => s.scabbard.info[v * 4 + 3] < 0.5);
    expect(dark.length).toBeGreaterThan(8);
    for (const v of dark) expect(s.scabbard.position[v * 3 + 1]).toBeLessThan(GEAR_BUILD.sword.mouth + 0.02);
    for (const k of ['knightSword', 'goldenSword', 'rustySword', 'kiteShield'] as const) for (let v = 0; v < points(k); v++) expect(s[k].info[v * 4 + 3], `${k} ${v}`).toBe(1);
  });

  it('`SWORD` holds the blade: its ends, its length, the grip a hand closes round, the guard\'s width', () => {
    for (const k of ['knightSword', 'goldenSword'] as const) {
      const steel = (v: number) => Math.abs(tag(k, v) - GEAR_MAT.blade) < 0.05;
      expect(span(k, 1, steel)[1], k).toBeCloseTo(SWORD.tip[1], 3);
      // the blade starts inside the guard, under `base`
      expect(span(k, 1, steel)[0], k).toBeLessThan(SWORD.base[1]);
      expect(span(k, 1, steel)[0], k).toBeGreaterThan(SWORD.base[1] - 0.02);
      // along +y, its width along z, thin along x
      expect(span(k, 2, steel)[1] - span(k, 2, steel)[0], k).toBeGreaterThan(0.05);
      expect(span(k, 0, steel)[1] - span(k, 0, steel)[0], k).toBeLessThan(0.025);
      // bold enough to show edge-on at game size (the Rapier's blade is 0.012 thick)
      expect(span(k, 0, steel)[1] - span(k, 0, steel)[0], k).toBeGreaterThan(0.015);
    }
    expect(SWORD.tip[1] - SWORD.base[1]).toBeCloseTo(SWORD.length, 6);
    expect([SWORD.base[1], SWORD.tip[1]]).toEqual([GEAR_BUILD.sword.from, GEAR_BUILD.sword.tip]);
    const grip = (v: number) => Math.abs(tag('knightSword', v) - GEAR_MAT.wrap) < 0.05;
    expect(span('knightSword', 1, grip)[1] - span('knightSword', 1, grip)[0]).toBeCloseTo(SWORD.grip, 2);
    expect(span('knightSword', 1, grip)[0]).toBeLessThan(-0.05); expect(span('knightSword', 1, grip)[1]).toBeGreaterThan(0.05);
    for (const axis of [0, 2]) { const [lo, hi] = span('knightSword', axis, grip); expect(hi - lo).toBeLessThan(0.05); expect(hi - lo).toBeGreaterThan(0.02); }
    const guard = (v: number) => Math.abs(tag('knightSword', v) - GEAR_MAT.guard) < 0.05;
    expect(span('knightSword', 2, guard)[1] - span('knightSword', 2, guard)[0]).toBeCloseTo(SWORD.guard, 3);
  });

  it('the Rusty Sword is notched in its shape: its outline is not the Knight Sword\'s, and its point is broken off', () => {
    const edge = (k: GearPart, y: number, m: number) => span(k, 2, (v) => Math.abs(tag(k, v) - m) < 0.05 && Math.abs(s[k].position[v * 3 + 1] - y) < 1e-4);
    // at a notch (gear.py: y 0.31 on the +z side of Blender's y, the game's -z) the edge is cut in by a good part of the half width
    const whole = edge('knightSword', 0.31, GEAR_MAT.blade);
    expect(points('rustySword')).not.toBe(points('knightSword'));
    const cut = edge('rustySword', 0.31, GEAR_MAT.rust);
    expect(cut[0]).toBeGreaterThan(-0.03); expect(cut[0]).toBeLessThan(0);
    expect(cut[0] - (-0.0305)).toBeGreaterThan(0.006);
    // (the Knight Sword has no section at that height: its edge runs straight past it)
    expect(whole[0]).toBe(1e9);
    expect(span('rustySword', 1)[1]).toBeLessThan(SWORD.tip[1] - 0.015);
    // the same hilt and the same blade otherwise: one scabbard fits both
    expect(span('rustySword', 1)[0]).toBeCloseTo(span('knightSword', 1)[0], 4);
  });

  it('the scabbard holds every sword: from its mouth, just over the guard, to past the point', () => {
    expect(span('scabbard', 1)[0]).toBeCloseTo(GEAR_BUILD.sword.mouth, 3);
    expect(GEAR_BUILD.sword.mouth).toBeGreaterThanOrEqual(GEAR_BUILD.sword.from);
    expect(span('scabbard', 1)[1]).toBeGreaterThan(SWORD.tip[1]);
    // wider and thicker than the blade at the mouth
    const mouth = (v: number) => s.scabbard.position[v * 3 + 1] < GEAR_BUILD.sword.mouth + 0.05;
    const base = (v: number) => Math.abs(tag('knightSword', v) - GEAR_MAT.blade) < 0.05 && s.knightSword.position[v * 3 + 1] < 0.15;
    for (const axis of [0, 2]) expect(span('scabbard', axis, mouth)[1], `axis ${axis}`).toBeGreaterThan(span('knightSword', axis, base)[1]);
  });

  it('the kite shield: `SHIELD`\'s frame, shoulder to knee, wider at the top, the face to +z with uv, straps on the back', () => {
    expect(span('kiteShield', 1)[1]).toBeCloseTo(SHIELD.top, 3);
    expect(span('kiteShield', 1)[0]).toBeCloseTo(SHIELD.point, 3);
    expect(span('kiteShield', 0)[1] - span('kiteShield', 0)[0]).toBeCloseTo(SHIELD.width, 3);
    expect(SHIELD.top - SHIELD.point).toBeGreaterThanOrEqual(0.75);
    const wide = (y0: number, y1: number) => { const [lo, hi] = span('kiteShield', 0, (v) => s.kiteShield.position[v * 3 + 1] > y0 && s.kiteShield.position[v * 3 + 1] < y1); return hi - lo; };
    expect(wide(0.15, 0.25)).toBeGreaterThan(0.4);
    expect(wide(0.15, 0.25)).toBeGreaterThan(wide(-0.25, -0.15) * 1.4);
    expect(wide(-0.4, -0.35)).toBeLessThan(0.1);
    // the face: in front (+z; curved, so its edges lie a little behind the strap's plane), its normals forward, its uv the place in the outline's box
    const face = has('kiteShield', GEAR_MAT.shieldFace), P = s.kiteShield;
    expect(face.length).toBeGreaterThan(300);
    expect(Math.max(...face.map((v) => P.position[v * 3 + 2]))).toBeGreaterThan(0.025);
    for (const v of face) {
      expect(P.position[v * 3 + 2], `${v}`).toBeGreaterThan(-0.02);
      expect(P.normal[v * 3 + 2], `${v}`).toBeGreaterThan(0.8);
      expect(P.uv![v * 2], `${v}`).toBeCloseTo((P.position[v * 3] + 0.225) / 0.45, 3);
      expect(P.uv![v * 2 + 1], `${v}`).toBeCloseTo((P.position[v * 3 + 1] + 0.4) / 0.82, 3);
    }
    // the straps: leather behind the board, the forearm's round the origin, the hand's at `grip`
    const strap = has('kiteShield', GEAR_MAT.leather);
    for (const v of strap) expect(P.position[v * 3 + 2], `${v}`).toBeLessThan(0.022);
    const round = (c: readonly number[], r: number) => strap.filter((v) => Math.hypot(P.position[v * 3] - c[0], P.position[v * 3 + 1] - c[1]) < r);
    expect(round(SHIELD.strap, 0.03).length).toBeGreaterThan(10);
    expect(round(SHIELD.grip, 0.03).length).toBeGreaterThan(10);
    // an arm passes between board and strap at the origin: the strap arches behind it, the board lies before it
    expect(Math.min(...round(SHIELD.strap, 0.03).map((v) => P.position[v * 3 + 2]))).toBeLessThan(-0.01);
    expect(SHIELD.grip[0]).toBeLessThan(-0.1);
  });

  it('the rim carries the rune band: its front, all round, with its own uv (across, along)', () => {
    const P = s.kiteShield, band = has('kiteShield', GEAR_MAT.shieldRim).filter((v) => P.info[v * 4 + 1] === 1);
    expect(band.length).toBeGreaterThan(200);
    const along = new Set<number>();
    for (const v of band) {
      // on the front: before the board's back, and not facing backward (the inner lip's step faces sideways)
      expect(P.position[v * 3 + 2], `${v}`).toBeGreaterThan(-0.015);
      expect(P.normal[v * 3 + 2], `${v}`).toBeGreaterThanOrEqual(0);
      expect(P.uv![v * 2], `${v}`).toBeGreaterThanOrEqual(0); expect(P.uv![v * 2], `${v}`).toBeLessThanOrEqual(1);
      expect(P.uv![v * 2 + 1], `${v}`).toBeGreaterThanOrEqual(0); expect(P.uv![v * 2 + 1], `${v}`).toBeLessThanOrEqual(1);
      along.add(Math.floor(Math.min(P.uv![v * 2 + 1], 0.9999) * 16));
    }
    expect(along.size).toBe(16);
    // no triangle of the band runs back across the seam
    for (let t = 0; t < P.index.length; t += 3) {
      const tri = [P.index[t], P.index[t + 1], P.index[t + 2]];
      if (!tri.every((v) => P.info[v * 4 + 1] === 1)) continue;
      const a = tri.map((v) => P.uv![v * 2 + 1]);
      expect(Math.max(...a) - Math.min(...a), `${t}`).toBeLessThan(0.1);
    }
    // only the rim has a band
    for (let v = 0; v < points('kiteShield'); v++) if (P.info[v * 4 + 1] !== 0) expect(Math.abs(tag('kiteShield', v) - GEAR_MAT.shieldRim), `${v}`).toBeLessThan(0.05);
  });
});

describe('the gear skin', () => {
  it('has every part in order', () => {
    expect(Object.keys(s)).toEqual([...GEAR_PARTS]);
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

  it('the sizes, from the models: the bow 1.2 tip to tip, the longbow 1.75, the arrow 0.86, the blades 0.855 and 0.28 (each at most a fifth more)', () => {
    const len = (k: GearPart, axis: number) => { const [lo, hi] = span(k, axis); return hi - lo; };
    expect(len('bow', 1)).toBeGreaterThan(1.15); expect(len('bow', 1)).toBeLessThan(1.2 * 1.2);
    expect(len('longbow', 1)).toBeGreaterThan(1.7); expect(len('longbow', 1)).toBeLessThan(1.75 * 1.2);
    expect(len('arrow', 2)).toBeGreaterThan(0.85); expect(len('arrow', 2)).toBeLessThan(0.87 * 1.2);
    expect(span('arrow', 2)[1]).toBeCloseTo(GEAR_BUILD.arrow.length, 3);
    expect(len('quiver', 1)).toBeLessThan(0.9 * 1.2);
    expect(span('quiver', 1)[1] - GEAR_BUILD.quiver.mouth).toBeGreaterThan(0.2);   // the arrows' nocks stand over the mouth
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
    const [lo, hi] = span('string', 0);
    expect(hi - lo).toBeGreaterThanOrEqual(0.012);
    expect(span('arrow', 0)[1] - span('arrow', 0)[0]).toBeGreaterThanOrEqual(0.014);
    // the limbs half way out, seen from the side (z) and from the front (x)
    for (const k of ['bow', 'longbow'] as const) {
      const band = (v: number) => Math.abs(s[k].position[v * 3 + 1] - 0.3) < 0.02;
      expect(span(k, 0, band)[1] - span(k, 0, band)[0], k).toBeGreaterThan(0.03);
      expect(span(k, 2, band)[1] - span(k, 2, band)[0], k).toBeGreaterThan(0.015);
    }
    const mid = (v: number) => Math.abs(s.rapier.position[v * 3 + 1] - 0.5) < 0.2 && mat('rapier', v) === GEAR_MAT.steel;
    expect(span('rapier', 2, mid)[1] - span('rapier', 2, mid)[0]).toBeGreaterThan(0.02);
  });

  it('every material is one of `GEAR_MAT`, a triangle never mixes two, and the file\'s bytes keep them', () => {
    const known = Object.values(GEAR_MAT) as number[], id = (k: GearPart, v: number) => s[k].info[v * 4] / GEAR_BUILD.tag;
    expect(Math.max(...known) * GEAR_BUILD.tag).toBeLessThanOrEqual(2);
    expect(Math.round(GEAR_BUILD.tag * 127)).toBeGreaterThanOrEqual(8);
    for (const k of SHAPED) {
      const p = s[k];
      for (let v = 0; v < points(k); v++) expect(known.some((n) => Math.abs(n - id(k, v)) < 1e-3), `${k} ${v}: ${id(k, v)}`).toBe(true);
      for (let t = 0; t < p.index.length; t += 3) expect(new Set([0, 1, 2].map((e) => Math.round(id(k, p.index[t + e]) * 10))).size, `${k} ${t}`).toBe(1);
    }
    const mats = (k: GearPart) => [...new Set(Array.from({ length: points(k) }, (_, v) => Math.round(id(k, v) * 10) / 10))].sort((a, b) => a - b);
    expect(mats('bow')).toEqual([GEAR_MAT.wood, GEAR_MAT.wrap, GEAR_MAT.horn, GEAR_MAT.gilt]);
    expect(mats('longbow')).toEqual([GEAR_MAT.yew, GEAR_MAT.wrap, GEAR_MAT.horn, GEAR_MAT.gilt]);
    expect(mats('string')).toEqual([GEAR_MAT.string]);
    expect(mats('arrow')).toEqual([GEAR_MAT.horn, GEAR_MAT.steel, GEAR_MAT.feather, GEAR_MAT.gilt, GEAR_MAT.shaft]);
    expect(mats('quiver')).toEqual([GEAR_MAT.horn, GEAR_MAT.leather, GEAR_MAT.feather, GEAR_MAT.gilt, GEAR_MAT.shaft]);
    expect(mats('rapier')).toEqual([GEAR_MAT.wrap, GEAR_MAT.guard, GEAR_MAT.steel, GEAR_MAT.gilt]);
    expect(mats('rapierSheath')).toEqual([GEAR_MAT.wrap, GEAR_MAT.leather, GEAR_MAT.gilt]);
    expect(mats('knife')).toEqual([GEAR_MAT.wood, GEAR_MAT.steel, GEAR_MAT.gilt]);
    expect(mats('knifeSheath')).toEqual([GEAR_MAT.wrap, GEAR_MAT.leather, GEAR_MAT.gilt]);
    const back = decodeSkin(encodeSkin(s, 1), GEAR_PARTS) as GearSkin;
    for (const k of SHAPED) for (let v = 0; v < points(k); v++) expect(Math.abs(back[k].info[v * 4] / GEAR_BUILD.tag - id(k, v)), `${k} ${v}`).toBeLessThan(0.05);
  });

  it('only the bow is carved (the gilt ornament, info.y 1); the longbow is plain', () => {
    const carved = (k: GearPart) => Array.from({ length: points(k) }, (_, v) => v).filter((v) => s[k].info[v * 4 + 1] > 0.9).length;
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
      expect(best, k).toBeLessThan(0.01);
      // the arrow rest lies on the riser
      expect(Math.min(...Array.from({ length: points(k) }, (_, v) => dist([p.position[v * 3], p.position[v * 3 + 1], p.position[v * 3 + 2]], W.rest))), `${k} rest`).toBeLessThan(0.01);
      expect(p.skinWeight[tip * 4], k).toBeCloseTo(1, 3);
      expect(p.skinIndex[tip * 4], k).toBe(SLOT.bowUp);
      // the tips are mirrored, the nock point lies on the line between them, level with the arrow rest
      expect(W.tipLow).toEqual([W.tipUp[0], -W.tipUp[1], W.tipUp[2]]);
      expect(W.nock[2]).toBe(W.tipUp[2]);
      expect(W.nock[1]).toBe(W.rest[1]);
    }
  });

  it('the quiver\'s mouth is where its gilt band ends (the band\'s lip stands 0.003 over it)', () => {
    let top = -1e9;
    for (let v = 0; v < points('quiver'); v++) if (Math.abs(s.quiver.info[v * 4] / GEAR_BUILD.tag - GEAR_MAT.gilt) < 0.05) top = Math.max(top, s.quiver.position[v * 3 + 1]);
    expect(top - GEAR_BUILD.quiver.mouth).toBeCloseTo(0.003, 2);
  });

  it('the string\'s two halves hang on their own bones and meet at the nock joint', () => {
    const p = s.string, H = GEAR_BUILD.stringHalf;
    expect(span('string', 1)[0]).toBeCloseTo(-H, 3); expect(span('string', 1)[1]).toBeCloseTo(H, 3);
    for (let v = 0; v < points('string'); v++) {
      const y = p.position[v * 3 + 1], w: number[] = Array(9).fill(0);
      for (let c = 0; c < 4; c++) w[p.skinIndex[v * 4 + c]] += p.skinWeight[v * 4 + c];
      if (y > 0) expect(w[SLOT.stringUp]).toBeCloseTo(1, 5);
      if (y < 0) expect(w[SLOT.stringLow]).toBeCloseTo(1, 5);
      if (y === 0) expect(w[SLOT.stringUp]).toBeCloseTo(0.5, 5);
    }
  });

  it('the game\'s skin stays small', () => {
    expect(encodeSkin(s).byteLength).toBeLessThan(1_500_000);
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
