// The dragon's meshes in the view (#377): a `SkinLayer` (skin/layer.ts) with the dragon's three parts (body, wing, hard). Each kind has its own
// skin and so its own layer; the skin is static geometry made once per layer, shared by every owner; per owner three meshes with that
// owner's material and its own bone matrices. No hull, no id pass. A view built after a lost device makes its own layer and geometry.
import type { Mesh } from 'three/webgpu';
import type { Scene } from 'three/webgpu';
import { FIGURE_ORDER } from '../models/nodes';
import { SkinLayer, geometryOf, type SunSkin } from '../skin/layer';
import { BONES, PARTS } from './body';
import type { DragonKind } from './look';
import type { DragonMats } from './nodes';
import { dragonSkin } from './skinFile';

export { PARTS as SKIN_PARTS } from './body';

export class DragonLayer extends SkinLayer<DragonMats> {
  constructor(scene: Scene, kind: DragonKind, make: () => DragonMats, sun: SunSkin | null = null) {
    super(scene, {
      bones: BONES,
      skin: () => dragonSkin(kind),
      make,
      geometries: (skin) => PARTS.map((k) => geometryOf(skin[k])),
      meshes: (mats, geoms, add) => PARTS.map((part, k): Mesh => add(geoms[k], mats[part], FIGURE_ORDER)),
      // `PAINT_OF` (figure.ts): three uniforms of four floats
      paint: (mats, p) => { const pose = mats.u.pose; pose.life.value.fromArray(p, 0); pose.glow.value.fromArray(p, 4); pose.gaze.value.fromArray(p, 8); },
    }, sun);
  }
}
