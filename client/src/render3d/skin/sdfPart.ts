// Code shapes (`skin/sdf.ts`) meshed into a `SkinPart` whose `info.x` is the shapes' tag: for the small parts that need no figure of their own
// (the comparison pieces of #514). Neutral code.
import { normalsOf, part, type SkinPart } from './mesh';
import { skin, type Prim, type Tag, type V } from './sdf';

/** The `Tag` of a code shape: the mesher blends it over the points near the shape, and `fromSdf` reads it from the second slot into `info.x`. */
export const tagOf = (x: number): Tag => [0, x, 0, 0];

/** Meshes code shapes (made with `tagOf`) in the box `lo`..`hi` with the cell `cell`; the points hang on the shapes' bones. */
export function fromSdf(prims: Prim[], lo: V, hi: V, cell: number): SkinPart {
  const sk = skin(prims, lo, hi, cell), n = sk.position.length / 3, info = new Float32Array(n * 4);
  for (let v = 0; v < n; v++) info[v * 4] = sk.info[v * 4 + 1];
  return part(sk.position, sk.index, info, sk.skinIndex, sk.skinWeight, null, normalsOf(sk.position, sk.index));
}
