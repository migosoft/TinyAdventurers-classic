import { describe, expect, it } from 'vitest';
import { CONST, TILE_ID } from '../generated/defs';
import { TileMap, wallTopsOf } from '../sim/map';
import { floorAt, heightAt, heightBytes, maxHeight, topIn, wallOf, wallhParam, withHeight } from './heights';
import { parseMap } from './demoMap';

const grid = (rows: string[], h: number) => {
  const tiles = Uint8Array.from(rows.join(''), (c) => (c === '#' ? TILE_ID.Wall : TILE_ID.Floor));
  return new TileMap(rows[0].length, rows.length, tiles, wallTopsOf(tiles, h));
};

describe('heights', () => {
  it('heightAt reads wall_top', () => {
    const m = grid(['#.#', '###'], 4);
    expect(heightAt(m, 0, 0)).toBe(4);
    expect(heightAt(m, 1, 0)).toBe(0);
    expect(heightAt(m, -1, 0)).toBe(2);
    expect(maxHeight(m)).toBe(4);
  });

  it('outside the map is 2 tiles, whatever the tallest cell, and topIn finds the tallest cell of a rect (#454)', () => {
    const tiles = new Uint8Array(16).fill(TILE_ID.Floor);
    tiles[5] = TILE_ID.Wall;
    const wt = new Uint8Array(16);
    wt[5] = 192;
    const m = new TileMap(4, 4, tiles, wt);
    expect(heightAt(m, -1, 0)).toBe(2);
    expect(heightAt(m, 9, 9)).toBe(2);
    expect(topIn(m, 0, 0, 3, 3)).toBe(12);
    expect(topIn(m, 2, 2, 4, 4)).toBe(0);
    expect(topIn(m, -5, -5, 0, 0)).toBe(0);
    expect(topIn(m, 1, 1, 2, 2)).toBe(12);
  });

  it('a map without walls is flat outside too', () => {
    const m = grid(['..', '..'], 4);
    expect(maxHeight(m)).toBe(0);
    expect(heightAt(m, -1, 5)).toBe(2);
  });

  it('refuses a wall_top of the wrong length', () => {
    expect(() => new TileMap(2, 1, new Uint8Array(2), new Uint8Array(1))).toThrow();
  });

  it('has one floor level for now: 0 on a floor, a wall and outside the map (#347)', () => {
    const m = parseMap(['#.']);
    expect(floorAt(m, 1, 0)).toBe(0);
    expect(floorAt(m, 0, 0)).toBe(0);
    expect(floorAt(m, -3, 9)).toBe(0);
  });

  it('puts a light on the edge of the wall it hangs on', () => {
    const at = { x: 4, y: 6 };
    expect(wallOf({ ...at, wall: 1 })).toEqual({ x: 4.5, z: 6, nx: 0, nz: 1 });
    expect(wallOf({ ...at, wall: 2 })).toEqual({ x: 4, z: 6.5, nx: 1, nz: 0 });
    expect(wallOf({ ...at, wall: 3 })).toEqual({ x: 5, z: 6.5, nx: -1, nz: 0 });
    expect(wallOf({ ...at, wall: 0 })).toEqual({ x: 4.5, z: 6.5, nx: 0, nz: 0 });
  });

  it('wallhParam takes a height above 0 and at most 255/16', () => {
    const p = (v: string) => wallhParam(new URLSearchParams(`wallh=${v}`));
    expect(p('3')).toBe(3);
    expect(p('2.5')).toBe(2.5);
    for (const v of ['0', '-1', 'x', '16', '', '0.01']) expect(p(v)).toBeUndefined();
    expect(wallhParam(new URLSearchParams(''))).toBeUndefined();
  });

  it('withHeight rebuilds the wall bytes after the tiles are final', () => {
    const m = parseMap(['#.#']);
    m.set(1, 0, TILE_ID.Wall);
    expect(maxHeight(withHeight(m, 4))).toBe(4);
    expect(withHeight(m, undefined)).toBe(m);
  });

  it('heightBytes copies wall_top', () => {
    expect(heightBytes(parseMap(['#.']))).toEqual(new Uint8Array([CONST.WALL_TOP, 0]));
    expect(heightBytes(grid(['#.'], 3))).toEqual(new Uint8Array([48, 0]));
  });
});
