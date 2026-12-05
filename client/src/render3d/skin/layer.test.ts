import { describe, expect, it } from 'vitest';
import { DataTexture, DoubleSide, type Mesh, MeshBasicNodeMaterial, Scene, Texture } from 'three/webgpu';
import { makeLighting } from '../lightNodes';
import { makeSight } from '../sightNodes';
import { FIGURE_ORDER, makeFigureShared } from '../models/nodes';
import { newBuiltBuf, type BuiltInst } from '../built';
import { rangerMaterials, type RangerMats } from '../ranger/nodes';
import { BONES } from '../ranger/body';
import { setRangerSkin } from '../ranger/skinFile';
import { setGearSkin } from '../gear/skinFile';
import { GEAR_BIT, GEAR_PARTS } from '../gear/table';
import { RangerLayer, SKIN_PARTS } from '../ranger/layer';
import { sunSkinMaterial } from './nodes';
import type { SunSkin } from './layer';
import { testGearSkin } from '../paladin/skins.testutil';
import { testRangerSkin } from '../ranger/skins.testutil';

const shared = makeFigureShared();
const sight = makeSight();
const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
const make = (outline = 0): RangerMats => rangerMaterials({ lighting, sight, shared, outline });
const sunOf = (scene: Scene, made: MeshBasicNodeMaterial[] = []): SunSkin => ({ scene, material: (m) => { const s = sunSkinMaterial({ shared, sight, u: m.u, bones: m.bones }); made.push(s); return s; } });
const meshes = (s: Scene): Mesh[] => s.children.filter((c): c is Mesh => (c as Mesh).isMesh);
const inst = (owner: number, o: Partial<BuiltInst> = {}): BuiltInst => {
  const bones = new Float32Array(BONES * 16);
  for (let b = 0; b < BONES; b++) for (let k = 0; k < 4; k++) bones[b * 16 + k * 5] = 1;
  return { owner, key: 'ranger', x: 1, z: 2, lift: 0, yaw: 0, scale: 0.0625, body: newBuiltBuf(0, 0), glow: null, bones, levels: [0, 0, 0, 0], tint: [1, 1, 1], stone: false, alpha: 1, dark: false, cut: false, groundY: 0, sight: { hard: 0, soft: 0 }, reach: 0, ...o };
};

describe('SkinLayer sun pass (#486)', () => {
  setRangerSkin(testRangerSkin()); setGearSkin(testGearSkin());
  const N = SKIN_PARTS.length, G = GEAR_PARTS.length;

  it('makes a twin of each opaque mesh per owner in the sun scene, depth only, and frees them with the owner', () => {
    const scene = new Scene(), sun = new Scene(), made: MeshBasicNodeMaterial[] = [];
    const layer = new RangerLayer(scene, () => make(0.5), sunOf(sun, made));
    layer.frame([inst(1), inst(2)], (id) => id);
    // the outline hulls are not cast
    expect(meshes(scene).length).toBe(2 * 2 * (N + G));
    expect(meshes(sun).length).toBe(2 * (N + G));
    expect(made.length).toBe(2);
    for (const m of meshes(sun)) { expect(m.material).toBe(made[meshes(sun).indexOf(m) < N + G ? 0 : 1]); expect(m.frustumCulled).toBe(false); }
    expect(made[0].colorWrite).toBe(false);
    expect(made[0].side).toBe(DoubleSide);
    expect(meshes(scene).some((m) => m.renderOrder === FIGURE_ORDER && meshes(sun).includes(m))).toBe(false);
    layer.dispose();
    expect(meshes(sun)).toEqual([]);
  });

  it('a twin shows exactly what its mesh shows: a gear part the owner does not carry casts nothing, nor does an owner that is gone', () => {
    const scene = new Scene(), sun = new Scene(), layer = new RangerLayer(scene, () => make(), sunOf(sun));
    layer.frame([inst(1, { show: GEAR_BIT.bow })], (id) => id);
    const cast = (): string[] => GEAR_PARTS.filter((_, k) => meshes(sun)[N + k].visible);
    expect(cast()).toEqual(['bow']);
    layer.frame([], (id) => id);
    expect(meshes(sun).every((m) => !m.visible)).toBe(true);
    layer.dispose();
  });

  it('without a sun scene there are no twins', () => {
    const scene = new Scene(), layer = new RangerLayer(scene, () => make());
    layer.frame([inst(1)], (id) => id);
    expect(meshes(scene).length).toBe(N + G);
    layer.dispose();
  });
});
