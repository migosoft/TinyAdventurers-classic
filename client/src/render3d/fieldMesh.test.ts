import { describe, expect, it } from 'vitest';
import { CONST, TILE_ID } from '../generated/defs';
import { TileMap, wallTopsOf } from '../sim/map';

import { FIELD_EDGE, FIELD_FILL, overLayer, type Ops, buildField, fieldTop, sealedCells } from './fieldMesh';

/** The wall height every test map is built with (the server's default). */
const WALL_H = CONST.WALL_TOP / 16;

const rows = (r: string[]) => {
  const w = r[0].length, t = new Uint8Array(w * r.length);
  r.forEach((row, z) => [...row].forEach((ch, x) => { t[z * w + x] = ch === '#' ? TILE_ID.Wall : ch === 'D' ? TILE_ID.DoorClosed : TILE_ID.Floor; }));
  return new TileMap(w, r.length, t);
};

describe('fieldMesh', () => {
  it('constants', () => {
    expect(FIELD_FILL).toEqual([0x3a / 255, 0x8c / 255, 1]);
    expect(FIELD_EDGE).toEqual([0x9f / 255, 0xd8 / 255, 1]);
  });
  it('no DoorClosed cell gives count 0', () => {
    const f = buildField(rows(['###', '...', '###']));
    expect(f.count).toBe(0);
    expect(sealedCells(rows(['###', '...', '###']))).toEqual([]);
  });
  it('one DoorClosed in a wall gap has a top and two sides toward the floor', () => {
    const m = rows(['###', '.D.', '###']);
    expect(sealedCells(m)).toEqual([[1, 1]]);
    const f = buildField(m);
    expect(f.count).toBe(6 + 2 * 18);
    expect(f.position.length).toBe(f.count * 3);
    const maxY = Math.max(...Array.from({ length: f.count }, (_, i) => f.position[i * 3 + 1]));
    expect(maxY).toBe(WALL_H);
  });
  it('the field is as tall as the map\'s tallest wall (#450)', () => {
    const t = new Uint8Array(3 * 3).fill(TILE_ID.Floor);
    t.fill(TILE_ID.Wall, 0, 3); t.fill(TILE_ID.Wall, 6, 9); t[4] = TILE_ID.DoorClosed;
    const f = buildField(new TileMap(3, 3, t, wallTopsOf(t, 4)));
    const ys = Array.from({ length: f.count }, (_, i) => f.position[i * 3 + 1]);
    expect(Math.max(...ys)).toBe(4);
    for (let i = 0; i < f.count; i++) expect(f.y01[i]).toBeCloseTo(ys[i] / 4, 6);
  });
  it('a sealed cell is as tall as its tallest neighbour (#454)', () => {
    // door under a 12-tile wall, a floor to its sides; and a door between 2-tile walls
    const t = new Uint8Array(5 * 3).fill(TILE_ID.Floor), wt = new Uint8Array(15);
    t[1] = TILE_ID.Wall; wt[1] = 192; t[6] = TILE_ID.DoorClosed;
    t[3] = TILE_ID.Wall; wt[3] = 32; t[13] = TILE_ID.Wall; wt[13] = 32; t[8] = TILE_ID.DoorClosed;
    const m = new TileMap(5, 3, t, wt);
    expect(fieldTop(m, 1, 1)).toBe(12);
    expect(fieldTop(m, 3, 1)).toBe(2);
    const f = buildField(m), ys = Array.from({ length: f.count }, (_, i) => f.position[i * 3 + 1]);
    expect(Math.max(...ys)).toBe(12);
    expect(ys.filter((y) => y === 2).length).toBeGreaterThan(0);
  });
  it('a map with no walls has no NaN in y01', () => {
    const t = new Uint8Array(4).fill(TILE_ID.DoorClosed);
    const f = buildField(new TileMap(2, 2, t, new Uint8Array(4)));
    for (let i = 0; i < f.count; i++) expect(Number.isNaN(f.y01[i])).toBe(false);
  });
  it('two adjacent DoorClosed cells have no side between them', () => {
    const f = buildField(rows(['####', '.DD.', '####']));
    expect(f.count).toBe(2 * (6 + 18));
  });
  it('a door on the map edge has no side outward', () => {
    expect(buildField(rows(['D.', '#.'])).count).toBe(6 + 18);
  });
  it('edge attribute marks the rims', () => {
    const f = buildField(rows(['###', '.D.', '###']));
    expect(f.edge.length).toBe(f.count);
    expect(f.y01.length).toBe(f.count);
    // a vertex at the floor or the top of a side is a rim; the middle band and the top cap are not
    let rim = 0;
    for (let i = 0; i < f.count; i++) {
      const y = f.position[i * 3 + 1];
      expect(f.y01[i]).toBeCloseTo(y / WALL_H, 6);
      if (f.edge[i] === 1) rim++;
    }
    expect(rim).toBe(2 * 12);
    const lo = Array.from(f.y01).filter((v) => v === 0).length, hi = Array.from(f.y01).filter((v) => v === 1).length;
    expect(lo).toBe(2 * 3);
    expect(hi).toBe(2 * 3 + 6);
    expect(Array.from(f.edge).every((e) => e === 0 || e === 1)).toBe(true);
  });
  it('a band over the fill is mostly the band', () => {
    const num: Ops<number> = { one: 1, eps: 1e-4, add: (a, b) => a + b, sub: (a, b) => a - b, mul: (a, b) => a * b, div: (a, b) => a / b, max: Math.max, mix: (a, b, k) => a + (b - a) * k };
    // one channel: the fill 0 at alpha 0.3, a layer of 1 at alpha 0.9
    const [c, a] = overLayer(num, 0.3, 0, 1, 0.9);
    expect(c).toBeGreaterThanOrEqual(0.95);
    expect(a).toBeCloseTo(0.93, 9);
    expect(overLayer(num, 0.3, 0, 1, 0)[0]).toBe(0);
  });
});
