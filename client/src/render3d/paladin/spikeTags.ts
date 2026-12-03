// The colour tags of the comparison spike #514 (Blender and code versions of the Paladin's helmet and kite shield): one table for both,
// so only the shapes differ. A point's `info.x` is `tag * SPIKE_STEP`; the page's material (spikeMaterial.ts) paints a flat colour per tag.
import { normalsOf, part, type SkinPart } from '../skin/mesh';
import { skin, type Prim, type SdfMesh, type Tag, type V } from '../skin/sdf';

export const SPIKE_TAG = { steel: 0, darkSteel: 1, rivet: 2, leather: 3, ivory: 4, red: 5, slit: 6 } as const;
export const SPIKE_STEP = 0.18;

/** The `Tag` of a code shape: the SDF mesher blends it over the points near the shape, and `fromSdf` reads it from the second slot. */
export const spikeTag = (t: number): Tag => [0, t * SPIKE_STEP, 0, 0];

/** Meshes code shapes (made with `spikeTag`) into a `SkinPart` whose `info.x` is the tag and whose points hang on the shapes' bones. */
export function fromSdf(prims: Prim[], lo: V, hi: V, cell: number): SkinPart {
  const sk: SdfMesh = skin(prims, lo, hi, cell), n = sk.position.length / 3, info = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) info[v * 4] = sk.info[v * 4 + 1];
  return part(sk.position, sk.index, info, sk.skinIndex, sk.skinWeight, null, normalsOf(sk.position, sk.index));
}
