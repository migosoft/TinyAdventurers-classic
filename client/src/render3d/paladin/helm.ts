// The code version of the Paladin's closed helmet in #514's comparison (the Blender version is client/assets-src/paladin/helm.blend).
// Frame, as the Blender one: origin at the head bone's pivot (top of the neck), up +y, front +z, left +x; the head it fits over is 0.18
// from the pivot to the crown, 0.15 wide, 0.19 deep; the helmet's outer top is at 0.20. Stub shape: an ellipsoid with the eye slit.
import type { SkinPart } from '../skin/mesh';
import { ball, type V } from '../skin/sdf';
import { fromSdf } from '../skin/sdfPart';
import { spikeTag, SPIKE_TAG } from './spikeTags';

/** `cell`: the mesher's cell (builder units); `bone`: the bone number every point hangs on. */
export function buildHelm(cell = 0.012, bone = 0): SkinPart {
  const prims = [
    ball([0, 0.065, 0], [0.095, 0.135, 0.115], bone, spikeTag(SPIKE_TAG.steel), 0.01),
    ball([0, 0.09, 0.11], [0.07, 0.012, 0.02], bone, spikeTag(SPIKE_TAG.slit), 0.004),
  ];
  const lo: V = [-0.13, -0.1, -0.15], hi: V = [0.13, 0.23, 0.15];
  return fromSdf(prims, lo, hi, cell);
}
