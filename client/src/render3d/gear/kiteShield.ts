// The code version of the Paladin's kite shield in #514's comparison (the Blender version is client/assets-src/paladin/kite-shield.blend).
// Frame, as the Blender one: origin at the forearm strap, the face to +z, the long axis along y (round top +y, the point -y), 0.81 from top
// to point, 0.458 wide with the rim. The tags are the spike's (`SPIKE_TAG` in paladin/spikeTags.ts; gear/ imports skin/ only, so they are
// written out here).
//
// Built of sheets (skin/plates.ts): the board (ivory face, dark back), curved across; the steel rim, a channel swept round the board's
// edge as a piece of its own, with rivets; on the back two leather straps riveted at their ends: the wide one the forearm goes through
// (at the origin), the narrow one the hand grips (toward -x: the left arm bent across the body; a guess until the Paladin holds it).
import type { SkinPart } from '../skin/mesh';
import { Plates, steps } from '../skin/plates';
import { norm, type V } from '../skin/sdf';

const STEEL = 0, DARK = 1, RIVET = 2, LEATHER = 3, IVORY = 4, STEP = 0.18;
/** The outline: top, point, half width (without the rim's overhang); the round top's centre; how far the edges lie behind the middle; the face's z in the middle; the board's thickness. */
const TOP = 0.416, TIP = -0.41, W = 0.225, Y0 = TOP - W, DROP = 0.036, FACE = 0.018, BOARD = 0.012;
const curve = (x: number) => -DROP * (x / W) ** 2;

/** The outline as a closed row of [x, y] points: from the top down the +x side to the point and up the -x side. */
function outline(arc: number, side: number): [number, number][] {
  const half: [number, number][] = [];
  for (let i = 0; i <= arc; i++) half.push([W * Math.sin((i / arc) * Math.PI / 2), Y0 + W * Math.cos((i / arc) * Math.PI / 2)]);
  // the sides run to a blunt point: a small round (radius R) where they would meet
  const R = 0.014, slope = Math.atan((W * 1.5) / (Y0 - TIP)), cy = TIP + R / Math.sin(slope), end = 1 - (cy - R * Math.sin(slope) - TIP) / (Y0 - TIP);
  for (let i = 1; i <= side; i++) { const s = (i / side) * end; half.push([W * (1 - s ** 1.5), Y0 - s * (Y0 - TIP)]); }
  for (let i = 1; i <= 3; i++) { const a = slope + ((Math.PI / 2 - slope) * i) / 3; half.push([i === 3 ? 0 : R * Math.cos(a), cy - R * Math.sin(a)]); }
  return [...half, ...half.slice(1, -1).reverse().map(([x, y]): [number, number] => [-x, y])];
}
/** The outline moved `d` inward (outward if negative), the corners mitred. */
function inset(o: [number, number][], d: number): [number, number][] {
  const n = o.length, right = (a: number[], b: number[]) => { const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[1] - a[1]) / l, -(b[0] - a[0]) / l]; };
  return o.map((p, i) => {
    const n1 = right(o[(i + n - 1) % n], p), n2 = right(p, o[(i + 1) % n]), l = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]), m = [(n1[0] + n2[0]) / l, (n1[1] + n2[1]) / l];
    const k = d / Math.max(0.45, m[0] * n1[0] + m[1] * n1[1]);
    return [p[0] + m[0] * k, p[1] + m[1] * k];
  });
}

/** The rim's section: [how far inside the outline, z from the board's face], from its lip on the face round the edge to its lip on the back. */
const RIM: [number, number][] = [[0.024, 0.0035], [0.02, 0.006], [0.008, 0.0065], [0.001, 0.004], [-0.003, -0.002], [-0.004, -0.006], [-0.003, -0.012], [0.001, -0.016], [0.01, -0.0165], [0.016, -0.0155]];

/** `cell`: the fineness (builder units; the game's is 0.006, a smaller cell gives more grid lines); `bone`: the bone number every point hangs on. */
export function buildKiteShield(cell = 0.006, bone = 0): SkinPart {
  const P = new Plates(), q = 0.006 / cell, n = (x: number) => Math.max(2, Math.round(x * q));
  const O = outline(n(14), n(22)), ix = O.map((_, i) => i);

  // the board: rings from its edge (under the rim) in to a spine on the middle line
  const edge = inset(O, 0.003);
  const board = (i: number, v: number): V => {
    const [ex, ey] = edge[i], k = 1 - (1 - v) ** 1.6, x = ex * (1 - k), y = ey + (Math.min(Y0, Math.max(TIP + 0.19, ey)) - ey) * k;
    return [x, y, FACE + curve(x)];
  };
  P.sheet({ f: board, us: ix, vs: steps(0, 1, n(7)), wrap: true, thick: BOARD, seam: true, flip: true, tag: IVORY, backTag: DARK, edgeTag: DARK });

  // the rim: its section swept round the outline
  const rings = RIM.map(([d]) => inset(O, d));
  const rim = (i: number, v: number): V => { const [x, y] = rings[v][i]; return [x, y, FACE + curve(x) + RIM[v][1]]; };
  P.sheet({ f: rim, us: ix, vs: RIM.map((_, v) => v), wrap: true, thick: 0.003, noBack: true, tag: STEEL });
  const studs = inset(O, 0.013);
  for (let i = 2; i < O.length; i += 4) { const [x, y] = studs[i]; P.stud([x, y, FACE + curve(x) + 0.006], norm([(2 * DROP * x) / (W * W), 0, 1]), 0.0055, 0.0035, RIVET); }

  // the straps on the back: a band from y0 down to y1 at the x `xc`, flat where it is riveted, arched off the board between
  const strap = (xc: number, half: number, y0: number, y1: number, arch: number) => {
    const f = (u: number, s: number): V => {
      const x = xc + u * half, lift = 0.0045 + (s > 0.14 && s < 0.86 ? arch * Math.sin((Math.PI * (s - 0.14)) / 0.72) ** 0.7 : 0);
      return [x, y0 + (y1 - y0) * s, FACE - BOARD + curve(x) - lift];
    };
    P.sheet({ f, us: [-1, -0.8, 0, 0.8, 1], vs: [0, 0.07, 0.14, ...steps(0.17, 0.83, n(10)), 0.86, 0.93, 1], thick: 0.004, tag: LEATHER });
    for (const s of [0.07, 0.93]) for (const u of [-0.5, 0.5]) { const c = f(u, s); P.stud(c, [0, 0, -1], 0.0045, 0.003, RIVET); }
  };
  strap(0, 0.022, 0.085, -0.085, 0.021);
  strap(-0.14, 0.013, 0.055, -0.055, 0.02);
  return P.part(bone, STEP);
}
