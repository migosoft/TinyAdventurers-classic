// The Paladin's paint in TSL (#493): aged forged steel (its colour, scratches, dents and recesses for skin/metal.ts' mirror), the rune
// lines on the plates' bands, burgundy mail, worn leather, the ivory tabard with its golden rune bands, the torn rear panels with their red
// marks, the crimson plume, and the bare head: a young man's stern face and short dark hair. Painted from each point's place on the
// resting body and its `info` (body.ts, plates.ts), so the paint sticks to the skin when the bones move.
//
// Cheap by rule, as the Ranger's: at most one `fbm` per fragment, no `voro`, no branch (masks multiply), no screen derivative: nodes.ts
// takes them at its top level and hands in `px`, the width of a pixel in builder units. A pattern finer than a pixel fades to its mean.
// Every colour is the one the view shows in full light (sRGB, as hex); every number of the look is in `PALADIN_PAINT`.
import { abs, clamp, dot, exp, float, floor, fract, length, max, min, mix, pow, sin, smoothstep, sqrt, step, texture, vec2, vec3 } from 'three/tsl';
import { DataTexture, LinearFilter, RedFormat, UnsignedByteType, type Texture } from 'three/webgpu';
import { RUNES } from '../../runes';
import { fbm, hash1, one, rgbOf, seen, sq, sstep, under, vnoise } from '../skin/nodes';
import { goldGrain } from '../skin/metal';
import { strokeField } from '../skin/strokes';
import { FACE, PALADIN_BUILD } from './body';
import { HELM_MAT } from './plates';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type V = readonly number[];

/** `BuiltDrawn.paint`, 4 floats: the clock (s), the rune lines (0 off, 1 on: the dev switch), how far a cast is (0 to 1), how wet (0 to 1). */
export const PAINT_OF = { clock: 0, runes: 1, cast: 2, wet: 3 } as const;

/** The rune strip's measures: the runes' box, texels per box unit, and the distance (box units) the strip's 255 stands for. */
export const RUNE_STRIP = { box: [8, 12] as const, px: 4, reach: 1.5 };

/** Every number of the Paladin's paint. Lengths in builder units (10 game px). */
export const PALADIN_PAINT = {
  colour: {
    // a silver-grey a little to the cool side: the mirror (skin/metal.ts) gives the steel its light
    steel: 0x9ca2aa, steelDark: 0x53565c, boss: 0xb0b4ba, rivet: 0x5d6066, slit: 0x040405,
    // the sun's gold (its grain and mirror: `METAL.gold`): warm and yellow, clear of the steel's silver; the shield's sun has the same (`GEAR_PAINT.colour.gold`)
    gold: 0xd9a431,
    mail: 0x62302b, mailDark: 0x2c1412, leather: 0x3e291b, belt: 0x6f5d30, strap: 0x2a1c13,
    tabard: 0xd9cfb3, thread: 0xa5731c, rear: 0xa79e89, mark: 0x93322b, dirt: 0x6b6352,
    plume: 0xc42b26, plumeDark: 0x7c1618,
    skin: 0xd0a083, skinWarm: 0xc2846c, stubble: 0x937a6a, lip: 0xa97262, mouth: 0x4b2924, brow: 0x2f2118,
    eyeWhite: 0xe4dfd6, iris: 0x4b3725, pupil: 0x0a0a0a, lid: 0x2a1a12, eyeFar: 0x2c1f18,
    hair: 0x3e2b1d, hairDark: 0x21150e, hairLight: 0x5e452f,
    hull: 0x14100c,
  },
  /** How much darker wet mail, leather, cloth, plume and hair are. */
  wet: 0.62,
  /** How far (builder units) along its normal the sun's shadow lookup lifts a point off the surface. */
  sunNudge: 0.05,
  steel: {
    /** The age's cloud (per unit) and how much it mottles the steel's colour. */
    age: 9, mottle: 0.16,
    /** How far round its number a part tag (`info.x / tag`) counts as a rivet's, the gold's or the slit's (`PLATE_MAT`, `HELM_MAT`: 3, 3.5, 4). */
    tagHalf: 0.25,
    /** Streaks: their grain across and along (per unit), their lean; between which noise values a streak rises; in which part of the age's cloud the scuffed patches lie. */
    streak: [34, 230], lean: 60, scratchAt: [0.64, 0.82], scuff: [0.38, 0.58],
    /** Dents: their size (per unit) and how deep (the mirror wobbles over them); pits: from which age value a soft dark pit shows, and how much. */
    dent: 15, dentDepth: 0.0035, pit: [0.66, 0.95], pitShow: 0.25,
    /** How much of a recess the dark tag, a rivet and the slit are; how far a boss is polished (its scratches' share). */
    dark: 0.85, rivet: 0.65, bossScratch: 0.3,
  },  /**
   * The rune lines on the plates' bands and the tabard's edges. `colour`: warm gold, linear light (the user, 2026-12-04: golden, a little brighter); `peak`: its light at a pulse's peak (before the cast's
   * doubling), `rest`: the share of it between pulses, `gain`: the glow's gain, `speed` (rad/s), `sharp` and `runs` (pulses along one
   * band): the travelling pulse; `cap`: the brightness no rune lifts a pixel over (under the bloom's threshold).
   * `count`: runes along a short band (gorget, pauldron layer, greave) and along the breastplate's rim, which is `breast` (y from, to; |x| under).
   * `fill`: the share of its cell a rune takes along and across the band; `half`: a stroke's half width (box units); `line`: the thin
   * line under the runes (its place across the band, its half width); `band`: a band's width; `far`: between which pixel widths the
   * runes melt into one faint line, `farShow`: that line's level; `groove`: how much of a recess a lit stroke is (its steel is dark, so
   * the light reads by brightness); `gap`: the least the rune's colour lies above the steel's in relative luminance.
   */
  rune: {
    colour: [1, 0.85, 0.42], peak: 0.38, rest: 0.4, gain: 1, speed: 0.9, sharp: 3, runs: 2, cap: 0.9,
    count: [15, 38], breast: [1.1, 1.4, 0.21], fill: [0.62, 0.7], half: 0.55, line: [0.1, 0.0012], band: 0.03, far: [0.006, 0.02], farShow: 0.4, groove: 0.9, gap: 0.25,
  },
  /**
   * The sun's glimmer: warm gold light in the paint of the sun's gold (chest and shield), a slow wave that wanders over it. `colour`:
   * linear light; `peak`: its light at a wave's crest, `rest`: the share of it between crests; `speed` (rad/s), `waves` (per builder
   * unit across the sun) and `sharp`: the wave. It goes through the rune lines' cap (`rune.cap`), stands still with the paint's clock
   * (Frozen, Petrified) and is off with the rune lines (`PAINT_OF.runes`). No scene light, no halo.
   */
  glimmer: { colour: [1, 0.74, 0.3], peak: 0.11, rest: 0.4, speed: 0.6, waves: 3.5, sharp: 2 },
  mail: {
    /** The rings' size, how much they show; the leather's grain (per unit), how much it mottles, how high it stands; the worn edges' cloud. */
    ring: 0.011, show: 0.45, depth: 0.0008, grain: 40, mottle: 0.4, grainDepth: 0.001,
  },
  cloth: {
    /** Threads across and down (per uv unit), how much the weave shows and stands out; the stains' cloud (across, down) and how much it mottles. */
    threads: [90, 150], weave: 0.07, depth: 0.0003, cloud: [5, 7], mottle: 0.22,
    /** How dark the lining is; from which v the hem is dirty and how much (tabard, rear). */
    lining: 0.7, dirtFrom: 0.55, dirt: [0.3, 0.55],
    /**
     * The tabard's rune bands (the user, 2026-12-04; they took the two red stripes' place): `hem` the band along the lower edge (v from,
     * to) with `hemN` runes across the tabard; `side` the band down each side (its distance from the side edge as a share of the width:
     * from, to) between the heights `sideV` with `sideN` runes; `glow`: the share of the plates' rune light the thread gives; `show`:
     * how many times a plate's the band's level is (capped at 1), so from afar it is a clear golden band on the ivory.
     */
    runes: { hem: [0.85, 0.945], hemN: 7, side: [0.03, 0.115], sideV: [0.1, 0.83], sideN: 22, glow: 0.7, show: 2.3 },
    /** How far the edges of the rear panels' marks wander (waves across, their depth, the cloud's share); the tabard's length and its width at the hem. */
    wander: [3, 0.003, 0.008], tabardLong: 0.57, tabardWide: 0.25,
    /** The rear panels' red marks: the band they lie in (v from, to), dashes across a panel, from which noise value a dash shows. */
    marks: [0.8, 0.86], markN: 3.5, markAt: 0.6, rearLong: 0.85,
    /** The torn lower edge: notches across, how deep (a share of v; tabard, rear), between which noise values a notch opens. */
    tearN: 9, tear: [0.012, 0.09], tearAt: [0.3, 0.85],
  },
  plume: {
    /** Strands across a strip, their streaks' length; how dark the root is and to which v; the lining. */
    strands: 26, streak: 2.5, rootDark: 0.7, root: 0.12, lining: 0.75,
    /** The torn tip: notches across, how deep; the slits: how many across a strip, from which v they open, their greatest width (a share of a slit's cell). */
    tearN: 5, tear: 0.16, slits: 3, slitFrom: 0.45, slitW: 0.3,
    /** Between which noise values the strands change from dark to light, and a tear's notch opens. */
    strandAt: [0.15, 0.75], tearAt: [0.3, 0.8],
  },
  face: {
    /** The face's side of the head, from z (soft, from and to). */
    front: [0.035, 0.06],
    /** Soft balls (centre, radii) on the half face: the cheek's warmth, the shade under the cheekbone, the eye socket (off the eye), the jaw's stubble. */
    blushAt: [[0.047, 1.652, 0.07], [0.022, 0.016, 0.03]], cheekAt: [[0.053, 1.637, 0.05], [0.02, 0.016, 0.03]], socketAt: [[0, 0.004, 0], [0.02, 0.012, 0.03]],
    stubbleAt: [[0.02, 1.607, 0.07], [0.059, 0.03, 0.06]],
    blush: 0.3, cheek: 0.25, socket: 0.3, stubble: 0.45,
    /** The eyes: half width, the lids' heights over and under the middle (a heavy upper lid: the look is stern). */
    eyeW: 0.0115, lidUp: 0.0036, lidLow: 0.003,
    /** How much lower an eye's outer corner lies than its inner one, per unit outward: the game's camera looks down on the round face and lifts the outer corners, which read as angled (the user, 2026-12-04); the brows' outer ends are lowered the same way in `brow`. */
    tilt: 0.12,
    /** The iris: its middle in the eye, its radius, the pupil's; the catch light off the iris' middle and its radius; the lash line's width. */
    iris: [-0.0004, 0.0002], irisR: 0.0037, pupilR: 0.0015, glint: [0.0012, 0.0013], glintR: 0.0007, lash: 0.0012,
    /** The brows on the half face (x, y): from the inner end to the outer, which lies a little lower (the user, 2026-12-04: less angled; see `tilt`); half widths at the two ends. */
    brow: [[0.013, 1.6985], [0.055, 1.6935]], browW: [0.0032, 0.002],
    /** The mouth: half width, how far its corners lie under its middle, the line's half width, the lips' heights (upper, lower), how much of the lip colour shows. */
    mouthW: 0.0165, mouthDown: 0.0012, mouthLine: 0.001, lip: [0.0026, 0.004], lipTone: 0.4,
    /** From afar (a pixel between these widths) each eye with its brow is one dark mark of these half sizes, this dark. */
    far: [0.003, 0.007], mark: [0.014, 0.008], markUp: 0.004, markDark: 0.8,
  },
  hair: {
    /** From which `info.z` (along a lock; 0 on the cap under the locks) a lock's own tone shows (soft, from and to). */
    root: [0.04, 0.3],
    /** The tones: the cap between the locks, a lock's edge, its ridge; how much a lock's tone differs from its neighbours' and over how short a way (per unit). */
    cap: 0.12, edge: 0.3, ridge: 0.66, vary: 0.4, own: 38,
    /** Strands along a lock: how many across it, how long (per lock), a strand's width (what a pixel fades it by), how much they show and stand out. */
    strands: 7, along: 2.2, strandW: 0.003, show: 0.5, depth: 0.0006,
    /** Between which tones the hair goes from dark to its colour (from, to) and on to its light (from, to). */
    tone: [0.2, 0.5, 0.6, 0.95],
  },
} as const;
const R = PALADIN_PAINT, BUILD = PALADIN_BUILD;
const TAU = 2 * Math.PI;

export { rgbOf };
const col = (k: keyof typeof R.colour): N => vec3(...rgbOf(R.colour[k]));
const v3 = (a: V): N => vec3(a[0], a[1], a[2]);
/** exp(-|(q - c) / r|^2): how much a point lies in a soft ball. */
const ball = (q: N, c: V, r: V): N => { const d: N = q.sub(v3(c)).div(v3(r)); return exp(dot(d, d).negate()); };
/** How far `q` is from the stroke a to b, and how far along it (0 to 1). */
function stroke(q: N, a: V, b: V): { d: N; t: N } {
  const e = [b[0] - a[0], b[1] - a[1]], w: N = q.sub(vec2(a[0], a[1])).toVar();
  const t: N = clamp(dot(w, vec2(e[0], e[1])).div(e[0] * e[0] + e[1] * e[1]), 0, 1).toVar();
  return { d: length(w.sub(vec2(e[0], e[1]).mul(t))), t };
}
/** 1 where the tag (`info.x / tag`) is `t`. */
const is = (tag: N, t: number): N => step(t - 0.5, tag).mul(step(tag, t + 0.5));

/**
 * What a part's paint hands to nodes.ts: the colour in full light, the relief's height (builder units), the rune's light (linear),
 * `keep` under 0.5 where the cloth is torn away, `wet` how much of a wet Paladin's darkening the point takes (absent: all of it), and
 * for steel what skin/metal.ts takes: `scratch` (0..1, 0.5 none) and `recess` (0..1).
 */
export interface PaladinPainted { albedo: N; h?: N; emit?: N; keep?: N; wet?: N; metal?: { scratch: N; recess: N; /** How much of the point is steel (the gear's parts mix materials); absent: all of it. */ share?: N; /** How much of it is the sun's matte gold (`METAL.gold`). */ gold?: N } }

let strip: DataTexture | null = null;
/** The runes as a distance strip (`strokeField`), one cell per rune side by side: made once, shared by every Paladin. */
export function runeStrip(): Texture {
  if (strip) return strip;
  const f = strokeField(RUNES, RUNE_STRIP.box, RUNE_STRIP.px, RUNE_STRIP.reach);
  strip = new DataTexture(f.data, f.w, f.h, RedFormat, UnsignedByteType);
  strip.magFilter = strip.minFilter = LinearFilter;
  strip.needsUpdate = true;
  return strip;
}

// ---------------------------------------------------------------- steel, the rune lines
/**
 * How much of a rune line the point is (0..1): on a band (`on` 1), `n` runes in a row `along` it (0 to 1), read `across` it (0 to 1),
 * over a thin line; from afar one faint line. `band`: the band's width (builder units; the plates' without).
 */
function runeBand(along: N, across: N, n: N, on: N, px: N, band: N | number = R.rune.band): N {
  const U = R.rune, w: N = across, wide: N = float(band);
  const s: N = along.mul(n).toVar(), k: N = floor(s), fu: N = fract(s).sub(0.5).toVar(), fw: N = w.sub(0.5).toVar();
  const inside: N = step(abs(fu), U.fill[0] / 2).mul(step(abs(fw), U.fill[1] / 2)).toVar();
  const glyph: N = min(floor(hash1(vec3(k, n, 7.3)).mul(RUNES.length)), RUNES.length - 1);
  const at: N = vec2(glyph.add(clamp(fu.div(U.fill[0]).add(0.5), 0, 1)).div(RUNES.length), clamp(float(0.5).sub(fw.div(U.fill[1])), 0, 1));
  // an explicit level: the cells jump along the band, and the strip has no mips
  const d: N = (texture(runeStrip(), at) as N).level(0).r.mul(RUNE_STRIP.reach);
  // a box unit on the band (builder units)
  const unit: N = wide.mul(U.fill[1] / RUNE_STRIP.box[1]);
  const near: N = max(under(d, U.half, px.div(unit)).mul(inside), under(abs(w.sub(U.line[0])).mul(wide), U.line[1], px));
  const far: N = step(abs(fw), U.fill[1] / 2).mul(U.farShow);
  return mix(near, far, smoothstep(U.far[0], U.far[1], px)).mul(step(0.98, on));
}
/** The plates' rune lines: on a band (`info.y` 1), along it by `info.z`, across by `info.w`; more runes along the breastplate's long rim. */
function runeMask(p: N, info: N, px: N): N {
  const U = R.rune, n: N = mix(float(U.count[0]), float(U.count[1]), step(U.breast[0], p.y).mul(step(p.y, U.breast[1])).mul(step(abs(p.x), U.breast[2]))).toVar();
  return runeBand(info.z, info.w, n, info.y, px);
}

/** The rune's light where `mask` is: a slow pulse that travels along the band, brighter through a cast. `life`: `PAINT_OF`. */
function runeLight(mask: N, along: N, life: N): N {
  const U = R.rune, pulse: N = pow(sin(along.mul(TAU * U.runs).sub(life.x.mul(U.speed))).mul(0.5).add(0.5), U.sharp);
  return v3(U.colour).mul(mask.mul(mix(U.rest, 1, pulse)).mul(U.peak).mul(clamp(life.y, 0, 1)).mul(clamp(life.z, 0, 1).add(1)));
}

/** The sun's glimmer (`PALADIN_PAINT.glimmer`) where `gold` is, at the place `q` on the resting surface (builder units). `life`: `PAINT_OF`. */
export function sunGlimmer(gold: N, q: N, life: N): N {
  const G = R.glimmer, wave: N = pow(sin(q.x.add(q.y).mul(TAU * G.waves).sub(life.x.mul(G.speed))).mul(0.5).add(0.5), G.sharp);
  return v3(G.colour).mul(gold.mul(mix(G.rest, 1, wave)).mul(G.peak).mul(clamp(life.y, 0, 1)));
}

/**
 * The Paladin's rune lines for the shared gear's paint (`GearArms.rune` of ../gear/paint.ts; the shield's rim): the same strip, pulse
 * and groove as on the plates. `life`: `PAINT_OF`.
 */
export const gearRunes = (life: N) => (along: N, across: N, count: number, on: N, px: N): { groove: N; emit: N } => {
  const m: N = runeBand(along, across, float(count), on, px).toVar();
  return { groove: m.mul(clamp(life.y, 0, 1)).mul(R.rune.groove), emit: runeLight(m, along, life) };
};

/** The plates' and the helmet's paint: aged steel with scuffed patches, dents and pits, the dark recesses, bosses and rivets, the black sight slit, the rune lines, the sun's matte gold on the breastplate. */
export function paintPlate(p: N, info: N, px: N, life: N): PaladinPainted {
  const S = R.steel, tag: N = info.x.div(BUILD.tag).toVar();
  const near = (t: number): N => step(t - S.tagHalf, tag).mul(step(tag, t + S.tagHalf));
  const dark: N = is(tag, 1).toVar(), boss: N = is(tag, 2).toVar(), rivet: N = near(HELM_MAT.rivet).toVar(), gold: N = near(HELM_MAT.gold).toVar(), slit: N = near(HELM_MAT.slit).toVar();
  const grain = goldGrain(p, px);
  const age: N = fbm(p.mul(S.age)).toVar();
  // streaks across the plates, only in the scuffed patches: most of the steel is clean
  const sv: N = vnoise(vec3(p.x.mul(S.streak[0]).add(p.y.mul(S.lean)), p.y.mul(S.streak[1]), p.z.mul(S.streak[0]))).toVar();
  const scuffed: N = smoothstep(S.scuff[0], S.scuff[1], age).mul(seen(1 / S.streak[1], px)).mul(mix(1, S.bossScratch, boss));
  const scratch: N = sstep(S.scratchAt[0], S.scratchAt[1], sv).sub(sstep(1 - S.scratchAt[0], 1 - S.scratchAt[1], sv)).mul(scuffed).mul(0.5).add(0.5);
  const dent: N = vnoise(p.mul(S.dent).add(11.3)).mul(seen(1 / S.dent, px));
  const pit: N = smoothstep(S.pit[0], S.pit[1], age).mul(S.pitShow);
  const runes: N = runeMask(p, info, px).toVar();
  let alb: N = col('steel').mul(age.sub(0.5).mul(S.mottle).add(1));
  alb = mix(mix(mix(mix(mix(alb, col('steelDark'), dark), col('boss'), boss), col('rivet'), rivet), col('slit'), slit), col('gold').mul(grain.tone), gold);
  // a lit rune is cut into the steel: its groove mirrors nothing (and with the runes off there is none); the gold has neither pit nor rune
  const recess: N = max(max(max(dark.mul(S.dark), rivet.mul(S.rivet)), max(slit, pit.mul(one(gold)))), runes.mul(clamp(life.y, 0, 1)).mul(R.rune.groove));
  return { albedo: alb, h: mix(dent.mul(S.dentDepth), grain.h, gold), emit: runeLight(runes, info.z, life).add(sunGlimmer(gold, p, life)), wet: float(0), metal: { scratch: mix(scratch, grain.scratch, gold), recess, gold } };
}

// ---------------------------------------------------------------- mail and leather
/** The part `mail`: burgundy-brown mail in rings, dark worn leather, the thick olive-brown belt, dark straps. */
export function paintMail(p: N, info: N, px: N): PaladinPainted {
  const M = R.mail, tag: N = info.x.div(BUILD.tag).toVar(), mail: N = step(tag, 0.5).toVar();
  const g: N = fbm(p.mul(M.grain)).toVar();
  // rings: rows that alternate, darker in the gaps
  const ring: N = sin(p.y.mul(TAU / M.ring)).mul(sin(p.x.add(p.z).mul(TAU / M.ring))).mul(seen(M.ring, px)).toVar();
  const linked: N = mix(col('mailDark'), col('mail'), ring.mul(M.show).add(0.5 + M.show / 2));
  const hide: N = mix(mix(col('leather'), col('belt'), is(tag, 2)), col('strap'), step(2.5, tag)).mul(g.sub(0.5).mul(M.mottle).add(1));
  return { albedo: mix(hide, linked, mail), h: mix(g.mul(M.grainDepth).mul(seen(1 / M.grain, px)), ring.mul(M.depth), mail) };
}

// ---------------------------------------------------------------- the tabard and the rear panels
/**
 * The cloth's paint (`st`: u across a piece, v from the belt to the hem; `info.w` 1 on the outer face): the ivory tabard with a band of
 * golden runes along its lower edge and a narrower one down each side, the beige-grey rear panels with red marks and a torn hem.
 * `life`: `PAINT_OF` (the runes' light).
 */
export function paintCloth(p: N, info: N, st: N, px: N, life: N): PaladinPainted {
  const K = R.cloth, u: N = st.x, v: N = st.y, rear: N = step(0.5, info.x.div(BUILD.tag)).toVar(), outer: N = step(0.5, info.w).toVar();
  const weave: N = sin(u.mul(TAU * K.threads[0])).mul(sin(v.mul(TAU * K.threads[1]))).mul(seen(0.5 / K.threads[1], px)).toVar();
  // each piece has its own stains (the panels share their uv: the place across the body tells them apart)
  const cloud: N = fbm(vec3(u.mul(K.cloud[0]), v.mul(K.cloud[1]), p.x.mul(9))).toVar();
  // the tabard's rune bands, embroidered in gold thread on its outer face: one along the hem, a narrower one down each side; one read
  // of the strip serves both (a point lies in one band at most)
  const E = K.runes, edge: N = min(u, one(u)).toVar();
  const inHem: N = step(E.hem[0], v).mul(step(v, E.hem[1])).toVar();
  const inSide: N = step(E.side[0], edge).mul(step(edge, E.side[1])).mul(step(E.sideV[0], v)).mul(step(v, E.sideV[1])).toVar();
  const hemWide = (E.hem[1] - E.hem[0]) * K.tabardLong, sideWide = (E.side[1] - E.side[0]) * K.tabardWide;
  // across: 1 at the cloth's edge, as on a plate's rim
  const across: N = mix(v.sub(E.hem[0]).div(E.hem[1] - E.hem[0]), one(edge.sub(E.side[0]).div(E.side[1] - E.side[0])), inSide);
  const along: N = mix(u, v.sub(E.sideV[0]).div(E.sideV[1] - E.sideV[0]), inSide).toVar();
  const runes: N = runeBand(along, across, mix(float(E.hemN), float(E.sideN), inSide), max(inHem, inSide).mul(one(rear)).mul(outer), px, mix(float(hemWide), float(sideWide), inSide))
    .mul(E.show).min(1).mul(clamp(life.y, 0, 1)).toVar();
  // the rear panels' marks are painted by hand: their edges wander
  const wander: N = sin(u.mul(TAU * K.wander[0])).mul(K.wander[1]).add(cloud.sub(0.5).mul(K.wander[2]));
  // the panels' marks: short red dashes near the hem
  const dash: N = step(K.markAt, vnoise(vec3(u.mul(K.markN).add(p.x.mul(31)), 3.3, 0.7)));
  const marks: N = under(abs(v.add(wander).sub((K.marks[0] + K.marks[1]) / 2)).mul(K.rearLong), ((K.marks[1] - K.marks[0]) / 2) * K.rearLong, px).mul(dash);
  const dye: N = mix(mix(col('tabard'), col('thread'), runes), mix(col('rear'), col('mark'), marks), rear);
  // worn: stains, a dirty hem, the lining darker
  const dirt: N = smoothstep(K.dirtFrom, 1, v).mul(mix(K.dirt[0], K.dirt[1], rear)).mul(cloud.add(0.5));
  const alb: N = mix(dye.mul(cloud.sub(0.5).mul(K.mottle).add(1)), col('dirt'), clamp(dirt, 0, 1)).mul(weave.mul(K.weave).add(1)).mul(mix(K.lining, 1, outer));
  // the torn lower edge: notches of uneven depth
  const notch: N = sstep(K.tearAt[0], K.tearAt[1], vnoise(vec3(u.mul(K.tearN), p.x.mul(23), 5.1))).mul(mix(K.tear[0], K.tear[1], rear));
  return { albedo: alb, h: weave.mul(K.depth), keep: step(v, one(notch)), emit: runeLight(runes, along, life).mul(E.glow) };
}

// ---------------------------------------------------------------- the plume
/** The plume's paint (`st`: u across a strip, v from the holder to the tip): crimson cloth in strands, slit and torn toward the tip. */
export function paintPlume(p: N, info: N, st: N, px: N): PaladinPainted {
  const F = R.plume, u: N = st.x, v: N = st.y, own: N = p.x.mul(40);
  const strands: N = vnoise(vec3(u.mul(F.strands).add(own), v.mul(F.streak), 1.3)).toVar();
  const alb: N = mix(col('plumeDark'), col('plume'), smoothstep(F.strandAt[0], F.strandAt[1], mix(float(0.5), strands, seen(1 / F.strands / 8, px))))
    .mul(mix(F.rootDark, 1, smoothstep(0, F.root, v))).mul(mix(F.lining, 1, step(0.5, info.w)));
  // slits that open toward the tip, and a torn tip
  const cell: N = abs(fract(u.mul(F.slits).add(vnoise(vec3(own, v.mul(3), 4.4)).mul(0.6))).sub(0.5));
  const slit: N = step(cell, smoothstep(F.slitFrom, 1, v).mul(F.slitW / 2));
  const notch: N = sstep(F.tearAt[0], F.tearAt[1], vnoise(vec3(u.mul(F.tearN), own, 9.2))).mul(F.tear);
  return { albedo: alb, keep: step(v, one(notch)).mul(one(slit)) };
}

// ---------------------------------------------------------------- the bare head
/** The bare head's paint: flesh with shaded hollows and a shadow of stubble, low heavy brows, dark eyes, a straight thin mouth. */
export function paintHead(p: N, px: N): PaladinPainted {
  const F = R.face, E = FACE.eyeL, M = FACE.mouth;
  const ax: N = abs(p.x).toVar(), q: N = vec3(ax, p.y, p.z).toVar(), q2: N = vec2(ax, p.y).toVar();
  const front: N = smoothstep(F.front[0], F.front[1], p.z).toVar(), far: N = smoothstep(F.far[0], F.far[1], px).toVar();
  let flesh: N = mix(col('skin'), col('skinWarm'), ball(q, F.blushAt[0], F.blushAt[1]).mul(F.blush).mul(front));
  flesh = mix(flesh, col('stubble'), ball(q, F.stubbleAt[0], F.stubbleAt[1]).mul(F.stubble).mul(front));
  const hollow: N = max(ball(q, F.cheekAt[0], F.cheekAt[1]).mul(F.cheek), ball(q, [E[0] + F.socketAt[0][0], E[1] + F.socketAt[0][1], E[2] + F.socketAt[0][2]], F.socketAt[1]).mul(F.socket)).mul(front);
  flesh = flesh.mul(one(hollow));

  // the eye under a heavy lid: the white, a dark iris, the pupil, a catch light on the same side in both
  const ex: N = ax.sub(E[0]).toVar(), ey: N = p.y.sub(E[1]).add(ex.mul(F.tilt)).toVar();
  const arch: N = one(sq(ex.div(F.eyeW))).toVar(), inW: N = step(abs(ex), F.eyeW).toVar();
  const up: N = ey.sub(arch.mul(F.lidUp)).toVar(), low: N = arch.mul(-F.lidLow).sub(ey).toVar();
  const di: N = length(vec2(ex.sub(F.iris[0]), ey.sub(F.iris[1]))).toVar();
  let eye: N = mix(col('eyeWhite'), col('iris'), under(di, F.irisR, px));
  eye = mix(eye, col('pupil'), under(di, F.pupilR, px));
  const gl: N = vec2(p.x.sub(p.x.sign().mul(E[0] + F.iris[0])).sub(F.glint[0]), ey.sub(F.iris[1] + F.glint[1]));
  eye = mix(eye, vec3(1), under(length(gl), F.glintR, px));
  const inEye: N = under(max(up, low), 0, px).mul(inW).mul(one(far));
  const lash: N = under(abs(up.sub(F.lash * 0.5)), F.lash * 0.5, px).mul(inW);
  // the brow: low over the eye, its inner end lower still
  const brow = stroke(q2, F.brow[0], F.brow[1]);
  const brows: N = under(brow.d, mix(F.browW[0], F.browW[1], brow.t), px);
  // the mouth: a straight line whose corners turn down a little, thin lips
  const mx: N = p.x.div(F.mouthW).toVar(), span: N = max(one(sq(mx)), 0).toVar(), my: N = p.y.sub(M[1]).add(sq(mx).mul(F.mouthDown)).toVar();
  const inM: N = one(smoothstep(0.92, 1.05, abs(mx))).toVar();
  const line: N = under(abs(my), sqrt(span).mul(F.mouthLine), px).mul(inM);
  const lips: N = max(under(my, span.mul(F.lip[0]), px).mul(step(0, my)), under(my.negate(), span.mul(F.lip[1]), px).mul(step(my, 0))).mul(inM).mul(F.lipTone);

  let face: N = mix(flesh, col('lip'), lips);
  face = mix(face, col('mouth'), line);
  face = mix(face, eye, inEye);
  face = mix(face, col('lid'), lash.mul(one(far)));
  face = mix(face, col('brow'), brows);
  // from afar each eye with its brow is one dark mark
  face = mix(face, col('eyeFar'), ball(vec3(ax, p.y, 0), [E[0], E[1] + F.markUp, 0], [F.mark[0], F.mark[1], 1]).mul(far).mul(F.markDark));
  return { albedo: mix(flesh, face, front), wet: float(0) };
}

/**
 * Short dark brown hair in tousled locks (the shapes are body.py's `build_locks`): the cap under them dark, each lock (`info.z` along
 * it, 0 on the cap; `info.w` across it) lighter along its ridge, in a tone of its own, with strands along it.
 */
export function paintHair(p: N, info: N, px: N): PaladinPainted {
  const H = R.hair, lock: N = smoothstep(H.root[0], H.root[1], info.z).toVar(), ridge: N = one(abs(info.w.mul(2).sub(1)));
  const own: N = vnoise(p.mul(H.own)).toVar();
  const strand: N = vnoise(vec3(info.w.mul(H.strands).add(own.mul(9)), info.z.mul(H.along), 3.7)).sub(0.5).mul(seen(H.strandW, px)).mul(lock).toVar();
  const t: N = mix(float(H.cap), mix(float(H.edge), float(H.ridge), ridge).add(own.sub(0.5).mul(H.vary)).add(strand.mul(H.show)), lock);
  return { albedo: mix(mix(col('hairDark'), col('hair'), smoothstep(H.tone[0], H.tone[1], t)), col('hairLight'), smoothstep(H.tone[2], H.tone[3], t)), h: strand.mul(H.depth) };
}
