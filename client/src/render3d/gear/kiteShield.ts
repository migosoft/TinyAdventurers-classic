// The code version of the Paladin's kite shield in #514's comparison (the Blender version is client/assets-src/paladin/kite-shield.blend).
// Frame, as the Blender one: origin at the forearm strap, the face to +z, the long axis along y (round top +y, the point -y), 0.82 from top
// to point, about 0.45 wide. The tag is the spike's steel (`SPIKE_TAG` in paladin/spikeTags.ts; gear/ imports skin/ only, so it is written as 0). Stub shape: a thin rhombus plate.
import type { SkinPart } from '../skin/mesh';
import { kite, type V } from '../skin/sdf';
import { fromSdf, tagOf } from '../skin/sdfPart';

/** `cell`: the mesher's cell (builder units); `bone`: the bone number every point hangs on. */
export function buildKiteShield(cell = 0.006, bone = 0): SkinPart {
  const prims = [kite([0, 0.01, 0], [0.225, 0.41, 0.015], [0, 0, 0], bone, tagOf(0), 0.004, 0.006)];
  const lo: V = [-0.26, -0.45, -0.05], hi: V = [0.26, 0.45, 0.05];
  return fromSdf(prims, lo, hi, cell);
}
