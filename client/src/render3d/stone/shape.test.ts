import { describe, expect, it } from 'vitest';
import { CONST, LIGHT_KIND, TILE_ID } from '../../generated/defs';
import { TileMap } from '../../sim/map';
import { heightAt, withHall, withHeight } from '../heights';
import { LAID, ROCK, rockWall, stoneField } from './field';
import { laid } from './laidMesh';
import { noMarks, placeMarks } from './place';
import { unplanned } from './plan';
import { CLIFF, CLIFF_NEAR, FAR_LIMIT, FOOT_TOP, LATTICE, REACH_FAR_MAX, REACH_FAR_MIN, REACH_MAX, cliffAt, farReach, floorHeight, heightIn, isColumn, keyOf, latticeOf, nearestOpen, openDist, shapeOf, stoneHeight, tallRock, tallRockBehind, wallOf } from './shape';
import { CRYSTAL_TILES, STONE_HALL, STONE_SEED, STONE_SPAWN, stoneMap } from './stoneMap';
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
  it('only climbs into the wall and reaches its own top (rock 6 cells thick, #509)', () => {
    // a cave whose west wall is the cells x 0..5, the floor from x 6 on
    const t = new Uint8Array(16 * 10).fill(TILE_ID.Wall);
    for (let z = 2; z < 8; z++) for (let x = 6; x < 14; x++) t[z * 16 + x] = TILE_ID.Floor;
    const s = shapeIn(withHeight(new TileMap(16, 10, t), 12));
    for (let z = 2.05; z < 8; z += 0.1) {
      let last = 0;
      for (const d of [0.02, 0.05, 0.1, 0.2, 0.3, 0.6, 0.9, 1.5, 2, 3, 3.9]) {
        const b = heightIn(s, 6 - d, z);
        // straight into the wall it only climbs; the steps wander with the point (measured: back by 0.10 at most, d 1.69 z 7.10), so a dip of 0.15 is allowed
        expect(b, `d ${d} z ${z}`).toBeGreaterThanOrEqual(last - 0.15);
        expect(b).toBeLessThanOrEqual(12);
        last = b;
      }
      for (const d of [4, 4.5, 5.5]) expect(heightIn(s, 6 - d, z)).toBe(12);
    }
  });
  it('climbs its cliff in steps that wander along the wall (#455, #509)', () => {
    // the near table (#455's four steps) and the far one (six, for the long reach): at one depth the rock is here at its foot and there near its top
    for (const [table, channel, at, low, high] of [[CLIFF_NEAR, 4, 0.6, 0.25, 0.5], [CLIFF, 16, 0.5, 0.4, 0.6]] as const) {
      const seen: number[] = [];
      for (let z = 0; z < 40; z += 0.25) {
        expect(cliffAt(7, 0, 3, z, table, channel)).toBe(0);
        expect(cliffAt(7, 1, 3, z, table, channel)).toBeCloseTo(1, 12);
        expect(cliffAt(7, 7, 3, z, table, channel)).toBeCloseTo(1, 12); // beyond the reach it stays at the top
        let last = 0;
        for (let t = 0; t <= 1; t += 0.05) { const c = cliffAt(7, t, 3, z, table, channel); expect(c).toBeGreaterThanOrEqual(last - 1e-12); last = c; }
        seen.push(cliffAt(7, at, 3, z, table, channel));
      }
      expect(Math.min(...seen)).toBeLessThan(low);
      expect(Math.max(...seen)).toBeGreaterThan(high);
    }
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

/** The stone page's hall with its walls 12 tiles tall, as rock all over (or with the given kinds), and its shape. */
function hallPage(kinds?: (m: TileMap) => Uint8Array, torch?: boolean) {
  const map = withHall(stoneMap(), 12, STONE_HALL), f = stoneField(map, kinds ? kinds(map) : new Uint8Array(map.w * map.h).fill(ROCK), STONE_SEED);
  const marks = placeMarks(map, f, { lights: CRYSTAL_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Crystal, x, y, wall: 1 })), spawn: STONE_SPAWN });
  // a torch on the hall's north wall (cell 36, 2), its point on that cell's south edge
  if (torch) marks.torches.push({ x: 36.5, z: 3, nx: 0, nz: 1, lightId: 1 });
  return { map, f, marks, s: shapeOf(laid(map, f, unplanned(), marks, 0, 0, -1)) };
}

describe('the height of tall rock (#509)', () => {
  it('leaves open ground as it was, along the map\'s edge too', () => {
    const { map, f, marks, s } = hallPage();
    let n = 0;
    for (let z = 0; z <= map.h * 10; z++) for (let x = 0; x <= map.w * 10; x++) {
      const px = x / 10, pz = z / 10;
      if (heightAt(map, Math.floor(px), Math.floor(pz)) > 0) continue;
      const h = heightIn(s, px, pz);
      expect(h, `${px},${pz}`).toBeLessThanOrEqual(1e-12); // the floor's own rounding rest (1.7e-18 at 3.2,3.8)
      expect(h).toBe(floorHeight(f, map, marks, px, pz));
      expect(stoneHeight(f, map, marks, px, pz)).toBe(h);
      n++;
    }
    expect(n).toBeGreaterThan(10000);
  });
  /** A rock wall cell with a reach of 0 somewhere (a torch hangs there, or masonry touches it): its face is upright in the edge, a step from the floor by design. */
  const noReach = (s: ReturnType<typeof hallPage>['s'], x: number, z: number): boolean => wallOf(s, x, z)?.reach.some((r) => r === 0) ?? false;
  it('gives one height to a point on the edge two rock cells share, whichever cell asks', () => {
    const { map, f, s } = hallPage();
    const rocky = (x: number, z: number): boolean => x < map.w && z < map.h && rockWall(f, map, x, z) && !(wallOf(s, x, z) && isColumn(wallOf(s, x, z)!));
    const n = LATTICE + 1;
    let edges = 0;
    for (let cz = 0; cz < map.h; cz++) for (let cx = 0; cx < map.w; cx++) for (const [dx, dz] of [[1, 0], [0, 1]]) {
      const nx = cx + dx, nz = cz + dz;
      if (!rocky(cx, cz) || !rocky(nx, nz) || !(tallRock(s, cx, cz) || tallRock(s, nx, nz))) continue; // (measured: the pairs with a reach of 0 agree too, so nothing is excluded)
      const a = latticeOf(s, cx, cz), b = latticeOf(s, nx, nz);
      for (let i = 0; i < n; i++) {
        // the cell's last column (row) against the next cell's first
        const ha = dx ? a[i * n + LATTICE] : a[LATTICE * n + i], hb = dx ? b[i * n] : b[i];
        expect(Math.abs(ha - hb), `${cx},${cz} to ${nx},${nz} at ${i}: ${ha} against ${hb}`).toBeLessThan(1e-4);
      }
      edges++;
    }
    expect(edges).toBeGreaterThan(200);
  });
  it('jumps by less than 1.6 across every cell edge of tall rock', () => {
    const { map, s } = hallPage();
    let edges = 0;
    for (let cz = 0; cz < map.h; cz++) for (let cx = 0; cx < map.w; cx++) {
      if (!tallRock(s, cx, cz)) continue;
      for (const t of [0.2, 0.5, 0.8]) for (const [ax, az, bx, bz] of [[cx - 0.005, cz + t, cx + 0.005, cz + t], [cx + 1 - 0.005, cz + t, cx + 1 + 0.005, cz + t], [cx + t, cz - 0.005, cx + t, cz + 0.005], [cx + t, cz + 1 - 0.005, cx + t, cz + 1 + 0.005]]) {
        if (Math.min(ax, az, bx, bz) < 0 || Math.max(ax, bx) > map.w || Math.max(az, bz) > map.h) continue; // outside the map
        if (noReach(s, Math.floor(ax), Math.floor(az)) || noReach(s, Math.floor(bx), Math.floor(bz))) continue;
        const a = heightIn(s, ax, az), b = heightIn(s, bx, bz);
        expect(Number.isFinite(a) && Number.isFinite(b)).toBe(true);
        edges++;
        // the cliff table's narrow steps are steep (a share of 0.2 of 10 tiles within 0.05 tiles); task 7 tunes the table
        expect(Math.abs(a - b), `${ax},${az}: ${a} against ${b}`).toBeLessThan(1.6);
      }
    }
    expect(edges).toBeGreaterThan(1000);
  });
  it('leans back over the cells behind the hall\'s west wall and stands full height three tiles behind it', () => {
    const { s } = hallPage();
    let leaning = 0;
    for (let i = 0; i < 20; i++) {
      const z = 3.2 + (4.6 * i) / 19, h = heightIn(s, 30 - 1.5, z);
      if (h < 11 && h > FOOT_TOP) leaning++;
      // four tiles behind (x 26) is where the lifted walls end (`withHall`): the first tall cell, on its low neighbour's foot; so 3.1, past the far reach (3 at most) and the back slope (0.85).
      // The corridor into the hall (z 8, 9) is open ground too: only where it lies 3.1 tiles off.
      if (z <= 4.8) expect(heightIn(s, 30 - 3.1, z), `z ${z}`).toBeCloseTo(12, 9);
    }
    expect(leaning).toBeGreaterThanOrEqual(10);
  });
  it('reaches the top within 3 cells of every tall rock cell, and is finite everywhere', () => {
    const band = (() => { // floor x 0..1, a tall band x 2..3, a 2-tile wall from x 4 on
      const t = new Uint8Array(10 * 12).fill(TILE_ID.Wall), tops = new Uint8Array(10 * 12);
      for (let z = 0; z < 12; z++) for (let x = 0; x < 10; x++) { if (x < 2) t[z * 10 + x] = TILE_ID.Floor; else tops[z * 10 + x] = x < 4 ? CONST.HALL_WALL_TOP : 32; }
      return new TileMap(10, 12, t, tops);
    })();
    for (const [name, map] of [['hall', hallPage().map], ['one cell', slab(7, [0, 1, 2, 4, 5, 6])], ['clump', slab(8, [0, 1, 2, 5, 6, 7])], ['band', band]] as const) {
      const s = shapeIn(map);
      let cells = 0;
      for (let cz = 0; cz < map.h; cz++) for (let cx = 0; cx < map.w; cx++) {
        const l = latticeOf(s, cx, cz);
        expect(l.length).toBe((LATTICE + 1) ** 2);
        expect(l.every(Number.isFinite), `${name} ${cx},${cz}`).toBe(true);
        if (!tallRock(s, cx, cz)) continue;
        cells++;
        let top = 0;
        for (let j = Math.max(0, cz - 3); j <= Math.min(map.h - 1, cz + 3); j++) for (let i = Math.max(0, cx - 3); i <= Math.min(map.w - 1, cx + 3); i++) top = Math.max(top, ...latticeOf(s, i, j));
        // the hall's east wall (x 51) is one tall cell beside a 2-tile one: its foot from open ground is longer than it is wide, and the cliff climbs over it, so it peaks below 12 (measured 10.409 at worst, within 3 cells)
        expect(top, `${name} ${cx},${cz}`).toBeGreaterThanOrEqual(name === 'hall' && cx === 51 ? 10.4 : 12 - 1e-6);
      }
      expect(cells, name).toBeGreaterThan(0);
    }
    const { s } = hallPage();
    expect(latticeOf(s, 30, 8).every((h) => h === 0)).toBe(true); // open ground as 0
    expect(latticeOf(s, 28, 5)[3 * (LATTICE + 1) + 4]).toBeCloseTo(heightIn(s, 28 + 4 / LATTICE, 5 + 3 / LATTICE), 5);
  });
  it('stands full height against masonry', () => {
    // rock west of x 36, laid from there: the border crosses the hall's north wall
    const { map, f, s } = hallPage((m) => Uint8Array.from({ length: m.w * m.h }, (_, i) => (i % m.w < 36 ? ROCK : LAID)));
    let edges = 0;
    for (let cz = 0; cz < map.h; cz++) for (let cx = 0; cx < map.w; cx++) {
      if (!tallRock(s, cx, cz)) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cx + dx, nz = cz + dz;
        if (heightAt(map, nx, nz) <= FOOT_TOP || rockWall(f, map, nx, nz)) continue;
        for (const t of [0.3, 0.5, 0.7]) {
          // a hair inside the rock cell, on the shared edge
          const x = dx ? cx + (dx > 0 ? 1 - 1e-9 : 1e-9) : cx + t, z = dz ? cz + (dz > 0 ? 1 - 1e-9 : 1e-9) : cz + t;
          expect(heightIn(s, x, z), `${x},${z}`).toBeCloseTo(12, 6);
          edges++;
        }
      }
    }
    expect(edges).toBeGreaterThan(5);
  });
  it('keeps the rock hewn upright where a torch hangs on the hall\'s wall', () => {
    const { s } = hallPage(undefined, true);
    for (const x of [36.5, 36.5 - PLATE_W / 2, 36.5 + PLATE_W / 2]) {
      const h = heightIn(s, x, 3 - 0.01);
      expect(h).toBeGreaterThanOrEqual(FOOT_TOP);
      expect(h).toBeLessThan(12);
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

describe('a tall rock cell that wallOf leaves null (#509)', () => {
  // shortcut: no real map makes every corner's lean 0 around one rock cell (the rock amount smooths a cell or more into masonry), so the null is forced into the shape's cache
  it('stands as an upright block when it has a lower neighbour: its open edge is as tall as its middle', () => {
    const m = slab(5, [0]), s = shapeIn(m);
    s.walls.set(keyOf(s, 1, 1), null);
    expect(tallRock(s, 1, 1)).toBe(true);
    expect(wallOf(s, 1, 1)).toBeNull();
    expect(tallRockBehind(s, 1, 1)).toBe(false);
    expect(tallRockBehind(s, 2, 1)).toBe(true);
    for (const [x, z] of [[1.5, 1.5], [1.001, 1.5], [1.5, 1.001], [1.999, 1.999]]) expect(heightIn(s, x, z), `${x},${z}`).toBe(12);
  });
});
