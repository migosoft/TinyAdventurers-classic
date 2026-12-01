import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DataTexture, type Mesh, Scene, Texture } from 'three/webgpu';
import { makeLighting } from '../lightNodes';
import { makeSight } from '../sightNodes';
import { FIGURE_ORDER, SEE_DEPTH_ORDER, SEE_ORDER, makeFigureShared } from '../models/nodes';
import { newBuiltBuf, type BuiltInst } from '../built';
import { BONES, buildDemonSkin } from './body';
import { demonMaterials, type DemonMats } from './nodes';
import { DemonLayer, SKIN_PARTS, geometryOf } from './layer';
import { demonSkin, setDemonSkin } from './skinFile';

/** The layer the see-through meshes go on in these tests (the view passes its AIR_SKIP_LAYER). */
const SEE_LAYER = 3;

const shared = makeFigureShared();
const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
const make = (kind: 'fire' | 'ice'): DemonMats => demonMaterials({ lighting, sight: makeSight(), shared, kind });

beforeAll(() => { setDemonSkin(buildDemonSkin(0.1)); });
afterAll(() => { setDemonSkin(null); });

const inst = (owner: number, o: Partial<BuiltInst> = {}): BuiltInst => {
  const bones = new Float32Array(BONES * 16);
  for (let b = 0; b < BONES; b++) for (let k = 0; k < 4; k++) bones[b * 16 + k * 5] = 1;   // identity
  return {
    owner, key: 'demon', x: 1 + owner, z: 2, lift: 0.25, yaw: 0.5, scale: 0.07, body: newBuiltBuf(0, 0), glow: null, bones, levels: [0.1, 0.2, 0.3, 0],
    tint: [1, 0.5, 0.25], stone: false, alpha: 0.8, dark: false, cut: false, groundY: 0, sight: { hard: 0.1, soft: 0.2 }, reach: 0, ...o,
  };
};
const meshes = (s: Scene): Mesh[] => s.children.filter((c): c is Mesh => (c as Mesh).isMesh);
const slotOf = (id: number): number => id + 10;

describe('DemonLayer', () => {
  it('the pose uniforms hold the instance\'s paint values; an instance without them leaves them', () => {
    const mats: DemonMats[] = [];
    const layer = new DemonLayer(new Scene(), (k) => { const m = make(k); mats.push(m); return m; }, SEE_LAYER);
    const paint = Float32Array.from({ length: 12 }, (_, i) => i + 1);
    layer.frame([inst(1, { paint })], slotOf);
    const u = mats[0].u.pose;
    expect(u.life.value.toArray()).toEqual([1, 2, 3, 4]);
    expect(u.beat.value.toArray()).toEqual([5, 6, 7, 8]);
    expect(u.gaze.value.toArray()).toEqual([9, 10, 11, 12]);
    layer.frame([inst(1)], slotOf);
    expect(u.life.value.toArray()).toEqual([1, 2, 3, 4]);
    layer.dispose();
  });

  it('body and tail get an empty uv stream (the skin\'s material reads the teeth\'s)', () => {
    const skin = buildDemonSkin(0.2);
    expect(skin.body.uv).toBeNull();
    const g = geometryOf(skin.body);
    expect(g.getAttribute('uv').count).toBe(g.getAttribute('position').count);
    expect(geometryOf(skin.tubes).getAttribute('uv').array).toBe(skin.tubes.uv);
  });

  it('draws no id pass and no hull: seven meshes an owner, with its five materials', () => {
    const scene = new Scene(), layer = new DemonLayer(scene, make, SEE_LAYER);
    expect((layer as { ids?: boolean }).ids).toBeUndefined();
    layer.frame([inst(1)], slotOf);
    const ms = meshes(scene);
    expect(ms.length).toBe(SKIN_PARTS.length);
    expect(new Set(ms.map((m) => m.material)).size).toBe(5);
    expect(new Set(ms.map((m) => m.geometry)).size).toBe(7);
    for (const m of ms) { expect(m.frustumCulled).toBe(false); expect(m.visible).toBe(true); expect(m.renderOrder).toBe(FIGURE_ORDER); }
    expect(layer.drawn).toBe(1);
    layer.dispose();
  });

  it('the ice demon\'s crystals are drawn apart: the body\'s solid range opaque, the rest depth only and then blended; the fire demon\'s whole body opaque', () => {
    const mats: DemonMats[] = [];
    const scene = new Scene(), layer = new DemonLayer(scene, (k) => { const m = make(k); mats.push(m); return m; }, SEE_LAYER);
    const skin = demonSkin()!, solid = skin.body.solid!, all = skin.body.index.length;
    layer.frame([inst(1)], slotOf);
    const fire = meshes(scene);
    expect(fire.length).toBe(7);
    expect(fire[0].geometry.drawRange).toEqual({ start: 0, count: Infinity });
    expect(fire[0].geometry.index!.count).toBe(all);
    expect(fire.every((m) => m.layers.mask === 1)).toBe(true);
    layer.frame([inst(1), inst(2, { key: 'iceDemon', temper: -1 })], slotOf);
    const ice = meshes(scene).slice(7), m = mats[1];
    expect(ice.length).toBe(9);
    expect(ice[0].material).toBe(m.skin);
    expect(ice[0].geometry.drawRange).toEqual({ start: 0, count: solid });
    expect(ice.slice(7).map((x) => x.material)).toEqual([m.crystalDepth, m.crystal]);
    // the Ghost's orders: before the glows (4), the smoke (4.9) and the effects (5), which write no depth and must draw over a crystal behind them
    expect(ice.slice(7).map((x) => x.renderOrder)).toEqual([SEE_DEPTH_ORDER, SEE_ORDER]);
    expect(SEE_ORDER).toBeLessThan(3.4);
    for (const x of ice.slice(7)) {
      expect(x.geometry.drawRange).toEqual({ start: solid, count: all - solid });
      expect(x.geometry.index).toBe(ice[0].geometry.index);
      expect(x.layers.mask).toBe(1 << SEE_LAYER);
      expect(x.frustumCulled).toBe(false);
    }
    // the other parts as the fire demon's
    for (let k = 1; k < 7; k++) { expect(ice[k].geometry).toBe(fire[k].geometry); expect(ice[k].renderOrder).toBe(FIGURE_ORDER); expect(ice[k].layers.mask).toBe(1); }
    // gone together, back together
    layer.frame([inst(1)], slotOf);
    expect(ice.every((x) => !x.visible)).toBe(true);
    layer.frame([inst(2, { key: 'iceDemon', temper: -1 })], slotOf);
    expect(ice.every((x) => x.visible)).toBe(true);
    layer.dispose();
    expect(meshes(scene).length).toBe(0);
  });

  it('two owners share the geometry and have their own bone uniforms', () => {
    const mats: DemonMats[] = [];
    const scene = new Scene(), layer = new DemonLayer(scene, (k) => { const m = make(k); mats.push(m); return m; }, SEE_LAYER);
    const fire = inst(1), ice = inst(2, { key: 'iceDemon', temper: -1 });
    ice.bones![12] = 5;
    layer.frame([fire, ice], slotOf);
    const ms = meshes(scene);
    expect(ms.length).toBe(16);
    // the ice demon's body is the same buffers, drawn in two ranges
    const body = ms.filter((m) => m.geometry.index === ms[0].geometry.index);
    expect(body.length).toBe(4);
    for (const m of body) expect(m.geometry.getAttribute('position')).toBe(ms[0].geometry.getAttribute('position'));
    for (const k of [1, 2, 3, 4, 5, 6]) expect(ms.filter((m) => m.geometry === ms[k].geometry).length).toBe(2);
    expect(body[0].material).not.toBe(body[1].material);
    expect(mats.map((m) => m.kind)).toEqual(['fire', 'ice']);
    expect(mats[0].bones).not.toBe(mats[1].bones);
    expect(mats[0].bones.array).not.toBe(mats[1].bones.array);
    // writing owner B's bones leaves A's untouched
    const a = (mats[0].bones.array as { elements: number[] }[]).map((m) => m.elements[12]), b = (mats[1].bones.array as { elements: number[] }[]).map((m) => m.elements[12]);
    expect(a[0]).toBe(0);
    expect(b[0]).toBe(5);
    layer.frame([fire, { ...ice, bones: new Float32Array(BONES * 16) }], slotOf);
    expect((mats[0].bones.array as { elements: number[] }[])[0].elements[0]).toBe(1);
    expect((mats[1].bones.array as { elements: number[] }[])[0].elements[0]).toBe(0);
    layer.dispose();
  });

  it('the uniforms hold the instance\'s place, yaw, scale, levels and look', () => {
    const mats: DemonMats[] = [];
    const layer = new DemonLayer(new Scene(), (k) => { const m = make(k); mats.push(m); return m; }, SEE_LAYER);
    layer.frame([inst(3, { stone: true, dark: true, cut: true, groundY: -2 })], slotOf);
    const u = mats[0].u;
    expect(u.root.value.toArray()).toEqual([4, 0.25, 2, 0.5].map(Math.fround));
    expect(u.scale.value).toBeCloseTo(0.07, 6);
    expect(u.levels.value.toArray()).toEqual([0.1, 0.2, 0.3, 0]);
    expect(u.tint.value.toArray()).toEqual([1, 0.5, 0.25, 1]);
    expect(u.seen.value.toArray()).toEqual([0.8, 0.1, 0.2, 13].map(Math.fround));
    expect([u.flags.value.x, u.flags.value.y, u.flags.value.w]).toEqual([1, 1, -2]);
    layer.dispose();
  });

  it('an owner gone for 300 frames frees its meshes and materials, not the shared geometry', () => {
    const scene = new Scene(), layer = new DemonLayer(scene, make, SEE_LAYER);
    layer.frame([inst(1)], slotOf);
    const geoms = meshes(scene).map((m) => m.geometry);
    let freed = 0;
    for (const g of geoms) g.addEventListener('dispose', () => freed++);
    layer.frame([], slotOf);
    expect(meshes(scene).every((m) => !m.visible)).toBe(true);
    for (let i = 0; i < 298; i++) layer.frame([], slotOf);
    expect(meshes(scene).length).toBe(7);
    layer.frame([], slotOf);
    expect(meshes(scene).length).toBe(0);
    expect(freed).toBe(0);
    layer.frame([inst(1)], slotOf);
    expect(meshes(scene).map((m) => m.geometry)).toEqual(geoms);   // the same geometry again
    layer.dispose();
    expect(freed).toBe(7);
    expect(layer.drawn).toBe(0);
  });

  it('draws nothing and throws nothing without bones, or while the skin is not loaded', () => {
    const scene = new Scene(), layer = new DemonLayer(scene, make, SEE_LAYER);
    const bare = inst(1);
    delete bare.bones;
    expect(() => layer.frame([bare], slotOf)).not.toThrow();
    expect(meshes(scene).length).toBe(0);
    expect(layer.drawn).toBe(0);
    layer.frame([inst(1)], slotOf);
    layer.frame([bare], slotOf);
    expect(meshes(scene).every((m) => !m.visible)).toBe(true);
    expect(layer.drawn).toBe(0);
    layer.dispose();
  });

  it('while the skin file fails to load it draws nothing, throws nothing and warns once', async () => {
    setDemonSkin(null);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      const scene = new Scene(), layer = new DemonLayer(scene, make, SEE_LAYER);
      for (let i = 0; i < 3; i++) { expect(() => layer.frame([inst(1)], slotOf)).not.toThrow(); await new Promise((r) => setTimeout(r, 0)); }
      expect(meshes(scene).length).toBe(0);
      expect(layer.drawn).toBe(0);
      expect(warn).toHaveBeenCalledTimes(1);
    } finally {
      vi.unstubAllGlobals();
      warn.mockRestore();
      setDemonSkin(buildDemonSkin(0.1));
    }
  });
});
