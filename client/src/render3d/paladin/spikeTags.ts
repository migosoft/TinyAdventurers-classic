// The colour tags of the comparison spike #514 (Blender and code versions of the Paladin's helmet and kite shield): one table for both,
// so only the shapes differ. A point's `info.x` is `tag * SPIKE_STEP`; the page's material (spikeMaterial.ts) paints a flat colour per tag.
import { tagOf } from '../skin/sdfPart';

export const SPIKE_TAG = { steel: 0, darkSteel: 1, rivet: 2, leather: 3, ivory: 4, red: 5, slit: 6 } as const;
export const SPIKE_STEP = 0.18;

/** The `Tag` of a code shape of the tag `t`. */
export const spikeTag = (t: number) => tagOf(t * SPIKE_STEP);
