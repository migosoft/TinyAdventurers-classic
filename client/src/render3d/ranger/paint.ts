// The Elven Ranger's paint in TSL (#486): flesh with a face, blond hair in strands, the tunic's weave and lacing, the cowl with its leaf
// brooch, leather with a light vine pattern on its ornament surfaces, the cape with a vine along its edges. Painted from each point's
// place on the resting body and its `info` (body.ts), so the paint sticks to the skin when the bones move.
//
// Cheap by rule: at most one `fbm` and no `voro` per fragment, no branch (masks multiply), no screen derivative: nodes.ts takes them
// at its top level and hands in `px`, the width of a pixel in builder units. A pattern finer than a pixel fades to its mean (`seen`,
// `under`), so the figure does not flicker at game size.
//
// Every colour is the one the view shows in full light (sRGB, as hex); every number of the look is in `RANGER_PAINT`. Neighbouring
// materials differ in brightness, not only in hue, and the vines are brighter than every leather by `RANGER_PAINT.vineGap`.
import { abs, atan, clamp, dot, exp, float, fract, length, max, min, mix, pow, sign, sin, smoothstep, sqrt, step, vec2, vec3 } from 'three/tsl';
import { fbm, one, rgbOf, seen, sq, sstep, under, vineOf, vnoise } from '../skin/nodes';
import { ARM_OUT, ARM_WAY, FACE, RANGER_BUILD, RANGER_PROPS, SHOULDER } from './body';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type V = readonly number[];

/** `BuiltDrawn.paint`, 4 floats: the clock (s), the shimmer's level (0 none to 1), how far a cast is (0 to 1), how wet (0 to 1). */
export const PAINT_OF = { clock: 0, shimmer: 1, cast: 2, wet: 3 } as const;

/** Every number of the Ranger's paint. Lengths in builder units (10 game px). */
export const RANGER_PAINT = {
  colour: {
    skin: 0xd6a886, skinWarm: 0xc98a72, lip: 0xb27a68, mouth: 0x57302a, brow: 0x4f3a22, mark: 0x2b2622, scar: 0xa9705f,
    eyeWhite: 0xe9e5dc, eyeShade: 0x9a948c, iris: 0x2f9a5a, irisRim: 0x1b2a20, pupil: 0x0a0a0a, lid: 0x2a1a12, eyeFar: 0x33241c,
    // round 3 (the user's reference, 2026-12-03): dark forest greens and dark browns, the ornaments in an earth tone
    // (round 2: trousers 0x1e1b21, tunic 0x355635, cowl 0x14241a, trim 0x8fa870, jerkin 0x4c3422, bracer 0x573a22, belt 0x2a1a0e, boot 0x3c2819, vine 0x9cc474, cape 0x24402b)
    trousers: 0x221a15, sleeve: 0x1f3324, glove: 0x2e1f14, metal: 0xb39a62, metalDark: 0x5c4c2c,
    hair: 0xf3dd92, hairDark: 0xb08c3c, hairSheen: 0xfff3c4,
    tunic: 0x2c4a30, cowl: 0x101c15, trim: 0xa69c68, lace: 0xd8c9a0, eyelet: 0x22180f, leaf: 0xa8cf6a, leafVein: 0x4f7a36,
    jerkin: 0x41291a, bracer: 0x4a3020, belt: 0x24160c, boot: 0x342118, sole: 0x24170e, thread: 0xcdb98c, vine: 0xb8a372,
    cape: 0x1e3625, capeLining: 0x141f18,
    hull: 0x14100c,
  },
  /** The least the vine's relative luminance lies above every leather's (the pattern reads without hue). */
  vineGap: 0.25,
  /** Darker paint in a crease (`info.w`): the factor in its depth; and how much darker a wet Ranger's hair, cloth and leather are. */
  crease: 0.55, wet: 0.62,
  /** Between which values of `info.w` a crease's paint darkens. */
  creaseAt: [0.3, 0.95],
  /** The trousers' weave: a thread's width, how much it shows. */
  trousers: { weave: 0.006, show: 0.12 },
  face: {
    /** The face's side of the head: from z (soft, from and to), over y. */
    front: [0.03, 0.05, 1.57],
    /** Soft balls (centre, radii) on the half face: the blush on the cheek and on the nose's tip; the shade under the cheekbone, in the eye socket (centre off the eye's), beside the nose. */
    blushAt: [[0.04, 1.652, 0.06], [0.02, 0.014, 0.03]], tipAt: [[0, 1.655, 0.1], [0.012, 0.01, 0.014]],
    cheekAt: [[0.04, 1.642, 0.045], [0.02, 0.013, 0.03]], socketAt: [[0, 0.002, 0], [0.02, 0.012, 0.03]], noseAt: [[0.012, 1.68, 0.088], [0.006, 0.02, 0.02]],
    /** The ears' warmth: from and to (x), over y. The hands': from and to (`info.z`). The shade under the jaw: y from and to, z from and to, within x. */
    earAt: [0.075, 0.13, 1.6], handAt: [0.76, 0.95], jawAt: [1.605, 1.57, 0.03, 0.06, 0.075],
    /** The eye's fine lines: where the lid's shade on the white begins, the iris' rim (a share of its radius), how far the lash line runs past the corner, the wing's start (a share of the lid's height) and its tip's half width, the lower lid and the crease (half width, how much they show). */
    shadeFrom: -0.001, rimFrom: 0.55, lashPast: 1.02, wingFrom: 0.12, wingTip: 0.0002, lowLid: [0.0004, 0.3], creaseLine: [0.0005, 0.35],
    /** The mouth's ends (shares of its half width, soft), the upper lip's bow (width, depth as a share), the lower lip's roundness and how much of its colour shows; how far the far mark lies over the eye. */
    mouthEnd: [0.92, 1.05], bow: [0.003, 0.25], lowRound: 0.7, lowTone: 0.8, markUp: 0.003,
    /** The eyes: rad they slant (the outer corner up), half width, the lids' heights over and under the middle. */
    slant: 0.05, eyeW: 0.0135, lidUp: 0.0052, lidLow: 0.0036,
    /** The iris: its middle in the eye, its radius, the pupil's; the catch light: off the iris' middle, its radius. */
    iris: [-0.0008, 0.0004], irisR: 0.0046, pupilR: 0.0018, glint: [0.0014, 0.0017], glintR: 0.0009,
    /** The lash line's width, how far it flicks past the corner (shares of the half width, then up), the lid's crease over the eye. */
    lash: 0.0013, wing: [0.86, 1.12, 0.0008], creaseUp: 0.0034,
    /** The brows on the half face (x, y): from, to; half widths at the two ends. */
    // (the user, 2026-12-03, second look: eyes and brows in a straighter line, more human; before: the brow to [0.045, 1.7125], slant 0.2, wing [0.86, 1.34, 0.0026])
    brow: [[0.012, 1.7052], [0.052, 1.7056]], browW: [0.0028, 0.001],
    /** The markings: how much they show (0: none); the flame's strokes on the half face (from, to, half widths at the two ends); the scars' strokes and half width. */
    // (the user, 2026-12-03, second look: no markings; 0.8 shows them)
    marks: 0, flame: [[[0.034, 1.664], [0.05, 1.69], 0.0045, 0.0006], [[0.04, 1.662], [0.058, 1.676], 0.003, 0.0005], [[0.03, 1.668], [0.036, 1.684], 0.0025, 0.0005]],
    scars: [[[0.03, 1.654], [0.047, 1.641]], [[0.034, 1.664], [0.051, 1.651]]], scarW: 0.0008,
    /** The mouth: half width, how far its corners lie over its middle, the line's half width, the lips' heights (upper, lower), how much of the lip colour shows. */
    mouthW: 0.0135, mouthUp: 0.0011, mouthLine: 0.001, lip: [0.004, 0.0052], lipTone: 0.5,
    /** Shading: under the cheekbones, the eye sockets, beside the nose, under the jaw; the warmth of cheeks, ears and hands. */
    cheek: 0.3, socket: 0.22, nose: 0.12, jaw: 0.25, blush: 0.35, ear: 0.55, hand: 0.4,
    /** From afar (a pixel between these widths) each eye is one dark mark of these half sizes, this dark. */
    far: [0.003, 0.007], mark: [0.015, 0.009], markDark: 0.85,
  },
  hair: {
    /**
     * The axis the hair is swept round (y, z; it runs left to right, under the hair, so no strand circles a point one sees), the
     * height under which it hangs straight, the width of the middle strip where the two sides' strands run side by side, and a
     * length longer than any strand's distance from the axis.
     */
    axis: [1.6, 0.05], nape: 1.66, part: 0.03, far: 0.3,
    /** Strands per unit across: fine, middle; how long a streak is (per unit of `info.z`); the locks' count per unit and how much the middle strands bend them. */
    // (second look: less sleek; before: wave 5, show [0.9, 0.7, 0.3], sheenLevel 0.3)
    fine: 260, mid: 85, streak: 5, lock: 260, wave: 11,
    /** How much each of the three shows in the colour, and stands out of the hair. */
    show: [0.9, 0.9, 0.5], depth: [0.0004, 0.0008, 0.0009],
    /** The two bands of sheen (their place along the hair, their width), and how bright; the dark line at the hairline. */
    sheen: [[0.13, 0.07], [0.62, 0.1]], sheenLevel: 0.12, root: 0.02, rootDark: 0.75,
    /** The middle strands' streak length as a share of the fine ones', how much the locks lean along the hair, between which strand values the colour runs from dark to light, and from which the sheen shows. */
    midStreak: 0.6, lean: 3, tone: [0.15, 0.85], sheenOn: [0.35, 0.8],
  },
  cloth: {
    /** Threads round the body and down the tunic (per uv unit); how much the weave shows; how high a thread stands. */
    threads: [220, 160], weave: 0.08, depth: 0.0003,
    /** How much darker a valley of the skirt's folds is (the folds are body.ts'); the cowl's painted folds. */
    fold: 0.2, cowlFold: 0.16,
    /** The cowl's painted folds: how many round the body, the count and depth of the wave that bends them, their slant per height. */
    cowlFolds: [7, 3, 1.3, 25],
    /** The hem's trim (v): from, to; its vine's swing and count round the hem, the hem's radius, the two lines' half width. */
    hem: [0.9, 0.985], hemAmp: 0.011, hemN: 16, hemR: 0.2, hemLine: 0.0012,
    /** The lacing (its heights are body.ts'): the cords' half spread, their half width, one crossing's height, how far it is painted over the top, the eyelets' radius and how far they lie outside the cords. */
    // `lace`: how much of the lacing shows (round 3: none, the crossed straps lie there)
    lace: 0, laceW: 0.0095, cord: 0.0019, cross: 0.05, lacePad: 0.005, eyelet: 0.0028, eyeletOut: 0.001,
    /** The cords' lean (their width's share across), the dark gap between the raised edges (half width, how dark), how high a cord stands. */
    cordLean: 0.8, gap: [0.004, 0.45], cordDepth: 0.0012,
    /** The brooch's leaf (its place, way and outline are body.ts'): how far the painted leaf reaches past the cut one's stem end, the dark rim's width and how much it shows, the midrib's half width, the side veins' spacing, lean, half width and how much they show. */
    leafPad: 0.006, leafRim: 0.0022, rimShow: 0.7, rib: 0.0013, veins: 0.011, veinLean: 1.3, veinW: 0.0007, veinShow: 0.6,
    /** Between which values of `info.y` the brooch begins, how dark the cloth under its rim is, how much its veins dim the shimmer. */
    leafOn: [0.1, 0.3], leafShade: 0.5, veinDim: 0.5,
  },
  leather: {
    /** The grain's size (per unit) and how much it mottles the colour and stands out; the tooled groove round an ornament; the sole's height. */
    grain: 44, mottle: 0.32, depth: 0.0012, groove: 0.5, sole: 0.02,
    /** The groove's rise and fall and where the ornament's own paint begins, in `info.y`. */
    grooveAt: [0.1, 0.3, 0.35, 0.6], on: [0.5, 0.8],
    /** The quiver strap's stitching (the strap's plane is body.ts'): the rows' place across, a stitch's length, half width and the gap's share, and up to which `info.y` the strap counts. */
    stitchAt: 0.014, stitch: 0.011, stitchW: 0.0008, stitchGap: 0.45, strapOn: [0.2, 0.5],
    /** The belt's buckle (its kite's half sizes are `RANGER_BUILD.buckle`): the least z it lies at; its midrib's half width, the side veins' spacing, lean, half width and how much they show, where its dark rim begins and how much it shows. */
    // `leafBuckle`: how much of round 2's painted leaf buckle shows (round 3 has a metal frame: 0)
    leafBuckle: 0, buckleZ: 0.08, rib: 0.0025, veins: 0.011, veinLean: 0.9, veinW: 0.0008, veinShow: 0.6, rimFrom: 0.72, rimShow: 0.7,
  },
  /** The vine: the stem's half width, where a leaf sits in its bend (a share of the swing), its length (a share of the swing's length), its width (a share of the swing), its tilt (rad), the midrib's half width and how dark, how far it stands out. */
  vine: { stem: 0.0016, leafIn: 0.3, leafLen: 0.21, leafWide: 0.55, tilt: 0.5, rib: 0.0007, ribDark: 0.4, depth: 0.001 },
  /**
   * Where the vines run. Jerkin: above `split` along the V opening (the border's middle off the edge, a swing's length), below
   * along the lower border (its height, swings round the body). Belt: swings round the body. Bracer: a swing's length
   * along the arm, the bracer's radius. Boot: the vine's place under the cuff's top (body.ts'), swings round the leg, the cuff's radius.
   * `side`: how far the two sides' vines are shifted against each other (rad; V, then bracer and boot).
   * Then each one's swing, and how many shimmer pulses run round the body (belt, border, boot) or per unit (V, bracer, cape).
   */
  zones: {
    split: 1.06, vMid: 0.013, vLam: 0.05, hemY: 0.951, hemN: 16, hemR: 0.16,
    beltN: 12, beltR: 0.14, bracerLam: 0.07, bracerR: 0.045, cuffAt: 0.04, cuffN: 6, cuffR: 0.07, side: [1.3, 1],
    amp: { v: 0.0055, hem: 0.0055, belt: 0.011, bracer: 0.016, cuff: 0.012 }, runs: 2, runPer: 14,
  },
  cape: {
    /** The fold shading (the folds are body.ts') and the hem's darkening; the cloth's mottling and its twill (a line's width, how much it shows). */
    fold: 0.22, hoodFold: 0.32, hemDark: 0.15, mottle: 0.3, cloud: 22, twill: 0.007, twillShow: 0.05,
    /** From which v the hem darkens; how high a twill line stands. */
    hemFrom: 0.8, twillDepth: 0.0003,
    /** The edge: the trim line (from, to, off the edge), the vine's middle, its swing and a swing's length, the inner line and how much it shows. */
    line: [0.004, 0.009], vineAt: 0.03, amp: 0.011, lam: 0.075, inner: [0.053, 0.056], innerShow: 0.7,
    /** How much of the vine between the two lines shows (the user, 2026-12-02: less leaf pattern; 1 brings it back). */
    // round 3 (the user, 2026-12-03: as rich as the reference, toned down later if need be): 1
    vineShow: 1,
  },
  /**
   * The shimmer on the vines and the brooch: its colour, its light at a pulse's peak (linear, before the cast's doubling), the share
   * of it between pulses, the glow's gain, the pulse's speed (rad/s) and sharpness, and the brightness no shimmer lifts a pixel over
   * (under the bloom's threshold).
   */
  // a mossy green-gold (round 2: [0.45, 1, 0.55])
  shimmer: { colour: [0.7, 1, 0.4], peak: 0.22, rest: 0.2, gain: 1, speed: 1.1, sharp: 5, cap: 0.9 },
} as const;
const R = RANGER_PAINT, BUILD = RANGER_BUILD, P = RANGER_PROPS;
const TAU = 2 * Math.PI;

export { rgbOf };
const col = (k: keyof typeof R.colour): N => vec3(...rgbOf(R.colour[k]));
const v3 = (a: V): N => vec3(a[0], a[1], a[2]);
/** exp(-|(q - c) / r|^2): how much a point lies in a soft ball. */
const ball = (q: N, c: V, r: V): N => { const d: N = q.sub(v3(c)).div(v3(r)); return exp(dot(d, d).negate()); };
/** Folds as body.ts lays them: sine waves of (count, phase, share) over the angle `x`; above 0 on a ridge. */
const waves = (ws: readonly (readonly number[])[], x: N): N => ws.reduce((s: N, [n, ph, share]) => s.add(sin(x.mul(n).add(ph)).mul(share)), float(0));
/** The paint in a crease. */
const creased = (open: N): N => mix(R.crease, 1, smoothstep(R.creaseAt[0], R.creaseAt[1], open));
/** How far `q` is from the stroke a to b, and how far along it (0 to 1). */
function stroke(q: N, a: V, b: V): { d: N; t: N } {
  const e = [b[0] - a[0], b[1] - a[1]], w: N = q.sub(vec2(a[0], a[1])).toVar();
  const t: N = clamp(dot(w, vec2(e[0], e[1])).div(e[0] * e[0] + e[1] * e[1]), 0, 1).toVar();
  return { d: length(w.sub(vec2(e[0], e[1]).mul(t))), t };
}

/** What a part's paint hands to nodes.ts: the colour in full light, the relief's height (builder units), the shimmer's light (linear). */
export interface RangerPainted { albedo: N; h?: N; emit?: N; /** How much of a wet Ranger's darkening the point takes (0 to 1); absent: all of it. */ wet?: N }

/** The shimmer's light where `mask` is: a slow pulse that travels along `run` (rad), brighter through a cast. `life`: `PAINT_OF`. */
function shimmer(mask: N, run: N, life: N): N {
  const S = R.shimmer, pulse: N = pow(sin(run.sub(life.x.mul(S.speed))).mul(0.5).add(0.5), S.sharp);
  return v3(S.colour).mul(mask.mul(mix(S.rest, 1, pulse)).mul(S.peak).mul(clamp(life.y, 0, 1)).mul(clamp(life.z, 0, 1).add(1)));
}

/** The Ranger's vine (`vineOf` of ../skin/nodes with `RANGER_PAINT.vine`): x how much of stem or leaf the point is, y of a leaf's midrib. */
const vine = vineOf('rangerVine', R.vine);

// ---------------------------------------------------------------- flesh, the face, the trousers
/** The body's and the head's paint: flesh with shaded hollows, the face (eyes, brows, mouth), the trousers. */
export function paintSkin(p: N, info: N, px: N): RangerPainted {
  const F = R.face, E = FACE.eyeL, M = FACE.mouth;
  const ax: N = abs(p.x).toVar(), q: N = vec3(ax, p.y, p.z).toVar(), q2: N = vec2(ax, p.y).toVar();
  // the face's side of the head; the head alone (the arms hang lower and further out)
  const front: N = smoothstep(F.front[0], F.front[1], p.z).mul(step(F.front[2], p.y)).toVar();
  const far: N = smoothstep(F.far[0], F.far[1], px).toVar();

  // warm where the blood shows: cheeks, the nose's tip, the ears, the hands
  const warm: N = max(max(ball(q, F.blushAt[0], F.blushAt[1]).mul(F.blush), ball(q, F.tipAt[0], F.tipAt[1]).mul(F.blush)).mul(front),
    max(smoothstep(F.earAt[0], F.earAt[1], ax).mul(step(F.earAt[2], p.y)).mul(F.ear), smoothstep(F.handAt[0], F.handAt[1], info.z).mul(F.hand)));
  let flesh: N = mix(col('skin'), col('skinWarm'), warm);
  // darker paint (not shadow) under the cheekbones, in the eye sockets, beside the nose, under the jaw, in every crease
  const hollow: N = max(max(ball(q, F.cheekAt[0], F.cheekAt[1]).mul(F.cheek), ball(q, [E[0] + F.socketAt[0][0], E[1] + F.socketAt[0][1], E[2] + F.socketAt[0][2]], F.socketAt[1]).mul(F.socket)),
    ball(q, F.noseAt[0], F.noseAt[1]).mul(F.nose)).mul(front);
  const jaw: N = sstep(F.jawAt[0], F.jawAt[1], p.y).mul(one(smoothstep(F.jawAt[2], F.jawAt[3], p.z))).mul(step(ax, F.jawAt[4])).mul(F.jaw);
  flesh = flesh.mul(one(hollow)).mul(one(jaw)).mul(creased(info.w));

  // the eye, slanted: the white under the lid's shade, the iris with a dark rim, the pupil, a catch light on the same side in both
  const cs = Math.cos(F.slant), sn = Math.sin(F.slant), ex: N = ax.sub(E[0]), ey: N = p.y.sub(E[1]);
  const eu: N = ex.mul(cs).add(ey.mul(sn)).toVar(), ev: N = ey.mul(cs).sub(ex.mul(sn)).toVar();
  const arch: N = one(sq(eu.div(F.eyeW))).toVar(), inW: N = step(abs(eu), F.eyeW).toVar();
  const up: N = ev.sub(arch.mul(F.lidUp)).toVar(), low: N = arch.mul(-F.lidLow).sub(ev).toVar();
  const di: N = length(vec2(eu.sub(F.iris[0]), ev.sub(F.iris[1]))).toVar();
  let eye: N = mix(col('eyeWhite'), col('eyeShade'), smoothstep(F.shadeFrom, F.lidUp, ev));
  eye = mix(eye, mix(col('iris'), col('irisRim'), smoothstep(F.irisR * F.rimFrom, F.irisR, di)), under(di, F.irisR, px));
  eye = mix(eye, col('pupil'), under(di, F.pupilR, px));
  const gl: N = vec2(p.x.sub(sign(p.x).mul(E[0] + F.iris[0])).sub(F.glint[0]), ey.sub(F.iris[1] + F.glint[1]));
  eye = mix(eye, vec3(1), under(length(gl), F.glintR, px));
  const inEye: N = under(max(up, low), 0, px).mul(inW).mul(one(far));
  // the lash line along the upper lid, flicked up past the outer corner; a faint lower lid; the lid's crease
  const wing = stroke(vec2(eu, ev), [F.eyeW * F.wing[0], F.lidUp * F.wingFrom], [F.eyeW * F.wing[1], F.wing[2]]);
  const lash: N = max(under(abs(up.sub(F.lash * 0.5)), F.lash * 0.5, px).mul(step(abs(eu), F.eyeW * F.lashPast)), under(wing.d, mix(F.lash * 0.5, F.wingTip, wing.t), px));
  const lids: N = max(lash, max(under(abs(low), F.lowLid[0], px).mul(F.lowLid[1]), under(abs(up.sub(F.creaseUp)), F.creaseLine[0], px).mul(F.creaseLine[1])).mul(inW));
  // the brow: a sharp stroke rising outward, tapering to a point
  const brow = stroke(q2, F.brow[0], F.brow[1]);
  const brows: N = under(brow.d, mix(F.browW[0], F.browW[1], brow.t), px);
  // the mouth: a line whose corners turn up a little, the upper lip thin with its bow, the lower fuller
  const mx: N = p.x.div(F.mouthW).toVar(), span: N = max(one(sq(mx)), 0).toVar(), my: N = p.y.sub(M[1]).sub(sq(mx).mul(F.mouthUp)).toVar();
  const inM: N = one(smoothstep(F.mouthEnd[0], F.mouthEnd[1], abs(mx))).toVar();
  const line: N = under(abs(my), sqrt(span).mul(F.mouthLine), px).mul(inM);
  const lipUp: N = span.mul(F.lip[0]).mul(one(exp(sq(p.x.div(F.bow[0])).negate()).mul(F.bow[1]))), lipLow: N = pow(span, F.lowRound).mul(F.lip[1]);
  const lips: N = max(under(my, lipUp, px).mul(step(0, my)), under(my.negate(), lipLow, px).mul(step(my, 0)).mul(F.lowTone)).mul(inM).mul(F.lipTone);

  let face: N = mix(flesh, col('lip').mul(creased(info.w)), lips);
  face = mix(face, col('mouth'), line);
  face = mix(face, eye, inEye);
  face = mix(face, col('lid'), lids.mul(one(far)));
  face = mix(face, col('brow'), brows);
  // the markings (the user's spec, 2026-12-03): a dark flame on the right cheekbone, two thin slash scars on the left cheek
  const flame: N = F.flame.reduce((m: N, [a, b, w0, w1]) => { const s = stroke(q2, a as V, b as V); return max(m, under(s.d, mix(w0 as number, w1 as number, s.t), px)); }, float(0)).mul(step(p.x, 0));
  const scars: N = F.scars.reduce((m: N, [a, b]) => max(m, under(stroke(q2, a, b).d, F.scarW, px)), float(0)).mul(step(0, p.x));
  face = mix(mix(face, col('mark'), flame.mul(F.marks)), col('scar'), scars.mul(F.marks).mul(one(far)));
  // from afar each eye is one dark mark
  face = mix(face, col('eyeFar'), ball(vec3(ax, p.y, 0), [E[0], E[1] + F.markUp, 0], [F.mark[0], F.mark[1], 1]).mul(far).mul(F.markDark));
  const head: N = mix(flesh, face, front);

  // the trousers: dark wool with a fine weave
  const T = R.trousers, weave: N = sin(p.y.mul(TAU / T.weave)).mul(sin(p.x.add(p.z).mul(TAU / T.weave))).mul(seen(T.weave, px));
  const trousers: N = col('trousers').mul(weave.mul(T.show).add(1)).mul(creased(info.w));
  // the long sleeves in the trousers' weave, the gloves plain leather
  const tag: N = info.x.div(BUILD.tag).toVar(), cloth: N = step(0.5, tag).toVar();
  const sleeve: N = col('sleeve').mul(weave.mul(T.show).add(1)).mul(creased(info.w));
  const worn: N = mix(mix(trousers, sleeve, step(1.5, tag)), col('glove').mul(creased(info.w)), step(2.5, tag));
  return { albedo: mix(head, worn, cloth), wet: cloth };
}

// ---------------------------------------------------------------- hair
/** Blond hair in strands: swept back over the skull round `hair.axis`, then hanging straight; fine strands, thicker ones and locks. */
export function paintHair(p: N, info: N, px: N): RangerPainted {
  const H = R.hair, along: N = info.z;
  // Constant along a strand: how far out to the side a point is, less its distance from the axis the hair is swept round (on the
  // skull's top and back a strand keeps its x, on its sides its distance from the axis). It grows from one ear over the top to the
  // other without a seam, so the two sides are not each other's mirror.
  const r: N = length(vec2(max(p.y, H.nape).sub(H.axis[0]), p.z.sub(H.axis[1])));
  const a: N = p.x.add(p.x.div(sqrt(sq(p.x).add(H.part * H.part))).mul(float(H.far).sub(r))).toVar();
  const fine: N = vnoise(vec3(a.mul(H.fine), along.mul(H.streak), 3.7)).sub(0.5).mul(seen(2 / H.fine, px)).toVar();
  const strand: N = vnoise(vec3(a.mul(H.mid), along.mul(H.streak * H.midStreak), 9.1)).sub(0.5).toVar(), mid: N = strand.mul(seen(2 / H.mid, px)).toVar();
  const lock: N = sin(a.mul(H.lock).add(strand.mul(H.wave)).add(along.mul(H.lean))).mul(0.5).mul(seen(TAU / H.lock, px)).toVar();
  const v: N = fine.mul(H.show[0]).add(mid.mul(H.show[1])).add(lock.mul(H.show[2])).add(0.5);
  let c: N = mix(col('hairDark'), col('hair'), smoothstep(H.tone[0], H.tone[1], v));
  // a painted sheen where the light would lie across the strands
  const band: N = H.sheen.reduce((m: N, [at, w]) => max(m, exp(sq(along.sub(at).div(w)).negate())), float(0));
  c = mix(c, col('hairSheen'), band.mul(smoothstep(H.sheenOn[0], H.sheenOn[1], v)).mul(H.sheenLevel));
  // darker at the hairline (it sets the hair off the forehead) and where the hair lies under hair
  c = c.mul(mix(H.rootDark, 1, smoothstep(0, H.root, along))).mul(creased(info.w));
  return { albedo: c, h: fine.mul(H.depth[0]).add(mid.mul(H.depth[1])).add(lock.mul(H.depth[2])) };
}

// ---------------------------------------------------------------- the tunic, the cowl, the brooch
/** The cloth's paint (`st`: u round the body, v down the tunic): the tunic's weave, folds, hem trim and chest lacing; the cowl; the leaf brooch. */
export function paintCloth(p: N, info: N, st: N, px: N, life: N): RangerPainted {
  const K = R.cloth, u: N = st.x, v: N = st.y, ax: N = abs(p.x).toVar();
  const cowl: N = step(0.5, info.x.div(BUILD.tag)).toVar(), tunic: N = one(cowl).toVar(), around: N = u.sub(0.25).mul(TAU).toVar();
  // warp and weft
  const weave: N = sin(u.mul(TAU * K.threads[0])).mul(sin(v.mul(TAU * K.threads[1]))).mul(seen(0.5 / K.threads[1], px)).toVar();
  // the skirt's folds, as body.ts lays them: the valleys darker
  const waistV = (BUILD.tunicTop - BUILD.waist) / (BUILD.tunicTop - BUILD.hem);
  const fold: N = waves(BUILD.skirt.waves, around).mul(smoothstep(BUILD.skirt.grow[0], BUILD.skirt.grow[1], v.sub(waistV).div(1 - waistV)));
  const woven: N = weave.mul(K.weave).add(1).toVar();
  let green: N = col('tunic').mul(fold.mul(K.fold).add(1)).mul(woven);
  // the hem's trim: two lines and a small vine between them, on the outer face
  const hemMid = (K.hem[0] + K.hem[1]) / 2, hemLen = BUILD.tunicTop - BUILD.hem;
  const hv = vine(around.mul(K.hemN), v.sub(hemMid).mul(hemLen), float(K.hemAmp), float((TAU * K.hemR) / K.hemN), px);
  const lines: N = max(under(abs(v.sub(K.hem[0])).mul(hemLen), K.hemLine, px), under(abs(v.sub(K.hem[1])).mul(hemLen), K.hemLine, px));
  const trim: N = max(lines, hv.x.mul(step(K.hem[0], v)).mul(step(v, K.hem[1]))).mul(step(0.5, info.w)).mul(tunic).toVar();
  green = mix(green, col('trim'), trim);
  // the chest's lacing: two cords crossing between eyelets, over the dark gap of the opening
  const laceLow = BUILD.lace[BUILD.lace.length - 1], laceTop = BUILD.lace[0] + K.lacePad;
  const inLace: N = step(laceLow, p.y).mul(step(p.y, laceTop)).mul(step(0, p.z)).mul(tunic).mul(K.lace).toVar();
  const ph: N = p.y.sub(laceLow).div(K.cross).toVar(), zig: N = abs(fract(ph).mul(2).sub(1)).mul(2).sub(1).mul(K.laceW).toVar();
  const cord: N = under(min(abs(p.x.sub(zig)), abs(p.x.add(zig))).mul(K.cordLean), K.cord, px).mul(inLace).toVar();
  const hole: N = under(length(vec2(ax.sub(K.laceW + K.eyeletOut), fract(ph.mul(2).add(0.5)).sub(0.5).mul(K.cross / 2))), K.eyelet, px).mul(inLace);
  green = green.mul(one(under(ax, K.gap[0], px).mul(inLace).mul(K.gap[1])));
  green = mix(mix(green, col('eyelet'), hole), col('lace'), cord);

  // the cowl: darker wool with painted folds from the neck to its edge
  const cf: N = sin(around.mul(K.cowlFolds[0]).add(sin(around.mul(K.cowlFolds[1])).mul(K.cowlFolds[2])).add(p.y.mul(K.cowlFolds[3])));
  const wool: N = col('cowl').mul(cf.mul(K.cowlFold).add(1)).mul(woven);
  // the brooch: a leaf with a midrib and side veins, darker along its rim
  const rel: N = p.sub(v3(FACE.brooch)).toVar(), la: N = dot(rel, v3(FACE.broochWay)).toVar(), lc: N = abs(dot(rel, v3(FACE.broochAcross))).toVar();
  // its outline as body.ts cuts it (stem end, full width from and to, tip; along the leaf from its middle): round at the stem, a long point
  const O = BUILD.brooch.outline, back = BUILD.brooch.back, stem = O[0][0] - back, full = O[1][0] - back, taper = O[2][0] - back, tip = O[3][0] - back;
  const wide: N = min(min(la.sub(stem - K.leafPad).div(full - stem), 1), float(tip).sub(la).div(tip - taper)).mul(O[5][1]).toVar();
  const onLeaf: N = smoothstep(K.leafOn[0], K.leafOn[1], info.y).mul(cowl).toVar(), isLeaf: N = under(lc, wide, px).mul(onLeaf).toVar();
  const veins: N = max(under(lc, K.rib, px), under(abs(fract(lc.mul(K.veinLean).sub(la).div(K.veins)).sub(0.5)).mul(K.veins), K.veinW, px).mul(K.veinShow));
  const leaf: N = mix(col('leaf'), col('leafVein'), max(veins, under(wide.sub(lc), K.leafRim, px).mul(K.rimShow)));

  const cloth: N = mix(green, wool, cowl).mul(creased(info.w));
  return {
    albedo: mix(mix(cloth, col('eyelet'), onLeaf.mul(K.leafShade)), leaf, isLeaf), h: weave.mul(K.depth).mul(one(isLeaf)).add(cord.mul(K.cordDepth)),
    emit: shimmer(isLeaf.mul(one(veins.mul(K.veinDim))), la.mul(TAU / (2 * (tip - stem))), life),
  };
}

// ---------------------------------------------------------------- leather
/** The leather's paint: grain, the tooled groove round each ornament surface, the light vine on them (jerkin borders, belt, bracers, boot cuffs), the leaf buckle, the strap's stitching. */
export function paintLeather(p: N, info: N, px: N, life: N): RangerPainted {
  const L = R.leather, Z = R.zones, tag: N = info.x.div(BUILD.tag).toVar(), orn: N = info.y, ax: N = abs(p.x).toVar(), sx: N = sign(p.x);
  const bracer: N = step(0.5, tag).mul(step(tag, 1.5)).toVar(), belt: N = step(1.5, tag).mul(step(tag, 2.5)).toVar(), metal: N = step(3.5, tag).toVar(), boot: N = step(2.5, tag).mul(one(metal)).toVar();
  const jerkin: N = step(tag, 0.5).toVar();
  const g: N = fbm(p.mul(L.grain)).toVar();
  let alb: N = mix(mix(mix(col('jerkin'), col('bracer'), step(0.5, tag)), col('belt'), step(1.5, tag)), col('boot'), step(2.5, tag));
  alb = mix(alb, col('sole'), boot.mul(step(p.y, L.sole)));
  alb = alb.mul(g.sub(0.5).mul(L.mottle).add(1)).mul(creased(info.w));
  // the metal fittings (buckles, the strap plate, the ring clasp): aged bronze, lighter where it faces up
  alb = mix(alb, mix(col('metalDark'), col('metal'), g).mul(creased(info.w)), metal);
  // a tooled groove where an ornament surface begins
  alb = alb.mul(one(smoothstep(L.grooveAt[0], L.grooveAt[1], orn).mul(one(smoothstep(L.grooveAt[2], L.grooveAt[3], orn))).mul(L.groove)));

  // where a vine runs on each ornament surface: the phase along it, the place across it, its swing, a swing's length, the shimmer's run
  const round: N = atan(p.x, p.z).toVar(), upper: N = step(Z.split, p.y).toVar();
  // the arm's frame: along it from the shoulder, round it from its outside
  const rel: N = vec2(ax.sub(SHOULDER[0]), p.y.sub(SHOULDER[1])).toVar(), down: N = dot(rel, vec2(ARM_WAY[0], ARM_WAY[1])).toVar();
  const turn: N = atan(p.z, dot(rel, vec2(ARM_OUT[0], ARM_OUT[1]))).toVar();
  const leg: N = atan(ax.sub(P.hipWidth / 2), p.z).toVar();
  const zone = (j0: N | number, j1: N | number, be: N | number, br: N | number, bo: N | number): N =>
    jerkin.mul(mix(j0, j1, upper)).add(belt.mul(be)).add(bracer.mul(br)).add(boot.mul(bo));
  const ph: N = zone(round.mul(Z.hemN), p.y.mul(TAU / Z.vLam).add(sx.mul(Z.side[0])), round.mul(Z.beltN), down.mul(TAU / Z.bracerLam).add(sx.mul(Z.side[1])), leg.mul(Z.cuffN).add(sx.mul(Z.side[1])));
  const c: N = zone(p.y.sub(Z.hemY), ax.sub(p.y.sub(BUILD.vPoint).mul(BUILD.vSlope)).sub(Z.vMid), p.y.sub(BUILD.waist), turn.mul(Z.bracerR),
    p.y.sub(p.z.mul(BUILD.cuff[1]).add(BUILD.cuff[0] - Z.cuffAt)));
  const amp: N = zone(Z.amp.hem, Z.amp.v, Z.amp.belt, Z.amp.bracer, Z.amp.cuff);
  const lam: N = zone((TAU * Z.hemR) / Z.hemN, Z.vLam, (TAU * Z.beltR) / Z.beltN, Z.bracerLam, (TAU * Z.cuffR) / Z.cuffN);
  const run: N = zone(round.mul(Z.runs), p.y.mul(Z.runPer), round.mul(Z.runs), down.mul(Z.runPer), leg);

  // the belt's buckle: a leaf of its own, no vine on it
  const kd: N = ax.div(BUILD.buckle[0]).add(abs(p.y.sub(BUILD.waist)).div(BUILD.buckle[1])).toVar();
  const buckle: N = under(kd.sub(1).mul(BUILD.buckle[1]), 0, px).mul(belt).mul(step(L.buckleZ, p.z)).mul(L.leafBuckle).toVar();
  const ribs: N = max(under(ax, L.rib, px), under(abs(fract(p.y.sub(BUILD.waist).sub(ax.mul(L.veinLean)).div(L.veins)).sub(0.5)).mul(L.veins), L.veinW, px).mul(L.veinShow));
  const leaf: N = mix(col('leaf'), col('leafVein'), max(ribs, smoothstep(L.rimFrom, 1, kd).mul(L.rimShow)));

  const on: N = smoothstep(L.on[0], L.on[1], orn).mul(one(buckle)).toVar();
  const vn: N = vine(ph, c, amp, lam, px).toVar(), m: N = vn.x.mul(on).toVar();
  alb = mix(alb, col('vine').mul(one(vn.y.mul(R.vine.ribDark))), m);
  alb = mix(alb, leaf, buckle);
  // the quiver strap: two rows of light stitches along its edges
  // (the two straps are each other's mirror: the nearer one's place across, and along by the height)
  const S = BUILD.strap, off = (x: N): N => abs(x.sub(S.through[0]).mul(S.normal[0]).add(p.y.sub(S.through[1]).mul(S.normal[1])));
  const across: N = min(off(p.x), off(p.x.negate())), along: N = p.y;
  const stitch: N = under(abs(abs(across).sub(L.stitchAt)), L.stitchW, px).mul(step(L.stitchGap, fract(along.div(L.stitch)))).mul(belt).mul(one(smoothstep(L.strapOn[0], L.strapOn[1], orn))).mul(seen(L.stitch, px));
  alb = mix(alb, col('thread'), stitch);
  return { albedo: alb, h: g.mul(L.depth).mul(seen(1 / L.grain, px)).add(m.mul(R.vine.depth)), emit: shimmer(m, run, life) };
}

// ---------------------------------------------------------------- the cape
/** The cape's paint (`st`: u from the front edge to the spine, v down; `info.w` 1 on the outer face): wool in soft folds, a trim line and a vine along its free edges. */
export function paintCape(info: N, st: N, px: N, life: N): RangerPainted {
  const K = R.cape, u: N = st.x, v: N = st.y, outer: N = step(0.5, info.w).toVar();
  // its length here, as body.ts hangs it
  const a: N = u.mul(BUILD.capeTo - BUILD.capeFrom).add(BUILD.capeFrom).toVar(), grow: N = smoothstep(BUILD.capeGrow[0], BUILD.capeGrow[1], min(a, a.negate().add(TAU))).toVar();
  const len: N = grow.mul(BUILD.capeLong - BUILD.capeShort).add(BUILD.capeShort).add(grow.mul(BUILD.cape.hem[0]).mul(max(one(min(a, a.negate().add(TAU)).sub(BUILD.capeFrom).div(BUILD.cape.hem[1])), 0))).toVar();
  const x: N = u.mul(BUILD.cape.edge).toVar(), y: N = v.mul(len).toVar();
  // the folds, as body.ts lays them: ridges lighter on the outer face, on the lining the other way round
  const fold: N = waves(BUILD.cape.waves, u.mul(TAU)).mul(smoothstep(BUILD.cape.grow[0], BUILD.cape.grow[1], y)).mul(outer.mul(2).sub(1));
  const twill: N = sin(x.add(y).mul(TAU / K.twill)).mul(seen(K.twill, px)).toVar();
  let c: N = mix(col('capeLining'), col('cape'), outer).mul(fbm(vec3(x, y, 2).mul(K.cloud)).sub(0.5).mul(K.mottle).add(1));
  c = c.mul(fold.mul(K.fold).add(1)).mul(twill.mul(K.twillShow).add(1)).mul(one(smoothstep(K.hemFrom, 1, v).mul(K.hemDark)));
  // along the free edges (front, hem, back): a light line, the vine, a thin inner line
  const side: N = min(x, one(u).mul(BUILD.cape.edge)).toVar(), hem: N = one(v).mul(len).toVar(), edge: N = min(side, hem).toVar();
  return capeTrim(c, edge, mix(y, x, step(hem, side)).toVar(), outer, twill, px, life);
}
/** The cape's trim on the outer face: `edge` off a free edge and `s` along it (builder units), over the cloth's colour `c`. */
function capeTrim(c: N, edge: N, s: N, outer: N, twill: N, px: N, life: N): RangerPainted {
  const K = R.cape;
  const vn: N = vine(s.mul(TAU / K.lam), edge.sub(K.vineAt), float(K.amp), float(K.lam), px).toVar();
  const band = (r: V): N => under(abs(edge.sub((r[0] + r[1]) / 2)), (r[1] - r[0]) / 2, px);
  const m: N = vn.x.mul(step(K.line[1], edge)).mul(step(edge, K.inner[0])).mul(outer).mul(K.vineShow).toVar();
  const trim: N = max(m, max(band(K.line), band(K.inner).mul(K.innerShow)).mul(outer));
  return { albedo: mix(c, col('trim').mul(one(vn.y.mul(R.vine.ribDark).mul(m))), trim), h: twill.mul(K.twillDepth).add(m.mul(R.vine.depth)), emit: shimmer(m, s.mul(R.zones.runPer), life) };
}
/** The hood's paint (`st`, builder units: x along its rim, y from the rim back; `info.w` 1 on the outer face): the cape's wool, and the cape's trim and vine along the rim. */
export function paintHood(info: N, st: N, px: N, life: N): RangerPainted {
  const K = R.cape, x: N = st.x.toVar(), y: N = st.y.toVar(), outer: N = step(0.5, info.w).toVar();
  const twill: N = sin(x.add(y).mul(TAU / K.twill)).mul(seen(K.twill, px)).toVar();
  // its folds (`info.z`: 0 a valley, 1 a ridge, as body.ts lays them): the valleys darker on the outer face
  const fold: N = info.z.mul(2).sub(1).mul(outer.mul(2).sub(1)).mul(K.hoodFold).add(1);
  const c: N = mix(col('capeLining'), col('cape'), outer).mul(fbm(vec3(x, y, 5).mul(K.cloud)).sub(0.5).mul(K.mottle).add(1)).mul(twill.mul(K.twillShow).add(1)).mul(fold);
  return capeTrim(c, y, x, outer, twill, px, life);
}
