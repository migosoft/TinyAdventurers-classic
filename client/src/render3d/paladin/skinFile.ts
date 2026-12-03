// The Paladin's skin as a file, built ahead of time by scripts/build-paladin-skin.ts and fetched by the game (#493). The format and the
// loader are the shared ones (../skin/file.ts); this file names the Paladin's parts and its url.
import { decodeSkin, encodeSkin, loadSkin, setSkin, skinFileHash, SKIN_VERSION } from '../skin/file';
import { SKIN_PARTS, type PaladinSkin } from './body';

export { SKIN_PARTS, SKIN_VERSION, decodeSkin, encodeSkin, skinFileHash };

const PALADIN_SKIN_URL = 'assets/paladin-skin.bin';

/** The skin, once `assets/paladin-skin.bin` is fetched and decoded; null until then, and for good if that failed (one warning). */
export const paladinSkin = (): PaladinSkin | null => loadSkin(PALADIN_SKIN_URL, SKIN_PARTS) as PaladinSkin | null;
/** Tests and the dev pages' replays: sets the skin; null lets the next `paladinSkin()` fetch again. */
export const setPaladinSkin = (s: PaladinSkin | null): void => setSkin(PALADIN_SKIN_URL, s);
