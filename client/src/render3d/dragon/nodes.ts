// The dragons' materials in TSL (#377): the skin drawn with bone matrices in the vertex stage (`skinned`), one flat colour a part (the paint
// comes in a later task), lit by the view's own lights as the lich is. The vertex stage, the light, the sight and the stipple are the
// lich's and the models' own. One dragon per material set: its place, look and bones are its own uniforms.
import { DoubleSide, MeshBasicNodeMaterial, Matrix4, Vector4 } from 'three/webgpu';
import { Fn, dot, faceDirection, float, normalize, select, uniform, uniformArray, vec2, vec3, vec4 } from 'three/tsl';
import type { Lighting } from '../lightNodes';
import type { Sight } from '../sightNodes';
import { FIGURE_SHADE, keepOf, type FigureShared } from '../models/nodes';
import { vertexOf, type LichUniforms } from '../lich/nodes';
import { skinned } from '../skin/nodes';
import type { SkinMats } from '../skin/layer';
import { BONES, PARTS } from './body';
import type { DragonKind } from './look';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const LUM = [0.299, 0.587, 0.114] as const;
/** The flat colour of each part (sRGB as shown), a first guess until the paint: the body, the wing's skin and webbing, the horns, teeth and claws. */
export const COLOURS: Record<DragonKind, Record<(typeof PARTS)[number], readonly [number, number, number]>> = {
  red: { body: [0.55, 0.12, 0.09], wing: [0.42, 0.08, 0.07], hard: [0.82, 0.76, 0.62] },
  white: { body: [0.8, 0.88, 0.95], wing: [0.66, 0.78, 0.9], hard: [0.62, 0.76, 0.9] },
  gold: { body: [0.85, 0.65, 0.15], wing: [0.7, 0.5, 0.1], hard: [0.95, 0.9, 0.7] },
};

export interface DragonMats extends SkinMats { body: MeshBasicNodeMaterial; wing: MeshBasicNodeMaterial; hard: MeshBasicNodeMaterial; kind: DragonKind }

export function dragonMaterials(o: { lighting: Lighting; sight: Sight; shared: FigureShared; kind: DragonKind }): DragonMats {
  const { lighting, sight } = o;
  const root = uniform(new Vector4()), scale = uniform(1), tint = uniform(new Vector4(1, 1, 1, 0)), seen = uniform(new Vector4(1, 0, 0, -1)), flags = uniform(new Vector4()), levels = uniform(new Vector4(0, 1, 1, 0));
  const un = { root, scale, tint, seen, flags };
  const seenXY = vec2(seen.y, seen.z);
  const bones = uniformArray(Array.from({ length: BONES }, () => new Matrix4()), 'mat4');
  const isStone: N = tint.w.greaterThan(0.5);

  const make = (part: (typeof PARTS)[number]): MeshBasicNodeMaterial => {
    const mat = new MeshBasicNodeMaterial();
    mat.side = DoubleSide;   // the webbing is seen from both sides
    const p = vertexOf(o.shared, un, mat, true, skinned(bones));
    mat.colorNode = Fn(() => {
      const Nn: N = normalize(p.N).mul(faceDirection).toVar();
      const lit0 = lighting.lightAt(p.P, Nn, 1 - FIGURE_SHADE, { self: seen.w.add(0.5).floor(), darkOnly: flags.x });
      const lit = { rgb: lit0.rgb.toVar('figLit'), dv: lit0.dv.toVar('figDv') };
      const flat: N = vec3(...COLOURS[o.kind][part]);
      // as the models: the tint multiplies the albedo, a stone albedo is its luminance and untinted
      const finished: N = lighting.finish(select(isStone, vec3(dot(flat, vec3(...LUM))), flat.mul(tint.xyz)), lit);
      return vec4(sight.apply(finished, p.P, seenXY), select(keepOf(p, sight, { bySight: true }), float(1), float(0)));
    })();
    mat.alphaTest = 0.5;
    return mat;
  };

  const body = make('body'), wing = make('wing'), hard = make('hard');
  return { body, wing, hard, bones, kind: o.kind, u: { root, scale, tint, seen, flags, levels } as LichUniforms, dispose: () => { body.dispose(); wing.dispose(); hard.dispose(); } };
}
