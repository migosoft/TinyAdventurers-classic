// The river's stone bridge as geometry (#361; drawn for this game with Claude Code): an old humpback bridge built stone by stone. Two
// or three low arches spring from piers that stand in the river, each pier with a pointed cutwater up and down the stream; the walls
// between are coursed blocks over a dark core, every arch is ringed by wedge stones with a keystone. The deck is cobbled, set by set,
// and climbs the hump the field gives (`deckY`: the feet and the stones share it). Low parapets of two courses under coping stones
// stand in the parapet tiles' rows and are missing exactly on the rules' gap tiles: there the wall has fallen into the river down to
// the water (a notch back to the deck's edge, so who stands in a gap tile is seen in the water), its stones lie as rubble in the
// river and on the deck's edge. Elsewhere a coping stone or a block is gone and the ends beside a gap are broken down in steps.
// The outline wanders (both walls stray in and out, the whole bends a little): drawn only, the rules' deck is straight.
// Every stone is a little off (size, tone, how far it stands proud, how it catches the light), seeded from the deck's place, so the
// bridge is the same every time. The streams are the wooden bridges' (`BridgeArrays`): `grain` holds the face's own coordinates in
// tiles and the stone's seed, for the paint in art pixels (`stoneBridgeMaterial`). Pure numbers; every one a first guess.
import { WATER_LEVEL } from '../dips/shape';
import { deckY, type Deck } from '../pond/pondField';
import { stream, type BridgeArrays } from './bridge';

/** Stone: the common grey, a warm and a cool one, old dark blocks; the wall's core behind the blocks; a broken face; the sets of the deck and the earth between them. */
const STONE = 0x9c958a, WARM = 0xab9a7e, COOL = 0x868b92, OLD = 0x6e6a68, CORE = 0x3a3432, BROKEN = 0x7d766c, SET = 0x8f8579, EARTH = 0x585142;
/** A stone's tone strays this much (share, both ways); its stored normal leans this far off its face (so no two catch the sun alike). */
const TONE_VARY = 0.08, LEAN = 0.09;
/** Across the way, tiles outside the deck's rect: the parapet's inner and outer face, the wall's face, the deck's edge in a gap tile. */
const PARAPET_IN = 0.14, PARAPET_OUT = 0.46, WALL = 0.62, NOTCH = 0.07;
/** The outline: the whole bridge bends this far to a side, and each wall strays outward between these, over waves of these lengths (tiles). */
const BEND = 0.04, STRAY = [-0.05, 0.11], STRAY_WAVE = [6.1, 2.3];
/** The walls reach this far onto the banks past the water span; they and the piers go down to FOOT, below the deepest bed. */
const ABUT = 0.15, FOOT = -2.5;
/** Arches: three from this water span on, else two; a pier's thickness (least, most); the bank this far inside the span's end; the middle arch of three is this much wider. */
const THREE_FROM = 15, PIER = [0.85, 1.05], BANK = 0.55, MIDDLE = 1.15;
/** An arch springs this far under the water's level, its ring is this thick (the keystone KEY times), and this much stone lies over its crown; a ring stone is about this long. */
const SPRING = WATER_LEVEL - 0.05, RING = 0.13, KEY = 1.45, COVER = 0.2, RING_STONE = 0.27;
/** The walls' blocks: a course's height and a block's length (least, most), the joints beside and under a block, how far one may stand proud; the courses start at LOW. */
const COURSE = [0.15, 0.2], BLOCK = [0.32, 0.62], JOINT = 0.035, BED = 0.025, PROUD = 0.022, LOW = -0.44;
/** A cutwater: how far its point stands off the wall, its courses' height, its top at most this high and this far under the deck. */
const CUT = 0.56, CUT_COURSE = 0.17, CUT_TOP = 0.3, CUT_UNDER = 0.25, CUT_CAP = 0.17;
/** The ledge on the wall's top outside the parapet: a slab's length (least, most), its overhang and its face's height. */
const LEDGE = [0.4, 0.75], LEDGE_OVER = 0.04, LEDGE_H = 0.055;
/** The deck: the earth lies this far under the sets' tops; a row's width along the way and a set's length across (least, most), the joint, how far a set may lie low. */
const BASE = 0.008, ROW = [0.2, 0.28], SETT = [0.24, 0.42], SET_JOINT = 0.03, SET_DROP = 0.003;
/** One set in MISSING is gone; at the deck's ends they thin out over THIN tiles. */
const MISSING = 0.015, THIN = 0.7;
/** The earth between the sets turns into the road's dirt over this many tiles from the deck's ends. */
const DIRT = 0x8a4a30, DIRT_REACH = 1.4;
/** Moss takes readily to the sets within this of the deck's edge. A set may be this much short of its row's width at either side. */
const SET_EDGE = 0.4, SET_SHORT = 0.025;
/** The line between two rows of sets sways this far along the way (at most), over a wave of 1.5 to 3.5 tiles across. */
const ROW_SWAY = 0.05;
/** The parapet: its two courses' heights and the coping's, a block's and a coping stone's length (least, most), the coping's overhang. */
const LOWER = 0.15, UPPER = 0.13, COPING = 0.065, PBLOCK = [0.34, 0.6], PCOPING = [0.38, 0.7], COPING_OVER = 0.03;
/** Broken: the upper course ends this far before a gap (least, most), the lower this far; one upper block in GONE and one coping stone in BARE are missing anyway. */
const BREAK_UPPER = [0.3, 0.75], BREAK_LOWER = [0.03, 0.12], GONE = 0.07, BARE = 0.12;
/** The pillar at each end of a parapet: its length, its height, its cap; one in STUMP is a stump. */
const PILLAR = 0.42, PILLAR_H = 0.45, PILLAR_CAP = 0.055, STUMP = 0.25;
/** The parapet's top above the deck: low, it hides no hero. */
export const PARAPET_Y = Math.max(LOWER + UPPER + COPING, PILLAR_H + PILLAR_CAP);

type V3 = [number, number, number];
const add = (a: V3, b: V3, s = 1): V3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const rgbOf = (c: number): V3 => [(c >> 16) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255];
const blend = (a: V3, b: V3, k: number): V3 => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a: V3): V3 => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/** The bridge with the vertex ranges ([from, to)) of its parts, for the tests: the deck (earth and sets), the parapets, the rubble. */
export interface StoneBridge { arrays: BridgeArrays; deck: [number, number]; parapet: [number, number]; rubble: [number, number]; piers: [number, number][] }

/** How far a pier's cutwater reaches outside the deck's rect, up and down the stream (tiles). */
export const CUTWATER = WALL + CUT;

/** Where the piers stand: each one's reach along the deck's way (tiles, from and to). The water stirs behind them (`pond/riverLook.ts`). */
export const stonePiers = (deck: Deck): [number, number][] => stoneBridgeParts(deck).piers; // shortcut: builds the whole bridge for two numbers, once per level; split the arches' layout out if it is ever called per frame

/** The stone bridge of a deck, in world tiles. The sets' tops lie at `deckY` (at most BASE under it) over the deck's reach. */
export function buildStoneBridge(deck: Deck): BridgeArrays {
  return stoneBridgeParts(deck).arrays;
}

export function stoneBridgeParts(deck: Deck): StoneBridge {
  const position: number[] = [], normal: number[] = [], colour: number[] = [], grain: number[] = [];
  const rnd = stream(Math.imul(deck.x0 + 1, 73856093) ^ Math.imul(deck.z0 + 1, 19349663) ^ 0x57a3);
  const between = (r: readonly number[]): number => r[0] + (r[1] - r[0]) * rnd();
  const either = (far: number): number => (rnd() * 2 - 1) * far;
  // The builder's frame: [along the way, up, across it]. X0..X1 the rect along the way (T0..T1 with its half tile at both ends),
  // W0..W1 the water span (one dry column at each end), C0..C1 the rect across. A side is -1 (toward C0) or 1.
  const world = (p: V3): V3 => (deck.alongX ? p : [p[2], p[1], p[0]]);
  const X0 = deck.alongX ? deck.x0 : deck.z0, X1 = deck.alongX ? deck.x1 : deck.z1, T0 = X0 - 0.5, T1 = X1 + 0.5, W0 = X0 + 1, W1 = X1 - 1;
  const C0 = deck.alongX ? deck.z0 : deck.x0, C1 = deck.alongX ? deck.z1 : deck.x1, mid = (C0 + C1) / 2;
  const top = (t: number): number => (deck.alongX ? deckY(deck, t, mid) : deckY(deck, mid, t));
  const gapTiles = [new Set<number>(), new Set<number>()];
  for (const [gx, gz] of deck.gaps ?? []) {
    const [along, across] = deck.alongX ? [gx, gz] : [gz, gx];
    gapTiles[across < C0 ? 0 : 1].add(along);
  }
  const gap = (side: number, tile: number): boolean => gapTiles[side < 0 ? 0 : 1].has(tile);

  // The outline: where a side's line `out` tiles outside the rect is drawn at `t`.
  const ph = [rnd(), rnd(), rnd(), rnd(), rnd()];
  const bend = (t: number): number => BEND * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - T0) / (T1 - T0)))) * Math.sin(2 * Math.PI * (((t - T0) / (T1 - T0)) * 0.8 + ph[0]));
  const stray = (side: number, t: number): number => {
    const k = side < 0 ? 1 : 3, m = (STRAY[0] + STRAY[1]) / 2, a = (STRAY[1] - STRAY[0]) / 2;
    return m + a * (0.7 * Math.sin(2 * Math.PI * (t / STRAY_WAVE[0] + ph[k])) + 0.3 * Math.sin(2 * Math.PI * (t / STRAY_WAVE[1] + ph[k + 1])));
  };
  const line = (side: number, out: number, t: number): number => (side < 0 ? C0 : C1) + side * (out + stray(side, t)) + bend(t);
  const notch = (side: number, t: number): number => (side < 0 ? C0 : C1) + side * NOTCH + bend(t);
  /** The wall's face, and the deck's edge: in a gap tile both lie at the notch. */
  const wall = (side: number, t: number, open: boolean): number => (open ? notch(side, t) : line(side, WALL, t));
  const edge = (side: number, t: number, open: boolean): number => (open ? notch(side, t) : line(side, PARAPET_IN, t));

  /**
   * A stone's face: four corners in the builder's frame (the fourth may be the third again: a triangle), turned to look along `out`.
   * `lean` is the stone's own: its stored normal is the face's, leant by it.
   */
  const face = (a: V3, b: V3, c: V3, d: V3, tone: V3, seed: number, out: V3, lean: V3 = [0, 0, 0]): void => {
    let q = [a, b, c, d].map(world);
    const cross = (i: number, j: number, k: number): V3 => {
      const e = add(q[j], q[i], -1), f = add(q[k], q[i], -1);
      return [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    };
    // the face's normal from both its halves: a block cut to a point by an arch or the deck's line has one half without area
    let n = unit(add(cross(0, 1, 2), cross(0, 2, 3)));
    if (dot(n, world(out)) < 0) {
      q = [q[0], q[3], q[2], q[1]];
      n = [-n[0], -n[1], -n[2]];
    }
    const along = add(q[1], q[0], -1), u = unit(Math.hypot(...along) > 1e-6 ? along : add(q[2], q[0], -1)), v: V3 = [n[1] * u[2] - n[2] * u[1], n[2] * u[0] - n[0] * u[2], n[0] * u[1] - n[1] * u[0]];
    const sn = unit(add(n, world(lean)));
    for (const [i, j, k] of [[0, 1, 2], [0, 2, 3]]) {
      if (Math.hypot(...cross(i, j, k)) < 1e-7) continue;
      for (const p of [q[i], q[j], q[k]]) {
        const r = add(p, q[0], -1);
        position.push(...p);
        normal.push(...sn);
        colour.push(...tone);
        grain.push(dot(r, u), dot(r, v), seed);
      }
    }
  };
  const leanOf = (): V3 => [either(LEAN), either(LEAN), either(LEAN)];
  /** A stone's seed for the paint (0..64), with how readily moss takes to it in the hundreds: `moss` 0 (as anywhere) to 3, set before the stones it holds for. */
  let moss = 0;
  const seedOf = (): number => rnd() * 64 + 100 * moss;
  /**
   * A block of eight corners, index = (far end along the way) + 2 (top) + 4 (far side across): every face but those in `skip`
   * ('t-', 't+', 'y-', 'y+', 'c-', 'c+'). One stone: one seed, one lean. The underside is darker.
   */
  const hexa = (p: V3[], tone: V3, skip = 'y-'): void => {
    const seed = seedOf(), lean = leanOf(), c: V3 = [0, 0, 0];
    for (const q of p) for (let i = 0; i < 3; i++) c[i] += q[i] / 8;
    const faces: [string, number[]][] = [['y+', [2, 3, 7, 6]], ['y-', [0, 1, 5, 4]], ['c-', [0, 1, 3, 2]], ['c+', [4, 5, 7, 6]], ['t-', [0, 2, 6, 4]], ['t+', [1, 3, 7, 5]]];
    for (const [name, [i, j, k, l]] of faces) {
      if (skip.includes(name)) continue;
      const m: V3 = [(p[i][0] + p[k][0]) / 2, (p[i][1] + p[k][1]) / 2, (p[i][2] + p[k][2]) / 2];
      face(p[i], p[j], p[k], p[l], name === 'y-' ? blend([0, 0, 0], tone, 0.55) : tone, seed, add(m, c, -1), lean);
    }
  };
  /** A box round `c` with half-axes u, v (up), w. */
  const box = (c: V3, u: V3, v: V3, w: V3, tone: V3, skip = ''): void => {
    hexa(Array.from({ length: 8 }, (_, i) => add(add(add(c, u, i & 1 ? 1 : -1), v, i & 2 ? 1 : -1), w, i & 4 ? 1 : -1)), tone, skip);
  };
  /** A tumbled box: turned by `yaw` round the upright, then rolled by `roll` round its own length. */
  const tumbled = (c: V3, hx: number, hy: number, hz: number, yaw: number, roll: number, tone: V3): void => {
    const u: V3 = [Math.cos(yaw), 0, Math.sin(yaw)], w0: V3 = [-Math.sin(yaw), 0, Math.cos(yaw)], v0: V3 = [0, 1, 0];
    const v = add([v0[0] * Math.cos(roll), v0[1] * Math.cos(roll), v0[2] * Math.cos(roll)], w0, Math.sin(roll));
    const w = add([w0[0] * Math.cos(roll), w0[1] * Math.cos(roll), w0[2] * Math.cos(roll)], v0, -Math.sin(roll));
    box(c, [u[0] * hx, u[1] * hx, u[2] * hx], [v[0] * hy, v[1] * hy, v[2] * hy], [w[0] * hz, w[1] * hz, w[2] * hz], tone);
  };

  /** A stone's tone: `base`, or a blend of it toward the warm, the cool or the old stone, `far` of the way at most. */
  const stoneTone = (base = STONE, far = 1): V3 => {
    const r = rnd(), s = rgbOf(base), k = far * (0.4 + 0.6 * rnd());
    const tone = r < 0.5 ? s : r < 0.72 ? blend(s, rgbOf(WARM), k) : r < 0.9 ? blend(s, rgbOf(COOL), k) : blend(s, rgbOf(OLD), k);
    return blend([0, 0, 0], tone, Math.min(1 / Math.max(...tone), 1 + either(TONE_VARY)));
  };
  const core = rgbOf(CORE), broken = (): V3 => blend(rgbOf(BROKEN), rgbOf(CORE), rnd() * 0.45);

  // The arches: openings along the way, each a half ellipse from its springing; its rise leaves COVER of stone under the deck everywhere.
  const A0 = W0 - ABUT, A1 = W1 + ABUT, count = W1 - W0 >= THREE_FROM ? 3 : 2;
  const piers = Array.from({ length: count - 1 }, () => between(PIER));
  const shares = Array.from({ length: count }, (_, i) => (count === 3 && i === 1 ? MIDDLE : 1) * (1 + either(0.05)));
  const free = W1 - W0 - 2 * BANK - piers.reduce((s, p) => s + p, 0), per = free / shares.reduce((s, p) => s + p, 0);
  interface Arch { a: number; b: number; m: number; half: number; rise: number }
  const arches: Arch[] = [];
  for (let i = 0, t = W0 + BANK; i < count; i++) {
    const a = t, b = t + shares[i] * per, m = (a + b) / 2, half = (b - a) / 2;
    let rise = Infinity;
    for (let s = -0.9; s <= 0.9001; s += 0.15) rise = Math.min(rise, (top(m + s * half) - COVER - SPRING) / Math.sqrt(1 - s * s));
    arches.push({ a, b, m, half, rise: Math.max(0.05, rise) });
    t = b + (piers[i] ?? 0);
  }
  const archAt = (t: number): Arch | undefined => arches.find((h) => t > h.a && t < h.b);
  /** The underside of the bridge at `t` of arch `h` (its springing at its ends), and the top of its ring (none outside the ring's reach). */
  const soffit = (h: Arch, t: number): number => SPRING + h.rise * Math.sqrt(Math.max(0, 1 - ((t - h.m) / h.half) ** 2));
  const ringTop = (t: number): number => {
    let y = -Infinity;
    for (const h of arches) {
      const s = (t - h.m) / (h.half + RING);
      if (Math.abs(s) < 1) y = Math.max(y, SPRING + (h.rise + RING) * Math.sqrt(1 - s * s));
    }
    return y;
  };
  /** The stretches of [from, to] over tiles that are all gap tiles of `side`, or all not: [start, end, open]. */
  const runs = (side: number, from: number, to: number): [number, number, boolean][] => {
    const out: [number, number, boolean][] = [];
    for (let i = Math.floor(from); i < to; i++) {
      const a = Math.max(from, i), b = Math.min(to, i + 1), open = gap(side, i), last = out[out.length - 1];
      if (last && last[2] === open) last[1] = b; else out.push([a, b, open]);
    }
    return out;
  };

  for (const side of [-1, 1]) {
    const outward: V3 = [0, 0, side];
    // The courses of this wall, bottom to top.
    const courses: number[] = [LOW];
    while (courses[courses.length - 1] < deck.y) courses.push(courses[courses.length - 1] + between(COURSE));
    for (const [ra, rb, open] of runs(side, A0, A1)) {
      // The core: the dark of the joints, a little behind the blocks; under an arch it starts at the arch.
      const cuts = [ra, rb, ...arches.flatMap((h) => [h.a, h.b]).filter((t) => t > ra && t < rb)].sort((p, q) => p - q);
      for (let k = 0; k + 1 < cuts.length; k++) {
        const n = Math.max(1, Math.ceil((cuts[k + 1] - cuts[k]) / 0.25)), h = archAt((cuts[k] + cuts[k + 1]) / 2);
        for (let i = 0; i < n; i++) {
          const ta = cuts[k] + ((cuts[k + 1] - cuts[k]) * i) / n, tb = cuts[k] + ((cuts[k + 1] - cuts[k]) * (i + 1)) / n;
          const ca = wall(side, ta, open) - side * 0.03, cb = wall(side, tb, open) - side * 0.03;
          face([ta, h ? soffit(h, ta) : FOOT, ca], [tb, h ? soffit(h, tb) : FOOT, cb], [tb, top(tb) - BASE - 0.004, cb], [ta, top(ta) - BASE - 0.004, ca], open ? broken() : core, seedOf(), outward);
        }
      }
      // The blocks, course by course: cut to the deck's line above and to the arches' rings below. A fallen wall's face is rough.
      for (let k = 0; k + 1 < courses.length; k++) {
        for (let t = ra - rnd() * 0.3; t < rb;) {
          const len = between(BLOCK), ta = Math.max(t, ra) + JOINT / 2, tb = Math.min(t + len, rb) - JOINT / 2;
          t += len;
          if (tb - ta < 0.08) continue;
          const hi = (x: number): number => Math.min(courses[k + 1] - BED, top(x) - LEDGE_H - BED), lo = (x: number): number => Math.max(courses[k], ringTop(x) + 0.015);
          const ha = hi(ta) - lo(ta), hb = hi(tb) - lo(tb);
          if (Math.max(ha, hb) < 0.035 || ha + hb < 0.06) continue;
          const proud = side * rnd() * (open ? 2 : 1) * PROUD, ca = wall(side, ta, open) + proud, cb = wall(side, tb, open) + proud;
          face([ta, Math.min(lo(ta), hi(ta)), ca], [tb, Math.min(lo(tb), hi(tb)), cb], [tb, hi(tb), cb], [ta, hi(ta), ca], open ? broken() : stoneTone(), seedOf(), outward, leanOf());
        }
      }
      // The ledge: slabs on the wall's top outside the parapet (none where the wall has fallen).
      moss = 3;
      if (!open) for (let t = ra; t < rb - 0.1;) {
        const len = Math.min(between(LEDGE), rb - t), ta = t + JOINT / 2, tb = t + len - JOINT / 2, tone = stoneTone(), seed = seedOf(), lean = leanOf(), drop = 0.002 + rnd() * 0.004;
        t += len;
        const at = (x: number, y: number, out: number): V3 => [x, top(x) - drop - y, line(side, out, x)];
        face(at(ta, 0, PARAPET_OUT - 0.03), at(tb, 0, PARAPET_OUT - 0.03), at(tb, 0, WALL + LEDGE_OVER), at(ta, 0, WALL + LEDGE_OVER), tone, seed, [0, 1, 0], lean);
        face(at(ta, LEDGE_H, WALL + LEDGE_OVER), at(tb, LEDGE_H, WALL + LEDGE_OVER), at(tb, 0, WALL + LEDGE_OVER), at(ta, 0, WALL + LEDGE_OVER), tone, seed, outward, lean);
      }
      moss = 0;
    }
    moss = 1;
    // Where the wall has fallen: its broken cross-section at both ends of the notch, with a few stones still toothing out of it.
    for (let b = Math.ceil(A0); b <= Math.floor(A1); b++) {
      if (gap(side, b - 1) === gap(side, b)) continue;
      const into = gap(side, b) ? 1 : -1, h = archAt(b), foot = h ? soffit(h, b) : FOOT, y1 = top(b) - BASE - 0.004, ca = notch(side, b), cb = line(side, WALL, b);
      face([b, foot, ca], [b, foot, cb], [b, y1, cb], [b, y1, ca], broken(), seedOf(), [into, 0, 0]);
      for (let i = 0; i < 3; i++) {
        const hx = 0.06 + rnd() * 0.1, y = Math.max(foot + 0.12, WATER_LEVEL - 0.1) + rnd() * Math.max(0, y1 - 0.1 - Math.max(foot + 0.12, WATER_LEVEL - 0.1));
        if (y > y1 - 0.08) continue;
        box([b + into * hx * 0.7, y, ca + (cb - ca) * (0.3 + rnd() * 0.5)], [hx, 0, 0], [0, 0.05 + rnd() * 0.03, 0], [0, 0, 0.08 + rnd() * 0.1], stoneTone());
      }
    }
    moss = 0;
    // The ring of every arch: wedge stones along it, the keystone in the middle the largest.
    for (const h of arches) {
      const n = 2 * Math.max(3, Math.round((Math.PI * (h.half + h.rise)) / 2 / RING_STONE / 2)) + 1;
      for (let j = 0; j < n; j++) {
        const key = j === (n - 1) / 2, r = RING * (key ? KEY : 0.9 + rnd() * 0.2), a0 = (Math.PI * (j + 0.07)) / n, a1 = (Math.PI * (j + 0.93)) / n;
        const tm = h.m - h.half * Math.cos((a0 + a1) / 2), c = wall(side, tm, gap(side, Math.floor(tm))) + side * (0.02 + rnd() * 0.02);
        const at = (a: number, grow: number): V3 => [h.m - (h.half + grow) * Math.cos(a), SPRING + (h.rise + grow) * Math.sin(a), c];
        if (at(a0, r)[1] < LOW && at(a1, r)[1] < LOW) continue;
        face(at(a0, 0), at(a1, 0), at(a1, r), at(a0, r), blend(stoneTone(), [1, 1, 1], key ? 0.3 : 0.14), seedOf(), outward, leanOf());
      }
    }
    // The cutwaters: a pointed nose on every pier, in courses, with a sloping cap against the wall. None where the wall has fallen.
    for (let i = 0; i + 1 < arches.length; i++) {
      const ta = arches[i].b, tb = arches[i + 1].a, tm = (ta + tb) / 2;
      if ([ta, tm, tb].some((t) => gap(side, Math.floor(t)))) continue;
      const ys = [FOOT, LOW + 0.1], peak = Math.min(CUT_TOP, top(tm) - CUT_UNDER), nose = tm + either(0.08);
      while (ys[ys.length - 1] + CUT_COURSE * 1.5 < peak) ys.push(ys[ys.length - 1] + CUT_COURSE * (0.85 + rnd() * 0.3));
      ys.push(peak);
      const at = (k: number, y: number): V3[] => {
        const inset = k * 0.012;
        return [[ta + inset, y, line(side, WALL, ta)], [nose, y, line(side, WALL + CUT, tm) - side * inset * 2], [tb - inset, y, line(side, WALL, tb)]];
      };
      for (let k = 0; k + 1 < ys.length; k++) {
        const lo = at(k, ys[k]), hi = at(k, ys[k + 1] - (k + 2 < ys.length ? BED : 0));
        for (const [p, q, dir] of [[0, 1, -1], [1, 2, 1]]) face(lo[p], lo[q], hi[q], hi[p], stoneTone(), seedOf(), [dir, 0, side * 2], leanOf());
      }
      moss = 1;
      const rim = at(ys.length - 2, peak), tip: V3 = [tm, peak + CUT_CAP, line(side, WALL, tm)], cap = stoneTone();
      face(rim[0], rim[1], tip, tip, cap, seedOf(), [-1, 2, side], leanOf());
      face(rim[1], rim[2], tip, tip, cap, seedOf(), [1, 2, side], leanOf());
      moss = 0;
    }
  }
  // Under the arches: the vault from wall to wall, and the piers' faces down to the bed. Dark: the sky does not reach them.
  const under = blend([0, 0, 0], rgbOf(STONE), 0.5);
  for (const h of arches) {
    const n = 12, at = (a: number, side: number): V3 => {
      const t = h.m - h.half * Math.cos(a);
      return [t, SPRING + h.rise * Math.sin(a), wall(side, t, gap(side, Math.floor(Math.min(h.b - 1e-6, Math.max(h.a, t))))) - side * 0.03];
    };
    for (let j = 0; j < n; j++) {
      const a0 = (Math.PI * j) / n, a1 = (Math.PI * (j + 1)) / n;
      face(at(a0, -1), at(a1, -1), at(a1, 1), at(a0, 1), under, seedOf(), [Math.cos((a0 + a1) / 2), -0.5 - Math.sin((a0 + a1) / 2), 0]);
    }
    for (const [t, dir] of [[h.a, 1], [h.b, -1]]) face([t, FOOT, at(0, -1)[2]], [t, FOOT, at(0, 1)[2]], [t, SPRING, at(0, 1)[2]], [t, SPRING, at(0, -1)[2]], under, seedOf(), [dir, 0, 0]);
  }

  // Kerb stones along the deck's edges on the banks, where no parapet stands.
  moss = 2;
  for (const side of [-1, 1]) for (const [from, to] of [[X0 + 0.1, A0], [A1, X1 - 0.1]]) for (let t = from; t < to - 0.15;) {
    const len = Math.min(0.3 + rnd() * 0.3, to - t), tm = t + len / 2, c = line(side, PARAPET_IN + 0.07, tm);
    box([tm, top(tm) / 2 - 0.02, c], [len / 2 - JOINT / 2, either(0.01), either(0.02)], [0, top(tm) / 2 + 0.035 + rnd() * 0.015, 0], [0, 0, 0.065], stoneTone());
    t += len;
  }
  // The deck. The earth the sets lie in: strips from wall to wall (to the notch in a gap tile, to the sets' edge on the banks).
  const deckFrom = position.length / 3, earth = rgbOf(EARTH);
  moss = 2;
  const open = (side: number, t: number): boolean => gap(side, Math.floor(t));
  const dry = (t: number): boolean => t < A0 || t > A1;
  for (let t = T0 + 0.25; t < T1 - 0.25 - 1e-9; t += 0.25) {
    const tm = t + 0.125, at = (x: number, side: number): V3 => [x, Math.max(0.002, top(x) - BASE), dry(tm) ? line(side, PARAPET_IN, x) : wall(side, x, open(side, tm))];
    // toward the deck's ends the earth is the road's dirt, and no moss takes to it
    const road = 1 - Math.min(1, (Math.min(tm - T0, T1 - tm) - 0.25) / DIRT_REACH);
    moss = road > 0.5 ? 0 : 2;
    face(at(t, -1), at(t + 0.25, -1), at(t + 0.25, 1), at(t, 1), blend(earth, rgbOf(DIRT), road), seedOf(), [0, 1, 0]);
  }
  // The sets: rows across the way, each set a little askew, its own tone and lean. Toward the deck's ends they thin out into the road.
  // The line between two rows is no straight one: it sways across the deck, and both rows follow it.
  const sway = (): ((c: number) => number) => {
    const far = rnd() * ROW_SWAY, wave = 1.5 + rnd() * 2, at = rnd();
    return (c) => far * Math.sin(2 * Math.PI * (c / wave + at));
  };
  for (let t = T0 + 0.06, from = sway(), to = sway(); t < T1 - 0.1; from = to, to = sway()) {
    const w = Math.min(between(ROW), T1 - 0.06 - t), ta = t + SET_JOINT / 2, tb = t + w - SET_JOINT / 2, tm = t + w / 2;
    t += w;
    const there = Math.min(1, Math.min(tm - T0, T1 - tm) / THIN) ** 0.7 * (1 - MISSING);
    const lo = Math.max(...[ta, tb].map((x) => edge(-1, x, open(-1, ta) || open(-1, tb)))) + (dry(tm) ? rnd() * 0.1 : 0);
    const hi = Math.min(...[ta, tb].map((x) => edge(1, x, open(1, ta) || open(1, tb)))) - (dry(tm) ? rnd() * 0.1 : 0);
    for (let c = lo - rnd() * 0.25; c < hi;) {
      const len = between(SETT), ca = Math.max(c, lo) + SET_JOINT / 2, cb = Math.min(c + len, hi) - SET_JOINT / 2;
      c += len;
      // moss takes to the sets along the deck's edges and at its ends, where nobody treads
      moss = ca - lo < SET_EDGE || hi - cb < SET_EDGE ? 2 : dry(tm) ? 1 : 0;
      const skip = rnd() >= there, drop = rnd() * SET_DROP, askew = [either(0.012), either(0.012), either(0.012), either(0.012)], tone = stoneTone(SET, 0.5), seed = seedOf(), lean = leanOf();
      if (cb - ca < 0.07 || skip) continue;
      // no two sets are cut alike: each lies a little short of its place in the row
      const sa = ta + rnd() ** 2 * SET_SHORT, sb = tb - rnd() ** 2 * SET_SHORT;
      const at = (x: number, line: (c: number) => number, c: number): V3 => [x + line(c), top(x + line(c)) - drop, c];
      face(at(sa, from, ca + askew[0]), at(sb, to, ca + askew[1]), at(sb, to, cb + askew[2]), at(sa, from, cb + askew[3]), tone, seed, [0, 1, 0], lean);
    }
  }
  const deckTo = position.length / 3;

  // The parapets: over the water span, on every tile that is no gap. Two courses and a coping, an end pillar at the banks; toward a
  // gap they are broken down in steps and stop inside their own tile.
  const base = (t: number): number => top(t) - BASE;
  moss = 1;
  /** A parapet stone from ta to tb, between the heights y0 and y1 over the deck, `wide` wider than the parapet on both faces. */
  const stone = (side: number, ta: number, tb: number, y0: number, y1: number, wide: number, tone: V3): void => {
    const tm = (ta + tb) / 2, off = [either(0.012), either(0.012)], lift = [either(0.006), either(0.006)];
    const ci = line(side, PARAPET_IN - wide, tm), co = line(side, PARAPET_OUT + wide, tm), [c0, c1] = side < 0 ? [co, ci] : [ci, co];
    hexa(Array.from({ length: 8 }, (_, i): V3 => {
      const e = i & 1, x = e ? tb : ta;
      return [x, base(x) + (i & 2 ? y1 : y0) + (y0 > 0 ? lift[e] : 0), (i & 4 ? c1 : c0) + off[e]];
    }), tone);
  };
  for (const side of [-1, 1]) for (const [ra, rb, isGap] of runs(side, W0, W1)) {
    if (isGap) continue;
    const startBank = ra === W0, endBank = rb === W1;
    for (const [bank, a, b] of [[startBank, ra + 0.03, ra + 0.03 + PILLAR], [endBank, rb - 0.03 - PILLAR, rb - 0.03]] as const) {
      if (!bank) continue;
      const stump = rnd() < STUMP, h = stump ? 0.18 + rnd() * 0.12 : PILLAR_H;
      stone(side, a, b, 0, h, 0.05, stoneTone());
      if (!stump) stone(side, a - 0.02, b + 0.02, h, h + PILLAR_CAP, 0.08, stoneTone());
    }
    const la = startBank ? ra + 0.05 + PILLAR : ra + between(BREAK_LOWER), lb = endBank ? rb - 0.05 - PILLAR : rb - between(BREAK_LOWER);
    for (let t = la; t < lb - 0.05;) {
      const len = lb - t < PBLOCK[1] ? lb - t : between(PBLOCK);
      stone(side, t + JOINT / 2, t + len - JOINT / 2, 0, LOWER - BED, 0, stoneTone());
      t += len;
    }
    const ua = startBank ? la : ra + between(BREAK_UPPER), ub = endBank ? lb : rb - between(BREAK_UPPER), gone: [number, number][] = [];
    for (let t = ua; t < ub - 0.15;) {
      const len = ub - t < PBLOCK[1] ? ub - t : between(PBLOCK), first = t === ua, last = t + len >= ub;
      if (!first && !last && rnd() < GONE) gone.push([t, t + len]);
      else stone(side, t + JOINT / 2, t + len - JOINT / 2, LOWER, LOWER + UPPER - BED, 0, stoneTone());
      t += len;
    }
    const pa = startBank ? ua : ua + 0.05 + rnd() * 0.25, pb = endBank ? ub : ub - 0.05 - rnd() * 0.25;
    for (let t = pa; t < pb - 0.2;) {
      const len = pb - t < PCOPING[1] ? pb - t : between(PCOPING), bare = rnd() < BARE || gone.some(([p, q]) => t < q && t + len > p);
      if (!bare) stone(side, t + JOINT / 2, t + len - JOINT / 2, LOWER + UPPER, LOWER + UPPER + COPING, COPING_OVER, blend(stoneTone(), [1, 1, 1], 0.06));
      t += len;
    }
  }
  const parapetTo = position.length / 3;

  // The rubble of every fallen stretch: a heap on the bed whose top stones break the water under the notch, and a few stones left on the deck's edge.
  moss = 1;
  for (const side of [-1, 1]) for (const [ga, gb, isGap] of runs(side, W0, W1)) {
    if (!isGap) continue;
    const c0 = side < 0 ? C0 : C1;
    for (let i = 0; i < 2 + (gb - ga > 1 ? 1 : 0); i++) {
      tumbled([ga + 0.3 + rnd() * (gb - ga - 0.6), -0.8 + either(0.2), c0 + side * (0.3 + rnd() * 0.3)], 0.3 + rnd() * 0.15, 0.25 + rnd() * 0.15, 0.22 + rnd() * 0.08, rnd() * Math.PI, either(0.3), blend(stoneTone(), [0, 0, 0], 0.25));
    }
    for (let i = 0, n = 3 + Math.floor(rnd() * 2) + (gb - ga > 1 ? 2 : 0); i < n; i++) {
      tumbled([ga + 0.15 + rnd() * (gb - ga - 0.3), WATER_LEVEL - 0.02 + rnd() * 0.12, c0 + side * (0.3 + rnd() * 0.6)], 0.14 + rnd() * 0.09, 0.09 + rnd() * 0.05, 0.1 + rnd() * 0.07, rnd() * Math.PI, either(0.45), stoneTone());
    }
    for (let i = 0, n = 1 + Math.floor(rnd() * 2); i < n; i++) {
      const t = ga - 0.3 + rnd() * (gb - ga + 0.6), hy = 0.035 + rnd() * 0.015;
      tumbled([t, top(t) + hy - 0.004, c0 - side * (0.03 + rnd() * 0.19)], 0.06 + rnd() * 0.04, hy, 0.05 + rnd() * 0.03, rnd() * Math.PI, 0, stoneTone());
    }
  }

  const total = position.length / 3;
  return {
    arrays: { position: new Float32Array(position), normal: new Float32Array(normal), colour: new Float32Array(colour), grain: new Float32Array(grain), index: Uint32Array.from({ length: total }, (_, i) => i), stone: true },
    deck: [deckFrom, deckTo], parapet: [deckTo, parapetTo], rubble: [parapetTo, total],
    piers: arches.slice(1).map((h, i) => [arches[i].b, h.a]),
  };
}
