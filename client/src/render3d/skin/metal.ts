// Steel that reads as metal, not as grey paint (#493): the old models' mirror of a painted sky (models/paint.ts `skyPaint`) joined with
// the specular lobes of the view's lights (`Lighting.glintAt`). Neutral: any built figure's or weapon's steel can use it. No pass of its
// own, one read of the picture (at an explicit mip level, so it may stand in a branch and has no seam), no screen derivative.
import { asin, atan, clamp, dot, float, max, min, mix, normalize, reflect, texture, vec2, vec3 } from 'three/tsl';
import type { Texture } from 'three/webgpu';
import type { Lighting } from '../lightNodes';
import { seen, vnoise } from './nodes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/**
 * Tuned by eye on the Blender helmet under torches and at game size (#493). `sky`: how much of the steel's colour is the mirrored picture
 * (the rest is the lit base as it is); `glint`: the gain of the lights' highlight; `rough`: the mirror's blur (0 sharp, 1 the picture's
 * mean); `scratch`: how far a scratch bends the mirror and dulls it; `most`: the cap of the result, under the bloom's threshold, which
 * only a light's own glint passes. `ground`, `gain`: the picture's dark end is lifted to `ground` and the whole shown `gain` times (a
 * mirrored floor is lit, not black; `gain` puts the picture's mean near 1, so steel is as bright as paint of its colour on the whole).
 * `rim`: how much more the steel mirrors at a grazing angle; `recess`: how dark a full recess is. `sun`, `sunSharp`: the gain and the
 * exponent of the sun's own lobe (`glintAt` has none for the sun).
 */
export const METAL = {
  // (before the Paladin's paint, Task 4 of #493: ground 0.3, no `pale`, the lights' lobes `GLINT`'s; under torches the steel read as brass)
  sky: 0.75, glint: 6, rough: 0.25, scratch: 0.5, most: 0.9, ground: 0.2, gain: 1.6, rim: 0.3, recess: 0.6, sun: 0.6, sunSharp: 40,
  /** How far the steel's lit colour is drawn to its own grey: under a torch steel stays paler than the cloth beside it, which is what tells silver from brass. */
  pale: 0.45,
  /** The lights' lobes on worn steel (`glintAt`'s `lobes`): a spark and a wide sheen round it, wide enough to show at game size. */
  lobes: { sharp: 260, sharpGain: 1, broad: 26, broadGain: 0.05 },
  /** The axis a scratch tilts the surface about (arbitrary, fixed). */
  axis: [0.37, 0.56, 0.74] as const,
  /** The picture's mip levels a `rough` of 1 blurs over (a 128 x 64 picture has 7). */
  levels: 6,
  /**
   * Matte gold (the Paladin's sun, #493; tuned by eye against the user's reference): what `sky`, `rough`, `pale` and `glint` are where
   * `gold` is 1. Little mirror and a wide blur, so it is no chrome; its own colour kept (no draw to grey); a weak highlight in the
   * gold's `tint`, wide (`lobes`), so the relief's slopes take soft light and shade.
   */
  gold: {
    sky: 0.35, rough: 0.8, pale: 0, glint: 9, tint: [1, 0.8, 0.42] as const,
    /** Its hammered grain (`goldGrain`): the marks' size (per builder unit), how high they stand, how much they mottle the colour, how far they bend the mirror (a `scratch` off 0.5). */
    grain: 45, depth: 0.002, mottle: 0.3, bend: 0.35,
  },
};

/**
 * Matte gold's hammered grain at `q`, a place that sticks to the surface (builder units); `px`: a pixel's width there. `tone`: what
 * the gold's colour is multiplied by; `h`: the relief's height (builder units); `scratch`: for `metalPaint` (0.5 none). One `vnoise`.
 */
export function goldGrain(q: N, px: N): { tone: N; h: N; scratch: N } {
  const G = METAL.gold, g: N = vnoise(q.mul(G.grain)).sub(0.5).mul(seen(1 / G.grain, px)).toVar('goldGrain');
  return { tone: g.mul(G.mottle).add(1), h: g.mul(G.depth), scratch: g.mul(G.bend).add(0.5) };
}

/**
 * Steel that reads as metal. `base`: the steel's colour as the scene lights it (`lighting.finish(albedo, lit)`), so the mirror dims with
 * the light and never glows in the dark; `nrm`: the unit normal toward the eye's side; `view`: the unit vector toward the eye; `pos`: the
 * world point; `scratch` (0..1, 0.5 none): the scratches, which bend the mirror one way or the other and dull it; `recess` (0..1): 1 in a
 * groove or under a plate's edge, which is darker and mirrors nothing; `env`: an equirectangular picture of sky over ground, v = 1 the
 * zenith, with mips and wrapping round in u (the caller makes `skyPaint()` into it); `gold` (0..1, optional): how much of the point
 * is matte gold (`METAL.gold`) and not steel.
 * The result: `base`, drawn to its grey by `METAL.pale` and darkened by `recess`, times a mix by `METAL.sky` (more at a grazing angle) of 1 and the picture mirrored about `nrm`,
 * plus `lighting.glintAt` with `METAL.lobes` times `METAL.glint` (and, with `sun`, which only a world with a sun may set, the sun's lobe); the sum capped at `METAL.most`, plus what of the glint is above 1.
 */
export function metalPaint(o: { base: N; nrm: N; view: N; pos: N; scratch: N; recess: N; env: Texture; lighting: Lighting; sun?: boolean; gold?: N }): N {
  const open: N = float(1).sub(clamp(o.recess, 0, 1)).toVar('metalOpen');
  /** A number of `METAL`, drawn to `METAL.gold`'s where the point is gold. Without `gold` the shader is as it was. */
  const G = METAL.gold, of = (steel: number, gold: number): N => (o.gold ? mix(float(steel), float(gold), o.gold) : float(steel));
  const bend: N = clamp(o.scratch, 0, 1).sub(0.5).mul(2).toVar('metalBend');
  // A scratch tilts the surface about an arbitrary fixed axis: enough to break the mirror's lines, and the highlight with them.
  const n: N = normalize(o.nrm.add(o.nrm.cross(vec3(...METAL.axis)).mul(bend.mul(METAL.scratch)))).toVar('metalN');
  const r: N = reflect(o.view.negate(), n).toVar('metalR');
  const uv: N = vec2(atan(r.z, r.x).div(2 * Math.PI).add(0.5), asin(clamp(r.y, -1, 1)).div(Math.PI).add(0.5));
  const level: N = min(of(METAL.rough, G.rough).add(bend.abs().mul(METAL.scratch * 0.5)), 1).mul(METAL.levels);
  const seen: N = (texture(o.env, uv) as N).level(level).rgb.toVar('metalSky');
  // The picture's contrast is raised (times its own brightness, so its hue stays mild) and its ground lifted: bright sky over a dim floor, the horizon a clear line.
  const mirrored: N = mix(vec3(METAL.ground), vec3(1), seen.mul(dot(seen, vec3(1 / 3)))).mul(METAL.gain);
  const graze: N = float(1).sub(max(dot(n, o.view), 0)).pow(3);
  const share: N = mix(of(METAL.sky, G.sky), float(1), graze.mul(METAL.rim)).mul(open);
  const pale: N = mix(o.base, vec3(dot(o.base, vec3(0.299, 0.587, 0.114))), of(METAL.pale, G.pale));
  const body: N = pale.mul(mix(float(1), float(1 - METAL.recess), o.recess)).mul(mix(vec3(1), mirrored, share));
  // The sun has no lobe in `glintAt`: its own here, broad (the sun on worn steel is a sheen, not a spark), shadowed as the sun's light is.
  const sunLobe: N = max(dot(n, normalize(o.lighting.sun.dir.add(o.view))), 0).pow(METAL.sunSharp).mul(METAL.sun);
  const plain: N = o.lighting.glintAt(o.pos, n, o.view, METAL.lobes).mul(of(METAL.glint, G.glint));
  const lights: N = o.gold ? plain.mul(mix(vec3(1), vec3(...G.tint), o.gold)) : plain;
  const glint: N = (o.sun ? lights.add(o.lighting.sun.term(o.pos, o.pos, sunLobe)) : lights).mul(open).toVar('metalGlint');
  // The cap keeps the colour's hue (its brightest channel is held at `most`): steel close to a torch stays torch-coloured, not white.
  const sum: N = body.add(glint).toVar('metalSum');
  return sum.mul(min(float(METAL.most).div(max(max(sum.x, sum.y), max(sum.z, 1e-4))), 1)).add(max(glint.sub(1), 0));
}
