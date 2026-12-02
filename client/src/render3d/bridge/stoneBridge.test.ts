import { describe, expect, it } from 'vitest';
import { BRIDGE_KIND } from '../../generated/defs';
import demo from '../../generated/pond-demo.json';
import type { RiverInfo } from '../../generated/RiverInfo';
import { TileMap } from '../../sim/map';
import { DECK_Y, HUMP, deckY, riverField, waterViewMap, type Deck, type PondField } from '../pond/pondField';
import { BRIDGE_ATTRS, bridgesOf } from './bridge';
import { PARAPET_Y, buildStoneBridge, stoneBridgeParts } from './stoneBridge';

/** A long bridge (three arches) with a two-tile gap on one side and a one-tile gap on the other, and a short one (two arches) with one gap. */
const LONG: Deck = { x0: 91, z0: 41, x1: 109, z1: 44, alongX: true, road: true, kind: BRIDGE_KIND.Stone, y: HUMP.lip + HUMP.crown, gaps: [[99, 40], [100, 40], [104, 44]] };
const SHORT: Deck = { x0: 20, z0: 10, x1: 35, z1: 13, alongX: true, road: true, kind: BRIDGE_KIND.Stone, y: HUMP.lip + HUMP.crown, gaps: [[27, 13]] };
const ALL = [LONG, SHORT];
const parts = new Map(ALL.map((d) => [d, stoneBridgeParts(d)]));
const isGap = (d: Deck, x: number, row: number): boolean => d.gaps!.some(([gx, gz]) => gx === x && gz === row);

/** The height of the highest face turned up among the vertices [from, to) over the ground point (x, z), or null where none lies. */
function topAt(d: Deck, [from, to]: [number, number], x: number, z: number): number | null {
  const { position: p, normal: n } = parts.get(d)!.arrays;
  let top: number | null = null;
  for (let i = from; i < to; i += 3) {
    if (n[i * 3 + 1] < 0.5) continue;
    const [ax, ay, az, bx, by, bz, cx, cy, cz] = p.subarray(i * 3, i * 3 + 9);
    const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
    if (Math.abs(den) < 1e-12) continue;
    const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, w = 1 - u - v;
    if (u < 0 || v < 0 || w < 0) continue;
    const y = u * ay + v * by + w * cy;
    if (top === null || y > top) top = y;
  }
  return top;
}

describe('the hump (#361)', () => {
  it('is a function of the place along the deck: at the ground at both ends, a modest crown in the middle, never steep', () => {
    for (const d of ALL) {
      expect(deckY(d, d.x0 - 0.5, 42)).toBeCloseTo(HUMP.lip, 9);
      expect(deckY(d, d.x1 + 0.5, 42)).toBeCloseTo(HUMP.lip, 9);
      expect(deckY(d, (d.x0 + d.x1) / 2, d.z0)).toBeCloseTo(d.y, 9);
      expect(deckY(d, (d.x0 + d.x1) / 2, d.z0)).toBe(deckY(d, (d.x0 + d.x1) / 2, d.z1));
      expect(d.y).toBeGreaterThan(0.4); // figures visibly climb
      expect(d.y).toBeLessThan(0.8); // and none is hidden behind the crown
      for (let x = d.x0 - 0.5; x < d.x1 + 0.5; x += 0.1) {
        const rise = (deckY(d, x + 0.1, 42) - deckY(d, x, 42)) / 0.1;
        expect(Math.abs(rise)).toBeLessThan(0.25);
        expect(Math.sign(rise) || 1).toBe(x + 0.05 < (d.x0 + d.x1) / 2 ? 1 : -1); // up to the middle, down from it
      }
    }
  });
  it('a wooden deck stays flat', () => {
    const wood: Deck = { x0: 8, z0: 5, x1: 12, z1: 6, alongX: true, road: false, kind: BRIDGE_KIND.Wood, y: DECK_Y };
    for (const x of [7.6, 9, 12.4]) expect(deckY(wood, x, 5.5)).toBe(DECK_Y);
  });
  it("the field's deckAt is the hump over the demo river's bridge, and its deck carries the gaps", () => {
    const level = demo[4], river = level.woodland!.river as unknown as RiverInfo;
    const view = waterViewMap(new TileMap(level.w, level.h, Uint8Array.from(level.tiles)), { pond: null, river });
    const f = riverField(river, view), d = f.decks[0], [bx, bz, bw, bh] = river.bridge.rect;
    expect(d.gaps).toEqual(river.bridge.gaps);
    for (let k = 0; k <= 20; k++) {
      const x = bx - 0.5 + ((bw + 1) * k) / 20, z = bz + (bh * (k % 5)) / 5;
      expect(f.deckAt(x, z)).toBe(deckY(d, x, z));
    }
    expect(f.deckAt(bx + bw / 2, bz + bh / 2)).toBeCloseTo(HUMP.lip + HUMP.crown, 9);
    expect(f.deckAt(bx + bw / 2, bz - 0.5)).toBeNull(); // a gap or a parapet tile is not the deck
  });
});

describe('buildStoneBridge (#361)', () => {
  it("the deck's top is deckAt's height at every sample of the rect, within 0.01", () => {
    for (const d of ALL) {
      const { deck } = parts.get(d)!;
      let n = 0;
      for (let x = d.x0 + 0.01; x <= d.x1 - 0.01; x += 0.07) for (const c of [0.02, 0.3, 0.5, 0.77, 0.98]) {
        const z = d.z0 + (d.z1 - d.z0) * c, top = topAt(d, deck, x, z);
        expect(top, `${x.toFixed(2)}, ${c}`).not.toBeNull();
        expect(Math.abs(top! - deckY(d, x, z)), `${x.toFixed(2)}, ${c}`).toBeLessThan(0.01);
        n++;
      }
      expect(n).toBeGreaterThan(1000);
      // and it runs out to the ground over the half tile past each end
      for (const x of [d.x0 - 0.2, d.x1 + 0.2]) expect(Math.abs((topAt(d, deck, x, d.z0 + 1.5) ?? 0) - deckY(d, x, d.z0 + 1.5))).toBeLessThan(0.02);
    }
  });

  it('the parapet has no vertex over a gap tile, and stands over every other tile of the water span on both sides', () => {
    for (const d of ALL) {
      const { arrays: { position: p }, parapet: [from, to] } = parts.get(d)!;
      expect(to).toBeGreaterThan(from);
      const stood = new Set<string>();
      for (let i = from; i < to; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], row = z < d.z0 ? d.z0 - 1 : d.z1;
        // in the parapet tiles' rows, over the water span (one dry column at each end of the rect)
        expect(z < d.z0 + 0.02 || z > d.z1 - 0.02, `z ${z}`).toBe(true);
        expect(z).toBeGreaterThan(d.z0 - 1);
        expect(z).toBeLessThan(d.z1 + 1);
        expect(x).toBeGreaterThanOrEqual(d.x0 + 1);
        expect(x).toBeLessThanOrEqual(d.x1 - 1);
        expect(isGap(d, Math.floor(x), row), `${x}, ${z}`).toBe(false);
        expect(x - Math.floor(x) > 1e-4 || !isGap(d, Math.floor(x) - 1, row), `${x}, ${z}`).toBe(true); // nor on a gap tile's far edge
        if (y > deckY(d, x, d.z0) + 0.1) stood.add(`${Math.floor(x)},${row}`);
        expect(y).toBeLessThan(deckY(d, x, d.z0) + PARAPET_Y + 0.03);
      }
      for (const row of [d.z0 - 1, d.z1]) for (let x = d.x0 + 1; x < d.x1 - 1; x++) expect(stood.has(`${x},${row}`), `${x},${row}`).toBe(!isGap(d, x, row));
      expect(PARAPET_Y).toBeLessThan(0.55); // low: it hides no hero
    }
  });

  it('nothing but a little rubble stands in the way on the deck', () => {
    for (const d of ALL) {
      const { arrays: { position: p }, rubble: [from, to] } = parts.get(d)!;
      for (let i = 0; i < p.length / 3; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2];
        if (x < d.x0 - 0.5 || x > d.x1 + 0.5 || z < d.z0 + 0.06 || z > d.z1 - 0.06) continue;
        const over = y - deckY(d, x, z);
        if (i >= from && i < to) expect(over).toBeLessThan(0.16); // a fallen stone on the deck's edge
        else expect(over, `${x}, ${z}`).toBeLessThan(1e-4);
        if (i >= from && i < to && over > 0) expect(Math.min(z - d.z0, d.z1 - z)).toBeLessThan(0.45);
      }
    }
  });

  it('where the wall has fallen the stonework is cut back to the deck: who stands in a gap tile stands in the water', () => {
    for (const d of ALL) {
      const { arrays: { position: p }, rubble: [from] } = parts.get(d)!;
      for (let i = 0; i < from; i++) {
        const x = p[i * 3], y = p[i * 3 + 1], z = p[i * 3 + 2], row = z < d.z0 ? d.z0 - 1 : d.z1;
        if (z > d.z0 - 0.3 && z < d.z1 + 0.3) continue;
        // only the stones that tooth out of the broken ends reach into the gap tile, by its edges
        if (isGap(d, Math.floor(x), row) && y > -0.3) expect(Math.min(x - Math.floor(x), Math.ceil(x) - x), `${x}, ${y}, ${z}`).toBeLessThan(0.35);
      }
    }
  });

  it('piers stand in the bed, the arches are open above the water, and the triangle count is sane', () => {
    for (const d of ALL) {
      const a = parts.get(d)!.arrays;
      expect(a.position.reduce((m, v, i) => (i % 3 === 1 ? Math.min(m, v) : m), Infinity)).toBeLessThan(-2);
      expect(a.index.length / 3).toBeGreaterThan(2000);
      expect(a.index.length / 3).toBeLessThan(9000);
      expect(a.stone).toBe(true);
    }
  });

  it('no NaN in any stream, and every face is wound the way its normal points', () => {
    for (const d of ALL) {
      const a = parts.get(d)!.arrays, count = a.position.length / 3;
      for (const [name, size] of BRIDGE_ATTRS) {
        expect(a[name].length, name).toBe(count * size);
        expect(a[name].every(Number.isFinite), name).toBe(true);
      }
      expect(a.index.length).toBe(count);
      expect(a.colour.every((c) => c >= 0 && c <= 1)).toBe(true);
      for (let i = 0; i < count; i += 3) {
        const [ax, ay, az, bx, by, bz, cx, cy, cz] = a.position.subarray(i * 3, i * 3 + 9), [nx, ny, nz] = a.normal.subarray(i * 3, i * 3 + 3);
        expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 4);
        const e1 = [bx - ax, by - ay, bz - az], e2 = [cx - ax, cy - ay, cz - az];
        const g = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        expect(g[0] * nx + g[1] * ny + g[2] * nz, `triangle ${i / 3}`).toBeGreaterThan(0);
      }
    }
  });

  it('the same deck gives the same bridge, another place another one', () => {
    expect(buildStoneBridge(LONG)).toEqual(buildStoneBridge({ ...LONG }));
    const moved = buildStoneBridge({ ...LONG, z0: 51, z1: 54, gaps: [[99, 50], [100, 50], [104, 54]] });
    expect(Array.from(moved.colour)).not.toEqual(Array.from(buildStoneBridge(LONG).colour));
  });
});

describe('bridgesOf with a stone bridge (#361)', () => {
  it('builds the stone bridge for a stone deck, the wooden one for the others', () => {
    const wood: Deck = { x0: 8, z0: 5, x1: 12, z1: 6, alongX: true, road: false, kind: BRIDGE_KIND.Wood, y: DECK_Y };
    const all = bridgesOf({ decks: [wood, LONG] } as unknown as PondField);
    expect(all.map((a) => !!a.stone)).toEqual([false, true]);
    expect(all[1]).toEqual(buildStoneBridge(LONG));
  });
});
