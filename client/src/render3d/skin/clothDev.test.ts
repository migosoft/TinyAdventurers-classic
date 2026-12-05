import { beforeEach, describe, expect, it } from 'vitest';
import { clothPiece, newClothState } from './cloth';
import { CLOTH_DEV, clothOverlay, clothPrint, clothQuery } from './clothDev';
import { FxTris } from '../fx/tris';

const cape = () => clothPiece({ name: 'cape', cols: 1, rows: 2, bone: [-1, -1], pin: [0, -1], rest: [[0, 2, 0], [0, 1.7, 0]], root: 0, colliders: 0, look: { stretch: 1e-6, bend: 0.001, damping: 1, drag: 1, thick: 0.02, sway: 0.5 } });

describe('clothDev', () => {
  beforeEach(() => { CLOTH_DEV.dbg = false; CLOTH_DEV.wind = null; });
  it('reads look overrides, wind and dbg from the URL', () => {
    const p = cape();
    clothQuery('?cloth=dbg&cloth.cape.drag=2&wind=1,90', [p]);
    expect(p.look.drag).toBe(2); expect(CLOTH_DEV.dbg).toBe(true);
    expect(CLOTH_DEV.wind![0]).toBeCloseTo(0); expect(CLOTH_DEV.wind![1]).toBeCloseTo(1);
  });
  it('ignores unknown keys, pieces, non-numbers and a malformed wind', () => {
    const p = cape();
    clothQuery('?cloth.cape.mass=3&cloth.cape.bend=abc&cloth.other.drag=9&cloth.cape.name=5&wind=x,1', [p]);
    expect(p.look).toEqual({ stretch: 1e-6, bend: 0.001, damping: 1, drag: 1, thick: 0.02, sway: 0.5 });
    expect((p.look as unknown as Record<string, number>).mass).toBeUndefined();
    expect(CLOTH_DEV.wind).toBeNull(); expect(CLOTH_DEV.dbg).toBe(false);
  });
  it('prints pasteable looks', () => {
    expect(clothPrint([cape()])).toBe('cape: { stretch: 0.000001, bend: 0.001, damping: 1, drag: 1, thick: 0.02, sway: 0.5 },');
  });
  it('the overlay draws a seen piece only while dbg is set', () => {
    const p = cape(), st = newClothState(p);
    st.pos.set([0, 2, 0, 0, 1.7, 0]);
    const f = { bones: new Float32Array(16).fill(0), x: 0, z: 0, yaw: 0, k: 1, dt: 0, held: false, hips: 0, ground: false, surface: null, wind: null, up: 0, on: 1 };
    f.bones[0] = f.bones[5] = f.bones[10] = f.bones[15] = 1;
    CLOTH_DEV.seen.length = 0;
    CLOTH_DEV.seen.push({ piece: p, state: st, cs: [{ a: 0, pa: [0, 1, 0], b: 0, pb: [0, 0.5, 0], r: 0.1 }], f });
    const T = new FxTris(4096);
    clothOverlay(T, 1);
    expect(T.n).toBe(0);
    CLOTH_DEV.dbg = true;
    clothOverlay(T, 1);
    expect(T.n).toBeGreaterThan(0);
    const top = (stretch: number): number => { const U = new FxTris(4096); clothOverlay(U, 1, stretch); let y = -1e9; for (let i = 0; i < U.n * 9; i += 3) y = Math.max(y, (U as unknown as { pos: Float32Array }).pos[i + 1]); return y; };
    // the view stretches a built figure's height by 1 / cos(pitch): the overlay's heights follow, its widths do not
    expect(top(1)).toBeCloseTo(2, 1);
    expect(top(1.25)).toBeCloseTo(2.5, 1);
    CLOTH_DEV.dbg = false; CLOTH_DEV.seen.length = 0;
  });
});
