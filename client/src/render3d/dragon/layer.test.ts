import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DataTexture, type Mesh, Scene, Texture } from 'three/webgpu';
import { makeLighting } from '../lightNodes';
import { makeSight } from '../sightNodes';
import { FIGURE_ORDER, makeFigureShared } from '../models/nodes';
import { newBuiltBuf, type BuiltInst } from '../built';
import { BONES, PARTS, buildDragonSkin } from './body';
import { DragonLayer } from './layer';
import { LOOKS, type DragonKind } from './look';
import { dragonMaterials, type DragonMats } from './nodes';
import { setDragonSkin } from './skinFile';

const shared = makeFigureShared();
const lighting = makeLighting(new DataTexture(new Uint8Array(12), 4, 3), { w: 4, h: 3, top: 2 }, new Texture(), { sun: false });
const make = (kind: DragonKind) => (): DragonMats => dragonMaterials({ lighting, sight: makeSight(), shared, kind });
beforeAll(() => { setDragonSkin('red', buildDragonSkin(LOOKS.red, 0.3)); setDragonSkin('white', buildDragonSkin(LOOKS.white, 0.3)); }, 60_000);
afterAll(() => { setDragonSkin('red', null); setDragonSkin('white', null); });

const inst = (owner: number, o: Partial<BuiltInst> = {}): BuiltInst => {
  const bones = new Float32Array(BONES * 16);
  for (let b = 0; b < BONES; b++) for (let k = 0; k < 4; k++) bones[b * 16 + k * 5] = 1;
  return { owner, key: 'dragon', x: owner, z: 2, lift: 0, yaw: 0, scale: 1, body: newBuiltBuf(0, 0), glow: null, bones, levels: [0, 1, 1, 0], tint: [1, 1, 1], stone: false, alpha: 1, dark: false, cut: false, groundY: 0, sight: { hard: 0, soft: 0 }, reach: 1, ...o };
};
const meshes = (s: Scene): Mesh[] => s.children.filter((c): c is Mesh => (c as Mesh).isMesh);

describe('DragonLayer', () => {
  it('draws three meshes an owner with the owner\'s own materials, uniforms and bone matrices; the geometry is shared per layer', () => {
    const scene = new Scene(), mats: DragonMats[] = [], layer = new DragonLayer(scene, 'red', () => { const m = make('red')(); mats.push(m); return m; });
    layer.frame([inst(1), inst(2)], (id) => id);
    const ms = meshes(scene);
    expect(ms.length).toBe(2 * PARTS.length);
    for (const m of ms) { expect(m.visible).toBe(true); expect(m.renderOrder).toBe(FIGURE_ORDER); expect(m.frustumCulled).toBe(false); }
    const [a, b] = mats;
    expect(a).not.toBe(b);
    for (const k of PARTS) expect(a[k]).not.toBe(b[k]);
    expect(a.u).not.toBe(b.u);
    for (const k of ['root', 'scale', 'tint', 'seen', 'flags', 'levels'] as const) expect(a.u[k], k).not.toBe(b.u[k]);
    expect(a.bones).not.toBe(b.bones);
    expect(a.bones.array[0]).not.toBe(b.bones.array[0]);
    // one owner's place does not leak into the other's uniforms
    expect([a.u.root.value.x, b.u.root.value.x]).toEqual([1, 2]);
    // the geometry is the layer's, shared by both owners
    expect(ms[0].geometry).toBe(ms[PARTS.length].geometry);
    layer.dispose();
  });

  it('copies an owner\'s paint values into that owner\'s pose uniforms only', () => {
    const scene = new Scene(), mats: DragonMats[] = [], layer = new DragonLayer(scene, 'red', () => { const m = make('red')(); mats.push(m); return m; });
    const paint = Float32Array.from({ length: 12 }, (_, i) => i + 1);
    layer.frame([inst(1, { paint }), inst(2)], (id) => id);
    const [a, b] = mats;
    expect(a.u.pose.life.value.toArray()).toEqual([1, 2, 3, 4]);
    expect(a.u.pose.glow.value.toArray()).toEqual([5, 6, 7, 8]);
    expect(a.u.pose.gaze.value.toArray()).toEqual([9, 10, 11, 12]);
    expect(b.u.pose.life.value.toArray()).toEqual([0, 0, 0, 0]);
    layer.dispose();
  });

  it('a red layer and a white layer share nothing: geometry, materials, uniforms, bones', () => {
    const scene = new Scene(), r: DragonMats[] = [], w: DragonMats[] = [];
    const red = new DragonLayer(scene, 'red', () => { const m = make('red')(); r.push(m); return m; });
    const white = new DragonLayer(scene, 'white', () => { const m = make('white')(); w.push(m); return m; });
    red.frame([inst(1)], (id) => id); white.frame([inst(1, { key: 'whiteDragon' })], (id) => id);
    const ms = meshes(scene);
    expect(ms.length).toBe(2 * PARTS.length);
    expect(new Set(ms.map((m) => m.geometry)).size).toBe(2 * PARTS.length);
    expect(new Set(ms.map((m) => m.material)).size).toBe(2 * PARTS.length);
    expect(r[0].u).not.toBe(w[0].u);
    expect(r[0].bones).not.toBe(w[0].bones);
    expect(r[0].kind).toBe('red'); expect(w[0].kind).toBe('white');
    red.dispose(); white.dispose();
  });
});
