// The demon's meshes in the view (#379, #442): a `SkinLayer` (skin/layer.ts, #377) with the demon's parts: the skin is static geometry (made
// once per layer from the skin file, shared by every owner); per owner seven meshes (body, tail, tubes, web, cloth, blade, iron) with that
// owner's material and its own bone matrices, which the instance carries (`BuiltInst.bones`); the ice demon two more for its see-through
// crystals. No hull, no id pass. A view built after a lost device makes its own layer and geometry.
import type { Mesh, MeshBasicNodeMaterial, Scene } from 'three/webgpu';
import { FIGURE_ORDER, SEE_DEPTH_ORDER, SEE_ORDER } from '../models/nodes';
import { SkinLayer, geometryOf, rangeOf, type SunSkin } from '../skin/layer';
import { BONES, type DemonSkin } from './body';
import type { DemonMats } from './nodes';
import { SKIN_PARTS, demonSkin } from './skinFile';

export { SKIN_PARTS } from './skinFile';
export { geometryOf } from '../skin/layer';

/** The owner's material of a part: body, tail and tubes share the skin's. */
export const materialOf = (m: DemonMats, part: (typeof SKIN_PARTS)[number]): MeshBasicNodeMaterial =>
  (part === 'body' || part === 'tail' || part === 'tubes' ? m.skin : m[part]);

/**
 * The two draws of the ice demon's crystals: the Ghost's orders. They are transparent materials, which three sorts by render order with
 * the other translucent things, so they come after the opaque scene and the cards and before the glows, the air and the effects (which
 * write no depth: drawn first, anything in front of a crystal would be blended over by it).
 */
export const CRYSTAL_ORDER = { depth: SEE_DEPTH_ORDER, colour: SEE_ORDER } as const;

export class DemonLayer extends SkinLayer<DemonMats> {
  /** `seeLayer`: the camera layer the see-through crystals go on (the view's layer of translucent things). */
  constructor(scene: Scene, make: (kind: 'fire' | 'ice') => DemonMats, seeLayer: number, sun: SunSkin | null = null) {
    super(scene, {
      bones: BONES,
      skin: demonSkin,
      make: (i) => make(i.temper === -1 ? 'ice' : 'fire'),
      // the geometry of the seven parts, then the body's solid triangles and its crystals (the ice demon's: the body's own buffers, each a range of its index)
      geometries: (skin) => {
        const s = skin as DemonSkin, geoms = SKIN_PARTS.map((k) => geometryOf(s[k])), solid = s.body.solid ?? s.body.index.length;
        return [...geoms, rangeOf(geoms[0], 0, solid), rangeOf(geoms[0], solid, s.body.index.length - solid)];
      },
      meshes: (mats, geoms, add) => {
        const n = SKIN_PARTS.length;
        // the ice demon's body: its solid triangles opaque, its crystals depth only and then blended
        const meshes: Mesh[] = SKIN_PARTS.map((part, k) => add(k === 0 && mats.crystal ? geoms[n] : geoms[k], materialOf(mats, part), FIGURE_ORDER));
        if (mats.crystal && mats.crystalDepth) {
          const see = [add(geoms[n + 1], mats.crystalDepth, CRYSTAL_ORDER.depth), add(geoms[n + 1], mats.crystal, CRYSTAL_ORDER.colour)];
          for (const m of see) m.layers.set(seeLayer);
          meshes.push(...see);
        }
        return meshes;
      },
      paint: (mats, p) => { const pose = mats.u.pose; pose.life.value.fromArray(p, 0); pose.beat.value.fromArray(p, 4); pose.gaze.value.fromArray(p, 8); },
    }, sun);
  }
}
