// The shared gear's paint in TSL (#486): wood with its grain and a carved vine, dark horn tips, a wrapped grip, the pale string with its
// serving, steel with a lit ridge and edge, brass, leather with its grain, a sewn seam and a tooled vine, pale feathers with their barbs.
// Painted from each point's `info` and uv (shapes.ts): the parts share one frame's origin, so the place on the resting part says nothing.
//
// Cheap by the figures' rule: one `vnoise`, one `fbm`, the vine once, no branch (masks multiply), no screen derivative: the holder's
// material takes them at its top level and hands in `px`, the width of a pixel in builder units. A pattern finer than a pixel fades to
// its mean, so a thin weapon does not flicker at game size.
//
// Every colour is the one the view shows in full light (sRGB, as hex), as the holders' paint has them, so gear and holder match under
// one light. Neighbouring materials differ in brightness, not only in hue (paint.test.ts).
import { fract, max, mix, sin, smoothstep, step, vec3 } from 'three/tsl';
import { fbm, one, rgbOf, seen, vineOf, vnoise } from '../skin/nodes';
import { GEAR_BUILD, GEAR_MAT } from './shapes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Mat = keyof typeof GEAR_MAT;

/** Every number of the gear's paint. Lengths in builder units (10 game px). */
export const GEAR_PAINT = {
  /** A material's colour, and the colours laid on it. */
  colour: {
    wood: 0x8d5a2b, yew: 0xc19a5b, wrap: 0x3a2313, band: 0xa9814f, horn: 0x2a2019, string: 0xe8dfc4, steel: 0xc3ccd3, leather: 0x5c3a20, feather: 0xe9e3d2, brass: 0xa98a48, shaft: 0xb48f5c,
    carve: 0xe6cc94, tool: 0xcaa46a, stitch: 0xdcc898, serving: 0x77603c, steelShade: 0x8590a0, steelLight: 0xf2f5f7, quill: 0xa59c88, inside: 0x150e09,
  },
  /** The least a carved or tooled vine's relative luminance lies above its wood's or leather's. */
  vineGap: 0.25,
  /** The streaks along a part (grain, drawn steel): their count per unit across and along, and how much each material shows them. */
  streak: [150, 9], streaks: { wood: 0.3, yew: 0.24, wrap: 0.08, band: 0.12, horn: 0.3, string: 0, steel: 0.07, leather: 0.06, feather: 0.06, brass: 0.12, shaft: 0.18 },
  /** Leather (the wrap and the band too): the grain's size per unit, how much it mottles the colour, how far it stands out. */
  grain: 44, mottle: 0.3, grainDepth: 0.0008,
  /** The grip's wrap: a winding's pitch, its slope across, how dark its grooves are, how deep. */
  wrap: { pitch: 0.0085, slope: 0.6, dark: 0.2, depth: 0.0007 },
  /** The string's twist (pitch, slope, how much it shows). */
  twist: [0.009, 2.5, 0.14],
  /** The vine: the stem's half width, a leaf's place in its bend, length, width (shares of the swing), tilt, its midrib, how dark that is, how deep the vine is cut (wood) or stands out (leather). */
  vine: { stem: 0.0015, leafIn: 0.3, leafLen: 0.21, leafWide: 0.6, tilt: 0.5, rib: 0.0006, ribDark: 0.35, depth: 0.0009 },
  /** Its swing and a swing's length: carved into a limb's edge face, tooled on a leather panel. */
  carved: { amp: 0.0042, lam: 0.044 }, tooled: { amp: 0.0085, lam: 0.07 },
  /** The seam: a stitch's length and the share of it that is thread. */
  stitch: 0.011, thread: 0.6,
  /** Steel across a blade (0 its ridge or spine, 1 its edge): the lit ridge's width, the shaded flat between, where the ground edge begins. */
  steel: { ridge: 0.1, flat: [0.12, 0.5], edge: [0.8, 0.93], ridgeLight: 0.7, shade: 0.75 },
  /** A feather: the barbs' pitch and slope, how much they show, where the quill's shade ends (a share of the vane's height). */
  feather: { barb: 0.0045, slope: 1.4, show: 0.06, quill: 0.3 },
  /** How the paint reads `info.y` and `info.w` (shapes.ts): from where the string is serving, a surface is carved or tooled, the seam's band about a half (in from, in to, out from, out to), the dark inside. */
  marks: { serving: [0.3, 0.7], vine: [0.6, 0.9], seam: [0.36, 0.44, 0.56, 0.64], inside: [0.2, 0.8] },
  /** How much of a wet holder's darkening a material takes: wood, cord, leather and feathers all of it, steel, brass and horn none. */
  wet: { wood: 1, yew: 1, wrap: 1, band: 1, horn: 0, string: 1, steel: 0, leather: 1, feather: 1, brass: 0, shaft: 1 },
} as const;
/** The materials in the order of their numbers: `by` steps through them. */
const G = GEAR_PAINT, MK = G.marks, MATS = (Object.keys(GEAR_MAT) as Mat[]).sort((a, b) => GEAR_MAT[a] - GEAR_MAT[b]);
const TAU = 2 * Math.PI;

export { rgbOf };
const col = (k: keyof typeof G.colour): N => vec3(...rgbOf(G.colour[k]));

/** What the gear's paint hands to a holder's material: the colour in full light, the relief's height (builder units), how much of a wet holder's darkening the point takes (0 to 1; absent: all of it). */
export interface GearPainted { albedo: N; h: N; wet?: N }

/** The gear's vine (`vineOf` of ../skin/nodes with `GEAR_PAINT.vine`): x how much of stem or leaf the point is, y of a leaf's midrib. */
const vine = vineOf('gearVine', G.vine);

/** The gear's paint. `info` and `st` (the uv: across, along) as shapes.ts gives them; `px`: a pixel's width in builder units. */
export function paintGear(info: N, st: N, px: N): GearPainted {
  const tag: N = info.x.div(GEAR_BUILD.tag).toVar(), aux: N = info.y, u: N = st.x, v: N = st.y;
  const is = (k: Mat): N => step(GEAR_MAT[k] - 0.5, tag).mul(step(tag, GEAR_MAT[k] + 0.5));
  /** A value per material. */
  const by = (of: (k: Mat) => N | number): N => MATS.slice(1).reduce((m: N, k) => mix(m, of(k), step(GEAR_MAT[k] - 0.5, tag)), of(MATS[0]));
  const wood: N = is('wood').toVar(), leather: N = is('leather').toVar(), steel: N = is('steel').toVar(), cord: N = is('string').toVar(), feather: N = is('feather').toVar();
  const hide: N = max(leather, max(is('wrap'), is('band'))).toVar();

  // streaks along the part: wood's grain, drawn steel, a feather's sheen
  const streak: N = vnoise(vec3(u.mul(G.streak[0]), v.mul(G.streak[1]), tag.mul(7.3))).sub(0.5).mul(seen(1 / G.streak[0], px));
  let alb: N = by((k) => col(k)).mul(streak.mul(by((k) => G.streaks[k])).add(1));
  // leather's grain
  const g: N = fbm(vec3(u, v, tag).mul(G.grain)).sub(0.5).mul(hide).toVar();
  alb = alb.mul(g.mul(G.mottle).add(1));

  // the grip's wrap: windings with dark grooves between
  const K = G.wrap, wind: N = sin(v.add(u.mul(K.slope)).mul(TAU / K.pitch)).mul(is('wrap')).mul(seen(K.pitch, px)).toVar();
  alb = alb.mul(wind.mul(K.dark).add(1));
  // the string: its twist; the serving's darker thread
  const twist: N = sin(v.add(u.mul(G.twist[1])).mul(TAU / G.twist[0])).mul(seen(G.twist[0], px));
  alb = mix(alb, mix(alb, col('serving'), smoothstep(MK.serving[0], MK.serving[1], aux)).mul(twist.mul(G.twist[2]).add(1)), cord);

  // steel across the blade: a lit ridge, a shaded flat, the bright ground edge
  const S = G.steel, flat: N = smoothstep(S.flat[0], S.flat[1], aux).mul(one(smoothstep(S.edge[0], S.edge[1], aux)));
  let metal: N = mix(alb, col('steelShade'), flat.mul(S.shade));
  metal = mix(metal, col('steelLight'), max(smoothstep(S.edge[0], S.edge[1], aux), one(smoothstep(S.ridge * 0.3, S.ridge, aux)).mul(S.ridgeLight)));
  alb = mix(alb, metal, steel);

  // a feather: darker at the quill, fine barbs slanting back
  const F = G.feather, barb: N = sin(v.sub(u.mul(F.slope)).mul(TAU / F.barb)).mul(seen(F.barb, px));
  alb = mix(alb, mix(col('quill'), alb, smoothstep(0, F.quill, aux)).mul(barb.mul(F.show).add(1)), feather);

  // the vine: carved into the bow's limbs, tooled on a leather panel; lighter than its ground
  const on: N = smoothstep(MK.vine[0], MK.vine[1], aux).mul(max(wood, leather)).toVar();
  const amp: N = mix(G.carved.amp, G.tooled.amp, leather), lam: N = mix(G.carved.lam, G.tooled.lam, leather).toVar();
  const vn: N = vine(v.mul(TAU).div(lam), u, amp, lam, px).toVar(), m: N = vn.x.mul(on).toVar();
  alb = mix(alb, mix(col('carve'), col('tool'), leather).mul(one(vn.y.mul(G.vine.ribDark))), m);
  // the seam: a row of light stitches where the leather's mark passes a half
  const seam: N = smoothstep(MK.seam[0], MK.seam[1], aux).mul(one(smoothstep(MK.seam[2], MK.seam[3], aux))).mul(leather);
  alb = mix(alb, col('stitch'), seam.mul(step(fract(u.add(v).div(G.stitch)), G.thread)).mul(seen(G.stitch, px)));

  // a dark inside (the quiver's mouth)
  alb = mix(col('inside'), alb, smoothstep(MK.inside[0], MK.inside[1], info.w));
  // the relief: the leather's grain, the windings, the vine cut into wood and raised on leather
  const h: N = g.mul(G.grainDepth).mul(seen(1 / G.grain, px)).add(wind.mul(K.depth)).add(m.mul(G.vine.depth).mul(leather.mul(2).sub(1)));
  return { albedo: alb, h, wet: by((k) => G.wet[k]) };
}
