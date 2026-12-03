// The one material of the comparison page of #514 (blenderStage.ts): a flat colour per `SPIKE_TAG` and a modest highlight, lit by the
// view's own lights the way the built figures are (the lich's vertex stage, the view's `Lighting`, the sight's stipple). Each piece has its
// own copy of it with its own place (`root`: x, lift (the origin's height), z, yaw), so only the shapes differ between the pieces.
import { DoubleSide, MeshBasicNodeMaterial, Vector4 } from 'three/webgpu';
import { Fn, attribute, faceDirection, float, floor, normalize, select, uniform, vec2, vec3, vec4 } from 'three/tsl';
import { vertexOf } from '../lich/nodes';
import { FIGURE_SHADE, keepOf } from '../models/nodes';
import type { DevKit } from '../view';
import { SPIKE_STEP } from './spikeTags';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

/** The flat colour of each tag, in the order of `SPIKE_TAG`, and how much highlight it takes (metal shines, the rest barely). */
const LOOK: [colour: [number, number, number], gloss: number][] = [
  [[0.62, 0.65, 0.7], 1], [[0.27, 0.29, 0.33], 1], [[0.8, 0.82, 0.86], 1], [[0.28, 0.17, 0.1], 0.2], [[0.86, 0.82, 0.7], 0.3], [[0.55, 0.06, 0.07], 0.3], [[0.02, 0.02, 0.03], 0],
];

export function spikeMaterial(k: DevKit): { material: MeshBasicNodeMaterial; root: { value: Vector4 }; scale: { value: number } } {
  const { lighting, sight } = k;
  const root = uniform(new Vector4()), scale = uniform(1), tint = uniform(new Vector4(1, 1, 1, 0)), seen = uniform(new Vector4(1, 0, 0, -1)), flags = uniform(new Vector4());
  const material = new MeshBasicNodeMaterial();
  material.side = DoubleSide;
  const p = vertexOf(k.shared, { root, scale, tint, seen, flags }, material, true);
  material.colorNode = Fn(() => {
    const tag: N = floor((attribute('info', 'vec4') as N).x.div(SPIKE_STEP).add(0.5));
    let albedo: N = vec3(...LOOK[0][0]), gloss: N = float(LOOK[0][1]);
    for (let i = 1; i < LOOK.length; i++) { const is: N = tag.equal(i); albedo = select(is, vec3(...LOOK[i][0]), albedo); gloss = select(is, float(LOOK[i][1]), gloss); }
    const side: N = normalize(p.N).mul(faceDirection).toVar();
    const lit0 = lighting.lightAt(p.P, side, 1 - FIGURE_SHADE, { self: float(-1), darkOnly: flags.x });
    const lit = { rgb: lit0.rgb.toVar('spikeLit'), dv: lit0.dv.toVar('spikeDv') };
    const colour: N = lighting.finish(albedo, lit).add(lighting.glintAt(p.P, side, k.toward).mul(gloss).mul(0.25)).toVar('spikeColour');
    return vec4(sight.apply(colour, p.P, vec2(seen.y, seen.z)), select(keepOf(p, sight, { bySight: true }), float(1), float(0)));
  })();
  material.alphaTest = 0.5;
  return { material, root, scale };
}
