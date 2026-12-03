// The Ranger's skin as a file, built ahead of time by scripts/build-ranger-skin.ts and fetched by the game (#486). The format and the
// loader are the shared ones (../skin/file.ts); this file names the Ranger's parts and its url.
import { decodeSkin, encodeSkin, loadSkin, setSkin, skinFileHash, SKIN_VERSION } from '../skin/file';
import { SKIN_PARTS, type RangerSkin } from './body';

export { SKIN_PARTS, SKIN_VERSION, decodeSkin, encodeSkin, skinFileHash };

const RANGER_SKIN_URL = 'assets/ranger-skin.bin';

/** The skin, once `assets/ranger-skin.bin` is fetched and decoded; null until then, and for good if that failed (one warning). */
export const rangerSkin = (): RangerSkin | null => loadSkin(RANGER_SKIN_URL, SKIN_PARTS) as RangerSkin | null;
/** Tests and the dev pages' replays: sets the skin; null lets the next `rangerSkin()` fetch again. */
export const setRangerSkin = (s: RangerSkin | null): void => setSkin(RANGER_SKIN_URL, s);
