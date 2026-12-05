// The dragon's skeleton and its shapes (#377). Left is +x, up +y, the front +z. One unit is one tile of the red dragon in the game (the
// model is built at the red size, 2.5 times the old sprite): nose to tail tip about 10.3 units, the shoulders about 2.25 up. The bind
// pose is the standing stance: low and wide on four bent legs, the neck in an S, the wings folded along the flanks, so the skin is
// weighted in the pose it is seen in most. The spine lies in the middle plane (the tail's loose curve is the pose's).
//
// Every kind has the same bones (`BONE_DEFS`: names, order, parents, no places); a kind's proportions (`DragonLook`) move the places
// of its neck, tail and wing joints, so places and anchors come only per kind (`boneDefs(look)`, `restPoints(look)`). Its size is not built in.
//
// Three parts, built ahead of time by scripts/build-dragon-skin.ts (no browser is needed):
// - `body`: the skin, a blend of rounded shapes turned into one mesh (../skin/sdf). `info` is [belly, ridge, back, along]: `belly` 1 on the
//   underside's middle line falling to 0 at the belly plates' ends, `ridge` 1 on the line of the spine falling to 0 a hand's width
//   beside it, `back` 0 at the flank's middle to 1 over the back (both 0 on the limbs), `along` 0 at the tail's tip to 1 at the nose. `uv` is the skin at
//   rest laid flat, in units: [the way round from the underside's middle line, the way along the spine from the tail's tip], for the
//   paint's scales and the belly's seams (a seam lies where uv.y / BELLY_PERIOD + BELLY_SWEEP * (1 - belly) is a whole number).
// - `wing`: the wing's arm and finger bones (info.x 1) and its webbing (info.x 0), `info` [bone, 0, 0, along]; `uv` is [panel + the
//   way across the panel, the way out to the trailing edge]: panels 0 to 2 between the fingers, 3 down to the flank, 4 in front of the
//   elbow, 5 the skin between webbed spines, 6 the cheek frill.
// - `hard`: horns, thorns, teeth and claws, `info` [kind, 1, tip, along]: `kind` the part's colour tag (`HARD_TAG`), `tip` 0 at the
//   root to 1 at the point; `uv` is [tip, round].
// The shapes and the mesher come from ../skin/sdf, the buffer, curve and tube helpers from ../skin/mesh; the webbing sheet, the belly's
// chevrons and the lofted head are the dragon's own. Nothing here comes from the demon.
import * as THREE from 'three/webgpu';
import { ball, cone, cross, dot, field, norm, plate, skin, type Prim, type SdfMesh, type Tag, type V } from '../skin/sdf';
import { Buf, chain, part, tube, type Skin, type SkinPart, type Wt } from '../skin/mesh';
import type { DragonLook } from './look';

export const TAIL_N = 16, NECK_N = 8, TRUNK_N = 3;
export const PARTS = ['body', 'wing', 'hard'] as const;
/** The belly's plates: one every `BELLY_PERIOD` units along the spine, their ends swept `BELLY_SWEEP` periods toward the tail. */
export const BELLY_PERIOD = 0.29, BELLY_SWEEP = 1.25;

/** One px of the look spike (#358), which the shapes are measured in, in units: the red dragon at 2.5 times the old sprite. */
const U = (2.5 * 59) / 73 / 16;
/** A place given as the spike's px: to the front, up, to the left. */
type Px = [f: number, u: number, l: number];
const P = (f: number, u: number, l = 0): V => [l * U, u * U, f * U];
const at = (q: Px): V => P(q[0], q[1], q[2]);

const add = (a: V, b: V): V => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mad = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const lerp = (a: V, b: V, t: number): V => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const len = (a: V): number => Math.hypot(a[0], a[1], a[2]);
const mx = (s: number, v: V): V => [s * v[0], v[1], v[2]];
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const hash = (i: number): number => { const s = Math.sin(i * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };
const Z: Tag = [0, 0, 0, 0];

/** Catmull-Rom through rows of numbers, `subdiv` samples per span. */
function spline(ctrl: number[][], subdiv: number): number[][] {
  const out: number[][] = [], n = ctrl.length;
  for (let i = 0; i < n - 1; i++) {
    const a = ctrl[Math.max(0, i - 1)], b = ctrl[i], c = ctrl[i + 1], d = ctrl[Math.min(n - 1, i + 2)];
    for (let s = 0; s < subdiv; s++) {
      const t = s / subdiv;
      out.push(b.map((_, k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * t + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * t * t + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * t * t * t)));
    }
  }
  out.push(ctrl[n - 1].slice());
  return out;
}
/** `n` stretches of the same length along a line of rows (columns 0 and 1 are the place), every column carried along. */
function resample(rows: number[][], n: number): number[][] {
  const acc = [0];
  for (let i = 1; i < rows.length; i++) acc.push(acc[i - 1] + Math.hypot(rows[i][0] - rows[i - 1][0], rows[i][1] - rows[i - 1][1]));
  const out: number[][] = [];
  for (let i = 0, j = 0; i <= n; i++) {
    const t = (acc[acc.length - 1] * i) / n;
    while (j < rows.length - 2 && acc[j + 1] < t) j++;
    const f = clamp01((t - acc[j]) / (acc[j + 1] - acc[j] || 1));
    out.push(rows[j].map((v, k) => v + (rows[j + 1][k] - v) * f));
  }
  return out;
}
const prof = (xs: number[], vs: number[], x: number): number => {
  for (let i = 0; i < xs.length - 1; i++) if (x <= xs[i + 1]) return mix(vs[i], vs[i + 1], clamp01((x - xs[i]) / (xs[i + 1] - xs[i])));
  return vs[vs.length - 1];
};

// ---------------------------------------------------------------- the spine (px: to the front, up, half height, half width, a spine's height)
/** The tail from its root to its tip. */
const TAIL_C: number[][] = [
  [-11.5, 9.3, 4.0, 3.7, 3.0], [-13.0, 8.3, 3.5, 3.2, 2.9], [-17.5, 6.1, 2.75, 2.45, 2.5], [-22.5, 4.0, 2.05, 1.85, 2.1], [-27.5, 2.5, 1.5, 1.35, 1.7],
  [-32.5, 1.7, 1.05, 0.95, 1.3], [-37.0, 1.7, 0.66, 0.6, 0.95], [-40.4, 2.9, 0.4, 0.38, 0.6], [-43.6, 4.0, 0.3, 0.3, 0],
];
/** hips, trunk0, trunk1, trunk2, shoulders. */
const TRUNK_C: number[][] = [[-8, 10.3, 4.4, 4.2, 3.4], [-5, 10.5, 4.7, 4.4, 3.6], [-1, 10.8, 5.1, 4.65, 3.95], [3, 11.3, 5.5, 4.85, 4.25], [6.5, 12.4, 5.0, 4.3, 4.4]];
/** The neck, an S from the shoulders up to the skull. */
const NECK_C: number[][] = [
  [9.0, 14.7, 4.1, 3.5, 4.2], [10.5, 17.9, 3.4, 2.9, 4.0], [10.7, 21.5, 2.8, 2.4, 3.5], [10.3, 25.1, 2.4, 2.1, 3.0],
  [11.1, 28.5, 2.15, 1.9, 2.7], [13.6, 31.0, 2.0, 1.8, 2.4], [17.0, 32.1, 1.9, 1.75, 1.9], [20.5, 31.9, 1.9, 1.75, 1.5],
];
const HEAD_LEN = 9.7;
/** The joints along the spine, from the tail's tip to the nose. */
const SPINE_NAMES: string[] = [
  'tip', ...Array.from({ length: TAIL_N }, (_, i) => `tail${TAIL_N - 1 - i}`), 'hips', ...Array.from({ length: TRUNK_N }, (_, i) => `trunk${i}`), 'shoulders',
  ...Array.from({ length: NECK_N }, (_, i) => `neck${i}`), 'skull', 'nose',
];
const J_TAIL0 = TAIL_N, J_HIPS = TAIL_N + 1, J_SHOULDERS = J_HIPS + TRUNK_N + 1, J_SKULL = J_SHOULDERS + NECK_N + 1;
/** The bone that carries the stretch from joint `j` to the next one. */
const stretchBone = (j: number): string => (j < TAIL_N ? `tail${TAIL_N - 1 - j}` : j === TAIL_N ? 'hips' : SPINE_NAMES[Math.min(j, J_SKULL)]);
const SUB = 6;

/** A point of the spine's line: its place, the direction toward the head, the back's direction, the half height and width, a spine's height, the way from the tail's tip, the stretch. */
interface Sample { c: V; T: V; D: V; ry: number; rx: number; h: number; s: number; j: number }
interface Rig {
  look: DragonLook;
  /** Every bone's place. */
  at: Record<string, V>;
  /** The spine's joints from the tail's tip to the nose, in px: [front, up, half height, half width, spine height]. */
  spine: number[][];
  path: Sample[];
  /** The spine's length, tail tip to nose. */
  total: number;
  /** The way from the tail's tip to each joint of `spine`. */
  sOf: number[];
  /** The skull joint in px (front, up). */
  head: [number, number];
  wing: { S: V; E: V; W: V; knuckle: V[]; tip: V[]; attach: V };
}

// The legs' joints of the left side (px); the right side is the mirror. Elbows out and back, knees out and forward, a raised ankle.
const LEG = {
  blade: [3.6, 15.2, 2.9], upperF: [7.2, 10.8, 4.8], lowerF: [2.8, 6.8, 8.3], wrist: [6.2, 3.1, 6.9], footF: [7.0, 2.0, 6.9], toesF: [8.4, 1.6, 7.0],
  thigh: [-7.6, 10.6, 3.9], shin: [-3.2, 5.9, 7.6], ankle: [-9.2, 4.6, 6.7], footH: [-6.8, 1.9, 6.8], toesH: [-5.4, 1.7, 6.9],
} satisfies Record<string, Px>;
/** A wavy horn (`look.horns.wave` 1): px its line swings up and down, the waves along it, how much calmer it is at the point (the user's reference, 2026-12-02). */
const HORN_WAVE = { high: 0.62, waves: 2.4, calm: 0.45 } as const;
/**
 * A wavy horn is a blade (#484), not round: `broad` and `thin` are its half widths in the plane of its waves and across it, as shares
 * of the round horn's root radius. It loses `slim` of its breadth up to the point's start, `point` rings before the end, and runs
 * straight to the point from there; the ring after the point's start is the notch: `deep` of the half breadth cut out of the upper edge.
 */
export const HORN_BLADE = { broad: 1.25, thin: 0.4, slim: 0.3, point: 7, deep: 0.9 } as const;
/** How thick the legs' joints (elbow, wrist, knee, ankle) are against the look spike's: 1 was too thick (the user, 2026-12-02). */
const JOINT = 0.72;
const FORE = ['blade', 'upperF', 'lowerF', 'wrist', 'footF', 'toesF'] as const, HIND = ['thigh', 'shin', 'ankle', 'footH', 'toesH'] as const;
// The wing folded along the flank (px): the shoulder, the elbow up and back, the wrist forward beside the shoulder, the fingers trailing back.
const WING_S: Px = [5.5, 15.4, 3.0], WING_E: Px = [-10.4, 1.6, 2.0], WING_W: Px = [11.0, -3.2, 3.2], WING_ATTACH: Px = [-8.5, 13.6, 3.3];
const FINGER_LEN = [38, 35, 31, 26], FINGER_EL = [-7, -12, -17, -23], FINGER_DRIFT = [-0.01, -0.02, -0.03, -0.04];
/** Where the finger bones lie across the wing (0 the leading edge, 1 the body). */
const WING_U = [0, 0.2, 0.4, 0.6, 1];
// The head (px from the skull joint: forward, up, left): the skull above the mouth's line and the jaw below it, as cross-sections.
const HX = [-1.8, 0, 1.6, 3.6, 5.6, 7.6, 9.0, 9.7], SKULL_Y = [0.2, 0.5, 0.7, 0.5, 0.2, 0.0, -0.1, -0.2], SKULL_RY = [1.7, 2.0, 2.3, 1.9, 1.45, 1.2, 1.0, 0.45], SKULL_RZ = [1.7, 2.1, 2.5, 2.1, 1.7, 1.5, 1.3, 0.7];
const JX = [0.2, 2, 4, 6, 7.8, 8.7], JAW_Y = [-1.2, -1.4, -1.35, -1.3, -1.25, -1.15], JAW_RY = [1.1, 1.15, 1.0, 0.85, 0.75, 0.4], JAW_RZ = [1.9, 2.0, 1.75, 1.45, 1.2, 0.6];
/** The jaw's hinge and how far the mouth stands open at rest (radians). */
const HINGE: [number, number] = [1, -0.6], OPEN = 0.05;
const jawTo = (x: number, y: number): [number, number] => {
  const c = Math.cos(OPEN), s = Math.sin(OPEN);
  return [HINGE[0] + (x - HINGE[0]) * c + (y - HINGE[1]) * s, HINGE[1] - (x - HINGE[0]) * s + (y - HINGE[1]) * c];
};
const EYE_H: Px = [2.9, 1.3, 2.02], MOUTH_H: Px = [8.4, -0.8, 0], NOSTRIL_H: Px = [8.9, 0.5, 0.6], CHEST_P: Px = [6.5, 8.0, 0];

const rigs = new Map<DragonLook, Rig>();
function rig(look: DragonLook): Rig {
  const known = rigs.get(look);
  if (known) return known;
  const g = look.girth;
  // the tail: every stretch `look.tail` times as long, lying on the floor where it would sink into it
  const tc: number[][] = [];
  TAIL_C.forEach((c, i) => {
    const ry = c[2] * g, p = tc[i - 1], o = TAIL_C[Math.max(0, i - 1)];
    const f = i ? p[0] + (c[0] - o[0]) * look.tail : c[0], u = i ? p[1] + (c[1] - o[1]) * look.tail : c[1];
    tc.push([f, Math.max(u, ry + 1), ry, c[3] * g, c[4]]);
  });
  const tail = resample(spline(tc, 10), TAIL_N).map((q) => [q[0], Math.max(q[1], q[2] + 1), q[2], q[3], q[4]]);
  const trunk = TRUNK_C.map((c) => [c[0], c[1], c[2] * g, c[3] * g, c[4]]);
  // the neck: every stretch `look.neck` times as long, outward from the shoulders
  const nc: number[][] = [];
  NECK_C.forEach((c, i) => {
    const p = i ? nc[i - 1] : trunk[4], o = i ? NECK_C[i - 1] : TRUNK_C[4];
    nc.push([p[0] + (c[0] - o[0]) * look.neck, p[1] + (c[1] - o[1]) * look.neck, c[2], c[3], c[4]]);
  });
  const neck = resample(spline([trunk[4], ...nc], 10).slice(10), NECK_N);
  const skull = neck[NECK_N];
  const spine = [...tail.slice().reverse(), ...trunk, ...neck, [skull[0] + HEAD_LEN, skull[1] - 0.2, 0.7, 0.7, 0]];

  const dense = spline(spine, SUB), path: Sample[] = [];
  let s = 0;
  dense.forEach((q, k) => {
    const a = dense[Math.max(0, k - 1)], b = dense[Math.min(dense.length - 1, k + 1)];
    if (k) s += Math.hypot(q[0] - dense[k - 1][0], q[1] - dense[k - 1][1]) * U;
    const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, tf = (b[0] - a[0]) / tl, tu = (b[1] - a[1]) / tl;
    path.push({ c: P(q[0], q[1]), T: [0, tu, tf], D: [0, tf, -tu], ry: q[2] * U, rx: q[3] * U, h: q[4] * U, s, j: Math.min(spine.length - 2, Math.floor(k / SUB)) });
  });
  const sOf = spine.map((_, j) => path[j * SUB].s);

  const places: Record<string, V> = {};
  spine.forEach((q, j) => { if (SPINE_NAMES[j] !== 'tip' && SPINE_NAMES[j] !== 'nose') places[SPINE_NAMES[j]] = P(q[0], q[1]); });
  const H = (q: Px): V => P(skull[0] + q[0], skull[1] + q[1], q[2]);
  places.jaw = H([HINGE[0], HINGE[1], 0]);
  const w = look.wing, S = at(WING_S), E = add(S, at(WING_E.map((v) => v * w) as Px)), W = add(E, at(WING_W.map((v) => v * w) as Px));
  const knuckle: V[] = [], tip: V[] = [];
  FINGER_LEN.forEach((L, i) => {
    const el = (FINGER_EL[i] * Math.PI) / 180, d = norm([FINGER_DRIFT[i], Math.sin(el), -Math.cos(el)]);
    knuckle.push(add(mad(W, d, L * w * U * 0.45), [0, 0.02 * L * w * U, 0])); tip.push(mad(W, d, L * w * U));
  });
  for (const [side, sg] of [['L', 1], ['R', -1]] as const) {
    for (const n of [...FORE, ...HIND]) places[n + side] = mx(sg, at(LEG[n] as Px));
    places['wing1' + side] = mx(sg, S); places['wing2' + side] = mx(sg, E);
    for (let i = 0; i < 4; i++) { places[`wf${i}a${side}`] = mx(sg, W); places[`wf${i}b${side}`] = mx(sg, knuckle[i]); }
    places['eye' + side] = mx(sg, H(EYE_H));
  }
  const out: Rig = { look, at: places, spine, path, total: s, sOf, head: [skull[0], skull[1]], wing: { S, E, W, knuckle, tip, attach: at(WING_ATTACH) } };
  rigs.set(look, out);
  return out;
}

/** The spine's line at `s` units from the tail's tip. */
function atS(r: Rig, s: number): Sample {
  const p = r.path;
  let lo = 0, hi = p.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (p[m].s <= s) lo = m; else hi = m; }
  const a = p[lo], b = p[hi], f = clamp01((s - a.s) / (b.s - a.s || 1));
  return { c: lerp(a.c, b.c, f), T: norm(lerp(a.T, b.T, f)), D: norm(lerp(a.D, b.D, f)), ry: mix(a.ry, b.ry, f), rx: mix(a.rx, b.rx, f), h: mix(a.h, b.h, f), s, j: a.j };
}
/** How far round from the underside's middle line the belly plates reach (radians): narrower toward the tail's tip. */
const bellyAngle = (r: Rig, s: number): number => 0.55 + 0.42 * smooth(0, 0.8 * r.sOf[J_TAIL0], s);

/** The bones every kind has: name and parent, parents before their children. It holds no places: those are a kind's own (`boneDefs`). */
export const BONE_DEFS: readonly (readonly [name: string, parent: string | null])[] = (() => {
  const D: [string, string | null][] = [];
  const d = (n: string, p: string | null) => D.push([n, p]);
  d('hips', null);
  for (let i = 0; i < TRUNK_N; i++) d(`trunk${i}`, i ? `trunk${i - 1}` : 'hips');
  d('shoulders', `trunk${TRUNK_N - 1}`);
  for (let i = 0; i < NECK_N; i++) d(`neck${i}`, i ? `neck${i - 1}` : 'shoulders');
  d('skull', `neck${NECK_N - 1}`); d('jaw', 'skull');
  for (let i = 0; i < TAIL_N; i++) d(`tail${i}`, i ? `tail${i - 1}` : 'hips');
  for (const set of [FORE, HIND]) for (const side of ['L', 'R']) set.forEach((n, i) => d(n + side, i ? set[i - 1] + side : set === FORE ? 'shoulders' : 'hips'));
  for (const side of ['L', 'R']) {
    d('wing1' + side, 'shoulders'); d('wing2' + side, 'wing1' + side);
    for (let i = 0; i < 4; i++) d(`wf${i}a${side}`, 'wing2' + side);
    for (let i = 0; i < 4; i++) d(`wf${i}b${side}`, `wf${i}a${side}`);
  }
  d('eyeL', 'skull'); d('eyeR', 'skull');
  return D;
})();
/** Every bone of a kind with its bind place (a fresh copy): the only source of places, because neck, tail and wing joints differ per kind. */
export function boneDefs(look: DragonLook): [name: string, parent: string | null, at: V][] {
  const r = rig(look);
  return BONE_DEFS.map(([n, p]) => [n, p, [...r.at[n]]]);
}
export const BONES = BONE_DEFS.length;
export const B: Record<string, number> = Object.fromEntries(BONE_DEFS.map((d, i) => [d[0], i]));
const id = (n: string): number => { const i = B[n]; if (i === undefined) throw new Error(n); return i; };

/**
 * A kind's rest points: the left eye and a nostril (on `skull`), the mouth (on `jaw`), the chest's glow (on `trunk2`). There are no
 * constants for them: the head's place is a kind's own, so they come only from here.
 */
export function restPoints(look: DragonLook): { eye: V; mouth: V; nostril: V; chest: V } {
  const [f, u] = rig(look).head, H = (q: Px): V => P(f + q[0], u + q[1], q[2]);
  return { eye: H(EYE_H), mouth: H(MOUTH_H), nostril: H(NOSTRIL_H), chest: at(CHEST_P) };
}

// ---------------------------------------------------------------- shapes of the dragon's own
const one = (p: Prim): Prim[] => [p];
/** `p` scaled by `s` about `o` (an oval cone, a flattened thigh). The distance is kept on the short side, so the mesher skips nothing. */
function squash(p: Prim, s: V, o: V): Prim {
  const inner = one(p), k = Math.min(s[0], s[1], s[2], 1);
  return {
    ...p, c: [o[0] + (p.c[0] - o[0]) * s[0], o[1] + (p.c[1] - o[1]) * s[1], o[2] + (p.c[2] - o[2]) * s[2]], br: p.br * Math.max(s[0], s[1], s[2], 1),
    fn: (x, y, z) => field(inner, o[0] + (x - o[0]) / s[0], o[1] + (y - o[1]) / s[1], o[2] + (z - o[2]) / s[2]) * k,
  };
}
/**
 * A body lofted along the head's forward line: cross-sections [forward, middle height, half height above, half height below, half
 * width] in px from `o`, an oval above the middle and another below it. `hinged`: the rows are the jaw's, turned open about its hinge.
 */
function loft(rows0: number[][], o: [number, number], hinged: boolean, bone: number, k: number, wr: number): Prim {
  const rows = spline(rows0, 4), n = rows.length, x0 = rows[0][0], x1 = rows[n - 1][0];
  const co = Math.cos(OPEN), so = Math.sin(OPEN);
  const fn = (X: number, Y: number, Z: number): number => {
    let x = Z / U - o[0], y = Y / U - o[1];
    const l = X / U;
    if (hinged) { const dx = x - HINGE[0], dy = y - HINGE[1]; x = HINGE[0] + dx * co - dy * so; y = HINGE[1] + dx * so + dy * co; }
    const xc = Math.min(x1, Math.max(x0, x));
    let i = 0;
    while (i < n - 2 && rows[i + 1][0] < xc) i++;
    const a = rows[i], b = rows[i + 1], f = clamp01((xc - a[0]) / (b[0] - a[0] || 1));
    const up = mix(a[2], b[2], f), down = mix(a[3], b[3], f), rz = mix(a[4], b[4], f), dy = y - mix(a[1], b[1], f);
    const dr = (Math.hypot(l / rz, dy / (dy > 0 ? up : down)) - 1) * Math.min(up, down, rz), dx = Math.abs(x - xc);
    return (dx > 0 ? Math.hypot(Math.max(dr, 0), dx) + Math.min(dr, 0) : dr) * U;
  };
  const c = P(o[0] + (x0 + x1) / 2, o[1] - 0.5);
  return { a: c, ra: 0, rb: 0, k, bone, tag: Z, fn, wr, c, br: ((x1 - x0) / 2 + 3.5) * U };
}

/** The first point of `base`'s surface from `o` along `d`, at most `far` away. */
function hit(base: Prim[], o: V, d: V, far: number): V | null {
  const near = base.filter((p) => len(sub(p.c, o)) - p.br < far);
  for (let t = 0; t < far; t += 0.004) {
    const p = mad(o, d, t);
    if (field(near, p[0], p[1], p[2]) < 0) return p;
  }
  return null;
}
/**
 * The belly's plates: chevrons down the underside from the throat to the tail, one every `BELLY_PERIOD`, their point toward the head
 * and their ends swept toward the tail, each lapping over the next one behind it. Two flat plates a side follow the belly's curve.
 */
function chevrons(r: Rig, base: Prim[]): Prim[] {
  const out: Prim[] = [];
  const surf = (s: number, ang: number, side: number): { p: V; n: V } | null => {
    const q = atS(r, s), n: V = norm([side * Math.sin(ang), -q.D[1] * Math.cos(ang), -q.D[2] * Math.cos(ang)]);
    const far = Math.max(q.ry, q.rx) * 1.7 + 0.25, p = hit(base, mad(q.c, n, far), [-n[0], -n[1], -n[2]], far);
    return p && { p, n };
  };
  // the tail's thin end has no plates (they would be thinner than the skin's cell)
  let s0 = 0;
  while (atS(r, s0).rx < 1.1 * U) s0 += 0.05;
  for (let s = Math.ceil(s0 / BELLY_PERIOD) * BELLY_PERIOD; s < r.sOf[J_SKULL] - 0.1; s += BELLY_PERIOD) {
    const q = atS(r, s), A = bellyAngle(r, s) * 0.86, bone = id(stretchBone(q.j));
    for (const side of [1, -1]) for (let seg = 0; seg < 2; seg++) {
      const a0 = (seg * A) / 2, a1 = ((seg + 1) * A) / 2, back = BELLY_SWEEP * BELLY_PERIOD;
      const p0 = surf(s - (back * seg) / 2, a0, side), p1 = surf(s - (back * (seg + 1)) / 2, a1, side);
      if (!p0 || !p1) continue;
      const xa = sub(p1.p, p0.p), L = len(xa), c = lerp(p0.p, p1.p, 0.5), E = 0.01;
      // where the spine bends sharply (under the neck's root) two rays can land far apart: no plate there
      if (L > 2.2 * (Math.max(q.ry, q.rx) * A * 0.5 + back * 0.5)) continue;
      // the plate lies on the skin as it is there (the chest's front faces forward, not down)
      const near = base.filter((p) => len(sub(p.c, c)) - p.br < 0.3), f = (x: number, y: number, z: number) => field(near, c[0] + x, c[1] + y, c[2] + z);
      const n = norm([f(E, 0, 0) - f(-E, 0, 0), f(0, E, 0) - f(0, -E, 0), f(0, 0, E) - f(0, 0, -E)]);
      const along = Math.abs(dot(xa, q.T)) / L, wide = BELLY_PERIOD * 0.5 * Math.sqrt(Math.max(0.05, 1 - along * along));
      out.push(plate(mad(c, n, 0.004), [L * 0.54, wide * 1.06, 0.024], xa, norm(mad(n, q.T, 0.14)), bone, Z, 0.012));
    }
  }
  return out;
}

function bodyPrims(r: Rig): Prim[] {
  const g = r.look.girth, out: Prim[] = [];
  const K1 = 0.13, K2 = 0.09, K3 = 0.05, J = JOINT;
  // the spine: many short oval cones, tail tip to skull
  for (let j = 0; j < J_SKULL; j++) {
    const a = r.spine[j], b = r.spine[j + 1], pa = P(a[0], a[1]), pb = P(b[0], b[1]);
    out.push(squash(cone(pa, pb, a[2] * U, b[2] * U, id(stretchBone(j)), Z, Math.min(K1, a[2] * U * 0.6)), [(a[3] / a[2] + b[3] / b[2]) / 2, 1, 1], pa));
  }
  const e = (c: Px, rad: [number, number, number], bone: string, k: number, wr?: number) => out.push({ ...ball(at(c), [rad[0] * U, rad[1] * U, rad[2] * U], id(bone), Z, k), ...(wr ? { wr } : {}) });
  // the trunk: a deep chest slung between the shoulders with a keel under it, a belly near the ground, the hips, the withers
  e([3.2, 10.6, 0], [5.0 * g, 5.9 * g, 5.6], 'trunk2', K1);
  e([7.0, 11.2, 0], [4.3 * g, 5.0 * g, 3.6], 'shoulders', K1);
  e([-2, 9.7, 0], [4.9 * g, 5.1 * g, 5.0], 'trunk1', K1);
  e([-5.5, 10.1, 0], [4.5 * g, 4.6 * g, 3.6], 'trunk0', K1);
  e([-8.6, 10.4, 0], [4.3 * g, 4.3 * g, 3.6], 'hips', K1);
  e([5.2, 15.2, 0], [3.2, 2.2, 3.6], 'shoulders', K1);
  // the belly's plates lie on the trunk, neck and tail as they are without the legs
  const plates = chevrons(r, out.slice());

  for (const [side, sg] of [['L', 1], ['R', -1]] as const) {
    const m = (q: Px): Px => [q[0], q[1], q[2] * sg];
    const off = (q: Px, d: Px): Px => [q[0] + d[0], q[1] + d[1], q[2] + d[2]];
    const mid = (a: Px, b: Px, t: number): Px => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
    const el = (c: Px, rad: [number, number, number], bone: string, k: number, wr?: number) => e(m(c), rad, bone, k, wr);
    const co = (a: Px, b: Px, ra: number, rb: number, bone: string, k: number, wr?: number) => out.push({ ...cone(at(m(a)), at(m(b)), ra * U, rb * U, id(bone), Z, k), ...(wr ? { wr } : {}) });
    const L = LEG as Record<string, Px>;
    // the foreleg grows out of the shoulder's muscle: the blade's mass on the ribs, the upper leg down and back to the elbow, the lower leg forward to the wrist
    el(off(mid(L.blade, L.upperF, 0.5), [0.2, -0.2, 0.5]), [2.3, 3.9, 3.3], 'blade' + side, K1);
    el(off(L.upperF, [-0.3, 0.6, 0]), [2.1, 3.0, 2.8], 'upperF' + side, K1);
    // (`J`: the joints are slimmer than the muscles between them; the user, 2026-12-02: elbows, knees, wrists and ankles were too thick)
    co(L.upperF, L.lowerF, 2.6, 2.1 * J, 'upperF' + side, K2);
    el(off(mid(L.upperF, L.lowerF, 0.5), [-1.0, 0.5, 0.1]), [1.7, 2.5, 1.9], 'upperF' + side, K2);
    el(off(L.lowerF, [-0.7, 0.3, 0.2]), [1.25 * J, 1.35 * J, 1.35 * J], 'lowerF' + side, K2);
    co(L.lowerF, L.wrist, 1.85 * J, 1.25 * J, 'lowerF' + side, K2);
    el(off(mid(L.lowerF, L.wrist, 0.3), [0.5, 0.1, 0.3]), [1.5 * J, 2.2, 1.6 * J], 'lowerF' + side, K2);
    co(L.wrist, L.footF, 1.25 * J, 1.25, 'wrist' + side, K3);
    co(L.footF, L.toesF, 1.25, 1.05, 'footF' + side, K3);
    // the hind leg out of the hip: a heavy thigh forward to the knee, the shin back to the raised ankle, the foot down to the toes
    e(m([-8.6, 11.2, 3.0]), [2.7, 3.3, 3.7], 'hips', K1);
    out.push(squash(cone(at(m(L.thigh)), at(m(L.shin)), 3.2 * U, 2.1 * J * U, id('thigh' + side), Z, K1), [0.82, 1, 1], at(m(L.thigh))));
    el(off(mid(L.thigh, L.shin, 0.45), [0.9, 0.5, 0.3]), [2.2, 3.5, 3.0], 'thigh' + side, K2);
    el(off(mid(L.thigh, L.shin, 0.4), [-1.7, -0.2, 0]), [1.9, 3.1, 2.2], 'thigh' + side, K2);
    el(off(L.shin, [0.4, 0.1, 0.1]), [1.6 * J, 1.7 * J, 1.7 * J], 'shin' + side, K2);
    co(L.shin, L.ankle, 2.2 * J, 1.45 * J, 'shin' + side, K2);
    el(off(mid(L.shin, L.ankle, 0.3), [-0.1, 0.8, 0]), [1.4 * J, 1.5, 2.0 * J], 'shin' + side, K2);
    el(off(L.ankle, [-0.4, 0.25, 0]), [1.1 * J, 1.15 * J, 1.2 * J], 'ankle' + side, K3);
    co(L.ankle, L.footH, 1.4 * J, 1.3, 'ankle' + side, K3);
    co(L.footH, L.toesH, 1.3, 1.1, 'footH' + side, K3);
    // toes: spread, lying on the floor at their pads
    for (const toe of toes()) co(toe.from, toe.pad, 0.85 * toe.big, 0.66 * toe.big, toe.bone + side, 0.04, 0.1);
    // the wing's root on the withers
    const S = r.wing.S, to = norm(sub(r.wing.E, S));
    out.push(ball(mx(sg, mad(S, to, 1.6 * U)), [1.7 * U, 1.7 * U, 1.9 * U], id('wing1' + side), Z, K2));
  }

  // the head: the skull and the jaw as two lofts with the mouth's slit between them, joined behind by the cheeks
  const [hf, hu] = r.head, H = (x: number, y: number, l: number): Px => [hf + x, hu + y, l];
  const HJ = (x: number, y: number, l: number): Px => { const q = jawTo(x, y); return H(q[0], q[1], l); };
  out.push(loft(HX.map((x, i) => [x, SKULL_Y[i], SKULL_RY[i], SKULL_RY[i] * 0.32, SKULL_RZ[i]]), [hf, hu], false, id('skull'), 0.03, 0.06));
  out.push(loft(JX.map((x, i) => [x, JAW_Y[i], JAW_RY[i] * 0.3, JAW_RY[i], JAW_RZ[i]]), [hf, hu], true, id('jaw'), 0.03, 0.06));
  e(H(9.5, -0.15, 0), [0.7, 0.45, 0.6], 'skull', 0.03, 0.06);
  e(HJ(8.6, -1.2, 0), [0.6, 0.45, 0.5], 'jaw', 0.03, 0.06);
  for (const sg of [1, -1]) {
    const onSkull = (x: number, lift: number): Px => H(x, prof(HX, SKULL_Y, x) + prof(HX, SKULL_RY, x) * 0.62 + lift, sg * (prof(HX, SKULL_RZ, x) * 0.785 + lift * 0.6));
    out.push(cone(at(onSkull(0.8, 0)), at(onSkull(2.6, 0.12)), 0.3 * U, 0.52 * U, id('skull'), Z, 0.02));
    out.push(cone(at(onSkull(2.6, 0.12)), at(onSkull(4.4, 0)), 0.52 * U, 0.25 * U, id('skull'), Z, 0.02));
    e(H(EYE_H[0], EYE_H[1], sg * (EYE_H[2] - 0.15)), [0.35, 0.45, 0.8], sg > 0 ? 'eyeL' : 'eyeR', 0.01, 0.03);
    // the cheek's skin over the back of the mouth, half on the skull and half on the jaw, and the jaw's muscle behind it
    e(H(2.2, -0.15, sg * 1.75), [0.75, 0.85, 2.6], 'skull', 0.04, 0.15);
    e(HJ(2.2, -1.0, sg * 1.75), [0.75, 0.8, 2.5], 'jaw', 0.04, 0.15);
    e(H(0.2, -0.3, sg * 1.85), [0.8, 1.5, 1.4], 'skull', 0.04);
    e(H(8.7, 0.3, sg * 0.7), [0.4, 0.35, 0.5], 'skull', 0.02, 0.06);
  }
  return [...out, ...plates];
}

/** The twelve toes of the left side (px): where each leaves the foot, its pad on the floor, its size and its bone. */
function toes(): { from: Px; pad: Px; d: Px; big: number; bone: string }[] {
  const out: { from: Px; pad: Px; d: Px; big: number; bone: string }[] = [];
  for (const [bone, big] of [['toesF', 1], ['toesH', 1.12]] as const) for (const yaw of [-0.5, 0, 0.5]) {
    const K = LEG[bone] as Px, a = yaw + 0.12, d: Px = [Math.cos(a), 0, Math.sin(a)];
    out.push({ from: [K[0] + d[0] * 0.2, K[1], K[2] + d[2] * 0.2], pad: [K[0] + d[0] * 2.7 * big, 0.68 * big, K[2] + d[2] * 2.7 * big], d, big, bone });
  }
  return out;
}

// ---------------------------------------------------------------- the hard parts: horns, thorns, teeth, claws
/** A horn, thorn, tooth or claw: its middle line root to tip, its two half widths there (along `side` x the line, along `side`), its bone. */
/** A hard part's colour tag in `info.x` (the file keeps info.x to 1/63.75, so the four are told apart at 1/6, 1/2 and 5/6). */
export const HARD_TAG = { thorn: 0, horn: 1 / 3, claw: 2 / 3, tooth: 1 } as const;
export interface Hard { kind: 'horn' | 'thorn' | 'tooth' | 'claw'; name: string; root: V; tip: V; bone: string; pts: V[]; rad: [number, number][]; side: V; along: number }

/** Every hard part of a kind. */
export function hardOf(look: DragonLook): Hard[] {
  const r = rig(look), out: Hard[] = [];
  const push = (kind: Hard['kind'], name: string, bone: string, pts: V[], rad: [number, number][], side: V, along: number, root = pts[0]) =>
    out.push({ kind, name, root, tip: pts[pts.length - 1], bone, pts, rad, side, along });

  // the spines along the back, tail to neck: one row, over the back two for a kind with two rows; each leans back toward the tail
  const sp = look.spines, sA = r.sOf[J_TAIL0] - 0.75 * (r.sOf[J_TAIL0] - r.sOf[J_TAIL0 - 1]), sB = r.sOf[J_SHOULDERS] + 0.9 * U * 4;
  for (let s = 3 * U, i = 0; s < r.sOf[J_SKULL] - 1.5 * U; s += 2.7 * U, i++) {
    const q = atS(r, s), h = q.h * (0.75 + 0.5 * hash(i * 2 + 3)) * sp.height;
    if (h < 0.25 * U) continue;
    const k2 = (s - sA) / (sB - sA), split = k2 > 0 && k2 < 1 ? Math.pow(Math.sin(Math.PI * k2), 0.55) : 0;
    const ang = sp.rows === 2 ? 0.62 * split : 0;
    for (const sd of ang > 0.12 ? [-1, 1] : [0]) {
      const X: V = [1, 0, 0];
      const outward = norm(mad(mad([0, 0, 0], q.D, Math.cos(ang)), X, sd * Math.sin(ang))), across = norm(cross(q.T, outward));
      const hh = h * (sd === 0 ? 1 : 0.9), lean = (0.75 + 0.3 * hash(i * 2 + 53 + sd)) * sp.hook;
      const base = mad(mad(q.c, q.D, q.ry * 0.88 * Math.cos(ang)), X, sd * q.rx * 0.88 * Math.sin(ang));
      const bone = stretchBone(q.j), along = s / r.total;
      if (sp.style === 'ray') {
        const tip = mad(mad(base, outward, hh), q.T, -hh * 0.75 * lean), rr = Math.max(0.1 * U, hh * 0.05);
        push('thorn', 'ray', bone, [mad(base, outward, -0.1 * hh), lerp(base, tip, 0.5), tip], [[rr, rr], [rr * 0.7, rr * 0.7], [rr * 0.12, rr * 0.12]], across, along, base);
        continue;
      }
      // a rose thorn: broad along the body at its base, thin seen from the front, hooked backward to a point; an icicle is narrower
      const UP = [-0.12, 0.3, 0.6, 0.84, 1], BACK = [0, 0.03, 0.2, 0.52, 0.95], WIDE = [0.56, 0.42, 0.25, 0.11, 0.012], THIN = [0.15, 0.12, 0.075, 0.04, 0.01];
      const slim = sp.style === 'icicle' ? 0.6 : 1;
      push('thorn', sp.style, bone, UP.map((u2, n) => mad(mad(base, outward, hh * u2), q.T, -hh * (BACK[n] * lean + 0.1))),
        UP.map((_, n) => [hh * WIDE[n] * slim, hh * THIN[n]] as [number, number]), across, along, base);
    }
  }

  const [hf, hu] = r.head, H = (x: number, y: number, l: number): V => P(hf + x, hu + y, l);
  const HJ = (x: number, y: number, l: number): V => { const q = jawTo(x, y); return H(q[0], q[1], l); };
  const headAlong = r.sOf[J_SKULL] / r.total;
  for (const sg of [1, -1]) {
    // horns: a long pair sweeping back and up, shorter ones from the cheeks, a third pair for a kind that has one; a jaw spike, a nose horn
    // (`wave`: the horn's line swings up and down as it runs back, less toward the point: the red dragon's wavy main horns)
    const horn = (name: string, ctl: number[][], f: number, wave = 0) => {
      const q = spline(ctl.map((c) => [ctl[0][0] + (c[0] - ctl[0][0]) * f, ctl[0][1] + (c[1] - ctl[0][1]) * f, ctl[0][2] + (c[2] - ctl[0][2]) * f, c[3]]), wave ? 9 : 3);
      if (wave) q.forEach((c, i) => { const t = i / (q.length - 1); c[1] += wave * HORN_WAVE.high * f * Math.sin(2 * Math.PI * HORN_WAVE.waves * t) * (1 - HORN_WAVE.calm * t); });
      let rad = q.map((c) => [c[3] * U, c[3] * U] as [number, number]);
      if (wave) {
        const B = HORN_BLADE, r0 = ctl[0][3], last = q.length - 1, from = last - B.point, tn = from / last;
        rad = q.map((c, i) => {
          const t = i / last, b = r0 * B.broad * (1 - B.slim * Math.min(t, tn)) * (i <= from ? 1 : Math.max(0.04, (1 - t) / (1 - tn)));
          // the notch: the upper edge is cut, the lower one runs on (the ring is narrower and its middle lower by the same amount)
          const d = i === from + 1 ? (b * B.deep) / 2 : 0;
          c[1] -= d;
          return [(b - d) * U, Math.max(0.03, r0 * B.thin * Math.sqrt(1 - t * t)) * U];
        });
      }
      push('horn', name, 'skull', q.map((c) => H(c[0], c[1], sg * c[2])), rad, [1, 0, 0], headAlong);
    };
    const hn = look.horns;
    if (hn.main) horn('main', [[0.9, 2.2, 1.5, 0.85], [-2.6, 3.5, 2.5, 0.7], [-6.2, 5.3, 3.1, 0.42], [-9.2, 7.4, 2.9, 0.05]], hn.main, hn.wave);
    if (hn.cheek) {
      horn('cheek', [[0.4, 0.3, 2.2, 0.6], [-2.4, 0.5, 3.3, 0.42], [-5.0, 1.5, 3.7, 0.04]], hn.cheek);
      horn('cheek2', [[-0.6, 1.7, 1.9, 0.5], [-3.0, 2.2, 3.0, 0.3], [-5.2, 3.2, 3.5, 0.04]], hn.cheek);
    }
    if (hn.third) horn('third', [[-0.8, 2.3, 0.9, 0.6], [-3.6, 4.3, 1.3, 0.42], [-6.6, 6.8, 1.5, 0.04]], hn.third);
    const spike = (name: string, bone: string, a: V, b: V, r0: number, side: V) =>
      push('horn', name, bone, [a, lerp(a, b, 0.5), b], [[r0 * U, r0 * 0.8 * U], [r0 * 0.6 * U, r0 * 0.5 * U], [0.02 * U, 0.02 * U]], side, headAlong);
    spike('jaw', 'jaw', HJ(1.2, -1.7, sg * 1.8), HJ(-0.9, -3.1, sg * 2.1), 0.42, [1, 0, 0]);
    spike('nose', 'skull', H(8.6, 0.4, sg * 0.6), H(8.3, 1.25, sg * 0.65), 0.2, [1, 0, 0]);
    // teeth: only in the front half of the mouth, the upper ones point down and the lower ones up, with fangs
    for (let x = 5.75; x < 9.2; x += 0.75) {
      const fang = Math.abs(x - 8.0) < 0.3 || Math.abs(x - 6.5) < 0.3, h = fang ? 1.5 : 0.55 + 0.4 * hash(x * 9 + sg);
      const uy = prof(HX, SKULL_Y, x) - prof(HX, SKULL_RY, x) * 0.3, uz = sg * prof(HX, SKULL_RZ, x) * 0.82;
      const tooth = (bone: string, a: V, b: V) => push('tooth', fang ? 'fang' : 'tooth', bone, [a, lerp(a, b, 0.5), b], [[0.2 * U, 0.26 * U], [0.14 * U, 0.18 * U], [0.01 * U, 0.01 * U]], [0, 0, 1], headAlong);
      tooth('skull', H(x, uy + 0.2, uz), H(x - 0.1, uy - h, uz));
      if (x > 8.2) continue;
      const ly = prof(JX, JAW_Y, x) + prof(JX, JAW_RY, x) * 0.28, lz = sg * prof(JX, JAW_RZ, x) * 0.8, lh = fang ? 1.1 : 0.45 + 0.3 * hash(x * 5 + sg);
      tooth('jaw', HJ(x + 0.35, ly - 0.2, lz), HJ(x + 0.35, ly + lh, lz));
    }
    // claws: one on every toe, curving down to the floor; a dewclaw inside each forefoot; the wing's thumb claw
    const side = sg > 0 ? 'L' : 'R';
    for (const t of toes()) {
      const c = (k: number, y: number): V => P(t.pad[0] + t.d[0] * k * t.big, y * t.big, sg * (t.pad[2] + t.d[2] * k * t.big));
      push('claw', 'claw', t.bone + side, [c(-0.3, 0.8), c(0.9, 0.72), c(1.8, 0.38), c(2.3, 0)],
        ([[0.48, 0.4], [0.4, 0.32], [0.22, 0.17], [0.02, 0.02]] as [number, number][]).map(([a, b]) => [a * t.big * U, b * t.big * U]), [sg * -t.d[2], 0, t.d[0]], r.sOf[t.bone === 'toesF' ? J_SHOULDERS : J_HIPS] / r.total);
    }
    const F = LEG.footF, dew = (d: Px): V => P(F[0] + d[0], F[1] + d[1], sg * (F[2] + d[2]));
    push('claw', 'dew', 'footF' + side, [dew([-0.4, 0.1, -0.7]), dew([-1.1, -0.3, -1.2]), dew([-1.7, -0.9, -1.5])], [[0.3 * U, 0.3 * U], [0.2 * U, 0.2 * U], [0.02 * U, 0.02 * U]], [0, 0, 1], r.sOf[J_SHOULDERS] / r.total);
    const W = mx(sg, r.wing.W), thumb = (d: Px): V => add(W, P(d[0], d[1], sg * d[2]));
    push('claw', 'thumb', 'wf0a' + side, [thumb([0, 0, 0]), thumb([1.8, 0.6, 0.8]), thumb([3.0, 0.3, 1.4])], [[0.5 * U, 0.5 * U], [0.32 * U, 0.3 * U], [0.02 * U, 0.02 * U]], [0, 1, 0], r.sOf[J_SHOULDERS] / r.total);
  }
  // the chin's spike
  push('horn', 'chin', 'jaw', [HJ(7.2, -1.7, 0), HJ(6.75, -2.5, 0), HJ(6.3, -3.2, 0)], [[0.5 * U, 0.35 * U], [0.3 * U, 0.22 * U], [0.02 * U, 0.02 * U]], [1, 0, 0], headAlong);
  return out;
}

/** A hard part as a mesh: oval rings along its middle line, drawn to a point. */
function quill(b: Buf, h: Hard, seg = 7): void {
  const n = h.pts.length, v0 = b.n, w: Wt = [[id(h.bone), 1]];
  let sd = h.side;
  for (let i = 0; i < n; i++) {
    const t = norm(sub(h.pts[Math.min(n - 1, i + 1)], h.pts[Math.max(0, i - 1)])), k = dot(sd, t);
    sd = norm([sd[0] - t[0] * k, sd[1] - t[1] * k, sd[2] - t[2] * k]);
    const up = cross(t, sd);
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2, p = mad(mad(h.pts[i], sd, h.rad[i][1] * Math.cos(a)), up, h.rad[i][0] * Math.sin(a));
      b.push(new THREE.Vector3(p[0], p[1], p[2]), i / (n - 1), j / seg, [HARD_TAG[h.kind], 1, i / (n - 1), h.along], w);
    }
    if (i) for (let j = 0; j < seg; j++) {
      const a = v0 + (i - 1) * seg + j, c = v0 + (i - 1) * seg + ((j + 1) % seg);
      b.idx.push(a, c, a + seg, c, c + seg, a + seg);
    }
  }
}

// ---------------------------------------------------------------- the wings
type Edge = { at(u: number): { p: THREE.Vector3; w: Wt } };
const line = (a: V, b: V, bone: string): Edge => ({ at: (u) => ({ p: new THREE.Vector3(...lerp(a, b, u)), w: [[id(bone), 1]] }) });
/**
 * A sheet of webbing between two edges that run out side by side; `cut(s)` is how much of the way out is missing at `s` across (the
 * arc the skin hangs in between two fingers, and the tears). uv: [panel + s, the way out].
 */
function web(b: Buf, A: Edge, Bc: Edge, panel: number, cut: (s: number) => number, along: number, NS = 32, NT = 24): void {
  const v0 = b.n;
  for (let it = 0; it <= NT; it++) for (let is = 0; is <= NS; is++) {
    const s = is / NS, t = it / NT, tt = t * (1 - cut(s));
    const a = A.at(tt), c = Bc.at(tt);
    b.push(a.p.lerp(c.p, s), panel + s, t, [0, 0, 0, along], [...a.w.map(([i, w]): [number, number] => [i, w * (1 - s)]), ...c.w.map(([i, w]): [number, number] => [i, w * s])]);
  }
  for (let it = 0; it < NT; it++) for (let is = 0; is < NS; is++) {
    const a = v0 + it * (NS + 1) + is;
    b.idx.push(a, a + 1, a + NS + 1, a + 1, a + NS + 2, a + NS + 1);
  }
}
/**
 * The tears in a wing's trailing edge: a few shallow, broad notches between the fingers, more with `wingDamage`; the fingers reach
 * the edge whole. (The user, 2026-12-02: the membrane looked too ripped and its edge too jagged; before, there were 11 notches at
 * damage 1, up to 0.27 of the way deep and a third as wide, on an edge that waved four times as fast.)
 */
function tears(look: DragonLook, side: number): (panel: number, s: number) => number {
  const seed = Math.round(look.wingDamage * 997) + (side > 0 ? 0 : 41);
  const list = Array.from({ length: Math.round(8 * look.wingDamage) }, (_, i) => ({ u: 0.04 + 0.92 * hash(i * 3 + 1 + seed), d: 0.04 + 0.09 * hash(i * 3 + 2 + seed), w: 0.035 + 0.03 * hash(i * 3 + 3 + seed) }));
  return (panel, s) => {
    const u = mix(WING_U[panel], WING_U[panel + 1], s);
    let e = 0.02 * look.wingDamage * (0.5 + 0.5 * Math.sin(u * 53 + seed));
    for (const t of list) e = Math.max(e, t.d * Math.max(0, 1 - Math.abs(u - t.u) / t.w) ** 0.7);
    return e * smooth(0, 0.08, Math.min(s, 1 - s));
  };
}

function wingPart(r: Rig, hard: Hard[]): SkinPart {
  const b = new Buf(), look = r.look, sh = r.sOf[J_SHOULDERS] / r.total;
  const ARM: Tag = [1, 0, 0, sh];
  for (const [side, sg] of [['L', 1], ['R', -1]] as const) {
    const n = (name: string) => id(name + side), m = (v: V) => mx(sg, v);
    const { S, E, W, knuckle, tip, attach } = r.wing, w1 = n('wing1'), w2 = n('wing2');
    // the arm: upper arm and forearm with thick joint ends
    tube(b, [S, add(lerp(S, E, 0.5), [0, 0.4 * U, 0]), E].map(m), [1.6 * U, 1.25 * U, 0.95 * U], [w1, w1], () => ARM, 6, 10);
    tube(b, [E, add(lerp(E, W, 0.3), [0, 0.3 * U, 0]), lerp(E, W, 0.65), W].map(m), [0.95 * U, 0.92 * U, 0.75 * U, 0.65 * U], [w2, w2, w2], () => ARM, 5, 10);
    // a closed knob at the elbow and at the wrist, where the tubes meet
    const knob = (p: V, to: V, rad: number, bone: number) => {
      const d = norm(sub(to, p)), o = (k: number): V => mad(p, d, rad * k);
      tube(b, [o(-1), o(-0.7), o(0), o(0.7), o(1)].map(m), [0.02 * rad, 0.72 * rad, rad, 0.72 * rad, 0.02 * rad], [bone, bone, bone, bone], () => ARM, 3, 10);
    };
    knob(E, W, 1.02 * U, w2); knob(W, tip[1], 0.78 * U, w2);
    const fingers = FINGER_LEN.map((_, i) => {
      const pts = [W, lerp(W, knuckle[i], 0.5), knuckle[i], add(lerp(knuckle[i], tip[i], 0.5), [0, -0.01 * FINGER_LEN[i] * U, 0]), tip[i]].map(m), a = n(`wf${i}a`), c = n(`wf${i}b`);
      tube(b, pts, [0.7 * U, 0.5 * U, 0.52 * U, 0.3 * U, 0.1 * U], [a, a, c, c], () => ARM, 5, 8);
      return chain(pts, [a, a, c, c]);
    });
    const torn = tears(look, sg);
    for (let i = 0; i < 3; i++) web(b, fingers[i], fingers[i + 1], i, (s) => 0.17 * Math.sin(Math.PI * s) + torn(i, s), sh);
    // down to the flank: from the last finger to the arm and on to the body behind it
    const hips = id('hips'), body = id('shoulders');
    web(b, fingers[3], chain([W, E, S, attach].map(m), [w2, w1, body], (f) => [[body, 1 - f], [hips, f]]), 3, (s) => 0.1 * Math.sin(Math.PI * s) + torn(3, s), sh);
    // the skin in front of the elbow, from the shoulder to the wrist
    web(b, chain([S, E, W].map(m), [w1, w2]), chain([S, lerp(S, W, 0.5), W].map(m), [w1, w2]), 4, () => 0, sh, 8, 20);
  }
  // skin between the spines of a kind whose spines are webbed, and between the cheek horns of a kind with a frill
  const rays = hard.filter((h) => h.kind === 'thorn');
  if (look.spines.webbed) for (let i = 0; i + 1 < rays.length; i++) {
    const a = rays[i], c = rays[i + 1];
    web(b, line(a.root, lerp(a.root, a.tip, 0.86), a.bone), line(c.root, lerp(c.root, c.tip, 0.86), c.bone), 5, (s) => 0.3 * Math.sin(Math.PI * s), (a.along + c.along) / 2, 6, 4);
  }
  if (look.horns.frill) for (const sg of [1, -1]) {
    const [lo, hi] = ['cheek', 'cheek2'].map((nm) => hard.filter((h) => h.name === nm && Math.sign(h.root[0]) === sg)[0]);
    const edge = (h: Hard): Edge => ({ at: (u) => { const x = u * (h.pts.length - 1) * 0.9, i = Math.min(h.pts.length - 2, Math.floor(x)); return { p: new THREE.Vector3(...lerp(h.pts[i], h.pts[i + 1], x - i)), w: [[id('skull'), 1]] }; } });
    web(b, edge(lo), edge(hi), 6, (s) => 0.25 * look.horns.frill * Math.sin(Math.PI * s), lo.along, 8, 10);
  }
  return b.part();
}

// ---------------------------------------------------------------- the paint's numbers on the skin
/** The body's `info` and `uv`: where each point lies round and along the spine at rest. */
function laidOut(r: Rig, m: SdfMesh): { info: Float32Array; uv: Float32Array } {
  const nv = m.position.length / 3, info = new Float32Array(nv * 4), uv = new Float32Array(nv * 2);
  // which stretch of the spine a bone's skin is measured on: its own neighbourhood for the spine's bones, the trunk beside it for a limb
  const win: [number, number][] = BONE_DEFS.map(([name]) => {
    const j = SPINE_NAMES.indexOf(name);
    if (j >= 0) return [Math.max(0, j - 3), Math.min(SPINE_NAMES.length - 1, j + 4)];
    if (name === 'jaw' || name.startsWith('eye')) return [J_SKULL - 3, J_SKULL + 1];
    return HIND.some((h) => name.startsWith(h)) ? [J_TAIL0 - 1, J_HIPS + 2] : [J_SHOULDERS - 1, J_SHOULDERS + 2];
  });
  const onSpine = BONE_DEFS.map(([name]) => SPINE_NAMES.includes(name) || name === 'jaw' || name.startsWith('eye'));
  const p = r.path;
  for (let v = 0; v < nv; v++) {
    const x = m.position[v * 3], y = m.position[v * 3 + 1], z = m.position[v * 3 + 2];
    let lead = 0, spineW = 0;
    for (let c = 0; c < 4; c++) {
      if (m.skinWeight[v * 4 + c] > m.skinWeight[v * 4 + lead]) lead = c;
      if (onSpine[m.skinIndex[v * 4 + c]]) spineW += m.skinWeight[v * 4 + c];
    }
    const [j0, j1] = win[m.skinIndex[v * 4 + lead]];
    let best = 1e9, bk = j0 * SUB, bf = 0;
    for (let k = j0 * SUB; k < j1 * SUB; k++) {
      const a = p[k].c, b = p[k + 1].c, ey = b[1] - a[1], ez = b[2] - a[2];
      const f = clamp01(((y - a[1]) * ey + (z - a[2]) * ez) / (ey * ey + ez * ez || 1)), d = Math.hypot(y - a[1] - ey * f, z - a[2] - ez * f);
      if (d < best) { best = d; bk = k; bf = f; }
    }
    const a = p[bk], b = p[bk + 1], s = mix(a.s, b.s, bf);
    const dy = y - mix(a.c[1], b.c[1], bf), dz = z - mix(a.c[2], b.c[2], bf), D = lerp(a.D, b.D, bf);
    const ang = Math.atan2(Math.abs(x), -(dy * D[1] + dz * D[2]));
    info[v * 4] = clamp01(1 - ang / bellyAngle(r, s)) * spineW;
    // the pigment's measures (the look round of 2026-12-02): the line of the spine, and how far up the back from the flank's middle
    info[v * 4 + 1] = smooth(Math.PI - 0.5, Math.PI - 0.14, ang) * spineW;
    info[v * 4 + 2] = smooth(1.45, 2.75, ang) * spineW;
    info[v * 4 + 3] = clamp01(s / r.total);
    uv[v * 2] = ang * (mix(a.ry, b.ry, bf) + mix(a.rx, b.rx, bf)) * 0.5;
    uv[v * 2 + 1] = s;
  }
  return { info, uv };
}

/** Builds a kind's three parts. `cell` is the skin's fineness (the look's for the game, coarser for tests). */
export function buildDragonSkin(look: DragonLook, cell = look.cell): Skin {
  if (look.horns.frill > 0 && !(look.horns.cheek > 0)) throw new Error(`dragon look ${look.kind}: a cheek frill (horns.frill) needs cheek horns (horns.cheek > 0) to hang between`);
  if (look.spines.webbed && look.spines.rows !== 1) throw new Error(`dragon look ${look.kind}: webbed spines need one row (spines.rows 1); with two the skin would stretch across the back`);
  const r = rig(look), prims = bodyPrims(r);
  const lo: V = [0, 1e9, 1e9], hi: V = [0, -1e9, -1e9];
  for (const p of prims) {
    hi[0] = Math.max(hi[0], Math.abs(p.c[0]) + p.br);
    for (const c of [1, 2]) { lo[c] = Math.min(lo[c], p.c[c] - p.br); hi[c] = Math.max(hi[c], p.c[c] + p.br); }
  }
  lo[0] = -hi[0];
  // the bones pull on the skin 0.3 units round their shapes: joints bend over a stretch of skin, never at a hinge
  const sk = skin(prims, [lo[0] - 0.05, lo[1] - 0.05, lo[2] - 0.05], [hi[0] + 0.05, hi[1] + 0.05, hi[2] + 0.05], cell, 0.3);
  const laid = laidOut(r, sk);
  const hard = hardOf(look), hb = new Buf();
  for (const h of hard) quill(hb, h);
  return { body: part(sk.position, sk.index, laid.info, sk.skinIndex, sk.skinWeight, laid.uv), wing: wingPart(r, hard), hard: hb.part() };
}
