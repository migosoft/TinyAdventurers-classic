import { beforeEach, describe, expect, it } from 'vitest';
import { clothPiece } from './cloth';
import { CLOTH_DEV, clothPrint, clothQuery } from './clothDev';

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
});
