// The fish of a woodland pond (#360), after the pond spike (#348): only for the look. The server does not know them; the water's
// material draws them as dark shapes under the surface (waterNodes.ts) from the array `positions` fills. Pure TypeScript, and the same
// fish for the same seed and the same sequence of steps.
import { TILE_ID } from '../../generated/defs';
import type { RiverInfo } from '../../generated/RiverInfo';
import { currentAt, halfAt, lineAt } from '../../sim/water';
import type { PondField } from './pondField';

/**
 * The most fish the water draws (the material's array holds this many), and the floats of one fish in `positions`: x, z (tiles),
 * heading (radians, 0 = east, toward +z), wag phase (radians). POND_FISH: the most a pond has; the slots after them are a river's
 * (#361, RIVER_FISH.shown).
 */
export const FISH_CAP = 24, POND_FISH = 14, FISH_STRIDE = 4;
/** Where an unused slot of `positions` lies (tiles): far from every map. */
export const FISH_AWAY = -1000;

/**
 * `deep`: the least bed depth (tiles, `depthAt`) a fish swims over. `area`: tiles of such water per fish, between `min` and POND_FISH
 * of them (a pond with no such water has none). `speed`: a calm fish's speed range (tiles/s). `wander`: how fast the turn rate drifts
 * (rad/s per second), the pull back to straight (per second) and the largest turn rate (rad/s). `ahead`: how far (tiles) a fish looks
 * for the shallows, `margin` the depth over `deep` it wants there, `veer` its turn rate away from them (rad/s) and `feel` the angle
 * (rad) to either side at which it compares the depths. `scare`: the distance (tiles) from a wading figure within which it darts away,
 * `dart` for this long (s), up to `burst` times its own speed more at the start, heading away within `spread` radians.
 * `wag`: the tail's beat (rad/s) at rest and what a tile per second of speed adds.
 */
export const FISH = {
  deep: 1.0, area: 3, min: 4,
  speed: [0.3, 0.65], wander: 3, straighten: 0.6, turnMax: 1.2,
  ahead: 0.9, margin: 0.15, veer: 3.2, feel: 0.9,
  scare: 2.5, dart: 0.8, burst: 5, spread: 0.6,
  wag: [5, 9],
} as const;
/** The step (tiles) of the grid the deep water is counted on. */
const GRID = 0.5;

interface One { x: number; z: number; a: number; speed: number; turn: number; burst: number; phase: number }

/** A small seeded generator (mulberry32), 0..1. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class Fish {
  private readonly fish: One[] = [];
  private readonly r: () => number;
  private readonly out = new Float32Array(FISH_CAP * FISH_STRIDE);

  constructor(private readonly field: PondField, seed: number) {
    const r = this.r = rng(seed);
    // The deep water, on a grid: where the fish start, and by its area how many there are.
    const spots: number[] = [];
    const b = field.box;
    for (let z = b.z0 + GRID / 2; z < b.z1; z += GRID) for (let x = b.x0 + GRID / 2; x < b.x1; x += GRID) {
      if (field.depthAt(x, z) >= FISH.deep) spots.push(x, z);
    }
    const tiles = (spots.length / 2) * GRID * GRID;
    const n = spots.length === 0 ? 0 : Math.min(POND_FISH, Math.max(FISH.min, Math.round(tiles / FISH.area)));
    for (let i = 0; i < n; i++) {
      const k = 2 * Math.floor(r() * (spots.length / 2));
      this.fish.push({ x: spots[k], z: spots[k + 1], a: r() * Math.PI * 2, speed: FISH.speed[0] + r() * (FISH.speed[1] - FISH.speed[0]), turn: 0, burst: 0, phase: r() * Math.PI * 2 });
    }
    this.out.fill(0);
    for (let i = 0; i < FISH_CAP; i++) this.out[i * FISH_STRIDE] = this.out[i * FISH_STRIDE + 1] = FISH_AWAY;
  }

  get count(): number { return this.fish.length; }

  /** One step: every fish wanders in slow curves, turns away from the shallows and darts away from a wading figure (`waders`, tiles) that comes within `FISH.scare`. */
  step(dt: number, waders: readonly { x: number; z: number }[]): void {
    if (!(dt > 0)) return;
    const r = this.r, depth = this.field.depthAt;
    for (const f of this.fish) {
      f.turn += (r() - 0.5) * FISH.wander * dt;
      f.turn = Math.max(-FISH.turnMax, Math.min(FISH.turnMax, f.turn * (1 - FISH.straighten * dt)));
      let want = f.turn;
      // The shallows ahead: turn to the side where the water is deeper.
      if (depth(f.x + Math.cos(f.a) * FISH.ahead, f.z + Math.sin(f.a) * FISH.ahead) < FISH.deep + FISH.margin) {
        const left = depth(f.x + Math.cos(f.a + FISH.feel) * FISH.ahead, f.z + Math.sin(f.a + FISH.feel) * FISH.ahead);
        const right = depth(f.x + Math.cos(f.a - FISH.feel) * FISH.ahead, f.z + Math.sin(f.a - FISH.feel) * FISH.ahead);
        want = (left >= right ? 1 : -1) * FISH.veer;
      }
      if (f.burst <= 0) {
        for (const w of waders) {
          if (Math.hypot(w.x - f.x, w.z - f.z) >= FISH.scare) continue;
          f.a = Math.atan2(f.z - w.z, f.x - w.x) + (r() - 0.5) * FISH.spread;
          f.burst = FISH.dart;
          break;
        }
      }
      f.burst = Math.max(0, f.burst - dt);
      f.a += want * dt;
      const v = f.speed * (1 + (f.burst / FISH.dart) * FISH.burst);
      const nx = f.x + Math.cos(f.a) * v * dt, nz = f.z + Math.sin(f.a) * v * dt;
      // Never out of the deep water: a fish whose way is shut stays and keeps turning.
      if (depth(nx, nz) >= FISH.deep) { f.x = nx; f.z = nz; } else f.a += want * dt;
      f.phase = (f.phase + (FISH.wag[0] + FISH.wag[1] * v) * dt) % (Math.PI * 2);
    }
  }

  /** FISH_CAP times (x, z, heading, wag phase), the same array every call; an unused slot lies at `FISH_AWAY`. */
  positions(): Float32Array {
    const o = this.out;
    for (let i = 0; i < this.fish.length; i++) {
      const f = this.fish[i], k = i * FISH_STRIDE;
      o[k] = f.x; o[k + 1] = f.z; o[k + 2] = f.a; o[k + 3] = f.phase;
    }
    return o;
  }
}

/**
 * A river's fish (#361) hold their place in the channel, nose upstream: one hangs in the current, lets itself be carried back a
 * little and darts forward to its place again. They stand in shoals of `shoal` fish (least, most), one shoal about every `every`
 * rows, each fish up to `spread` tiles (across, along) from its shoal's middle, which lies within `side` of the half width from the
 * centre line; a place needs the current's strength `flow` and lies `bridge` tiles from the stone deck's rect and `ford` rows from
 * the ford. A fish drifts back at a speed in `drift` (tiles/s) for a time in `hold` (s), then darts forward at `dart` and takes a
 * place up to `sway` tiles to the side of its last (never more than `spread[0]` from its own). Its nose swings by `yaw` radians.
 * A wading or swimming figure within `FISH.scare` sends it `flee` tiles up or down the river (away from the figure) at `fleeSpeed`;
 * it comes back at `back` tiles/s. `wag`: the speed (tiles/s) its tail beats for while it holds. The water draws at most `shown` of
 * them, those the screen shows. // balancing
 */
export const RIVER_FISH = {
  shown: 10, every: 8, shoal: [2, 3], spread: [0.9, 1.3], side: 0.45, flow: 0.9, bridge: 3, ford: 2.5,
  drift: [0.12, 0.3], hold: [1.2, 3.5], dart: 1.5, sway: 0.3, yaw: 0.22,
  flee: 3.5, fleeSpeed: 3.2, back: 0.5, wag: 0.55,
} as const;

/** `row`, `lat`: its place (the river's row, tiles from the centre line); `back`: tiles drifted downstream of it; `off`: tiles fled along the river (+ downstream), going to `offTo`. */
interface Holder { row: number; lat: number; side: number; sideTo: number; back: number; off: number; offTo: number; darting: boolean; t: number; drift: number; burst: number; phase: number; x: number; z: number; a: number }

export class RiverFish {
  private readonly fish: Holder[] = [];
  private readonly r: () => number;

  /** `field`: the level's water (its depth and current); `river`: its river. The same fish for the same river. */
  constructor(private readonly field: PondField, private readonly river: RiverInfo) {
    const r = this.r = rng(river.seed ^ 0x2f15);
    const F = RIVER_FISH, [, bz, , bh] = river.bridge.rect, ford = river.ford;
    const span = (q: readonly number[]): number => q[0] + r() * (q[1] - q[0]);
    for (let row = river.ends[0] + 3 + r() * F.every; row < river.ends[1] - 3; row += F.every * (0.75 + r() * 0.5)) {
      const mid = (r() - 0.5) * 2 * F.side * halfAt(river, row);
      for (let i = 0, n = Math.round(span(F.shoal)); i < n; i++) {
        const h: Holder = {
          row: row + (r() - 0.5) * 2 * F.spread[1], lat: mid + (r() - 0.5) * 2 * F.spread[0], side: 0, sideTo: 0, back: r() * 0.4, off: 0, offTo: 0,
          darting: false, t: span(F.hold), drift: span(F.drift), burst: 0, phase: r() * Math.PI * 2, x: 0, z: 0, a: 0,
        };
        if (h.row > bz - F.bridge && h.row < bz + bh + F.bridge) continue;
        if (ford && h.row > ford[0] - F.ford && h.row < ford[0] + ford[1] + F.ford) continue;
        this.place(h);
        if (field.depthAt(h.x, h.z) >= FISH.deep + FISH.margin && field.flowAt(h.x, h.z).s >= F.flow) this.fish.push(h);
      }
    }
  }

  get count(): number { return this.fish.length; }
  /** The fish (read-only: x, z in tiles, heading in radians; `row` and `lat` its place), for the tests. */
  get all(): readonly Readonly<Holder>[] { return this.fish; }

  /** Sets a fish's point and heading from its place: on the river's own lines, so it follows the bends. */
  private place(h: Holder): void {
    const z = h.row + this.river.flow * (h.back + h.off);
    h.z = z;
    h.x = lineAt(this.river, z) + h.lat + h.side;
    // upstream: against the rules' current on the centre line
    const [cx, cz] = currentAt(this.river, TILE_ID.DeepWater, lineAt(this.river, z), z);
    const down = h.burst > 0 && h.offTo > h.off; // fleeing downstream: it turns round
    h.a = Math.atan2(down ? cz : -cz, down ? cx : -cx) + Math.sin(h.phase * 0.31) * RIVER_FISH.yaw;
  }

  /** One step: every fish drifts back and darts forward, and flees a figure in the water (`waders`, tiles) along the river. */
  step(dt: number, waders: readonly { x: number; z: number }[]): void {
    if (!(dt > 0)) return;
    const r = this.r, F = RIVER_FISH, depth = this.field.depthAt;
    const span = (q: readonly number[]): number => q[0] + r() * (q[1] - q[0]);
    for (const h of this.fish) {
      const was = { back: h.back, off: h.off, side: h.side };
      if (h.burst <= 0) {
        for (const w of waders) {
          if (Math.hypot(w.x - h.x, w.z - h.z) >= FISH.scare) continue;
          // away from the figure, along the river
          h.offTo = h.off + ((w.z - h.z) * this.river.flow > 0 ? -1 : 1) * F.flee;
          h.burst = FISH.dart;
          break;
        }
      }
      h.burst = Math.max(0, h.burst - dt);
      if (h.burst <= 0) h.offTo -= Math.sign(h.offTo) * Math.min(Math.abs(h.offTo), F.back * dt);
      h.off += Math.sign(h.offTo - h.off) * Math.min(Math.abs(h.offTo - h.off), (h.burst > 0 ? F.fleeSpeed : F.back) * dt);
      let v: number = F.wag;
      if (h.darting) {
        h.back -= F.dart * dt;
        h.side += Math.sign(h.sideTo - h.side) * Math.min(Math.abs(h.sideTo - h.side), F.dart * 0.4 * dt);
        v = F.dart;
        if (h.back <= 0) { h.back = 0; h.darting = false; h.t = span(F.hold); h.drift = span(F.drift); }
      } else {
        h.back += h.drift * dt;
        h.t -= dt;
        if (h.t <= 0) { h.darting = true; h.sideTo = Math.max(-F.spread[0], Math.min(F.spread[0], h.side + (r() - 0.5) * 2 * F.sway)); }
      }
      if (h.burst > 0) v = F.fleeSpeed;
      this.place(h);
      // Never out of the deep water: a fish whose way is shut stays where it was.
      if (depth(h.x, h.z) < FISH.deep) { h.back = was.back; h.off = h.offTo = was.off; h.side = h.sideTo = was.side; this.place(h); }
      h.phase = (h.phase + (FISH.wag[0] + FISH.wag[1] * v) * dt) % (Math.PI * 2 * 100); // the yaw's slow swing reads the phase too
    }
  }

  /**
   * Writes the fish the screen shows (`fp`, tiles; absent: all) into `out` from slot `from` on, RIVER_FISH.shown at most (and never
   * past FISH_CAP), and clears the slots after them. Returns how many it wrote.
   */
  write(out: Float32Array, from: number, fp?: { x0: number; z0: number; x1: number; z1: number }): number {
    const end = Math.min(FISH_CAP, from + RIVER_FISH.shown);
    let k = from;
    for (const h of this.fish) {
      if (k >= end) break;
      if (fp && (h.x < fp.x0 - 1 || h.x > fp.x1 + 1 || h.z < fp.z0 - 1 || h.z > fp.z1 + 1)) continue;
      out[k * FISH_STRIDE] = h.x; out[k * FISH_STRIDE + 1] = h.z; out[k * FISH_STRIDE + 2] = h.a; out[k * FISH_STRIDE + 3] = h.phase;
      k++;
    }
    const n = k - from;
    for (; k < FISH_CAP; k++) { out[k * FISH_STRIDE] = out[k * FISH_STRIDE + 1] = FISH_AWAY; out[k * FISH_STRIDE + 2] = out[k * FISH_STRIDE + 3] = 0; }
    return n;
  }
}
