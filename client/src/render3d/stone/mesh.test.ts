import { describe, expect, it, vi } from 'vitest';
import { CONST, LIGHT_KIND, TILE_ID } from '../../generated/defs';
import { TileMap, wallTopsOf } from '../../sim/map';
import { inDipMesh } from '../dips/shape';
import { heightAt } from '../heights';
import { LEVEL_STEP, floorBlockAt, ironPx, type Block } from './blocks';
import { GRATE_DEPTH } from './laidMesh';
import { FACE_W, FLAG, PAGE, SLOT_H_SCALE, decodeRelief } from './format';
import { paintGroundRows } from './paint';
import { CHUNK, KIND, SIDE_STEP } from './grid';
import { stoneField } from './field';
import { buildStoneChunk, type StoneArrays } from './mesh';
import { noMarks, placeMarks, type Marks } from './place';
import { planSheets, slotZ } from './plan';
import { FOOT_TOP, floorHeight, latticeOf, openDist, shapeOf, tallRock, wallOf } from './shape';
import { CRYSTAL_TILES, STONE_HALL, STONE_SEED, STONE_SPAWN, TORCH_TILES, stoneMap, zoneKinds } from './stoneMap';
import { ROCK } from './field';
import { withHall } from '../heights';
import { buildChunk as buildWorldChunk } from '../worldMesh';
import { laid } from './laidMesh';
import { unplanned } from './plan';

/** The wall height every test map is built with (the server's default). */
const WALL_H = CONST.WALL_TOP / 16;

// Heavy painting and meshing: well over vitest's 5 s default on a loaded machine (#402).
vi.setConfig({ testTimeout: 30_000 });

/** The most triangles a chunk of 16 by 16 cells of laid floor may have (measured: 6 022, 24 a cell; the flat floor had 512). */
const LAID_CHUNK_TRIS = 6600;
/**
 * The same for the stone page's chunks with a floor piece, each with a crevice's groove in its room: the mosaic and a grate (measured:
 * 9 946, of them 1 014 the groove), and the circle, whose dark rings lie a step lower (measured: 13 873, of them 880 the groove; 7 843
 * with level rings and a painted crevice).
 */
const PIECE_CHUNK_TRIS = 10900, CIRCLE_CHUNK_TRIS = 15200;
/** The most triangles a crevice of two pieces and a branch, 9 tiles of line, may add to a chunk of laid floor (measured: 3 888). */
const CREVICE_TRIS = 4300;
/** What the mosaic's chunk measures: 8 914 for the laid stone, 18 more for the grate's wider shaft and its iron, 1 014 for the crevice's groove. The mesh of laid stone has not moved. */
const MOSAIC_CHUNK_TRIS = 9946;
/**
 * The most triangles a chunk of the stone page's caves may have (measured: 3 877, 5 238 with the passage's laid half, 4 830 and 3 834), and the
 * whole page of ten chunks as rock (measured: 25 335; as laid stone it has 59 215).
 */
const ROCK_CHUNK_TRIS = 5800, ROCK_PAGE_TRIS = 28000;

/** A 3 by 3 floor with a wall in the middle. */
function ring() {
  const m = new TileMap(3, 3, new Uint8Array(9).fill(TILE_ID.Floor));
  m.set(1, 1, TILE_ID.Wall);
  return m;
}
const floorMap = (w: number, h: number): TileMap => new TileMap(w, h, new Uint8Array(w * h).fill(TILE_ID.Floor));
const SEED = 7;
const build = (m: TileMap, cx = 0, cz = 0, marks: Marks = noMarks()): { a: StoneArrays; plan: ReturnType<typeof planSheets> } => {
  const plan = planSheets(m);
  return { a: buildStoneChunk(m, stoneField(m, null, SEED), plan, marks, cx, cz), plan };
};
type V = { p: number[]; n: number[]; sheet: number[]; A: number[]; B: number[]; kind: number; push: number[]; dark: number };
const vertex = (a: StoneArrays, i: number): V => ({
  push: [a.push[i * 2], a.push[i * 2 + 1]], dark: a.dark[i],
  p: [a.position[i * 3], a.position[i * 3 + 1], a.position[i * 3 + 2]], n: [a.normal[i * 3], a.normal[i * 3 + 1], a.normal[i * 3 + 2]],
  sheet: [a.sheet[i * 3], a.sheet[i * 3 + 1], a.sheet[i * 3 + 2]], A: [a.faceA[i * 3], a.faceA[i * 3 + 1], a.faceA[i * 3 + 2]], B: [a.faceB[i * 3], a.faceB[i * 3 + 1], a.faceB[i * 3 + 2]],
  kind: a.kind[i],
});
const vertices = (a: StoneArrays): V[] => Array.from({ length: a.count }, (_, i) => vertex(a, i));
const triangles = (a: StoneArrays): V[][] => Array.from({ length: a.index.length / 3 }, (_, t) => [vertex(a, a.index[t * 3]), vertex(a, a.index[t * 3 + 1]), vertex(a, a.index[t * 3 + 2])]);

/** The stone page's level with its marks (a circle, a mosaic, a grate, a chasm), all laid; built once for the file (no test changes it). */
let level: ReturnType<typeof makeLevel> | undefined;
function makeLevel() {
  const map = stoneMap(), f = stoneField(map, null, STONE_SEED);
  const marks = placeMarks(map, f, { lights: TORCH_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Torch, x, y, wall: 1 })), spawn: STONE_SPAWN });
  const plan = planSheets(map);
  return { map, f, marks, chunk: (cx: number, cz: number): StoneArrays => buildStoneChunk(map, f, plan, marks, cx, cz) };
}
const stoneLevel = () => (level ??= makeLevel());

describe('buildStoneChunk', () => {
  it('builds triangles wound to their normals, a flat top on a wall and nothing but stone kinds', () => {
    const { a } = build(ring());
    expect(a.index.length % 3).toBe(0);
    expect(a.count).toBeLessThan(a.index.length); // the triangles of a flat piece share their vertices
    expect(Math.max(...a.index)).toBe(a.count - 1);
    expect(Array.from(a.push).every((x) => Math.abs(x) < 0.5)).toBe(true);
    for (const t of triangles(a)) {
      const [p, q, r] = t.map((v) => v.p), e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      expect(c[0] * t[0].n[0] + c[1] * t[0].n[1] + c[2] * t[0].n[2]).toBeGreaterThan(0);
      expect(Math.hypot(...t[0].n)).toBeCloseTo(1, 5);
    }
    // the top: one quad at y = WALL_H over the cell (1, 1), normal up
    const top = vertices(a).filter((v) => v.kind === KIND.top);
    expect(top.length).toBe(4);
    for (const v of top) {
      expect(v.p[1]).toBe(WALL_H);
      expect(v.n).toEqual([0, 1, 0]);
    }
  });

  it('lets no floor vertex rise above 0 and no wall vertex leave its cell', () => {
    const { a } = build(ring());
    let floors = 0, faces = 0;
    for (const v of vertices(a)) {
      if (v.kind === KIND.floor) { floors++; expect(v.p[1]).toBeLessThanOrEqual(0); expect(v.p[1]).toBeGreaterThan(-0.2); }
      if (v.kind !== KIND.face) continue;
      faces++;
      for (const c of [v.p[0], v.p[2]]) { expect(c).toBeGreaterThanOrEqual(1); expect(c).toBeLessThanOrEqual(2); }
      expect(v.p[1]).toBeLessThanOrEqual(WALL_H);
    }
    expect(floors).toBeGreaterThan(100);
    expect(faces).toBeGreaterThan(100);
    // the stone page's level: walls in rows, inner corners, a grate, pieces and a chasm
    const { map, chunk } = stoneLevel();
    let low = 0;
    for (const [cx, cz] of [[2, 0], [3, 0], [2, 1]]) for (const v of vertices(chunk(cx, cz))) {
      if (v.kind === KIND.floor) { expect(v.p[1]).toBeLessThanOrEqual(0); low = Math.min(low, v.p[1]); }
      if (v.kind !== KIND.face) continue;
      // one of the cells the point touches is a wall
      const e = 1e-6;
      expect([[e, e], [-e, e], [e, -e], [-e, -e]].some(([dx, dz]) => heightAt(map, Math.floor(v.p[0] + dx), Math.floor(v.p[2] + dz)) > 0)).toBe(true);
    }
    expect(low).toBeLessThan(-0.2); // the grate's shaft
  });

  it('draws a wall\'s foot below 0 only beside laid floor: the dip mesh has its own skirt in that plane', () => {
    // a wall over a chasm at x = 1, and a wall over plain floor at x = 5
    const m = floorMap(7, 3);
    m.set(1, 0, TILE_ID.Wall); m.set(1, 1, TILE_ID.Chasm); m.set(5, 0, TILE_ID.Wall);
    const faces = vertices(build(m).a).filter((v) => v.kind === KIND.face);
    expect(Math.min(...faces.filter((v) => v.p[0] <= 2).map((v) => v.p[1]))).toBe(0);
    expect(Math.min(...faces.filter((v) => v.p[0] >= 5).map((v) => v.p[1]))).toBeLessThan(0);
  });

  it('gives a higher block a skirt that faces the lower one beside it', () => {
    const m = floorMap(16, 16), f = stoneField(m, null, SEED), none = noMarks();
    const tris = triangles(build(m).a);
    const lowest = (b: Block): number => (b.level - 1) * LEVEL_STEP - Math.abs(b.tilt[0]) * (b.u1 - b.u0) - Math.abs(b.tilt[1]) * (b.v1 - b.v0);
    let pairs = 0;
    for (let v = 3; v < 500; v += 5) for (let u = 3; u < 500; u++) {
      const l = floorBlockAt(f, m, none, u, v)!, r = floorBlockAt(f, m, none, u + 1, v)!;
      if (l.id === r.id) continue;
      // one of the two lies wholly above the other's level: `hi` and `lo`, and the x the skirt must face
      const [hi, lo, nx] = lowest(l) > (r.level - 1) * LEVEL_STEP ? [l, r, 1] : lowest(r) > (l.level - 1) * LEVEL_STEP ? [r, l, -1] : [null, null, 0];
      if (!hi || !lo) continue;
      pairs++;
      const x = (u + 1) / 32, z = (v + 0.5) / 32;
      const skirt = tris.filter((t) => t[0].n[0] === nx && t.every((c) => Math.abs(c.p[0] - x) < 1e-6) && Math.min(...t.map((c) => c.p[2])) <= z && Math.max(...t.map((c) => c.p[2])) >= z).flat();
      expect(skirt.length, `skirt at px ${u + 1},${v}`).toBeGreaterThan(0);
      // it reaches from the higher block's edge down to the lower one's, and is the floor's kind
      expect(skirt[0].kind).toBe(KIND.floor);
      expect(Math.max(...skirt.map((c) => c.p[1]))).toBeGreaterThanOrEqual(lowest(hi) - 1e-6);
      expect(Math.min(...skirt.map((c) => c.p[1]))).toBeLessThanOrEqual((lo.level - 1) * LEVEL_STEP + 1e-6);
    }
    expect(pairs).toBeGreaterThan(30);
  });

  it('leaves no gap between cells and chunks: every edge of the floor has a twin', () => {
    const edgesOf = (list: StoneArrays[]): Map<string, number> => {
      const edges = new Map<string, number>(), key = (p: number[]): string => p.map((c) => Math.round(c * 1e5)).join(',');
      for (const a of list) for (const t of triangles(a)) {
        if (t[0].kind !== KIND.floor) continue;
        for (let i = 0; i < 3; i++) {
          const k = [key(t[i].p), key(t[(i + 1) % 3].p)].sort().join(' ');
          edges.set(k, (edges.get(k) ?? 0) + 1);
        }
      }
      return edges;
    };
    // two chunks of open floor: an edge without a twin lies on the map's border
    const m = floorMap(32, 16), plan = planSheets(m), f = stoneField(m, null, SEED);
    let open = 0;
    for (const [k, n] of edgesOf([0, 1].map((cx) => buildStoneChunk(m, f, plan, noMarks(), cx, 0)))) {
      if (n % 2 === 0) continue;
      open++;
      const [p, q] = k.split(' ').map((s) => s.split(',').map((c) => Number(c) / 1e5));
      expect((p[0] === q[0] && (p[0] === 0 || p[0] === 32)) || (p[2] === q[2] && (p[2] === 0 || p[2] === 16)), `open edge ${k}`).toBe(true);
    }
    expect(open).toBeGreaterThan(96);
    // round the circle, the mosaic and the grate: the same, away from walls, the dip mesh and the chunks not built here
    const { map, marks, chunk } = stoneLevel();
    expect(marks.grates.length).toBeGreaterThan(0);
    for (const [k, n] of edgesOf([[2, 0], [3, 0], [2, 1], [3, 1]].map(([cx, cz]) => chunk(cx, cz)))) {
      if (n % 2 === 0) continue;
      const [p, q] = k.split(' ').map((s) => s.split(',').map((c) => Number(c) / 1e5));
      const x = (p[0] + q[0]) / 2, z = (p[2] + q[2]) / 2, e = 1e-3;
      if (marks.grates.some((g) => Math.abs(x - g.x) < 0.5 && Math.abs(z - g.z) < 0.5) && p[1] < -LEVEL_STEP - 0.01 && q[1] < -LEVEL_STEP - 0.01) continue; // a bar's end and underside, in the shaft below the flush floor
      const other = [[e, e], [-e, e], [e, -e], [-e, -e]].some(([dx, dz]) => heightAt(map, Math.floor(x + dx), Math.floor(z + dz)) > 0 || inDipMesh(map, Math.floor(x + dx), Math.floor(z + dz)));
      expect(other || x < 32 + e || x > 64 - e, `open edge ${k}`).toBe(true);
    }
  });

  it(`keeps a chunk of laid floor under ${LAID_CHUNK_TRIS} triangles`, () => {
    const { a } = build(floorMap(16, 16));
    expect(a.index.length / 3).toBeLessThan(LAID_CHUNK_TRIS);
    expect(a.index.length / 3).toBeGreaterThan(16 * 16 * 2); // blocks, not one quad a cell
    // the stone page's chunks with the mosaic and a grate, and with the circle
    expect(stoneLevel().chunk(3, 0).index.length / 3).toBeLessThan(PIECE_CHUNK_TRIS);
    expect(stoneLevel().chunk(2, 1).index.length / 3).toBeLessThan(CIRCLE_CHUNK_TRIS);
  });

  it('lays the ground under a floor piece level: every stone at its piece\'s level, only a circle\'s dark rings a step lower', () => {
    const { map, f, marks } = stoneLevel();
    expect(marks.pieces.map((p) => p.kind).sort()).toEqual(['circle', 'mosaic']);
    const bad: string[] = []; // px whose level, tilt or height is wrong
    for (const p of marks.pieces) {
      const cu = p.x * 32, cv = p.z * 32, R = p.r * 32;
      let low = 0, high = 0;
      for (let v = Math.floor(cv - R) - 2; v < cv + R + 2; v++) for (let u = Math.floor(cu - R) - 2; u < cu + R + 2; u++) {
        if (Math.hypot(u + 0.5 - cu, v + 0.5 - cv) >= R + 1) continue;
        const b = floorBlockAt(f, map, marks, u, v)!, dark = p.kind === 'circle' && b.piece !== undefined && b.stone === 1;
        // (the stone page's pieces lie away from dips: the piece's level is flush; so is every slab that touches it)
        if (b.level !== (dark ? -1 : 0) || b.tilt[0] !== 0 || b.tilt[1] !== 0 || Math.abs(floorHeight(f, map, marks, (u + 0.5) / 32, (v + 0.5) / 32) - (b.level - 1) * LEVEL_STEP) > 5e-7) bad.push(`${u},${v}`);
        if (dark) low++; else if (b.piece) high++;
      }
      expect(high).toBeGreaterThan(1000);
      expect(low > 1000).toBe(p.kind === 'circle');
    }
    expect(bad).toEqual([]);
  });

  it('cuts no stone of a floor piece by a slab outside it: inside a piece every top is level, and a step lies only between two rings', () => {
    const { map, f, marks, chunk } = stoneLevel();
    let tops = 0, steps = 0;
    for (const p of marks.pieces) for (const t of triangles(chunk(Math.floor(p.x / CHUNK), Math.floor(p.z / CHUNK)))) {
      if (t[0].kind !== KIND.floor) continue;
      const x = (t[0].p[0] + t[1].p[0] + t[2].p[0]) / 3, z = (t[0].p[2] + t[1].p[2] + t[2].p[2]) / 3, n = t[0].n;
      if (Math.hypot(x - p.x, z - p.z) > p.r - 2 / 32) continue;
      if (n[1] > 0.5) {
        tops++;
        expect(n[1]).toBe(1);
        const b = floorBlockAt(f, map, marks, Math.floor(x * 32), Math.floor(z * 32))!;
        for (const c of t) expect(c.p[1]).toBeCloseTo((b.level - 1) * LEVEL_STEP, 6);
        continue;
      }
      // a skirt: the px on its two sides are stones of two rings of a circle
      steps++;
      const a = floorBlockAt(f, map, marks, Math.floor(x * 32 + n[0] * 0.5), Math.floor(z * 32 + n[2] * 0.5))!, b = floorBlockAt(f, map, marks, Math.floor(x * 32 - n[0] * 0.5), Math.floor(z * 32 - n[2] * 0.5))!;
      expect(p.kind).toBe('circle');
      expect(a.piece!.ring, `skirt at ${x},${z}`).not.toBe(b.piece!.ring);
    }
    expect(tops).toBeGreaterThan(200);
    expect(steps).toBeGreaterThan(200);
  });

  it('sets a grate\'s iron into its cell: a frame and bars three quarters of the cell across, below the level floor round it and above the shaft\'s bottom', () => {
    const { map, f, marks, chunk } = stoneLevel(), g = marks.grates[0], hole = floorBlockAt(f, map, marks, g.x * 32, g.z * 32)!;
    expect(hole.hole).toBe(true);
    expect(hole.u1 - hole.u0).toBe(24);
    const cx = Math.floor(g.x / CHUNK), cz = Math.floor(g.z / CHUNK), iron = ironPx(hole);
    // the iron reads one px of the shaft
    const bars = vertices(chunk(cx, cz)).filter((v) => v.sheet[0] === iron[0] + 0.5 - cx * CHUNK * 32 && v.sheet[1] === iron[1] + 0.5 - cz * CHUNK * 32);
    for (const v of bars) {
      expect(v.kind).toBe(KIND.floor);
      for (const [c, o, lo, hi] of [[v.p[0], g.x, hole.u0, hole.u1], [v.p[2], g.z, hole.v0, hole.v1]]) {
        expect(Math.abs(c - o)).toBeLessThanOrEqual(0.5);
        expect(c * 32).toBeGreaterThanOrEqual(lo - 1e-4);
        expect(c * 32).toBeLessThanOrEqual(hi + 1e-4);
      }
      expect(v.p[1]).toBeLessThan(-LEVEL_STEP);
      expect(v.p[1]).toBeGreaterThan(-GRATE_DEPTH);
    }
    const tops = bars.filter((v) => v.n[1] === 1);
    expect(tops.length / 4).toBeGreaterThanOrEqual(8); // a frame of four, and bars
    for (const k of [0, 2]) expect(Math.max(...tops.map((v) => v.p[k])) - Math.min(...tops.map((v) => v.p[k]))).toBeCloseTo(0.75, 5);
    // the cell round the shaft is level, flush floor: the kerb
    for (const [du, dv] of [[-14, 0], [14, 0], [0, -14], [-14, -14], [14, 14]]) expect(floorHeight(f, map, marks, g.x + du / 32, g.z + dv / 32)).toBeCloseTo(-LEVEL_STEP, 6);
    expect(floorHeight(f, map, marks, g.x, g.z)).toBeCloseTo(-GRATE_DEPTH, 6);
  });

  it('cuts a groove along a crevice through laid floor: the px the painter makes black lie at the crevice\'s depth, and no edge gapes', () => {
    const m = floorMap(16, 16), f = stoneField(m, null, SEED), plan = planSheets(m), marks = noMarks();
    marks.crevices.push({ pts: [[4.2, 4.3], [7.6, 6.1], [9.3, 9.4]], branch: [[7.6, 6.1, 8.9, 5.2]], width: 0.1, depth: 0.3 });
    const page = new Uint8Array(PAGE * PAGE * 4);
    paintGroundRows(f, m, marks, 0, 0, 0, PAGE, page);
    let pits = 0;
    for (let v = 96; v < 352; v++) for (let u = 96; u < 352; u++) {
      const pit = decodeRelief(page[(v * PAGE + u) * 4 + 3]).flag === FLAG.pit, h = floorHeight(f, m, marks, (u + 0.5) / 32, (v + 0.5) / 32);
      if (pit) { pits++; expect(h, `px ${u},${v}`).toBeCloseTo(-0.3, 6); } else expect(h, `px ${u},${v}`).toBeGreaterThan(-0.15);
    }
    expect(pits).toBeGreaterThan(400);
    // every edge has a twin, but on the map's border
    const a = buildStoneChunk(m, f, plan, marks, 0, 0), edges = new Map<string, number>(), key = (p: number[]): string => p.map((c) => Math.round(c * 1e5)).join(',');
    for (const t of triangles(a)) for (let i = 0; i < 3; i++) {
      const k = [key(t[i].p), key(t[(i + 1) % 3].p)].sort().join(' ');
      edges.set(k, (edges.get(k) ?? 0) + 1);
    }
    for (const [k, n] of edges) {
      if (n % 2 === 0) continue;
      const [p, q] = k.split(' ').map((s) => s.split(',').map((c) => Number(c) / 1e5));
      expect((p[0] === q[0] && (p[0] === 0 || p[0] === 16)) || (p[2] === q[2] && (p[2] === 0 || p[2] === 16)), `open edge ${k}`).toBe(true);
    }
    expect(a.index.length / 3).toBeLessThan(LAID_CHUNK_TRIS + CREVICE_TRIS);
  });

  it('makes a cell that is all rock one quad', () => {
    const m = floorMap(16, 16), plan = planSheets(m);
    const a = buildStoneChunk(m, stoneField(m, new Uint8Array(256).fill(1), SEED), plan, noMarks(), 0, 0);
    expect(a.index.length / 3).toBe(16 * 16 * 2);
    expect(a.count).toBe(16 * 16 * 4);
  });

  it('a floor vertex\'s sheet is its block\'s own px in the chunk\'s layer', () => {
    const m = floorMap(32, 16), f = stoneField(m, null, SEED), none = noMarks();
    const { a, plan } = build(m, 1, 0);
    expect(plan.groundOf(1, 0)).toBe(1);
    let tops = 0, skirts = 0;
    for (const t of triangles(a)) {
      const u = t.reduce((s, v) => s + v.sheet[0], 0) / 3 + CHUNK * 32, w = t.reduce((s, v) => s + v.sheet[1], 0) / 3;
      const b = floorBlockAt(f, m, none, Math.floor(u), Math.floor(w))!;
      for (const v of t) {
        expect(v.sheet[2]).toBe(1);
        expect(v.A[2]).toBe(-1);
        expect(v.B[2]).toBe(-1);
        // inside the block the triangle reads
        expect(v.sheet[0] + CHUNK * 32).toBeGreaterThanOrEqual(b.u0);
        expect(v.sheet[0] + CHUNK * 32).toBeLessThanOrEqual(b.u1);
        expect(v.sheet[1]).toBeGreaterThanOrEqual(b.v0);
        expect(v.sheet[1]).toBeLessThanOrEqual(b.v1);
        if (v.n[1] > 0.9) {
          // a top: the px under the vertex
          tops++;
          expect(v.sheet[0]).toBeCloseTo((v.p[0] - CHUNK) * 32, 4);
          expect(v.sheet[1]).toBeCloseTo(v.p[2] * 32, 4);
        } else {
          // a skirt: a px of the block's own stone beside the edge, past its joint
          skirts++;
          expect(v.n[1]).toBe(0);
          expect(Math.hypot((v.p[0] - CHUNK) * 32 - v.sheet[0], v.p[2] * 32 - v.sheet[1])).toBeLessThan(2);
          expect(Math.min(v.sheet[0] + CHUNK * 32 - b.u0, v.sheet[1] - b.v0)).toBeGreaterThanOrEqual(0);
        }
      }
    }
    expect(tops).toBeGreaterThan(1000);
    expect(skirts).toBeGreaterThan(1000);
  });

  for (const WALL_H of [2, 4]) it(`a face vertex's faceA or faceB lies inside its slot: a block's front reads the px in front of it, v = 0 at the wall's top (walls ${WALL_H} tiles tall)`, () => {
    // a wall five cells long (x 1..5, z 1) in open floor: its long faces have blocks that stand back between the corner stones
    const t = new Uint8Array(7 * 3).fill(TILE_ID.Floor);
    for (let x = 1; x <= 5; x++) t[7 + x] = TILE_ID.Wall;
    const m = new TileMap(7, 3, t, wallTopsOf(t, WALL_H));
    const { a, plan } = build(m);
    const sideOf = (d: number[]): number => (d[1] > 0.9 ? 0 : d[1] < -0.9 ? 1 : d[0] > 0.9 ? 2 : 3);
    /** The slot of the face on `side` whose cell the vertex lies in (a vertex on a cell line may be either cell's), if `own` lies in it. */
    const slotOf = (v: V, own: number[], side: number) => (side === 2 ? [5] : side === 3 ? [1] : [Math.floor(v.p[0]), Math.floor(v.p[0]) - 1]).filter((x) => x >= 1 && x <= 5)
      .map((x) => ({ x, slot: plan.slotOf({ x, z: 1, side: side as 0 | 1 | 2 | 3 }) }))
      .find(({ slot }) => own[2] === slotZ(slot) && own[0] >= slot.u && own[0] <= slot.u + FACE_W && own[1] >= slot.v && own[1] <= slot.v + slot.h);
    let fronts = 0, skirts = 0;
    for (const v of vertices(a)) {
      if (v.kind !== KIND.face) continue;
      if (v.sheet[2] < 0) {
        // a skirt or the foot: both planes read the px of the block's own face, whichever way the skirt faces.
        // A skirt's light is read in front of its face (`push`), which names the face; the foot faces out of it.
        skirts++;
        expect(v.B).toEqual(v.A);
        const len = Math.hypot(v.push[0], v.push[1]), side = sideOf(len > 0 ? [v.push[0] / len, v.push[1] / len] : [v.n[0], v.n[2]]);
        expect(slotOf(v, v.A, side), `skirt at ${v.p} of side ${side}`).toBeDefined();
        continue;
      }
      fronts++;
      const side = sideOf([v.n[0], v.n[2]]), own = side < 2 ? v.A : v.B, other = side < 2 ? v.B : v.A, at = slotOf(v, own, side);
      expect(other[2]).toBe(-1);
      expect(at, `front at ${v.p} of side ${side}`).toBeDefined();
      // v = 0 (the slot's top) at y = WALL_H, a tile (32 px) per unit of height down
      expect(own[1]).toBeCloseTo(at!.slot.v + (WALL_H - v.p[1]) * 32, 4);
      // u grows with +x on sides 0 and 1, +z on sides 2 and 3
      expect(own[0]).toBeCloseTo(at!.slot.u + (side < 2 ? v.p[0] - at!.x : v.p[2] - 1) * FACE_W, 4);
    }
    expect(fronts).toBeGreaterThan(100);
    expect(skirts).toBeGreaterThan(50);
  });

  // ---- walls of two heights in one map (#454)
  /** A 16 by 16 map: the wall cells `walls` ([x, z, tiles]) in open floor. */
  const hallMap = (walls: [number, number, number][]): TileMap => {
    const t = new Uint8Array(256).fill(TILE_ID.Floor), top = new Uint8Array(256);
    for (const [x, z, h] of walls) { t[z * 16 + x] = TILE_ID.Wall; top[z * 16 + x] = h * 16; }
    return new TileMap(16, 16, t, top);
  };
  const faceVerts = (a: StoneArrays): V[] => vertices(a).filter((v) => v.kind === KIND.face);
  /** The shader's slot lookup (`stone/materials.ts`): the px of q inside its slot. */
  const within = (q: number, size: number): number => q - Math.floor((q - 0.005) / size) * size;

  it('a 2-tile face meshes the same in a mixed map', () => {
    const pillars: [number, number, number][] = [[10, 10, 2], [12, 6, 2], [9, 3, 2]];
    const mixed = hallMap([...pillars, [2, 2, 12], [3, 2, 12], [2, 3, 12], [3, 3, 12]]), flat = hallMap(pillars);
    const near = (v: V): boolean => pillars.some(([x, z]) => v.p[0] >= x - 0.01 && v.p[0] <= x + 1.01 && v.p[2] >= z - 0.01 && v.p[2] <= z + 1.01);
    const read = (w: number[]) => (w[2] < 0 ? null : [within(w[0], FACE_W), within(w[1], 64)]);
    const key = (v: V): string => JSON.stringify([v.p, v.n, read(v.A), read(v.B)]);
    const a = faceVerts(build(mixed).a).filter(near).map(key).sort(), b = faceVerts(build(flat).a).filter(near).map(key).sort();
    expect(a.length).toBeGreaterThan(40);
    expect(a).toEqual(b);
    // z is the layer and the slot's 64 px in the fraction
    for (const v of faceVerts(build(mixed).a).filter(near)) for (const w of [v.A, v.B]) if (w[2] >= 0) expect((w[2] - Math.round(w[2])) * 1024).toBeCloseTo(64, 2);
  });

  it('a stretch face maps its own rows', () => {
    // the east face of (5, 5): 12 tiles over a 2-tile wall is 320 rows, over floor 384
    for (const [hn, rows] of [[2, 320], [0, 384]]) {
      const m = hallMap(hn ? [[5, 5, 12], [6, 5, hn]] : [[5, 5, 12]]), { a, plan } = build(m);
      const slot = plan.slotOf({ x: 5, z: 5, side: 2 });
      const vs = faceVerts(a).filter((v) => v.n[0] > 0.9 && v.sheet[2] >= 0 && v.p[0] === 6 && v.p[2] >= 5 && v.p[2] <= 6 && v.B[2] >= 0 && Math.round(v.B[2]) === slot.layer && v.B[0] >= slot.u && v.B[0] <= slot.u + FACE_W);
      expect(vs.length).toBeGreaterThan(8);
      expect(Math.min(...vs.map((v) => v.B[1]))).toBeCloseTo(slot.v, 4);
      expect(Math.max(...vs.map((v) => v.B[1]))).toBeCloseTo(slot.v + rows, 4);
      expect(Math.max(...vs.map((v) => v.p[1]))).toBeCloseTo(12, 4);
      expect(Math.min(...vs.map((v) => v.p[1]))).toBeCloseTo(hn, 4);
      expect(slot.h).toBe(rows);
    }
  });

  it('every face read of rock lies inside its own slot in a mixed map', () => {
    // all rock: a 12-tile block (x 2..4, z 2..4) beside a row of 2-tile walls (x 5..9, z 3)
    const walls: [number, number, number][] = [];
    for (let z = 2; z <= 4; z++) for (let x = 2; x <= 4; x++) walls.push([x, z, 12]);
    for (let x = 5; x <= 9; x++) walls.push([x, 3, 2]);
    const m = hallMap(walls), plan = planSheets(m), a = buildStoneChunk(m, stoneField(m, new Uint8Array(256).fill(1), SEED), plan, noMarks(), 0, 0);
    const slots = [...Array(256).keys()].flatMap((i) => [0, 1, 2, 3].map((side) => ({ x: i % 16, z: Math.floor(i / 16), side: side as 0 | 1 | 2 | 3 }))).filter((f) => plan.facesOf(0, 0).some((g) => g.x === f.x && g.z === f.z && g.side === f.side)).map((f) => plan.slotOf(f));
    let reads = 0;
    for (const v of faceVerts(a)) for (const w of [v.A, v.B]) {
      if (w[2] < 0) continue;
      reads++;
      const layer = Math.round(w[2]), hh = Math.round((w[2] - layer) * 1024);
      expect(slots.some((s) => s.layer === layer && s.h === hh && w[0] >= s.u - 1e-4 && w[0] <= s.u + FACE_W + 1e-4 && w[1] >= s.v - 1e-4 && w[1] <= s.v + s.h + 1e-4), `read ${w} at ${v.p}`).toBe(true);
    }
    expect(reads).toBeGreaterThan(100);
  });

  it('a laid face ends where its plane changes height', () => {
    // a row of three 12-tile cells (x 3..5) and three 2-tile cells (x 6..8): their south faces lie in one plane
    const m = hallMap([3, 4, 5].map((x) => [x, 5, 12] as [number, number, number]).concat([6, 7, 8].map((x) => [x, 5, 2] as [number, number, number]))), { a, plan } = build(m);
    const zs = (xs: number[]): number[] => xs.map((x) => slotZ(plan.slotOf({ x, z: 5, side: 0 })));
    const tall = zs([3, 4, 5]), short = zs([6, 7, 8]);
    let nt = 0, ns = 0;
    for (const v of faceVerts(a)) {
      if (v.n[2] < 0.9 || v.A[2] < 0) continue;
      if (short.includes(v.A[2])) { ns++; expect(v.p[0], `${v.p}`).toBeGreaterThanOrEqual(6 - 1e-6); expect(v.p[1], `${v.p}`).toBeLessThanOrEqual(2 + 1e-6); }
      if (tall.includes(v.A[2])) { nt++; expect(v.p[0], `${v.p}`).toBeLessThanOrEqual(6 + 1e-6); }
    }
    expect(nt).toBeGreaterThan(20);
    expect(ns).toBeGreaterThan(20);
  });

  it('lays the stones of a wall\'s outer corner in the cell\'s edge, so the faces meet under the top\'s corner', () => {
    // a pillar of one cell: every vertex of a front that lies on a cell line lies in the cell's edge too
    const { a } = build(ring());
    let ends = 0;
    for (const v of vertices(a)) {
      if (v.kind !== KIND.face || v.sheet[2] < 0) continue;
      const along = Math.abs(v.n[2]) > 0.9 ? v.p[0] : v.p[2], across = Math.abs(v.n[2]) > 0.9 ? v.p[2] : v.p[0];
      if (along !== 1 && along !== 2) continue;
      ends++;
      expect(across === 1 || across === 2, `end vertex ${v.p}`).toBe(true);
    }
    expect(ends).toBeGreaterThan(20);
  });

  // ---- natural rock (`rockMesh.ts`)
  /** A cave of 8 by 6 cells in solid rock, with a lone wall cell at (4, 4) and a group of two at (7, 5) and (8, 5). */
  const cave = (): TileMap => {
    const m = new TileMap(12, 10, new Uint8Array(120).fill(TILE_ID.Wall));
    for (let z = 2; z < 8; z++) for (let x = 2; x < 10; x++) m.set(x, z, TILE_ID.Floor);
    for (const [x, z] of [[4, 4], [7, 5], [8, 5]]) m.set(x, z, TILE_ID.Wall);
    return m;
  };
  const rockBuild = (m: TileMap): StoneArrays => buildStoneChunk(m, stoneField(m, new Uint8Array(m.w * m.h).fill(1), SEED), planSheets(m), noMarks(), 0, 0);
/** The vertices of the rock's surface over wall cells: faces that are no foot strip, and where a slope leaves the floor its floor vertices (they alone of the floor's have a `push`). */
  const rockVertices = (a: StoneArrays): V[] => vertices(a).filter((v) => (v.kind === KIND.face && v.sheet[2] >= 0) || (v.kind === KIND.floor && (v.push[0] !== 0 || v.push[1] !== 0)));

  it('makes a lone rock wall cell a column, narrower at mid height than at its foot and its top, and a group of two an outcrop', () => {
    const vs = rockVertices(rockBuild(cave()));
    /** The widest reach from (cx, cz) of the vertices in the box whose height lies in [lo, hi]. */
    const reach = (cx: number, cz: number, lo: number, hi: number, d: (v: V) => number): number => {
      const at = vs.filter((v) => Math.abs(v.p[0] - cx) <= 1 && Math.abs(v.p[2] - cz) <= 0.5 && v.p[1] >= lo && v.p[1] <= hi).map(d);
      expect(at.length).toBeGreaterThan(8);
      return Math.max(...at);
    };
    const round = (v: V): number => Math.hypot(v.p[0] - 4.5, v.p[2] - 4.5);
    const foot = reach(4.5, 4.5, 0, 0.01, round), waist = reach(4.5, 4.5, 0.8, 1.2, round), top = reach(4.5, 4.5, WALL_H, WALL_H, round);
    expect(waist).toBeLessThan(top - 0.08);
    expect(top).toBeLessThan(foot - 0.03);
    expect(waist).toBeGreaterThan(0.15);
    // the group: a height field, so it is nowhere wider above than below
    const across = (v: V): number => Math.abs(v.p[2] - 5.5);
    const gFoot = reach(8, 5.5, 0, 0.01, across), gMid = reach(8, 5.5, 0.6, 1.4, across), gTop = reach(8, 5.5, WALL_H, WALL_H, across);
    expect(gFoot).toBeCloseTo(0.5, 6);
    expect(gMid).toBeLessThan(gFoot);
    expect(gTop).toBeLessThan(gMid);
    expect(gTop).toBeGreaterThan(0.02);
  });

  it('reads light and sight of every rock wall vertex in an open cell, and lets no vertex of a wall cell leave its cell', () => {
    const m = cave(), vs = rockVertices(rockBuild(m));
    expect(vs.length).toBeGreaterThan(1000);
    for (const v of vs) {
      expect(heightAt(m, Math.floor(v.p[0] + v.push[0]), Math.floor(v.p[2] + v.push[1])), `push of ${v.p}`).toBe(0);
      expect(v.p[1]).toBeGreaterThanOrEqual(0);
      expect(v.p[1]).toBeLessThanOrEqual(WALL_H);
      const e = 1e-6;
      expect([[e, e], [-e, e], [e, -e], [-e, -e]].some(([dx, dz]) => heightAt(m, Math.floor(v.p[0] + dx), Math.floor(v.p[2] + dz)) > 0), `vertex ${v.p}`).toBe(true);
    }
    // the lone cell and the group stand in open floor: what is drawn of them lies in their own cells
    const near = vs.filter((v) => v.p[0] > 3.2 && v.p[0] < 5.8 && v.p[2] > 3.2 && v.p[2] < 5.8);
    expect(near.length).toBeGreaterThan(100);
    for (const v of near) for (const c of [v.p[0], v.p[2]]) { expect(c).toBeGreaterThanOrEqual(4); expect(c).toBeLessThanOrEqual(5); }
    const group = vs.filter((v) => v.p[0] > 6.2 && v.p[0] < 9.8 && v.p[2] > 4.2 && v.p[2] < 6.8);
    for (const v of group) { expect(v.p[0]).toBeGreaterThanOrEqual(7); expect(v.p[0]).toBeLessThanOrEqual(9); expect(v.p[2]).toBeGreaterThanOrEqual(5); expect(v.p[2]).toBeLessThanOrEqual(6); }
    // floors of rock stay at or below 0
    for (const v of vertices(rockBuild(m))) if (v.kind === KIND.floor) expect(v.p[1]).toBeLessThanOrEqual(0);
  });

  it('builds a hewn face behind a torch: upright in the cell\'s edge, and no rock in front of the plate', () => {
    // a torch on the north wall cell (5, 1) of the cave: its edge is z = 2; the seed moves the reach of the rock round it
    const m = cave(), marks: Marks = { ...noMarks(), torches: [{ x: 5.5, z: 2, nx: 0, nz: 1, lightId: 1 }] };
    for (let seed = 1; seed <= 12; seed++) hewn(buildStoneChunk(m, stoneField(m, new Uint8Array(m.w * m.h).fill(1), seed), planSheets(m), marks, 0, 0));
  });
  const hewn = (a: StoneArrays): void => {
    expect(Array.from(a.position).every(Number.isFinite)).toBe(true);
    const side = vertices(a).filter((v) => v.p[0] >= 5 && v.p[0] <= 6 && v.p[2] > 1.5 && v.p[2] < 3 && v.p[1] > 0);
    expect(side.length).toBeGreaterThan(8);
    for (const v of side) expect(v.p[2], `vertex ${v.p}`).toBeLessThanOrEqual(2.02);
    // below the wall's top the cell's torch side is the face in the edge: nothing of a slope behind the plate
    const face = side.filter((v) => v.p[1] < WALL_H && v.p[2] <= 2);
    expect(face.length).toBeGreaterThan(4);
    for (const v of face) expect(v.p[2], `vertex ${v.p}`).toBeGreaterThanOrEqual(2 - 0.02);
    // and it is whole: every column of the cell's vertices has some between the foot and the top
    for (const x of [5, 5.25, 5.5, 5.75, 6]) expect(face.filter((v) => v.p[0] === x && v.p[1] > 0).length, `column ${x}`).toBeGreaterThanOrEqual(3);
    // no hole and no gap: along the hewn cell's edges to the wall cells beside it, both cells have the same vertices
    for (const x of [5, 6]) {
      const onEdge = (inCell: (px: number) => boolean): string[] =>
        Array.from(new Set(triangles(a).filter((t) => t.every((v) => inCell(v.p[0]))).flat().filter((v) => v.p[0] === x && v.p[1] > 0 && v.p[2] > 1 && v.p[2] <= 2).map((v) => v.p.map((c) => Math.round(c * 1e4)).join(',')))).sort();
      const mine = onEdge((px) => px >= 5 && px <= 6);
      expect(mine.length).toBeGreaterThan(4);
      expect(onEdge((px) => (x === 5 ? px <= 5 : px >= 6)), `edge x = ${x}`).toEqual(mine);
    }
  };

  it('builds the laid mesh where the rock amount is 0, and keeps the caves under their budgets', () => {
    const map = stoneMap(), plan = planSheets(map), lights = TORCH_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Torch, x, y, wall: 1 }));
    const levelOf = (kinds: Uint8Array | null) => {
      const f = stoneField(map, kinds, STONE_SEED), marks = placeMarks(map, f, { lights, spawn: STONE_SPAWN });
      return (cx: number, cz: number): StoneArrays => buildStoneChunk(map, f, plan, marks, cx, cz);
    };
    const laid = levelOf(null), zones = levelOf(zoneKinds(map));
    // the mosaic room lies deep in laid stone: the same arrays, and the measured count
    expect(zones(3, 0)).toEqual(laid(3, 0));
    expect(laid(3, 0).index.length / 3).toBe(MOSAIC_CHUNK_TRIS);
    // the two caves' chunks, and the whole page as rock
    for (const [cx, cz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) expect(zones(cx, cz).index.length / 3, `chunk ${cx},${cz}`).toBeLessThan(ROCK_CHUNK_TRIS);
    const rock = levelOf(new Uint8Array(map.w * map.h).fill(1));
    let all = 0;
    for (let cz = 0; cz < 2; cz++) for (let cx = 0; cx < 5; cx++) all += rock(cx, cz).index.length / 3;
    expect(all).toBeLessThan(ROCK_PAGE_TRIS);
  });

  it('leaves cells to another mesh when asked, and a chunk of only Void ground layer -1', () => {
    const m = new TileMap(2, 1, Uint8Array.from([TILE_ID.Floor, TILE_ID.Void]));
    const plan = planSheets(m);
    const skipped = buildStoneChunk(m, stoneField(m), plan, noMarks(), 0, 0, (x) => x === 0);
    expect(vertices(skipped).some((v) => v.kind === KIND.floor)).toBe(false); // the Void's top and its west face; no floor
    expect(vertices(skipped).filter((v) => v.kind === KIND.top).length).toBe(4);
    const v = new TileMap(1, 1, Uint8Array.from([TILE_ID.Void]));
    const all = buildStoneChunk(v, stoneField(v), planSheets(v), noMarks(), 0, 0);
    expect(all.sheet[2]).toBe(-1);
  });
});

/** The stone page's hall with 12-tile walls, all rock, and the six chunks that touch the lifted band (#509); built once for the file. */
let hall: ReturnType<typeof makeHall> | undefined;
function makeHall() {
  const map = withHall(stoneMap(), 12, STONE_HALL), f = stoneField(map, new Uint8Array(map.w * map.h).fill(ROCK), STONE_SEED);
  const marks = placeMarks(map, f, { lights: CRYSTAL_TILES.map(([x, y], i) => ({ id: i + 1, kind: LIGHT_KIND.Crystal, x, y, wall: 1 })), spawn: STONE_SPAWN });
  const plan = planSheets(map), s = shapeOf(laid(map, f, unplanned(), marks, 0, 0, -1));
  const chunks = [1, 2, 3].flatMap((cx) => [0, 1].map((cz) => buildStoneChunk(map, f, plan, marks, cx, cz)));
  return { map, s, chunks, f, marks, plan };
}
const hallBand = () => (hall ??= makeHall());
/** Task 0 measured this many triangles in the six chunks; the budget adds at most 60 000, and `TALL_HALL_TRIS` is what the finished mesh measures (66 340) plus 10 %. */
const HALL_TRIS_BEFORE = 46310, TALL_HALL_TRIS = 73000;

describe('the mesh of tall rock (#509)', () => {
  const rounded = (p: number[]): string => p.map((c) => Math.round(c * 1e5)).join(',');
  it('leaves no crack on a cell border of tall rock: every edge has one twin, across cells and chunks', () => {
    const { map, s, chunks } = hallBand();
    const count = new Map<string, number>();
    for (const a of chunks) for (const t of triangles(a)) for (let i = 0; i < 3; i++) {
      const p = t[i].p, q = t[(i + 1) % 3].p;
      if (Math.max(p[1], q[1]) < 1e-6) continue; // the foot line along the floor
      const vert = p[0] === q[0] && Number.isInteger(p[0]), horiz = p[2] === q[2] && Number.isInteger(p[2]);
      if (!vert && !horiz) continue;
      const mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2, k = vert ? p[0] : p[2];
      if (k <= 0 || k >= (vert ? map.w : map.h)) continue;
      const cells = vert ? [[k - 1, Math.floor(mz)], [k, Math.floor(mz)]] : [[Math.floor(mx), k - 1], [Math.floor(mx), k]];
      // borders between tall rock cells; those against a 2-tile cell or another lower cell are `main`'s (T-junctions along a flat or separately stationed border) and stay
      if (!cells.every(([x, z]) => tallRock(s, x, z)) || Math.min(p[1], q[1]) >= heightAt(map, cells[0][0], cells[0][1]) - 1e-6) continue;
      const key = [rounded(p), rounded(q)].sort().join(' ');
      count.set(key, (count.get(key) ?? 0) + 1);
    }
    expect(count.size).toBeGreaterThan(1000);
    const bad = [...count].filter(([, n]) => n !== 2).map(([k, n]) => `${k} x${n}`);
    expect(bad.slice(0, 10)).toEqual([]);
  });
  it('keeps the band between 0 and 12 and winds every triangle to its normal', () => {
    const { s, chunks } = hallBand();
    const inside = (c: number): boolean => c % 1 > 1e-6 && c % 1 < 1 - 1e-6;
    let n = 0;
    for (const a of chunks) {
      for (const v of vertices(a)) if (v.kind === KIND.face && inside(v.p[0]) && inside(v.p[2]) && tallRock(s, Math.floor(v.p[0]), Math.floor(v.p[2]))) {
        expect(v.p[1]).toBeGreaterThanOrEqual(0); expect(v.p[1]).toBeLessThanOrEqual(12 + 1e-9); n++;
      }
      for (const t of triangles(a)) {
        const [p, q, r] = t.map((v) => v.p), e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
        const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        // tall rock is wound to face up (next test), so a sheer one may lean against its vertex normal
        if (tallRock(s, Math.floor((p[0] + q[0] + r[0]) / 3), Math.floor((p[2] + q[2] + r[2]) / 3))) continue;
        // not the row along the map's edge: its wall cells leave slivers there (north of them is open ground beyond the map), as `main` does
        if (Math.hypot(...c) > 1e-9 && Math.max(p[2], q[2], r[2]) > 1) expect(c[0] * t[0].n[0] + c[1] * t[0].n[1] + c[2] * t[0].n[2]).toBeGreaterThan(0);
      }
    }
    expect(n).toBeGreaterThan(10000);
  });
  /** The triangles of tall rock cells (by centroid) with their geometric normal's y, as the index order stores them (what the GPU culls by). */
  const tallTris = () => {
    const { s, chunks } = hallBand();
    return chunks.flatMap((a) => triangles(a)).flatMap((t) => {
      const [p, q, r] = t.map((v) => v.p), e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
      const c = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...c);
      return l > 1e-9 && tallRock(s, Math.floor((p[0] + q[0] + r[0]) / 3), Math.floor((p[2] + q[2] + r[2]) / 3)) ? [{ t, y: c[1] / l }] : [];
    });
  };
  it('winds every triangle of tall rock to face up, as a heightfield does (sheer ledges are not culled)', () => {
    const all = tallTris();
    expect(all.length).toBeGreaterThan(10000);
    expect(all.filter(({ y }) => y < -1e-9).length).toBe(0);
  });
  it('shows the step of a sheer ledge in the normals of its triangles', () => {
    // a step is half a tile or more of height: the 0.01-tile slivers of the wall line's rows are steep by their shape, not by a step
    const sheer = tallTris().filter(({ t, y }) => y < 0.3 && Math.max(...t.map((v) => v.p[1])) - Math.min(...t.map((v) => v.p[1])) >= 0.5);
    expect(sheer.length).toBeGreaterThan(100);
    // shortcut: a notch narrower than the normal's step (0.125 tile) still hides from a few triangles (8 of 16 390); upgrade when the look needs those too
    expect(sheer.filter(({ t }) => t.every((v) => v.n[1] >= 0.7)).length).toBeLessThan(sheer.length / 1000);
  });
  it('reads light and sight of every vertex of tall rock in an open cell when one lies within reach', () => {
    const { map, s, chunks } = hallBand();
    let n = 0;
    for (const a of chunks) for (const v of vertices(a)) {
      const x = Math.floor(v.p[0]), z = Math.floor(v.p[2]);
      if (v.kind !== KIND.face || !tallRock(s, x, z) || !(v.p[0] % 1 > 1e-6) || !(v.p[2] % 1 > 1e-6) || openDist(s, v.p[0], v.p[2]) === Infinity) continue;
      expect(heightAt(map, Math.floor(v.p[0] + v.push[0]), Math.floor(v.p[2] + v.push[1])), `${v.p}`).toBe(0);
      n++;
    }
    expect(n).toBeGreaterThan(10000);
  });
  it('keeps a tall cell wholly at its top one quad of kind top', () => {
    const { map, s, chunks } = hallBand();
    let found = 0;
    for (let z = 0; z < 32; z++) for (let x = 16; x < 64; x++) {
      if (!tallRock(s, x, z) || wallOf(s, x, z) || latticeOf(s, x, z).some((v) => v < heightAt(map, x, z) - 1e-4)) continue;
      const mine = triangles(chunks[(Math.floor(x / 16) - 1) * 2 + Math.floor(z / 16)]).filter((t) => Math.floor((t[0].p[0] + t[1].p[0] + t[2].p[0]) / 3) === x && Math.floor((t[0].p[2] + t[1].p[2] + t[2].p[2]) / 3) === z);
      expect(mine.length, `${x},${z}`).toBe(2);
      expect(mine.every((t) => t.every((v) => v.kind === KIND.top))).toBe(true);
      found++;
    }
    expect(found).toBeGreaterThan(0);
  });
  /** The hall band's vertices per cell (by the centre of each triangle) and the wall slots of the whole map. */
  const bandCells = (): { byCell: Map<string, V[]>; slots: ReturnType<ReturnType<typeof planSheets>['slotOf']>[] } => {
    const { map, chunks } = hallBand(), plan = planSheets(map), byCell = new Map<string, V[]>(), slots = [];
    for (let cz = 0; cz * CHUNK < map.h; cz++) for (let cx = 0; cx * CHUNK < map.w; cx++) for (const f of plan.facesOf(cx, cz)) slots.push(plan.slotOf(f));
    for (const a of chunks) for (const t of triangles(a)) {
      const k = `${Math.floor((t[0].p[0] + t[1].p[0] + t[2].p[0]) / 3)},${Math.floor((t[0].p[2] + t[1].p[2] + t[2].p[2]) / 3)}`;
      byCell.set(k, [...(byCell.get(k) ?? []), ...t]);
    }
    return { byCell, slots };
  };
  /** The slots a wall texel lies in (two where it lies on the line between neighbours). */
  const slotsAt = (slots: ReturnType<typeof bandCells>['slots'], w: number[]): number[] => {
    const layer = Math.round(w[2]), hh = Math.round((w[2] - layer) * SLOT_H_SCALE);
    return slots.flatMap((t, i) => (t.layer === layer && t.h === hh && w[0] >= t.u - 1e-4 && w[0] <= t.u + FACE_W + 1e-4 && w[1] >= t.v - 1e-4 && w[1] <= t.v + t.h + 1e-4 ? [i] : []));
  };
  it('paints the steep rock behind the wall line: a texel in the plane its normal faces, inside its slot', () => {
    const { map, s } = hallBand(), { byCell, slots } = bandCells();
    let n = 0;
    for (let z = 0; z < 32; z++) for (let x = 16; x < 64; x++) {
      if (!tallRock(s, x, z) || wallOf(s, x, z) || !latticeOf(s, x, z).some((v) => v < heightAt(map, x, z) - 1e-4)) continue;
      for (const v of byCell.get(`${x},${z}`) ?? []) {
        if (v.kind !== KIND.face || v.n[1] >= 0.45) continue;
        const w = Math.abs(v.n[2]) >= Math.abs(v.n[0]) ? v.A : v.B;
        expect(w[2], `${v.p}`).toBeGreaterThanOrEqual(0);
        expect(slotsAt(slots, w).length, `read ${w} at ${v.p}`).toBeGreaterThan(0);
        n++;
      }
    }
    expect(n).toBeGreaterThan(100);
  });
  it('gives a wall-line cell and the cell behind it the same wall texels along their shared edge, below the top', () => {
    const { map, s } = hallBand(), { byCell, slots } = bandCells();
    let same = 0, skipped = 0;
    for (let z = 1; z < 31; z++) for (let x = 17; x < 63; x++) {
      if (!wallOf(s, x, z) || !tallRock(s, x, z)) continue;
      for (const [side, [dx, dz]] of SIDE_STEP.entries()) {
        const bx = x + dx, bz = z + dz;
        if (wallOf(s, bx, bz) || !tallRock(s, bx, bz) || bx < 16 || bx >= 64) continue;
        const onLine = (v: V): boolean => (side < 2 ? v.p[2] === (side === 0 ? z + 1 : z) : v.p[0] === (side === 2 ? x + 1 : x)) && v.p[1] < heightAt(map, x, z) - 1e-6;
        const read = (list: V[]): Map<string, V> => new Map(list.filter(onLine).map((v) => [rounded(v.p), v]));
        const behind = read(byCell.get(`${bx},${bz}`) ?? []);
        for (const [k, v] of read(byCell.get(`${x},${z}`) ?? [])) for (const plane of ['A', 'B'] as const) {
          const o = behind.get(k);
          if (!o) continue;
          const a = slotsAt(slots, v[plane]), b = slotsAt(slots, o[plane]), key = JSON.stringify;
          const equal = key(o[plane].map((c) => Math.round(c * 1e3))) === key(v[plane].map((c) => Math.round(c * 1e3)));
          // known limit: each cell walks to the nearest face of its own row or column, so at a one-cell ridge between two walls (a tie) and where one of the two finds none
          // within reach, the two cells read different faces (or none): not compared. A texel on a slot's edge lies in two slots and is not compared either.
          if (a.length !== 1 || b.length !== 1 || a[0] !== b[0]) { if (equal) same++; else skipped++; continue; }
          expect(o[plane].map((c) => Math.round(c * 1e3)), `${x},${z} side ${side} plane ${plane} at ${k}`).toEqual(v[plane].map((c) => Math.round(c * 1e3)));
          same++;
        }
      }
    }
    expect(same).toBeGreaterThan(500);
    expect(skipped).toBeLessThan(same / 2);
  });
  it('gives a chunk of only lifted Void a ground page, and its vertices read it', () => {
    const t = new Uint8Array(512).fill(TILE_ID.Void), top = new Uint8Array(512).fill(0);
    for (let z = 0; z < 16; z++) for (let x = 0; x < 32; x++) { if (x >= 16) t[z * 32 + x] = TILE_ID.Floor; else top[z * 32 + x] = 12 * 16; }
    const m = new TileMap(32, 16, t, top), plan = planSheets(m), layer = plan.groundOf(0, 0);
    expect(layer).toBeGreaterThanOrEqual(0);
    const a = buildStoneChunk(m, stoneField(m, new Uint8Array(512).fill(ROCK), SEED), plan, noMarks(), 0, 0);
    expect(a.count).toBeGreaterThan(0);
    const tops = vertices(a).filter((v) => v.kind === KIND.top); // the skirts at the map's edge read no ground
    expect(tops.length).toBeGreaterThan(0);
    expect(tops.every((v) => v.sheet[2] === layer)).toBe(true);
  });
  it('darkens tall rock under its ledges and leaves every other vertex at 0; the world mesh carries it in the uv x (#509)', () => {
    const { map, s, chunks, f, marks, plan } = hallBand();
    let under = 0, crest = 0;
    for (const a of chunks) for (const v of vertices(a)) {
      expect(v.dark).toBeGreaterThanOrEqual(0);
      expect(v.dark).toBeLessThanOrEqual(1);
      const cells = [[-1e-6, -1e-6], [1e-6, -1e-6], [-1e-6, 1e-6], [1e-6, 1e-6]].map(([dx, dz]) => tallRock(s, Math.floor(v.p[0] + dx), Math.floor(v.p[2] + dz)));
      if (!cells.some(Boolean)) { expect(v.dark).toBe(0); continue; }
      if (v.dark > 0.3) under++;
      if (v.dark < 0.05 && v.p[1] >= heightAt(map, Math.floor(v.p[0]), Math.floor(v.p[2])) - 1e-6) crest++;
    }
    expect(under).toBeGreaterThan(0);
    expect(crest).toBeGreaterThan(0);
    // the same point of the world carries the same shade whichever piece (cell, chunk) wrote it
    const at = new Map<string, number[]>();
    for (const a of chunks) for (const v of vertices(a)) { const k = rounded(v.p.map((c) => c / 1e2)); (at.get(k) ?? at.set(k, []).get(k)!).push(v.dark); }
    const normals = new Map<string, number[][]>();
    for (const a of chunks) for (const v of vertices(a)) if (v.kind !== KIND.top && v.p[1] > FOOT_TOP + 1e-6 && [[-1e-6, -1e-6], [1e-6, -1e-6], [-1e-6, 1e-6], [1e-6, 1e-6]].some(([dx, dz]) => tallRock(s, Math.floor(v.p[0] + dx), Math.floor(v.p[2] + dz)))) { const k = rounded(v.p.map((c) => c / 1e2)); (normals.get(k) ?? normals.set(k, []).get(k)!).push(v.n); }
    const bent = [...normals].filter(([, ns]) => ns.some((n) => n.some((c, i) => Math.abs(c - ns[0][i]) > 1e-4)));
    expect(bent.map(([k]) => k).slice(0, 5), `${bent.length} positions have two normals`).toEqual([]);
    const apart = [...at].filter(([, d]) => Math.max(...d) - Math.min(...d) > 1e-4); // the same point reached two ways differs by float noise (1e-5 at worst), never a seam
    expect(apart.map(([k, d]) => `${k} ${d}`).slice(0, 5), `${apart.length} positions disagree`).toEqual([]);
    const c = buildWorldChunk(map, false, 2, 0, { field: f, plan, marks }), a = buildStoneChunk(map, f, plan, marks, 2, 0);
    expect(c.world.count).toBe(a.count);
    for (let i = 0; i < a.count; i++) { expect(c.world.uv[i * 2]).toBe(a.dark[i]); expect(c.world.uv[i * 2 + 1]).toBe(0); }
  });
  it('keeps the hall\'s chunks within their triangle budget', () => {
    const tris = hallBand().chunks.reduce((n, a) => n + a.index.length / 3, 0);
    expect(tris - HALL_TRIS_BEFORE).toBeLessThanOrEqual(60000);
    expect(tris).toBeLessThanOrEqual(TALL_HALL_TRIS);
  });
});
