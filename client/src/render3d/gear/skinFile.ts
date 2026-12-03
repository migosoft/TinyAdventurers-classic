// The gear's skin as a file, built ahead of time by scripts/build-gear-skin.ts and fetched by the game (#486). The format and the
// loader are the shared ones (../skin/file.ts); this file names the gear's parts and its url, and makes a part's geometry for a holder.
import type { BufferGeometry } from 'three/webgpu';
import { decodeSkin, encodeSkin, loadSkin, setSkin, skinFileHash, SKIN_VERSION } from '../skin/file';
import { geometryOf } from '../skin/layer';
import type { GearSkin, SkinPart } from './shapes';
import { GEAR_PARTS } from './table';

export { GEAR_PARTS, SKIN_VERSION, decodeSkin, encodeSkin, skinFileHash };

const GEAR_SKIN_URL = 'assets/gear-skin.bin';

/** The skin, once `assets/gear-skin.bin` is fetched and decoded; null until then, and for good if that failed (one warning). */
export const gearSkin = (): GearSkin | null => loadSkin(GEAR_SKIN_URL, GEAR_PARTS) as GearSkin | null;
/** Tests and the dev pages' replays: sets the skin; null lets the next `gearSkin()` fetch again. */
export const setGearSkin = (s: GearSkin | null): void => setSkin(GEAR_SKIN_URL, s);

/** A gear part's geometry for a holder whose gear slots start at the bone `base`: a part's skin indices are slot numbers. `p` stays as it is. */
export function gearGeometry(p: SkinPart, base: number): BufferGeometry {
  const g = geometryOf(p), index = g.getAttribute('skinIndex').array;
  for (let i = 0; i < index.length; i++) index[i] += base;
  return g;
}
