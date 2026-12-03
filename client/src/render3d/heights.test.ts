import { describe, expect, it } from 'vitest';
import { CONST, TILE_ID } from '../generated/defs';
import { TileMap, wallTopsOf } from '../sim/map';
import { floorAt, heightAt, heightBytes, maxHeight, topIn, wallOf, wallhParam, hallhParam, withHall, withHeight } from './heights';
import { parseMap } from './demoMap';
import { HALL_H, HALL_W, WALL, hallMap } from './lichStage';
import { STONE_HALL, stoneMap } from './stone/stoneMap';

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

describe('withHall (#454)', () => {
  const hall = { x: WALL, z: WALL, w: HALL_W, h: HALL_H };
  it('hallhParam reads hallh as wallh reads wallh', () => {
    expect(hallhParam(new URLSearchParams('hallh=12'))).toBe(12);
    expect(hallhParam(new URLSearchParams('hallh=0'))).toBeUndefined();
    expect(hallhParam(new URLSearchParams('wallh=12'))).toBeUndefined();
  });
  it('no hallh: the map itself', () => {
    const m = hallMap([]);
    expect(withHall(m, undefined, hall)).toBe(m);
  });
  it('lifts the hall\'s ring and filler and leaves the floor', () => {
    const m = withHall(hallMap([]), 12, hall);
    expect(m.maxTop).toBe(192);
    expect(heightAt(m, 1, 1)).toBe(12); // 4 tiles from the hall: the filler's edge; the wall's outermost tile (5) stays 2
    expect(heightAt(m, 0, 0)).toBe(2);
    expect(heightAt(m, 1, 10)).toBe(12);
    expect(heightAt(m, WALL + HALL_W, 10)).toBe(12);
    expect(heightAt(m, 10, 10)).toBe(0);
    expect(heightAt(m, 5, 5)).toBe(0);
  });
  it('on the stone map the passages\' and the room below\'s walls stay 2', () => {
    const m = withHall(stoneMap(), 12, STONE_HALL);
    expect(heightAt(m, STONE_HALL.x, STONE_HALL.z - 1)).toBe(12);
    expect(heightAt(m, 30, 16)).toBe(12);
    expect(heightAt(m, 25, 7)).toBe(2);
    expect(heightAt(m, 25, 12)).toBe(2);
    expect(heightAt(m, 29, 20)).toBe(2);
    expect(heightAt(m, 43, 20)).toBe(2);
    expect(heightAt(m, 36, 16)).toBe(0);
    // distance 2 and next to floor: not filler, not ring
    expect(heightAt(m, 29, 17)).toBe(2);
    expect(heightAt(m, 28, 7)).toBe(2);
    expect(heightAt(m, 52, 5)).toBe(2);
    // distance 2 with no open cell near: filler, lifted
    expect(heightAt(m, 44, 17)).toBe(12);
  });
});
