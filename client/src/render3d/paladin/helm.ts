// The code version of the Paladin's closed helmet in #514's comparison (the Blender version is client/assets-src/paladin/helm.blend).
// Frame, as the Blender one: origin at the head bone's pivot (top of the neck), up +y, front +z, left +x; the head it fits over is 0.18
// from the pivot to the crown, 0.15 wide, 0.19 deep; the helmet's outer top is under 0.20.
//
// Built of plates (skin/plates.ts), each a sheet of its own with a thickness, so they overlap instead of melting into one shell. From
// the inside out: a dark liner (what the slit and the gaps show), the nape plate, the skull (a dome with a low comb), the brow plate,
// the bevor (chin and jaw, with a flared rim round the neck), the visor (an angular prow with the sight cut through it), the plume's
// holder at the top rear with the cloth's root in it, and the rivets. Every plate is a function of the angle round the head (0 at the
// front, toward +x) and a place down the plate; a few dents warp them all together.
import type { SkinPart } from '../skin/mesh';
import { Plates, steps } from '../skin/plates';
import type { V } from '../skin/sdf';
import { SPIKE_STEP, SPIKE_TAG as T } from './spikeTags';

const DEG = Math.PI / 180;
const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const smin = (a: number, b: number, k: number) => Math.min(a, b) - (Math.max(k - Math.abs(a - b), 0) ** 2) / (4 * k);
/** A value down a list of keys: `v` 0 at the first key, 1 at the second, and so on. */
const keyed = (keys: number[], v: number) => { const k = Math.min(keys.length - 2, Math.max(0, Math.floor(v))); return lerp(keys[k], keys[k + 1], v - k); };
/** A value by height from [y, value] keys (highest first). */
function byHeight(keys: [number, number][], y: number): number {
  if (y >= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) if (y >= keys[i][0]) return lerp(keys[i][1], keys[i - 1][1], (y - keys[i][0]) / (keys[i - 1][0] - keys[i][0]));
  return keys[keys.length - 1][1];
}

/** The skull's ellipsoid: its centre's height and its radii. */
const CY = 0.068, RX = 0.097, RY = 0.124, RZ = 0.108;
/** How wide the helmet is at the height `y` (1 at the skull's widest): the dome above, a gentle taper to the neck below. */
const hull = (y: number) => y >= CY ? Math.sqrt(Math.max(0, 1 - ((y - CY) / RY) ** 2)) : 1 - 0.17 * ((CY - y) / 0.128) ** 2;
/** A point of the helmet's round form at the angle `th` and the height `y`, `grow` outside the skull. */
const round = (th: number, y: number, grow: number): V => { const s = hull(y); return [(RX + grow) * s * Math.sin(th), y, (RZ + grow) * s * Math.cos(th)]; };
/** The low comb along the skull's middle line: the form swells a little there. */
const comb = (p: V, much = 1): V => { const k = 1 + 0.028 * much * Math.exp(-((p[0] / 0.008) ** 2)); return [p[0] * k, CY + (p[1] - CY) * k, p[2] * k]; };
/** The round form drawn out to a blunt prow: flat cheeks from the sides (at the angle `side`) to a nose `nose` in front. */
function prow(th: number, y: number, grow: number, nose: number, side: number): V {
  const b = round(th, y, grow), rb = Math.hypot(b[0], b[2]), a = Math.abs(th), S = round(side, y, grow);
  const cheek = (nose * S[0]) / (Math.cos(a) * S[0] + Math.sin(a) * (nose - S[2])), flat = a < 60 * DEG ? (nose - 0.004) / Math.cos(a) : 1;
  const r = a < side ? Math.max(rb, smin(cheek, flat, 0.004)) : rb;
  return [r * Math.sin(th), y, r * Math.cos(th)];
}

/** The dents: where, how wide, how deep. They push every plate in alike, so the plates still lie on each other. */
const DENTS: [c: V, r: number, d: number][] = [
  [[0.058, 0.152, 0.05], 0.02, 0.0045], [[-0.05, 0.14, -0.065], 0.024, 0.004], [[-0.06, 0.03, 0.1], 0.016, 0.004], [[0.03, 0.178, -0.03], 0.014, 0.003], [[0.085, 0.0, 0.05], 0.015, 0.003],
];
function dent(p: V): V {
  let w = 0;
  for (const [c, r, d] of DENTS) w += d * Math.exp(-((p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2) / (r * r));
  const l = Math.hypot(p[0], p[1] - CY, p[2]) || 1;
  return [p[0] * (1 - w / l), CY + (p[1] - CY) * (1 - w / l), p[2] * (1 - w / l)];
}

// ---- the plates' surfaces: (angle, place down the plate) -> point
/** The skull's lower edge: high over the face (the brow plate and the visor cover it), low at the nape. */
const skullEdge = (th: number) => 0.1 - 0.1 * smooth(50 * DEG, 140 * DEG, Math.abs(th));
/** A dome point: `ph` is the angle from the crown. */
const domeAt = (th: number, ph: number, grow: number): V => round(th, CY + (RY + grow) * Math.cos(ph), grow);
const skull = (th: number, t: number): V => dent(comb(domeAt(th, t * Math.acos((skullEdge(th) - CY) / RY), 0)));

const BROW = 78 * DEG;
const brow = (th: number, t: number): V => dent(comb(round(th, lerp(0.16 - 0.04 * (Math.abs(th) / BROW) ** 1.3, 0.098, t), 0.006), 0.6));

/** The visor: how far round it reaches, where its cheeks start, the sight's half width, and the nose by height (the lower lip of the sight stands out; the point is at mouth height). */
const VISOR = 100 * DEG, CHEEK = 72 * DEG, SIGHT = 56 * DEG;
const NOSE: [number, number][] = [[0.128, 0.121], [0.094, 0.131], [0.079, 0.142], [0.04, 0.157], [-0.024, 0.124]];
/** `v`: 0 the upper edge, 1 and 2 the sight's edges, 3 the point's height, 4 the lower edge (it rises to the pivots). */
function visor(th: number, v: number): V {
  const a = Math.abs(th) / VISOR, y = keyed([0.128 - 0.012 * a * a, 0.094, 0.079, 0.04 + 0.02 * a * a, -0.024 + 0.07 * a ** 2.2], v);
  return dent(prow(th, y, 0.013, byHeight(NOSE, y), CHEEK));
}

/** The bevor and the nape plate end in one flared rim: `t` 0 to 1 down the plate, 1 to 1.3 the flare. */
const RIM = -0.058;
const flare = (t: number): [dy: number, grow: number] => t <= 1 ? [0, 0] : [-0.012 * ((t - 1) / 0.3), 0.009 * ((t - 1) / 0.3) ** 2];
const BEVOR = 128 * DEG;
const bevorTop = (th: number) => 0.045 + 0.03 * smooth(40 * DEG, 100 * DEG, Math.abs(th));
function bevor(th: number, t: number): V {
  const [dy, g] = flare(t), y = lerp(bevorTop(th), RIM, Math.min(t, 1)) + dy, front = round(0, y, 0.007 + g)[2];
  return dent(prow(th, y, 0.007 + g, front + 0.009 * smooth(-0.075, -0.03, y), 60 * DEG));
}
const NAPE = 116 * DEG;
/** `u`: the angle from the back. */
const nape = (u: number, t: number): V => { const [dy, g] = flare(t), y = lerp(0.034, RIM, Math.min(t, 1)) + dy; return dent(round(Math.PI + u, y, -0.006 + 0.005 * smooth(0.01, -0.03, y) + g)); };
/** The dark behind the sight: a band just inside the visor, so the slit shows nothing but black from any side. */
const behindSight = (th: number, y: number): V => dent(prow(th, y, 0.004, byHeight(NOSE, y) - 0.013, CHEEK));

/** The liner: the dark inside. Closed below, where the neck goes in. */
function liner(th: number, t: number): V {
  const y = CY + (RY - 0.009) * Math.cos(t * Math.PI);
  if (y < RIM) return [0, RIM, 0];
  const s = hull(y), k = y < RIM + 0.004 ? 0.6 : 1;
  return [(RX - 0.014) * s * k * Math.sin(th), y, (RZ - 0.014) * s * k * Math.cos(th)];
}

/** The plume's holder: a saddle plate on the comb at the top rear, a socket leaning back out of it, the cloth's root in the socket. */
const ROOT_PH = 38 * DEG, ROOT: V = comb(domeAt(Math.PI, ROOT_PH, 0)), LEAN: V = [0, 0.2, -0.9798], SIDE: V = [0, 0.9798, 0.2];
const saddle = (u: number, ph: number): V => dent(comb(domeAt(Math.PI + u, ph, 0.004)));
const along = (s: number, r: number, a: number, wide = 1): V => [ROOT[0] + r * wide * Math.cos(a), ROOT[1] + LEAN[1] * s + SIDE[1] * r * Math.sin(a), ROOT[2] + LEAN[2] * s + SIDE[2] * r * Math.sin(a)];
const socket = (a: number, s: number): V => along(-0.006 + 0.026 * s, 0.011 + 0.002 * (1 - smooth(0.2, 0.3, s)) + 0.002 * smooth(0.74, 0.84, s), a);
const cloth = (a: number, s: number): V => along(0.012 + 0.04 * s, 0.0088 * (1 + 0.18 * Math.cos(7 * a + 1) * smooth(0.1, 0.4, s)) * (1 + 0.3 * smooth(0.15, 0.55, s) - 0.5 * smooth(0.55, 1, s)) * Math.sqrt(Math.max(0, 1 - smooth(0.85, 1, s) ** 2)), a, 1 + 0.3 * smooth(0.15, 0.6, s));

/** `cell`: the fineness (builder units; the game's is 0.012, a smaller cell gives more grid lines); `bone`: the bone number every point hangs on. */
export function buildHelm(cell = 0.012, bone = 0): SkinPart {
  const P = new Plates(), q = 0.012 / cell, n = (x: number) => Math.max(2, Math.round(x * q));
  const fan = (to: number, count: number, extra: number[] = []) => [...new Set([...steps(-to, to, n(count)), ...extra.flatMap((x) => [-x, x])])].sort((a, b) => a - b);
  const all = steps(-Math.PI, Math.PI, n(48)).slice(0, -1);

  P.sheet({ f: liner, us: all, vs: steps(0, 1, n(14)), wrap: true, thick: 0, noBack: true, flip: true, tag: (th, t) => (t > 0.34 && t < 0.56 && Math.abs(th) < 80 * DEG ? T.slit : T.darkSteel) });
  P.sheet({ f: behindSight, us: fan(64 * DEG, 16), vs: [0.097, 0.085, 0.072], thick: 0, noBack: true, flip: true, tag: T.slit });
  P.sheet({ f: nape, us: fan(Math.PI - NAPE, 14), vs: [0, 0.5, 0.8, 1, 1.1, 1.2, 1.3], thick: 0.004, flip: true, tag: T.steel, backTag: T.darkSteel });
  P.sheet({ f: skull, us: all, vs: steps(0, 1, n(13)), wrap: true, thick: 0.005, noBack: true, flip: true, tag: T.steel });
  P.sheet({ f: brow, us: fan(BROW, 20), vs: steps(0, 1, n(5)), thick: 0.005, noBack: true, flip: true, tag: T.steel });
  P.sheet({ f: bevor, us: fan(BEVOR, 36, [1.5 * DEG]), vs: [...steps(0, 1, n(7)), 1.1, 1.2, 1.3], thick: (th) => 0.005 + 0.003 * smooth(100 * DEG, 124 * DEG, Math.abs(th)), flip: true, tag: T.steel, backTag: T.darkSteel });
  P.sheet({
    f: visor, us: fan(VISOR, 50, [1.5 * DEG, SIGHT]), vs: [0, 0.35, 0.7, 1, 2, 2.25, 2.5, 2.75, 2.93, 3.07, 3.3, 3.55, 3.8, 4], thick: (th) => 0.005 + 0.004 * smooth(74 * DEG, 94 * DEG, Math.abs(th)), flip: true, tag: T.steel, backTag: T.darkSteel,
    keep: (th, v) => !(v > 1 && v < 2 && Math.abs(th) < SIGHT),
    edgeTag: (th, v) => (Math.abs(th) < SIGHT + 5 * DEG && v > 0.7 && v < 2.25 ? T.slit : T.steel),
  });
  P.sheet({ f: saddle, us: steps(-24 * DEG, 24 * DEG, n(6)), vs: steps(ROOT_PH - 13 * DEG, ROOT_PH + 13 * DEG, n(4)), thick: 0.004, noBack: true, flip: true, tag: T.steel });
  const turn = steps(0, 2 * Math.PI, n(14)).slice(0, -1);
  P.sheet({ f: socket, us: turn, vs: [0, 0.2, 0.3, 0.55, 0.74, 0.84, 0.92, 1], wrap: true, thick: 0.003, flip: true, tag: T.steel, backTag: T.darkSteel });
  P.sheet({ f: cloth, us: turn, vs: [0, 0.15, 0.3, 0.45, 0.6, 0.75, 0.88, 0.95, 1], wrap: true, thick: 0, noBack: true, flip: true, tag: T.red });

  // the rivets: the visor's pivots, then the small ones along the plates' edges
  const from: V = [0, CY, 0], small = (f: (u: number, v: number) => V, u: number, v: number) => P.studOn(f, u, v, from, 0.0036, 0.0024, T.rivet);
  for (const s of [-1, 1]) {
    P.studOn(visor, s * 89 * DEG, 1.5, from, 0.0105, 0.0045, T.rivet);
    for (const a of [12, 34, 56]) small(brow, s * a * DEG, 0.22);
    for (const a of [28, 62]) small(visor, s * a * DEG, 0.4);
    for (const a of [18, 44, 70]) small(visor, s * a * DEG, 3.72);
    for (const a of [14, 42, 70, 98]) small(bevor, s * a * DEG, 0.86);
    small(bevor, s * 116 * DEG, 0.14);
    for (const a of [138, 158]) small(skull, s * a * DEG, 0.93);
    for (const a of [14, 40]) small(nape, s * a * DEG, 0.84);
    for (const ph of [ROOT_PH - 9 * DEG, ROOT_PH + 9 * DEG]) small(saddle, s * 17 * DEG, ph);
  }
  return P.part(bone, SPIKE_STEP);
}
