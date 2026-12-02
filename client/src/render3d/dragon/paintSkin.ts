// The paint of the dragon's body and of its horns, thorns, teeth and claws (#377), in TSL: small scales laid on the resting skin (so they
// never slide when the bones move), gradients of colour (a dark back through the flank to a pale underside, darker toward the tail's tip
// and the feet), the belly's plates with dark seams whose middle glows in waves running to the head, the mouth, the throat's charge and
// the slit eye. Colours are the look spike's (#358), as the view shows them. Nothing here is light or shadow: the game's light does that.
//
// Every colour and count comes from `PALETTE[kind]`; the code has no branch by kind. Its own file (with the pose's uniforms) because
// the paint files build their shader functions when they load, before nodes.ts has.
import { Vector2, type Vector4 } from 'three/webgpu';
import { Loop, If, abs, clamp, dFdx, dFdy, dot, float, floor, fract, fwidth, length, max, min, mix, normalize, pow, select, sign, sin, smoothstep, sqrt, step, uniform, vec2, vec3 } from 'three/tsl';
import { fn, hash1, hash3, vnoise, type Painted } from '../skin/nodes';
import { BELLY_PERIOD, BELLY_SWEEP } from './body';
import type { DragonKind } from './look';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;
type V = readonly [number, number, number];

/** `life`: the figure's clock s, the breath 0..1 (above 1 before a fire breath), the webbing's belly -1..1, 1 alive .. 0 dead; `glow`: belly, throat, mouth, eyes 0..1; `gaze`: to the left, down, the left wing's fold, the right wing's (1 folded). */
export interface PoseUniforms { life: { value: Vector4 }; glow: { value: Vector4 }; gaze: { value: Vector4 } }

/** A kind's colours (as the view shows them) and the counts of its wings' damage. */
export interface Palette {
  /** The scales; `back`: what the back's are multiplied by; `drift`: which channels a scale's random warmth goes to. */
  skin: V; back: V; drift: V;
  /**
   * `between`: what the bare skin between two scales is multiplied by (pigment, as on a lizard: the thin line where no scale lies; it
   * is the same from every side and under every light). `vary`: how far one scale's brightness lies from another's.
   */
  between: V; vary: number;
  /**
   * More pigment (the user, 2026-12-02: the three looked too plain): what the scales along the spine's line are multiplied by
   * (`ridge`), and the darker patches and the saddles across the back (`mottle`).
   */
  ridge: V; mottle: V;
  /** The belly's plates, and their seams' glow. */
  belly: V; seam: V;
  /** Thorns root to point, horns, claws, teeth. */
  thornRoot: V; thorn: V; thornTip: V; horn: V; claw: V; tooth: V;
  /** The mouth's inside, and its light while a breath charges and runs. */
  mouth: V; fire: V;
  /** The eye, from the slit outward. */
  eyeIn: V; eyeOut: V;
  /** The wing: its arm and fingers, the webbing in a panel's middle and toward its edge, the light that comes through it, the skin of spine webs and frill. */
  arm: V; wingMid: V; wingEdge: V; thin: V; web: V;
  /**
   * A light of the kind's own that its paint is also shown in, whatever the room's light (0: none). The white dragon keeps its cold
   * with it: a torch's orange light alone shows white scales cream in its reach and olive-brown at its edge. It is part of the glow
   * (a stone dragon has none), and no shade: the same on every side.
   */
  cold: V;
  /**
   * A metal's sheen (0: matt): how strongly the skin answers in `shine` where it turns from the camera and where it faces it
   * (`sheened`). Only gold has one. It is added to the colour the room's light falls on, so it is that light's and dark in the dark.
   */
  sheen: number; shine: V;
  /** Ridges along the horns (0: none): how strongly they show, as relief and as darker grooves. The red dragon's blade horns have them (#484). */
  hornRidge: number;
  /** The webbing's damage the paint cuts: holes and rips a wing, and the seed they are scattered by. */
  tears: { holes: number; rips: number; seed: number };
}

// Each tuned by eye on the real card, in the hall's torch light and the work light. The three are told apart by lightness first
// (white lightest, red darkest), then by hue: red is fire, white is ice (nothing of it is warm), gold is fire in yellow.
export const PALETTE: Record<DragonKind, Palette> = {
  red: {
    skin: [0.74, 0.12, 0.075], back: [0.5, 0.42, 0.45], drift: [1, 1.6, 0], between: [0.62, 0.62, 0.62], vary: 0.34, ridge: [0.5, 0.42, 0.45], mottle: [0.62, 0.5, 0.52],
    belly: [0.8, 0.54, 0.22], seam: [1, 0.3, 0.06],
    thornRoot: [0.3, 0.135, 0.068], thorn: [0.66, 0.3, 0.15], thornTip: [0.2, 0.08, 0.06], horn: [0.27, 0.15, 0.1], claw: [0.15, 0.1, 0.09], tooth: [0.93, 0.87, 0.7],
    mouth: [0.3, 0.05, 0.04], fire: [1, 0.58, 0.14],
    eyeIn: [1, 0.86, 0.36], eyeOut: [0.74, 0.1, 0.04],
    arm: [0.52, 0.09, 0.07], wingMid: [0.9, 0.34, 0.13], wingEdge: [0.5, 0.08, 0.07], thin: [1, 0.42, 0.12], web: [0.8, 0.3, 0.12],
    cold: [0, 0, 0], sheen: 0, shine: [0, 0, 0], hornRidge: 1, tears: { holes: 4, rips: 1, seed: 0 },
  },
  white: {
    skin: [0.93, 0.96, 1], back: [0.66, 0.81, 0.98], drift: [0, 0.7, 1.5], between: [0.7, 0.84, 1], vary: 0.2, ridge: [0.6, 0.76, 0.96], mottle: [0.72, 0.85, 1],
    belly: [0.6, 0.76, 0.93], seam: [0.2, 0.88, 1],
    thornRoot: [0.46, 0.68, 0.96], thorn: [0.92, 0.97, 1], thornTip: [0.72, 0.9, 1], horn: [0.5, 0.66, 0.9], claw: [0.26, 0.34, 0.48], tooth: [0.96, 0.97, 1],
    mouth: [0.16, 0.24, 0.45], fire: [0.55, 0.9, 1],
    eyeIn: [0.85, 0.97, 1], eyeOut: [0.1, 0.38, 0.85],
    arm: [0.7, 0.8, 0.93], wingMid: [0.84, 0.92, 1], wingEdge: [0.34, 0.5, 0.74], thin: [0.5, 0.8, 1], web: [0.72, 0.84, 0.97],
    cold: [0.018, 0.085, 0.19], sheen: 0, shine: [0, 0, 0], hornRidge: 0, tears: { holes: 1, rips: 0, seed: 500 },
  },
  gold: {
    skin: [0.92, 0.66, 0.16], back: [0.84, 0.72, 0.5], drift: [0.5, 1.5, 1.2], between: [0.74, 0.54, 0.28], vary: 0.42, ridge: [0.72, 0.58, 0.4], mottle: [0.8, 0.64, 0.42],
    belly: [0.96, 0.84, 0.48], seam: [1, 0.86, 0.3],
    thornRoot: [0.5, 0.3, 0.08], thorn: [0.94, 0.74, 0.28], thornTip: [0.55, 0.3, 0.07], horn: [0.52, 0.36, 0.13], claw: [0.27, 0.18, 0.08], tooth: [0.96, 0.92, 0.8],
    mouth: [0.38, 0.14, 0.05], fire: [1, 0.82, 0.3],
    eyeIn: [1, 0.95, 0.55], eyeOut: [0.82, 0.4, 0.04],
    arm: [0.68, 0.46, 0.1], wingMid: [0.95, 0.72, 0.24], wingEdge: [0.55, 0.32, 0.07], thin: [1, 0.8, 0.3], web: [0.93, 0.66, 0.2],
    cold: [0, 0, 0], sheen: 1, shine: [1, 0.9, 0.55], hornRidge: 0, tears: { holes: 1, rips: 1, seed: 1300 },
  },
};

export const v3 = (a: readonly number[]): N => vec3(a[0], a[1], a[2]);
export const one = (x: N): N => float(1).sub(x);

/**
 * Tuned by eye. `SCALE`: `freq` scales a unit (a scale is about 1 / freq units across), `jit` how far a scale's seed strays from its
 * row, `high` the relief's height in units, `fade` the scale's width in pixels below which the pattern fades to its mean (a pattern
 * finer than the pixels would crawl as the dragon moves), `mean` the tone of a scale of middle brightness.
 */
export const SCALE = { freq: 16, jit: 0.32, high: 0.009, fade: [2, 1], mean: 0.98 } as const;
/**
 * The scales' size over the body (the user, 2026-12-02: larger towards the back): `freq` the scales a unit on the limbs and the lower
 * flank, on the upper flank and over the back; `at` the `back` measure (body.ts) where one size gives way to the next, `ragged` how far
 * a slow noise moves that line (so sizes meet along a ragged line, not a ruled one). Three sizes and no gliding one: a size that
 * changed from point to point would stretch every scale.
 */
export const SCALE_SIZE = { freq: [21, 15, 10.5], at: [0.3, 0.74], ragged: 0.22 } as const;
/** The pigment's patches: `patch` [their number a unit, how dark at most], `saddle` [the bands a unit along the spine, how dark at most, how far down the flank (`back`) they fade out]. */
export const MOTTLE = { patch: [1.15, 0.75], saddle: [1.05, 0.7, 0.25] } as const;
/** The seams' glow: `belly`, `throat`: how bright at glow 1; `k`, `rate`: the waves' number a unit along the spine and their speed (rad/s), toward the head; `wash`: the plates' own warmth as the throat charges. */
export const SEAM = { belly: 4.5, throat: 3.4, k: 3.3, rate: 2.6, wash: 0.22 } as const;
/**
 * How far round from the belly's middle line a seam glows (full at the first, none at the second; 1 is the plates' edge). `ours`
 * reaches further than the look spike's: from the game's camera the underside's middle is never seen on a standing dragon.
 */
export const SEAM_REACH = { ours: [0.12, 0.8], spike: [0.08, 0.62] } as const;
/** The reach every dragon's seams have: one uniform for all, because only the dev page's `&seam=spike` moves it. */
export const seamReach = uniform(new Vector2(...SEAM_REACH.ours)).setName('dragonSeam');
/** The eyes' and the mouth's light at glow 1. */
export const LIGHT = { eye: 1.15, mouth: 2.2 } as const;

/**
 * The sheen, tuned by eye: a pale rim where the skin turns from the camera (`rim`: how bright, `rimPow`: how narrow) and a highlight
 * where it faces the camera (`face`, `facePow`), which the scales' relief breaks into glints. The game's light is diffuse and has no
 * highlights of its own; these stand in for them and are lit by it like the rest of the colour.
 */
export const SHEEN = { rim: 0.9, rimPow: 3, face: 0.5, facePow: 10 } as const;
/** `albedo` with the kind's sheen on it. `how`: 0..1, how much of it the point shows; `n`: the lit normal; `view`: the camera's direction (world). */
export function sheened(albedo: N, how: N, n: N, view: N, pal: Palette): N {
  const nv: N = clamp(abs(dot(n, view)), 0, 1).toVar();
  const s: N = pow(one(nv), SHEEN.rimPow).mul(SHEEN.rim).add(pow(nv, SHEEN.facePow).mul(SHEEN.face));
  return albedo.add(v3(pal.shine).mul(s.mul(how).mul(pal.sheen)));
}

/** A scale's overlap runs this way on the resting body: toward the tail and down the legs. */
const LAP = [0, -0.6, -0.8] as const;
/**
 * Scales: cells whose seeds sit in rows along the body, each row half a scale off its neighbours beside and above (so the flank and
 * the back both show laid rows). x: how far from the nearest groove, y: a random number of the scale, z: how far the point lies from
 * the scale's middle toward its root (the end the scale before it laps over; below 0 toward its free rim).
 */
export const scales = fn('dragonScales', 'vec3', [['x', 'vec3']], ([x]) => {
  const n: N = floor(x).toVar(), f: N = fract(x).toVar();
  const d1: N = float(8).toVar(), d2: N = float(8).toVar(), cr: N = vec3(0).toVar(), ci: N = vec3(0).toVar();
  const loop = (name: string, start: number, body: (i: N) => void): void => { (Loop as N)({ start, end: 1, type: 'int', condition: '<=', name }, (v: N) => body(v[name])); };
  loop('sj', -1, (j) => loop('si', -1, (i) => loop('sk', -2, (k) => {
    const g: N = vec3(float(i), float(j), float(k)).toVar(), c: N = n.add(g).toVar();
    const o: N = hash3(c).sub(0.5).mul(SCALE.jit).add(0.5).toVar();
    // (never below 0: GLSL's mod)
    const row: N = c.x.add(c.y);
    o.z.addAssign(row.sub(floor(row.mul(0.5)).mul(2)).mul(0.5));
    const r: N = g.add(o).sub(f).toVar(), d: N = dot(r, r).toVar();
    If(d.lessThan(d1), () => { d2.assign(d1); d1.assign(d); cr.assign(r); ci.assign(c); }).ElseIf(d.lessThan(d2), () => { d2.assign(d); });
  })));
  return vec3(sqrt(d2).sub(sqrt(d1)), hash1(ci), dot(cr, v3(LAP)));
});

/**
 * The scaled skin at the rest point `p`: `tone` what the skin's colour is multiplied by (per channel: a scale's warmth drifts), `h`
 * the relief's height. `on`: 0 where there are no scales. Call at the top level: the fade takes a screen derivative.
 */
export function scaled(p: N, pal: Palette, on: N, freq: N = float(SCALE.freq)): { tone: N; h: N } {
  // how many pixels a scale is wide (the derivative stands outside the branch below)
  const px: N = float(1).div(length(fwidth(p)).mul(freq).max(1e-4));
  const fine: N = smoothstep(SCALE.fade[1], SCALE.fade[0], px).mul(on).toVar();
  // the cell search only where there are scales (not on the plates, not on the webbing)
  const c: N = vec3(0.2, 0.5, 0).toVar();
  If(on.greaterThan(0), () => { c.assign(scales(p.mul(freq))); });
  const dome: N = smoothstep(0, 0.2, c.x).toVar();
  // A scale's colour is pigment only: each a little brighter or duller than its neighbours and drifting in warmth, and the bare
  // skin between two scales in its own colour (`Palette.between`). No scale is darker at its root or lighter at its rim: that would
  // be the shade of the scale lying over it, which the relief gets from the real light.
  const m: N = c.y.sub(0.5).mul(pal.vary).add(SCALE.mean);
  const warm: N = fract(c.y.mul(7.31)).mul(0.13);
  const tone: N = mix(vec3(0.9), mix(v3(pal.between).mul(SCALE.mean), vec3(m).add(v3(pal.drift).mul(warm)), dome), fine);
  // (a larger scale stands higher)
  return { tone, h: dome.mul(float(0.5).sub(c.z.mul(1.1))).mul(float(SCALE.high * SCALE.freq).div(freq)).mul(fine) };
}

/**
 * The body's paint. `p`, `nr`: the rest point and the rest normal; `info`: [belly, 0, 0, along]; `st`: the skin laid flat (body.ts);
 * `pts`: the kind's rest points. Call at the top level: the relief's steps are screen derivatives.
 */
export function paintBody(p: N, nr: N, info: N, st: N, pose: PoseUniforms, pal: Palette, pts: { eye: readonly number[]; mouth: readonly number[]; chest: readonly number[] }): Painted {
  const clock: N = (pose.life as N).x, glow: N = pose.glow as N, gaze: N = pose.gaze as N;
  const belly: N = info.x, along: N = info.w, n: N = normalize(nr).toVar();
  // one px of the head's measures (body.ts: the eye stands 2.02 px off the middle)
  const U = pts.eye[0] / 2.02, eyeY = pts.eye[1];

  // ---- the eye: an almond with a slit, yellow round it running out to red, a dark rim
  const e: N = vec3(abs(p.x).sub(pts.eye[0]), p.y.sub(pts.eye[1]), p.z.sub(pts.eye[2])).toVar();
  const eu: N = e.z.div(0.95 * U).toVar(), ev: N = e.y.add(eu.mul(0.14 * U)).div(0.52 * U).toVar();
  const er: N = length(vec2(eu, ev.div(sqrt(max(one(eu.mul(eu)), 0.08))))).toVar();
  const eyeM: N = one(smoothstep(0.92, 1.02, er)).mul(one(smoothstep(0.7 * U, 0.9 * U, abs(e.x)))).toVar();
  // the slit follows the gaze: an eye on the head's side looks to its own side by turning back
  const su: N = eu.add(gaze.x.mul(sign(p.x)).mul(0.3)), sv: N = ev.sub(gaze.y.mul(0.25));
  const slit: N = one(smoothstep(0.07, 0.14, abs(su))).mul(one(smoothstep(0.78, 0.94, abs(sv))));
  const iris: N = mix(v3(pal.eyeIn), v3(pal.eyeOut), smoothstep(0.12, 0.78, er));
  const eyeC: N = mix(mix(iris, v3(pal.eyeOut).mul(0.14), smoothstep(0.8, 0.9, er)), vec3(0.02, 0.01, 0.01), slit).toVar();

  // ---- the mouth's inside: what faces the mouth's line between skull and jaw
  const skull = [0, pts.mouth[1] + 0.8 * U, pts.mouth[2] - 8.4 * U];
  const mq: N = vec3(p.x.div(1.9 * U), p.y.sub(skull[1] - 0.72 * U).div(1.05 * U), p.z.sub(skull[2] + 4.9 * U).div(4.5 * U));
  const mouthM: N = one(smoothstep(0.8, 1, length(mq))).mul(smoothstep(0.35, 0.7, abs(n.y))).toVar();

  // ---- the belly's plates: chevrons, each lighter toward its free rim, dark seams between them, darker toward the flanks
  // (on the head only the jaw's underside has them: the lips are scaled)
  const lips: N = smoothstep(skull[2] - U, skull[2] + U, p.z).mul(smoothstep(skull[1] - 2.1 * U, skull[1] - 1.5 * U, p.y));
  const lat: N = one(belly).toVar(), plateM: N = smoothstep(0.02, 0.2, belly).mul(one(mouthM)).mul(one(lips)).toVar();
  const band: N = fract(st.y.div(BELLY_PERIOD).add(lat.mul(BELLY_SWEEP))).toVar();
  const seam: N = one(smoothstep(0.1, 0.2, band)).mul(smoothstep(0, 0.02, band));
  const plate: N = v3(pal.belly).mul(band.mul(0.42).add(0.62)).mul(one(seam.mul(0.72))).mul(mix(1, 0.5, smoothstep(0.55, 1, lat)));

  // ---- the scaled skin, with the gradients
  const skinM: N = one(plateM).mul(one(eyeM)).mul(one(mouthM)).toVar();
  // the scales grow towards the back: three sizes that meet along ragged lines
  const ridge: N = info.y, back: N = info.z;
  const slow: N = vnoise(p.mul(2.3)).toVar(), zone: N = back.add(slow.sub(0.5).mul(SCALE_SIZE.ragged * 2));
  const freq: N = select(zone.lessThan(SCALE_SIZE.at[0]), float(SCALE_SIZE.freq[0]), select(zone.lessThan(SCALE_SIZE.at[1]), float(SCALE_SIZE.freq[1]), float(SCALE_SIZE.freq[2]))).toVar();
  const sc = scaled(p, pal, skinM, freq);
  // which way the back faces: up over trunk, tail and head, backward where the neck stands upright
  const up: N = p.y.div(eyeY), neck: N = smoothstep(0.45, 0.6, up).mul(one(smoothstep(0.82, 0.95, up)));
  const dors: N = dot(n, normalize(vec3(0, one(neck.mul(0.85)), neck.negate()))).toVar();
  let skin: N = v3(pal.skin).mul(sc.tone).mul(mix(vec3(1), v3(pal.back), smoothstep(0.3, 0.95, dors)));
  // pigment, not shade: darker patches wherever they fall, saddles across the back that fade out down the flank, and the
  // scales along the spine's line darker still
  const patch: N = smoothstep(0.5, 0.72, vnoise(p.mul(MOTTLE.patch[0])).mul(0.7).add(slow.mul(0.3))).mul(MOTTLE.patch[1]);
  const saddle: N = smoothstep(0.15, 0.75, sin(st.y.mul(MOTTLE.saddle[0] * 2 * Math.PI).add(slow.mul(3)))).mul(smoothstep(MOTTLE.saddle[2], 0.95, back)).mul(MOTTLE.saddle[1]);
  skin = skin.mul(mix(vec3(1), v3(pal.mottle), max(patch, saddle))).mul(mix(vec3(1), v3(pal.ridge), ridge));
  // the underside pales toward the plates' colour
  skin = mix(skin, v3(pal.belly).mul(sc.tone), smoothstep(-0.3, -0.95, dors).mul(0.4));
  // darker toward the tail's tip and the feet
  skin = skin.mul(mix(0.5, 1, smoothstep(0, 0.2, along))).mul(mix(0.6, 1, smoothstep(0.04, 0.5, p.y)));

  let albedo: N = mix(skin, plate, plateM);
  albedo = mix(albedo, v3(pal.mouth), mouthM);
  albedo = mix(albedo, eyeC.mul(0.35), eyeM);

  // ---- the glows
  const core: N = clamp(one(abs(band.sub(0.1)).div(0.09)), 0, 1).mul(one(smoothstep((seamReach as N).x, (seamReach as N).y, lat))).mul(plateM).toVar();
  const wave: N = pow(sin(st.y.mul(SEAM.k).sub(clock.mul(SEAM.rate))).mul(0.5).add(0.5), 2.5).mul(0.95).add(0.18);
  // the throat: the neck's underside, from above the chest to the jaw
  const throat: N = smoothstep(pts.chest[1] + 0.25, pts.chest[1] + 1.1, p.y).mul(plateM).toVar();
  let emit: N = v3(pal.seam).mul(core.mul(wave).mul(glow.x.mul(SEAM.belly).add(throat.mul(glow.y).mul(SEAM.throat))));
  emit = emit.add(v3(pal.seam).mul(throat.mul(glow.y).mul(glow.y).mul(SEAM.wash).mul(one(smoothstep(0.3, 0.9, lat)))));
  emit = emit.add(v3(pal.fire).mul(mouthM.mul(glow.z).mul(LIGHT.mouth)));
  emit = emit.add(eyeC.mul(eyeM.mul(glow.w).mul(LIGHT.eye)));

  const h: N = sc.h.toVar();
  // scales and plates shine; the eye and the mouth's inside do not
  return { albedo, emit, hx: dFdx(h), hy: dFdy(h), ...(pal.sheen > 0 ? { sheen: one(eyeM).mul(one(mouthM)) } : {}) };
}

/** What a horn's colour is multiplied by at its root and at its point. */
export const HORN = { root: 1.9, tip: 0.42 } as const;
/**
 * A horn's surface: `rings` growth rings root to point; `smooth`: where along it they fade out (worn smooth toward the point);
 * `high`: the relief of a ring and of the fibres (units); `crest`: how much paler a ring's worn crest is; `streak`: how far the
 * pigment's streaks along the horn lie apart in brightness. `ridges`: the ridges round a horn of a kind with `Palette.hornRidge`, `groove`:
 * how much darker the grooves between them are, `ridgeHigh`: their relief (units).
 */
export const HORN_SURFACE = { rings: 17, smooth: [0.3, 0.9], high: [0.012, 0.004], crest: 0.22, streak: 0.3, ridges: 5, groove: 0.3, ridgeHigh: 0.01 } as const;
/** The hard parts' paint: `info` [kind (`HARD_TAG`), 1, tip, along]. Thorns are dark at the root; horns are light there and dark at the point. */
export function paintHard(info: N, st: N, pal: Palette): Painted {
  const tag: N = info.x, tip: N = info.z;
  // the grain runs root to point, a few streaks round the part
  const grain: N = sin(st.y.mul(Math.PI * 6).add(tip.mul(5))).mul(0.09).add(0.95);
  const thorn: N = mix(mix(v3(pal.thornRoot), v3(pal.thorn), smoothstep(0, 0.3, tip)), v3(pal.thornTip), smoothstep(0.5, 1, tip)).mul(grain);
  // a horn: growth rings; light at the root and dark at the point (the user, 2026-12-02; before it was dark at the root and paler
  // toward the point: x0.55 at the root, x1.9 at the point)
  // Its surface is a real horn's (the user, 2026-12-02; before: even rings and a few streaks, both paint only). Growth rings stand
  // out of it, unevenly spaced, crowded and rough at the root and worn smooth toward the point; fibres run its length. The rings and
  // the fibres are relief (the light shows them); the pigment is streaks along the horn, and the rings' worn crests a little paler.
  const isHorn: N = step(1 / 6, tag).mul(step(tag, 0.5));
  const rough: N = one(smoothstep(HORN_SURFACE.smooth[0], HORN_SURFACE.smooth[1], tip)).toVar();
  const ring: N = pow(sin(tip.mul(HORN_SURFACE.rings * 2 * Math.PI).add(vnoise(vec3(tip.mul(11), st.y.mul(3), 5.3)).mul(4))).mul(0.5).add(0.5), 2.2).toVar();
  const fibre: N = vnoise(vec3(st.y.mul(34), tip.mul(2.2), 8.1)).toVar();
  const streak: N = vnoise(vec3(st.y.mul(8), tip.mul(3.5), 1.9)).sub(0.5).mul(HORN_SURFACE.streak).add(1);
  const horn: N = min(v3(pal.horn).mul(mix(HORN.root, HORN.tip, smoothstep(0.03, 0.85, tip))), vec3(0.97)).mul(streak).mul(fibre.mul(0.14).add(0.93)).mul(ring.mul(rough).mul(HORN_SURFACE.crest).add(1));
  // ridges along the horn, root to point (0 in a groove, 1 on a ridge); a kind without them paints as before
  const ridge: N | null = pal.hornRidge > 0 ? sin(st.y.mul(HORN_SURFACE.ridges * 2 * Math.PI)).mul(0.5).add(0.5).toVar() : null;
  const hornH: N = ring.mul(rough).mul(HORN_SURFACE.high[0]).add(fibre.mul(HORN_SURFACE.high[1])).add(ridge ? ridge.mul(HORN_SURFACE.ridgeHigh * pal.hornRidge) : float(0)).mul(isHorn).toVar();
  const claw: N = v3(pal.claw).mul(mix(1, 2.2, smoothstep(0.4, 1, tip)));
  const tooth: N = v3(pal.tooth).mul(mix(0.72, 1, smoothstep(0, 0.45, tip)));
  const albedo: N = select(tag.lessThan(1 / 6), thorn, select(tag.lessThan(0.5), ridge ? horn.mul(mix(1 - HORN_SURFACE.groove * pal.hornRidge, 1, ridge)) : horn, select(tag.lessThan(5 / 6), claw, tooth)));
  // horn, thorn and claw shine; teeth are matt
  return { albedo, emit: vec3(0), hx: dFdx(hornH), hy: dFdy(hornH), ...(pal.sheen > 0 ? { sheen: select(tag.lessThan(5 / 6), float(1), float(0)) } : {}) };
}
