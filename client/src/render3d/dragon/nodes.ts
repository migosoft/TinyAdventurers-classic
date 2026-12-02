// The dragons' materials in TSL (#377): the skin drawn with bone matrices in the vertex stage (`skinned`), painted in the shader from
// each point's place on the resting body (paintSkin.ts, paintWing.ts) and lit by the view's own lights. The vertex stage, the light, the
// sight and the stipple are the lich's and the models' own; the skinning, the relief's normal and the face normal are the shared skin
// tools' (skin/nodes.ts). One dragon per material set: its place, look, pose and bones are its own uniforms. A kind differs only in
// its row of `PALETTE` and its rest points.
//
// The paint's colours are as the view shows them: the albedo goes to the light as it is. A glow is added after the light and its
// shoulder, as it is, so a glow above 1 blooms (the view's bloom, off at quality Fast).
import { DoubleSide, MeshBasicNodeMaterial, Matrix4, Vector4 } from 'three/webgpu';
import { Fn, attribute, cameraWorldMatrix, dot, faceDirection, float, max, normalize, select, uniform, uniformArray, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import type { Lighting } from '../lightNodes';
import type { Sight } from '../sightNodes';
import { FIGURE_SHADE, keepOf, type FigureShared } from '../models/nodes';
import { vertexOf, type LichUniforms } from '../lich/nodes';
import { bumped, faceNormal, skinned, type Painted } from '../skin/nodes';
import type { SkinMats } from '../skin/layer';
import { BONES, PARTS, restPoints } from './body';
import { LOOKS, type DragonKind } from './look';
import { PALETTE, paintBody, paintHard, sheened, type PoseUniforms } from './paintSkin';
import { billowed, paintWing } from './paintWing';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type N = any;

const LUM = [0.299, 0.587, 0.114] as const;
/** The glow, tuned by eye: `gain` scales every emissive colour; a stone dragon's is `stone`. */
export const GLOW = { gain: 1, stone: 0 } as const;
/** How much of the light behind the webbing comes through it (tuned by eye). */
export const THIN = 0.25;

/** The shared figure uniforms and the pose's (the dragon's own: paintSkin.ts). */
export type DragonUniforms = LichUniforms & { pose: PoseUniforms };
export interface DragonMats extends SkinMats { body: MeshBasicNodeMaterial; wing: MeshBasicNodeMaterial; hard: MeshBasicNodeMaterial; kind: DragonKind; u: DragonUniforms }

export function dragonMaterials(o: { lighting: Lighting; sight: Sight; shared: FigureShared; kind: DragonKind }): DragonMats {
  const { lighting, sight } = o, pal = PALETTE[o.kind], pts = restPoints(LOOKS[o.kind]);
  const root = uniform(new Vector4()), scale = uniform(1), tint = uniform(new Vector4(1, 1, 1, 0)), seen = uniform(new Vector4(1, 0, 0, -1)), flags = uniform(new Vector4()), levels = uniform(new Vector4(0, 1, 1, 0));
  // (a `Vector4`'s own w is 1; the wings start folded)
  const pose = { life: uniform(new Vector4(0, 0, 0, 0)), glow: uniform(new Vector4(0, 0, 0, 0)), gaze: uniform(new Vector4(0, 0, 1, 1)) };
  const un = { root, scale, tint, seen, flags };
  const seenXY = vec2(seen.y, seen.z);
  const bones = uniformArray(Array.from({ length: BONES }, () => new Matrix4()), 'mat4');
  const isStone: N = tint.w.greaterThan(0.5);

  const make = (part: (typeof PARTS)[number]): MeshBasicNodeMaterial => {
    const mat = new MeshBasicNodeMaterial();
    mat.side = DoubleSide;   // the webbing is seen from both sides
    const sk = skinned(bones);
    const p = vertexOf(o.shared, un, mat, true, part === 'wing' ? billowed(sk, pose) : sk);
    mat.colorNode = Fn(() => {
      // Everything that takes a screen derivative (the relief's steps, the scales' fade, the face normal) and the light stand here at
      // the top level; the paint's own branches hold none.
      const info: N = attribute('info', 'vec4'), rest: N = attribute('position', 'vec3');
      const side: N = normalize(p.N).mul(faceDirection).toVar();
      const s: Painted = part === 'body' ? paintBody(rest, attribute('normal', 'vec3'), info, uv(), pose, pal, pts) : part === 'wing' ? paintWing(rest, attribute('normal', 'vec3'), info, uv(), pal) : paintHard(info, uv(), pal);
      // the webbing bellies and pleats, so its normal is the triangle's; the arm's is the skin's
      const base: N = part === 'wing' ? select(info.x.greaterThan(0.5), side, faceNormal(p.P, side)) : side;
      const Nn: N = (s.hx ? bumped(base, p.P, s.hx, s.hy) : base).toVar('dragonNormal');
      const opts = { self: seen.w.add(0.5).floor(), darkOnly: flags.x };
      const lit0 = lighting.lightAt(p.P, Nn, 1 - FIGURE_SHADE, opts);
      const lit = { rgb: lit0.rgb.toVar('figLit'), dv: lit0.dv.toVar('figDv') };
      // light from behind comes through the thin skin: the view's lights seen from the other side
      const back: N = s.thin ? max(lighting.lightAt(p.P, Nn.negate(), 0, opts).rgb, 0).toVar('dragonBack') : null;
      // as the models: the tint multiplies the albedo, a stone albedo is its luminance and untinted
      // a metal skin's sheen (gold's; the others' paint hands none): colour the light falls on, so it is dark in the dark
      // (the camera's forward way is the same for every pixel: worked out per vertex)
      const shown: N = s.sheen ? sheened(s.albedo, s.sheen, Nn, varying(cameraWorldMatrix.mul(vec4(0, 0, -1, 0)).xyz), pal).toVar('dragonSheen') : s.albedo;
      const finished: N = lighting.finish(select(isStone, vec3(dot(s.albedo, vec3(...LUM))), shown.mul(tint.xyz)), lit);
      const glow: N = select(isStone, float(GLOW.stone), float(GLOW.gain)).toVar('dragonGlow');
      // the kind's own light on its paint (the white dragon's cold; the others have none), whatever the room's light is; it goes out with a dead dragon's glow
      const through: N = back ? s.emit.add(lighting.shoulder(s.thin.mul(back).mul(THIN))) : s.emit;
      const lights: N = pal.cold.some((c) => c !== 0) ? through.add(s.albedo.mul(vec3(...pal.cold)).mul((pose.life as N).w.toVar('dragonAlive')).toVar('dragonCold')) : through;
      const colour: N = finished.add(lights.mul(glow));
      // one invalid pixel (a NaN) is smeared by the bloom into a big black box: never let one out (a NaN compares false)
      const safe: N = select(dot(colour, colour).lessThan(1e8), colour, vec3(0)).toVar('dragonSafe');
      const keep: N = s.keep ? keepOf(p, sight, { bySight: true }).and(s.keep) : keepOf(p, sight, { bySight: true });
      // the sight after the guard: it only discards and mixes the safe colour with its own uniforms, so it makes no NaN
      return vec4(sight.apply(safe, p.P, seenXY), select(keep, float(1), float(0)));
    })();
    mat.alphaTest = 0.5;
    return mat;
  };

  const body = make('body'), wing = make('wing'), hard = make('hard');
  return { body, wing, hard, bones, kind: o.kind, u: { root, scale, tint, seen, flags, levels, pose } as DragonUniforms, dispose: () => { body.dispose(); wing.dispose(); hard.dispose(); } };
}
