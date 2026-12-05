// The Elven Ranger's materials in TSL (#486): the skin drawn with bone matrices in the vertex stage (`skinned`), painted in the shader
// from each point's `info` and uv (paint.ts) and lit by the view's own lights. The vertex stage, the light, the sight and the
// stipple are the demon's (demon/nodes.ts) and the models'; one Ranger per material set (its place, look, paint and bones are its own
// uniforms). No id pass; an outline hull only where the dev page asks for one.
//
// Unlike the demon's, the paint's colours are the view's own (what a surface shows in full light), so only the shimmer goes through
// the film curve (`shown`): it is added as what that light changes in the shown colour, and never lifts a pixel over
// `RANGER_PAINT.shimmer.cap`, which lies under the bloom's threshold. Every screen derivative (the pixel's width on the resting skin,
// the relief's two steps) stands here at the top level; the paint holds none.
import { BackSide, DoubleSide, MeshBasicNodeMaterial, Matrix4, Vector4, type UniformNode } from 'three/webgpu';
import { Fn, attribute, clamp, dFdx, dFdy, dot, faceDirection, float, length, max, mix, normalize, pow, select, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { LUM as BLOOM_LUM } from '../film';
import type { Lighting } from '../lightNodes';
import type { Sight } from '../sightNodes';
import { FIGURE_ORDER, FIGURE_SHADE, keepOf, type FigureShared } from '../models/nodes';
import { vertexOf, type LichUniforms } from '../lich/nodes';
import type { SkinMats } from '../skin/layer';
import { bumped, shown, skinned } from '../skin/nodes';
import { BONES, RANGER_UNIT as UNIT, type SKIN_PARTS } from './body';
import { paintGear } from '../gear/paint';
import { RANGER_PAINT, paintCloak, paintCloth, paintHair, paintLeather, paintMantle, paintSkin, rgbOf, shimmer, type RangerPainted } from './paint';

export { PAINT_OF, RANGER_PAINT } from './paint';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const LUM = [0.299, 0.587, 0.114] as const;

/**
 * The render order of the outline hull: before every figure, after the world. It is tested against the world's depth and writes none,
 * so each part's own figure paints over it and no part's hull shows inside the silhouette (a hull drawn after the figure, as the
 * models', pokes through the part that lies over it; the models cut theirs by the id pass, which a skin figure has not).
 * shortcut: what is drawn later behind the rim (another figure, an effect) paints over it; an outline for runs is #491's.
 */
export const HULL_FIRST = FIGURE_ORDER - 0.5;

type Part = 'skin'| 'cloth' | 'leather' | 'mantle' | 'cloak' | 'hair' | 'gear';

export interface RangerMats extends SkinMats {
  /** `skin`: body and head; `cloak`: the cloak and the two hoods. */
  skin: MeshBasicNodeMaterial; cloth: MeshBasicNodeMaterial; leather: MeshBasicNodeMaterial; mantle: MeshBasicNodeMaterial; cloak: MeshBasicNodeMaterial; hair: MeshBasicNodeMaterial;
  /** Every gear part, with the shared gear's own paint (../gear/paint.ts). */
  gear: MeshBasicNodeMaterial;
  /** The outline hull (`outline`): the skin's back faces pushed out along the normal, dark and unlit. Null without it. */
  hull: MeshBasicNodeMaterial | null;
  /** `life`: `BuiltDrawn.paint` (`PAINT_OF`: clock, shimmer, cast, wet). */
  pose: { life: UniformNode<'vec4', Vector4> };
}

/** The owner's material of a part of the skin: body and head share the skin's, the two hair parts the hair's, the cloak and the two hoods the cloak's wool. */
const MATERIAL_OF = { body: 'skin', head: 'skin', hair: 'hair', hairUp: 'hair', hood: 'cloak', hoodDown: 'cloak', cloth: 'cloth', leather: 'leather', mantle: 'mantle', cloak: 'cloak' } as const satisfies Record<(typeof SKIN_PARTS)[number], keyof RangerMats>;
export const materialOf = (m: RangerMats, part: (typeof SKIN_PARTS)[number]): MeshBasicNodeMaterial => m[MATERIAL_OF[part]];

/** `o.outline`: game px the outline hull stands out (`RANGER.outline`); absent or 0: no hull. */
export function rangerMaterials(o: { lighting: Lighting; sight: Sight; shared: FigureShared; outline?: number }): RangerMats {
  const { lighting, sight } = o, S = RANGER_PAINT.shimmer;
  const root = uniform(new Vector4()), scale = uniform(1), tint = uniform(new Vector4(1, 1, 1, 0)), seen = uniform(new Vector4(1, 0, 0, -1)), flags = uniform(new Vector4()), levels = uniform(new Vector4());
  const life = uniform(new Vector4(0, 1, 0, 0));
  const un = { root, scale, tint, seen, flags };
  const seenXY = vec2(seen.y, seen.z);
  const bones = uniformArray(Array.from({ length: BONES }, () => new Matrix4()), 'mat4');
  const isStone: N = tint.w.greaterThan(0.5);
  const lum = (c: N): N => dot(c, vec3(...LUM));

  const make = (part: Part): MeshBasicNodeMaterial => {
    const mat = new MeshBasicNodeMaterial();
    mat.side = DoubleSide;   // the cape and the skirt are seen from both sides
    const p = vertexOf(o.shared, un, mat, true, skinned(bones));
    mat.colorNode = Fn(() => {
      const info: N = attribute('info', 'vec4'), rest: N = attribute('position', 'vec3');
      const side: N = normalize(p.N).mul(faceDirection).toVar();
      // how wide a pixel is on the resting skin (builder units): what the paint fades its fine patterns by
      const px: N = max(length(dFdx(rest)), length(dFdy(rest))).toVar('rangerPx');
      const s: RangerPainted = part === 'skin' ? paintSkin(info, uv()) : part === 'hair' ? paintHair(info) : part === 'cloth' ? paintCloth(info, uv(), px, life)
        : part === 'leather' ? paintLeather(info, uv(), px, life) : part === 'mantle' ? paintMantle(info, uv(), px) : part === 'cloak' ? paintCloak(info, uv(), px)
          : paintGear(info, uv(), px, undefined, (mask: N, run: N) => shimmer(mask, run, life));
      // the relief's height in the world's measure, and its steps to the next pixel
      const h: N = s.h ? s.h.mul(scale).toVar('rangerRelief') : null;
      const Nn: N = (h ? bumped(side, p.P, dFdx(h).toVar(), dFdy(h).toVar()) : side).toVar('rangerNormal');
      const lit0 = lighting.lightAt(p.P, Nn, 1 - FIGURE_SHADE, { self: seen.w.add(0.5).floor(), darkOnly: flags.x });
      const lit = { rgb: lit0.rgb.toVar('figLit'), dv: lit0.dv.toVar('figDv') };
      // wet hair, cloth and leather are darker; of the skin's part only the trousers (`wet`)
      const wet: N = clamp(life.w, 0, 1);
      const painted: N = s.albedo.mul(mix(1, RANGER_PAINT.wet, s.wet ? wet.mul(s.wet) : wet)).toVar();
      // as the models: the tint multiplies the albedo, a stone albedo is its luminance and untinted
      const finished: N = lighting.finish(select(isStone, vec3(lum(painted)), painted.mul(tint.xyz)), lit).toVar();
      let colour: N = finished;
      if (s.emit) {
        // a stone Ranger does not shimmer
        const glow: N = select(isStone, float(0), float(S.gain)).toVar('rangerGlow');
        const emit: N = s.emit.mul(glow).toVar();
        // what the shimmer adds to the colour shown there, held under the cap: it never reaches the bloom
        const under: N = pow(max(painted.mul(lit.rgb), vec3(0)), vec3(2.2)).toVar();
        const add: N = max(shown(under.add(emit)).sub(shown(under)), vec3(0)).toVar();
        const room: N = clamp(float(S.cap).sub(dot(finished, vec3(...BLOOM_LUM))).div(max(dot(add, vec3(...BLOOM_LUM)), 1e-4)), 0, 1).toVar('rangerRoom');
        colour = finished.add(add.mul(room));
      }
      // one invalid pixel (a NaN) is smeared by the bloom into a big black box: never let one out (a NaN compares false)
      const safe: N = select(dot(colour, colour).lessThan(1e8), colour, vec3(0)).toVar('rangerSafe');
      // the sight after the guard: it only discards and mixes the safe colour with its own uniforms by the mask, so it makes no NaN
      return vec4(sight.apply(safe, p.P, seenXY), select(keepOf(p, sight, { bySight: true }), float(1), float(0)));
    })();
    mat.alphaTest = 0.5;
    return mat;
  };

  const hullOf = (): MeshBasicNodeMaterial => {
    const mat = new MeshBasicNodeMaterial();
    mat.side = BackSide;
    // drawn before the figure (`HULL_FIRST`) and without depth: whatever the figure draws covers it, so only the rim outside the silhouette stays
    mat.depthWrite = false;
    const sk = skinned(bones);
    const p = vertexOf(o.shared, un, mat, true, { P: sk.P.add(normalize(sk.N).mul(o.outline! / UNIT)), N: sk.N });
    mat.colorNode = vec4(sight.apply(vec3(...rgbOf(RANGER_PAINT.colour.hull)), p.P, seenXY), select(keepOf(p, sight, { bySight: true }), float(1), float(0)));
    mat.alphaTest = 0.5;
    return mat;
  };

  const skin = make('skin'), cloth = make('cloth'), leather = make('leather'), mantle = make('mantle'), cloak = make('cloak'), hair = make('hair'), gear = make('gear');
  const hull = o.outline ? hullOf() : null;
  return {
    skin, cloth, leather, mantle, cloak, hair, gear, hull, bones, pose: { life }, u: { root, scale, tint, seen, flags, levels } as LichUniforms,
    dispose: () => { for (const m of [skin, cloth, leather, mantle, cloak, hair, gear, hull]) m?.dispose(); },
  };
}
