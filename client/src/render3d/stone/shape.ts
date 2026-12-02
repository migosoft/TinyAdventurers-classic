// The shape of natural rock (#380 part 4): the stone's height at a point. A rock wall cell beside open ground rises from 0 on its open
// edges to the wall's height within the slope's reach, gently at the foot and steeply above; the reach swings along the wall between a
// tenth of the cell and most of it, and shrinks to 0 with the rock amount and toward a wall cell of masonry, where the face is upright; it is 0 too where a torch hangs (hewn flat). A wall cell with open ground on all four sides
// is a column. A rock floor lies a little below 0, with a basin under each puddle and a groove along each crevice. The slope lies inside
// the wall's own cell and no floor rises above 0, so open ground is exactly as wide as the server's. `rockMesh.ts` meshes all of it.
// Pure: no three. Every number is a first guess.
import type { TileMap } from '../../sim/map';
import { heightAt } from '../heights';
import { STONE_PX, hash, rockAmount, rockWall, wobble, type StoneField } from './field';
import { SIDE_STEP } from './grid';
import { floorIsRock, laid, laidHeight, type Laid } from './laidMesh';
import { piecesOf, type Marks, type Puddle, type Shard } from './place';
import { unplanned } from './plan';

/**
 * How far into its cell a rock wall's slope reaches (tiles): the middle value, a slow swing along the wall (the border wobble's noise, a
 * feature every three tiles) and a fine wobble from point to point, kept between the two ends. So a wall's line bulges in and out by most
 * of a tile, and a long reach is a long gentle foot.
 */
export const REACH = 0.45, REACH_SWING = 0.7, REACH_WOBBLE = 0.1, REACH_MIN = 0.1, REACH_MAX = 0.85;
/** The longest reach where the wall is one cell thick: slopes from its two sides must leave its top standing between them. */
const REACH_THIN = 0.38;
/**
 * The slope's profile over its reach, 0..1: this share of the height rises evenly from the cell's edge on, the rest by the power `STEEP`.
 * The even share is small, so the floor runs into the foot almost without a bend and no lit line follows the cell's edge.
 */
const FOOT_RISE = 0.05, STEEP = 2.2;
/** A rock wall taller than this (tiles; #450, #455) keeps the 2-tile wall's foot in its lower tiles, so a tall wall and a low one beside it share one foot line. Above the foot: `CLIFF`. */
export const FOOT_TOP = 2;
/** Such a wall's slope reaches at least this far into its cell (tiles). */
const TALL_REACH = 0.8;
/**
 * The face of a rock wall above its foot (#455): the rise above `FOOT_TOP` is climbed in steps, each a share of it at its own place across
 * the reach. A step's place wanders along the wall, slowly (bulges and dips, a feature every three tiles) and in flat facets that meet in
 * creases (hard edges). Where steps fall together the rock is a sheer face; where they part there are ledges; a lower step that stands
 * further out than the one above it is a bulge. It all lies inside the wall's own cell, so open ground stays as wide as the server's.
 * Each row: the middle of the step's place (a share of the reach), how far it wanders slowly and in facets, the step's width (narrow: a
 * hard edge), its share of the rise (taken 0.4 to 1.6 times, by a slow noise) and the size of its facets (tiles).
 */
export const CLIFF_NEAR: readonly (readonly number[])[] = [
  [0.4, 0.3, 0.14, 0.05, 0.22, 0.9],
  [0.56, 0.28, 0.14, 0.12, 0.3, 1.4],
  [0.72, 0.22, 0.12, 0.04, 0.26, 0.7],
  [0.87, 0.1, 0.07, 0.08, 0.22, 1.1],
];
/** The far cliff (#509): the same, laid out for the long reach `farReach` gives, over the distance from open ground: three faces with ledges of about a tile between them, the middle one wandering widely, and a last row that is one wide ramp, so no ledge lies dead level. Its noise channels are 16 to 27. */
export const CLIFF: readonly (readonly number[])[] = [
  [0.07, 0.04, 0.03, 0.05, 0.28, 1.2],
  [0.46, 0.20, 0.14, 0.07, 0.40, 2.2],
  [0.84, 0.08, 0.07, 0.06, 0.32, 1.6],
  [0.1, 0, 0, 0.9, 0.12, 1],
];
/** Value noise in [-1, 1] without smoothing, on a turned grid of `size` tiles: flat facets with creases between them. */
function facet(seed: number, x: number, z: number, size: number, c: number): number {
  const gx = (x * 0.8 + z * 0.6) / size, gz = (z * 0.8 - x * 0.6) / size, x0 = Math.floor(gx), z0 = Math.floor(gz);
  const v = (i: number, j: number): number => hash(seed, x0 + i, z0 + j, c) * 2 - 1;
  return mix2(v(0, 0), v(1, 0), v(0, 1), v(1, 1), gx - x0, gz - z0);
}
/** How much of the rise above the foot a point has climbed, 0..1, `t` of the way up the slope's reach (1 and beyond: all of it), by the steps of `table` whose noise channels start at `channel` (three each). */
export function cliffAt(seed: number, t: number, x: number, z: number, table: readonly (readonly number[])[] = CLIFF_NEAR, channel = 4): number {
  let sum = 0, total = 0;
  for (let i = 0; i < table.length; i++) {
    const r = table[i], mid = r[0], slow = r[1], hard = r[2], width = r[3], share = r[4], size = r[5], c = channel + i * 3;
    const at = Math.min(1 - width, Math.max(0.06, mid + slow * wobble(seed, x, z, c) + hard * facet(seed, x, z, size, c + 1)));
    const a = share * (1 + 0.6 * wobble(seed, x + 40, z + 40, c + 2)), k = Math.min(1, Math.max(0, (t - at) / width));
    sum += a * k * k * (3 - 2 * k); total += a;
  }
  return sum / total;
}
/**
 * The far reach of tall rock (#509): how far from open ground a tall wall's cliff climbs, as `farReach` works it out. `SEARCH`: how far (cells) open
 * ground is looked for. The reach swings between `REACH_FAR_MIN` and `REACH_FAR_MAX` about `REACH_FAR` and never takes more than `FAR_LIMIT` of the wall's thickness.
 */
export const SEARCH = 4;
export const REACH_FAR = 2.6, REACH_FAR_SWING = 0.5, REACH_FAR_MIN = 2, REACH_FAR_MAX = 3, FAR_LIMIT = 0.9;
/** The wobble channel of the far reach (0, 1: rock amount, 2: the foot's reach, 4 to 15: the cliff's near profile, 16 to 27: the far cliff). */
const FAR_CHANNEL = 3;
/** The rock stands back from a big crystal: no slope within `NICHE_IN` tiles of its foot, the full one from `NICHE_OUT`. */
const NICHE_IN = 0.16, NICHE_OUT = 0.5;
/** A rock floor's corners lie up to this far below 0 (tiles), a puddle's basin this deep at its middle. */
export const ROUGH = 0.06, BASIN = 0.16;
/** A puddle's water (tiles): below the lowest rock floor round a basin (`ROUGH`), so it ends where the basin's bed crosses it and never lies on the floor outside. */
export const PUDDLE_LEVEL = -0.07;
/** A basin's cell is meshed this fine (quads a side); the basin's depth is taken at those points. */
export const BASIN_GRID = 4;
/** A column's rings: the share of its height and the radius (tiles); the first is the cell's square outline. A column in less than full rock is squarer. */
export const COLUMN: readonly (readonly [number, number])[] = [[0, 0.5], [0.07, 0.44], [0.25, 0.34], [0.5, 0.27], [0.75, 0.31], [0.93, 0.39], [1, 0.43]];
/** The ring a column is narrowest at, and how far a ring's radius wobbles round it (a share). */
const WAIST = 3, COLUMN_WOBBLE = 0.08;

/** A straight piece of a crevice: its ends, half its width and its depth (tiles). */
export interface Seg { x0: number; z0: number; x1: number; z1: number; half: number; depth: number }
/** What the shape of one level is worked out with: the laid floor's pieces, and what was asked before. */
export interface Shape {
  f: StoneField; map: TileMap; marks: Marks; laid: Laid;
  lean: Map<number, number>; low: Map<number, number>; rough: Map<number, boolean>; walls: Map<number, Wall | null>; reach: Map<number, number>;
  /** The puddles, crevice pieces and big crystals that reach a cell. */
  puddles: Map<number, Puddle[]>; segs: Map<number, Seg[]>; niches: Map<number, Shard[]>;
  /** Per cell, the open cells (x, z pairs) within `SEARCH + 1` cells of it: where `openDist` looks. Per corner, `thickAt` and `leanAt` (`farLean`). */
  opens: Map<number, number[]>; thick: Map<number, number>; farLean: Map<number, number>;
  /** Per cell, `latticeOf` and whether it is tall rock (`talls`). */
  lattice: Map<number, Float32Array>; talls: Map<number, boolean>;
}
/** A cell's or a corner's key; a ring of two beyond the map has keys of its own. */
export const keyOf = (s: Shape, x: number, z: number): number => (z + 2) * (s.map.w + 4) + x + 2;
/** The key of a point of the half-tile grid in `reach`. */
const reachKey = (s: Shape, X2: number, Z2: number): number => (Z2 + 4) * (s.map.w * 2 + 8) + X2 + 4;

export function shapeOf(c: Laid): Shape {
  const s: Shape = { f: c.f, map: c.map, marks: c.marks, laid: c, lean: new Map(), low: new Map(), rough: new Map(), walls: new Map(), reach: new Map(), puddles: new Map(), segs: new Map(), niches: new Map(), opens: new Map(), thick: new Map(), farLean: new Map(), lattice: new Map(), talls: new Map() };
  const add = <T>(m: Map<number, T[]>, x: number, z: number, v: T): void => {
    const k = keyOf(s, Math.floor(x), Math.floor(z)), list = m.get(k);
    if (!list) m.set(k, [v]);
    else if (!list.includes(v)) list.push(v);
  };
  /** Every cell within `r` of the point (as a square). */
  const round = <T>(m: Map<number, T[]>, x: number, z: number, r: number, v: T): void => {
    for (let j = Math.floor(z - r); j <= Math.floor(z + r); j++) for (let i = Math.floor(x - r); i <= Math.floor(x + r); i++) add(m, i, j, v);
  };
  for (const p of c.marks.puddles) round(s.puddles, p.x, p.z, p.r, p);
  for (const b of c.marks.shards) if (b.big) round(s.niches, b.x, b.z, NICHE_OUT, b);
  // Hewn flat behind a torch (#391): no reach at the three half-tile points of the wall cell's edge the torch hangs on, so that face
  // stands upright in the edge, one tile wide, and runs into the natural slope within the cells beside it. `reachAt` finds them as asked before.
  for (const t of c.marks.torches) for (const k of [-1, 0, 1]) s.reach.set(reachKey(s, Math.round(t.x * 2) + k * Math.abs(t.nz), Math.round(t.z * 2) + k * Math.abs(t.nx)), 0);
  for (const cr of c.marks.crevices) {
    for (const [x0, z0, x1, z1] of piecesOf(cr)) {
      const seg: Seg = { x0, z0, x1, z1, half: cr.width / 2, depth: cr.depth }, n = Math.ceil(Math.hypot(x1 - x0, z1 - z0) / 0.05);
      // a piece shapes the floor up to its width beyond its line and its ends
      for (let i = 0; i <= n; i++) round(s.segs, x0 + ((x1 - x0) * i) / n, z0 + ((z1 - z0) * i) / n, cr.width, seg);
    }
  }
  return s;
}

// The shape the two functions below were last asked with, per level.
// shortcut: it outlives a tile change that moves a cell's height or a dip (the mesh makes its own per chunk, so only later callers such as the cover would read stale floor levels); drop it from the view's `tileChanged` if such a caller needs it after one.
const kept = new WeakMap<Marks, Shape>(), KEPT_CELLS = 4096;
type Skip = (x: number, z: number) => boolean;
function shapeFor(f: StoneField, map: TileMap, marks: Marks, skip?: Skip): Shape {
  let s = kept.get(marks);
  if (!s || s.f !== f || s.map !== map || s.laid.skip !== skip || s.laid.cells.size > KEPT_CELLS) kept.set(marks, (s = shapeOf(laid(map, f, unplanned(), marks, 0, 0, -1, skip))));
  return s;
}

/**
 * The stone's height at a point (tiles): 0 or below on open ground (unevenness, basins, crevices), up to the wall's height inside a wall cell. Blended
 * with the upright laid face by `rockAmount`. `skip`: the cells another mesh draws, as `buildStoneChunk` is given them (the woodland's ground).
 */
export function stoneHeight(f: StoneField, map: TileMap, marks: Marks, x: number, z: number, skip?: Skip): number {
  return heightIn(shapeFor(f, map, marks, skip), x, z);
}
/** The floor's height at a point of open ground, at or below 0: laid blocks' levels or the rock floor. What the cover and the dips stand on. `skip` as for `stoneHeight`. */
export function floorHeight(f: StoneField, map: TileMap, marks: Marks, x: number, z: number, skip?: Skip): number {
  return floorIn(shapeFor(f, map, marks, skip), x, z);
}

export function heightIn(s: Shape, x: number, z: number): number {
  return cellHeight(s, Math.floor(x), Math.floor(z), x, z);
}
/** The stone's height at a point of the cell (cx, cz), which may lie on the cell's edge. */
function cellHeight(s: Shape, cx: number, cz: number, x: number, z: number): number {
  const h = heightAt(s.map, cx, cz);
  if (h === 0) return floorIn(s, x, z);
  const w = wallOf(s, cx, cz);
  if (!w) return tallRockBehind(s, cx, cz) ? tallH(s, h, null, x, z) : h;
  if (isColumn(w)) return columnY(s, w, x, z);
  if (h > FOOT_TOP) return tallH(s, h, w, x, z);
  const d = [w.z + 1 - z, z - w.z, w.x + 1 - x, x - w.x];
  return wallY(s, w, d.map((di, side) => (w.open[side] ? along(di, sideReach(w, side, x, z)) : 1)), w.diag.map((on, k) => (on ? along(cornerGap(w, k, x, z), w.reach[cornerKnot(k)]) : 1)), x, z);
}

// ---- rock walls
/** A wall cell: which sides (the order of `SIDE_STEP`: south, north, east, west) border a lower cell, and which corners (east: +1, south: +2) touch one only there. */
export interface Wall {
  x: number; z: number; h: number; open: boolean[]; diag: boolean[];
  /** The height of the lower cell beside each side and corner (0: open ground): where the rock's slope starts, so it never dives below a lower wall. */
  base: number[]; dbase: number[];
  /** How far a slope reaches into the wall from a foot at each of the cell's nine points half a tile apart, row by row; between them evenly. `reachTall`: the same for the slopes of a tall wall that rise from a lower wall (#509); `reach` is that of the slopes from open ground. */
  reach: number[]; reachTall: number[];
  /** How much of the rock's lean the cell's middle has (`cornerLean`). */
  lean: number;
}
/** The wall cell (x, z) where it is shaped as rock (`rockWall`) and touches lower ground; null: masonry, or solid rock all round (a level top). */
export function wallOf(s: Shape, x: number, z: number): Wall | null {
  const k = keyOf(s, x, z);
  let w = s.walls.get(k);
  if (w !== undefined) return w;
  w = null;
  if (rockWall(s.f, s.map, x, z)) {
    const map = s.map, h = heightAt(map, x, z), low = (dx: number, dz: number): boolean => heightAt(map, x + dx, z + dz) < h;
    const open = SIDE_STEP.map(([dx, dz]) => low(dx, dz));
    const diag = [0, 1, 2, 3].map((i) => { const dx = i & 1 ? 1 : -1, dz = i & 2 ? 1 : -1; return low(dx, dz) && !low(dx, 0) && !low(0, dz); });
    if (open.some(Boolean) || diag.some(Boolean)) {
      const c = [cornerLean(s, x, z), cornerLean(s, x + 1, z), cornerLean(s, x, z + 1), cornerLean(s, x + 1, z + 1)];
      const reachBy = (at: (s: Shape, X2: number, Z2: number) => number): number[] => Array.from({ length: 9 }, (_, i) => mix2(c[0], c[1], c[2], c[3], (i % 3) / 2, Math.floor(i / 3) / 2) * at(s, x * 2 + (i % 3), z * 2 + Math.floor(i / 3)));
      const reach = reachBy(reachAt), reachTall = h > FOOT_TOP ? reachBy(tallReachAt) : reach;
      // with no reach anywhere (masonry at every corner) the cell is an upright block: a level top and flat faces
      const base = SIDE_STEP.map(([dx, dz]) => heightAt(map, x + dx, z + dz)), dbase = [0, 1, 2, 3].map((i) => heightAt(map, x + (i & 1 ? 1 : -1), z + (i & 2 ? 1 : -1)));
      if (open.every(Boolean) || reach.some((r) => r > 0)) w = { x, z, h, open, diag, base, dbase, reach, reachTall, lean: (c[0] + c[1] + c[2] + c[3]) / 4 };
    }
  }
  s.walls.set(k, w);
  return w;
}
/** Open ground on all four sides: a natural column. */
export const isColumn = (w: Wall): boolean => w.open.every(Boolean);

/** Whether a point of the half-tile grid (X2, Z2 in half tiles) touches open ground: lies in an open cell or on its edge. */
function touchesOpen(map: TileMap, X2: number, Z2: number): boolean {
  for (let z = (Z2 - 1) >> 1; z <= Z2 >> 1; z++) for (let x = (X2 - 1) >> 1; x <= X2 >> 1; x++) if (heightAt(map, x, z) === 0) return true;
  return false;
}
/** Whether the wall is thin at a point of the half-tile grid: open ground lies one tile on through it. */
const thinAt = (map: TileMap, X2: number, Z2: number): boolean => SIDE_STEP.some(([dx, dz]) => touchesOpen(map, X2 + dx * 2, Z2 + dz * 2) && !touchesOpen(map, X2 + dx, Z2 + dz));
/** The reach of a wall taller than `FOOT_TOP`: at least `TALL_REACH`, so the cliff's steps have room to part. Not where the wall is thin or hewn flat. */
function tallReachAt(s: Shape, X2: number, Z2: number): number {
  const r = reachAt(s, X2, Z2);
  return r === 0 || thinAt(s.map, X2, Z2) ? r : Math.max(r, TALL_REACH);
}
/**
 * The reach in full rock at a point of the half-tile grid. The points are the map's, so cells side by side agree along their edge. Where
 * open ground lies one tile on through the wall, the wall is thin there and the reach stops short of its middle.
 */
function reachAt(s: Shape, X2: number, Z2: number): number {
  const k = reachKey(s, X2, Z2);
  let r = s.reach.get(k);
  if (r === undefined) {
    r = Math.min(REACH_MAX, Math.max(REACH_MIN, REACH + REACH_SWING * wobble(s.f.seed, X2 / 2, Z2 / 2, 2) + REACH_WOBBLE * (hash(s.f.seed, X2, Z2, 72) * 2 - 1)));
    if (thinAt(s.map, X2, Z2)) r = Math.min(r, REACH_THIN);
    s.reach.set(k, r);
  }
  return r;
}

/** How much of the rock's lean a cell corner has, 0..1: the rock amount, and 0 where a wall cell of masonry touches it, so the rock stands upright against masonry. */
function cornerLean(s: Shape, X: number, Z: number): number {
  const k = keyOf(s, X, Z);
  let v = s.lean.get(k);
  if (v === undefined) {
    v = rockAmount(s.f, s.map, X, Z);
    for (let j = Z - 1; j <= Z; j++) for (let i = X - 1; i <= X; i++) if (heightAt(s.map, i, j) > 0 && !rockWall(s.f, s.map, i, j)) v = 0;
    s.lean.set(k, v);
  }
  return v;
}
/** A rock wall cell taller than `FOOT_TOP`. */
export function tallRock(s: Shape, x: number, z: number): boolean {
  if (x < 0 || z < 0 || x >= s.map.w || z >= s.map.h) return false;
  const k = keyOf(s, x, z);
  let v = s.talls.get(k); // kept per cell: `rockWall` reads the rock field, and the mesh and the heights ask for the same cells over and over
  if (v === undefined) s.talls.set(k, v = heightAt(s.map, x, z) > FOOT_TOP && rockWall(s.f, s.map, x, z));
  return v;
}
/** A tall rock cell with no lower cell beside it, not even at a corner: the cliff of the wall's far side leans back over it. Any other cell `wallOf` leaves null is an upright block. */
export function tallRockBehind(s: Shape, x: number, z: number): boolean {
  if (!tallRock(s, x, z)) return false;
  const h = heightAt(s.map, x, z);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) if (heightAt(s.map, x + dx, z + dz) < h) return false;
  return true;
}
/** The open cells (x, z pairs) near the cell, listed once per cell. */
function opensOf(s: Shape, cx: number, cz: number): number[] {
  const k = keyOf(s, cx, cz);
  let o = s.opens.get(k);
  if (!o) {
    o = [];
    const R = SEARCH + 1; // a cell k cells off lies at least k - 1 tiles from every point of this one
    for (let z = Math.max(0, cz - R); z <= Math.min(s.map.h - 1, cz + R); z++) for (let x = Math.max(0, cx - R); x <= Math.min(s.map.w - 1, cx + R); x++) if (heightAt(s.map, x, z) === 0) o.push(x, z);
    s.opens.set(k, o);
  }
  return o;
}
/** The index (into the x, z pairs `o`) of the open cell nearest the point, -1 if `o` is empty. */
function nearestIndex(o: readonly number[], x: number, z: number): number {
  let d = Infinity, at = -1;
  for (let i = 0; i < o.length; i += 2) {
    const e = openDistTo(o[i], o[i + 1], x, z);
    if (e < d) { d = e; at = i; }
  }
  return at;
}
/** The straight distance from the point to the nearest open cell (tiles; 0 on its edge), `Infinity` if none lies within `SEARCH`. Allocates nothing. */
export function openDist(s: Shape, x: number, z: number): number {
  const o = opensOf(s, Math.floor(x), Math.floor(z));
  let d = Infinity;
  for (let i = 0; i < o.length; i += 2) d = Math.min(d, openDistTo(o[i], o[i + 1], x, z));
  return d > SEARCH ? Infinity : d;
}
/** The straight distance from the point to the open cell (ox, oz)'s square. */
export const openDistTo = (ox: number, oz: number, x: number, z: number): number => Math.hypot(Math.max(ox - x, 0, x - ox - 1), Math.max(oz - z, 0, z - oz - 1));
export function nearestOpen(s: Shape, x: number, z: number): [number, number] | null {
  const o = opensOf(s, Math.floor(x), Math.floor(z)), i = nearestIndex(o, x, z);
  return i >= 0 && openDistTo(o[i], o[i + 1], x, z) <= SEARCH ? [o[i], o[i + 1]] : null;
}

/** `L` at a corner: 0 at masonry (`cornerLean` 0), growing to 1 in 3 tiles from it, so rock never dips behind a laid face. */
function leanAt(s: Shape, X: number, Z: number): number {
  const k = keyOf(s, X, Z);
  let v = s.farLean.get(k);
  if (v === undefined) {
    v = 1;
    for (let j = Math.max(0, Z - 3); j <= Math.min(s.map.h, Z + 3); j++) for (let i = Math.max(0, X - 3); i <= Math.min(s.map.w, X + 3); i++) v = Math.min(v, cornerLean(s, i, j) + Math.hypot(i - X, j - Z) / 3);
    s.farLean.set(k, v);
  }
  return v;
}
/** `M` at a corner: the greatest `openDist` over the half-tile points within 3 tiles that touch tall rock and lie 1 tile from every lower wall (0 if none). */
function thickAt(s: Shape, X: number, Z: number): number {
  const k = keyOf(s, X, Z);
  let m = s.thick.get(k);
  if (m === undefined) {
    m = 0;
    for (let Z2 = (Z - 3) * 2; Z2 <= (Z + 3) * 2; Z2++) for (let X2 = (X - 3) * 2; X2 <= (X + 3) * 2; X2++) {
      const px = X2 / 2, pz = Z2 / 2;
      if (Math.hypot(px - X, pz - Z) > 3) continue;
      let tall = false, h = 0;
      for (let z = (Z2 - 1) >> 1; z <= Z2 >> 1; z++) for (let x = (X2 - 1) >> 1; x <= X2 >> 1; x++) if (tallRock(s, x, z)) { tall = true; h = Math.max(h, heightAt(s.map, x, z)); }
      if (!tall) continue;
      let ok = true;
      for (let z = Math.floor(pz - 1); z <= Math.floor(pz + 1) && ok; z++) for (let x = Math.floor(px - 1); x <= Math.floor(px + 1); x++) {
        const lower = x >= 0 && z >= 0 && x < s.map.w && z < s.map.h && heightAt(s.map, x, z) > 0 && heightAt(s.map, x, z) < h;
        if (lower && Math.hypot(Math.max(x - px, 0, px - x - 1), Math.max(z - pz, 0, pz - z - 1)) < 1) { ok = false; break; }
      }
      if (ok) m = Math.max(m, Math.min(SEARCH, openDist(s, px, pz)));
    }
    s.thick.set(k, m);
  }
  return m;
}
/** How far from open ground the cliff of tall rock climbs at a point (tiles, continuous): `REACH_FAR` swung by a slow noise, shortened toward masonry and held under `FAR_LIMIT` of the wall's thickness. */
export function farReach(s: Shape, x: number, z: number): number {
  const X = Math.floor(x), Z = Math.floor(z), fx = x - X, fz = z - Z;
  const swing = Math.min(REACH_FAR_MAX, Math.max(REACH_FAR_MIN, REACH_FAR + REACH_FAR_SWING * wobble(s.f.seed, x, z, FAR_CHANNEL)));
  return Math.min(swing * mix2(leanAt(s, X, Z), leanAt(s, X + 1, Z), leanAt(s, X, Z + 1), leanAt(s, X + 1, Z + 1), fx, fz), FAR_LIMIT * mix2(thickAt(s, X, Z), thickAt(s, X + 1, Z), thickAt(s, X, Z + 1), thickAt(s, X + 1, Z + 1), fx, fz));
}
const mix2 = (a: number, b: number, c: number, d: number, fx: number, fz: number): number => a + (b - a) * fx + (c - a) * fz + (a - b - c + d) * fx * fz;
/** How far the slope reaches into the wall from the point (x, z) of its foot, in the cell or on its edge. */
function reach(w: Wall, x: number, z: number, tall: boolean): number {
  const fx = (x - w.x) * 2, fz = (z - w.z) * 2, i = fx < 1 ? 0 : 1, j = fz < 1 ? 0 : 1, r = tall ? w.reachTall : w.reach, k = j * 3 + i;
  // exact on the cell's edges (`mix2` leaves a rounding rest there): an edge without reach has exactly none between its points, or the upright face would tear
  const tx = fx - i, tz = fz - j;
  return (r[k] * (1 - tx) + r[k + 1] * tx) * (1 - tz) + (r[k + 3] * (1 - tx) + r[k + 4] * tx) * tz;
}

/** The reach of the slope that rises from an open side of the wall cell, taken where the point (px, pz) lies along that side. */
export function sideReach(w: Wall, side: number, px: number, pz: number, tall = false): number {
  const [dx, dz] = SIDE_STEP[side];
  return reach(w, dx ? w.x + (dx > 0 ? 1 : 0) : px, dz ? w.z + (dz > 0 ? 1 : 0) : pz, tall);
}
/** Where a corner (east: +1, south: +2) lies among the cell's nine reach points, and how far a point lies from it. */
export const cornerKnot = (k: number): number => (k & 1 ? 2 : 0) + (k & 2 ? 6 : 0);
export const cornerGap = (w: Wall, k: number, px: number, pz: number): number => Math.hypot(px - w.x - (k & 1), pz - w.z - (k >> 1));
/** How far up a slope a point lies, 0 at its foot .. 1 at the slope's reach `r` and beyond; with no reach the wall is upright in the edge. */
export const along = (d: number, r: number): number => (r > 0 ? Math.min(1, d / r) : d > 0 ? 1 : 0);

/**
 * The height of a rock wall at a point, from how far up each open side's slope it lies (`p`, 1 for a side that is not open) and up the
 * slope round each corner that alone touches open ground (`c`, 1 for the others): `along`, or the mesh's own where a slope has no reach.
 * Two slopes that meet round the wall's top between them; round such a corner the slope turns in a quarter circle.
 */
export function wallY(s: Shape, w: Wall, p: readonly number[], c: readonly number[], px: number, pz: number): number {
  const t = slopeT(s, w, p, c, px, pz), base = footBase(s, w, p, c, px, pz), rise = w.h - base;
  // the foot in the lower tiles, the cliff's steps above
  return base + Math.min(rise, FOOT_TOP) * profileOf(t) + (rise > FOOT_TOP ? (rise - FOOT_TOP) * cliffAt(s.f.seed, t, px, pz) : 0);
}
/** How far up the slopes a point lies, 0..1 (see `wallY`), less where a big crystal's niche is. */
function slopeT(s: Shape, w: Wall, p: readonly number[], c: readonly number[], px: number, pz: number): number {
  const u = Math.min(p[3], p[2]), v = Math.min(p[1], p[0]);
  let t = Math.max(0, 1 - Math.sqrt((1 - u) ** 2 + (1 - v) ** 2 + (1 - c[0]) ** 2 + (1 - c[1]) ** 2 + (1 - c[2]) ** 2 + (1 - c[3]) ** 2));
  const nb = s.niches.get(keyOf(s, w.x, w.z));
  if (nb) for (const b of nb) {
    const k = Math.min(1, Math.max(0, (Math.hypot(px - b.x, pz - b.z) - NICHE_IN) / (NICHE_OUT - NICHE_IN)));
    t *= k * k * (3 - 2 * k);
  }
  return t;
}
const profileOf = (t: number): number => FOOT_RISE * t + (1 - FOOT_RISE) * t ** STEEP;
const clampTo = (v: number, lo: number): number => Math.min(lo + 1, Math.max(lo, v));
/** The wall's surface at a foot, the sides' (0 to 3) then the corners' (4 to 7): 0 beside open ground. */
function footAt(s: Shape, w: Wall, i: number, px: number, pz: number): number {
  if (i >= 4) { const k = i - 4; return w.dbase[k] === 0 ? 0 : cellHeight(s, w.x + (k & 1 ? 1 : -1), w.z + (k & 2 ? 1 : -1), w.x + (k & 1), w.z + (k >> 1)); }
  return w.base[i] === 0 ? 0 : cellHeight(s, w.x + SIDE_STEP[i][0], w.z + SIDE_STEP[i][1], i < 2 ? clampTo(px, w.x) : w.x + (i === 2 ? 1 : 0), i < 2 ? w.z + (i === 0 ? 1 : 0) : clampTo(pz, w.z));
}
/**
 * Where the slope starts: on the lower wall beside its foot (0 beside open ground), on that wall's own surface at the nearest point of the
 * shared edge, so the rock grows out of the lower wall without a gap. Between two feet it starts between them, by how near each is, so
 * the face does not fold where the nearest foot changes sides (#455). On a foot itself it starts exactly there.
 */
function footBase(s: Shape, w: Wall, p: readonly number[], c: readonly number[], px: number, pz: number): number {
  let on = Infinity, sum = 0, weight = 0;
  for (let i = 0; i < 8; i++) {
    const q = i < 4 ? p[i] : c[i - 4];
    if (q >= 1) continue;
    if (q <= 0) on = Math.min(on, footAt(s, w, i, px, pz));
    else { const k = (1 - q) / q; sum += k * footAt(s, w, i, px, pz); weight += k; }
  }
  return on < Infinity ? on : weight > 0 ? sum / weight : 0;
}

/** Whether corner `k` of a tall wall cell has a slope of its own: `diag`, or an open diagonal neighbour with a lower wall beside it (unless an open side already slopes there). */
export const tallCorner = (w: Wall, k: number): boolean => w.diag[k] || (w.dbase[k] === 0 && w.base[k & 1 ? 2 : 3] !== 0 && w.base[k & 2 ? 0 : 1] !== 0);
/** The height of a tall rock cell's wall (`h`;`w` null: no lower neighbour) at a point, as `tallY` has it, with scratch arrays per call depth (a foot's height asks for another cell's). */
const scratch: { po: number[]; co: number[]; pw: number[]; cw: number[] }[] = [];
let scratchAt = 0;
function tallH(s: Shape, h: number, w: Wall | null, x: number, z: number, p?: readonly number[], c?: readonly number[]): number {
  const S = (scratch[scratchAt] ??= { po: [1, 1, 1, 1], co: [1, 1, 1, 1], pw: [1, 1, 1, 1], cw: [1, 1, 1, 1] });
  scratchAt++;
  let t = 1, wall = h;
  if (w) {
    let openAny = false, wallAny = false;
    // the slopes from open ground (base 0) and the slopes from lower walls, each with its own reach
    for (let i = 0; i < 4; i++) {
      S.po[i] = S.pw[i] = 1;
      if (!w.open[i]) continue;
      const near = w.base[i] === 0, q = p ? p[i] : along(i === 0 ? w.z + 1 - z : i === 1 ? z - w.z : i === 2 ? w.x + 1 - x : x - w.x, sideReach(w, i, x, z, !near));
      if (near) { S.po[i] = q; openAny = true; } else { S.pw[i] = q; wallAny = true; }
    }
    for (let k = 0; k < 4; k++) {
      S.co[k] = S.cw[k] = 1;
      // an open diagonal neighbour is a corner of the open term even where a lower wall lies beside it (`diag` leaves that out), unless an open side already slopes there
      const near = w.dbase[k] === 0;
      if (!tallCorner(w, k)) continue;
      const q = c ? c[k] : along(cornerGap(w, k, x, z), (near ? w.reach : w.reachTall)[cornerKnot(k)]);
      if (near) { S.co[k] = q; openAny = true; } else { S.cw[k] = q; wallAny = true; }
    }
    if (openAny) t = slopeT(s, w, S.po, S.co, x, z);
    if (wallAny) wall = wallY(s, w, S.pw, S.cw, x, z);
  }
  // the cliff never climbs ahead of the foot: with no far reach it climbs over the foot's own reach, against masonry or a torch it stays upright
  const open = FOOT_TOP * profileOf(t) + (h - FOOT_TOP) * cliffAt(s.f.seed, Math.min(along(openDist(s, x, z), farReach(s, x, z)), t), x, z, CLIFF, 16);
  scratchAt--;
  return Math.min(open, wall);
}
/**
 * The height of a rock wall taller than `FOOT_TOP` that is not a column, at a point of its cell `w` (null: the cell has no lower neighbour, as `wallOf` says) (#509):
 * the lower of the cliff over the distance from open ground (`open`) and the back slope from the lower walls beside it (`wall`). `p`, `c`: how far
 * up each side's and corner's slope the point lies, as the mesh has them (without: by `along` of the wall's reach).
 */
export function tallY(s: Shape, w: Wall | null, x: number, z: number, p?: readonly number[], c?: readonly number[]): number {
  return tallH(s, w ? w.h : heightAt(s.map, Math.floor(x), Math.floor(z)), w, x, z, p, c);
}
export const LATTICE = 8;
/** The cell's `(LATTICE + 1)²` heights at its lattice points, row by row (z, then x), open ground as 0. */
export function latticeOf(s: Shape, x: number, z: number): Float32Array {
  const cx = Math.floor(x), cz = Math.floor(z), k = keyOf(s, cx, cz);
  let l = s.lattice.get(k);
  if (!l) {
    const n = LATTICE + 1;
    l = new Float32Array(n * n);
    if (heightAt(s.map, cx, cz) > 0) for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) l[j * n + i] = cellHeight(s, cx, cz, cx + i / LATTICE, cz + j / LATTICE);
    s.lattice.set(k, l);
  }
  return l;
}

/** Where a column's foot starts toward the angle `ang`: the lower wall beside that side of the cell (0 beside open ground). */
export const columnBase = (w: Wall, ang: number): number => w.base[Math.abs(Math.cos(ang)) >= Math.abs(Math.sin(ang)) ? (Math.cos(ang) > 0 ? 2 : 3) : Math.sin(ang) > 0 ? 0 : 1];

/** A column's radius at ring `k` toward the angle `ang`: the cell's square at the foot; above it round, the squarer the less rock there is. */
export function columnRadius(s: Shape, w: Wall, k: number, ang: number): number {
  const square = 0.5 / Math.max(Math.abs(Math.cos(ang)), Math.abs(Math.sin(ang)));
  if (k === 0) return square;
  const round = COLUMN[k][1] * (1 + COLUMN_WOBBLE * Math.sin(ang * 3 + hash(s.f.seed, w.x, w.z, 80 + k) * 7));
  return square + (round - square) * w.lean;
}
/** A column seen from above: its top, and round that its foot down to the waist's width (the waist itself lies under the top). */
function columnY(s: Shape, w: Wall, x: number, z: number): number {
  const dx = x - w.x - 0.5, dz = z - w.z - 0.5, r = Math.hypot(dx, dz), ang = Math.atan2(dz, dx);
  const b = columnBase(w, ang);
  if (r <= columnRadius(s, w, COLUMN.length - 1, ang)) return w.h;
  for (let k = WAIST; k > 0; k--) {
    const r0 = columnRadius(s, w, k, ang), r1 = columnRadius(s, w, k - 1, ang);
    if (r <= r1) return b + (w.h - b) * (r1 > r0 ? COLUMN[k][0] + ((COLUMN[k - 1][0] - COLUMN[k][0]) * (Math.max(r, r0) - r0)) / (r1 - r0) : COLUMN[k][0]);
  }
  return b;
}

// ---- floors
/** A floor cell of uneven rock: rock all over, and so is every floor cell beside it, so laid stone always lies beside a level piece. */
export function roughCell(s: Shape, x: number, z: number): boolean {
  const k = keyOf(s, x, z);
  let r = s.rough.get(k);
  if (r === undefined) s.rough.set(k, (r = floorIsRock(s.laid, x, z) === true && SIDE_STEP.every(([dx, dz]) => floorIsRock(s.laid, x + dx, z + dz) !== false)));
  return r;
}
/** Whether the four cells round a corner all pass. */
const roundCorner = (X: number, Z: number, ok: (x: number, z: number) => boolean): boolean => ok(X - 1, Z - 1) && ok(X, Z - 1) && ok(X - 1, Z) && ok(X, Z);
/**
 * A corner of the rock floor, at or below 0: 0 where anything but uneven rock touches it, so the floor lies at 0 along a wall's foot,
 * along laid stone and along the dip mesh's cells.
 */
export function cornerLow(s: Shape, X: number, Z: number): number {
  const k = keyOf(s, X, Z);
  let v = s.low.get(k);
  if (v === undefined) s.low.set(k, (v = roundCorner(X, Z, (x, z) => roughCell(s, x, z)) ? -ROUGH * hash(s.f.seed, X, Z, 71) : 0));
  return v;
}
/** 1 at a corner where basins and grooves may lie (uneven rock and walls round it), 0 where a level floor or a dip touches it. */
const cornerDeep = (s: Shape, X: number, Z: number): number => (roundCorner(X, Z, (x, z) => roughCell(s, x, z) || heightAt(s.map, x, z) > 0) ? 1 : 0);
const deepAt = (s: Shape, x: number, z: number): number => {
  const X = Math.floor(x), Z = Math.floor(z);
  return mix2(cornerDeep(s, X, Z), cornerDeep(s, X + 1, Z), cornerDeep(s, X, Z + 1), cornerDeep(s, X + 1, Z + 1), x - X, z - Z);
};
/** Between the four corners of a square cut in two triangles along the line from (1, 0) to (0, 1), as the mesh cuts it. */
const tri = (a: number, b: number, c: number, d: number, fx: number, fz: number): number => (fx + fz < 1 ? a + (b - a) * fx + (c - a) * fz : d + (c - d) * (1 - fx) + (b - d) * (1 - fz));
/** The depth of the puddles' basins at a point: a bowl under each. */
function basinAt(s: Shape, ps: readonly Puddle[], x: number, z: number): number {
  let b = 0;
  for (const p of ps) b = Math.max(b, 1 - ((x - p.x) ** 2 + (z - p.z) ** 2) / (p.r * p.r));
  return b > 0 ? b * BASIN * deepAt(s, x, z) : 0;
}
/** The depth of the crevices at a point: full on a piece's line, none from half its width. */
export function grooveAt(segs: readonly Seg[], x: number, z: number): number {
  let g = 0;
  for (const c of segs) {
    const dx = c.x1 - c.x0, dz = c.z1 - c.z0, t = Math.min(1, Math.max(0, ((x - c.x0) * dx + (z - c.z0) * dz) / (dx * dx + dz * dz || 1)));
    g = Math.max(g, c.depth * (1 - Math.hypot(x - c.x0 - dx * t, z - c.z0 - dz * t) / c.half));
  }
  return g;
}

/**
 * The floor at a point of open ground. Laid stone and level rock: the piece's own height. Uneven rock: between the cell's corners, less
 * the basins (taken at the points of `BASIN_GRID`, between them as the mesh lies) and the crevices' grooves.
 */
export function floorIn(s: Shape, x: number, z: number): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  if (!roughCell(s, cx, cz)) return laidHeight(s.laid, x * STONE_PX, z * STONE_PX) ?? 0;
  const fx = x - cx, fz = z - cz, k = keyOf(s, cx, cz);
  let h = tri(cornerLow(s, cx, cz), cornerLow(s, cx + 1, cz), cornerLow(s, cx, cz + 1), cornerLow(s, cx + 1, cz + 1), fx, fz);
  const ps = s.puddles.get(k), segs = s.segs.get(k);
  if (ps) {
    const G = BASIN_GRID, i = Math.min(G - 1, Math.floor(fx * G)), j = Math.min(G - 1, Math.floor(fz * G));
    const b = (a: number, c: number): number => basinAt(s, ps, cx + (i + a) / G, cz + (j + c) / G);
    h -= tri(b(0, 0), b(1, 0), b(0, 1), b(1, 1), fx * G - i, fz * G - j);
  }
  if (segs) h -= grooveAt(segs, x, z) * deepAt(s, x, z);
  return h;
}
