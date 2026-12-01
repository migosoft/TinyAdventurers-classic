import { describe, expect, it } from 'vitest';
import fixture from '../generated/river-fixture.json';
import { TILE_ID } from '../generated/defs';
import { currentAt, riverInside } from './water';

describe('the river port (#361)', () => {
  it('is the server\'s shape and current, to 1e-9 on every sample of the fixture', () => {
    expect(fixture).toHaveLength(2);
    expect(fixture.map((r) => r.flow)).toEqual([1, -1]); // one river flows south, one north
    for (const r of fixture) {
      expect(r.samples.length).toBe(628); // 600 on the grid, 28 at the tables' ends
      expect(r.samples.some((s) => s[1] < 0.5)).toBe(true);
      expect(r.samples.some((s) => s[1] >= r.line.length - 0.5)).toBe(true);
      for (const [x, y, v, tile, cx, cy, dx, dy] of r.samples) {
        expect(Math.abs(riverInside(r, r.seed, x, y) - v)).toBeLessThan(1e-9);
        const [ax, ay] = currentAt(r, tile, x, y);
        expect(Math.abs(ax - cx)).toBeLessThan(1e-9);
        expect(Math.abs(ay - cy)).toBeLessThan(1e-9);
        const [bx, by] = currentAt(r, TILE_ID.DeepWater, x, y);
        expect(Math.abs(bx - dx)).toBeLessThan(1e-9);
        expect(Math.abs(by - dy)).toBeLessThan(1e-9);
      }
    }
  });

  it('the fixture has current and none, inside and outside', () => {
    for (const r of fixture) {
      expect(r.samples.some((s) => s[6] !== 0 || s[7] !== 0)).toBe(true);
      expect(r.samples.some((s) => s[6] === 0 && s[7] === 0)).toBe(true);
      expect(r.samples.some((s) => s[2] > 1)).toBe(true);
      expect(r.samples.some((s) => s[2] < -1)).toBe(true);
    }
  });
});
