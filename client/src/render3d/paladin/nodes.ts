// The Paladin's materials in TSL (#493): the skin drawn with bone matrices in the vertex stage (`skinned`), painted in the shader from
// each point's place on the resting body (paint.ts) and lit by the view's own lights. The vertex stage, the light, the sight, the stipple,
// stone and wet are the Ranger's (ranger/nodes.ts) and the models'; one Paladin per material set (its place, look, paint and bones are
// its own uniforms). No id pass; an outline hull only where the dev page asks for one.
//
// Its own: the steel goes through skin/metal.ts (a mirrored sky picture and the lights' glint over the lit colour), every part takes
// the sun where the world has one (`lightAt`'s `sun`, the shadow read a little off the surface), the cloth is cut by the paint's `keep`,
// and the rune lines' light is added through the film curve (`shown`) as what it changes in the shown colour, never lifting a pixel over
// `PALADIN_PAINT.rune.cap`, which lies under the bloom's threshold. Every screen derivative stands here at the top level.
import { BackSide, DoubleSide, MeshBasicNodeMaterial, Matrix4, Vector4, type Texture, type UniformNode } from 'three/webgpu';
import { Fn, attribute, clamp, dFdx, dFdy, dot, faceDirection, float, length, max, mix, normalize, pow, select, uniform, uniformArray, uv, vec2, vec3, vec4 } from 'three/tsl';
import { LUM as BLOOM_LUM } from '../film';
import type { Lighting } from '../lightNodes';
import { CARD_SUN_NUDGE, type ViewToward } from '../materials';
import type { Sight } from '../sightNodes';
import { imageTexture } from '../models/layer';
import { FIGURE_ORDER, FIGURE_SHADE, keepOf, type FigureShared } from '../models/nodes';
import { skyPaint } from '../models/paint';
import { vertexOf, type LichUniforms } from '../lich/nodes';
import type { SkinMats } from '../skin/layer';
import { metalPaint } from '../skin/metal';
import { bumped, shown, skinned } from '../skin/nodes';
import { BONES, PALADIN_UNIT as UNIT, type SKIN_PARTS } from './body';
import { paintGear } from '../gear/paint';
import { PALADIN_PAINT, gearRunes, paintCloth, paintHair, paintHead, paintMail, paintPlate, paintPlume, rgbOf, sunGlimmer, type PaladinPainted } from './paint';

export { PAINT_OF, PALADIN_PAINT } from './paint';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const LUM = [0.299, 0.587, 0.114] as const;

/** The render order of the outline hull: before every figure, after the world (as the Ranger's `HULL_FIRST`). */
export const HULL_FIRST = FIGURE_ORDER - 0.5;

type Part = 'mail' | 'plate' | 'cloth' | 'plume' | 'skin' | 'hair' | 'gear';

export interface PaladinMats extends SkinMats {
  mail: MeshBasicNodeMaterial; plate: MeshBasicNodeMaterial; cloth: MeshBasicNodeMaterial;
  /** The plate's own material: the helmet has the plate's paint (the slit is a tag of it). */
  helm: MeshBasicNodeMaterial;
  plume: MeshBasicNodeMaterial;
  /** The bare head. */
  skin: MeshBasicNodeMaterial; hair: MeshBasicNodeMaterial;
  /** Every gear part, with the shared gear's paint (../gear/paint.ts) and its layer for the swords and the shield: their steel takes the metal paint, the shield's rim the rune lines. */
  gear: MeshBasicNodeMaterial;
  /** The outline hull (`outline`): the skin's back faces pushed out along the normal, dark and unlit. Null without it. */
  hull: MeshBasicNodeMaterial | null;
  /** `life`: `BuiltDrawn.paint` (`PAINT_OF`: clock, runes, cast, wet). */
  pose: { life: UniformNode<'vec4', Vector4> };
}

/** The owner's material of a part of the skin: the helmet has the plate's, the head `skin`. */
export const materialOf = (m: PaladinMats, part: (typeof SKIN_PARTS)[number]): MeshBasicNodeMaterial => (part === 'head' ? m.skin : m[part]);

let sky: Texture | null = null;
/** The picture the steel mirrors (`skyPaint`, with mips for the mirror's blur): made once, shared by every Paladin. */
export const mirrorSky = (): Texture => (sky ??= imageTexture(skyPaint(), { mips: true, repeat: true }));

/**
 * `o.toward`: the view's unit vector toward the camera (the steel's mirror and glint turn with it); `o.sun`: the world has a sun (the
 * `Lighting` was made with one), so the steel takes the sun's own lobe; `o.outline`: game px the outline hull stands out; absent or 0: no hull.
 */
export function paladinMaterials(o: { lighting: Lighting; sight: Sight; shared: FigureShared; toward: ViewToward; sun?: boolean; outline?: number }): PaladinMats {
  const { lighting, sight } = o, U = PALADIN_PAINT.rune;
  const root = uniform(new Vector4()), scale = uniform(1), tint = uniform(new Vector4(1, 1, 1, 0)), seen = uniform(new Vector4(1, 0, 0, -1)), flags = uniform(new Vector4()), levels = uniform(new Vector4());
  const life = uniform(new Vector4(0, 1, 0, 0));
  const un = { root, scale, tint, seen, flags };
  const seenXY = vec2(seen.y, seen.z);
  const bones = uniformArray(Array.from({ length: BONES }, () => new Matrix4()), 'mat4');
  const isStone: N = tint.w.greaterThan(0.5);
  const lum = (c: N): N => dot(c, vec3(...LUM));

  const make = (part: Part): MeshBasicNodeMaterial => {
    const mat = new MeshBasicNodeMaterial();
    mat.side = DoubleSide;   // cloth, plume and the plates' inner faces are seen from both sides
    const p = vertexOf(o.shared, un, mat, true, skinned(bones));
    mat.colorNode = Fn(() => {
      const info: N = attribute('info', 'vec4'), rest: N = attribute('position', 'vec3');
      const side: N = normalize(p.N).mul(faceDirection).toVar();
      // how wide a pixel is on the resting skin (builder units): what the paint fades its fine patterns by
      const px: N = max(length(dFdx(rest)), length(dFdy(rest))).toVar('paladinPx');
      const gear = (): PaladinPainted => {
        const g = paintGear(info, uv(), px, { rune: gearRunes(life), glimmer: (gold: N, q: N) => sunGlimmer(gold, q, life) });
        return { albedo: g.albedo, h: g.h, wet: g.wet, emit: g.emit, metal: { scratch: g.scratch, recess: g.recess, share: g.metal, gold: g.gold } };
      };
      const s: PaladinPainted = part === 'plate' ? paintPlate(rest, info, px, life) : part === 'mail' ? paintMail(rest, info, px) : part === 'cloth' ? paintCloth(rest, info, uv(), px, life)
        : part === 'plume' ? paintPlume(rest, info, uv(), px) : part === 'skin' ? paintHead(rest, px) : part === 'hair' ? paintHair(rest, info, px) : gear();
      // the relief's height in the world's measure, and its steps to the next pixel
      const h: N = s.h ? s.h.mul(scale).toVar('paladinRelief') : null;
      const Nn: N = (h ? bumped(side, p.P, dFdx(h).toVar(), dFdy(h).toVar()) : side).toVar('paladinNormal');
      // the sun (only a world with one takes it): its shadow is read a little off the surface toward the light, as the models' (without that the figure shades itself dark)
      const sunDir: N = lighting.sun.dir;
      const sunAt = { Ps: p.P.add(Nn.mul(PALADIN_PAINT.sunNudge)).add(sunDir.mul(CARD_SUN_NUDGE)), ndl: mix(float(1), max(dot(Nn, sunDir), 0), FIGURE_SHADE) };
      const lit0 = lighting.lightAt(p.P, Nn, 1 - FIGURE_SHADE, { self: seen.w.add(0.5).floor(), darkOnly: flags.x, sun: sunAt });
      const lit = { rgb: lit0.rgb.toVar('figLit'), dv: lit0.dv.toVar('figDv') };
      const wet: N = clamp(life.w, 0, 1);
      const painted: N = s.albedo.mul(mix(1, PALADIN_PAINT.wet, s.wet ? wet.mul(s.wet) : wet)).toVar();
      // as the models: the tint multiplies the albedo, a stone albedo is its luminance and untinted
      const finished: N = lighting.finish(select(isStone, vec3(lum(painted)), painted.mul(tint.xyz)), lit).toVar();
      // steel mirrors (on the gear by its share of the point); a stone Paladin's is stone
      const mirrored = (m: NonNullable<PaladinPainted['metal']>): N => {
        const steel: N = metalPaint({ base: finished, nrm: Nn, view: o.toward, pos: p.P, scratch: m.scratch, recess: m.recess, env: mirrorSky(), lighting, sun: o.sun, gold: m.gold });
        return m.share ? mix(finished, steel, m.share) : steel;
      };
      const lit1: N = s.metal ? select(isStone, finished, mirrored(s.metal)).toVar() : finished;
      let colour: N = lit1;
      if (s.emit) {
        // a stone Paladin has no rune lines
        const glow: N = select(isStone, float(0), float(U.gain)).toVar('paladinGlow');
        const emit: N = s.emit.mul(glow).toVar();
        // what the rune's light adds to the colour shown there, held under the cap: it never reaches the bloom
        const under: N = pow(max(lit1, vec3(0)), vec3(2.2)).toVar();
        const add: N = max(shown(under.add(emit)).sub(shown(under)), vec3(0)).toVar();
        const room: N = clamp(float(U.cap).sub(dot(lit1, vec3(...BLOOM_LUM))).div(max(dot(add, vec3(...BLOOM_LUM)), 1e-4)), 0, 1).toVar('paladinRoom');
        colour = lit1.add(add.mul(room));
      }
      // one invalid pixel (a NaN) is smeared by the bloom into a big black box: never let one out (a NaN compares false)
      const safe: N = select(dot(colour, colour).lessThan(1e8), colour, vec3(0)).toVar('paladinSafe');
      // the sight after the guard; torn cloth is cut away with the stipple
      const keep: N = keepOf(p, sight, { bySight: true });
      return vec4(sight.apply(safe, p.P, seenXY), select(s.keep ? keep.and(s.keep.greaterThan(0.5)) : keep, float(1), float(0)));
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
    mat.colorNode = vec4(sight.apply(vec3(...rgbOf(PALADIN_PAINT.colour.hull)), p.P, seenXY), select(keepOf(p, sight, { bySight: true }), float(1), float(0)));
    mat.alphaTest = 0.5;
    return mat;
  };

  const mail = make('mail'), plate = make('plate'), cloth = make('cloth'), plume = make('plume'), skin = make('skin'), hair = make('hair'), gear = make('gear');
  const hull = o.outline ? hullOf() : null;
  return {
    mail, plate, cloth, helm: plate, plume, skin, hair, gear, hull, bones, pose: { life }, u: { root, scale, tint, seen, flags, levels } as LichUniforms,
    dispose: () => { for (const m of [mail, plate, cloth, plume, skin, hair, gear, hull]) m?.dispose(); },
  };
}
