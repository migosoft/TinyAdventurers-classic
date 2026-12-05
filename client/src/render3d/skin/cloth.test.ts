import { describe, expect, it } from 'vitest';
import { about, boneSet, euler, onBone, placeChain } from './bones';
import { CLOTH, clothPiece, newClothState, stepCloth } from './cloth';
import type { ClothCollider, ClothFrame, ClothLook, ClothPiece } from './cloth';
import type { V } from './sdf';

type Defs = readonly (readonly [name: string, parent: string | null, at: V])[];
// A 3 x 4 test piece: row 0 pinned to bone 0 (the root), rows 0 to 2 carry bones 1..9, row 3 is a bone-less hem. Bone 10 is a probe.
const COLS = 3, ROWS = 4, N = COLS * ROWS, PROBE = 10;
const LOOK: ClothLook = { stretch: 1e-6, bend: 1e-4, damping: 2, drag: 1, thick: 0.03, sway: 0 };
const REST: V[] = [], BONE: number[] = [], PIN: number[] = [];
for (let r = 0; r < ROWS; r++) for (let c = 0; c < COLS; c++) { REST.push([(c - 1) * 0.3, 2 - 0.3 * r, 0.2]); BONE.push(r < 3 ? 1 + r * 3 + c : -1); PIN.push(r === 0 ? 0 : -1); }
const defs: Defs = [['root', null, [0, 2, 0]], ...REST.filter((_, i) => BONE[i] >= 0).map((p, i): Defs[number] => [`c${i}`, 'root', p]), ['probe', 'root', [0, 0, 0]]];
const piece = (look: ClothLook = LOOK, rest: V[] = REST): ClothPiece => clothPiece({ name: 'test', cols: COLS, rows: ROWS, bone: BONE, pin: PIN, rest, root: 0, colliders: 1, look: { ...look } });
const SIDE: ClothCollider = { a: 0, pa: [0, 1.2, 0], b: 0, pb: [0, 0.6, 0], r: 0.1 };

/** The skeleton placed with the root turned `turn` rad about the builder's left-right axis and shifted (model frame). */
function pose(turn = 0, shift: V = [0, 0, 0], hipsYaw = 0): Float32Array {
  const bs = boneSet(defs), out = new Float32Array(bs.n * 16);
  placeChain(bs, (i, o) => { if (i === 0) { const a = new Float64Array(9), b = new Float64Array(9); about(1, 0, 0, turn, a); about(0, 1, 0, hipsYaw, b); const t = new Float64Array(9); for (let j = 0; j < 9; j += 3) { for (let q = 0; q < 3; q++) t[j + q] = b[q] * a[j] + b[q + 3] * a[j + 1] + b[q + 6] * a[j + 2]; } o.set(t); } else euler(0, 0, 0, o); }, out);
  out[12] += shift[0]; out[13] += shift[1]; out[14] += shift[2];
  return out;
}
const frame = (bones: Float32Array, o: Partial<ClothFrame> = {}): ClothFrame => ({ bones, x: 0, z: 0, yaw: 0, k: 1, dt: 1 / 60, held: false, hips: 0, ground: false, surface: null, wind: null, up: 0, on: 1, ...o });
const toWorld = (f: ClothFrame, m: number[]): number[] => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw); return [f.x * f.k + c * m[0] - s * m[2], m[1], f.z * f.k + s * m[0] + c * m[2]]; };
const toModel = (f: ClothFrame, w: ArrayLike<number>, i: number): number[] => { const c = Math.cos(f.yaw), s = Math.sin(f.yaw), dx = w[i] - f.x * f.k, dz = w[i + 2] - f.z * f.k; return [c * dx + s * dz, w[i + 1], -s * dx + c * dz]; };
const at = (a: Float64Array, i: number): number[] => [a[i * 3], a[i * 3 + 1], a[i * 3 + 2]];
const dist = (a: ArrayLike<number>, b: ArrayLike<number>) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const WORLD_REST = (f: ClothFrame, bone: number, i: number) => toWorld(f, [...onBone(f.bones, bone, REST[i], [0, 0, 0])]);

describe('clothPiece', () => {
  it('builds structural, shear and bend links, and tethers each free particle to the nearest pin', () => {
    const p = piece();
    // structural 2*4 + 3*3 = 17, shear 2*3*2 = 12, bend 1*4 + 3*2 = 10 (across by two: 1 per row, down by two: 2 rows x 3)
    expect(p.links.length / 2).toBe(17 + 12 + 10);
    expect([...p.linkBend].filter(Boolean).length).toBe(10);
    expect(p.tether[3]).toBe(0); expect(p.tether[11]).toBe(2); expect(p.tether[0]).toBe(-1);
    expect(p.tetherRest[3]).toBeCloseTo(0.3);
    const one = clothPiece({ name: 'one', cols: 1, rows: 3, bone: [-1, -1, -1], pin: [0, -1, -1], rest: [[0, 2, 0], [0, 1.7, 0], [0, 1.4, 0]], root: 0, colliders: 0, look: LOOK });
    expect(one.links.length / 2).toBe(3);
  });
});

describe('stepCloth', () => {
  it('stays at rest', () => {
    const p = piece(), s = newClothState(p), f = frame(pose());
    stepCloth(p, s, [SIDE], f);
    const first = Float64Array.from(s.pos);
    let maxMove = 0, maxSpeed = 0;
    for (let i = 0; i < 600; i++) {
      stepCloth(p, s, [SIDE], f);
      for (let j = 0; j < N; j++) { if (PIN[j] >= 0) continue; maxMove = Math.max(maxMove, dist(at(s.pos, j), at(first, j))); if (i >= 540) maxSpeed = Math.max(maxSpeed, dist(at(s.pos, j), at(s.prev, j)) * 120); }
    }
    expect(maxSpeed).toBeLessThan(1e-4);
    expect(maxMove).toBeLessThan(1e-3);
  });

  it('pins sit on their bones', () => {
    const p = piece(), s = newClothState(p);
    for (let i = 0; i < 60; i++) {
      const f = frame(pose(0.3 * Math.sin(i / 5), [0.01 * i, 0, 0]), { yaw: i / 10, x: i / 30, z: -i / 40, k: 2 });
      stepCloth(p, s, [], f);
      for (let j = 0; j < COLS; j++) expect(dist(at(s.pos, j), WORLD_REST(f, 0, j))).toBeLessThan(1e-9);
    }
  });

  it('keeps every particle out of a capsule swept through the cloth', () => {
    const p = piece(), s = newClothState(p), probe: ClothCollider = { a: PROBE, pa: [0, 0, 0], b: PROBE, pb: [0, 0.3, 0], r: 0.1 };
    let closest = Infinity, pushed = 0;
    for (let i = 0; i < 60; i++) {
      const bones = pose(); bones[PROBE * 16 + 12] = -0.5 + 1.3 * i / 60; bones[PROBE * 16 + 13] = 1.4; bones[PROBE * 16 + 14] = 0;
      const f = frame(bones); stepCloth(p, s, [probe], f);
      const ax = bones[PROBE * 16 + 12], ay = 1.4, az = 0;
      for (let j = 0; j < N; j++) {
        const t = Math.min(1, Math.max(0, (s.pos[j * 3 + 1] - ay) / 0.3));
        closest = Math.min(closest, Math.hypot(s.pos[j * 3] - ax, s.pos[j * 3 + 1] - (ay + 0.3 * t), s.pos[j * 3 + 2] - az) - (0.1 + LOOK.thick));
        pushed = Math.max(pushed, Math.hypot(s.pos[j * 3] - REST[j][2], s.pos[j * 3 + 1] - REST[j][1], s.pos[j * 3 + 2] + REST[j][0]));
      }
    }
    expect(pushed).toBeGreaterThan(0.05);   // the capsule really moved the cloth (a model-frame rest place is (z, y, -x) of the builder's)
    expect(closest).toBeGreaterThanOrEqual(-2e-3);
  });

  it('keeps the links within 10 % under a fast turn', () => {
    const p = piece(), s = newClothState(p);
    let worst = 0;
    for (let i = 0; i < 60; i++) {
      stepCloth(p, s, [SIDE], frame(pose(), { yaw: 8 * i / 60 }));
      for (let k = 0; k < p.links.length / 2; k++) if (!p.linkBend[k]) worst = Math.max(worst, Math.abs(dist(at(s.pos, p.links[k * 2]), at(s.pos, p.links[k * 2 + 1])) / p.linkRest[k] - 1));
    }
    expect(worst).toBeLessThan(0.1);
  });

  it('settles after a 0.5 s frame', () => {
    const p = piece(), s = newClothState(p);
    for (let i = 0; i < 30; i++) stepCloth(p, s, [SIDE], frame(pose(), { yaw: i / 10 }));
    const f = frame(pose(), { yaw: 2.5, dt: 0.5 });
    stepCloth(p, s, [SIDE], f);
    const fresh = newClothState(p); stepCloth(p, fresh, [SIDE], f);
    for (let i = 0; i < N * 3; i++) { expect(Number.isFinite(s.pos[i])).toBe(true); expect(Math.abs(s.pos[i] - fresh.pos[i])).toBeLessThan(0.05); }
  });

  it('settles at a teleport', () => {
    const p = piece(), s = newClothState(p);
    for (let i = 0; i < 30; i++) stepCloth(p, s, [SIDE], frame(pose(), { yaw: i / 10 }));
    const f = frame(pose(), { yaw: 2.9, x: 3 });
    stepCloth(p, s, [SIDE], f);
    const fresh = newClothState(p); stepCloth(p, fresh, [SIDE], f);
    for (let i = 0; i < N * 3; i++) expect(Math.abs(s.pos[i] - fresh.pos[i])).toBeLessThan(1e-9);
  });

  it('runs the same twice, bit for bit', () => {
    const run = () => {
      const p = piece(), s = newClothState(p);
      for (let i = 0; i < 200; i++) stepCloth(p, s, [SIDE], frame(pose(0.4 * Math.sin(i / 7), [0, 0.05 * Math.cos(i / 3), 0]), { dt: [1 / 60, 1 / 30, 1 / 144, 0.02][i % 4], yaw: Math.sin(i / 11) * 3, x: i / 100, wind: i % 50 < 25 ? [3, 1] : null }));
      return s.pos;
    };
    expect(run()).toEqual(run());
  });

  it('does not jerk when 60 Hz frames alternate between 16.6 and 16.7 ms', () => {
    // A swinging piece, then still: the hem's frame-to-frame jerk (second difference) must stay near that of a constant 16.65 ms run.
    const hem = (dts: number[]) => {
      const p = piece(), s = newClothState(p), h = (ROWS - 1) * COLS + 1, trace: number[][] = [];
      for (let i = 0; i < 90; i++) stepCloth(p, s, [SIDE], frame(pose(), { dt: 0.01665, yaw: 1.5 * Math.sin(i / 8) }));
      for (let i = 0; i < 120; i++) { stepCloth(p, s, [SIDE], frame(pose(), { dt: dts[i % dts.length], yaw: 1.5 * Math.sin(90 / 8) })); trace.push(at(s.pos, h)); }
      let sum = 0;
      for (let i = 1; i < trace.length - 1; i++) sum += dist([0, 0, 0], trace[i + 1].map((v, e) => v - 2 * trace[i][e] + trace[i - 1][e])) ** 2;
      return Math.sqrt(sum / (trace.length - 2));
    };
    const steady = hem([0.01665]), mixed = hem([0.0166, 0.0167]);
    expect(mixed).toBeLessThan(1.5 * steady);
  });

  it('moves rigidly with the hips while held', () => {
    const p = piece(), s = newClothState(p);
    for (let i = 0; i < 30; i++) stepCloth(p, s, [SIDE], frame(pose(0.2), { yaw: 0.3, x: 1, z: 2, k: 2 }));
    const hips = (f: ClothFrame, j: number) => {
      const m = f.bones, w = toModel(f, s.pos, j * 3), d = [w[0] - m[12], w[1] - m[13], w[2] - m[14]];
      const [a, b, c, e, g, h, i, k, l] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];   // L's rows, inverted by cofactors
      const det = a * (g * l - h * k) - b * (e * l - h * i) + c * (e * k - g * i);
      return [(g * l - h * k) * d[0] + (c * k - b * l) * d[1] + (b * h - c * g) * d[2], (h * i - e * l) * d[0] + (a * l - c * i) * d[1] + (c * e - a * h) * d[2], (e * k - g * i) * d[0] + (b * i - a * k) * d[1] + (a * g - b * e) * d[2]].map((v) => v / det);
    };
    const f1 = frame(pose(0.2), { yaw: 0.3, x: 1, z: 2, k: 2, held: true });
    stepCloth(p, s, [SIDE], f1);
    const q1 = Array.from({ length: N }, (_, j) => hips(f1, j));
    for (let i = 0; i < 20; i++) {
      const f = frame(pose(0.2 + i * 0.1, [0.1 * i, 0.02 * i, -0.05 * i], i * 0.07), { yaw: 0.3 + i * 0.05, x: 1 + i * 0.1, z: 2, k: 2, held: true });
      stepCloth(p, s, [SIDE], f);
      for (let j = 0; j < N; j++) expect(dist(hips(f, j), q1[j])).toBeLessThan(1e-9);
    }
  });

  it('changes nothing at dt 0 but writes the bones', () => {
    const p = piece(), s = newClothState(p), f = frame(pose());
    for (let i = 0; i < 20; i++) stepCloth(p, s, [SIDE], f);
    const pos = Float64Array.from(s.pos), prev = Float64Array.from(s.prev), t = s.t;
    f.bones[1 * 16 + 15] = 0;
    stepCloth(p, s, [SIDE], { ...f, dt: 0 });
    expect(s.pos).toEqual(pos); expect(s.prev).toEqual(prev); expect(s.t).toBe(t);
    expect(f.bones[1 * 16 + 15]).toBe(1);
  });

  it('draws a cloth at rest as it was modelled', () => {
    const p = piece(), s = newClothState(p), bones = pose(), bind = Float32Array.from(bones);
    stepCloth(p, s, [], frame(bones));
    for (let b = 1; b <= 9; b++) for (const e of [0, 1, 2, 4, 5, 6, 8, 9, 10]) expect(Math.abs(bones[b * 16 + e] - bind[b * 16 + e])).toBeLessThan(0.02);
  });

  it('floats in water', () => {
    const lowest = (surface: number | null) => {
      const p = piece(), s = newClothState(p);
      for (let i = 0; i < 90; i++) stepCloth(p, s, [], frame(pose(Math.PI / 2), { surface, ground: false }));
      return s.pos[(N - 2) * 3 + 1];
    };
    expect(lowest(10)).toBeGreaterThan(lowest(null) + 0.05);
    expect(CLOTH.water.lift).toBeGreaterThan(0.5);
  });
});
