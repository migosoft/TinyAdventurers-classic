import { describe, expect, it } from 'vitest';
import { RUNES } from '../../runes';
import { strokeField } from './strokes';

describe('strokeField', () => {
  it('reads 0 on a stroke and 255 at reach', () => {
    const f = strokeField(['M0.5 0.5H3.5'], [4, 4], 1, 2);
    expect(f.data[0]).toBe(0); // texel centre (0.5, 0.5) lies on the stroke
    expect(f.data[2 * f.w]).toBe(255); // centre (0.5, 2.5) is 2 away
  });
  it('is near 0 on a rune stroke and 255 far from it', () => {
    const f = strokeField(RUNES, [8, 12], 8, 1);
    expect(f.data[40 * f.w + 31]).toBeLessThan(20); // x = 3.94 beside the V at x = 4
    expect(f.data[40 * f.w + 0]).toBe(255); // x = 0.06 is 3.9 away
  });
  it('lays six paths side by side', () => {
    const f = strokeField(RUNES.slice(0, 6), [8, 12], 2, 1);
    expect(f.cell).toBe(16);
    expect(f.w).toBe(6 * f.cell);
    expect(f.h).toBe(24);
  });
  it('Z draws the closing segment', () => {
    const open = strokeField(['M0.5 0.5H3.5V3.5'], [4, 4], 1, 1);
    const closed = strokeField(['M0.5 0.5H3.5V3.5Z'], [4, 4], 1, 1);
    expect(open.data[5]).toBeGreaterThan(0); // (1.5, 1.5) is off the open path
    expect(closed.data[5]).toBe(0); // on the closing diagonal
  });
  it('rounds a cell that is not a whole number of texels', () => {
    const f = strokeField(['M0 0H1'], [2.5, 1.5], 3, 1);
    expect([f.cell, f.h, f.data.length]).toEqual([8, 5, 40]);
  });
  it('throws on a number that does not parse or is missing', () => {
    expect(() => strokeField(['M0 0Lx 1'], [4, 4], 1, 1)).toThrow(/bad numbers after L/);
    expect(() => strokeField(['M0'], [4, 4], 1, 1)).toThrow(/bad numbers after M/);
  });
  it('gives a 1x1 field for no paths', () => {
    const f = strokeField([], [8, 12], 4, 1);
    expect([f.w, f.h, f.data.length]).toEqual([1, 1, 1]);
  });
});
