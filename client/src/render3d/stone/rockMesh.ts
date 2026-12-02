// The mesh of natural rock (#380 part 4), after `shape.ts`: a rock wall cell beside open ground as a grid over the cell that is fine
// across each slope and coarse elsewhere, a column as rings, and the rock floor: two triangles a cell, finer under a puddle, and cut
// along every crevice's piece, so a groove's edges are edges of triangles. Pure: no three.
import { heightAt } from '../heights';
import { STONE_PX } from './field';
import { FACE_W } from './format';
import { KIND, SIDE_STEP } from './grid';
import { NONE, type Corner, type Out, type Vec3 } from './laidMesh';
import { slotZ, type Face, type SheetPlan } from './plan';
import { BASIN_GRID, COLUMN, FOOT_TOP, LATTICE, along, columnBase, columnRadius, cornerGap, cornerKnot, cornerLow, floorIn, grooveAt, heightIn, isColumn, keyOf, latticeOf, nearestOpen, openDistTo, SEARCH, sideReach, tallCorner, tallRock, tallY, wallOf, wallY, type Seg, type Shape, type Wall } from './shape';
/** The vertex places of a wall cell's slope grid, `nx` by `nz`, row by row. */
interface Grid { at: Vec3[]; nx: number; nz: number }
/** What the rock is meshed with: the level's shape, the sheets' plan, the chunk's ground texel of a world point and the grids made so far (per cell). */
export interface RockEnv { s: Shape; plan: SheetPlan; ground(x: number, z: number): Vec3; grids: Map<number, Grid> }

/** The rows of vertices across a slope, as shares of its reach: closer together where it is steep. */
export const SLOPE_ROWS = [0, 0.4, 0.65, 0.85, 1];
/** The quads between a slope and the cell's far edge or the slope of the other side, and along a side without a slope. */
const FILL = 2, PLAIN = 4;
/** A wall taller than `FOOT_TOP` (#455): the rows across a slope and the quads along a side without one, fine enough for the cliff's ledges and creases; `TALL_FILL`: the cliff runs on behind the foot's rows (#509). */
const TALL_ROWS = [0, 0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1], TALL_PLAIN = 8, TALL_FILL = 6;
/** A vertex at height 0 whose normal points up at least this much is where a slope leaves the floor (below it: the foot of an upright face). */
const FOOT_UP = 0.6;
/** The rows of two slopes from opposite sides are spread over no more than this share of the cell together. */
const MEET = 0.96;
/** A rock wall's vertex reads light and sight inside the nearest open cell: this far (tiles) at the foot, and further by its depth in the wall up to `PUSH_IN`. */
export const PUSH_IN = 0.2, PUSH_FOOT = 0.02;
/** The normal is the height's fall over this distance (tiles). */
const NORMAL_STEP = 0.02;
/** A column's sides round. */
const COLUMN_SIDES = 16;

/** The offset from a point of the wall cell (x, z) to the point `PUSH_IN` inside the nearest lower cell beside it; tall rock reads in the nearest open cell within `SEARCH`. */
function pushOf(e: RockEnv, x: number, z: number, px: number, pz: number): [number, number] {
  const open = tallRock(e.s, x, z) ? nearestOpen(e.s, px, pz) : null;
  let best = open ? openDistTo(open[0], open[1], px, pz) ** 2 : Infinity, cx = open ? open[0] : x, cz = open ? open[1] : z;
  if (!open) for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    if (heightAt(e.s.map, x + dx, z + dz) >= heightAt(e.s.map, x, z)) continue;
    const d = Math.max(x + dx - px, 0, px - x - dx - 1) ** 2 + Math.max(z + dz - pz, 0, pz - z - dz - 1) ** 2;
    if (d < best) { best = d; cx = x + dx; cz = z + dz; }
  }
  // at the foot hardly inside, so the slope is lit as the floor it rises from; deeper in the wall further, clear of the wall's own shade
  const m = Math.min(PUSH_IN, PUSH_FOOT + Math.sqrt(best));
  return [Math.min(cx + 1 - m, Math.max(cx + m, px)) - px, Math.min(cz + 1 - m, Math.max(cz + m, pz)) - pz];
}

/**
 * A vertex of a wall cell's rock. Its wall texels: the px of the face on its side of the cell at its height; round a corner that alone
 * touches open ground, the px of the face that ends in that corner, mirrored, so the rock runs on round the corner.
 */
function wallCorner(e: RockEnv, w: Wall, px: number, y: number, pz: number, south: boolean, east: boolean): Corner {
  const texel = (side: number, x: number, z: number, own: boolean, at: number): Vec3 => {
    const slot = e.plan.slotOf({ x, z, side: side as 0 | 1 | 2 | 3 }), u = Math.min(1, Math.max(0, own ? at : 1 - at));
    return [slot.u + u * FACE_W, slot.v + Math.min(slot.h, Math.max(0, (heightAt(e.s.map, x, z) - y) * STONE_PX)), slotZ(slot)];
  };
  const sa = w.open[0] && w.open[1] ? (south ? 0 : 1) : w.open[1] ? 1 : w.open[0] ? 0 : south ? 0 : 1;
  const sb = w.open[2] && w.open[3] ? (east ? 2 : 3) : w.open[3] ? 3 : w.open[2] ? 2 : east ? 2 : 3;
  const diag = w.diag[(sb === 2 ? 1 : 0) + (sa === 0 ? 2 : 0)];
  return {
    p: [px, y, pz], sheet: e.ground(px, pz), push: pushOf(e, w.x, w.z, px, pz),
    a: w.open[sa] ? texel(sa, w.x, w.z, true, px - w.x) : diag ? texel(sa, w.x + (sb === 2 ? 1 : -1), w.z, false, px - w.x) : NONE,
    b: w.open[sb] ? texel(sb, w.x, w.z, true, pz - w.z) : diag ? texel(sb, w.x, w.z + (sa === 0 ? 1 : -1), false, pz - w.z) : NONE,
  };
}

/** The rock's height for a normal: open ground counts as level, so a foot's normal leans halfway between floor and slope. */
const solid = (e: RockEnv, x: number, z: number): number => (heightAt(e.s.map, Math.floor(x), Math.floor(z)) > 0 ? heightIn(e.s, x, z) : 0);
/** `solid` for a normal over the lattice spacing: tall rock reads its cell's nearest lattice node, as `heightNear` does (the lattice's own points are exact). */
const solidNear = (e: RockEnv, x: number, z: number): number => (tallRock(e.s, Math.floor(x), Math.floor(z)) ? nodeNear(e, x, z) : solid(e, x, z));
/** The height at the lattice node of the cell of (x, z) nearest the point. */
const nodeNear = (e: RockEnv, x: number, z: number): number => {
  const cx = Math.floor(x), cz = Math.floor(z);
  return latticeOf(e.s, cx, cz)[Math.round((z - cz) * LATTICE) * (LATTICE + 1) + Math.round((x - cx) * LATTICE)];
};
function normalAt(e: RockEnv, x: number, z: number, d = NORMAL_STEP): Vec3 {
  const h = d === NORMAL_STEP ? solid : solidNear;
  const gx = (h(e, x + d, z) - h(e, x - d, z)) / (2 * d), gz = (h(e, x, z + d) - h(e, x, z - d)) / (2 * d), l = Math.hypot(gx, 1, gz);
  return [-gx / l, 1 / l, -gz / l];
}

/**
 * The shade of the form (#509): how far round a vertex the rock stands higher (tiles), the climb per tile that darkens one direction fully, the gain on the
 * eight directions' mean (the foot of a straight face has three of them: 0.375), and how much a face that stands upright darkens by itself.
 */
export const DARK_REACH = 1.5, DARK_FULL = 2, DARK_GAIN = 1.5, DARK_SIDE = 0.35;
const DARK_DIRS = Array.from({ length: 8 }, (_, k) => [Math.cos((k * Math.PI) / 4), Math.sin((k * Math.PI) / 4)]), DARK_STEPS = [DARK_REACH / 3, (DARK_REACH * 2) / 3, DARK_REACH];
const clamp01 =(v: number): number => Math.min(1, Math.max(0, v));
/** The rock's height near a world point: the cell's nearest lattice node (tall rock), else its flat height (open ground 0, outside the map as `heightAt` has it). */
function heightNear(e: RockEnv, x: number, z: number): number {
  const cx = Math.floor(x), cz = Math.floor(z);
  return tallRock(e.s, cx, cz) ? nodeNear(e, x, z) : heightAt(e.s.map, cx, cz);
}
/**
 * 0..1: how much higher rock stands round the vertex (x, y, z) with normal y `ny`: per direction of eight the steepest climb at 0.5, 1 and 1.5 tiles, averaged and raised by `DARK_GAIN`;
 * more where the surface stands upright (`DARK_SIDE`); none on the foot's 2 tiles (the 2-tile wall's own), full from 2 tiles above it. It depends on the point and the heights round it only, so cells agree along an edge.
 */
function darkAt(e: RockEnv, x: number, y: number, z: number, ny: number): number {
  let sum = 0;
  for (const [dx, dz] of DARK_DIRS) {
    let best = 0;
    for (const d of DARK_STEPS) best = Math.max(best, clamp01((heightNear(e, x + dx * d, z + dz * d) - y) / d / DARK_FULL));
    sum += best;
  }
  return clamp01((sum / 8) * DARK_GAIN + DARK_SIDE * (1 - ny)) * clamp01((y - FOOT_TOP) / FOOT_TOP);
}

/** An axis's stations: [0 the low side's slope, 1 between, 2 the high side's slope; the share of the slope's reach or of the stretch between]. */
function stations(low: boolean, high: boolean, tall: boolean): [number, number][] {
  const rows = tall ? TALL_ROWS : SLOPE_ROWS;
  const out: [number, number][] = low ? rows.map((t) => [0, t]) : [[1, 0]];
  const n = low || high ? (tall ? TALL_FILL : FILL) : tall ? TALL_PLAIN : PLAIN;
  for (let i = 1; i < n; i++) out.push([1, i / n]);
  if (high) for (let i = rows.length - 1; i >= 0; i--) out.push([2, rows[i]]);
  else out.push([1, 1]);
  return out;
}

/**
 * The vertex places of a rock wall cell beside open ground: a grid whose rows crowd into the slopes. A slope's rows lie at shares of its reach
 * there, so with no reach (against masonry) they stand upright in the cell's edge. Made once per cell; the cells beside it read its border (`edgeStations`).
 */
function slopePoints(e: RockEnv, w: Wall): Grid {
  const key = keyOf(e.s, w.x, w.z), kept = e.grids.get(key);
  if (kept) return kept;
  const tall = w.h > FOOT_TOP;
  /** The reach of the slope from a side or at a corner: a tall wall's slope from a lower wall has its own (`reachTall`), as `tallY` has it. */
  const sideR = (side: number, px: number, pz: number): number => sideReach(w, side, px, pz, tall && w.base[side] !== 0);
  const cornerR = (k: number): number => (tall && w.dbase[k] !== 0 ? w.reachTall : w.reach)[cornerKnot(k)];
  /** The corners of each side (south, north, east, west) that alone touch open ground: the first one's half of the cell comes first along the side. */
  const corners = [[2, 3], [0, 1], [1, 3], [0, 2]].map((pair) => pair.filter((k) => w.diag[k]));
  /** The reach the rows of a side's slope are spread over at a point: an open side's own; else that of its corner (of two: the one in whose half the point lies); -1: no slope. */
  const spread = (side: number, px: number, pz: number): number => {
    if (w.open[side]) return sideR(side, px, pz);
    const cs = corners[side], far = side < 2 ? px >= w.x + 0.5 : pz >= w.z + 0.5;
    return cs.length ? cornerR(cs[cs.length === 2 && far ? 1 : 0]) : -1;
  };
  const active = (side: number): boolean => w.open[side] || corners[side].length > 0;
  const xs = stations(active(3), active(2), tall), zs = stations(active(1), active(0), tall);
  /** A station's place along its axis (0..1) and its share of the low and of the high side's slope (1: beyond it). Two slopes that would cross are both drawn in. */
  const place = (st: [number, number], rl: number, rh: number): [number, number, number] => {
    const k = Math.min(1, MEET / (Math.max(0, rl) + Math.max(0, rh) || 1)), lo = Math.max(0, rl) * k, hi = 1 - Math.max(0, rh) * k;
    return st[0] === 0 ? [lo * st[1], rl < 0 ? 1 : st[1], 1] : st[0] === 2 ? [1 - (1 - hi) * st[1], 1, rh < 0 ? 1 : st[1]] : [lo + (hi - lo) * st[1], 1, 1];
  };
  const at: Vec3[] = [];
  for (const sz of zs) for (const sx of xs) {
    // a slope's reach is taken where the vertex lies along its side, and that depends on the other axis's slopes: two rounds settle it
    let px = w.x + 0.5, pz = w.z + 0.5, ax = [0, 1, 1], az = [0, 1, 1];
    for (let i = 0; i < 2; i++) {
      ax = place(sx, spread(3, px, pz), spread(2, px, pz));
      px = w.x + ax[0];
      az = place(sz, spread(1, px, pz), spread(0, px, pz));
      pz = w.z + az[0];
    }
    // how far up each slope the vertex lies: by its place, as `stoneHeight` has it; a slope with no reach stands upright, its rows one above the other by their shares
    const t = [az[2], az[1], ax[2], ax[1]], d = [w.z + 1 - pz, pz - w.z, w.x + 1 - px, px - w.x];
    const p = d.map((di, side) => { const r = w.open[side] ? sideR(side, px, pz) : -1; return r > 0 ? along(di, r) : r === 0 ? t[side] : 1; });
    // a tall wall has the corners `tallY` has (an open diagonal beside a lower wall too)
    const c = w.diag.map((on, k) => { const r = (tall ? tallCorner(w, k) : on) ? cornerR(k) : -1; return r > 0 ? along(cornerGap(w, k, px, pz), r) : r === 0 ? Math.min(1, Math.hypot(t[k & 1 ? 2 : 3], t[k & 2 ? 0 : 1])) : 1; });
    at.push([px, tall ? tallY(e.s, w, px, pz, p, c) : wallY(e.s, w, p, c, px, pz), pz]);
  }
  const grid = { at, nx: xs.length, nz: zs.length };
  e.grids.set(key, grid);
  return grid;
}

/** The shares (ascending, no doubles) of the points along the border of a wall cell's grid on `side` (south, north, east, west). */
function borderOf(e: RockEnv, w: Wall, side: number): number[] {
  const { at, nx, nz } = slopePoints(e, w), alongX = side < 2, out: number[] = [];
  for (let i = 0; i < (alongX ? nx : nz); i++) {
    const p = at[alongX ? (side === 0 ? nz - 1 : 0) * nx + i : i * nx + (side === 2 ? nx - 1 : 0)], t = alongX ? p[0] - w.x : p[2] - w.z;
    if (!out.length || t - out[out.length - 1] > 1e-9) out.push(t);
  }
  return out;
}
/** Whether the wall cell and the cell beside its `side` are both tall rock walls (not columns): they share one set of border points (`edgeStations`). */
const joinedAt = (e: RockEnv, w: Wall, side: number): boolean => {
  const o = wallOf(e.s, w.x + SIDE_STEP[side][0], w.z + SIDE_STEP[side][1]);
  return w.h > FOOT_TOP && !!o && o.h > FOOT_TOP && !isColumn(o);
};

/**
 * The shares (0..1, ascending, both ends, no doubles) of the points along the edge `side` (south, north, east, west) of the cell (x, z): between two tall
 * rock walls those of both; else a rock wall cell's border points on either side of it; else the lattice's.
 */
export function edgeStations(e: RockEnv, x: number, z: number, side: number): number[] {
  const [dx, dz] = SIDE_STEP[side], own = wallOf(e.s, x, z), other = wallOf(e.s, x + dx, z + dz);
  const a = own && !isColumn(own) ? own : null, b = other && !isColumn(other) ? other : null;
  if (a && joinedAt(e, a, side)) {
    const all = [...borderOf(e, a, side), ...borderOf(e, b!, side ^ 1)].sort((p, q) => p - q);
    return all.filter((t, i) => !i || t - all[i - 1] > 1e-9);
  }
  if (a || b) return borderOf(e, (a ?? b)!, a ? side : side ^ 1);
  return Array.from({ length: LATTICE + 1 }, (_, k) => k / LATTICE);
}

/** Triangles between two rows of vertices (a, b) along an edge, `sa` and `sb` their places along it (ascending): advance along whichever line has the smaller next place. */
function strip(a: number[], sa: number[], b: number[], sb: number[], tri: (p: number, q: number, r: number) => void): void {
  let i = 0, j = 0;
  while (i < a.length - 1 || j < b.length - 1) {
    const ta = i < a.length - 1 ? sa[i + 1] : Infinity, tb = j < b.length - 1 ? sb[j + 1] : Infinity;
    if (ta <= tb) { tri(a[i], a[i + 1], b[j]); i++; } else { tri(a[i], b[j + 1], b[j]); j++; }
  }
}

type Carry = { face: Face; mirror: boolean } | null;
const carries = new WeakMap<RockEnv, Map<number, { a: Carry; b: Carry }>>();
/**
 * The wall faces whose paint the cell (x, z) behind the wall line carries on, per plane (A: sides 0, 1, u along x; B: sides 2, 3, u along z): the nearest face of a tall rock
 * cell within `SEARCH` along the cell's column (row), else the same in the column (row) mirrored across the nearest open cell (`wallCorner`'s diagonal rule carried on).
 */
function carried(e: RockEnv, x: number, z: number): { a: Carry; b: Carry } {
  let per = carries.get(e);
  if (!per) carries.set(e, per = new Map());
  const key = keyOf(e.s, x, z), kept = per.get(key);
  if (kept) return kept;
  const { map } = e.s;
  /** Walks the line `c` (a column for plane A, a row for B) from `d` both ways: the nearest face, stopping where the rock stops. */
  const find = (planeA: boolean, c: number, d: number): Face | null => {
    const live = [true, true];
    for (let k = 0; k <= SEARCH; k++) for (const [i, dir] of [1, -1].entries()) {
      const cx = planeA ? c : d + dir * k, cz = planeA ? d + dir * k : c, side = (planeA ? 0 : 2) + i as 0 | 1 | 2 | 3;
      if (!live[i] || cx < 0 || cz < 0 || cx >= map.w || cz >= map.h) continue;
      if (!tallRock(e.s, cx, cz)) { live[i] = false; continue; }
      if (heightAt(map, cx + SIDE_STEP[side][0], cz + SIDE_STEP[side][1]) < heightAt(map, cx, cz)) return { x: cx, z: cz, side };
    }
    return null;
  };
  const open = nearestOpen(e.s, x + 0.5, z + 0.5);
  const plane = (planeA: boolean): Carry => {
    const c = planeA ? x : z, d = planeA ? z : x, own = find(planeA, c, d);
    if (own) return { face: own, mirror: false };
    const o = open ? open[planeA ? 0 : 1] : c;
    const far = o === c ? null : find(planeA, 2 * o - c - Math.sign(o - c), d);
    return far ? { face: far, mirror: true } : null;
  };
  const both = { a: plane(true), b: plane(false) };
  per.set(key, both);
  return both;
}

/** The wall texel of a carried face at height y; `at` the vertex's share along the plane's axis in its own cell. */
function carryTexel(e: RockEnv, c: Carry, at: number, y: number): Vec3 {
  if (!c) return NONE;
  const slot = e.plan.slotOf(c.face);
  return [slot.u + (c.mirror ? 1 - at : at) * FACE_W, slot.v + Math.min(slot.h, Math.max(0, (heightAt(e.s.map, c.face.x, c.face.z) - y) * STONE_PX)), slotZ(slot)];
}

/**
 * A tall rock cell that no wall shapes but that leans back (`latticeOf` has a value below its top): the lattice's inner points as quads, and round them
 * four strips to the cell's edge, each between the inner row and the edge's own points (`edgeStations`), so it meets a neighbouring wall's border or another such cell without a crack.
 */
export function rockBehind(e: RockEnv, x: number, z: number, out: Out): void {
  const n = LATTICE + 1, L = latticeOf(e.s, x, z);
  const { a: ca, b: cb } = carried(e, x, z);
  const vert = (px: number, y: number, pz: number): number => {
    const nn = normalAt(e, px, pz, 1 / LATTICE);
    return out.vert({ p: [px, y, pz], sheet: e.ground(px, pz), a: carryTexel(e, ca, px - x, y), b: carryTexel(e, cb, pz - z, y), push: pushOf(e, x, z, px, pz), dark: darkAt(e, px, y, pz, nn[1]) }, nn, KIND.face);
  };
  const inner = (i: number, j: number): number => vert(x + i / LATTICE, L[j * n + i], z + j / LATTICE);
  const ids = Array.from({ length: n }, (_, j) => Array.from({ length: n }, (_, i) => (i > 0 && j > 0 && i < n - 1 && j < n - 1 ? inner(i, j) : -1)));
  for (let j = 1; j < n - 2; j++) for (let i = 1; i < n - 2; i++) { out.triUp(ids[j][i], ids[j][i + 1], ids[j + 1][i + 1]); out.triUp(ids[j][i], ids[j + 1][i + 1], ids[j + 1][i]); }
  // side: south, north, east, west; the strip's inner row (lattice indices by k) and the edge's point at a share
  const rows = [(k: number) => ids[n - 2][k], (k: number) => ids[1][k], (k: number) => ids[k][n - 2], (k: number) => ids[k][1]];
  const edge = [(t: number): [number, number] => [x + t, z + 1], (t: number): [number, number] => [x + t, z], (t: number): [number, number] => [x + 1, z + t], (t: number): [number, number] => [x, z + t]];
  for (let side = 0; side < 4; side++) {
    const ts = edgeStations(e, x, z, side), eid = ts.map((t) => { const [px, pz] = edge[side](t); return vert(px, heightIn(e.s, px, pz), pz); });
    const ks = Array.from({ length: n - 2 }, (_, i) => i + 1);
    strip(ks.map(rows[side]), ks.map((k) => k / LATTICE), eid, ts, out.triUp);
  }
}

/**
 * A rock wall cell beside open ground, meshed from `slopePoints`.
 */
export function rockSlope(e: RockEnv, w: Wall, out: Out): void {
  const grid = slopePoints(e, w), { nx: n, nz } = grid, at = grid.at.slice(), ids: number[] = [], tall = tallRock(e.s, w.x, w.z);
  /** A vertex is made when a triangle with an area first needs it: rows that fall together make none. */
  const id = (i: number): number => {
    if (ids[i] === undefined) {
      // where a slope leaves the floor its vertices are floor (lit as the floor is), so the kinds change inside the slope's first row, along the wobbling reach, not on the cell's edge
      const c = wallCorner(e, w, at[i][0], at[i][1], at[i][2], at[i][2] >= w.z + 0.5, at[i][0] >= w.x + 0.5);
      // a tall wall's plane with no face of its own carries the paint of the cell behind it, so the paint does not jump along their edge
      if (tall) {
        const k = carried(e, w.x, w.z);
        if (c.a[2] < 0) c.a = carryTexel(e, k.a, at[i][0] - w.x, at[i][1]);
        if (c.b[2] < 0) c.b = carryTexel(e, k.b, at[i][2] - w.z, at[i][1]);
      }
      // the floor rule keeps the fine-step normal, so no foot vertex of a tall cell changes kind; a tall vertex is lit by the fall over the mesh's own spacing
      const n = !tall || at[i][1] === 0 ? normalAt(e, at[i][0], at[i][2]) : null, nt = tall ? normalAt(e, at[i][0], at[i][2], 1 / LATTICE) : n!;
      if (tall) c.dark = darkAt(e, at[i][0], at[i][1], at[i][2], nt[1]);
      ids[i] = out.vert(c, nt, at[i][1] === 0 && n![1] > FOOT_UP ? KIND.floor : KIND.face);
    }
    return ids[i];
  };
  const tri = (a: number, b: number, c: number): void => {
    const [p, q, r] = [at[a], at[b], at[c]], ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2], vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
    if ((uy * vz - uz * vy) ** 2 + (uz * vx - ux * vz) ** 2 + (ux * vy - uy * vx) ** 2 > 1e-14) (tall ? out.triUp : out.tri)(id(a), id(b), id(c));
  };
  // Where a tall wall meets another (south, north, east, west), the ring of quads on that side is a strip from the second row to the border points of both cells, as `rockBehind` has it: the two make the same points.
  const [S, N, E, W] = [0, 1, 2, 3].map((side) => joinedAt(e, w, side));
  for (let j = 0; j + 1 < nz; j++) for (let i = 0; i + 1 < n; i++) {
    if ((j === 0 && N) || (j === nz - 2 && S) || (i === 0 && W) || (i === n - 2 && E)) continue;
    const a = j * n + i, b = a + 1, d = a + n, c = d + 1;
    tri(a, b, c); tri(a, c, d);
  }
  for (const side of [0, 1, 2, 3]) {
    if (![S, N, E, W][side]) continue;
    const alongX = side < 2, ts = edgeStations(e, w.x, w.z, side), inner: number[] = [], sa: number[] = [];
    const lo = (alongX ? W : N) ? 1 : 0, hi = (alongX ? n : nz) - 1 - ((alongX ? E : S) ? 1 : 0);
    for (let k = lo; k <= hi; k++) {
      const p = alongX ? (side === 0 ? nz - 2 : 1) * n + k : k * n + (side === 2 ? n - 2 : 1);
      inner.push(p); sa.push(at[p][alongX ? 0 : 2]);
    }
    const edge = ts.map((t) => {
      const px = alongX ? w.x + t : w.x + (side === 2 ? 1 : 0), pz = alongX ? w.z + (side === 0 ? 1 : 0) : w.z + t;
      return at.push([px, heightIn(e.s, px, pz), pz]) - 1;
    });
    strip(inner, sa, edge, ts.map((t) => (alongX ? w.x : w.z) + t), tri);
  }
}

/** A column: rings of quads from the cell's square foot over the waist to the top, and the top. Each quad has its own vertices, with the wall texels of its side. */
export function rockColumn(e: RockEnv, w: Wall, out: Out): void {
  const cx = w.x + 0.5, cz = w.z + 0.5, N = COLUMN_SIDES, last = COLUMN.length - 1;
  const at = (k: number, i: number): Vec3 => {
    const ang = (i / N) * Math.PI * 2, r = columnRadius(e.s, w, k, ang);
    const b = columnBase(w, ang);
    return [cx + Math.cos(ang) * r, b + COLUMN[k][0] * (w.h - b), cz + Math.sin(ang) * r];
  };
  for (let i = 0; i < N; i++) {
    const mid = ((i + 0.5) / N) * Math.PI * 2, south = Math.sin(mid) >= 0, east = Math.cos(mid) >= 0;
    for (let k = 0; k < last; k++) {
      const q = [at(k, i), at(k, i + 1), at(k + 1, i + 1), at(k + 1, i)];
      const ids = q.map((p, j) => {
        // the normal leans as the outline does between the rings below and above
        const ring = j < 2 ? k : k + 1, lo = at(Math.max(0, ring - 1), i + (j === 1 || j === 2 ? 1 : 0)), hi = at(Math.min(last, ring + 1), i + (j === 1 || j === 2 ? 1 : 0));
        const dr = Math.hypot(hi[0] - cx, hi[2] - cz) - Math.hypot(lo[0] - cx, lo[2] - cz), dy = hi[1] - lo[1], r = Math.hypot(p[0] - cx, p[2] - cz) || 1, l = Math.hypot(dy, dr);
        return out.vert(wallCorner(e, w, p[0], p[1], p[2], south, east), [((p[0] - cx) / r) * (dy / l), -dr / l, ((p[2] - cz) / r) * (dy / l)], KIND.face);
      });
      out.tri(ids[0], ids[1], ids[2]); out.tri(ids[0], ids[2], ids[3]);
    }
  }
  const top = (p: Vec3): number => out.vert({ p, sheet: e.ground(p[0], p[2]), a: NONE, b: NONE, push: pushOf(e, w.x, w.z, p[0], p[2]) }, [0, 1, 0], KIND.face);
  const hub = top([cx, w.h, cz]), rim = Array.from({ length: N }, (_, i) => top(at(last, i)));
  for (let i = 0; i < N; i++) out.tri(hub, rim[i], rim[(i + 1) % N]);
}

type P = [number, number];
/** Cuts every polygon along the line through (ax, az) across the direction (nx, nz). */
function cut(polys: P[][], ax: number, az: number, nx: number, nz: number): P[][] {
  const out: P[][] = [], E = 1e-7;
  for (const poly of polys) {
    const d = poly.map(([x, z]) => (x - ax) * nx + (z - az) * nz);
    if (d.every((v) => v >= -E) || d.every((v) => v <= E)) { out.push(poly); continue; }
    const front: P[] = [], back: P[] = [];
    poly.forEach((p, i) => {
      const j = (i + 1) % poly.length;
      if (d[i] >= -E) front.push(p);
      if (d[i] <= E) back.push(p);
      if ((d[i] > E && d[j] < -E) || (d[i] < -E && d[j] > E)) {
        const t = d[i] / (d[i] - d[j]), x: P = [p[0] + (poly[j][0] - p[0]) * t, p[1] + (poly[j][1] - p[1]) * t];
        front.push(x); back.push(x);
      }
    });
    if (front.length > 2) out.push(front);
    if (back.length > 2) out.push(back);
  }
  return out;
}
/** The lines a crevice's piece cuts the floor along: its middle and its two edges, and across it its ends and where its round ends stop. */
function cutAlong(polys: P[][], c: Seg): P[][] {
  const len = Math.hypot(c.x1 - c.x0, c.z1 - c.z0) || 1, dx = (c.x1 - c.x0) / len, dz = (c.z1 - c.z0) / len;
  for (const o of [-c.half, 0, c.half]) polys = cut(polys, c.x0 - dz * o, c.z0 + dx * o, -dz, dx);
  for (const o of [-c.half, 0, len, len + c.half]) polys = cut(polys, c.x0 + dx * o, c.z0 + dz * o, dx, dz);
  return polys;
}

/**
 * A floor cell of uneven rock (`roughCell`). Plain: its four corners, smooth. Under a puddle or along a crevice: the triangles of
 * `BASIN_GRID` (or of the cell), cut along each crevice piece, every piece of the cut flat with a normal of its own, so a groove has hard edges.
 */
export function rockFloor(e: RockEnv, x: number, z: number, out: Out): void {
  const s = e.s, k = keyOf(s, x, z), segs = s.segs.get(k), G = s.puddles.has(k) ? BASIN_GRID : 1;
  if (G === 1 && !segs) {
    const ids = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([i, j]) => {
      const X = x + i, Z = z + j, gx = (cornerLow(s, X + 1, Z) - cornerLow(s, X - 1, Z)) / 2, gz = (cornerLow(s, X, Z + 1) - cornerLow(s, X, Z - 1)) / 2, l = Math.hypot(gx, 1, gz);
      return out.vert({ p: [X, cornerLow(s, X, Z), Z], sheet: e.ground(X, Z), a: NONE, b: NONE }, [-gx / l, 1 / l, -gz / l], KIND.floor);
    });
    out.tri(ids[0], ids[1], ids[2]); out.tri(ids[1], ids[3], ids[2]);
    return;
  }
  let polys: P[][] = [];
  for (let j = 0; j < G; j++) for (let i = 0; i < G; i++) {
    const x0 = x + i / G, x1 = x + (i + 1) / G, z0 = z + j / G, z1 = z + (j + 1) / G;
    polys.push([[x0, z0], [x1, z0], [x0, z1]], [[x1, z0], [x1, z1], [x0, z1]]);
  }
  for (const c of segs ?? []) polys = cutAlong(polys, c);
  /** The nearest point of the crevices' lines. */
  const onLine = (x: number, z: number): P => {
    let best = Infinity, at: P = [x, z];
    for (const c of segs ?? []) {
      const dx = c.x1 - c.x0, dz = c.z1 - c.z0, t = Math.min(1, Math.max(0, ((x - c.x0) * dx + (z - c.z0) * dz) / (dx * dx + dz * dz || 1)));
      const qx = c.x0 + dx * t, qz = c.z0 + dz * t, d = (x - qx) ** 2 + (z - qz) ** 2;
      if (d < best) { best = d; at = [qx, qz]; }
    }
    return at;
  };
  for (const poly of polys) {
    const p = poly.map(([px, pz]): Vec3 => [px, floorIn(s, px, pz), pz]);
    // a piece of a groove reads the px on the crevice's line, which the painter made black: the groove is black whichever way its sides face
    const groove = !!segs && grooveAt(segs, poly.reduce((a, q) => a + q[0], 0) / poly.length, poly.reduce((a, q) => a + q[1], 0) / poly.length) > 0;
    // the piece's normal: the sum over its corners (Newell), which no three corners in a line can spoil
    let nx = 0, ny = 0, nz = 0;
    p.forEach((a, i) => { const b = p[(i + 1) % p.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); });
    const l = Math.hypot(nx, ny, nz) * Math.sign(ny);
    if (!l) continue; // no area
    const ids = p.map((v) => out.vert({ p: v, sheet: groove ? e.ground(...onLine(v[0], v[2])) : e.ground(v[0], v[2]), a: NONE, b: NONE }, [nx / l, ny / l, nz / l], KIND.floor));
    for (let i = 1; i + 1 < ids.length; i++) out.tri(ids[0], ids[i], ids[i + 1]);
  }
}
