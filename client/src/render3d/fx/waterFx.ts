// The droplets of the water in 3D (#345): the splash of a figure entering or plunging, the spray of a dash and the bubbles of a drowning.
// Speeds are art pixels per second as in figureFx.ts.
// The cues come from `Water3d` (`frame.water`); a cue of an id the sight hides makes no record. All droplets are lit, like dust and smoke.
import { WATER_Y } from '../air/drips';
import { FX_KIND, registerFrameFx, registerFx, type Effects3d, type FxFrame, type FxRec } from './effects3d';
import { hash3 } from './rand';
import { burst, clamp01, dot, groundRing, lerp, PX, type Axes, type BurstSpec, type V3 } from './shapes';
import type { FxTris } from './tris';
import type { WaterCues, WaterSpot } from '../water/water';
import type { FxOut } from './types';

/** Motes of an entering and of a plunge (before the detail setting). */
const ENTER_N = 6, PLUNGE_N = 14;
const ENTER: BurstSpec = { x: 0, y: 0, z: 0, n: ENTER_N, speed: [8 * PX, 30 * PX], up: [0.5, 1.3], life: [0.2, 0.35], g: 3, drag: 0, size: PX * 2, colours: [0x72d6ce], streak: false, floor: WATER_Y };
const PLUNGE: BurstSpec = { x: 0, y: 0, z: 0, n: PLUNGE_N, speed: [10 * PX, 45 * PX], up: [0.6, 1.4], life: [0.25, 0.45], g: 3, drag: 0, size: PX * 2, colours: [0xcae6f5], streak: false, floor: WATER_Y };
/** A spray droplet: sideways up to 15 px/s, up 20 px/s. */
const SPRAY: BurstSpec = { x: 0, y: 0, z: 0, n: 1, speed: [20 * PX, 25 * PX], up: [0.93, 1.2], life: [0.2, 0.3], g: 3, drag: 0, size: PX * 1.5, colours: [0xcae6f5], streak: false, floor: WATER_Y };

/**
 * A bubble of a drowning (#452): it rises from the creature, stops at the water's surface, floats to the side as half a bubble and pops.
 * Lengths are art px, speeds art px per second, times seconds; a pair is [the smallest bubble's, the biggest's] or [least, most].
 * - `r`: its radius; `small`: how much the sizes lean to the small end (1: even; higher: more small ones).
 * - `scatter`: how far from the creature's spot it starts. `maxDepth` (tiles): the deepest start (a deeper cue starts there).
 * - `rise`: its speed upward; `wobble`: how far it sways sideways on the way, and how often (per second); `fadeIn`: seconds it takes to appear.
 * - `drift`: its first speed along the surface, away from the creature; `slow`: how fast that speed dies (per second).
 * - `float`: seconds it sits on the surface; `pop`: seconds of the pop; `popRing`: how wide the pop's ring gets (radii); `popDrops`: its droplets.
 * - `sides`: the corners of its round outline; `tiers`: the dome's heights (degrees above the water) below its top.
 * - `core`, `rim`: its alpha in the middle and at the outline; `edge`: the share of the radius the bright rim takes under water;
 *   `sharp`: how fast the dome's alpha falls from the outline inward; `under`: the alpha's share while it is under water, and `deep`
 *   its further share at `maxDepth` (the deeper, the fainter).
 * - `shine`: the highlight's place (right, up; radii), size (radii) and alpha. `line`: the ring where the dome sits on the water
 *   (inner and outer radius in radii, alpha). `colour`: the film, the rim and highlight.
 */
export const BUBBLES = {
  r: [1.8, 3.4], small: 1.6,
  scatter: 2, maxDepth: 0.9,
  rise: [9, 14], wobble: [0.6, 2.5], fadeIn: 0.12,
  drift: 9, slow: 2.2,
  float: [0.5, 1.1], pop: 0.18, popRing: 2.2, popDrops: 3,
  sides: 10, tiers: [0, 38, 68],
  core: 0.22, rim: 0.9, edge: 0.3, sharp: 1.6, under: 0.75, deep: 0.45,
  shine: [-0.38, 0.42, 0.42, 0.9], line: [0.85, 1.2, 0.45],
  colour: [0.79, 0.9, 0.96] as V3, white: [1, 1, 1] as V3,
} as const;
/** The longest a bubble record draws anything (s): the slowest rise from the deepest start, the longest float, the pop. */
export const bubbleLife = (): number => BUBBLES.maxDepth / (BUBBLES.rise[0] * PX) + BUBBLES.float[1] + BUBBLES.pop;
const POP: BurstSpec = { x: 0, y: 0, z: 0, n: BUBBLES.popDrops, speed: [8 * PX, 16 * PX], up: [0.7, 1.3], life: [BUBBLES.pop * 0.7, BUBBLES.pop], g: 3, drag: 0, size: PX, colours: [0xffffff], streak: false, floor: WATER_Y };

/** A round bubble facing the camera (under water): a faint film, a bright rim over the outer `edge` of its radius, and the highlight. */
function ball(T: FxTris, ax: Axes, x: number, y: number, z: number, r: number, a: number): void {
  const B = BUBBLES, c = B.colour, w = B.white, n = B.sides, ri = r * (1 - B.edge), ac = a * B.core, ar = a * B.rim;
  let ix = x + ax.right[0] * ri, iy = y + ax.right[1] * ri, iz = z + ax.right[2] * ri;
  let ox = x + ax.right[0] * r, oy = y + ax.right[1] * r, oz = z + ax.right[2] * r;
  for (let i = 1; i <= n; i++) {
    const g = (i / n) * Math.PI * 2, cs = Math.cos(g), sn = Math.sin(g);
    const dx = ax.right[0] * cs + ax.up[0] * sn, dy = ax.right[1] * cs + ax.up[1] * sn, dz = ax.right[2] * cs + ax.up[2] * sn;
    const jx = x + dx * ri, jy = y + dy * ri, jz = z + dz * ri, px = x + dx * r, py = y + dy * r, pz = z + dz * r;
    T.tri(x, y, z, ix, iy, iz, jx, jy, jz, c[0], c[1], c[2], ac);
    T.tri(ix, iy, iz, ox, oy, oz, px, py, pz, w[0], w[1], w[2], ac, ar, ar);
    T.tri(ix, iy, iz, px, py, pz, jx, jy, jz, w[0], w[1], w[2], ac, ar, ac);
    ix = jx; iy = jy; iz = jz; ox = px; oy = py; oz = pz;
  }
  shine(T, ax, x, y, z, r, a);
}

/** The highlight: a small white square up and to the left of the middle, on the side facing the camera. */
function shine(T: FxTris, ax: Axes, x: number, y: number, z: number, r: number, a: number): void {
  const S = BUBBLES.shine, sx = S[0] * r, sy = S[1] * r;
  dot(T, ax, x + ax.right[0] * sx + ax.up[0] * sy, y + ax.right[1] * sx + ax.up[1] * sy, z + ax.right[2] * sx + ax.up[2] * sy, S[2] * r, 1, 1, 1, a * S[3]);
}

/** A point of the dome: the unit direction at `tier` degrees above the water and angle `g` around, and its alpha from how far it turns away from the camera (`vx, vy, vz`: the view direction). */
const dp = new Float64Array(8);
function domePoint(o: number, el: number, g: number, x: number, z: number, r: number, vx: number, vy: number, vz: number, a: number): void {
  const ce = Math.cos(el), nx = ce * Math.cos(g), ny = Math.sin(el), nz = ce * Math.sin(g);
  dp[o] = x + nx * r; dp[o + 1] = WATER_Y + ny * r; dp[o + 2] = z + nz * r;
  const face = Math.abs(nx * vx + ny * vy + nz * vz);   // 1 facing the camera, 0 on the outline
  dp[o + 3] = a * lerp(BUBBLES.core, BUBBLES.rim, clamp01(1 - face) ** BUBBLES.sharp);
}

/** Half a bubble sitting on the water at (x, z): a dome, clear where it faces the camera and bright towards its outline, the ring where it meets the water, and the highlight. */
function dome(T: FxTris, ax: Axes, x: number, z: number, r: number, a: number): void {
  const B = BUBBLES, w = B.white, n = B.sides, tiers = B.tiers;
  // the view direction: right x up
  const vx = ax.right[1] * ax.up[2] - ax.right[2] * ax.up[1], vy = ax.right[2] * ax.up[0] - ax.right[0] * ax.up[2], vz = ax.right[0] * ax.up[1] - ax.right[1] * ax.up[0];
  const top = WATER_Y + r, at = a * lerp(B.core, B.rim, clamp01(1 - Math.abs(vy)) ** B.sharp);
  for (let i = 0; i < n; i++) {
    const g0 = (i / n) * Math.PI * 2, g1 = ((i + 1) / n) * Math.PI * 2;
    for (let t = 0; t < tiers.length; t++) {
      const e0 = (tiers[t] * Math.PI) / 180;
      domePoint(0, e0, g0, x, z, r, vx, vy, vz, a); domePoint(4, e0, g1, x, z, r, vx, vy, vz, a);
      if (t + 1 < tiers.length) {
        const e1 = (tiers[t + 1] * Math.PI) / 180;
        const ax0 = dp[0], ay0 = dp[1], az0 = dp[2], aa0 = dp[3], bx0 = dp[4], by0 = dp[5], bz0 = dp[6], ba0 = dp[7];
        domePoint(0, e1, g0, x, z, r, vx, vy, vz, a); domePoint(4, e1, g1, x, z, r, vx, vy, vz, a);
        T.tri(ax0, ay0, az0, bx0, by0, bz0, dp[4], dp[5], dp[6], w[0], w[1], w[2], aa0, ba0, dp[7]);
        T.tri(ax0, ay0, az0, dp[4], dp[5], dp[6], dp[0], dp[1], dp[2], w[0], w[1], w[2], aa0, dp[7], dp[3]);
      } else T.tri(dp[0], dp[1], dp[2], dp[4], dp[5], dp[6], x, top, z, w[0], w[1], w[2], dp[3], dp[7], at);
    }
  }
  groundRing(T, x, z, WATER_Y, r * B.line[0], r * B.line[1], w, a * B.line[2], 0, n);
  // the highlight sits on the dome's upper half, pushed towards the camera so the dome does not cover it
  shine(T, ax, x + vx * r * 0.5, WATER_Y + r * 0.45 + vy * r * 0.5, z + vz * r * 0.5, r, a);
}

function emitAll(fx: Effects3d, hidden: ReadonlySet<number>, now: number, list: readonly WaterSpot[], kind: typeof FX_KIND.WaterSplash | typeof FX_KIND.WaterDrop, a: number): void {
  for (let i = 0; i < list.length; i++) {
    const s = list[i];
    if (!hidden.has(s.id)) fx.emit(kind, now, s.x, s.z, s.id, a);
  }
}

/** The records of water cues born at `now`: the one place that says which kind and variant a cue makes. A cue of a hidden id makes none. */
export function emitWaterCues(fx: Effects3d, w: WaterCues, now: number, hidden: ReadonlySet<number>): void {
  emitAll(fx, hidden, now, w.enters, FX_KIND.WaterSplash, 0);
  emitAll(fx, hidden, now, w.plunges, FX_KIND.WaterSplash, 1);
  emitAll(fx, hidden, now, w.spray, FX_KIND.WaterDrop, 0);
  for (let i = 0; i < w.bubbles.length; i++) {
    const s = w.bubbles[i];
    // a = the depth it rises from: at least a little, so every bubble is seen coming up
    if (!hidden.has(s.id)) fx.emit(FX_KIND.Bubble, now, s.x, s.z, s.id, Math.min(BUBBLES.maxDepth, Math.max(0.05, WATER_Y - s.y)));
  }
}

/** The records of a frame's water cues. */
function drawWaterFx(_out: FxOut, frame: FxFrame, fx: Effects3d): void {
  if (frame.water) emitWaterCues(fx, frame.water, frame.ctx.now, frame.hidden);
}

function drawSplash(o: FxOut, f: FxFrame, r: FxRec, age: number): void {
  if (f.hidden.has(r.follow)) return;
  const s = r.a === 1 ? PLUNGE : ENTER;
  s.x = r.x; s.y = WATER_Y; s.z = r.z; s.n = Math.max(2, Math.round((r.a === 1 ? PLUNGE_N : ENTER_N) * f.ctx.detail));
  burst(o.lit, f.ctx.ax, s, age, r.seed);
}

function drawDrop(o: FxOut, f: FxFrame, r: FxRec, age: number): void {
  if (f.hidden.has(r.follow)) return;
  SPRAY.x = r.x; SPRAY.y = WATER_Y; SPRAY.z = r.z;
  burst(o.lit, f.ctx.ax, SPRAY, age, r.seed);
}

/** Where a bubble is and what it does `age` seconds after it was let go; a pure function of the record. `stage`: 0 rising, 1 floating, 2 popping, 3 gone; `k`: 0..1 through the pop. */
export function bubbleAt(r: Pick<FxRec, 'x' | 'z' | 'a' | 'seed'>, age: number, ax: Axes, out: { x: number; y: number; z: number; r: number; stage: 0 | 1 | 2 | 3; k: number }): typeof out {
  const B = BUBBLES, sd = r.seed | 0, size = hash3(sd, 0, 0) ** B.small;
  const dir = hash3(sd, 0, 1) * Math.PI * 2, cs = Math.cos(dir), sn = Math.sin(dir), from = hash3(sd, 0, 2) * B.scatter * PX;
  const rise = r.a / (lerp(B.rise[0], B.rise[1], size) * PX);
  out.r = lerp(B.r[0], B.r[1], size) * PX; out.k = 0;
  let along = from;
  if (age < rise) {
    // the sway dies out at both ends, so the bubble starts at the creature and surfaces where it floats on from
    const sway = Math.sin(age * Math.PI * 2 * B.wobble[1] + hash3(sd, 0, 3) * 6.28) * Math.sin((age / rise) * Math.PI) * B.wobble[0] * PX;
    out.stage = 0; out.y = WATER_Y - r.a * (1 - age / rise);
    out.x = r.x + cs * along + ax.right[0] * sway; out.z = r.z + sn * along + ax.right[2] * sway;
    return out;
  }
  const t = age - rise, float = lerp(B.float[0], B.float[1], hash3(sd, 0, 4));
  along += ((1 - Math.exp(-B.slow * Math.min(t, float))) / B.slow) * B.drift * PX;   // it stops where it pops
  out.x = r.x + cs * along; out.z = r.z + sn * along; out.y = WATER_Y;
  if (t < float) out.stage = 1;
  else if (t < float + B.pop) { out.stage = 2; out.k = (t - float) / B.pop; }
  else out.stage = 3;
  return out;
}

const bub = { x: 0, y: 0, z: 0, r: 0, stage: 0 as 0 | 1 | 2 | 3, k: 0 };
function drawBubble(o: FxOut, f: FxFrame, r: FxRec, age: number): void {
  if (f.hidden.has(r.follow)) return;
  const B = BUBBLES, b = bubbleAt(r, age, f.ctx.ax, bub), T = o.lit;
  if (b.stage === 0) {
    // The water's surface is opaque to the effects (it paints the scene's copy and writes depth), so a bubble under it is drawn just
    // above it, moved towards the camera along the view direction: the same spot on the screen, as if seen through the water.
    const ax = f.ctx.ax, vx = ax.right[1] * ax.up[2] - ax.right[2] * ax.up[1], vy = ax.right[2] * ax.up[0] - ax.right[0] * ax.up[2], vz = ax.right[0] * ax.up[1] - ax.right[1] * ax.up[0];
    const s = vy > 0.05 ? (WATER_Y + b.r * Math.abs(ax.up[1]) + 0.01 - b.y) / vy : 0;
    const deep = clamp01((WATER_Y - b.y) / B.maxDepth);
    ball(T, ax, b.x + vx * s, b.y + vy * s, b.z + vz * s, b.r, B.under * lerp(1, B.deep, deep) * Math.min(1, age / B.fadeIn));
  } else if (b.stage === 1) dome(T, f.ctx.ax, b.x, b.z, b.r, 1);
  else if (b.stage === 2) {
    const rr = b.r * (1 + b.k * B.popRing);
    groundRing(T, b.x, b.z, WATER_Y, rr * 0.8, rr, B.white, 0, (1 - b.k) * B.rim, B.sides);
    POP.x = b.x; POP.y = WATER_Y; POP.z = b.z;
    burst(T, f.ctx.ax, POP, b.k * B.pop, r.seed);
  }
}

/** Registers the water's droplets (the frame drawer and the drawers of the three kinds). */
export function registerWaterFx(): void {
  registerFrameFx(drawWaterFx);
  registerFx(FX_KIND.WaterSplash, drawSplash);
  registerFx(FX_KIND.WaterDrop, drawDrop);
  registerFx(FX_KIND.Bubble, drawBubble);
}
