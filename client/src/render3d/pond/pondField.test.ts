import { describe, expect, it } from 'vitest';
import { BRIDGE_KIND, TILE_ID } from '../../generated/defs';
import type { PondInfo } from '../../generated/PondInfo';
import demo from '../../generated/pond-demo.json';
import { TileMap } from '../../sim/map';

/** Demo levels 0 to 3 are pond-only; 4 and 5 have the river (#361), which these pond tests do not cover. */
const POND_LEVELS = 4;
import { DEEP_BED, SHALLOW_BED, bedAt, inDipMesh, isWater, surfaceAt, walkBedAt, waterMaskAt, WATER_LEVEL } from '../dips/shape';
import { waterCell } from '../water/waterMesh';
import type { RiverInfo } from '../../generated/RiverInfo';
import type { WoodlandInfo } from '../../generated/WoodlandInfo';
import { currentAt } from '../../sim/water';
import { DECK_Y, DEEP_MIN, HUMP, SHELF_BED, joinFields, pondField, pondOf, pondViewMap, riverField, setPondField, waterViewMap } from './pondField';
import type { PondField } from './pondField';
import { riverInsideAt } from './riverShape';
import { inside } from './pondShape';

const NONE: PondInfo = { seed: 1, blobs: [], streams: [], bridges: [] };

/** A pond of one round blob of radius 5 at (10.5, 10.5) on a 21 x 21 map of floor, its tiles cut as the server cuts them (a tile is water when its centre is inside). */
const ROUND: PondInfo = { seed: 11, blobs: [[10.5, 10.5, 5, 5]], streams: [], bridges: [] };
function tilesOf(pond: PondInfo, w = 21, h = 21): TileMap {
  const m = new TileMap(w, h, new Uint8Array(w * h).fill(TILE_ID.Floor));
  for (let z = 0; z < h; z++) for (let x = 0; x < w; x++) if (inside(pond.blobs, pond.seed, x + 0.5, z + 0.5) > 0) m.set(x, z, TILE_ID.ShallowWater);
  return m;
}
/** The same with a deep middle: DeepWater where the tile's centre is `deepIn` tiles inside (about the server's rule). */
function deepTilesOf(pond: PondInfo, deepIn = 2.4): TileMap {
  const m = tilesOf(pond);
  for (let z = 0; z < m.h; z++) for (let x = 0; x < m.w; x++) if (inside(pond.blobs, pond.seed, x + 0.5, z + 0.5) >= deepIn) m.set(x, z, TILE_ID.DeepWater);
  return m;
}
/** Tiles from (x, z) to the nearest DeepWater tile of `map` (0 inside one), among the tiles within 3; Infinity: none. */
function toDeepTile(map: TileMap, x: number, z: number): number {
  let best = Infinity;
  for (let tz = Math.floor(z) - 3; tz <= Math.floor(z) + 3; tz++) for (let tx = Math.floor(x) - 3; tx <= Math.floor(x) + 3; tx++) {
    if (map.get(tx, tz) === TILE_ID.DeepWater) best = Math.min(best, Math.hypot(Math.max(tx - x, 0, x - tx - 1), Math.max(tz - z, 0, z - tz - 1)));
  }
  return best;
}

const level = (i: number) => {
  const l = demo[i];
  return { rules: new TileMap(l.w, l.h, Uint8Array.from(l.tiles)), pond: l.woodland!.pond as unknown as PondInfo };
};
/** Tiles from (x, z) to the nearest water tile of `map` (0 inside one), among the tiles within 2. */
function toWaterTile(map: TileMap, x: number, z: number): number {
  let best = Infinity;
  for (let tz = Math.floor(z) - 2; tz <= Math.floor(z) + 2; tz++) for (let tx = Math.floor(x) - 2; tx <= Math.floor(x) + 2; tx++) {
    if (isWater(map.get(tx, tz))) best = Math.min(best, Math.hypot(Math.max(tx - x, 0, x - tx - 1), Math.max(tz - z, 0, z - tz - 1)));
  }
  return best;
}

describe('pondField (#360)', () => {
  it('shore distance grows inward from the drawn shore', () => {
    const f = pondField(tilesOf(ROUND), ROUND);
    expect(f.shoreAt(2, 2)).toBe(0);
    expect(f.bankAt(2, 2)).toBeGreaterThan(2);
    expect(f.shoreAt(10.5, 10.5)).toBeGreaterThan(4);
    expect(f.shoreAt(10.5, 10.5)).toBeLessThan(6);
    expect(f.bankAt(10.5, 10.5)).toBe(0);
    expect(f.shoreAt(7, 10.5)).toBeLessThan(f.shoreAt(10.5, 10.5));
    expect(f.wetAt(10.5, 10.5)).toBe(1);
    expect(f.wetAt(2, 2)).toBe(0);
    expect(f.bodyAt(10.5, 10.5)).toBe(1);
  });

  it('the drawn shore is the shape\'s zero line, not the tile edges', () => {
    const f = pondField(tilesOf(ROUND), ROUND);
    for (let z = 3; z < 18; z += 0.31) for (let x = 3; x < 18; x += 0.31) {
      const v = inside(ROUND.blobs, ROUND.seed, x, z);
      if (v > 0.15) { expect(f.wetAt(x, z)).toBeGreaterThan(0.5); expect(f.shoreAt(x, z)).toBeGreaterThan(0); }
      // (the bilinear read lets a trace of the nearest wet sample through just outside)
      if (v < -0.15) { expect(f.wetAt(x, z)).toBeLessThan(0.5); expect(f.shoreAt(x, z)).toBeLessThan(0.03); expect(f.depthAt(x, z)).toBeLessThan(0.01); }
      if (v < -0.4) { expect(f.shoreAt(x, z)).toBe(0); expect(f.depthAt(x, z)).toBe(0); }
    }
  });

  it('the bed is a shelf over shallow tiles and deep only around the deep ones (#431)', () => {
    // all shallow: a shelf from shore to shore, never deeper than SHELF_BED
    const flat = pondField(tilesOf(ROUND), ROUND);
    for (let z = 4; z < 17; z += 0.23) for (let x = 4; x < 17; x += 0.23) {
      const s = flat.shoreAt(x, z), d = flat.depthAt(x, z);
      expect(d).toBeLessThanOrEqual(SHELF_BED);
      if (Math.abs(s - 0.5) < 0.02) expect(d).toBeCloseTo(SHALLOW_BED, 1);
      if (s >= 0.5) expect(d).toBeGreaterThanOrEqual(SHALLOW_BED - 1e-6);
    }
    // a deep middle: down to DEEP_BED there, the shelf around it, and no step between them
    const m = deepTilesOf(ROUND), f = pondField(m, ROUND);
    expect(m.get(10, 10)).toBe(TILE_ID.DeepWater);
    expect(f.depthAt(10.5, 10.5)).toBeCloseTo(DEEP_BED, 5);
    let last = f.depthAt(4, 10.5);
    for (let x = 4; x <= 10.5; x += 0.05) { const d = f.depthAt(x, 10.5); expect(Math.abs(d - last)).toBeLessThan(0.25); last = d; }
    for (let z = 4; z < 17; z += 0.23) for (let x = 4; x < 17; x += 0.23) {
      const far = toDeepTile(m, x, z), d = f.depthAt(x, z);
      if (far >= 1.5) expect(d).toBeLessThanOrEqual(SHELF_BED);
      expect(d).toBeLessThanOrEqual(DEEP_BED);
    }
  });

  it('on the demo levels: a shallow tile away from the deep ones is shelf, a deep tile is deep (#431)', () => {
    let shelf = 0, deep = 0;
    for (let i = 0; i < POND_LEVELS; i++) {
      const { rules, pond } = level(i);
      const view = pondViewMap(rules, pond), f = pondField(rules, pond, view);
      for (let z = 0; z < rules.h; z++) for (let x = 0; x < rules.w; x++) {
        const t = view.get(x, z), d = f.depthAt(x + 0.5, z + 0.5);
        if (t === TILE_ID.DeepWater) { expect(d).toBeGreaterThanOrEqual(DEEP_MIN); deep++; }
        if (t === TILE_ID.ShallowWater && toDeepTile(view, x + 0.5, z + 0.5) >= 1.5) { expect(d, `level ${i} tile ${x},${z}`).toBeLessThanOrEqual(SHELF_BED); shelf++; }
      }
    }
    expect(shelf).toBeGreaterThan(100);
    expect(deep).toBeGreaterThan(40);
  });

  it('on the demo levels: deep tiles are deep, the body\'s tiles are drawn wet, the drawn water keeps to the water tiles', () => {
    for (let i = 0; i < POND_LEVELS; i++) {
      const { rules, pond } = level(i);
      const view = pondViewMap(rules, pond), f = pondField(rules, pond, view);
      for (let z = 0; z < rules.h; z++) for (let x = 0; x < rules.w; x++) {
        const t = view.get(x, z), cx = x + 0.5, cz = z + 0.5;
        if (t === TILE_ID.DeepWater) expect(f.depthAt(cx, cz)).toBeGreaterThanOrEqual(DEEP_MIN);
        // a tile whose centre is inside the pond's shape is drawn wet (the server made it water, or a pond bridge's floor)
        if (inside(pond.blobs, pond.seed, cx, cz) > 0.05) { expect(isWater(t)).toBe(true); expect(f.wetAt(cx, cz)).toBeGreaterThan(0.5); expect(f.shoreAt(cx, cz)).toBeGreaterThan(0); }
        // no drawn water a tile or more from the water tiles: it stays in the cells the dip mesh and the water quads cover
        for (const [dx, dz] of [[0.5, 0.5], [0, 0], [0.5, 0], [0, 0.5]]) {
          if (f.shoreAt(x + dx, z + dz) <= 0 && f.wetAt(x + dx, z + dz) <= 0.5) continue;
          expect(toWaterTile(view, x + dx, z + dz)).toBeLessThan(1);
        }
        if (f.wetAt(cx, cz) > 0.5) { expect(inDipMesh(view, x, z)).toBe(true); expect(waterCell(view, x, z)).toBe(true); }
      }
    }
  });

  it('a brook is one piece from its first point to the pond, under a road bridge too', () => {
    for (const i of [1, 2]) {
      const { rules, pond } = level(i);
      const f = pondField(rules, pond);
      for (const s of pond.streams) {
        const p = s.points.map(([x, z]) => [x / 16, z / 16]);
        for (let k = 0; k < p.length; k++) expect(f.wetAt(p[k][0], p[k][1]), `level ${i} point ${k}`).toBeGreaterThan(0.5);
        // its pond end lies in the pond's body: brook and pond are one shape
        const end = s.inflow ? p[p.length - 1] : p[0];
        expect(f.shoreAt(end[0], end[1])).toBeGreaterThan(0.5);
      }
    }
    // level 1's road bridge: wet along the deck's middle line
    const { rules, pond } = level(1);
    const f = pondField(rules, pond), [bx, bz, bw, bh] = pond.bridges[0].rect;
    for (let z = bz; z <= bz + bh; z += 0.25) expect(Math.max(f.wetAt(bx + 0.25, z), f.wetAt(bx + 0.5, z), f.wetAt(bx + 0.75, z))).toBeGreaterThan(0.5);
    expect(bw).toBe(1);
  });

  it('a brook is narrower than its tiles and opens toward the pond', () => {
    // A straight stream along +x at z = 5.5 into a round pond at (20.5, 5.5).
    const pond: PondInfo = { seed: 3, blobs: [[20.5, 5.5, 4, 4]], bridges: [], streams: [{ inflow: true, points: [[40, 88], [88, 88], [136, 88], [184, 88], [272, 88]], river: false }] };
    const m = tilesOf(pond, 30, 12);
    for (let x = 2; x < 17; x++) m.set(x, 5, TILE_ID.ShallowWater);
    const f = pondField(m, pond);
    const width = (x: number): number => { let n = 0; for (let z = 4; z < 7; z += 0.02) if (f.wetAt(x, z) > 0.5) n++; return n * 0.02; };
    for (const x of [4, 6, 8, 10]) { expect(width(x)).toBeGreaterThan(0.45); expect(width(x)).toBeLessThan(1.25); }
    expect(width(15.5)).toBeGreaterThan(width(8)); // the mouth
    expect(f.bodyAt(6, 5.5)).toBe(0);
    expect(f.depthAt(6, 5.5)).toBeGreaterThan(0.2); // a shallow channel
    expect(f.depthAt(6, 5.5)).toBeLessThan(SHALLOW_BED + 0.05);
  });

  it('a mouth per inflow', () => {
    expect(pondField(level(0).rules, level(0).pond).mouths).toHaveLength(0);
    for (const i of [1, 2]) {
      const { rules, pond } = level(i);
      const f = pondField(rules, pond);
      expect(f.mouths).toHaveLength(pond.streams.filter((s) => s.inflow).length);
      const ins = pond.streams.filter((s) => s.inflow);
      f.mouths.forEach((m, k) => {
        const p = ins[k].points, [lx, lz] = p[p.length - 1], [qx, qz] = p[p.length - 2];
        const len = Math.hypot(lx - qx, lz - qz);
        expect(m.x).toBeCloseTo(lx / 16, 6);
        expect(m.z).toBeCloseTo(lz / 16, 6);
        expect(m.dx).toBeCloseTo((lx - qx) / len, 6);
        expect(m.dz).toBeCloseTo((lz - qz) / len, 6);
      });
    }
  });

  // A straight stream along +x at z = 5.5 on a plain map; the inflow ends at x = 10, the outflow starts at x = 10.
  const straight = (inflow: boolean) => pondField(new TileMap(30, 12, new Uint8Array(360).fill(TILE_ID.Floor)),
    { seed: 1, blobs: [], bridges: [], streams: [{ inflow, points: [[inflow ? 80 : 160, 88], [inflow ? 160 : 240, 88]], river: false }] });

  it('the current runs three tiles into the pond', () => {
    const f = straight(true);
    expect(f.flowAt(10, 5.5).s).toBeCloseTo(1, 5); // at the mouth
    const mid = f.flowAt(11.5, 5.5);
    expect(mid.s).toBeCloseTo(0.5, 2);
    expect([mid.x, mid.z]).toEqual([1, 0]);
    expect(f.flowAt(13, 5.5).s).toBe(0);
    expect(f.flowAt(14, 5.5).s).toBe(0);
    expect(f.flowAt(11.5, 7.5).s).toBe(0); // 2 tiles to the side
    expect(f.flowAt(7, 5.5).s).toBe(1); // on the stream itself
  });

  it('the pond is drawn toward an outflow', () => {
    const f = straight(false);
    expect(f.flowAt(10, 5.5).s).toBeCloseTo(1, 5); // at the first point
    const mid = f.flowAt(8.5, 5.5);
    expect(mid.s).toBeCloseTo(0.5, 2);
    expect([mid.x, mid.z]).toEqual([1, 0]);
    expect(f.flowAt(7, 5.5).s).toBe(0);
    expect(f.flowAt(6, 5.5).s).toBe(0);
    expect(f.flowAt(8.5, 7.5).s).toBe(0);
    expect(f.flowAt(13, 5.5).s).toBe(1);
  });

  it('a figure on a deck stands on it, and the water runs on under it', () => {
    const { rules, pond } = level(3);
    const view = pondViewMap(rules, pond);
    const f = pondField(rules, pond);
    setPondField(view, f);
    const [x, z, w, h] = pond.bridges[0].rect;
    const ax = pond.bridges[0].along_x; // past the end along the deck, beside it across
    expect(DECK_Y).toBe(0.14);
    expect(walkBedAt(view, x + w / 2, z + h / 2)).toBe(DECK_Y);
    expect(ax ? f.deckAt(x + w + 0.4, z + h / 2) : f.deckAt(x + w / 2, z + h + 0.4)).toBe(DECK_Y); // half a tile past the end
    expect(ax ? f.deckAt(x + w + 0.6, z + h / 2) : f.deckAt(x + w / 2, z + h + 0.6)).toBeNull();
    // the water beside the deck: the centre of a water tile next to it (water lies on both sides of at least one deck tile)
    const side = Array.from({ length: Math.max(w, h) }, (_, i) => (ax ? [x + i + 0.5, z - 0.5] : [x - 0.5, z + i + 0.5]))
      .find(([sx, sz]) => isWater(view.get(Math.floor(sx), Math.floor(sz))))!;
    expect(walkBedAt(view, side[0], side[1])).toBeLessThan(0);
    expect(bedAt(view, x + w / 2, z + h / 2)).toBeLessThan(0); // the bed runs on under it
    expect(surfaceAt(view, x + w / 2, z + h / 2)).toBe(WATER_LEVEL);
  });

  /** The largest wet mask on the landing past each end of every deck that lands (not a jetty's tip, #474): the floor tile past its rect, beyond the half tile the deck covers (its end ramp lies here), across its width. */
  function wetPastEnds(f: ReturnType<typeof pondField>): number {
    let most = 0;
    for (const d of f.decks) for (const end of [0, 1]) for (let a = 0; a <= 20; a++) for (let c = 0; c <= 10; c++) {
      if (d.wet?.[end]) continue;
      const s = 0.5 + a / 40; // tiles past the rect's end
      const t = end ? (d.alongX ? d.x1 : d.z1) + s : (d.alongX ? d.x0 : d.z0) - s;
      const cr = (d.alongX ? d.z0 : d.x0) + (d.alongX ? d.z1 - d.z0 : d.x1 - d.x0) * (c / 10);
      most = Math.max(most, d.alongX ? f.wetAt(t, cr) : f.wetAt(cr, t));
    }
    return most;
  }

  it('a bridge lands on dry drawn ground: no drawn water past its deck ends (#449)', () => {
    // the demo levels' bridges (a footbridge and a road bridge)
    for (const i of [1, 3]) {
      const { rules, pond } = level(i);
      expect(wetPastEnds(pondField(rules, pond))).toBeLessThanOrEqual(0.5);
    }
    // the worst case: dry end tiles inside the pond's shape, with water around them (a footbridge over (10, 6..8) between the floor tiles (10, 5) and (10, 9))
    const pond: PondInfo = { ...ROUND, bridges: [{ rect: [10, 6, 1, 3], along_x: false, road: false, kind: 0, gaps: [] }] };
    const rules = tilesOf(pond);
    for (let z = 5; z <= 9; z++) rules.set(10, z, TILE_ID.Floor); // the server's bridge tiles are floor too
    const f = pondField(rules, pond);
    expect(wetPastEnds(f)).toBeLessThanOrEqual(0.5);
    // the rest of the pond is still drawn: the water tile beside the landing stays wet
    expect(f.wetAt(11.5, 9.5)).toBeGreaterThan(0.5);
  });

  it('the view map turns only bridge tiles to water', () => {
    const { rules, pond } = level(1);
    const before = Uint8Array.from(rules.tiles);
    const view = pondViewMap(rules, pond);
    expect(rules.tiles).toEqual(before);
    // every bridge of the pond: since #474 level 1 has a jetty beside its road bridge, and a jetty's outer tiles are deep (water on both long sides)
    expect(pond.bridges.length).toBeGreaterThan(1);
    for (let z = 0; z < rules.h; z++) for (let x = 0; x < rules.w; x++) {
      const inside = pond.bridges.some(({ rect: [bx, bz, bw, bh] }) => x >= bx && x < bx + bw && z >= bz && z < bz + bh);
      if (inside) expect(isWater(view.get(x, z))).toBe(true);
      else expect(view.get(x, z)).toBe(rules.get(x, z));
    }
  });

  it('a deck end over water just stops: no reach past the rect, no landing cut into the pond (#474)', () => {
    // a jetty of 3 tiles out from each shore of the round pond, along row 10 and along column 10
    const water = tilesOf(ROUND), wetTile = (x: number, z: number): boolean => isWater(water.get(x, z));
    const row = Array.from({ length: 21 }, (_, x) => x).filter((x) => wetTile(x, 10)), col = Array.from({ length: 21 }, (_, z) => z).filter((z) => wetTile(10, z));
    const cases: { rect: [number, number, number, number]; along_x: boolean; wet: [boolean, boolean] }[] = [
      { rect: [row[0], 10, 3, 1], along_x: true, wet: [false, true] },
      { rect: [row[row.length - 1] - 2, 10, 3, 1], along_x: true, wet: [true, false] },
      { rect: [10, col[0], 1, 3], along_x: false, wet: [false, true] },
      { rect: [10, col[col.length - 1] - 2, 1, 3], along_x: false, wet: [true, false] },
    ];
    for (const c of cases) {
      const pond: PondInfo = { ...ROUND, bridges: [{ rect: c.rect, along_x: c.along_x, road: false, kind: BRIDGE_KIND.Jetty, gaps: [] }] };
      const rules = tilesOf(pond), [x, z, w, h] = c.rect;
      for (let j = z; j < z + h; j++) for (let i = x; i < x + w; i++) rules.set(i, j, TILE_ID.Floor); // the server's jetty tiles are floor
      const f = pondField(rules, pond), d = f.decks[0], where = `rect ${c.rect}`;
      expect(d.wet, where).toEqual(c.wet);
      // `s` tiles past the end `end` of the travel axis, on the deck's middle line
      const past = (end: number, s: number): [number, number] => (c.along_x ? [end ? x + w + s : x - s, z + 0.5] : [x + 0.5, end ? z + h + s : z - s]);
      const tip = c.wet[1] ? 1 : 0, shore = 1 - tip;
      expect(f.deckAt(...past(tip, -0.1)), where).toBe(DECK_Y);
      expect(f.deckAt(...past(tip, 0.1)), where).toBeNull();
      expect(f.deckAt(...past(shore, 0.4)), where).toBe(DECK_Y);
      expect(f.deckAt(...past(shore, 0.6)), where).toBeNull();
      // the pond is whole past the tip, as without the jetty; the shore end lands dry
      const plain = pondField(tilesOf(ROUND), ROUND);
      for (const s of [0.1, 0.5, 0.9]) expect(f.wetAt(...past(tip, s)), where).toBe(plain.wetAt(...past(tip, s)));
      expect(f.wetAt(...past(tip, 0.5)), where).toBeGreaterThan(0.5);
      expect(wetPastEnds(f), where).toBeLessThanOrEqual(0.5);
    }
    // a bridge between two banks has no such end: its deck carries no mark (the footbridges, the road bridges, the river's stone bridge)
    for (let i = 0; i < demo.length; i++) {
      const { rules, pond } = level(i), river = demo[i].woodland!.river as unknown as RiverInfo | null;
      const view = waterViewMap(rules, { pond, river } as unknown as WoodlandInfo);
      const decks = [...pondField(rules, pond, view).decks, ...(river ? riverField(river, view).decks : [])];
      for (const d of decks) expect(d.wet !== undefined, `level ${i} deck ${d.x0},${d.z0}`).toBe(d.kind === BRIDGE_KIND.Jetty);
    }
  });

  it('the bed, the surface and the water mask follow the drawn shore on a map with a field', () => {
    const m = tilesOf(ROUND), f = pondField(m, ROUND);
    setPondField(m, f);
    for (let z = 3; z < 18; z += 0.37) for (let x = 3; x < 18; x += 0.37) {
      expect(waterMaskAt(m, x, z)).toBe(f.wetAt(x, z));
      expect(surfaceAt(m, x, z)).toBe(f.wetAt(x, z) > 0.5 ? WATER_LEVEL : -Infinity);
      if (f.shoreAt(x, z) > 0.3) expect(bedAt(m, x, z)).toBeLessThan(-0.2);
      if (f.wetAt(x, z) === 0) expect(bedAt(m, x, z)).toBe(0);
    }
  });

  it('a deck tile is deep water when both long sides are, else shallow (#361)', () => {
    const m = new TileMap(9, 5, new Uint8Array(45).fill(TILE_ID.Floor));
    for (let x = 1; x <= 7; x++) for (let z = 1; z <= 3; z++) m.set(x, z, TILE_ID.ShallowWater);
    for (let x = 2; x <= 4; x++) for (let z = 1; z <= 3; z++) m.set(x, z, TILE_ID.DeepWater);
    // a deck along x on row 2 from x 1 to 7: decks stand on Floor in the rules map
    for (let x = 1; x <= 7; x++) m.set(x, 2, TILE_ID.Floor);
    m.set(5, 1, TILE_ID.DeepWater); // deep on one long side only
    const pond: PondInfo = { seed: 1, blobs: [], streams: [], bridges: [{ rect: [1, 2, 7, 1], along_x: true, road: false, kind: 0, gaps: [] }] };
    const view = pondViewMap(m, pond);
    expect(view.get(3, 2)).toBe(TILE_ID.DeepWater);
    expect(view.get(5, 2)).toBe(TILE_ID.ShallowWater);
    expect(view.get(6, 2)).toBe(TILE_ID.ShallowWater);
    expect(view.get(1, 2)).toBe(TILE_ID.ShallowWater);
  });

  it('a map without a pond is untouched', () => {
    const m = tilesOf(ROUND);
    const before = [bedAt(m, 10.5, 10.5), bedAt(m, 6.1, 10.5), walkBedAt(m, 10.5, 10.5), waterMaskAt(m, 6.1, 10.5), surfaceAt(m, 10.5, 10.5)];
    expect(Math.abs(before[0] + SHALLOW_BED)).toBeLessThan(0.07); // the tile masks' shallow bed, with its roughness
    setPondField(m, pondField(m, ROUND));
    expect(bedAt(m, 10.5, 10.5)).not.toBe(before[0]); // a field changes the bed ...
    setPondField(m, null);
    expect([bedAt(m, 10.5, 10.5), bedAt(m, 6.1, 10.5), walkBedAt(m, 10.5, 10.5), waterMaskAt(m, 6.1, 10.5), surfaceAt(m, 10.5, 10.5)]).toEqual(before); // ... and removing it restores the old path
  });

  it('the bed of the demo ponds is unchanged by the dungeon pools\' slope (#448)', () => {
    const rows: string[] = [];
    for (let i = 0; i < POND_LEVELS; i++) {
      const { rules, pond } = level(i), f = pondField(rules, pond, pondViewMap(rules, pond));
      let row = '';
      for (let z = 0; z < rules.h; z += 2) for (let x = 0; x < rules.w; x += 2) row += f.depthAt(x + 0.3, z + 0.7).toFixed(4) + ' ';
      rows.push(row);
    }
    expect(rows).toMatchSnapshot();
  });

  it('a pond without blobs or water has an empty field', () => {
    const f = pondField(new TileMap(6, 6, new Uint8Array(36).fill(TILE_ID.Floor)), NONE);
    expect([f.shoreAt(3, 3), f.wetAt(3, 3), f.depthAt(3, 3), f.bodyAt(3, 3)]).toEqual([0, 0, 0, 0]);
    expect(f.bankAt(3, 3)).toBeGreaterThan(2);
  });
});

describe('the pond demos\' field is pinned before the water field refactor (#361)', () => {
  it('200 samples of every read, on demo levels 0 to 3', () => {
    const frac = (v: number): number => v - Math.floor(v);
    const rows: string[] = [];
    for (let i = 0; i < POND_LEVELS; i++) {
      const { rules, pond } = level(i), f = pondField(rules, pond, pondViewMap(rules, pond));
      const wet: number[] = [];
      for (let k = 0; k < rules.tiles.length; k++) if (isWater(rules.tiles[k])) wet.push(k);
      const out: string[] = [];
      for (let k = 0; k < 200; k++) {
        let x: number, z: number;
        if (k % 9 === 0 && f.decks.length) { // over and around the decks
          const d = f.decks[k % f.decks.length];
          x = d.x0 - 1 + frac(k * 0.618) * (d.x1 - d.x0 + 2); z = d.z0 - 1 + frac(k * 0.414) * (d.z1 - d.z0 + 2);
        } else if (k % 4 === 0) { // anywhere in the grids
          x = f.box.x0 + frac(k * 0.618) * (f.box.x1 - f.box.x0); z = f.box.z0 + frac(k * 0.414) * (f.box.z1 - f.box.z0);
        } else { // on and by the water tiles
          const t = wet[(k * 37) % wet.length];
          x = (t % rules.w) - 0.5 + frac(k * 0.618) * 2; z = Math.floor(t / rules.w) - 0.5 + frac(k * 0.414) * 2;
        }
        const fl = f.flowAt(x, z);
        out.push([x, z, f.wetAt(x, z), f.shoreAt(x, z), f.depthAt(x, z), f.bankAt(x, z), fl.x, fl.z, fl.s, f.deckAt(x, z) ?? -1].map((v) => v.toFixed(5)).join(' '));
      }
      rows.push(out.join('\n'));
    }
    expect(rows).toMatchSnapshot();
  });
});

/** Demo levels 4 and 5: a river and a pond whose outflow ends in it, as the server made them. */
const riverLevel = (i: number) => {
  const l = demo[i], wl = l.woodland as unknown as WoodlandInfo, rules = new TileMap(l.w, l.h, Uint8Array.from(l.tiles));
  const view = waterViewMap(rules, wl), river = wl.river as RiverInfo;
  return { rules, view, wl, river, f: riverField(river, view) };
};

describe('the river\'s water field (#361)', () => {
  it('the drawn shore is the shape\'s zero line and lies within 1 tile of a water tile', () => {
    for (const i of [4, 5]) {
      const { view, river, f } = riverLevel(i), shape = riverInsideAt(river);
      for (let z = 5; z < 90; z += 0.77) for (let x = f.box.x0 + 3; x < f.box.x1 - 3; x += 0.43) {
        const v = shape(x, z);
        if (v > 0.15 && toWaterTile(view, x, z) === 0) expect(f.wetAt(x, z)).toBeGreaterThan(0.5);
        if (v < -0.15) expect(f.wetAt(x, z)).toBeLessThan(0.5);
        if (f.wetAt(x, z) > 0.5) expect(toWaterTile(view, x, z)).toBeLessThanOrEqual(1);
      }
    }
  });

  it('deep tiles are deep', () => {
    for (const i of [4, 5]) {
      const { view, f } = riverLevel(i);
      for (let z = 0; z < view.h; z++) for (let x = f.box.x0; x <= f.box.x1; x++) {
        if (view.get(x, z) === TILE_ID.DeepWater) expect(f.depthAt(x + 0.5, z + 0.5)).toBeGreaterThanOrEqual(DEEP_MIN - 0.02);
      }
    }
  });

  it('the current is the rules\' tangent at full strength over the channel, fades across the shallows and runs on under the deck', () => {
    for (const i of [4, 5]) {
      const { rules, view, river, f } = riverLevel(i), [, by, , bh] = river.bridge.rect;
      let channel = 0, shallow = 0, under = 0;
      for (let z = 14; z < 71; z++) for (let x = f.box.x0; x <= f.box.x1; x++) {
        const [cx, cz] = currentAt(river, rules.get(x, z), x + 0.5, z + 0.5), v = f.flowAt(x + 0.5, z + 0.5);
        const onDeck = z >= by && z < by + bh;
        if (rules.get(x, z) === TILE_ID.DeepWater && (cx || cz)) {
          const l = Math.hypot(cx, cz);
          expect(v.s).toBeGreaterThan(0.9); expect(v.x).toBeCloseTo(cx / l, 6); expect(v.z).toBeCloseTo(cz / l, 6); channel++;
        }
        if (view.get(x, z) === TILE_ID.ShallowWater && toDeepTile(view, x + 0.5, z + 0.5) >= 1.5) { expect(v.s).toBeLessThan(0.02); shallow++; }
        if (onDeck && view.get(x, z) === TILE_ID.DeepWater) { expect(f.deckAt(x + 0.5, z + 0.5)).not.toBeNull(); expect(v.s).toBeGreaterThan(0.9); under++; }
      }
      expect(channel).toBeGreaterThan(100);
      expect(shallow).toBeGreaterThan(20);
      expect(under).toBeGreaterThan(6);
    }
  });

  it('the deck is the hump over the stone bridge (the same across it), and nothing elsewhere', () => {
    const { river, f } = riverLevel(4), [bx, by, bw, bh] = river.bridge.rect;
    expect(f.decks).toHaveLength(1);
    expect(f.decks[0]).toMatchObject({ road: true, kind: BRIDGE_KIND.Stone, y: HUMP.lip + HUMP.crown, gaps: river.bridge.gaps });
    for (let k = 0; k <= 10; k++) {
      const y = f.deckAt(bx + (bw * k) / 10, by + (bh * (k % 5)) / 5)!;
      expect(y).toBe(f.deckAt(bx + (bw * k) / 10, by + bh / 2)); // level across the way
      expect(y).toBeGreaterThan(0);
      expect(y).toBeLessThanOrEqual(HUMP.lip + HUMP.crown + 1e-12);
      if (k > 0) expect(Math.sign(y - f.deckAt(bx + (bw * (k - 1)) / 10, by)!)).toBe(k <= 5 ? 1 : -1); // up to the crown, down from it
    }
    expect(f.deckAt(bx + bw / 2, by - 1.5)).toBeNull();
    expect(f.deckAt(bx - 1, by + 1)).toBeNull();
  });

  it('the view map has water under the deck, the parapets and the Barrier rows, deep where the channel is, and changes nothing else', () => {
    for (const i of [4, 5]) {
      const { rules, view, wl, river } = riverLevel(i), [, by, , bh] = river.bridge.rect;
      const rows = new Set([by - 1, by, by + 1, by + 2, by + bh, ...river.ends]);
      const pondBridge = (x: number, z: number): boolean => (wl.pond?.bridges ?? []).some(({ rect: [bx, bz, bw, bh2] }) => x >= bx && x < bx + bw && z >= bz && z < bz + bh2);
      for (let z = 0; z < rules.h; z++) for (let x = 0; x < rules.w; x++) if (!rows.has(z) && !pondBridge(x, z)) expect(view.get(x, z)).toBe(rules.get(x, z));
      for (const z of rows) {
        for (const x of [-2, 0, 2].map((d) => Math.round(river.line[z]) + d)) expect(view.get(x, z)).toBe(TILE_ID.DeepWater);
        const dry = Math.round(river.line[z] + river.half[z]) + 3; // beside the river nothing was water
        expect(isWater(view.get(dry, z))).toBe(isWater(rules.get(dry, z)));
      }
      expect(rules.get(Math.round(river.line[by + 1]), by + 1)).toBe(TILE_ID.Road); // the rules keep the deck
      expect(view.get(river.bridge.rect[0], by + 1)).toBe(rules.get(river.bridge.rect[0], by + 1)); // the dry end of the deck stays
    }
  });

  it('a brook that ends in the river has a second mouth at its last point', () => {
    const { view, wl } = riverLevel(5), pond = wl.pond!, f = pondField(riverLevel(5).rules, pond, view);
    const last = pond.streams.find((s) => s.river)!.points.at(-1)!;
    expect(f.mouths).toHaveLength(2);
    expect(f.mouths.some((m) => Math.hypot(m.x - last[0] / 16, m.z - last[1] / 16) < 1e-9)).toBe(true);
  });

  it('the brook runs on into the river: no bank and no sill part them at its last point', () => {
    const { view, wl, river } = riverLevel(5), own = pondField(riverLevel(5).rules, wl.pond!, view), all = joinFields([own, riverField(river, view)], own);
    const m = own.mouths.find((o) => Math.abs(o.x - river.line[Math.floor(o.z)]) < river.half[Math.floor(o.z)] + 2)!;
    // from a tile up the brook to two tiles into the river, on its line: drawn water with a bed well under the surface
    for (let k = -1; k <= 2; k += 0.125) {
      const x = m.x + m.dx * k, z = m.z + m.dz * k;
      expect(all.wetAt(x, z), `at ${k}`).toBeGreaterThan(0.5);
      expect(all.bankAt(x, z)).toBe(0);
      expect(all.depthAt(x, z), `at ${k}`).toBeGreaterThan(0.2);
    }
  });

  it('joined fields answer as the fields do; one field joins to itself', () => {
    const { rules, view, wl, river } = riverLevel(5), own = pondField(rules, wl.pond!, view), rf = riverField(river, view);
    expect(joinFields([own])).toBe(own);
    const j = joinFields([own, rf], own);
    expect(pondOf(j)).toBe(own);
    expect(pondOf(joinFields([rf], null))).toBeUndefined();
    expect(j.mouths).toHaveLength(2);
    expect(j.decks).toHaveLength(own.decks.length + 1);
    const inBox = (f: PondField, x: number, z: number): boolean => x >= f.box.x0 && x < f.box.x1 && z >= f.box.z0 && z < f.box.z1;
    let bankDiffers = 0, flowFromFirst = 0, flowFromSecond = 0;
    for (let z = 0; z < rules.h; z += 3.1) for (let x = 0; x < rules.w; x += 1.7) {
      const [a, b] = [own, rf];
      expect(j.wetAt(x, z)).toBeCloseTo(1 - (1 - a.wetAt(x, z)) * (1 - b.wetAt(x, z)), 12);
      expect(j.shoreAt(x, z)).toBe(Math.max(a.shoreAt(x, z), b.shoreAt(x, z)));
      expect(j.depthAt(x, z)).toBe(Math.max(a.depthAt(x, z), b.depthAt(x, z)));
      const [ia, ib] = [inBox(a, x, z), inBox(b, x, z)];
      if (ia && ib) {
        // inside both boxes the bank is the smaller, the current the stronger one's
        expect(j.bankAt(x, z)).toBe(Math.min(a.bankAt(x, z), b.bankAt(x, z)));
        if (a.bankAt(x, z) !== b.bankAt(x, z)) bankDiffers++;
        const [fa, fb, fj] = [a.flowAt(x, z), b.flowAt(x, z), j.flowAt(x, z)];
        expect(fj.s).toBe(Math.max(fa.s, fb.s));
        if (fa.s !== fb.s) {
          const stronger = fa.s > fb.s ? fa : fb;
          expect([fj.x, fj.z]).toEqual([stronger.x, stronger.z]);
          if (fa.s > fb.s) flowFromFirst++; else flowFromSecond++;
        }
      } else if (ia || ib) {
        expect(j.bankAt(x, z)).toBe((ia ? a : b).bankAt(x, z));
      }
    }
    // the tests above would pass on a join that ignores a rule only if no point tested it
    expect(bankDiffers).toBeGreaterThan(0);
    expect(flowFromFirst).toBeGreaterThan(0);
    expect(flowFromSecond).toBeGreaterThan(0);
    // a point on a deck only the river's field has is answered with the river's deck height
    const rd = rf.decks[0], [dx, dz] = [(rd.x0 + rd.x1) / 2, (rd.z0 + rd.z1) / 2];
    expect(own.deckAt(dx, dz)).toBeNull();
    expect(rf.deckAt(dx, dz)).not.toBeNull();
    expect(j.deckAt(dx, dz)).toBe(rf.deckAt(dx, dz));
    // the river's water is answered with the river's own numbers
    const { box } = rf, x = Math.round(river.line[40]) + 0.5;
    expect(j.shoreAt(x, 40.5)).toBe(rf.shoreAt(x, 40.5));
    expect(j.bankAt(2, 2)).toBeGreaterThan(2);
    expect(box.z1).toBeGreaterThan(box.z0);
  });

  it('a woodland without water has no view map change and no river field to join', () => {
    const l = demo[1], rules = new TileMap(l.w, l.h, Uint8Array.from(l.tiles));
    const dry = waterViewMap(rules, { pond: null, river: null });
    expect(dry.tiles).toEqual(rules.tiles);
    expect(dry).not.toBe(rules);
  });
});
