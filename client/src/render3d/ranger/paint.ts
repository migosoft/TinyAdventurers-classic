// The Elven Ranger's paint in TSL (#486): youthful skin with green eyes, blond hair, the green tunic with its light knotwork, near-black
// sleeves and trousers, dark brown leather with a light vine and leaves along the strap, the belt, the bracers and the shin guards, old
// gold, green gems, the feather mantle in dark brown and green, the green cloak and hood.
//
// Painted from each point's `info` and uv alone (the contract at the head of body.ts: the material id, the ornament mask, the place
// along the piece, the openness): nothing here knows where a piece lies on the body, so the shapes may change without the paint.
//
// Cheap by rule: at most one `fbm` and no `voro` per fragment, no branch (masks multiply), no screen derivative: nodes.ts takes them
// at its top level and hands in `px`, the width of a pixel in builder units. A pattern finer than a pixel fades to its mean (`seen`,
// `under`), so the figure does not flicker at game size.
//
// Every colour is the one the view shows in full light (sRGB, as hex); every number of the look is in `RANGER_PAINT`. Neighbouring
// materials differ in brightness, not only in hue; the vine, the knotwork and the gems are brighter than their ground by `ornGap`.
import { abs, clamp, cos, exp, fract, length, max, mix, pow, sin, smoothstep, sqrt, step, vec2, vec3 } from 'three/tsl';
import { fbm, one, rgbOf, seen, sq, under, vineOf } from '../skin/nodes';
import { RANGER_MAT, RANGER_TAG } from './body';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type Mat = keyof typeof RANGER_MAT;

/** `BuiltDrawn.paint`, 4 floats: the clock (s), the shimmer's level (0 none to 1), how far a cast is (0 to 1), how wet (0 to 1). */
export const PAINT_OF = { clock: 0, shimmer: 1, cast: 2, wet: 3 } as const;

/** Every number of the Ranger's paint. Lengths in builder units (10 game px). */
export const RANGER_PAINT = {
  colour: {
    skin: 0xdcb292, skinWarm: 0xd19580, lip: 0xb97f70, brow: 0x6a5230,
    eyeWhite: 0xe9e5dc, eyeShade: 0xa39c92, iris: 0x3fae66, irisRim: 0x1c3b27, pupil: 0x0a0a0a,
    hair: 0xf2dc90, hairDark: 0xa37f38, hairSheen: 0xfff3c6,
    // the greens lean a little to olive: under a torch's orange light a pure green goes black
    tunic: 0x44693b, darkCloth: 0x1d1c21, knot: 0xbfd08e,
    cloak: 0x314e2f, lining: 0x15231a,
    leather: 0x4b301f, boot: 0x2f1e15, vine: 0xc8b07a,
    gold: 0xa8883f, darkMetal: 0x3a393d, gem: 0x56d394, earring: 0x4069d2,
    featherDark: 0x38291d, featherGreen: 0x2c3d22, quill: 0x8d7c5e,
    hull: 0x14100c,
  },
  /** The least the relative luminance of the vine, the knotwork and the gems lies above their ground's (they read without hue). */
  ornGap: 0.25,
  /** From afar the ornaments are a tint, not sparks: how much of the vine and the knotwork shows where a pixel is wider than the pattern (`farLam`: the pattern's size). */
  far: 0.3, farLam: 0.06,
  /** Darker paint in a crease (`info.w`): the factor in its depth, between which values of `info.w` it darkens; how much darker a wet Ranger's hair, cloth and leather are. */
  crease: 0.5, creaseAt: [0.25, 0.95], wet: 0.62,
  /** How `info.y` is read: the line where an ornament surface begins (from, to: the mask's rise at its border), and from where the ornament itself is painted. */
  mask: { line: [0.3, 0.44, 0.56, 0.7], on: [0.85, 0.99] },
  face: {
    /** How warm the ears' tips are (`info.z` runs along an ear). */
    ear: 0.7,
    /** The eye (uv: 0 to 1 across the opening, the iris' middle at 0.5): the iris' radius, from which share of it the dark rim begins, the pupil's radius, an edge's softness; the catch light (off the middle, radius); from which height the lid shades the white. */
    irisR: 0.115, rimFrom: 0.6, pupilR: 0.048, soft: 0.012, glint: [0.04, 0.045], glintR: 0.022, shade: [0.5, 0.9],
  },
  /** The hair, by `info.w` (low between the locks) and `info.z` (root to tip): between which openness the colour runs from dark to light, the sheen's band (its place along the hair, its width) and how bright, the dark of the hairline. */
  // (the openness is halved at the roots: a tone that runs to 0.9 left a dark patch on the crown)
  hair: { tone: [0.15, 0.7], sheen: [0.4, 0.22], sheenLevel: 0.3, root: 0.12, rootDark: 0.9 },
  cloth: {
    /** Threads per unit (along u, along v); how much the weave shows; how high a thread stands. */
    threads: [220, 160], weave: 0.08, depth: 0.0003,
    /**
     * The knotwork: a plait of two strands running down the cloth, one every `column` of u (each side panel's middle and the dark
     * front panel's lie on one), its swing, a swing's length, a strand's half width, how much wider the gap is where a strand passes under; the two
     * rails beside it (off the middle, half width); how high the thread stands; how much of the shimmer the knotwork takes; the
     * shimmer's pulses per unit.
     */
    // (bold on purpose: at the closest zoom a pixel is about 0.008 wide, and thinner thread breaks into dashes)
    column: 0.27, amp: 0.02, lam: 0.09, strand: 0.004, gap: 2.2, rail: 0.04, railW: 0.0025,
    /** The chest's two narrow bands (v from `from` up): the middle of each off the front's middle line, the plait's swing and a swing's length there. */
    chest: { from: 1.05, at: 0.0615, amp: 0.009, lam: 0.05 }, thread: 0.0006, glimmer: 0.45, runPer: 9,
  },
  leather: {
    /** The grain's size (per unit) and how much it mottles the colour and stands out; how dark the tooled groove round an ornament surface is. */
    grain: 44, mottle: 0.32, depth: 0.0012, groove: 0.45,
  },
  /** The vine: the stem's half width, where a leaf sits in its bend (a share of the swing), its length (a share of the swing's length), its width (a share of the swing), its tilt (rad), the midrib's half width and how dark, how far it stands out. */
  vine: { stem: 0.0022, leafIn: 0.3, leafLen: 0.21, leafWide: 0.62, tilt: 0.5, rib: 0.0008, ribDark: 0.4, depth: 0.001 },
  /**
   * Where the vines run, from the uv alone. A band (the chest strap, the belt: u along it, v across, v under `tall`) has one vine along
   * its middle: rows `row` apart, of which the piece's mask leaves the middle one. A panel (a bracer, a shin guard: v along it from
   * `tall` up, u across with 0 in its middle) has one vine up its middle. Each one's swing and a swing's length; the shimmer's pulses per unit.
   */
  zones: { tall: 0.15, row: 0.033, band: { amp: 0.007, lam: 0.06 }, panel: { amp: 0.017, lam: 0.085 }, runPer: 14 },
  /** A feather (uv: u across from the quill, v along; `info.z` root to tip): the quill's half width and how much of its colour shows, the barbs' pitch, slope and how much they show and stand out, how much lighter the tip is, from which openness a quill is drawn (the bed under the feathers has none). */
  feather: { quill: 0.0011, quillShow: 0.4, barb: 0.006, slope: 1.3, show: 0.16, depth: 0.0005, tip: 1.25, quillOn: [0.5, 0.62] },
  /** The cloak's and the hood's wool: the mottling's size and amount, the twill (a line's width, how much it shows, how high it stands). */
  cloak: { cloud: 22, mottle: 0.3, twill: 0.007, twillShow: 0.06, twillDepth: 0.0003, /** how dark the cloth is at its far end (`info.z` 1: the cloak's hem, a hood's back), and from where it darkens */ hem: 0.72, hemFrom: 0.5 },
  /**
   * The shimmer on the vines, the gems and the knotwork: its colour, its light at a pulse's peak (linear, before the cast's doubling),
   * the share of it between pulses, the glow's gain, the pulse's speed (rad/s) and sharpness, the brightness no shimmer lifts a pixel
   * over (under the bloom's threshold), and how much of it a gem takes.
   */
  // (the old paint's peak was 0.22 on thinner vines; these are bolder, so the light per vine is less)
  shimmer: { colour: [0.7, 1, 0.4], peak: 0.15, rest: 0.2, gain: 1, speed: 1.1, sharp: 5, cap: 0.9, gem: 1 },
} as const;
const R = RANGER_PAINT;
const TAU = 2 * Math.PI;

export { rgbOf };
const col = (k: keyof typeof R.colour): N => vec3(...rgbOf(R.colour[k]));
/** The material number of a point, and 1 where it is the material `k`. */
const tagOf = (info: N): N => info.x.div(RANGER_TAG).toVar();
const is = (tag: N, k: Mat): N => step(RANGER_MAT[k] - 0.5, tag).mul(step(tag, RANGER_MAT[k] + 0.5));
/** The paint in a crease. */
const creased = (open: N): N => mix(R.crease, 1, smoothstep(R.creaseAt[0], R.creaseAt[1], open));
/** 1 on the line where an ornament surface begins (the mask's rise at its border). */
const borderLine = (orn: N): N => smoothstep(R.mask.line[0], R.mask.line[1], orn).mul(one(smoothstep(R.mask.line[2], R.mask.line[3], orn)));
/** How much of an ornament shows at a pixel of the width `px`. */
const shows = (px: N): N => mix(R.far, 1, seen(R.farLam, px));

/** What a part's paint hands to nodes.ts: the colour in full light, the relief's height (builder units), the shimmer's light (linear). */
export interface RangerPainted { albedo: N; h?: N; emit?: N; /** How much of a wet Ranger's darkening the point takes (0 to 1); absent: all of it. */ wet?: N }

/** The shimmer's light where `mask` is: a slow pulse that travels along `run` (rad), brighter through a cast. `life`: `PAINT_OF`. */
export function shimmer(mask: N, run: N, life: N): N {
  const S = R.shimmer, pulse: N = pow(sin(run.sub(life.x.mul(S.speed))).mul(0.5).add(0.5), S.sharp);
  return vec3(...S.colour).mul(mask.mul(mix(S.rest, 1, pulse)).mul(S.peak).mul(clamp(life.y, 0, 1)).mul(clamp(life.z, 0, 1).add(1)));
}

/** The Ranger's vine (`vineOf` of ../skin/nodes with `RANGER_PAINT.vine`): x how much of stem or leaf the point is, y of a leaf's midrib. */
const vine = vineOf('rangerVine', R.vine);

/** A feather's paint (`dark`, `green`: 1 on the two feather materials): the colour and the barbs' relief. */
function feather(info: N, st: N, px: N, green: N): { c: N; h: N } {
  const F = R.feather, au: N = abs(st.x);
  const barb: N = sin(st.y.sub(au.mul(F.slope)).mul(TAU / F.barb)).mul(seen(F.barb, px)).toVar();
  const quill: N = under(au, F.quill, px).mul(smoothstep(F.quillOn[0], F.quillOn[1], info.w)).mul(one(smoothstep(0.7, 0.95, info.z)));
  const c: N = mix(col('featherDark'), col('featherGreen'), green).mul(barb.mul(F.show).add(1)).mul(mix(1, F.tip, smoothstep(0.45, 1, info.z))).mul(creased(info.w));
  return { c: mix(c, col('quill'), quill.mul(F.quillShow)), h: barb.mul(F.depth) };
}

// ---------------------------------------------------------------- the body and the head
/** The body's and the head's paint (`st`: the eyes' uv): flesh, lips, the eyes, brows and lashes, the dark cloth under the clothes, the boots' feet, the earrings. */
export function paintSkin(info: N, st: N): RangerPainted {
  const F = R.face, tag = tagOf(info), fold: N = creased(info.w).toVar();
  const cloth: N = is(tag, 'darkCloth').add(is(tag, 'boot')).toVar();
  // warm ear tips; every crease darker (the mouth's line is one)
  let c: N = mix(col('skin'), col('skinWarm'), info.z.mul(F.ear)).mul(fold);
  c = mix(c, col('lip').mul(fold), is(tag, 'lip'));
  // the eye: the white under the lid's shade, the iris with a dark rim, the pupil, a catch light on the same side in both
  const d: N = length(st.sub(0.5)).toVar(), disc = (r: number, at: N = d): N => one(smoothstep(r - F.soft, r + F.soft, at));
  let eye: N = mix(col('eyeWhite'), col('eyeShade'), smoothstep(F.shade[0], F.shade[1], st.y));
  eye = mix(eye, mix(col('iris'), col('irisRim'), smoothstep(F.irisR * F.rimFrom, F.irisR, d)), disc(F.irisR));
  eye = mix(eye, col('pupil'), disc(F.pupilR));
  eye = mix(eye, vec3(1), disc(F.glintR, length(st.sub(vec2(0.5 + F.glint[0], 0.5 + F.glint[1])))));
  c = mix(c, eye, is(tag, 'eyeWhite').add(is(tag, 'iris')));
  // brows and lashes are the hair's material on the head
  c = mix(c, col('brow').mul(fold), is(tag, 'hair'));
  c = mix(c, mix(col('darkCloth'), col('boot'), is(tag, 'boot')).mul(fold), cloth);
  c = mix(c, col('gold'), is(tag, 'gold'));
  return { albedo: mix(c, col('earring'), is(tag, 'earring')), wet: cloth };
}

// ---------------------------------------------------------------- hair
/** Blond hair: the locks are modelled, so the paint is light on a lock's ridge and dark between locks, with a band of sheen across them and a darker hairline. */
export function paintHair(info: N): RangerPainted {
  const H = R.hair, along: N = info.z;
  let c: N = mix(col('hairDark'), col('hair'), smoothstep(H.tone[0], H.tone[1], info.w));
  c = mix(c, col('hairSheen'), exp(sq(along.sub(H.sheen[0]).div(H.sheen[1])).negate()).mul(smoothstep(0.6, 1, info.w)).mul(H.sheenLevel));
  return { albedo: c.mul(mix(H.rootDark, 1, smoothstep(0, H.root, along))) };
}

// ---------------------------------------------------------------- the tunic and its panels
/** The cloth's paint (`st`: u round the body, v up it): the green tunic and the dark front panel in their weave, the light knotwork and the border line on their ornament surfaces. */
export function paintCloth(info: N, st: N, px: N, life: N): RangerPainted {
  const K = R.cloth, u: N = st.x, v: N = st.y, tag = tagOf(info), orn: N = info.y;
  const weave: N = sin(u.mul(TAU * K.threads[0])).mul(sin(v.mul(TAU * K.threads[1]))).mul(seen(0.5 / K.threads[1], px)).toVar();
  const cloth: N = mix(col('tunic'), col('darkCloth'), is(tag, 'darkCloth')).mul(weave.mul(K.weave).add(1)).mul(creased(info.w));
  // the plait: two strands swinging against each other, each passing under the other in turn
  const chest: N = step(K.chest.from, v).toVar(), amp: N = mix(K.amp, K.chest.amp, chest).toVar(), lam: N = mix(K.lam, K.chest.lam, chest).toVar();
  const cu: N = mix(fract(u.div(K.column).add(0.5)).sub(0.5).mul(K.column), abs(u).sub(K.chest.at), chest).toVar(), a: N = v.mul(TAU).div(lam).toVar(), s: N = sin(a).mul(amp).toVar();
  const lean: N = sqrt(sq(cos(a).mul(amp).mul(TAU).div(lam)).add(1)).toVar(), over: N = step(0, cos(a)).toVar();
  const d1: N = abs(cu.sub(s)).div(lean).toVar(), d2: N = abs(cu.add(s)).div(lean).toVar();
  const plait: N = max(under(d1, K.strand, px).mul(one(under(d2, K.strand * K.gap, px).mul(one(over)))), under(d2, K.strand, px).mul(one(under(d1, K.strand * K.gap, px).mul(over))));
  const rails: N = under(abs(abs(cu).sub(K.rail)), K.railW, px);
  const knot: N = max(max(plait, rails).mul(smoothstep(R.mask.on[0], R.mask.on[1], orn)), borderLine(orn)).mul(shows(px)).toVar();
  return { albedo: mix(cloth, col('knot'), knot), h: weave.mul(K.depth).add(knot.mul(K.thread)), emit: shimmer(knot.mul(K.glimmer), v.mul(K.runPer), life) };
}

// ---------------------------------------------------------------- leather, gold, gems
/** The leather part's paint: grained leather with a tooled groove round each ornament surface and the light vine on it, the boots, old gold, the gems, the boots' feather fringe. */
export function paintLeather(info: N, st: N, px: N, life: N): RangerPainted {
  const L = R.leather, Z = R.zones, u: N = st.x, v: N = st.y, tag = tagOf(info), orn: N = info.y;
  const leather: N = is(tag, 'leather').toVar(), gem: N = is(tag, 'gem').toVar(), green: N = is(tag, 'featherGreen').toVar(), plume: N = is(tag, 'featherDark').add(green).toVar();
  const hide: N = leather.add(is(tag, 'boot')).toVar(), g: N = fbm(vec3(u, v, tag).mul(L.grain)).toVar();
  let alb: N = mix(col('leather'), col('boot'), is(tag, 'boot')).mul(g.sub(0.5).mul(L.mottle).add(1)).mul(creased(info.w));
  alb = alb.mul(one(borderLine(orn).mul(L.groove)));
  // the vine: along a band's middle, up a panel's middle
  const tall: N = step(Z.tall, v).toVar(), row: N = fract(v.div(Z.row).add(0.5)).sub(0.5).mul(Z.row);
  const vn: N = vine(mix(u.mul(TAU / Z.band.lam), v.mul(TAU / Z.panel.lam), tall), mix(row, u, tall), mix(Z.band.amp, Z.panel.amp, tall), mix(Z.band.lam, Z.panel.lam, tall), px).toVar();
  const m: N = vn.x.mul(smoothstep(R.mask.on[0], R.mask.on[1], orn)).mul(leather).mul(shows(px)).toVar();
  alb = mix(alb, col('vine').mul(one(vn.y.mul(R.vine.ribDark))), m);
  alb = mix(alb, col('gold').mul(creased(info.w)), is(tag, 'gold'));
  alb = mix(alb, col('darkMetal'), is(tag, 'darkMetal'));
  alb = mix(alb, col('gem'), gem);
  const f = feather(info, st, px, green);
  return {
    albedo: mix(alb, f.c, plume), h: g.mul(L.depth).mul(seen(1 / L.grain, px)).mul(hide).add(m.mul(R.vine.depth)).add(f.h.mul(plume)),
    emit: shimmer(max(m, gem.mul(R.shimmer.gem)), mix(u, v, tall).mul(Z.runPer).mul(one(gem)), life), wet: hide.add(plume),
  };
}

// ---------------------------------------------------------------- the feather mantle
/** The mantle's paint: dark brown feathers and green-tinted ones over their bed, the round clasps of old gold and dark metal. */
export function paintMantle(info: N, st: N, px: N): RangerPainted {
  const tag = tagOf(info), gold: N = is(tag, 'gold').toVar(), metal: N = is(tag, 'darkMetal').toVar(), f = feather(info, st, px, is(tag, 'featherGreen'));
  return { albedo: mix(mix(f.c, col('gold'), gold), col('darkMetal'), metal), h: f.h.mul(one(gold.add(metal))), wet: one(gold.add(metal)) };
}

// ---------------------------------------------------------------- the cloak and the hoods
/** The cloak's and the hoods' paint (`st`: u across, v down or back): green wool, mottled, in a fine twill, darker in its folds; the lining darker still. */
export function paintCloak(info: N, st: N, px: N): RangerPainted {
  const K = R.cloak, lining: N = is(tagOf(info), 'lining').toVar();
  const twill: N = sin(st.x.add(st.y).mul(TAU / K.twill)).mul(seen(K.twill, px)).toVar();
  const c: N = mix(col('cloak'), col('lining'), lining).mul(fbm(vec3(st.x, st.y, 2).mul(K.cloud)).sub(0.5).mul(K.mottle).add(1)).mul(twill.mul(K.twillShow).add(1));
  // a lining's openness is 0: it has its own dark colour
  return { albedo: c.mul(creased(max(info.w, lining))).mul(mix(1, K.hem, smoothstep(K.hemFrom, 1, info.z))), h: twill.mul(K.twillDepth) };
}
