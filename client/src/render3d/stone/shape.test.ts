import { describe, expect, it } from 'vitest';
import { CONST, LIGHT_KIND, TILE_ID } from '../../generated/defs';
import { TileMap } from '../../sim/map';
import { heightAt, withHeight } from '../heights';
import { LAID, ROCK, stoneField } from './field';
import { laid } from './laidMesh';
import { noMarks, placeMarks } from './place';
import { unplanned } from './plan';
import { FAR_LIMIT, REACH_FAR_MAX, REACH_FAR_MIN, REACH_MAX, cliffAt, farReach, floorHeight, nearestOpen, openDist, shapeOf, stoneHeight, tallRock } from './shape';
import { CRYSTAL_TILES, STONE_SEED, STONE_SPAWN, stoneMap } from './stoneMap';
import { PLATE_H, PLATE_W, PLATE_Y } from '../torch/torch';

/** The wall height every test map is built with (the server's default). */
const WALL_H = CONST.WALL_TOP / 16;

/** A cave of 8 by 6 cells in solid rock, with a lone wall cell at (4, 4) and a group of two at (7, 5) and (8, 5). */
function cave(): TileMap {
  const m = new TileMap(12, 10, new Uint8Array(120).fill(TILE_ID.Wall));
  for (let z = 2; z < 8; z++) for (let x = 2; x < 10; x++) m.set(x, z, TILE_ID.Floor);
  for (const [x, z] of [[4, 4], [7, 5], [8, 5]]) m.set(x, z, TILE_ID.Wall);
  return m;
}
const rock = (m: TileMap, seed = 7) => stoneField(m, new Uint8Array(m.w * m.h).fill(ROCK), seed);

/** The stone page's level as all rock, with the marks of its crystals: puddles and crevices. */
function rockLevel() {
  const map = stoneMap(), f = rock(map, STONE_SEED);
  const marks = placeMarks(map, f, { lights: CRYSTAL_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Crystal, x, y, wall: 1 })), spawn: STONE_SPAWN });
  return { map, f, marks };
}

describe('stoneHeight', () => {
  it('is 0 on the open edge of a wall cell and WALL_H one cell deep', () => {
    const m = cave(), f = rock(m), none = noMarks();
    for (let t = 0.05; t < 1; t += 0.1) {
      // the west wall (cell 1, z) meets the cave at x = 2; the north wall (x, 1) at z = 2
      for (const z of [3, 5, 6]) {
        expect(stoneHeight(f, m, none, 2, z + t)).toBeCloseTo(0, 9);
        expect(stoneHeight(f, m, none, 2 - 1e-9, z + t)).toBeCloseTo(0, 6);
        expect(stoneHeight(f, m, none, 1, z + t)).toBe(WALL_H);
        expect(stoneHeight(f, m, none, 0.5, z + t)).toBe(WALL_H);
      }
      expect(stoneHeight(f, m, none, 5 + t, 2 - 1e-9)).toBeCloseTo(0, 6);
      expect(stoneHeight(f, m, none, 5 + t, 1)).toBe(WALL_H);
    }
    // in between it rises all the way, more gently at the foot than above
    // in between it rises from the edge itself all the way, gently at the foot: within the longest reach
    for (const z of [3.5, 5.5, 6.25]) {
      const up = Array.from({ length: Math.round(REACH_MAX * 100) + 2 }, (_, i) => stoneHeight(f, m, none, 2 - i / 100, z));
      expect(up[1]).toBeGreaterThan(0);
      expect(up[2]).toBeLessThan(0.2);
      for (let i = 1; i < up.length; i++) expect(up[i]).toBeGreaterThanOrEqual(up[i - 1]);
      expect(up.filter((h) => h > 0.05 && h < WALL_H - 0.05).length).toBeGreaterThan(5); // a slope, not a step
      expect(up[up.length - 1]).toBe(WALL_H);
    }
  });

  it('the rock is hewn upright where a torch hangs', () => {
    // a torch on the north wall cell (5, 1): its point on that cell's edge, the normal into the cave
    const m = cave(), f = rock(m), none = noMarks(), hewn = { ...noMarks(), torches: [{ x: 5.5, z: 2, nx: 0, nz: 1, lightId: 1 }] };
    for (const x of [5.5, 5.5 - PLATE_W / 2, 5.5 + PLATE_W / 2]) {
      expect(stoneHeight(f, m, hewn, x, 2 - 0.02)).toBeGreaterThanOrEqual(PLATE_Y + PLATE_H / 2);
      expect(stoneHeight(f, m, none, x, 2 - 0.02)).toBeLessThan(PLATE_Y - PLATE_H / 2);
    }
    // two tiles along the wall the rock is as it was
    for (let d = 0.02; d < 1; d += 0.07) expect(stoneHeight(f, m, hewn, 7.5, 2 - d)).toBe(stoneHeight(f, m, none, 7.5, 2 - d));
  });

  it('is equal on both sides of every shared cell edge', () => {
    const m = cave(), f = rock(m), none = noMarks(), e = 1e-5;
    let walls = 0;
    for (let z = 1; z < m.h - 1; z++) for (let x = 1; x < m.w - 1; x++) for (let t = 0.03; t < 1; t += 0.047) {
      // the cell's west edge and its north edge
      for (const [ax, az, bx, bz] of [[x - e, z + t, x + e, z + t], [x + t, z - e, x + t, z + e]]) {
        const a = stoneHeight(f, m, none, ax, az), b = stoneHeight(f, m, none, bx, bz);
        expect(Math.abs(a - b), `edge at ${ax},${az}: ${a} against ${b}`).toBeLessThan(0.01);
        if (a > 0.1) walls++;
      }
    }
    expect(walls).toBeGreaterThan(500);
  });
});

describe('a rock wall taller than 2 tiles', () => {
  const tall = (h: number) => {
    const m = withHeight(cave(), h);
    return { m, f: rock(m) };
  };
  it('only climbs into the wall and reaches its own top', () => {
    const none = noMarks(), high = tall(12);
    // the cave's west wall (the cells x 1, floor from x 2 on), along it
    for (let z = 2.05; z < 8; z += 0.1) {
      expect(stoneHeight(high.f, high.m, none, 1, z)).toBe(12);
      let last = 0;
      for (const d of [0.02, 0.05, 0.1, 0.2, 0.3, 0.6, 0.9]) {
        const b = stoneHeight(high.f, high.m, none, 2 - d, z);
        expect(b).toBeGreaterThanOrEqual(last - 1e-9); // straight into the wall it only climbs
        expect(b).toBeLessThanOrEqual(12);
        last = b;
      }
    }
  });
  it('climbs its cliff in steps that wander along the wall (#455)', () => {
    const at: number[] = [];
    for (let z = 0; z < 40; z += 0.25) {
      expect(cliffAt(7, 0, 3, z)).toBe(0);
      expect(cliffAt(7, 1, 3, z)).toBeCloseTo(1, 12);
      let last = 0;
      for (let t = 0; t <= 1; t += 0.05) { const c = cliffAt(7, t, 3, z); expect(c).toBeGreaterThanOrEqual(last - 1e-12); last = c; }
      at.push(cliffAt(7, 0.6, 3, z));
    }
    // at one depth the rock is here at its foot and there near its top: bulges and dips
    expect(Math.min(...at)).toBeLessThan(0.25);
    expect(Math.max(...at)).toBeGreaterThan(0.5);
  });
});

/** Solid rock, floor along the west and north edge; the cells x 1..5 are 12 tiles tall, x 6.. are 2 tiles. */
const step = () => {
  const t = new Uint8Array(16 * 12).fill(TILE_ID.Wall), tops = new Uint8Array(16 * 12);
  for (let z = 0; z < 12; z++) for (let x = 0; x < 16; x++) { if (x === 0 || z === 0) t[z * 16 + x] = TILE_ID.Floor; else tops[z * 16 + x] = x <= 5 ? CONST.HALL_WALL_TOP : 32; }
  const m = new TileMap(16, 12, t, tops);
  return { m, f: rock(m) };
};
/** The shape of a map's rock, as the mesh asks for it. */
const shapeIn = (m: TileMap) => shapeOf(laid(m, rock(m), unplanned(), noMarks(), 0, 0, -1));
/** A map of `w` by 12 cells, all rock 12 tiles tall except the floor columns `floors`. */
function slab(w: number, floors: number[]): TileMap {
  const t = new Uint8Array(w * 12).fill(TILE_ID.Wall);
  for (let z = 0; z < 12; z++) for (const x of floors) t[z * w + x] = TILE_ID.Floor;
  return withHeight(new TileMap(w, 12, t), 12);
}

describe('the distance to open ground and the reach (#509)', () => {
  it('is the distance to the nearest open cell as a rectangle', () => {
    const m = withHeight(cave(), 12), s = shapeIn(m);
    expect(openDist(s, 2, 4.5)).toBe(0);
    expect(openDist(s, 1.5, 4.5)).toBeCloseTo(0.5, 12);
    expect(openDist(s, 1, 4.5)).toBe(1);
    expect(openDist(s, 1, 1)).toBeCloseTo(Math.SQRT2, 12);
    expect(nearestOpen(s, 1, 1)).toEqual([2, 2]);
    expect(tallRock(s, 1, 4)).toBe(true);
    expect(tallRock(s, 3, 4)).toBe(false);
    // five cells deep, and a point whose only lower neighbour lies outside the map
    const st = shapeIn(step().m);
    expect(openDist(st, 6.5, 6.5)).toBe(Infinity);
    expect(nearestOpen(st, 6.5, 6.5)).toBeNull();
    expect(openDist(shapeIn(slab(3, [])), 0.5, 5.5)).toBe(Infinity);
  });
  it('has a reach that is bounded, thin in a thin wall, long at a thick one, 0 at masonry and continuous', () => {
    const s = shapeIn(slab(9, [0, 1, 2, 3, 5, 6, 7, 8]));
    expect(farReach(s, 4.5, 6.5)).toBeLessThanOrEqual(FAR_LIMIT * 0.5);
    const thick = shapeIn(slab(20, [4, 11]));
    expect(farReach(thick, 5, 6.5)).toBeGreaterThanOrEqual(REACH_FAR_MIN * FAR_LIMIT);
    // rock in x 5..13 of a slab, masonry (laid) from x 14 on: a corner inside the masonry (the rock amount smooths over a cell or so) has no reach
    const m = slab(20, [4]), kinds = new Uint8Array(20 * 12).fill(ROCK);
    for (let z = 0; z < 12; z++) for (let x = 14; x < 20; x++) kinds[z * 20 + x] = LAID;
    const ms = shapeOf(laid(m, stoneField(m, kinds, 7), unplanned(), noMarks(), 0, 0, -1));
    expect(farReach(ms, 17, 6)).toBe(0);
    for (let z = 0; z < 12; z++) for (const x of [5, 6, 7, 9.5, 12, 13.5]) expect(farReach(ms, x, z + 0.5)).toBeLessThanOrEqual(REACH_FAR_MAX);
    // continuity across cell edges along three lines
    const lines: [number, number, number, number][] = [[4.5, 6.3, 1, 0], [6.4, 3, 0, 1], [5, 3, 1, 1]];
    for (const [x0, z0, dx, dz] of lines) for (let i = 0; i < 400; i++) {
      const x = x0 + dx * i * 0.017, z = z0 + dz * i * 0.017;
      expect(Math.abs(farReach(thick, x + 0.01, z + 0.01) - farReach(thick, x, z)), `at ${x},${z}`).toBeLessThan(0.05);
    }
  });
});

describe('a tall rock wall beside a lower one', () => {
  it('never dips below the lower wall\'s top where that wall is level', () => {
    const { m, f } = step(), none = noMarks();
    for (const z of [3.2, 5.5, 8.7]) for (let x = 5; x < 7; x += 0.01) expect(stoneHeight(f, m, none, x, z), `x ${x} z ${z}`).toBeGreaterThanOrEqual(2 - 1e-9);
  });
  it('starts on the lower wall\'s own surface along their shared edge, down to the floor at the corner (#455)', () => {
    const { m, f } = step(), none = noMarks();
    let sloped = 0;
    for (let z = 1; z <= 2; z += 0.01) {
      const lowSide = stoneHeight(f, m, none, 6 + 1e-9, z), tallSide = stoneHeight(f, m, none, 6 - 1e-9, z);
      expect(tallSide, `z ${z}`).toBeCloseTo(lowSide, 5);
      if (lowSide > 0.01 && lowSide < 1.99) sloped++;
    }
    expect(sloped).toBeGreaterThan(5); // the edge crosses the lower wall's foot
    expect(stoneHeight(f, m, none, 6 - 1e-9, 1 + 1e-9)).toBeCloseTo(0, 3);
  });
  it('has no fold where the nearest foot changes sides (#455)', () => {
    const { m, f } = step(), none = noMarks();
    // near the corner (6, 1) of the cell (5, 1), across the line where the north foot and the east foot are equally near
    for (const d of [0.02, 0.04, 0.06]) expect(Math.abs(stoneHeight(f, m, none, 6 - d - 0.005, 1 + d) - stoneHeight(f, m, none, 6 - d, 1 + d + 0.005)), `d ${d}`).toBeLessThan(0.2);
  });
});

describe('floorHeight', () => {
  it('is 0 or below everywhere on open ground, of rock and of laid stone', () => {
    const { map, f, marks } = rockLevel();
    const laid = stoneField(map, null, STONE_SEED), none = noMarks();
    let low = 0, laidLow = 0;
    for (let z = 0.013; z < map.h; z += 0.21) for (let x = 0.017; x < map.w; x += 0.19) {
      if (heightAt(map, Math.floor(x), Math.floor(z)) > 0) continue;
      const h = floorHeight(f, map, marks, x, z), l = floorHeight(laid, map, none, x, z);
      expect(h).toBeLessThanOrEqual(0);
      expect(l).toBeLessThanOrEqual(0);
      low = Math.min(low, h); laidLow = Math.min(laidLow, l);
      expect(stoneHeight(f, map, marks, x, z)).toBe(h);
    }
    expect(low).toBeLessThan(-0.03); // uneven
    expect(low).toBeGreaterThan(-0.5);
    expect(laidLow).toBeLessThan(-0.04); // a sunk block
  });

  it('lies lower in a basin\'s centre than at its rim, and about the crevice\'s depth on its line', () => {
    // a puddle and a crevice of two pieces with a branch, in the cave
    const map = cave(), f = rock(map), marks = noMarks();
    marks.puddles.push({ x: 3.2, z: 6.3, r: 0.6 });
    marks.crevices.push({ pts: [[5.3, 2.8], [6.4, 3.9], [8.2, 3.6]], branch: [[6.4, 3.9, 6, 4.7]], width: 0.08, depth: 0.3 });
    for (const p of marks.puddles) {
      const mid = floorHeight(f, map, marks, p.x, p.z);
      for (let a = 0; a < 6; a++) expect(mid).toBeLessThan(floorHeight(f, map, marks, p.x + Math.cos(a) * p.r, p.z + Math.sin(a) * p.r) - 0.02);
    }
    for (const c of marks.crevices) {
      const segs = [...c.pts.slice(1).map((q, i) => [...c.pts[i], ...q]), ...c.branch];
      for (const [x0, z0, x1, z1] of segs) for (const t of [0.2, 0.5, 0.8]) {
        const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t, h = floorHeight(f, map, marks, x, z);
        expect(h).toBeLessThanOrEqual(-c.depth);
        expect(h).toBeGreaterThan(-c.depth - 0.1);
        // a width beside the line the floor is back up
        const len = Math.hypot(x1 - x0, z1 - z0), nx = -(z1 - z0) / len, nz = (x1 - x0) / len;
        expect(floorHeight(f, map, marks, x + nx * c.width * 1.5, z + nz * c.width * 1.5)).toBeGreaterThan(-0.1);
      }
    }
  });
});
