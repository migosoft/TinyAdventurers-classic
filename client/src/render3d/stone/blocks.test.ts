import { describe, expect, it } from 'vitest';
import { TILE_ID } from '../../generated/defs';
import { TileMap } from '../../sim/map';
import { CIRCLE_RINGS, CIRCLE_STONES, coursesOf, floorBlockAt, RUNE_RING, wallBlockAt, type Block } from './blocks';
import { LAID, ROCK, rockAmount, STONE_PX, stoneField, type StoneField } from './field';
import { noMarks, type FloorPiece, type Marks } from './place';
import type { Face } from './plan';

const W = 100, H = 100;
/** Rock west of the column `rockWest`, laid stone east of it. */
const kinds = (rockWest: number): Uint8Array => Uint8Array.from({ length: W * H }, (_, i) => (i % W < rockWest ? ROCK : LAID));
// wall_top of 2 tiles in every cell: the walls' courses follow the map's tallest wall (the floor tiles themselves never read it)
const map = new TileMap(W, H, new Uint8Array(W * H).fill(TILE_ID.Floor), new Uint8Array(W * H).fill(32)), laid = stoneField(map, null, 7), none = noMarks();
const face: Face = { x: 10, z: 3, side: 0 };

/** The blocks a scan of `w` by `h` px from (u0, v0) meets, each once, in the order met. */
function met(at: (u: number, v: number) => Block | null, u0: number, v0: number, w: number, h: number): Block[] {
  const out = new Map<number, Block>();
  for (let v = v0; v < v0 + h; v++) for (let u = u0; u < u0 + w; u++) {
    const b = at(u, v);
    if (b && !out.has(b.id)) out.set(b.id, b);
  }
  return [...out.values()];
}
const floorBlocksOf = (f: StoneField, map: TileMap, marks: Marks, x: number, z: number): Block[] => met((u, v) => floorBlockAt(f, map, marks, u, v), x * STONE_PX, z * STONE_PX, STONE_PX, STONE_PX);
const wallBlocksOf = (f: StoneField, map: TileMap, face: Face): Block[] => met((u, v) => wallBlockAt(f, map, face, u, v), (face.side < 2 ? face.x : face.z) * STONE_PX, 0, STONE_PX, 64);

/** Every px of a 64 by 64 window has one block whose rect holds it, and the rects (cut to the window) add up to the window: none overlaps. */
function tiles(at: (u: number, v: number) => Block | null, u0: number, v0: number): void {
  const seen = new Map<number, Block>();
  for (let v = v0; v < v0 + 64; v++) for (let u = u0; u < u0 + 64; u++) {
    const b = at(u, v)!;
    expect(b, `${u},${v}`).not.toBeNull();
    expect(u >= b.u0 && u < b.u1 && v >= b.v0 && v < b.v1, `${u},${v} in ${b.u0},${b.v0},${b.u1},${b.v1}`).toBe(true);
    const was = seen.get(b.id);
    if (was) expect([was.u0, was.v0, was.u1, was.v1]).toEqual([b.u0, b.v0, b.u1, b.v1]);
    seen.set(b.id, b);
  }
  let area = 0;
  for (const b of seen.values()) area += (Math.min(b.u1, u0 + 64) - Math.max(b.u0, u0)) * (Math.min(b.v1, v0 + 64) - Math.max(b.v0, v0));
  expect(area).toBe(64 * 64);
}

describe('the block layout', () => {
  it('tiles a laid plane without gaps or overlaps', () => {
    tiles((u, v) => floorBlockAt(laid, map, none, u, v), 300, 500);
    tiles((u, v) => wallBlockAt(laid, map, face, u, v), 300, 0);
  });

  it('gives neighbouring cells the same shared blocks, each once', () => {
    for (const [x, z] of [[5, 5], [20, 31], [47, 12]]) {
      const here = floorBlocksOf(laid, map, none, x, z);
      expect(new Set(here.map((b) => b.id)).size).toBe(here.length);
      let shared = 0;
      for (const [dx, dz] of [[1, 0], [0, 1]]) for (const n of floorBlocksOf(laid, map, none, x + dx, z + dz)) {
        const same = here.find((b) => b.id === n.id);
        if (!same) continue;
        shared++;
        expect(same).toEqual(n);
      }
      expect(shared).toBeGreaterThan(0);
    }
    const a = wallBlocksOf(laid, map, face), b = wallBlocksOf(laid, map, { ...face, x: face.x + 1 });
    expect(new Set(a.map((k) => k.id)).size).toBe(a.length);
    const both = b.filter((k) => a.some((j) => j.id === k.id));
    expect(both.length).toBeGreaterThan(0);
    for (const k of both) expect(a.find((j) => j.id === k.id)).toEqual(k);
    expect(a.filter((k) => k.frieze).length).toBeGreaterThan(0);
    // the frieze is one course: all its blocks share their v range
    expect(new Set(a.filter((k) => k.frieze).map((k) => `${k.v0},${k.v1}`)).size).toBe(1);
  });

  it('sinks about 18 % and raises about 14 % of 10 000 blocks, in all three stones', () => {
    const all = new Map<number, Block>();
    for (let z = 0; z < H && all.size < 10000; z++) for (let x = 0; x < W; x++) for (const b of floorBlocksOf(laid, map, none, x, z)) all.set(b.id, b);
    const blocks = [...all.values()].slice(0, 10000);
    expect(blocks.length).toBe(10000);
    const share = (p: (b: Block) => boolean): number => blocks.filter(p).length / blocks.length;
    expect(Math.abs(share((b) => b.level === -1) - 0.18)).toBeLessThan(0.03);
    expect(Math.abs(share((b) => b.level === 1) - 0.14)).toBeLessThan(0.03);
    for (const s of [0, 1, 2]) expect(share((b) => b.stone === s)).toBeGreaterThan(0.1);
    expect(share((b) => b.stone === 0)).toBeGreaterThan(share((b) => b.stone === 1));
    expect(share((b) => b.stone === 0)).toBeGreaterThan(share((b) => b.stone === 2));
  });

  it('is null deep in rock, and null more often the more rock the border has', () => {
    const f = stoneField(map, kinds(50), 7);
    for (let z = 320; z < 400; z += 3) for (let x = 320; x < 400; x += 3) expect(floorBlockAt(f, map, none, x, z)).toBeNull();
    expect(wallBlockAt(f, map, face, 10 * STONE_PX + 5, 20)).toBeNull();
    expect(wallBlockAt(f, map, { ...face, x: 80 }, 80 * STONE_PX + 5, 20)).not.toBeNull();
    const bins = Array.from({ length: 6 }, () => [0, 0]); // amount 0, four steps between, amount 1
    for (let z = 5; z < H * STONE_PX; z += 7) for (let x = 46 * STONE_PX; x < 54 * STONE_PX; x += 3) {
      const a = rockAmount(f, map, (x + 0.5) / STONE_PX, (z + 0.5) / STONE_PX);
      const bin = a === 0 ? 0 : a === 1 ? 5 : 1 + Math.min(3, Math.floor(a * 4));
      bins[bin][0]++;
      if (!floorBlockAt(f, map, none, x, z)) bins[bin][1]++;
    }
    const shares = bins.map(([n, nulls]) => { expect(n).toBeGreaterThan(200); return nulls / n; });
    for (let i = 1; i < shares.length; i++) expect(shares[i], shares.join(' ')).toBeGreaterThan(shares[i - 1]);
    expect(shares[0]).toBeLessThan(0.02); // a block is rock as a whole, by its centre: a px beside the border can belong to one
    expect(shares[5]).toBeGreaterThan(0.98);
  });

  it("covers a circle's rings with wedges, the rings dark and pale in turn", () => {
    const p: FloorPiece = { kind: 'circle', x: 10.5, z: 10.5, r: 1.5 };
    const marks: Marks = { ...noMarks(), pieces: [p] };
    const cx = p.x * STONE_PX, cz = p.z * STONE_PX, R = p.r * STONE_PX;
    for (let z = Math.floor(cz - R) - 2; z < cz + R + 2; z++) for (let x = Math.floor(cx - R) - 2; x < cx + R + 2; x++) {
      const b = floorBlockAt(laid, map, marks, x, z)!, k = Math.hypot(x + 0.5 - cx, z + 0.5 - cz) / R;
      expect(x >= b.u0 && x < b.u1 && z >= b.v0 && z < b.v1).toBe(true);
      if (k >= 1) { expect(b.piece).toBeUndefined(); continue; }
      expect(b.piece!.of).toBe(p);
      expect(b.piece!.ring).toBe(CIRCLE_RINGS.findIndex((edge) => k < edge));
      expect(b.level).toBe(b.piece!.ring % 2 ? -1 : 0); // the dark rings lie a level lower
    }
    expect(CIRCLE_STONES[0]).toBe(1);
    const stones: number[] = [floorBlockAt(laid, map, marks, Math.floor(cx), Math.floor(cz))!.stone];
    for (let ring = 1; ring < CIRCLE_RINGS.length; ring++) {
      const mid = ((CIRCLE_RINGS[ring - 1] + CIRCLE_RINGS[ring]) / 2) * R, round: Block[] = [];
      for (let i = 0; i < 2000; i++) {
        const a = (i / 2000) * Math.PI * 2;
        const b = floorBlockAt(laid, map, marks, Math.floor(cx + Math.cos(a) * mid), Math.floor(cz + Math.sin(a) * mid))!;
        if (round[round.length - 1]?.id !== b.id) round.push(b);
      }
      if (round[0].id === round[round.length - 1].id) round.pop();
      expect(round.length, `ring ${ring}`).toBe(CIRCLE_STONES[ring]);
      // a ring is one stone all round, the other stone than the ring inside it; its wedges are separate blocks
      expect(new Set(round.map((b) => b.id)).size).toBe(round.length);
      expect(new Set(round.map((b) => b.stone)).size).toBe(1);
      stones.push(round[0].stone);
      expect(stones[ring]).not.toBe(stones[ring - 1]);
    }
    expect(stones[RUNE_RING]).toBe(1);
    expect(stones[stones.length - 1]).toBe(2);
    const ids = floorBlocksOf(laid, map, marks, 10, 10).filter((b) => b.piece).length;
    expect(ids).toBeGreaterThan(CIRCLE_STONES[1]);
  });

  it('answers for the field asked, whatever was asked before', () => {
    const other = stoneField(map, null, 8);
    // a far px first, so the answer cannot come from the last one
    const wall = (wallBlockAt(other, map, face, 5000, 3), wallBlockAt(other, map, face, 330, 3));
    const ground = (floorBlockAt(other, map, none, 2900, 40), floorBlockAt(other, map, none, 300, 500));
    expect(wallBlockAt(laid, map, face, 330, 3)).not.toEqual(wall);
    floorBlockAt(other, map, none, 40, 40);
    expect(wallBlockAt(other, map, face, 330, 3)).toEqual(wall);
    expect(floorBlockAt(laid, map, none, 300, 500)).not.toEqual(ground);
    wallBlockAt(other, map, face, 330, 3);
    expect(floorBlockAt(other, map, none, 300, 500)).toEqual(ground);
    // a piece's stones follow the field too
    const rect = (b: Block | null): number[] => [b!.u0, b!.v0, b!.u1, b!.v1];
    const marks = (): Marks => ({ ...noMarks(), pieces: [{ kind: 'circle', x: 10.5, z: 10.5, r: 1.5 }] });
    const shared = marks(), at = (f: typeof laid, m: Marks): number[][] => [0, 1, 2, 3, 4, 5].map((i) => rect(floorBlockAt(f, map, m, 336 + Math.round(Math.cos(i) * 34), 336 + Math.round(Math.sin(i) * 34))));
    const first = at(laid, shared);
    expect(at(other, shared)).toEqual(at(other, marks()));
    expect(at(other, shared)).not.toEqual(first);
  });

  it('holds every px of a piece that is not centred on a cell', () => {
    const p: FloorPiece = { kind: 'circle', x: 10.5, z: 10.8, r: 1.5 }, marks: Marks = { ...noMarks(), pieces: [p] };
    for (let z = 293; z < 398; z++) for (let x = 285; x < 390; x++) {
      const b = floorBlockAt(laid, map, marks, x, z);
      expect(b, `${x},${z}`).toBeTruthy();
      expect(b!.piece?.of === p).toBe(Math.hypot(x + 0.5 - p.x * STONE_PX, z + 0.5 - p.z * STONE_PX) < p.r * STONE_PX);
    }
  });

  it('keeps its blocks for a seed', () => {
    const pin = (b: Block | null): string => (b ? `${b.id}:${b.u0},${b.v0},${b.u1},${b.v1}:${b.stone}${b.level}${b.frieze ? 'f' : ''}` : 'rock');
    expect([[40, 40], [300, 500], [1000, 77], [2222, 3111]].map(([x, z]) => pin(floorBlockAt(laid, map, none, x, z)))).toEqual(['65542:37,39,61,59:10', '393236:270,484,311,502:00', '81982:988,73,1031,87:20', '2343046:2207,3106,2232,3121:10']);
    expect([[330, 3], [340, 25], [350, 40], [361, 60]].map(([u, v]) => pin(wallBlockAt(laid, map, face, u, v)))).toEqual(['536969244:323,0,334,10:20', '536977437:336,21,352,29:21f', '536981533:344,29,361,41:00', '536989726:359,52,373,64:01']);
    expect(floorBlockAt(stoneField(map, null, 8), map, none, 300, 500)).not.toEqual(floorBlockAt(laid, map, none, 300, 500));
  });
});

describe('walls of any height (#450)', () => {
  it('courses keep the stone size', () => {
    expect(coursesOf(64)).toEqual([0, 10, 21, 29, 41, 52, 64]);
    expect(coursesOf(32)).toEqual([0, 10, 21, 29, 32]);
    for (const h of [96, 128, 160, 510]) {
      const c = coursesOf(h);
      expect(c[0]).toBe(0);
      expect(c[c.length - 1]).toBe(h);
      for (let i = 1; i < c.length; i++) { expect(c[i] - c[i - 1]).toBeGreaterThanOrEqual(8); expect(c[i] - c[i - 1]).toBeLessThanOrEqual(12); }
      expect(c[3] - c[2]).toBe(8); // the frieze course, 21..29
      expect(c[2]).toBe(21);
    }
  });

  it('a hall wall\'s lowest 2 tiles are an ordinary wall\'s courses, with a second frieze (#455)', () => {
    const c = coursesOf(384), from = c.indexOf(320);
    expect(c.slice(from).map((v) => v - 320)).toEqual(coursesOf(64));
    for (let i = 1; i < c.length; i++) { expect(c[i] - c[i - 1]).toBeGreaterThanOrEqual(8); expect(c[i] - c[i - 1]).toBeLessThanOrEqual(12 + 7); }
    // a 5-tile wall is no hall's
    expect(coursesOf(160).indexOf(96)).toBe(-1);
    const t = new Uint8Array(W * H).fill(TILE_ID.Floor), tops = new Uint8Array(W * H);
    t[5 * W + 6] = TILE_ID.Wall; tops[5 * W + 6] = 192;
    const map = new TileMap(W, H, t, tops), f = stoneField(map, null, 7), face: Face = { x: 6, z: 5, side: 0 };
    const friezes = new Set<number>();
    for (let v = 0; v < 384; v++) if (wallBlockAt(f, map, face, 6 * STONE_PX + 5, v)!.frieze) friezes.add(wallBlockAt(f, map, face, 6 * STONE_PX + 5, v)!.v0);
    expect([...friezes]).toEqual([21, 320 + 21]);
  });

  it('wall block ids stay unique when tall', () => {
    const t = new Uint8Array(1024 * 1024).fill(TILE_ID.Wall), tall = new TileMap(1024, 1024, t, new Uint8Array(1024 * 1024).fill(255)); // the planes' cells must lie in the map: a face's column height is read there
    const f = stoneField(tall, null, 7), cs = coursesOf(510), ids = new Set<number>();
    for (const [c, pu] of [[0, 32760], [0, 32000], [7, 32760], [8, 32760], [cs.length - 2, 32760], [cs.length - 2, 32000], [cs.length - 2, 100], [cs.length - 3, 32760]]) {
      for (const plane of [{ x: 1023, z: 0, side: 3 as const }, { x: 0, z: 1023, side: 0 as const }, { x: 0, z: 0, side: 1 as const }]) {
        const b = wallBlockAt(f, tall, plane, pu, cs[c] + 1)!;
        expect(b, `${c},${pu}`).not.toBeNull();
        expect(b.id).toBeGreaterThanOrEqual(2 ** 29);
        expect(Number.isSafeInteger(b.id)).toBe(true);
        expect(ids.has(b.id), `${c},${pu},${plane.side}`).toBe(false);
        ids.add(b.id);
        const nb = wallBlockAt(f, tall, plane, b.u1, cs[c] + 1)!;
        expect(nb.id).not.toBe(b.id);
      }
    }
  });
});

describe('blocks of two heights in one plane (#454)', () => {
  // (5, 5) is 3 tiles, (6, 5) is 12: their south faces lie in one plane
  const t = new Uint8Array(W * H).fill(TILE_ID.Floor), tops = new Uint8Array(W * H);
  t[5 * W + 5] = t[5 * W + 6] = TILE_ID.Wall; tops[5 * W + 5] = 48; tops[5 * W + 6] = 192;
  const mixed = new TileMap(W, H, t, tops), f = stoneField(mixed, null, 7);
  const short: Face = { x: 5, z: 5, side: 0 }, tall: Face = { x: 6, z: 5, side: 0 }, pu = 6 * STONE_PX + 10, pv = 90;
  const alone = (face: Face): Block => { const b = wallBlockAt(f, mixed, face, pu, pv)!; return { ...b }; };

  it('follow each column\'s courses, whichever is asked first', () => {
    const s = alone(short), l = alone(tall);
    expect(s.v1).toBe(coursesOf(96)[coursesOf(96).findIndex((v) => v > pv)]);
    expect(l.v1).toBe(coursesOf(384)[coursesOf(384).findIndex((v) => v > pv)]);
    expect(s.v1).not.toBe(l.v1);
    expect(s.id).not.toBe(l.id);
    expect(wallBlockAt(f, mixed, tall, pu, pv)).toEqual(l);
    expect(wallBlockAt(f, mixed, short, pu, pv)).toEqual(s);
    expect(wallBlockAt(f, mixed, short, pu, pv)).toEqual(s);
    expect(wallBlockAt(f, mixed, tall, pu, pv)).toEqual(l);
  });

  it('keep the ids of a 2-tile wall', () => {
    const two = new Uint8Array(W * H); two[5 * W + 6] = 32;
    const m2 = new TileMap(W, H, t, two), f2 = stoneField(m2, null, 7), flat = new TileMap(W, H, t, new Uint8Array(W * H).fill(32));
    const a = wallBlockAt(f2, m2, tall, pu, 30)!, b = wallBlockAt(stoneField(flat, null, 7), flat, tall, pu, 30)!;
    expect(a).toEqual(b);
    expect(a.id).toBeLessThan(2 ** 30);
  });
});
