// The wooden bridges' materials (#360). The wood is the piece's own tone (bridge.ts) with a grain painted in art pixels along it, lit as
// the world is: the sun through its shadow map (trees and figures shade a bridge, and a bridge its own beams), the sky's ambient and
// whatever point lights are near; then the sight step at its own point, as the ground has it. The caster draws the same geometry into
// the sun's pass, depth only. The river's stone bridge (#361; drawn for this game with Claude Code) has its own paint, `stoneBridgeMaterial`:
// mottled stone and moss in art pixels, lit the same way.
import { DoubleSide, MeshBasicNodeMaterial, type NodeMaterial } from 'three/webgpu';
import { attribute, float, floor, max, mix, positionWorld, smoothstep, step, vec2, vec3, vec4 } from 'three/tsl';
import { WATER_LEVEL } from '../dips/shape';
import type { Lighting } from '../lightNodes';
import { fbm2, hash21, vnoise2 } from '../noiseNodes';
import type { Sight } from '../sightNodes';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The light's wrap round the flat faces: a side turned from the sun is not black. */
const WRAP = 0.3;
/**
 * The grain, in art pixels (16 a tile) on the piece's own face: streaks this long (the inverse) and this narrow along the wood, cut
 * into `levels` tones from `dark` to `light` (shares of the piece's tone); and specks (knots, dirt): this share of the pixels, this dark.
 */
const GRAIN = { long: 0.16, across: 0.8, levels: 3, dark: 0.8, light: 1.08, specks: 0.035, speck: 0.68 } as const;
/** Wood that stands in the water is this much darker (share of its tone), from a little above the water's level down. */
const WET = 0.6, WET_ABOVE = 0.07;
/** The shadow map is read this far off the face (tiles), as the world's ground reads it. */
const SUN_OFF = 0.03;

export function bridgeMaterial(lighting: Lighting, sight: Sight): NodeMaterial {
  const P: N = positionWorld, n: N = attribute('normal', 'vec3'), g: N = attribute('grain', 'vec3');
  const cell: N = floor(g.xy.mul(16));
  const streak: N = vnoise2(vec2(cell.x.mul(GRAIN.long).add(g.z), cell.y.mul(GRAIN.across).add(g.z.mul(7.7))));
  const level: N = floor(streak.mul(GRAIN.levels)).div(GRAIN.levels - 1).min(1);
  const speck: N = step(hash21(cell.add(g.z.mul(3.1))), GRAIN.specks);
  const wet: N = mix(float(WET), float(1), smoothstep(WATER_LEVEL, WATER_LEVEL + WET_ABOVE, P.y));
  const albedo: N = attribute('colour', 'vec3').mul(mix(float(GRAIN.dark), float(GRAIN.light), level)).mul(mix(float(1), float(GRAIN.speck), speck)).mul(wet);
  // every triangle has its own three vertices with its own normal (bridge.ts): flat faces
  const sun = lighting.sun;
  const lit = lighting.lightAt(P, n, WRAP, { sun: { Ps: P.add(n.mul(SUN_OFF)), ndl: mix(max(n.dot(sun.dir), 0), float(1), WRAP) } });
  const m = new MeshBasicNodeMaterial();
  m.colorNode = vec4(sight.apply(lighting.finish(albedo, lit), P, sight.unseenAt(P.xz)), 1);
  return m;
}

/**
 * The stone bridge's paint (#361), in art pixels on a stone's own face: the stone is mottled in `levels` tones between `dark` and
 * `light` (shares of its tone) over blotches of `blotch` px, with `pits` (a share of the pixels, this dark) and `glints` (this light).
 */
const STONE = { blotch: 0.5, levels: 3, dark: 0.86, light: 1.08, pits: 0.05, pit: 0.72, glints: 0.03, glint: 1.13 } as const;
/**
 * Moss, in art pixels of the world: it grows in patches of about `patch` tiles, on faces turned up where the patch noise is over
 * `top` (full `soft` above), on the walls only over `side` and thinner (`thin`); and everywhere near the water, from `damp` tiles
 * above its level down (at most `wet` of the pixels). Two greens, the dark one in `shade` of the mossy pixels. A stone moss takes
 * readily to (levels 1 to 3: the ledges, the deck's edges, the earth between the sets) has both thresholds lower by `ease` a level.
 */
const MOSS = { patch: 1.3, top: 0.62, soft: 0.1, side: 0.66, thin: 0.55, ease: 0.075, damp: 0.16, wet: 0.6, shade: 0.45 } as const;
const MOSS_DARK = [0.16, 0.27, 0.13], MOSS_LIGHT = [0.3, 0.42, 0.16];
/** The walls' faces are this much lighter than a stone's top (the water's and the sky's light on them, which the lights do not have): in the bridge's own shade the masonry and the arches still read. 1 turns it off. */
const SIDE_LIFT = 1.3;

/** The stone bridge's material: lit and stepped by the sight exactly as the wooden bridges are (`bridgeMaterial`), with the stone's paint and its moss. */
export function stoneBridgeMaterial(lighting: Lighting, sight: Sight): NodeMaterial {
  const P: N = positionWorld, n: N = attribute('normal', 'vec3'), g: N = attribute('grain', 'vec3');
  // the stone's seed, and in its hundreds how readily moss takes to it (stoneBridge.ts)
  const taken: N = floor(g.z.div(100)), seed: N = g.z.sub(taken.mul(100)), ease: N = taken.mul(MOSS.ease);
  const cell: N = floor(g.xy.mul(16));
  const blotch: N = vnoise2(cell.mul(STONE.blotch).add(vec2(seed, seed.mul(7.7))));
  const level: N = floor(blotch.mul(STONE.levels)).div(STONE.levels - 1).min(1);
  const pit: N = step(hash21(cell.add(seed.mul(3.1))), STONE.pits), glint: N = step(hash21(cell.add(seed.mul(5.3)).add(19.7)), STONE.glints);
  const stone: N = attribute('colour', 'vec3').mul(mix(float(STONE.dark), float(STONE.light), level)).mul(mix(float(1), float(STONE.pit), pit)).mul(mix(float(1), float(STONE.glint), glint));
  // the moss lives on the world's pixel grid, so a patch runs over the joints from stone to stone
  const px: N = floor(P.mul(16).add(0.01));
  const patch: N = fbm2(vec2(px.x.add(px.y.mul(0.37)), px.z.add(px.y.mul(0.61))).div(16 * MOSS.patch).add(vec2(3.7, 9.1)));
  const up: N = smoothstep(0.3, 0.8, n.y);
  const from = (edge: number): N => smoothstep(float(edge).sub(ease), float(edge + MOSS.soft).sub(ease), patch);
  const grown: N = mix(from(MOSS.side).mul(MOSS.thin), from(MOSS.top), up);
  const damp: N = smoothstep(WATER_LEVEL + MOSS.damp, WATER_LEVEL, P.y).mul(MOSS.wet).mul(patch.mul(0.8).add(0.6).min(1));
  const dither: N = hash21(vec2(px.x.add(px.y.mul(13.7)), px.z.sub(px.y.mul(5.3))));
  const mossy: N = step(dither, max(grown, damp));
  const green: N = mix(vec3(...MOSS_LIGHT), vec3(...MOSS_DARK), step(hash21(vec2(px.z.add(px.y.mul(3.1)), px.x.add(7.7))), MOSS.shade));
  const wet: N = mix(float(WET), float(1), smoothstep(WATER_LEVEL, WATER_LEVEL + WET_ABOVE, P.y));
  const albedo: N = mix(stone, green, mossy).mul(wet).mul(mix(float(SIDE_LIFT), float(1), up));
  const sun = lighting.sun;
  const lit = lighting.lightAt(P, n, WRAP, { sun: { Ps: P.add(n.mul(SUN_OFF)), ndl: mix(max(n.dot(sun.dir), 0), float(1), WRAP) } });
  const m = new MeshBasicNodeMaterial();
  m.colorNode = vec4(sight.apply(lighting.finish(albedo, lit), P, sight.unseenAt(P.xz)), 1);
  return m;
}

/** The bridges in the sun's pass: depth only, both sides (a thin plank shades from either). */
export function bridgeCasterMaterial(): NodeMaterial {
  const m = new MeshBasicNodeMaterial();
  m.colorWrite = false;
  m.side = DoubleSide;
  return m;
}
