// A breath attack as a torrent (#480, after the approved spike `spike/480-breath`): a straight blowtorch beam from the mouth to the
// ground, a rolling cloud where it lands that spreads through the damage cone, tongues that peel off, sparks, and then embers, ground
// flames and dark smoke (fire) or a low mist with snow grains (frost). One effect for every breather: a creature gives its cone's
// reach and its beam's radius (`BreathSource`), every other size follows from those two.
//
// The effect is a pure function of the clock, a seed and the breath's record. The record holds what the figure cannot tell later:
// when the breath began, when it was last fed, and where the breather stood and aimed at each fed frame, so what has landed stays
// where it landed when the breather turns. A pinned page shows the same picture because it steps to its time from rest.
import { LIGHT_KIND } from '../../generated/defs';
import { addLight } from './booms';
import { DEMON_FX, type FigureHeat } from './demonFx';
import type { FxFrame } from './effects3d';
import { hash3, noise3 } from './rand';
import { BALL1, BALL2, clamp01, dot, easeOut, lerp, puff, PX, smooth, streak, tongue, type Ball, type MV3, type V3 } from './shapes';
import type { FxTris } from './tris';
import { FX_FIGURE_LIGHT_CAP, type FxCtx, type FxOut } from './types';

/** What a breather gives each frame it breathes. `mouth`: world tiles, the height stretched. `radius`: from `beamRadius`. */
export interface BreathSource { id: number; cold: boolean; mouth: V3; x: number; z: number; aim: number; reach: number; half: number; radius: number }

/** Heat 0..1 to colour: rows of [heat, r, g, b]. The hot end is far above 1, which the bloom spreads. */
type Ramp = readonly (readonly [number, number, number, number])[];
type Temper = 'fire' | 'frost';

/**
 * Every look number of the breath (the spike's; the counts are the spike's times 0.7, the picture the user judged). A value that
 * differs by damage type is `{ fire, frost }`: a new damage type is one more key in each. A pair is [least, spread] or [at birth,
 * change over the life] unless named otherwise. Lengths without a unit are in beam radii (the beam's parts) or in cloud radii
 * (`cloudR` times the reach: everything on the ground).
 */
export const BREATH = {
  /** The beam's radius as a share of the breather's height, the frost beam's share of that, and the least (tiles). */
  radius: { share: 0.025, frost: 0.85, min: 0.03 },
  /**
   * Tiles a second the beam flies; where it lands along the reach; the least it lands beyond the mouth: in radii, and as a share of
   * the way from the mouth to the reach's end (`neck`: a long neck's beam keeps a length one can see); how much wider it is at its end.
   */
  speed: 30, land: 0.4, clear: 6, neck: 0.3, flare: 1.3,
  /** The flame stands off the mouth: the gap before it glows (radii, at most this share of the beam), and the height above the ground the beam ends at (tiles). */
  gap: 1.5, gapMost: 0.3, endY: 0.05,
  /** Seconds the cloud lingers after the breath stops; the margin after which the record is dropped; a figure fed later than `fresh` after its last feed breathes anew. */
  linger: 1.4, drop: 0.5, fresh: 0.25,
  /** The longest life of anything that keeps its place (a snow grain's: 1.2 s times at most 1.3): the history is kept `linger` plus this long. */
  longest: 1.56,
  /** The cloud's ball radius as a share of the reach: the size of everything on the ground. */
  cloudR: 0.085,
  ramp: {
    fire: [[0, 0.07, 0.055, 0.05], [0.22, 0.4, 0.07, 0.02], [0.45, 1, 0.36, 0.04], [0.7, 1.35, 0.95, 0.22], [1, 5, 4.8, 4.2]],
    frost: [[0, 0.3, 0.42, 0.6], [0.3, 0.42, 0.66, 0.95], [0.6, 0.7, 0.9, 1.05], [0.8, 0.95, 1.05, 1.15], [1, 4.4, 4.7, 5]],
  } as Record<Temper, Ramp>,
  /** The beam's three coats (`wide` radii, `heat` the ramp place, `rag` how rough, `edge` how much it thins where it faces the eye) and the soft rounds along it. */
  beam: {
    /** The point the flame begins with: its width there, the rest it gains, and the share of the beam it gains it over. */
    point: [0.3, 0.7, 0.18],
    envelope: { wide: 1.7, heat: { fire: 0.4, frost: 0.45 }, rag: 0.45, edge: 1, alpha: { fire: 0.55, frost: 0.4 } },
    sheath: { wide: 1.2, heat: 0.72, rag: 0.2, edge: 1, alpha: 0.8 },
    /** The heart is most of the beam: at the game's pixel size a thin core is one pixel and cannot glow. */
    heart: { wide: 0.9, heat: 1.12, rag: 0, edge: 0, alpha: 1 },
    /** The glow rounds (they do not scale with the detail), their flicker [steady, share, per second], and the glare over the heart's edge. */
    glow: { n: 13, sides: 10, heat: 0.58, r: { fire: 4, frost: 2.4 }, alpha: { fire: 0.1, frost: 0.07 }, flicker: [0.85, 0.15, 61], glareHeat: 0.97, glareR: 1.5, glareAlpha: 0.35 },
  },
  /** Speed lines: bright threads shot down the beam. `from`, `run`: where one starts and how far it runs (shares of the beam); `ring`: its place off the middle line. */
  lines: { n: 13, life: [0.1, 0.08], from: 0.6, run: 0.4, len: 0.14, ring: 0.7, w: 0.22, heat: 0.92, alpha: 0.85 },
  /** Tongues peel off the coat and fall behind the flow. `along`: [where, drift]; `after`: none before this share past the gap; `root`, `tip`, `back`: how far out and back they reach; `lift`: the tip's rise. */
  tongues: { n: { fire: 21, frost: 15 }, life: [0.22, 0.16], along: [0.95, 0.1], after: 0.1, root: [0.8, 0.4], tip: [3, 5], back: [5, 8], lift: { fire: 0.5, frost: -0.3 }, heat: [0.74, -0.3], w: 1.7, thin: 0.5 },
  /** Sparks (or ice grains) thrown off all along the beam. `up`, `fall`: the lift and the pull (cloud radii a second, a second squared); `tail`: seconds of flight the streak covers; `size`: pixels. */
  sparks: { n: 42, life: [0.3, 0.3], speed: [1.5, 3], up: { fire: 1.6, frost: 0 }, fall: { fire: -1.5, frost: -5 }, floor: 0.03, tail: 0.03, heat: 0.85, size: 0.9 },
  /**
   * The cloud's balls. `burst`: the share born on top within `burstIn` seconds of the landing; `lifeVar`: the life's [least, spread]
   * as a factor; `tall`: the squash; `r`: [at birth, growth, how fast it grows]; `rVar`: its [least, spread]; `far`: where in the cone
   * it rolls to; `y`: the centre's height in its own radii; `rise`: how far it climbs; `heat`, `cool`: its ramp place and what it
   * loses; `tear`: the life's share after which it tears open. `glow`: the soft round under each. `core`: the white ball at the landing.
   */
  cloud: {
    n: 28, burst: { fire: 0.4, frost: 0.7 }, burstIn: 0.1, life: { fire: 0.75, frost: 1.1 }, lifeVar: [0.8, 0.5],
    tall: { fire: 0.85, frost: 0.45 }, r: [0.5, 0.75, 1.3], rVar: [0.8, 0.4], far: [0.15, 0.85], y: 0.7, rise: { fire: 0.5, frost: 0 },
    heat: { fire: 1.0, frost: 0.8 }, cool: { fire: 0.68, frost: 0.45 }, tear: 0.45, alpha: { fire: 0.95, frost: 0.42 },
    glow: { heat: { fire: 0.62, frost: 0.55 }, cool: { fire: 0.3, frost: 0 }, y: 0.8, r: 1.7, alpha: { fire: 0.3, frost: 0.22 }, fadeIn: 5, sides: 12 },
    core: { y: 0.4, r: 0.7, heat: 1.05, churn: 2 },
  },
  /** Small flames on the ground the cloud rolls over (fire): from `from` of the reach outward; the look is the demon's tongue. */
  flames: { n: 42, life: [0.32, 0.2], from: 0.2, size: [0.22, 0.2], y: 0.5 },
  /** Embers that hang around the cloud and drift up (fire). `side`, `far`: [factor, offset] of their place in the cone; `sway`: [per second, how far]. */
  embers: { n: 32, life: 0.9, lifeVar: [0.7, 0.6], side: [1.1, -0.05], far: 1.1, sway: [3, 0.1], y: [0.2, 0.6], rise: 2.2, heat: [0.8, -0.45], size: [0.8, 0.6], fadeIn: 6 },
  /** Snow grains in the cold cloud (frost): a grain shows only while it catches the light (`twinkle`: per second, the least to show, the least to flash; `size`: shown, flashing). */
  snow: { n: 63, life: 1.2, y: [0.15, 1.0], sink: 0.7, twinkle: [23, 0.45, 0.9], size: [0.8, 1.4], rgb: [2, 2.1, 2.2], fadeIn: 5 },
  /** Mist rounds that creep outward low over the ground (frost); half as many again as a first burst. */
  mist: { n: 45, life: 1.5, burstLife: 1.2, side: [1.2, -0.1], far: 1.15, y: 0.5, r: [1.2, 1.8], rgb: [0.8, 0.92, 1.05], alpha: 0.42, fadeIn: 4, sides: 12 },
  /** Dark smoke off the cloud's far rim (fire), lit by the room. */
  smoke: { n: 15, life: 1.3, far: [0.45, 0.6], y: [0.9, 2.6], r: [0.7, 1.0], rgb: [0.2, 0.17, 0.15], alpha: 0.9, fadeIn: 3, sides: 10 },
  /** The cone the ground parts spread in: from this share of the landing distance to the reach, this much wider than the cone that hurts. */
  cone: { from: 0.5, wide: 1.1 },
  /** The light at the landing: its radius (of the reach), the fade in after the landing and out (seconds), the flicker, the least that counts as burning. */
  light: { r: 0.9, fadeIn: 0.15, fadeOut: 0.7, flicker: [0.9, 0.1, 19, 7.3], least: 0.02, k: { fire: 1.5, frost: 0.9 }, rgb: { fire: [1, 0.5, 0.16], frost: [0.6, 0.88, 1] } },
  /** The hot air (fire): for this long after the last feed; the beam's column is this many radii wider and taller, the cloud's this much of the reach wide and this many cloud radii tall. */
  heat: { within: 0.6, beamR: 2, beamH: 8, cloudR: 0.45, cloudH: 4.5 },
} as const;
const B = BREATH;

/** The beam's radius (tiles) of a breather `top` tall as drawn under the view's height `stretch`; `size`: the definition's own radius, if it gives one. */
export function beamRadius(top: number, stretch: number, cold: boolean, size?: number): number {
  // shortcut: the floor is in tiles, right for the run's zoom; a floor in screen pixels once a small breather shows the need
  return Math.max(B.radius.min, (size ?? (B.radius.share * top) / stretch) * (cold ? B.radius.frost : 1));
}

/** The record of one breath. */
export interface Breath {
  id: number; cold: boolean; lightId: string;
  /** The mouth (world, tiles), the breather's foot and aim, the cone (tiles, rad) and the beam's radius (tiles). */
  mx: number; my: number; mz: number; x: number; z: number; aim: number; reach: number; half: number; radius: number;
  /** Where the beam lands: the distance from the foot along the aim, the point, and the ground's height there (from the frame that drew it last). */
  dl: number; lx: number; lz: number; ground: number;
  /** The clock's second the breath began, and the last it was fed. */
  start: number; last: number;
  /** The clock's second the record was made, and its share of the frame's detail: 1 / the breaths burning then (itself included). */
  born: number; share: number;
  /** [t, foot x, foot z, aim, landing distance] of each fed frame. */
  hist: number[];
}
const HIST = 5;
/** The breaths that burn or linger, by entity id. */
export const BREATHS = new Map<number, Breath>();
export function clearBreaths(): void { BREATHS.clear(); }
export function breathCount(): number { return BREATHS.size; }

/** While a figure breathes (past its wind-up): makes or refreshes its breath's record. `sinceRelease`: seconds since the breath left the mouth. */
export function feedBreath(src: BreathSource, now: number, sinceRelease: number): void {
  let b = BREATHS.get(src.id);
  // a clock that went back (a pinned page stepping again) is a new breath too: the old record's history lies in its future
  if (!b || now - b.last > B.fresh || now < b.last) {
    b = { id: src.id, cold: src.cold, lightId: 'br' + src.id, mx: 0, my: 0, mz: 0, x: 0, z: 0, aim: 0, reach: 0, half: 0, radius: 0, dl: 0, lx: 0, lz: 0, ground: 0, start: now - sinceRelease, last: now, born: now, share: 1, hist: [] };
    BREATHS.set(src.id, b);
    // The breaths that burn at this moment split one breath's detail. The share is fixed here and never changes: a count that
    // followed the other breaths would pop live particles in and out when one of them starts or ends. Breaths born in this same
    // frame take the same share, whichever was fed first.
    let n = 0;
    for (const r of BREATHS.values()) if (now >= r.last && now - r.last <= B.fresh) n++;
    for (const r of BREATHS.values()) if (r.born === now) r.share = 1 / n;
  }
  b.cold = src.cold;
  b.mx = src.mouth[0]; b.my = src.mouth[1]; b.mz = src.mouth[2];
  b.x = src.x; b.z = src.z; b.aim = src.aim; b.reach = src.reach; b.half = src.half; b.radius = src.radius; b.last = now;
  // a long neck holds the mouth far out: the beam still needs a length, so it lands a little beyond the mouth, and never beyond the reach
  const ca = Math.cos(b.aim), sa = Math.sin(b.aim), along = (b.mx - b.x) * ca + (b.mz - b.z) * sa;
  b.dl = Math.min(b.reach, Math.max(B.land * b.reach, along + Math.max(B.clear * b.radius, B.neck * (b.reach - along))));
  b.lx = b.x + ca * b.dl; b.lz = b.z + sa * b.dl;
  // nothing alive was born before this: older entries are never read again
  const h = b.hist, old = now - (B.linger + B.longest);
  let k = 0;
  while (k < h.length && h[k] < old) k += HIST;
  if (k > 0) { h.copyWithin(0, k); h.length -= k; }
  h.push(now, b.x, b.z, b.aim, b.dl);
}

/** The record's landing point on the ground (tiles), into `out`; false when the figure has no record. */
export function breathLanding(id: number, out: { x: number; z: number }): boolean {
  const b = BREATHS.get(id);
  if (!b) return false;
  out.x = b.lx; out.z = b.lz;
  return true;
}

/** The beam's middle line at `s` (0 the mouth, 1 the landing): a straight line, with no sway. */
export function beamPoint(b: Breath, s: number, out: MV3): MV3 {
  out[0] = b.mx + (b.lx - b.mx) * s; out[1] = b.my + (b.ground + B.endY - b.my) * s; out[2] = b.mz + (b.lz - b.mz) * s;
  return out;
}

function ramp(R: Ramp, h: number, out: MV3): MV3 {
  h = clamp01(h);
  let i = 1;
  while (i < R.length - 1 && h > R[i][0]) i++;
  const a = R[i - 1], b = R[i], k = clamp01((h - a[0]) / (b[0] - a[0]));
  out[0] = lerp(a[1], b[1], k); out[1] = lerp(a[2], b[2], k); out[2] = lerp(a[3], b[3], k);
  return out;
}

// ---- the frame of a breath ----
/** The beam's line and what follows from it, worked out once per breath and frame: its length and direction, two axes across it (u level), the seconds to the landing, the cloud's radius, the gap as a share of the beam, the ground's height. */
const G = { len: 1, dx: 0, dy: 0, dz: 0, ux: 0, uz: 0, vx: 0, vy: 0, vz: 0, tLand: 0, rc: 0, g0: 0, gy: 0 };
function geom(b: Breath): void {
  const dx = b.lx - b.mx, dy = b.ground + B.endY - b.my, dz = b.lz - b.mz;
  G.len = Math.hypot(dx, dy, dz) || 1;
  G.dx = dx / G.len; G.dy = dy / G.len; G.dz = dz / G.len;
  const ul = Math.hypot(G.dz, G.dx) || 1;
  G.ux = -G.dz / ul; G.uz = G.dx / ul;
  G.vx = -G.uz * G.dy; G.vy = G.uz * G.dx - G.ux * G.dz; G.vz = G.ux * G.dy;
  G.tLand = G.len / B.speed;
  G.g0 = Math.min(B.gapMost, (b.radius * B.gap) / G.len);
  G.rc = b.reach * B.cloudR;
  G.gy = b.ground;
}
/** A blowtorch's shape: a point where the flame begins (off the mouth), then nearly straight. */
const beamR = (b: Breath, s: number): number => b.radius * (1 + (B.flare - 1) * s) * (B.beam.point[0] + B.beam.point[1] * smooth(G.g0, G.g0 + B.beam.point[2], s));

/** The tubes do not scale with the detail: fewer sides would show as facets on the straight beam. */
const SEG = 16, RING = 10;
const tp = new Float32Array((SEG + 1) * RING * 3), tcol = new Float32Array((SEG + 1) * RING * 3), ta = new Float32Array((SEG + 1) * RING);
const p0: MV3 = [0, 0, 0], c0: MV3 = [0, 0, 0];
/**
 * One coat of the beam, a tube from `sT` to `sH` along it: `wide` times the beam's radius, `heat` its ramp place, `rag` how ragged its
 * surface is. A coat is thin where it faces the eye and dense at its outline (`edge`), so the white heart shows through the colour;
 * the roughness moves the surface only, so the edge flickers while the middle line stays straight.
 */
function coat(T: FxTris, b: Breath, R: Ramp, ctx: FxCtx, t: number, sT: number, sH: number, wide: number, heat: number, rag: number, edge: number, alpha: number): void {
  const cp = Math.cos(ctx.cam.pitch), rx = -Math.sin(ctx.cam.yaw) * cp, ry = Math.sin(ctx.cam.pitch), rz = Math.cos(ctx.cam.yaw) * cp;
  for (let i = 0; i <= SEG; i++) {
    const s = i / SEG, r = beamR(b, s) * wide;
    beamPoint(b, s, p0);
    // the head of a young beam and the tail of a dying one are cut soft
    const mask = (sH >= 1 ? 1 : smooth(0, 0.1, sH - s)) * smooth(0, 0.1, s - sT + (sT <= 0 ? 0.1 : 0)) * smooth(G.g0, G.g0 + 0.05, s);
    for (let j = 0; j < RING; j++) {
      const g = (j / RING) * Math.PI * 2, cg = Math.cos(g), sg = Math.sin(g), o = i * RING + j;
      const nx = G.ux * cg + G.vx * sg, ny = G.vy * sg, nz = G.uz * cg + G.vz * sg;
      // the flow: long streaks of noise that race down the beam, not lumps
      const n = noise3(cg * 2.2 + b.id, sg * 2.2, (s * G.len) / (b.radius * 16) - t * 16) * 0.55 + noise3(cg * 4.3, sg * 4.3 + b.id, (s * G.len) / (b.radius * 7) - t * 30) * 0.45;
      const rr = r * (1 + rag * (n - 0.5) * 2);
      tp[o * 3] = p0[0] + nx * rr; tp[o * 3 + 1] = Math.max(G.gy + 0.02, p0[1] + ny * rr); tp[o * 3 + 2] = p0[2] + nz * rr;
      const facing = Math.abs(nx * rx + ny * ry + nz * rz);
      ramp(R, heat + (n - 0.5) * rag * 1.2 - s * 0.08, c0);
      tcol[o * 3] = c0[0]; tcol[o * 3 + 1] = c0[1]; tcol[o * 3 + 2] = c0[2];
      ta[o] = alpha * mask * lerp(1, 1 - facing, edge) * clamp01(1 - rag * (0.5 - n) * 1.5);
    }
  }
  for (let i = 0; i < SEG; i++) {
    for (let j = 0; j < RING; j++) {
      const a = i * RING + j, bb = i * RING + ((j + 1) % RING), c = a + RING, d = bb + RING;
      T.tri3(tp[a * 3], tp[a * 3 + 1], tp[a * 3 + 2], tp[bb * 3], tp[bb * 3 + 1], tp[bb * 3 + 2], tp[d * 3], tp[d * 3 + 1], tp[d * 3 + 2],
        tcol[a * 3], tcol[a * 3 + 1], tcol[a * 3 + 2], tcol[bb * 3], tcol[bb * 3 + 1], tcol[bb * 3 + 2], tcol[d * 3], tcol[d * 3 + 1], tcol[d * 3 + 2], ta[a], ta[bb], ta[d]);
      T.tri3(tp[a * 3], tp[a * 3 + 1], tp[a * 3 + 2], tp[d * 3], tp[d * 3 + 1], tp[d * 3 + 2], tp[c * 3], tp[c * 3 + 1], tp[c * 3 + 2],
        tcol[a * 3], tcol[a * 3 + 1], tcol[a * 3 + 2], tcol[d * 3], tcol[d * 3 + 1], tcol[d * 3 + 2], tcol[c * 3], tcol[c * 3 + 1], tcol[c * 3 + 2], ta[a], ta[d], ta[c]);
    }
  }
}

// ---- the cloud's balls ----
const bx = new Float32Array(BALL2.n), by = new Float32Array(BALL2.n), bz = new Float32Array(BALL2.n), bh = new Float32Array(BALL2.n), ba = new Float32Array(BALL2.n);
const k0: MV3 = [0, 0, 0], k1: MV3 = [0, 0, 0], k2: MV3 = [0, 0, 0];
/** `fireBall` of shapes.ts with a ramp of its own, a squash (`tall`) and a share of alpha: a lumpy ball whose bumps are hot where they are deep and dark at their tops. */
function cloudBall(T: FxTris, ball: Ball, R: Ramp, cx: number, cy: number, cz: number, r: number, tall: number, t: number, seed: number, heat: number, hole: number, alpha: number): void {
  const n = ball.n, v = ball.v;
  for (let i = 0; i < n; i++) {
    const dx = v[i * 3], dy = v[i * 3 + 1], dz = v[i * 3 + 2];
    const nz = noise3(dx * 2.6 + seed, dy * 2.6 - t * 1.1, dz * 2.6 + seed * 0.7) * 0.55 + noise3(dx * 5.9 - seed, dy * 5.9 - t * 2.2, dz * 5.9) * 0.45;
    const rr = r * (0.62 + 0.7 * nz);
    bx[i] = cx + dx * rr; by[i] = Math.max(G.gy + 0.03, cy + dy * rr * tall); bz[i] = cz + dz * rr;
    // a bump (high noise) is the cooled crust, a fold (low noise) shows the fire inside: the veins between the lumps
    bh[i] = heat + (0.5 - nz) * 1.0 - dy * 0.1;
    ba[i] = alpha * clamp01((1 - hole) * 1.6 + (nz - 0.5) * 2.4 - hole * 0.6);
  }
  const f = ball.f;
  for (let k = 0; k < f.length; k += 3) {
    const a = f[k], b = f[k + 1], c = f[k + 2];
    ramp(R, bh[a], k0); ramp(R, bh[b], k1); ramp(R, bh[c], k2);
    T.tri3(bx[a], by[a], bz[a], bx[b], by[b], bz[b], bx[c], by[c], bz[c], k0[0], k0[1], k0[2], k1[0], k1[1], k1[2], k2[0], k2[1], k2[2], ba[a], ba[b], ba[c]);
  }
}

// ---- slots: what is born where the beam lands ----
/** The cycle of the slot `phase` last answered for: part of its seed, so a slot's next life is another one. */
const cyc = { n: 0 };
/** The breather's place and aim when a slot was born, and where its beam landed then. */
const H = { x: 0, z: 0, aim: 0, dl: 0, lx: 0, lz: 0 };
/** Fills `H` from the history's entry at or before `born` (the earliest kept when there is none before). */
function at(b: Breath, born: number): void {
  const h = b.hist;
  let i = h.length - HIST;
  while (i > 0 && h[i] > born) i -= HIST;
  if (i < 0) { H.x = b.x; H.z = b.z; H.aim = b.aim; H.dl = b.dl; } else { H.x = h[i + 1]; H.z = h[i + 2]; H.aim = h[i + 3]; H.dl = h[i + 4]; }
  H.lx = H.x + Math.cos(H.aim) * H.dl; H.lz = H.z + Math.sin(H.aim) * H.dl;
}
/** A slot of the first burst: born once, within a blink of the landing, so the cloud is there at once. Its phase 0.., or -1 before its birth. */
function burst1(b: Breath, now: number, i: number, life: number): number {
  const born = b.start + G.tLand + hash3(b.id * 37 + i, 11, 1) * B.cloud.burstIn, ph = (now - born) / life;
  cyc.n = 1000;
  if (ph < 0) return -1;
  at(b, born);
  return ph;
}
/** A slot's life cycle: slot `i` is reborn every `life` seconds while the breath lands. Its phase 0..1, or -1 when it has no life now. */
function phase(b: Breath, now: number, i: number, life: number, salt: number): number {
  const first = b.start + G.tLand + hash3(b.id * 31 + i, salt, 1) * life, age = now - first;
  if (age < 0) return -1;
  cyc.n = Math.floor(age / life);
  const born = first + cyc.n * life;
  // nothing is born after the beam's tail has landed
  if (born > b.last + G.tLand + 0.05) return -1;
  at(b, born);
  return (now - born) / life;
}
/**
 * A place on the cone's ground as it lay when the slot was born (`H`): `h1` across it, `h2` from near the landing to the reach.
 * "Near" is as far before the landing as it is for a landing at `land` of the reach: a long neck's cloud does not roll back under it.
 */
function inCone(b: Breath, h1: number, h2: number, out: MV3): MV3 {
  const ang = H.aim + (h1 * 2 - 1) * b.half * B.cone.wide, rad = lerp(H.dl - Math.min(H.dl, B.land * b.reach) * B.cone.from, b.reach, h2);
  out[0] = H.x + Math.cos(ang) * rad; out[1] = 0; out[2] = H.z + Math.sin(ang) * rad;
  return out;
}

const q0: MV3 = [0, 0, 0], q1: MV3 = [0, 0, 0], cc: MV3 = [0, 0, 0];

function drawBreath(out: FxOut, ctx: FxCtx, b: Breath, det: number): void {
  geom(b);
  const now = ctx.now, T = out.tris, ax = ctx.ax, K: Temper = b.cold ? 'frost' : 'fire', R = B.ramp[K], id = b.id, gy = G.gy;
  const t = now - b.start, off = Math.max(0, now - b.last - 0.02);
  const sH = Math.min(1, (t * B.speed) / G.len), sT = (off * B.speed) / G.len;

  if (sT < 1) {
    // a faint clear envelope, a glowing sheath, the white-hot heart
    const E = B.beam.envelope, S = B.beam.sheath, Ht = B.beam.heart, W = B.beam.glow;
    coat(T, b, R, ctx, t, sT, sH, E.wide, E.heat[K], E.rag, E.edge, E.alpha[K]);
    coat(T, b, R, ctx, t, sT, sH, S.wide, S.heat, S.rag, S.edge, S.alpha);
    coat(T, b, R, ctx, t, sT, sH, Ht.wide, Ht.heat, Ht.rag, Ht.edge, Ht.alpha);
    // the glow around it: soft rounds along the beam
    for (let k = 0; k < W.n; k++) {
      const s = G.g0 + ((1 - G.g0) * k) / (W.n - 1);
      if (s < sT || s > sH) continue;
      beamPoint(b, s, p0);
      ramp(R, W.heat, cc);
      puff(T, ax, p0[0], p0[1], p0[2], beamR(b, s) * W.r[K], cc, W.alpha[K] * (W.flicker[0] + W.flicker[1] * Math.sin(t * W.flicker[2] + k)), W.sides);
      // the glare: the heart's own light spills over its edge
      ramp(R, W.glareHeat, cc);
      puff(T, ax, p0[0], p0[1], p0[2], beamR(b, s) * W.glareR, cc, W.glareAlpha, W.sides);
    }
    const L = B.lines, nl = Math.round(L.n * det);
    for (let i = 0; i < nl; i++) {
      const life = L.life[0] + hash3(id * 5 + i, 1, 0) * L.life[1], tt = t - hash3(id * 5 + i, 2, 0) * life;
      if (tt < 0) continue;
      const c = Math.floor(tt / life), ph = tt / life - c, sd = id * 127 + i;
      const s1 = G.g0 + (1 - G.g0) * (hash3(sd, c, 1) * L.from + ph * L.run), s0 = Math.max(G.g0, s1 - L.len);
      if (s0 < sT || s1 > sH) continue;
      const g = hash3(sd, c, 2) * Math.PI * 2, cg = Math.cos(g) * L.ring, sg = Math.sin(g) * L.ring, ra = beamR(b, s0), rb = beamR(b, s1);
      beamPoint(b, s0, p0);
      q0[0] = p0[0] + (G.ux * cg + G.vx * sg) * ra; q0[1] = p0[1] + G.vy * sg * ra; q0[2] = p0[2] + (G.uz * cg + G.vz * sg) * ra;
      beamPoint(b, s1, p0);
      q1[0] = p0[0] + (G.ux * cg + G.vx * sg) * rb; q1[1] = p0[1] + G.vy * sg * rb; q1[2] = p0[2] + (G.uz * cg + G.vz * sg) * rb;
      ramp(R, L.heat, cc);
      streak(T, ax, q0, q1, b.radius * L.w, cc, 0, L.alpha * (1 - ph));
    }

    // tongues: more of them further out
    const F = B.tongues, nt = Math.round(F.n[K] * det);
    for (let i = 0; i < nt; i++) {
      const life = F.life[0] + hash3(id * 7 + i, 1, 0) * F.life[1], tt = t - hash3(id * 7 + i, 2, 0) * life;
      if (tt < 0) continue;
      const c = Math.floor(tt / life), ph = tt / life - c, sd = id * 131 + i;
      const s = Math.sqrt(hash3(sd, c, 1)) * F.along[0] + ph * F.along[1];
      if (s < Math.max(sT, G.g0 + F.after) || s > sH) continue;
      const g = hash3(sd, c, 2) * Math.PI * 2, cg = Math.cos(g), sg = Math.sin(g), r = beamR(b, s);
      const nx = G.ux * cg + G.vx * sg, ny = G.vy * sg, nz = G.uz * cg + G.vz * sg;
      beamPoint(b, s, p0);
      const o0 = r * (F.root[0] + ph * F.root[1]), o1 = r * (F.tip[0] + ph * F.tip[1]), back = r * (F.back[0] + ph * F.back[1]);
      q0[0] = p0[0] + nx * o0; q0[1] = p0[1] + ny * o0; q0[2] = p0[2] + nz * o0;
      q1[0] = p0[0] + nx * o1 - G.dx * back; q1[1] = p0[1] + ny * o1 - G.dy * back + F.lift[K] * r * ph; q1[2] = p0[2] + nz * o1 - G.dz * back;
      ramp(R, F.heat[0] + ph * F.heat[1], cc);
      streak(T, ax, q0, q1, r * F.w * (1 - ph * F.thin), cc, 1 - ph * ph, 0);
    }

    // sparks, thrown sideways and up
    const P = B.sparks, np = Math.round(P.n * det);
    for (let i = 0; i < np; i++) {
      const life = P.life[0] + hash3(id * 11 + i, 1, 0) * P.life[1], tt = t - hash3(id * 11 + i, 2, 0) * life;
      if (tt < 0) continue;
      const c = Math.floor(tt / life), ph = tt / life - c, sd = id * 137 + i, s = hash3(sd, c, 1);
      if (s < Math.max(sT, G.g0) || s > sH) continue;
      const g = hash3(sd, c, 2) * Math.PI * 2, cg = Math.cos(g), sg = Math.sin(g), sp = (P.speed[0] + hash3(sd, c, 3) * P.speed[1]) * G.rc, age = ph * life;
      beamPoint(b, s, p0);
      const vx = (G.ux * cg + G.vx * sg) * sp + G.dx * sp, vy = G.vy * sg * sp + G.dy * sp + P.up[K] * G.rc, vz = (G.uz * cg + G.vz * sg) * sp + G.dz * sp;
      const fall = P.fall[K] * G.rc * age * age;
      q0[0] = p0[0] + vx * age; q0[1] = Math.max(gy + P.floor, p0[1] + vy * age + fall); q0[2] = p0[2] + vz * age;
      q1[0] = q0[0] - vx * P.tail; q1[1] = q0[1] - vy * P.tail; q1[2] = q0[2] - vz * P.tail;
      ramp(R, P.heat, cc);
      streak(T, ax, q0, q1, PX * P.size, cc, 1 - ph * ph, 1 - ph);
    }
  }

  // the cloud: balls born where the beam lands roll outward through the cone, swell, cool and tear open
  const C = B.cloud, ball = ctx.ballDetail === 1 ? BALL1 : BALL2, tall = C.tall[K];
  const nc = Math.round(C.n * det), nb = Math.round(nc * C.burst[K]);
  for (let i = 0; i < nc + nb; i++) {
    const life = C.life[K] * (C.lifeVar[0] + hash3(id * 13 + i, 3, 0) * C.lifeVar[1]), ph = i < nc ? phase(b, now, i, life, 5) : burst1(b, now, i, life);
    if (ph < 0 || ph >= 1) continue;
    const sd = id * 139 + i * 7 + cyc.n * 13;
    inCone(b, hash3(sd, 1, 0), C.far[0] + C.far[1] * hash3(sd, 2, 0), q0);
    const e = easeOut(ph), x = lerp(H.lx, q0[0], e), z = lerp(H.lz, q0[2], e);
    const r = G.rc * (C.r[0] + C.r[1] * easeOut(ph * C.r[2])) * (C.rVar[0] + C.rVar[1] * hash3(sd, 3, 0));
    cloudBall(T, ball, R, x, gy + r * tall * C.y + ph * G.rc * C.rise[K], z, r, tall, now, sd % 97, C.heat[K] - ph * C.cool[K], smooth(C.tear, 1, ph), C.alpha[K]);
    // a soft glow under each ball joins the lumps into one cloud
    ramp(R, C.glow.heat[K] - ph * C.glow.cool[K], cc);
    puff(T, ax, x, gy + r * tall * C.glow.y, z, r * C.glow.r, cc, C.glow.alpha[K] * Math.min(1, ph * C.glow.fadeIn) * (1 - ph), C.glow.sides);
  }
  // the hottest point is the point of impact: the white heart goes on into the cloud's middle while the beam feeds it
  if (sH >= 1 && sT < 1) cloudBall(T, ball, R, b.lx, gy + G.rc * C.core.y, b.lz, G.rc * C.core.r, tall, now * C.core.churn, id, C.core.heat, 0, 1);

  if (!b.cold) {
    const F = B.flames, nf = Math.round(F.n * det), look = DEMON_FX.tongue;
    for (let i = 0; i < nf; i++) {
      const ph = phase(b, now, 100 + i, F.life[0] + hash3(id + i, 9, 0) * F.life[1], 6);
      if (ph < 0 || ph >= 1) continue;
      const sd = id * 149 + i * 5 + cyc.n * 3;
      const ang = H.aim + (hash3(sd, 1, 0) * 2 - 1) * b.half, rad = lerp(b.reach * F.from, b.reach, hash3(sd, 2, 0));
      const s = G.rc * (F.size[0] + F.size[1] * hash3(sd, 3, 0));
      tongue(T, ax, H.x + Math.cos(ang) * rad, gy + s * F.y, H.z + Math.sin(ang) * rad, s, ph, sd % 89, 1, look);
    }
    const E = B.embers, ne = Math.round(E.n * det);
    for (let i = 0; i < ne; i++) {
      const ph = phase(b, now, 200 + i, E.life * (E.lifeVar[0] + hash3(id + i, 4, 0) * E.lifeVar[1]), 7);
      if (ph < 0 || ph >= 1) continue;
      const sd = id * 151 + i * 3 + cyc.n * 7;
      inCone(b, hash3(sd, 1, 0) * E.side[0] + E.side[1], hash3(sd, 2, 0) * E.far, q0);
      const sway = Math.sin(now * E.sway[0] + sd) * E.sway[1] * G.rc, y = G.rc * (E.y[0] + hash3(sd, 3, 0) * E.y[1] + ph * E.rise);
      ramp(R, E.heat[0] + ph * E.heat[1], cc);
      dot(T, ax, q0[0] + sway, gy + y, q0[2], PX * (E.size[0] + E.size[1] * hash3(sd, 5, 0)), cc[0], cc[1], cc[2], Math.min(1, ph * E.fadeIn) * (1 - ph * ph));
    }
    // the smoke goes into the lit list: it is dark, the room's light shows it
    const S = B.smoke, ns = Math.round(S.n * det);
    for (let i = 0; i < ns; i++) {
      const ph = phase(b, now, 300 + i, S.life, 8);
      if (ph < 0 || ph >= 1) continue;
      const sd = id * 157 + i * 3 + cyc.n * 5;
      inCone(b, hash3(sd, 1, 0), S.far[0] + S.far[1] * hash3(sd, 2, 0), q0);
      puff(out.lit, ax, q0[0], gy + G.rc * (S.y[0] + ph * S.y[1]), q0[2], G.rc * (S.r[0] + ph * S.r[1]), S.rgb, S.alpha * Math.min(1, ph * S.fadeIn) * (1 - ph), S.sides);
    }
  } else {
    // the snow shares the embers' slots and seeds: one drift of grains, hot or cold
    const N = B.snow, E = B.embers, nn = Math.round(N.n * det);
    for (let i = 0; i < nn; i++) {
      const ph = phase(b, now, 200 + i, N.life * (E.lifeVar[0] + hash3(id + i, 4, 0) * E.lifeVar[1]), 7);
      if (ph < 0 || ph >= 1) continue;
      const sd = id * 151 + i * 3 + cyc.n * 7;
      inCone(b, hash3(sd, 1, 0) * E.side[0] + E.side[1], hash3(sd, 2, 0) * E.far, q0);
      const sway = Math.sin(now * E.sway[0] + sd) * E.sway[1] * G.rc;
      const y = G.rc * (N.y[0] + N.y[1] * hash3(sd, 3, 0)) * (1 - ph * N.sink), tw = Math.sin(now * N.twinkle[0] + sd * 1.7);
      if (tw > N.twinkle[1]) dot(T, ax, q0[0] + sway, gy + y, q0[2], PX * (tw > N.twinkle[2] ? N.size[1] : N.size[0]), N.rgb[0], N.rgb[1], N.rgb[2], Math.min(1, ph * N.fadeIn) * (1 - ph));
    }
    const M = B.mist, nm = Math.round(M.n * det), nmb = nm >> 1;
    for (let i = 0; i < nm + nmb; i++) {
      const ph = i < nm ? phase(b, now, 400 + i, M.life, 9) : burst1(b, now, 400 + i, M.burstLife);
      if (ph < 0 || ph >= 1) continue;
      const sd = id * 163 + i * 3 + cyc.n * 5;
      inCone(b, hash3(sd, 1, 0) * M.side[0] + M.side[1], hash3(sd, 2, 0) * M.far, q0);
      const e = easeOut(ph), x = lerp(H.lx, q0[0], e), z = lerp(H.lz, q0[2], e);
      puff(T, ax, x, gy + G.rc * M.y, z, G.rc * (M.r[0] + ph * M.r[1]), M.rgb, M.alpha * Math.min(1, ph * M.fadeIn) * (1 - ph), M.sides);
    }
  }
}

/**
 * Adds the breath's light for figure `id`, at the landing point, and returns how far it has faded in (0 none, 1 full). The caller
 * dims the mouth light by that: the breath's light takes its place among the figure's lights without a dip or a jump.
 */
export function breathLight(out: FxOut, frame: FxFrame, id: number): number {
  const b = BREATHS.get(id);
  if (!b || frame.hidden.has(id)) return 0;
  const now = frame.ctx.now, L = B.light, K: Temper = b.cold ? 'frost' : 'fire';
  const gy = frame.floor ? frame.floor(b.lx, b.lz) : 0;
  const tLand = (Math.hypot(b.lx - b.mx, gy + B.endY - b.my, b.lz - b.mz) || 1) / B.speed;
  const t = now - b.start, off = Math.max(0, now - b.last - 0.02);
  const fade = clamp01(t / (tLand + L.fadeIn)) * clamp01(1 - off / L.fadeOut);
  const lit = fade * (L.flicker[0] + L.flicker[1] * Math.sin(now * L.flicker[2]) * Math.sin(now * L.flicker[3]));
  if (lit <= L.least) return 0;
  const k = lit * L.k[K], c = L.rgb[K];
  // the height is in true space like the other figure lights: it is a ground height, which the view does not stretch
  addLight(out, b.lightId, b.lx, gy + b.reach * B.cloudR, b.lz, b.reach * L.r, c[0] * k, c[1] * k, c[2] * k, b.cold ? LIGHT_KIND.Magic : LIGHT_KIND.Fire, FX_FIGURE_LIGHT_CAP);
  return fade;
}

/** Draws every breath that burns or lingers; a frame drawer. Each breath is drawn at its share of the detail (`Breath.share`). */
export function drawBreaths(out: FxOut, frame: FxFrame): void {
  const now = frame.ctx.now;
  for (const b of BREATHS.values()) {
    // a clock that went back (a pinned page stepping again) forgets the breath too
    if (now - b.last > B.linger + B.drop || now < b.start) { BREATHS.delete(b.id); continue; }
    // a hidden breather's breath is unseen too; its record stays, so it is whole again when the breather shows
    if (frame.hidden.has(b.id)) continue;
    b.ground = frame.floor ? frame.floor(b.lx, b.lz) : 0;
    drawBreath(out, frame.ctx, b, frame.ctx.detail * b.share);
  }
}

/** The hot air of the fire breaths, appended to the heat shimmer's columns from place `n`: one over the beam, one over the cloud. Returns the new count. */
export function breathHeat(now: number, hidden: ReadonlySet<number>, out: FigureHeat[], n: number): number {
  const Q = B.heat;
  for (const b of BREATHS.values()) {
    if (b.cold || now - b.last > Q.within || hidden.has(b.id)) continue;
    const rc = b.reach * B.cloudR;
    const beam = (out[n++] ??= { x: 0, y: 0, z: 0, r: 0, h: 0 });
    beam.x = (b.mx + b.lx) / 2; beam.z = (b.mz + b.lz) / 2; beam.y = b.ground;
    beam.r = Math.hypot(b.lx - b.mx, b.lz - b.mz) / 2 + b.radius * Q.beamR; beam.h = b.my - b.ground + b.radius * Q.beamH;
    const cl = (out[n++] ??= { x: 0, y: 0, z: 0, r: 0, h: 0 });
    const mid = (b.dl + b.reach) / 2;
    cl.x = b.x + Math.cos(b.aim) * mid; cl.z = b.z + Math.sin(b.aim) * mid; cl.y = b.ground; cl.r = b.reach * Q.cloudR; cl.h = rc * Q.cloudH;
  }
  return n;
}
