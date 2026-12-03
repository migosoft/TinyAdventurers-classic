// The skin figures' neutral shader pieces in TSL (#377, moved here from the demon's nodes.ts and paintNoise.ts): the vertex skinning by
// bone matrices, the relief's normal and the flat face normal, the page-to-view colour curve (`shown`), and the paint's noise as shader
// functions. Nothing here carries a figure's look. The noise and `shown` keep the layout names they were made with (`demonHash3`,
// `demonShown` ...): renaming them would change every demon shader's text.
//
// The look spike's page works in linear light and shows a colour through a film curve (three's ACES) and the sRGB curve; the view shows a
// colour as it is. `shown` is that curve, so a spike's numbers stay as they are.
import { Fn, If, Loop, abs, attribute, cos, cross, dFdx, dFdy, dot, faceDirection, float, floor, fract, max, mix, normalize, pow, select, sign, sin, smoothstep, sqrt, step, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import { DoubleSide, MeshBasicNodeMaterial } from 'three/webgpu';
import { ACES } from '../film';
import { vertexOf, type LichUniforms } from '../lich/nodes';
import { keepOf, type FigureShared } from '../models/nodes';
import type { Sight } from '../sightNodes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
export type UniformArrayNode = ReturnType<typeof uniformArray>;

/** What a part's paint hands to the light: linear colours as the spike has them. `hx`, `hy`: the relief's steps to the next pixel. */
export interface Painted { albedo: N; emit: N; hx?: N; hy?: N; /** The colour of the light that comes through from behind. */ thin?: N; /** False where the part is cut away. */ keep?: N; /** 0..1: how much of an ice crystal the point is (it is drawn see-through). */ clear?: N; /** 0..1: how much of the ice's sheen the point shows. */ sheen?: N }

/** A function the shader holds once and calls (a plain `Fn` is pasted at every call). */
export const fn = (name: string, type: string, inputs: [string, string][], f: (a: N[]) => N): ((...a: N[]) => N) =>
  (Fn(f as never) as N).setLayout({ name, type, inputs: inputs.map(([n, t]) => ({ name: n, type: t })) });

/** GLSL's smoothstep, also with the edges the wrong way round (WGSL leaves that open). */
export const sstep = (a: number, b: number, x: N): N => (a < b ? smoothstep(a, b, x) : float(1).sub(smoothstep(b, a, x)));

export const hash3 = fn('demonHash3', 'vec3', [['p', 'vec3']], ([p]) =>
  fract(sin(vec3(dot(p, vec3(127.1, 311.7, 74.7)), dot(p, vec3(269.5, 183.3, 246.1)), dot(p, vec3(113.5, 271.9, 124.6)))).mul(43758.5453123)));
export const hash1 = fn('demonHash1', 'float', [['p', 'vec3']], ([p]) => fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))).mul(43758.5453)));
export const vnoise = fn('demonVnoise', 'float', [['p', 'vec3']], ([p]) => {
  const i: N = floor(p).toVar(), f0: N = fract(p), f: N = f0.mul(f0).mul(f0.mul(-2).add(3)).toVar();
  const h = (x: number, y: number, z: number): N => hash1(i.add(vec3(x, y, z)));
  return mix(mix(mix(h(0, 0, 0), h(1, 0, 0), f.x), mix(h(0, 1, 0), h(1, 1, 0), f.x), f.y), mix(mix(h(0, 0, 1), h(1, 0, 1), f.x), mix(h(0, 1, 1), h(1, 1, 1), f.x), f.y), f.z);
});
export const fbm = fn('demonFbm', 'float', [['p', 'vec3']], ([p]) =>
  vnoise(p).mul(0.5).add(vnoise(p.mul(2.03).add(3.1)).mul(0.25)).add(vnoise(p.mul(4.01).add(7.7)).mul(0.125)).add(vnoise(p.mul(8.1).add(1.3)).mul(0.0625)));
/**
 * Cells whose seeds sit in staggered rows (as laid scales); `jit` 1 scatters them freely, less keeps the rows.
 * x: how far from the nearest groove, y: a random number of the cell, z: the cell's tilt at the point (the spike reads its cell vector
 * and cell id from globals only for that: dot(cellR, hash3(cellId + 5) - 0.5)).
 */
export const voro = fn('demonVoro', 'vec3', [['x', 'vec3'], ['jit', 'float']], ([x, jit]) => {
  const n: N = floor(x).toVar(), f: N = fract(x).toVar();
  const d1: N = float(8).toVar(), d2: N = float(8).toVar(), cr: N = vec3(0).toVar(), ci: N = vec3(0).toVar();
  const loop = (name: string, start: number, body: (i: N) => void): void => { (Loop as N)({ start, end: 1, type: 'int', condition: '<=', name }, (v: N) => body(v[name])); };
  loop('vk', -1, (k) => loop('vj', -1, (j) => loop('vi', -2, (i) => {
    const g: N = vec3(float(i), float(j), float(k)).toVar(), c: N = n.add(g).toVar();
    const o: N = hash3(c).sub(0.5).mul(jit).add(0.5).toVar();
    // GLSL's mod(c.y, 2.), which is never below 0
    o.x.addAssign(c.y.sub(floor(c.y.mul(0.5)).mul(2)).mul(0.5));
    const r: N = g.add(o).sub(f).toVar(), d: N = dot(r, r).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); cr.assign(r); ci.assign(c); }).ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  })));
  return vec3(sqrt(d2).sub(sqrt(d1)), hash1(ci), dot(cr, hash3(ci.add(5)).sub(0.5)));
});

/** The normal bent by a relief whose height steps by `hx`, `hy` to the next pixel right and up (the spike's `bumped`, in the world's frame). Call at the top level: it takes screen derivatives. */
export function bumped(n: N, P: N, hx: N, hy: N): N {
  const sx: N = dFdx(P).toVar(), sy: N = dFdy(P).toVar();
  const r1: N = cross(sy, n), r2: N = cross(n, sx), det: N = dot(sx, r1).mul(faceDirection).toVar();
  const o: N = abs(det).mul(n).sub(sign(det).mul(hx.mul(r1).add(hy.mul(r2)))).toVar();
  return select(dot(o, o).greaterThan(1e-20), normalize(o), n);
}

/** The flat normal of the triangle under the pixel, on the side `side` points to (the spike's `flatShading`). Call at the top level. */
export function faceNormal(P: N, side: N): N {
  const n: N = normalize(cross(dFdx(P) as N, dFdy(P) as N)).toVar();
  return select(dot(n, side).lessThan(0), n.negate(), n);
}

// ---------------------------------------------------------------- how the spike's page shows a colour
const cols = (m: readonly (readonly number[])[], v: N): N => vec3(m[0][0], m[0][1], m[0][2]).mul(v.x).add(vec3(m[1][0], m[1][1], m[1][2]).mul(v.y)).add(vec3(m[2][0], m[2][1], m[2][2]).mul(v.z));
// three's ACESFilmicToneMapping (film.ts: its two matrices, here by columns, exposure 1) and the sRGB curve
const byColumns = (m: readonly (readonly number[])[]): number[][] => [0, 1, 2].map((i) => [m[0][i], m[1][i], m[2][i]]);
const ACES_IN = byColumns(ACES.toAces), ACES_OUT = byColumns(ACES.fromAces);
export const shown = fn('demonShown', 'vec3', [['c', 'vec3']], ([c]) => {
  const v: N = cols(ACES_IN, max(c, 0).div(0.6)).toVar();
  const fit: N = v.mul(v.add(0.0245786)).sub(0.000090537).div(v.mul(v.mul(0.983729).add(0.432951)).add(0.238081));
  const o: N = cols(ACES_OUT, fit).clamp(0, 1).toVar();
  return mix(o.mul(12.92), pow(o, vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, o));
});

/**
 * The skin's point and normal in the model frame: each vertex hangs on four bones (`skinIndex`, `skinWeight`), each bone's matrix takes a
 * rest point to the model frame. `rest` is the vertex's own point in the bind pose; `turn` takes a step in the bind pose along.
 */
export function skinned(bones: UniformArrayNode): { P: N; N: N; rest: N; turn(v: N): N } {
  const rest: N = attribute('position', 'vec3'), normal: N = attribute('normal', 'vec3');
  const index: N = attribute('skinIndex', 'uvec4'), raw: N = attribute('skinWeight', 'vec4');
  // the file stores the weights as bytes, so they sum to a little off 1: divide by their sum
  const weight: N = raw.div(raw.x.add(raw.y).add(raw.z).add(raw.w).max(1e-6));
  const by = (v4: N): N => (['x', 'y', 'z', 'w'] as const).reduce((sum: N, k) => sum.add((bones.element(index[k]) as N).mul(v4).xyz.mul(weight[k])), vec3(0));
  return { P: by(vec4(rest, 1)), N: by(vec4(normal, 0)), rest, turn: (v) => by(vec4(v, 0)) };
}

// ---------------------------------------------------------------- a painted figure's small tools (#486): no look of their own
/** A hex colour as three floats. */
export const rgbOf = (hex: number): [number, number, number] => [(hex >> 16) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];
export const sq = (x: N): N => x.mul(x);
export const one = (x: N): N => float(1).sub(x);
/** 1 where `d` is under `w`, 0 over it, the edge one pixel (`px`) wide. */
export const under = (d: N, w: N | number, px: N): N => one(smoothstep(px.mul(-0.5), px.mul(0.5).add(1e-5), d.sub(w)));
/** How much of a pattern of the wavelength `lam` a pixel of the width `px` still shows. */
export const seen = (lam: number, px: N): N => one(smoothstep(lam * 0.3, lam * 0.8, px));

/** A vine's own numbers: the stem's half width, where a leaf sits in its bend (a share of the swing), its length (a share of the swing's length), its width (a share of the swing), its tilt (rad), the midrib's half width. */
export interface VineLook { stem: number; leafIn: number; leafLen: number; leafWide: number; tilt: number; rib: number }
/**
 * A vine along a band as a shader function of the name `name`, with a figure's own numbers `W`: `ph` the phase along it (a bend every
 * pi), `c` the place across it, `amp` how far it swings, `lam` a full swing's length, `px` a pixel's width. x: how much of stem or
 * leaf the point is, y: of a leaf's midrib.
 */
export const vineOf = (name: string, W: VineLook): ((...a: N[]) => N) => fn(name, 'vec2', [['ph', 'float'], ['c', 'float'], ['amp', 'float'], ['lam', 'float'], ['px', 'float']], ([ph, c, amp, lam, px]) => {
  const s: N = sin(ph).toVar(), slope: N = amp.mul(2 * Math.PI).div(lam).mul(cos(ph));
  const stem: N = under(abs(c.sub(amp.mul(s))).div(sqrt(sq(slope).add(1))), W.stem, px);
  // a leaf in every bend, on the bend's inner side, leaning along the vine
  const k: N = ph.div(Math.PI).sub(0.5).toVar(), along: N = k.sub(floor(k.add(0.5))).mul(lam).mul(0.5).toVar();
  const across: N = c.mul(sign(s)).add(amp.mul(W.leafIn)).toVar();
  const ct = Math.cos(W.tilt), st = Math.sin(W.tilt);
  const la: N = along.mul(ct).add(across.mul(st)).toVar(), lb: N = abs(across.mul(ct).sub(along.mul(st))).toVar();
  const half: N = lam.mul(W.leafLen).toVar(), wide: N = max(one(sq(la.div(half))), 0).mul(amp).mul(W.leafWide);
  const leaf: N = under(lb, wide, px).mul(step(abs(la), half)).toVar();
  return vec2(max(stem, leaf), under(lb, W.rib, px).mul(leaf));
});

// ---------------------------------------------------------------- the sun's pass (#486)
/**
 * A skinned owner's material for the sun's pass: the figure's own vertex stage (its bone matrices and uniforms), depth only, both sides,
 * as `figureMaterials`' `sun` is. A figure the hero cannot see casts no shadow (the stipple by sight) and a faint one casts none (alpha under 0.5).
 */
export function sunSkinMaterial(o: { shared: FigureShared; sight: Sight; u: LichUniforms; bones: UniformArrayNode }): MeshBasicNodeMaterial {
  const m = new MeshBasicNodeMaterial();
  const p = vertexOf(o.shared, o.u as never, m, false, skinned(o.bones));
  m.colorNode = vec4(0, 0, 0, select(keepOf(p, o.sight, { bySight: false }), float(1), float(0)));
  m.colorWrite = false;
  m.alphaTest = 0.5;
  m.side = DoubleSide;
  return m;
}
