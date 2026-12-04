import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataTexture, type Mesh, Scene, Texture } from 'three/webgpu';
import { makeLighting } from '../lightNodes';
import { viewTowardUniform } from '../materials';
import { makeSight } from '../sightNodes';
import { FIGURE_ORDER, makeFigureShared } from '../models/nodes';
import { newBuiltBuf, type BuiltInst } from '../built';
import { setGearSkin } from '../gear/skinFile';
import { GEAR_BIT, GEAR_PARTS } from '../gear/table';
import { BONES, HELM_BIT } from './body';
import { PaladinLayer, SKIN_PARTS } from './layer';
import { HULL_FIRST, paladinMaterials, type PaladinMats } from './nodes';
import { setPaladinSkin } from './skinFile';
import { testGearSkin, testPaladinSkin } from './skins.testutil';

const shared = makeFigureShared();
const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
const toward = viewTowardUniform();
const make = (outline = 0): PaladinMats => paladinMaterials({ lighting, sight: makeSight(), shared, toward, outline });
const N = SKIN_PARTS.length, G = GEAR_PARTS.length;

beforeAll(() => { setPaladinSkin(testPaladinSkin()); setGearSkin(testGearSkin()); });
afterAll(() => { setPaladinSkin(null); setGearSkin(null); });

const inst = (owner: number, o: Partial<BuiltInst> = {}): BuiltInst => {
  const bones = new Float32Array(BONES * 16);
  for (let b = 0; b < BONES; b++) for (let k = 0; k < 4; k++) bones[b * 16 + k * 5] = 1;   // identity
  return {
    owner, key: 'paladin', x: 1 + owner, z: 2, lift: 0, yaw: 0.5, scale: 0.0625, body: newBuiltBuf(0, 0), glow: null, bones, levels: [0, 0, 0, 0],
    tint: [1, 1, 1], stone: false, alpha: 1, dark: false, cut: false, groundY: 0, sight: { hard: 0.1, soft: 0.2 }, reach: 0, ...o,
  };
};
const meshes = (s: Scene): Mesh[] => s.children.filter((c): c is Mesh => (c as Mesh).isMesh);
const slotOf = (id: number): number => id + 10;
const layerOf = (scene: Scene, outline = 0, mats: PaladinMats[] = []): PaladinLayer => new PaladinLayer(scene, () => { const m = make(outline); mats.push(m); return m; });
const bodyOf = (scene: Scene): string[] => SKIN_PARTS.filter((_, k) => meshes(scene)[k].visible);

describe('PaladinLayer', () => {
  it('makes the seven body meshes and every gear mesh an owner, in the figure order, with the owner\'s own materials and no hull', () => {
    const scene = new Scene(), mats: PaladinMats[] = [], layer = layerOf(scene, 0, mats);
    layer.frame([inst(1)], slotOf);
    const ms = meshes(scene);
    expect(ms.length).toBe(N + G);
    expect(new Set(ms.slice(0, N).map((m) => m.material)).size).toBe(N - 1);   // the helmet has the plate's material
    expect(ms[SKIN_PARTS.indexOf('helm')].material).toBe(ms[SKIN_PARTS.indexOf('plate')].material);
    expect(ms.slice(N).every((m) => m.material === mats[0].gear)).toBe(true);
    expect(new Set(ms.map((m) => m.geometry)).size).toBe(N + G);
    for (const m of ms) { expect(m.frustumCulled).toBe(false); expect(m.renderOrder).toBe(FIGURE_ORDER); }
    expect(layer.drawn).toBe(1);
    layer.dispose();
  });

  it('draws a hull mesh for each body and gear part, before every figure, only for materials that have one', () => {
    const scene = new Scene(), mats: PaladinMats[] = [], layer = layerOf(scene, 0.5, mats);
    layer.frame([inst(1)], slotOf);
    const ms = meshes(scene), hulls = ms.slice(N + G);
    expect(hulls.length).toBe(N + G);
    expect(hulls.every((m) => m.material === mats[0].hull && m.renderOrder === HULL_FIRST)).toBe(true);
    expect(HULL_FIRST).toBeLessThan(FIGURE_ORDER);
    expect(hulls.map((m) => m.geometry)).toEqual(ms.slice(0, N + G).map((m) => m.geometry));
    layer.dispose();
  });

  it('`shown` swaps the helmet and plume for the bare head and hair by `HELM_BIT`, leaves out the gear the mask does not name, and shows the gear parts of the mask only', () => {
    const scene = new Scene(), layer = layerOf(scene);
    const visible = (): string[] => GEAR_PARTS.filter((_, k) => meshes(scene)[N + k].visible);
    layer.frame([inst(1, { show: GEAR_BIT.knightSword | GEAR_BIT.scabbard | GEAR_BIT.kiteShield | HELM_BIT })], slotOf);
    expect(visible()).toEqual(['knightSword', 'scabbard', 'kiteShield']);
    expect(bodyOf(scene)).toEqual(['mail', 'plate', 'cloth', 'helm', 'plume']);
    layer.frame([inst(1, { show: GEAR_BIT.goldenSword })], slotOf);
    expect(bodyOf(scene)).toEqual(['mail', 'plate', 'cloth', 'head', 'hair']);
    expect(visible()).toEqual(['goldenSword']);
    layer.frame([inst(1)], slotOf);
    expect(visible()).toEqual([...GEAR_PARTS]);
    layer.dispose();
  });

  it('keeps the body\'s hulls with their parts: the helmet\'s with the helmet, a gear part\'s with its part', () => {
    const scene = new Scene(), layer = layerOf(scene, 0.5);
    layer.frame([inst(1, { show: GEAR_BIT.rustySword | HELM_BIT })], slotOf);
    const ms = meshes(scene), sword = GEAR_PARTS.indexOf('rustySword');
    expect(ms.slice(N, N + G).map((m) => m.visible)).toEqual(GEAR_PARTS.map((_, k) => k === sword));
    expect(ms.slice(N + G, N + G + N).map((m) => m.visible)).toEqual(ms.slice(0, N).map((m) => m.visible));
    expect(ms.slice(N + G + N).map((m) => m.visible)).toEqual(GEAR_PARTS.map((_, k) => k === sword));
    layer.dispose();
  });

  it('puts the paint values in the owner\'s life uniform and leaves them for an instance without paint', () => {
    const mats: PaladinMats[] = [], layer = layerOf(new Scene(), 0, mats);
    layer.frame([inst(1, { paint: Float32Array.of(3, 1, 0.5, 0.25) })], slotOf);
    expect(mats[0].pose.life.value.toArray()).toEqual([3, 1, 0.5, 0.25]);
    layer.frame([inst(1)], slotOf);
    expect(mats[0].pose.life.value.toArray()).toEqual([3, 1, 0.5, 0.25]);
    layer.dispose();
  });

  it('two owners share the geometry and have their own bone uniforms and materials', () => {
    const scene = new Scene(), mats: PaladinMats[] = [], layer = layerOf(scene, 0, mats);
    layer.frame([inst(1), inst(2, { show: GEAR_BIT.rustySword })], slotOf);
    const ms = meshes(scene);
    expect(ms.length).toBe(2 * (N + G));
    for (let k = 0; k < N + G; k++) { expect(ms[N + G + k].geometry).toBe(ms[k].geometry); expect(ms[N + G + k].material).not.toBe(ms[k].material); }
    expect(mats[0].bones.array).not.toBe(mats[1].bones.array);
    expect(ms.slice(N, N + G).every((m) => m.visible)).toBe(true);
    expect(ms.slice(2 * N + G).filter((m) => m.visible).length).toBe(1);
    layer.dispose();
  });

  it('an owner gone for 300 frames frees its meshes and materials, not the shared geometry; the layer frees every geometry once', () => {
    const scene = new Scene(), layer = layerOf(scene);
    layer.frame([inst(1)], slotOf);
    const geoms = meshes(scene).map((m) => m.geometry);
    let freed = 0;
    for (const g of geoms) g.addEventListener('dispose', () => freed++);
    layer.frame([], slotOf);
    for (let i = 0; i < 299; i++) layer.frame([], slotOf);
    expect(meshes(scene).length).toBe(0);
    expect(freed).toBe(0);
    layer.frame([inst(1)], slotOf);
    expect(meshes(scene).map((m) => m.geometry)).toEqual(geoms);
    layer.dispose();
    expect(freed).toBe(N + G);
    expect(meshes(scene).length).toBe(0);
  });

  it('a second layer (after a lost device) builds its own geometry and its own materials', () => {
    const a = new Scene(), b = new Scene(), ma: PaladinMats[] = [], mb: PaladinMats[] = [], la = layerOf(a, 0, ma), lb = layerOf(b, 0, mb);
    la.frame([inst(1)], slotOf);
    lb.frame([inst(1)], slotOf);
    const ga = new Set(meshes(a).map((m) => m.geometry)), gb = meshes(b).map((m) => m.geometry);
    expect(gb.every((g) => !ga.has(g))).toBe(true);
    expect(ma[0].gear).not.toBe(mb[0].gear);
    la.dispose();
    expect(meshes(b).every((m) => m.visible)).toBe(true);
    lb.dispose();
  });

  it('draws nothing and throws nothing without bones', () => {
    const scene = new Scene(), layer = layerOf(scene), bare = inst(1);
    delete bare.bones;
    expect(() => layer.frame([bare], slotOf)).not.toThrow();
    expect(meshes(scene).length).toBe(0);
    expect(layer.drawn).toBe(0);
    layer.dispose();
  });

  it('draws nothing until both skin files are loaded', () => {
    setGearSkin(null);
    vi.stubGlobal('fetch', () => new Promise(() => {}));
    const scene = new Scene(), layer = layerOf(scene);
    try {
      layer.frame([inst(1)], slotOf);
      expect(meshes(scene).length).toBe(0);
    } finally { vi.unstubAllGlobals(); setGearSkin(testGearSkin()); layer.dispose(); }
  });
});
